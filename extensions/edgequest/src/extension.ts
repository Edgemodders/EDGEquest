// EDGEquest's extension, Q1 Read: the Game Quests view, the quest index, Search and Filter, and the quest page.
// Finds the game and REDbridge as EDGEmat does, uses REDcode's running bridge when REDcode is active
// with the same game, and builds the quest index from the user's game in the background.

import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { answerFree, idOfStoryFile, WikiBase, WikiHome, WikiPages, wikiPageForTab, addCopy, addStep, copyName, copyWords, readGameScene, storyFilesIn, readStory, contactName, gameContacts, BridgeClient, SharedBridge, type BridgeRequester, buildIndex, checkMarkdown, checkQuestMod, defaultCacheDir, modFromArchive, modFromFolder, findQuests, isGameFolder, isIndexCurrent, listGameFiles, loadIndex, resolveBridge, resolveGame, writeSpeakingFiles, type GameChoice, type QuestIndex, type SpeakingRequest, type SpeakingResult } from "./core";
import { isStoryFile, madeFiles, QuestMaker } from "./making";
import { newQuest, ProjectTree } from "./projectTree";
import { openRaw, QuestPages } from "./questPage";
import { QuestTree, type TreeNode } from "./questTree";
import { StoryboardEditor } from "./storyboard";
import { LibraryTree } from "./libraryTree";
import { registerLibrary } from "./libraryCommands";
import { connectAssistant, installServer, registerWithEditor } from "./mcp";
import { SectorPlaces, type PlaceSource, type SectorViewApi } from "./sectorPlaces";

/** The parts of REDcode's API (version 1, docs/api.md) EDGEquest uses. */
interface REDcodeApi {
  readonly apiVersion: 1;
  /** REDcode's own client: its methods differ from EDGEquest's copy, so it is used through SharedBridge. */
  bridge(): { readonly running: boolean; request?: BridgeRequester["request"] } | undefined;
  gamePath(): string | undefined;
  /** The open WolvenKit project. */
  project(): { name: string; modName: string; dir: string } | undefined;
  onDidChangeProject?: vscode.Event<unknown>;
  /** Tools' things in the 3D sector view (REDcode #35, P1), in REDcode's version after 0.10.20. */
  sectorView?: SectorViewApi;
}

/** EDGEquest's API for other extensions (docs/api.md), from `activate()`. */
export interface EDGEquestApi {
  readonly apiVersion: 1;
  /** Writes speaking scenes (people found by tag speaking lines by string id), a phase that plays each on
   *  its fact and sets `<fact>_done` when it ends, and its .xl, under `outDir` (EDGEquest #12). Nothing is
   *  written when the request has errors; the result says which. */
  writeSpeakingFiles(request: SpeakingRequest): Promise<SpeakingResult>;
}

/** The part of EDGEdeck's API (version 1) EDGEquest uses. */
interface EDGEdeckApi {
  readonly apiVersion: 1;
  gamePath(): string;
}

type State = "noGame" | "noBridge" | "loading" | "ready" | "error";

let output: vscode.OutputChannel;
let tree: QuestTree;
let view: vscode.TreeView<unknown>;
let pages: QuestPages;
let ownBridge: BridgeClient | undefined;
let ownBridgeGame: string | undefined;
let sharedFrom: BridgeRequester | undefined;
let sharedBridge: SharedBridge | undefined;
let index: QuestIndex | undefined;
let loading: Promise<void> | undefined;
let indexing: Promise<void> | undefined;
const cacheDir = defaultCacheDir();

const log = (line: string) => output.appendLine(`${new Date().toISOString().slice(11, 19)} ${line}`);
const setState = (state: State) => void vscode.commands.executeCommand("setContext", "edgequest.state", state);

function settings(key: string): string | undefined {
  const [section, name] = [key.slice(0, key.indexOf(".")), key.slice(key.indexOf(".") + 1)];
  const v = vscode.workspace.getConfiguration(section).get<string>(name, "");
  return v && v.trim() ? v.trim() : undefined;
}

/** An extension's API, only when the extension is already active (activating another extension here could race a reload). */
function activeApi<T extends { apiVersion: number }>(id: string): T | undefined {
  const ext = vscode.extensions.getExtension<T>(id);
  const api = ext?.isActive ? ext.exports : undefined;
  return api?.apiVersion === 1 ? api : undefined;
}
const redcode = () => activeApi<REDcodeApi>("edgemodders.redcode-cyberpunk");
const edgedeck = () => activeApi<EDGEdeckApi>("edgemodders.edgedeck");

function findGame(search: boolean): Promise<GameChoice | undefined> {
  return resolveGame(settings, { redcodeGamePath: () => redcode()?.gamePath(), edgedeckGamePath: () => edgedeck()?.gamePath() }, search);
}

/** REDcode's running bridge when it reads the same game, through SharedBridge so that every method of
 *  EDGEquest's client works on it (REDcode's own client has no locLines); otherwise EDGEquest's own,
 *  started once. A REDcode bridge without `request` is not used. */
async function getBridge(game: GameChoice): Promise<BridgeClient | undefined> {
  const rc = redcode();
  const shared = rc?.bridge();
  if (shared?.running && typeof shared.request === "function" && rc?.gamePath()?.toLowerCase() === game.path.toLowerCase()) {
    if (!sharedBridge || sharedFrom !== shared) {
      sharedFrom = shared as BridgeRequester;
      sharedBridge = new SharedBridge(sharedFrom);
    }
    return sharedBridge;
  }
  if (ownBridge?.running && ownBridgeGame === game.path) return ownBridge;
  ownBridge?.stop();
  const choice = resolveBridge(settings);
  if (!choice) return undefined;
  log(`Starting REDbridge from ${choice.exe} (${choice.from}) for ${game.path}`);
  // Ends after 30 minutes without a call and starts again at the next (EDGEquest #14, as REDcode's windows do).
  const b = new BridgeClient({ exe: choice.exe, gamePath: game.path, dotnetRoot: choice.dotnetRoot, idleMs: 30 * 60_000 });
  b.on("log", (line: string) => output.appendLine(`  bridge | ${line}`));
  b.on("exit", (code: number | null) => log(`REDbridge exited (${code}); it restarts when needed`));
  b.on("error", (e: Error) => log(`REDbridge could not start: ${e.message}`));
  b.start();
  const info = await b.info();
  if (!info.gameLoaded) await b.load(game.path);
  log(`REDbridge ${info.version}, WolvenKit ${info.wolvenKit}`);
  ownBridge = b;
  ownBridgeGame = game.path;
  return b;
}

async function bridgeNow(): Promise<BridgeClient> {
  const game = await findGame(false);
  if (!game) throw new Error("No Cyberpunk 2077 folder is set.");
  const b = await getBridge(game);
  if (!b) throw new Error("REDbridge was not found.");
  return b;
}

/** Lists the game's quest files in the view, then checks the index and builds it in the background when needed. */
function refresh(rebuild = false): Promise<void> {
  if (loading) return loading;
  // The view's moving line while it reads, as REDcode's Game Assets has (the owner, 2026-12-26).
  loading = Promise.resolve(vscode.window.withProgress({ location: { viewId: "edgequest.gameQuests" } }, async () => {
    index = loadIndex(cacheDir);
    tree.setIndex(index);
    const game = await findGame(true);
    if (!game) return setState("noGame");
    let bridge: BridgeClient | undefined;
    try {
      bridge = await getBridge(game);
    } catch (e) {
      log(`REDbridge failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (!bridge) return setState("noBridge");
    setState("loading");
    try {
      const files = await listGameFiles(bridge, ".quest", ".questphase", ".scene");
      tree.setFiles(files);
      log(`${files.length} quest, phase and scene files in ${game.path} (${game.from})`);
      setState("ready");
    } catch (e) {
      log(`Listing the game's quests failed: ${e instanceof Error ? e.message : String(e)}`);
      return setState("error");
    }
    if (rebuild || !index || !(await isIndexCurrent(index, bridge))) void buildIndexNow(bridge, rebuild ? "Rebuilding" : index ? "The game changed: rebuilding" : "Building");
  })).finally(() => (loading = undefined));
  return loading;
}

function buildIndexNow(bridge: BridgeClient, verb: string): Promise<void> {
  if (indexing) return indexing;
  log(`${verb} the quest index`);
  // The words in the status bar, and the moving line on Game Quests while the index is built.
  const onView = <T>(work: () => Thenable<T>) => vscode.window.withProgress({ location: { viewId: "edgequest.gameQuests" } }, work);
  indexing = Promise.resolve(onView(() =>
    vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: "EDGEquest: quest index" }, async (p) => {
      let last = 0;
      try {
        index = await buildIndex(bridge, cacheDir, (message, done, total) => {
          if (total && done !== undefined && done - last >= 100) {
            p.report({ message: `${message} ${done}/${total}` });
            last = done;
          } else if (!total) p.report({ message });
        });
        log(`Quest index: ${index.files.length} files, ${Object.keys(index.journal).length} journal entries, ${index.seconds} s${index.failed.length ? `, ${index.failed.length} failed` : ""}`);
        for (const f of index.failed.slice(0, 20)) log(`  failed: ${f}`);
        tree.setIndex(index);
      } catch (e) {
        log(`The quest index could not be built: ${e instanceof Error ? e.message : String(e)}`);
      }
    })),
  ).finally(() => (indexing = undefined));
  return indexing;
}

/** Search: loose words, matched against what the quest index knows (titles, facts, journal entries, people,
 *  places). The hits land in Game Quests in place of everything, until the search is cleared. */
async function findQuest(): Promise<void> {
  if (!index) {
    const b = await bridgeNow().catch(() => undefined);
    if (b) await buildIndexNow(b, "Building");
    if (!index) return void vscode.window.showWarningMessage("EDGEquest needs its quest index to find quests. See the log.");
  }
  const words = await vscode.window.showInputBox({
    title: "Search the game's quests", value: tree.searchText,
    prompt: "Loose words: a quest's title (\"Pyramid Song\"), a file or folder name, a fact, a journal entry, a person or a place. The hits show in Game Quests until you clear the search; Filter narrows them.",
  });
  if (words === undefined) return;
  if (!words.trim()) return tree.setSearch("");
  const hits = new Map(findQuests(index!, words, 500).map((h) => [h.file.path, { title: h.quest?.title, why: h.why.join("; ") }] as const));
  tree.setSearch(words.trim(), hits);
  if (hits.size) void vscode.commands.executeCommand("edgequest.gameQuests.focus");
}

/** Filter: narrows what a view shows by exactly the words typed, in a row's path or name. */
async function askFilter(title: string, current: string): Promise<string | undefined> {
  return vscode.window.showInputBox({ title, value: current, prompt: "Words in the path or name, all of them, in any order. The rows stay in their folders; clearing the filter shows everything again." });
}

async function checkMod(target?: vscode.Uri): Promise<void> {
  let uri = target;
  if (!uri) {
    const picked = await vscode.window.showOpenDialog({
      canSelectFiles: true,
      canSelectFolders: true,
      canSelectMany: false,
      title: "A quest mod to check: its .archive (with the .xl beside it), a WolvenKit project folder, or a folder of extracted files",
      filters: { "Mod archive": ["archive"], "All files": ["*"] },
    });
    uri = picked?.[0];
  }
  if (!uri) return;
  const chosen = uri.fsPath;
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `EDGEquest: checking ${chosen.slice(chosen.lastIndexOf("\\") + 1)}` }, async () => {
    try {
      const bridge = await bridgeNow();
      const mod = chosen.toLowerCase().endsWith(".archive") ? await modFromArchive(bridge, chosen) : modFromFolder(chosen);
      const result = await checkQuestMod(mod, bridge, index);
      const doc = await vscode.workspace.openTextDocument({ language: "markdown", content: checkMarkdown(chosen.slice(chosen.lastIndexOf("\\") + 1), result) });
      await vscode.window.showTextDocument(doc, { preview: true });
      await vscode.commands.executeCommand("markdown.showPreview", doc.uri);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      log(`Check failed: ${msg}`);
      void vscode.window.showErrorMessage(`EDGEquest could not check ${chosen}: ${msg}`);
    }
  });
}

/** Projects whose made files were opened: a made phase's scenes are game paths inside the project. */
const madeRoots = new Set<string>();

/** The file on disk a path stands for: itself when it is one, else a project's own file under source/archive. */
function localFile(p: string): string | undefined {
  if (/^[a-z]:[\\/]/i.test(p)) return p;
  for (const root of madeRoots) {
    const f = path.join(root, "source", "archive", p);
    if (fs.existsSync(f)) return f;
  }
  return undefined;
}

/** The story file a command is about: the one given (a file, or a Project view item), or the active
 *  editor's or Storyboard's. */
function storyTarget(given?: vscode.Uri | { file?: string }): vscode.Uri | undefined {
  const uri = given instanceof vscode.Uri ? given : given?.file ? vscode.Uri.file(given.file) : undefined;
  if (uri && isStoryFile(uri)) return uri;
  const editor = vscode.window.activeTextEditor?.document.uri;
  if (editor && isStoryFile(editor)) return editor;
  const tab = vscode.window.tabGroups.activeTabGroup.activeTab?.input as { uri?: vscode.Uri } | undefined;
  return tab?.uri && isStoryFile(tab.uri) ? tab.uri : undefined;
}

let storyboards: StoryboardEditor | undefined;

/** A wiki page in a tab of the editor's integrated browser, which has its own Open in External Browser (the
 *  owner's word, 2026-12-22); the system browser where the editor has none (an older VS Code). */
async function openWiki(url: string): Promise<void> {
  // The integrated browser (the owner's word, 2026-12-22), else VS Code's Simple Browser, else the system browser.
  for (const command of ["workbench.action.browser.open", "simpleBrowser.show"]) {
    try {
      await vscode.commands.executeCommand(command, url);
      return;
    } catch { /* not in this editor */ }
  }
  await vscode.env.openExternal(vscode.Uri.parse(url));
}

/** Copies a game scene into a quest: which scene, which quest and which beat, asking for what is not given. The
 *  story file gets the scene and a step that plays it; making the quest copies the file. */
async function copyScene(given: { from?: string; file?: string; beat?: string }, projects: string[]): Promise<void> {
  let from = given.from;
  if (!from) {
    const scenes = (await listGameFiles(await bridgeNow(), ".scene")).filter((p) => !/\\versions\\/i.test(p));
    const pick = await vscode.window.showQuickPick(scenes.map((p) => ({ label: p.slice(p.lastIndexOf("\\") + 1).replace(/\.scene$/i, ""), description: p })), {
      title: "Copy which game scene?", placeHolder: "Part of its name or its path. Search and the quest pages show what is in them", matchOnDescription: true,
    });
    if (!pick) return;
    from = pick.description;
  }
  const files = given.file ? [given.file] : projects.flatMap(storyFilesIn);
  if (!files.length) return void vscode.window.showInformationMessage("Copy Scene puts the scene into one of your quests, and the open project has none yet: start one with New Quest.");
  const file = files.length === 1 ? files[0] : (await vscode.window.showQuickPick(files.map((f) => ({ label: path.basename(f), description: path.dirname(f), file: f })), { title: "Copy it into which quest?" }))?.file;
  if (!file) return;
  const doc = await vscode.workspace.openTextDocument(file);
  const story = readStory(doc.getText()).story;
  if (!story) throw new Error(`${path.basename(file)} has problems to fix first: they are listed on its Storyboard.`);
  const beat = given.beat ?? (story.beats.length === 1 ? story.beats[0].name : (await vscode.window.showQuickPick(story.beats.map((b) => ({ label: b.objective, description: b.name })), { title: "In which beat does it play?", placeHolder: "It plays after the beat's other steps, before the quest ends there" }))?.description);
  if (!beat) return;
  const info = await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: "EDGEquest: reading the scene" }, async () => readGameScene(await bridgeNow(), from!, index));
  if (!info.exits.length) throw new Error("it has no way out, so the quest would stop in it. Pick another scene.");
  const name = await vscode.window.showInputBox({
    title: "Copy Scene", value: copyName(from, story.scenes.keys()), prompt: "Its name in your quest: lower case letters, digits and _",
    validateInput: (v) => (/^[a-z][a-z0-9_]*$/.test(v) ? story.scenes.has(v) ? "There is a scene with this name already." : undefined : "Lower case letters, digits and _, starting with a letter."),
  });
  if (!name) return;
  const edit = new vscode.WorkspaceEdit();
  edit.replace(doc.uri, new vscode.Range(0, 0, doc.lineCount, 0), addStep(addCopy(doc.getText(), name, from), beat, { scene: name }));
  await vscode.workspace.applyEdit(edit);
  log(`Copy Scene: ${copyWords(name, info)}`);
  // Saving makes the quest, which reads what the scene brings along onto its beat's page.
  await doc.save();
  await vscode.commands.executeCommand("vscode.openWith", doc.uri, StoryboardEditor.viewType);
  storyboards?.show(doc.uri, beat);
  void vscode.window.showInformationMessage(`${name} is in ${path.basename(file)}, in the beat ${beat}. Its page shows where each way out goes and what it still has from its old quest. It is a copy of the game's own scene: say so when you share your mod.`);
}

async function setGameFolder(): Promise<void> {
  const picked = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, title: "Your Cyberpunk 2077 folder (the one holding bin, archive and r6)" });
  const dir = picked?.[0]?.fsPath;
  if (!dir) return;
  if (!isGameFolder(dir)) return void vscode.window.showErrorMessage(`${dir} is not a Cyberpunk 2077 folder: it has no bin\\x64\\Cyberpunk2077.exe.`);
  await vscode.workspace.getConfiguration("edgequest").update("gamePath", dir, vscode.ConfigurationTarget.Global);
  void refresh();
}

export function activate(context: vscode.ExtensionContext): EDGEquestApi {
  output = vscode.window.createOutputChannel("EDGEquest");
  // The MCP server for assistants: at its fixed path, and seen by the editor's own agents where it has MCP support.
  // An F5 window leaves the file alone, so a development build never changes the server the modder's assistant runs.
  if (context.extensionMode !== vscode.ExtensionMode.Development) installServer(context.extensionPath, log);
  context.subscriptions.push(...registerWithEditor(String(context.extension.packageJSON.version), log));
  // REDcode's Stop REDbridge: EDGEquest's own REDbridge ends when it is not in use (#14). REDcode's shared one is REDcode's.
  context.subscriptions.push(answerFree(() => ownBridge, () => vscode.workspace.name, log));
  tree = new QuestTree();
  view = vscode.window.createTreeView("edgequest.gameQuests", { treeDataProvider: tree, showCollapseAll: true });
  view.onDidExpandElement((e) => tree.folderOpened(e.element as TreeNode, true));
  view.onDidCollapseElement((e) => tree.folderOpened(e.element as TreeNode, false));
  tree.onState = (s) => {
    view.description = s.description;
    view.message = s.message;
    void vscode.commands.executeCommand("setContext", "edgequest.searching", s.searching);
    void vscode.commands.executeCommand("setContext", "edgequest.filtering", s.filtering);
  };
  pages = new QuestPages({
    json: async (gamePath) => {
      const b = await bridgeNow();
      const file = localFile(gamePath);
      return JSON.parse((file ? await b.fileToJson(file) : await b.toJson(gamePath)).json ?? "null");
    },
    local: localFile,
    index: () => index,
    copyScene: (from) => void vscode.commands.executeCommand("edgequest.copyScene", { from }),
    sectorView: () => sectorPlaces.available(),
    showInSectorView: (game, place) => void sectorPlaces.show({ game }, place),
    log,
  });
  // Show in Sector View: where a quest happens, in REDcode's 3D sector view (design, agreed 2026-12-30).
  const sectorPlaces = new SectorPlaces({
    api: () => redcode()?.sectorView,
    extensionId: context.extension.id,
    index: () => index,
    bridge: bridgeNow,
    openBeat: (file, beat) => {
      const uri = vscode.Uri.file(file);
      if (beat) storyboards?.show(uri, beat);
      void vscode.commands.executeCommand("vscode.openWith", uri, StoryboardEditor.viewType);
    },
    openGame: (gamePath) => void pages.open(gamePath),
    openStories: () => storyboards?.openFiles().map((u) => u.fsPath) ?? [],
    log,
  });
  // REDcode may start after EDGEquest: once its sector view is there, register and show the buttons.
  const sectorReady = () => {
    if (!sectorPlaces.ensure()) return;
    storyboards?.redrawAll();
  };
  context.subscriptions.push(sectorPlaces, vscode.extensions.onDidChange(sectorReady));
  setTimeout(sectorReady, 5000);
  const maker = new QuestMaker({ bridge: bridgeNow, index: () => index, log });
  // A story file changed outside the editor (an assistant wrote it): its problems in the Problems panel too, as a
  // save in the editor gives them (EDGEweb, 2027-01-02). A file open with unsaved changes is the editor's to check.
  // A save in the editor fires the watcher too: make gives that one its problems and quest_check's, so it is skipped.
  const storyWatcher = vscode.workspace.createFileSystemWatcher("**/*.{quest,happening}.yaml");
  const savedAt = new Map<string, number>();
  const recheck = (uri: vscode.Uri) => {
    if (Date.now() - (savedAt.get(uri.toString()) ?? 0) < 2000) return;
    if (vscode.workspace.textDocuments.some((d) => d.uri.toString() === uri.toString() && d.isDirty)) return;
    maker.recheck(uri);
  };
  context.subscriptions.push(storyWatcher, storyWatcher.onDidChange(recheck), storyWatcher.onDidCreate(recheck),
    vscode.workspace.onWillSaveTextDocument((e) => savedAt.set(e.document.uri.toString(), Date.now())));
  const projects = new ProjectTree(() => redcode()?.project?.()?.dir);
  const projectView = vscode.window.createTreeView("edgequest.project", { treeDataProvider: projects });
  projectView.onDidExpandElement((e) => projects.rowOpened(e.element, true));
  projectView.onDidCollapseElement((e) => projects.rowOpened(e.element, false));
  projects.onState = (s) => {
    projectView.description = s.description;
    projectView.message = s.message;
    void vscode.commands.executeCommand("setContext", "edgequest.projectFiltering", s.filtering);
  };
  const refreshProjects = () => projects.later();
  // The Library view, below the Project view: quests kept in the EDGE Library every EDGE tool shares.
  const library = new LibraryTree();
  projects.libraryItems = () => library.items;
  library.onDidChangeTreeData(() => projects.later());
  context.subscriptions.push(library, vscode.window.createTreeView("edgequest.library", { treeDataProvider: library }));
  registerLibrary(context, { library, projects: () => projects.projects(), refreshProjects, gameFolder: () => redcode()?.gamePath(), log });
  // REDcode finds its project while it activates: read it once after activate(), then follow its changes.
  // Without REDcode (or when it could not start) the view shows workspace folders that are projects.
  const rc = vscode.extensions.getExtension<REDcodeApi>("edgemodders.redcode-cyberpunk");
  if (rc) void Promise.resolve(rc.isActive ? rc.exports : rc.activate()).then((api) => {
    if (api?.apiVersion !== 1) return;
    if (typeof api.onDidChangeProject === "function") context.subscriptions.push(api.onDidChangeProject(refreshProjects));
    projects.refresh();
  }, () => undefined);
  projects.refresh();
  /** A made file opens as Made Files opens it: a phase or scene in plain words, the rest as text or raw. */
  const openMade = (file: string, story: string) => {
    madeRoots.add(path.dirname(story));
    if (!fs.existsSync(file)) return void vscode.window.showWarningMessage(`${path.basename(file)} is no longer in the project: make the quest again to write it.`);
    if (/\.(questphase|quest|scene)$/i.test(file)) return void pages.open(file);
    if (/\.(xl|yaml)$/i.test(file)) return void vscode.window.showTextDocument(vscode.Uri.file(file));
    void openRaw(file);
  };
  const rowFile = (n?: { file?: string } | vscode.Uri) => (n instanceof vscode.Uri ? n.fsPath : n?.file);
  context.subscriptions.push(
    output,
    view,
    vscode.commands.registerCommand("edgequest.showLog", () => output.show()),
    // The book in the side bar's top header (EDGEkit only, from its next release): the wiki's front page for EDGEquest.
    vscode.commands.registerCommand("edgequest.openWiki", () => openWiki(WikiBase + WikiHome)),
    // A book on each view and on EDGEquest's editor tabs opens the wiki page on what it shows (#11).
    ...Object.entries(WikiPages).map(([v, page]) => vscode.commands.registerCommand(`edgequest.wiki.${v}`, () => openWiki(WikiBase + page))),
    vscode.commands.registerCommand("edgequest.wiki.editor", () => {
      const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
      const input = tab?.input;
      const viewType = input instanceof vscode.TabInputCustom || input instanceof vscode.TabInputWebview ? input.viewType : undefined;
      return openWiki(WikiBase + wikiPageForTab(viewType, tab?.label));
    }),
    vscode.commands.registerCommand("edgequest.connectAssistant", () => connectAssistant(context, output)),
    vscode.commands.registerCommand("edgequest.refresh", () => refresh()),
    vscode.commands.registerCommand("edgequest.rebuildIndex", () => refresh(true)),
    vscode.commands.registerCommand("edgequest.setGameFolder", setGameFolder),
    vscode.commands.registerCommand("edgequest.find", findQuest),
    // The same buttons while a search or a filter is on, with a filled icon (the EDGE rules of 2026-12-25 and 2026-12-28).
    vscode.commands.registerCommand("edgequest.findOn", () => vscode.commands.executeCommand("edgequest.find")),
    vscode.commands.registerCommand("edgequest.filterOn", () => vscode.commands.executeCommand("edgequest.filter")),
    vscode.commands.registerCommand("edgequest.filterProjectOn", () => vscode.commands.executeCommand("edgequest.filterProject")),
    vscode.commands.registerCommand("edgequest.clearSearch", () => tree.setSearch("")),
    vscode.commands.registerCommand("edgequest.filter", async () => { const f = await askFilter("Filter the game's quests", tree.filterText); if (f !== undefined) tree.setFilter(f); }),
    vscode.commands.registerCommand("edgequest.clearFilter", () => tree.setFilter("")),
    vscode.commands.registerCommand("edgequest.filterProject", async () => { const f = await askFilter("Filter the project's quests", projects.filterText); if (f !== undefined) projects.setFilter(f); }),
    vscode.commands.registerCommand("edgequest.clearProjectFilter", () => projects.setFilter("")),
    vscode.commands.registerCommand("edgequest.check", checkMod),
    vscode.commands.registerCommand("edgequest.open", (gamePath: string) => pages.open(gamePath)),
    vscode.commands.registerCommand("edgequest.copyScene", (o?: { from?: string; file?: string; beat?: string }) =>
      copyScene(o ?? {}, projects.projects()).catch((e) => {
        const msg = e instanceof Error ? e.message : String(e);
        log(`Copy Scene: ${msg}`);
        void vscode.window.showErrorMessage(`EDGEquest could not copy the scene: ${msg}`);
      })),
    maker,
    projectView,
    vscode.commands.registerCommand("edgequest.newQuest", () => newQuest(projects, () => settings("edgequest.author"))),
    vscode.commands.registerCommand("edgequest.newHappening", () => newQuest(projects, () => settings("edgequest.author"), true)),
    vscode.commands.registerCommand("edgequest.refreshProjects", () => projects.refresh()),
    projects,
    vscode.commands.registerCommand("edgequest.openMadeFile", (n?: { file?: string; story?: string }) => n?.file && n.story && openMade(n.file, n.story)),
    vscode.commands.registerCommand("edgequest.reveal", (n?: { file?: string } | vscode.Uri) => {
      const file = rowFile(n);
      if (file) void vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(file));
    }),
    vscode.commands.registerCommand("edgequest.copyPath", async (n?: { file?: string } | vscode.Uri) => {
      const file = rowFile(n);
      if (file) await vscode.env.clipboard.writeText(file);
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(refreshProjects),
    vscode.window.registerCustomEditorProvider(StoryboardEditor.viewType, storyboards = new StoryboardEditor(context, log, async () => {
      const contacts = await gameContacts(await bridgeNow(), cacheDir);
      return contacts.map((c) => ({ id: c.id, name: contactName(c, index?.journal), rejectable: c.rejectable })).sort((a, b) => a.name.localeCompare(b.name));
    }, () => sectorPlaces.available()), { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand("edgequest.showInSectorView", (o?: { file?: string; game?: string; place?: string }) => {
      const source: PlaceSource | undefined = o?.file ? { file: o.file } : o?.game ? { game: o.game } : undefined;
      if (!source || !o?.place) return void vscode.window.showInformationMessage("Show in Sector View works from a place on a beat's page, or on a game quest's page.");
      return sectorPlaces.show(source, o.place);
    }),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (isStoryFile(doc.uri) && vscode.workspace.getConfiguration("edgequest").get<boolean>("makeOnSave", true)) void maker.make(doc.uri);
    }),
    vscode.commands.registerCommand("edgequest.make", async (uri?: vscode.Uri | { file?: string }) => {
      const target = storyTarget(uri);
      if (!target) return void vscode.window.showInformationMessage("Make Quest works on a story file (<id>.quest.yaml, or a happening's <id>.happening.yaml): open one first.");
      const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === target.toString());
      // Saving makes the quest already when making on save is on.
      if (doc?.isDirty && (await doc.save()) && vscode.workspace.getConfiguration("edgequest").get<boolean>("makeOnSave", true)) return;
      await maker.make(target, true);
    }),
    vscode.commands.registerCommand("edgequest.madeFiles", async (uri?: vscode.Uri | { file?: string }) => {
      const target = storyTarget(uri);
      if (!target) return;
      const file = target.fsPath;
      const id = readStory(fs.readFileSync(file, "utf8")).story?.id ?? idOfStoryFile(file);
      const files = madeFiles(file, id);
      if (!files.length) return void vscode.window.showInformationMessage(`${path.basename(file)} has not been made yet: save it, or run Make Quest.`);
      const pick = await vscode.window.showQuickPick(files.map((f) => ({ label: path.basename(f), description: path.relative(path.dirname(file), path.dirname(f)), file: f })), { title: `Made from ${path.basename(file)}`, placeHolder: "A phase or scene opens in plain words; the rest open as they are" });
      if (!pick) return;
      openMade(pick.file, file);
    }),
    vscode.commands.registerCommand("edgequest.openStoryboard", (uri?: vscode.Uri) => {
      const target = uri ?? vscode.window.activeTextEditor?.document.uri;
      if (target) void vscode.commands.executeCommand("vscode.openWith", target, StoryboardEditor.viewType);
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("edgequest") || e.affectsConfiguration("redcode.gamePath") || e.affectsConfiguration("redcode.bridgePath")) void refresh();
    }),
  );
  void refresh();
  return {
    apiVersion: 1,
    writeSpeakingFiles: async (request) => {
      const r = await writeSpeakingFiles(await bridgeNow(), request);
      log(`writeSpeakingFiles: ${r.files.length} files written under ${request?.outDir}, ${r.errors.length} errors, ${r.warnings.length} warnings`);
      for (const e of [...r.errors, ...r.warnings]) log(`  ${e}`);
      return r;
    },
  };
}

export function deactivate(): void {
  ownBridge?.stop();
}
