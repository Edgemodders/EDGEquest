// The Storyboard: the main editor of a story file (<id>.quest.yaml), agreed 2026-10-23. The quest's beats
// as cards titled with their objectives, arrows to the beats that follow (labelled with the choice that
// leads there), and a page per beat with its steps, scenes, lines and how each line is spoken. Every edit
// is a change to the story file's text (comments kept), so undo, save and the YAML stay the source; the
// YAML is one click away.

import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import {
  type BoardModel, setPath, setHappening, type HappeningField, addBeat, addOption, addScene, assignVoiceIds, boardModel, convertToBeats, deleteBeat, edgewaveLines, insertItem, moveItem, moveOption, readStory, readVoiceRecord, removeItem, removeOption, setOption, type OptionChange,
  renameObjective, renameOption, sceneLines, setCall, setChoiceGo, setExit, setLine, setLineVoice, setThen, setTodoDone,
  takeBackTakes, voiceArchiveDir, soundOnProblem, StoryEditError, placeBlock, forgetBoardPlaces,
} from "./core";

type Path = (string | number)[];

/** Where the Storyboard keeps whether its header is folded to one row. */
const HeadHiddenKey = "edgequest.storyboard.headHidden";

type Message =
  | { type: "ready" }
  // The beat page in a tab of its own (the owner, 2026-12-26, as REDcode's sector tree's To Tab).
  | { type: "selected"; beat: string }
  | { type: "toTab" }
  | { type: "fromTab" }
  // The header folded to one row by Hide, kept for every story (the webview's own state goes with its tab).
  | { type: "prefs"; headHidden: boolean }
  // A block moved by hand, and Layout, which forgets every place kept.
  | { type: "place"; beat: string; x: number; y: number }
  | { type: "layout" }
  | { type: "yaml"; line?: number }
  | { type: "addBeat"; after?: string }
  | { type: "rename"; beat: string }
  | { type: "delete"; beat: string }
  | { type: "go"; option: Path; beat?: string }
  | { type: "then"; beat: string; then: string }
  | { type: "voice"; line: Path; direction: string; say: string }
  | { type: "todo"; index: number; done: boolean }
  | { type: "convert" }
  | { type: "generate"; scene: string; line?: Path }
  | { type: "make" }
  | { type: "made" }
  | { type: "sectorView"; place: string }
  | { type: "happening"; field: HappeningField; value: string | number | boolean | undefined }
  | { type: "insert"; list: Path; index: number; what: "line" | "choice"; speaker?: string }
  | { type: "move"; list: Path; from: number; to: number }
  | { type: "remove"; list: Path; index: number; what: string }
  | { type: "line"; line: Path; speaker?: string; text?: string }
  | { type: "addOption"; choice: Path }
  | { type: "renameOption"; choice: Path; option: string; to: string }
  | { type: "moveOption"; choice: Path; option: string; by: number }
  | { type: "removeOption"; choice: Path; option: string }
  | { type: "optionKind"; option: Path; change: OptionChange }
  | { type: "addStep"; beat: string }
  | { type: "caller"; scene: string }
  | { type: "exit"; scene: string; exit: string; beat: string }
  | { type: "openScene"; path: string }
  | { type: "addSound"; list: Path; index: number }
  | { type: "editSound"; at: Path; kind: "music" | "sound"; event: string }
  | { type: "soundOn"; at: Path; on: string }
  | { type: "moveStep"; beat: string; from: number; to: number }
  | { type: "removeStep"; beat: string; index: number };

/** The part of EDGEwave's API (version 1: the EDGEwave #5 and #7 contracts) EDGEquest uses. */
interface EDGEwaveApi {
  readonly apiVersion: 1;
  voiceLines(o: { quest: string; lines: ReturnType<typeof edgewaveLines>; archiveDir?: string; project?: string }): Promise<unknown>;
  /** The project's own sounds (with `project`), then the game's events. */
  soundEvents?(o: { query?: string; music?: boolean; quest?: boolean; limit?: number; project?: string }): Promise<{ name: string; loops: boolean; min: number; max: number; tags: string[]; music: boolean; quest: boolean; project?: { type: string; file?: string }; replaces?: boolean }[]>;
  /** `show: false` plays at once with no tab (EDGEwave #8, Windows); otherwise the Hear panel. */
  /** inGame: plays in the running game through REDnode (a music cue lives in the game's sound banks). */
  playEvent?(o: { name: string; project?: string; show?: boolean; inGame?: boolean }): Promise<{ ok: true } | { ok: false; reason: string }>;
  /** Stops what playEvent plays with show: false. Not in builds before EDGEwave #8. */
  stopSound?(): Promise<void> | void;
}

/** EDGEwave's API when it is installed and can be asked; undefined otherwise. */
async function edgewave(): Promise<EDGEwaveApi | undefined> {
  const ext = vscode.extensions.getExtension<EDGEwaveApi>("edgemodders.edgewave");
  if (!ext) return undefined;
  const api = ext.isActive ? ext.exports : await ext.activate().then((a) => a, () => undefined);
  return api?.apiVersion === 1 ? api : undefined;
}

export class StoryboardEditor implements vscode.CustomTextEditorProvider {
  static readonly viewType = "edgequest.storyboard";

  /** contacts: who can call V, from the game. */
  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly log: (line: string) => void,
    private readonly contacts: () => Promise<{ id: string; name: string; rejectable: boolean }[]>,
    /** Whether REDcode's sector view takes EDGEquest's places now (REDcode #35): then beats have Show in Sector View. */
    private readonly sectorView: () => boolean = () => false,
  ) {}

  /** Beats to show when a story's Storyboard next draws, by file; and how to draw the open ones again. */
  private readonly showNext = new Map<string, string>();
  private readonly open = new Map<string, () => void>();

  /** Shows a beat's page on a story's Storyboard: now when it is open, else once it opens. */
  show(uri: vscode.Uri, beat: string): void {
    this.showNext.set(uri.toString(), beat);
    this.open.get(uri.toString())?.();
  }

  /** The story files open on a Storyboard now. */
  openFiles(): vscode.Uri[] {
    return [...this.open.keys()].map((k) => vscode.Uri.parse(k));
  }

  /** Draws every open Storyboard again, such as when REDcode's sector view becomes available. */
  redrawAll(): void {
    for (const draw of this.open.values()) draw();
  }

  /** Picks who calls V. */
  private async pickCaller(): Promise<string | undefined> {
    const items = this.contacts().then((all) => all.map((c) => ({ label: c.name, description: c.id, detail: c.rejectable ? undefined : "V cannot reject their call", id: c.id })));
    return (await vscode.window.showQuickPick(items, { title: "Who calls V?", placeHolder: "Search: Judy, Regina, fixer names...", matchOnDescription: true }))?.id;
  }

  async resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): Promise<void> {
    const media = vscode.Uri.joinPath(this.context.extensionUri, "media");
    const project = path.dirname(document.uri.fsPath);
    // EDGEwave's takes, played on the beat page (EDGEquest #7).
    const takes = vscode.Uri.file(path.join(project, "source", "raw", "edgewave"));
    panel.webview.options = { enableScripts: true, localResourceRoots: [media, takes] };
    panel.webview.html = this.html(panel.webview, media);
    const key = document.uri.toString();
    // The Storyboard, and the beat page when it is in a tab of its own: both draw the same model.
    const views = new Set<vscode.Webview>([panel.webview]);
    const post = () => {
      try {
        const show = this.showNext.get(key), model = boardModel(document.getText(), document.uri.fsPath);
        const prefs = { headHidden: this.context.globalState.get<boolean>(HeadHiddenKey, false), sectorView: this.sectorView() };
        for (const v of views) void v.postMessage({ type: "model", show, prefs, model: withTakeUris(model, project, v) });
        this.showNext.delete(key);
      } catch (e) {
        this.log(`Storyboard: ${e instanceof Error ? e.message : String(e)}`);
      }
    };
    // The beat last chosen on either, for a tab that opens after it was chosen.
    let current: string | undefined;
    const others = (from: vscode.Webview, m: unknown) => { for (const v of views) if (v !== from) void v.postMessage(m); };
    const attach = (view: vscode.Webview) => view.onDidReceiveMessage((m: Message) => {
      // The two follow each other's beat; To Tab opens the page's tab, or shows it when it is open.
      if (m.type === "selected") { current = m.beat; return others(view, { type: "select", beat: m.beat }); }
      if (m.type === "toTab") return openTab();
      if (m.type === "fromTab") return this.tabs.get(key)?.dispose();
      if (m.type === "ready" && view === panel.webview) void view.postMessage({ type: "tab", open: this.tabs.has(key) });
      void this.handle(m, document, post).catch((e) => {
        const msg = e instanceof Error ? e.message : String(e);
        if (!(e instanceof StoryEditError)) this.log(`Storyboard: ${msg}`);
        void vscode.window.showWarningMessage(msg);
        post(); // what the page shows goes back to what the file says (EDGEweb, 2027-01-02)
      });
      // A new tab hears the beat chosen once its page listens (a message sent before that is lost), after its model.
      if (m.type === "ready" && view !== panel.webview && current) void view.postMessage({ type: "select", beat: current });
    });
    const openTab = () => {
      const open = this.tabs.get(key);
      if (open) return open.reveal();
      const tab = vscode.window.createWebviewPanel("edgequest.beatPage", `${path.basename(document.uri.fsPath)} · Beat page`,
        { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false }, { enableScripts: true, localResourceRoots: [media, takes], retainContextWhenHidden: true });
      // A light and a dark file: a tab's icon gets no currentColor, so activity.svg drew black on a dark tab (EDGEweb, 2026-12-28).
      tab.iconPath = { light: vscode.Uri.joinPath(this.context.extensionUri, "images", "tab-light.svg"), dark: vscode.Uri.joinPath(this.context.extensionUri, "images", "tab-dark.svg") };
      tab.webview.html = this.html(tab.webview, media, "page");
      this.tabs.set(key, tab);
      // Kept here: a closed tab's .webview throws, so its close handler must not ask for it.
      const tabView = tab.webview;
      views.add(tabView);
      const sub = attach(tabView);
      void panel.webview.postMessage({ type: "tab", open: true });
      // Closed, by Back to the Storyboard or its own close: the Storyboard is told, so its page comes back. (The
      // handler asked the closed tab for its webview first, which threw, so the Storyboard never heard: the
      // owner's find of 2026-12-26, reproduced in VS Code.)
      tab.onDidDispose(() => {
        views.delete(tabView);
        if (this.tabs.get(key) === tab) this.tabs.delete(key);
        void Promise.resolve(panel.webview.postMessage({ type: "tab", open: false })).then(undefined, () => undefined);
        try { sub.dispose(); } catch { /* gone with its webview */ }
      });
    };
    let timer: NodeJS.Timeout | undefined;
    const later = () => { clearTimeout(timer); timer = setTimeout(post, 200); };
    // EDGEwave's record changes the lines' take status.
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(path.dirname(document.uri.fsPath), "source/raw/edgewave/voice/**/voice.json"));
    const subs = [
      vscode.workspace.onDidChangeTextDocument((e) => { if (e.document.uri.toString() === document.uri.toString()) later(); }),
      watcher, watcher.onDidChange(later), watcher.onDidCreate(later), watcher.onDidDelete(later),
    ];
    this.open.set(document.uri.toString(), post);
    panel.onDidDispose(() => {
      subs.forEach((s) => s.dispose());
      this.tabs.get(key)?.dispose(); // the beat page's tab goes with its Storyboard
      if (this.open.get(key) === post) this.open.delete(key);
    });
    attach(panel.webview);
  }

  /** The beat pages in tabs of their own, by story file. */
  private readonly tabs = new Map<string, vscode.WebviewPanel>();

  private async edit(document: vscode.TextDocument, change: (text: string) => string): Promise<void> {
    const next = change(document.getText());
    if (next === document.getText()) return;
    const edit = new vscode.WorkspaceEdit();
    edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), next);
    await vscode.workspace.applyEdit(edit);
  }

  private async handle(m: Message, document: vscode.TextDocument, post: () => void): Promise<void> {
    switch (m.type) {
      case "ready": return post();
      case "prefs": {
        // Every Storyboard open follows Hide and Show at once, not only when it next redraws (EDGEweb, 2026-12-28).
        await this.context.globalState.update(HeadHiddenKey, !!m.headHidden);
        for (const draw of this.open.values()) draw();
        return;
      }
      case "place":
      case "layout": {
        const id = readStory(document.getText()).story?.id;
        if (!id) return post();
        const project = path.dirname(document.uri.fsPath);
        if (m.type === "place") placeBlock(project, id, m.beat, { x: m.x, y: m.y });
        else forgetBoardPlaces(project, id);
        return post();
      }
      case "yaml": {
        const editor = await vscode.window.showTextDocument(document.uri, { viewColumn: vscode.ViewColumn.Beside, preview: false });
        if (m.line) {
          const at = new vscode.Position(Math.max(0, m.line - 1), 0);
          editor.selection = new vscode.Selection(at, at);
          editor.revealRange(new vscode.Range(at, at), vscode.TextEditorRevealType.InCenter);
        }
        return;
      }
      case "addBeat": {
        const objective = await vscode.window.showInputBox({ title: "New beat", prompt: "Its objective: what the journal tells the player to do", placeHolder: "Find out who left the shard" });
        if (!objective) return;
        return this.edit(document, (t) => addBeat(t, objective, m.after).text);
      }
      case "rename": {
        const current = readStory(document.getText()).story?.beats.find((b) => b.name === m.beat)?.objective;
        const objective = await vscode.window.showInputBox({ title: `Objective of ${m.beat}`, value: current, prompt: "What the journal tells the player to do" });
        if (!objective) return;
        return this.edit(document, (t) => renameObjective(t, m.beat, objective));
      }
      case "delete": {
        const ok = await vscode.window.showWarningMessage(`Delete the beat ${m.beat}? Anything that goes on to it will need another beat.`, { modal: true }, "Delete");
        if (ok !== "Delete") return;
        return this.edit(document, (t) => deleteBeat(t, m.beat));
      }
      case "go": return this.edit(document, (t) => setChoiceGo(t, m.option, m.beat || undefined));
      case "then": return this.edit(document, (t) => setThen(t, m.beat, m.then));
      case "voice": return this.edit(document, (t) => setLineVoice(t, m.line, { direction: m.direction, say: m.say }));
      case "todo": return this.edit(document, (t) => setTodoDone(t, m.index, m.done));
      case "convert": return this.edit(document, convertToBeats);
      case "generate": return this.generate(document, m.scene, m.line);
      case "make": return void vscode.commands.executeCommand("edgequest.make", document.uri);
      case "made": return void vscode.commands.executeCommand("edgequest.madeFiles", document.uri);
      case "sectorView": return void vscode.commands.executeCommand("edgequest.showInSectorView", { file: document.uri.fsPath, place: m.place });
      case "happening": return this.edit(document, (t) => setHappening(t, m.field, m.value));
      case "insert": {
        if (m.what === "line") {
          const words = await vscode.window.showInputBox({ title: "New line", prompt: `What ${m.speaker ?? "V"} says` });
          if (!words) return;
          return this.edit(document, (t) => insertItem(t, m.list, m.index, { [m.speaker ?? "V"]: words }));
        }
        const first = await vscode.window.showInputBox({ title: "New choice (1/2)", prompt: "The first option, as the player sees it", placeHolder: "Take the shard" });
        if (!first) return;
        const second = await vscode.window.showInputBox({ title: "New choice (2/2)", prompt: "The second option (more can be added after)", placeHolder: "Leave it" });
        const options: Record<string, unknown[]> = { [first.trim()]: [] };
        if (second?.trim() && second.trim() !== first.trim()) options[second.trim()] = [];
        return this.edit(document, (t) => insertItem(t, m.list, m.index, { choice: options }));
      }
      case "move": return this.edit(document, (t) => moveItem(t, m.list, m.from, m.to));
      case "remove": {
        if (m.what === "choice") {
          const ok = await vscode.window.showWarningMessage("Delete this choice, with its options and everything in them?", { modal: true }, "Delete");
          if (ok !== "Delete") return;
        }
        return this.edit(document, (t) => removeItem(t, m.list, m.index));
      }
      case "line": return this.edit(document, (t) => setLine(t, m.line, { speaker: m.speaker, text: m.text }));
      case "addOption": {
        const option = await vscode.window.showInputBox({ title: "New option", prompt: "As the player sees it" });
        if (!option) return;
        return this.edit(document, (t) => addOption(t, m.choice, option));
      }
      case "renameOption": return this.edit(document, (t) => renameOption(t, m.choice, m.option, m.to));
      case "moveOption": return this.edit(document, (t) => moveOption(t, m.choice, m.option, m.by));
      case "removeOption": {
        const ok = await vscode.window.showWarningMessage(`Delete the option "${m.option}", with everything in it?`, { modal: true }, "Delete");
        if (ok !== "Delete") return;
        return this.edit(document, (t) => removeOption(t, m.choice, m.option));
      }
      case "optionKind": return this.edit(document, (t) => setOption(t, m.option, m.change));
      case "addStep": return this.addStep(document, m.beat);
      case "exit": return this.edit(document, (t) => setExit(t, m.scene, m.exit, m.beat || undefined));
      case "openScene": return void vscode.commands.executeCommand("edgequest.open", m.path);
      case "caller": {
        const who = await this.pickCaller();
        if (who) return this.edit(document, (t) => setCall(t, m.scene, who));
        return;
      }
      case "addSound": {
        const event = await pickSound("sound", path.dirname(document.uri.fsPath), undefined, true);
        if (!event) return;
        return this.edit(document, (t) => insertItem(t, m.list, m.index, { sound: event }));
      }
      case "editSound": {
        const event = await pickSound(m.kind, path.dirname(document.uri.fsPath), m.event, m.at[0] === "scenes");
        if (!event || event === m.event) return;
        return this.edit(document, (t) => setPath(t, [...m.at, m.kind], event));
      }
      // V is the default, so on: V is left out of the file.
      // A value that is not V or a NodeRef is not written: written, it would be a problem that hides the board,
      // and the box that caused it with it. The box keeps the text to correct.
      case "soundOn": {
        const wrong = m.on ? soundOnProblem(m.on) : undefined;
        if (wrong) { void vscode.window.showWarningMessage(`Not saved: ${wrong}`); return; }
        return this.edit(document, (t) => setPath(t, [...m.at, "on"], m.on && !/^v$/i.test(m.on) ? m.on : undefined));
      }
      case "moveStep": return this.edit(document, (t) => moveItem(t, ["beats", m.beat, "steps"], m.from, m.to));
      case "removeStep": return this.edit(document, (t) => removeItem(t, ["beats", m.beat, "steps"], m.index));
    }
  }

  /** Adds a step to a beat, asking what kind; a new step goes before the beat's ending, if it has one. */
  private async addStep(document: vscode.TextDocument, beat: string): Promise<void> {
    const story = readStory(document.getText()).story;
    const b = story?.beats.find((x) => x.name === beat);
    if (!story || !b) throw new StoryEditError("Fix the story file's problems first: they are listed above the beat's page.");
    const ending = b.steps.findIndex((s) => s.kind === "done" || s.kind === "failed");
    const kinds: (vscode.QuickPickItem & { step: string })[] = [
      { label: "$(location) Arrive at a place", detail: "Waits until V is inside the place's trigger area", step: "arrive" },
      { label: "$(comment-discussion) Play a scene", detail: "Lines and choices, here or in a new scene", step: "scene" },
      { label: "$(device-mobile) Phone call", detail: "Someone calls V: one of the game's contacts, with their picture. It rings again when V rejects it", step: "call" },
      { label: "$(copy) Copy a game scene", detail: "One of the game's own scenes, with its voice and subtitles, played by your quest", step: "copy" },
      { label: "$(watch) Wait", detail: "A number of seconds", step: "wait" },
      { label: "$(symbol-variable) Set a fact", detail: "Remember something for later; the quest's id is put in front", step: "set" },
      { label: "$(music) Music", detail: "Start or stop a music cue: the game's own, by name (a cue's _STOP ends it)", step: "music" },
      { label: "$(unmute) Sound", detail: "Play a sound: one of the game's, or a custom sound made with EDGEwave. It plays on V; its on box can name a thing in the world instead", step: "sound" },
      ...(ending < 0 ? [{ label: "$(pass) The quest succeeds", detail: "Ends the quest here", step: "done" }, { label: "$(error) The quest fails", detail: "Ends the quest here", step: "failed" }] : []),
    ];
    const pick = await vscode.window.showQuickPick(kinds, { title: `New step in ${b.objective}` });
    const sceneName = (title: string, value?: string) => vscode.window.showInputBox({
      title, value, prompt: "Its name: lower case letters, digits and _",
      validateInput: (v) => (/^[a-z][a-z0-9_]*$/.test(v) ? story.scenes.has(v) ? "There is a scene with this name already." : undefined : "Lower case letters, digits and _, starting with a letter."),
    });
    if (!pick) return;
    let step: unknown, scene: string | undefined, call: string | undefined;
    switch (pick.step) {
      case "arrive": {
        const places = [...story.places.keys()];
        if (!places.length) throw new StoryEditError("The story has no places yet: add one under places: in the YAML (a game map marker), then arrive there.");
        const place = places.length === 1 ? places[0] : await vscode.window.showQuickPick(places, { title: "Arrive where?" });
        if (!place) return;
        step = { arrive: place };
        break;
      }
      case "scene": {
        const NewScene = "$(add) New scene...";
        const chosen = await vscode.window.showQuickPick([NewScene, ...story.scenes.keys()], { title: "Which scene?" });
        if (!chosen) return;
        if (chosen === NewScene) {
          const name = await sceneName("New scene");
          if (!name) return;
          scene = name;
          step = { scene: name };
        } else step = { scene: chosen };
        break;
      }
      case "copy": return void (await vscode.commands.executeCommand("edgequest.copyScene", { file: document.uri.fsPath, beat }));
      case "call": {
        call = await this.pickCaller();
        if (!call) return;
        let free = `${call}_calls`;
        for (let n = 2; story.scenes.has(free); n++) free = `${call}_calls_${n}`;
        scene = await sceneName("New phone call", /^[a-z]/.test(free) ? free : `call_${free}`);
        if (!scene) return;
        step = { scene };
        break;
      }
      case "wait": {
        const s = await vscode.window.showInputBox({ title: "Wait", prompt: "Seconds", value: "3", validateInput: (v) => (Number(v) > 0 ? undefined : "A number of seconds, more than 0.") });
        if (!s) return;
        step = { wait: Number(s) };
        break;
      }
      case "set": {
        const fact = await vscode.window.showInputBox({ title: "Set a fact", prompt: "Its name: lower case letters, digits and _", validateInput: (v) => (/^[a-z][a-z0-9_]*$/.test(v) ? undefined : "Lower case letters, digits and _, starting with a letter.") });
        if (!fact) return;
        step = { set: fact };
        break;
      }
      case "music":
      case "sound": {
        const event = await pickSound(pick.step, path.dirname(document.uri.fsPath));
        if (!event) return;
        step = { [pick.step]: event };
        break;
      }
      default: step = pick.step;
    }
    const at = ending >= 0 ? ending : b.steps.length;
    return this.edit(document, (t) => insertItem(scene ? addScene(t, scene, undefined, call) : t, ["beats", beat, "steps"], at, step));
  }

  /** Voices a scene's lines, or one, through EDGEwave. A take is kept by the line's id, so every line gets a
   *  voice id first. */
  private async generate(document: vscode.TextDocument, scene: string, line?: Path): Promise<void> {
    if (!vscode.extensions.getExtension("edgemodders.edgewave")) {
      const pick = await vscode.window.showInformationMessage("Voice takes come from EDGEwave, the EDGE sound studio (edgemodders.edgewave). Install it to voice lines.", "Show EDGEwave");
      if (pick) void vscode.commands.executeCommand("workbench.extensions.search", "edgemodders.edgewave");
      return;
    }
    const project = path.dirname(document.uri.fsPath);
    await this.edit(document, (t) => {
      // First the lines whose voice id changed: they take their old takes back, not a new id.
      const s = readStory(t).story;
      return assignVoiceIds(s ? takeBackTakes(t, s, readVoiceRecord(project, s.id), project).text : t, true).text;
    });
    const story = readStory(document.getText()).story;
    const spec = story?.scenes.get(scene);
    if (!story || !spec) throw new StoryEditError("Fix the story file's problems first: they are listed at the top of the Storyboard.");
    let lines = sceneLines(story, spec);
    if (line) lines = lines.filter((l) => JSON.stringify(l.path) === JSON.stringify(line));
    if (!lines.length) return;
    const api = await edgewave();
    if (typeof api?.voiceLines === "function") {
      if (document.isDirty) await document.save();
      await api.voiceLines({ quest: story.id, lines: edgewaveLines(lines), archiveDir: voiceArchiveDir(story), project: path.dirname(document.uri.fsPath) });
      return;
    }
    // EDGEwave cannot be asked yet (EDGEwave #5): hand the line over by hand.
    const l = lines[0];
    await vscode.env.clipboard.writeText(l.voice?.say ?? l.text);
    void vscode.window.showInformationMessage(
      `This EDGEwave cannot voice lines for EDGEquest yet (its Voice Lines is coming). ${lines.length === 1 ? "The line is" : `The first of ${lines.length} lines is`} copied, as spoken: paste it into EDGEwave's Speak Line to hear it.`,
    );
  }

  /** The page; mode "page" draws only the beat page, for its tab. */
  private html(webview: vscode.Webview, media: vscode.Uri, mode: "board" | "page" = "board"): string {
    const nonce = Array.from({ length: 24 }, () => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 62)]).join("");
    const css = webview.asWebviewUri(vscode.Uri.joinPath(media, "storyboard.css"));
    const js = webview.asWebviewUri(vscode.Uri.joinPath(media, "storyboard.js"));
    // EDGEfx's button states, shared by the EDGE tools: after the Storyboard's own styles.
    const buttons = webview.asWebviewUri(vscode.Uri.joinPath(media, "buttons.css"));
    return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; media-src ${webview.cspSource};">
<link rel="stylesheet" href="${css}"><link rel="stylesheet" href="${buttons}"></head>
<body data-mode="${mode}"><div id="app"><p class="muted">Reading the story…</p></div>
<script nonce="${nonce}" src="${js}"></script></body></html>`;
  }
}

/** The model with each line's take files as URIs the webview can play; a take whose file is gone has none. */
function withTakeUris(model: BoardModel, project: string, webview: vscode.Webview): BoardModel {
  const uri = (rel?: string) => {
    if (!rel) return undefined;
    const file = path.resolve(project, rel);
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    // The time in the query: a take made again under the same name is not played from the cache.
    return stat?.isFile() ? webview.asWebviewUri(vscode.Uri.file(file)).with({ query: String(Math.round(stat.mtimeMs)) }).toString() : undefined;
  };
  for (const beat of Object.values(model.beats)) for (const scene of beat.scenes) for (const r of scene.rows) {
    if (r.kind !== "line") continue;
    r.female = uri(r.female);
    r.male = uri(r.male);
  }
  return model;
}

const EventName = /^[A-Za-z0-9_]+$/;

/** Picks a music cue or a sound event: the project's own sounds and the game's, through EDGEwave, with Play
 *  on each; without EDGEwave, by typing its name. */
async function pickSound(kind: "music" | "sound", project: string, current?: string, inScene = false): Promise<string | undefined> {
  const typeIt = () => vscode.window.showInputBox({
    title: kind === "music" ? "Music cue" : "Sound", value: current,
    prompt: kind === "music" ? "A music cue's event name, such as mus_q104_drone_flight_01_START (its _STOP ends it)" : "A sound event's name, such as sa_airdrop_package_land, or edgewave_<name> for a custom sound from EDGEwave",
    validateInput: (v) => (EventName.test(v.trim()) ? undefined : "Letters, digits and _."),
  }).then((v) => v?.trim());
  const api = await edgewave();
  if (!api?.soundEvents) return typeIt();
  const play: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon("play"), tooltip: "Play" };
  // A music cue is in the game's sound banks, which only the game plays: EDGEwave plays it in the running game.
  const playInGame: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon("play"), tooltip: "Play in the running game (music plays only there)" };
  const TypeName = "$(edit) Type a name...";
  const qp = vscode.window.createQuickPick<vscode.QuickPickItem>();
  qp.title = kind === "music"
    ? "Music cue (game events from EDGEwave)"
    : `Sound (this project's and the game's, from EDGEwave): it plays on V${inScene ? "" : " unless the step's on box names a thing in the world"}`;
  // Some events mute or duck the game's whole mix while trying them (EDGEquest #7, 2026-11-06).
  const quiet: vscode.QuickPickItem = { label: "If the game goes quiet, open the pause menu and come back", kind: vscode.QuickPickItemKind.Separator };
  qp.placeholder = kind === "music" ? "Search: q104 drone, start, stop..." : "Search: door, alarm, airdrop...";
  qp.matchOnDescription = true;
  // Play plays at once; where EDGEwave can only show its Hear panel, the list stays open while it plays,
  // until a sound is picked or Esc.
  qp.ignoreFocusOut = true;
  qp.value = current ?? "";
  let seq = 0;
  const search = async (q: string) => {
    const mine = ++seq;
    qp.busy = true;
    const found = await api.soundEvents!({ query: q, music: kind === "music" ? true : undefined, quest: !q && kind === "sound" ? true : undefined, limit: 200, project }).catch(() => []);
    if (mine !== seq) return;
    qp.busy = false;
    const secs = (e: { min: number; max: number }) => (e.max ? `${e.min === e.max ? e.max.toFixed(1) : `${e.min.toFixed(1)}–${e.max.toFixed(1)}`} s` : "");
    qp.items = [
      ...found.map((e) => ({
        label: e.name,
        description: [e.project ? (e.replaces ? "this project's, in place of the game's" : "this project's sound") : "", e.loops ? "loops" : "", secs(e), e.music && kind === "sound" ? "music" : ""].filter(Boolean).join(" · "),
        detail: e.tags.join(", ") || undefined, buttons: [e.music && !e.project ? playInGame : play],
      })),
      { label: TypeName, alwaysShow: true, description: "a name not listed" },
    ];
    // A separator at the top labels the whole list, so the note stays in view while searching.
    qp.items = [quiet, ...qp.items];
  };
  let timer: NodeJS.Timeout | undefined;
  qp.onDidChangeValue((v) => { clearTimeout(timer); timer = setTimeout(() => void search(v), 200); });
  qp.onDidTriggerItemButton(async (e) => {
    if (e.button === playInGame) {
      const r = await api.playEvent?.({ name: e.item.label, project, show: false, inGame: true });
      if (r && !r.ok) void vscode.window.showInformationMessage(`${e.item.label} is music, which plays only in the running game: ${r.reason}`);
      return;
    }
    let r = await api.playEvent?.({ name: e.item.label, project, show: false });
    // Builds before EDGEwave #8 ignore show and open the Hear panel; away from Windows, ask for the panel.
    if (r && !r.ok && process.platform !== "win32") r = await api.playEvent?.({ name: e.item.label, project });
    if (r && !r.ok) void vscode.window.showInformationMessage(r.reason);
  });
  void search(qp.value);
  const chosen = await new Promise<string | undefined>((resolve) => {
    qp.onDidAccept(() => { resolve(qp.selectedItems[0]?.label); qp.hide(); });
    qp.onDidHide(() => resolve(undefined));
    qp.show();
  });
  qp.dispose();
  void Promise.resolve(api.stopSound?.()).catch(() => undefined);
  return chosen === TypeName ? typeIt() : chosen;
}
