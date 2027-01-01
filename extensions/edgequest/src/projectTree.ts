// The Project view: what the open WolvenKit projects hold for EDGEquest. Each quest (a story file, the
// *.quest.yaml at the project's top beside the .cpmodproj, where make looks for them) with its beats, its
// checklist and the files made from it; and New Quest. A project is REDcode's open project or a workspace
// folder holding a .cpmodproj. The view redraws on its own watchers of each project's folder.

import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import * as fs from "fs";
import { StoryFileName, happeningTemplate, idOfStoryFile, isHappeningFile, newerInLibrary, type LibraryQuest, filterWords, matchesFilter, viewState, isProject, madeFilesOf, readStory, storyboard, storyChecklist, storyFilesIn, storyTemplate, beatNameFor, type ChecklistItem } from "./core";

type Node =
  | { kind: "project"; dir: string }
  /** The project's happenings, under a heading of their own (H1). */
  | { kind: "happenings"; dir: string }
  | { kind: "story"; file: string }
  | { kind: "beats"; file: string }
  | { kind: "beat"; file: string; name: string; objective: string; ending?: string; unreached?: boolean }
  | { kind: "checklist"; file: string; items: ChecklistItem[] }
  | { kind: "item"; file: string; item: ChecklistItem }
  | { kind: "made"; file: string; files: string[] }
  | { kind: "madeFile"; file: string; story: string }
  | { kind: "problems"; file: string; count: number };

const storiesIn = storyFilesIn;
const storyId = (file: string, text?: string) => {
  try {
    return readStory(text ?? fs.readFileSync(file, "utf8")).story?.id ?? idOfStoryFile(file);
  } catch {
    return idOfStoryFile(file);
  }
};
/** A project's quests, then a heading over its happenings when it has any. */
const storyRows = (dir: string): Node[] => {
  const files = storiesIn(dir);
  const happenings = files.filter(isHappeningFile);
  return [...files.filter((f) => !isHappeningFile(f)).map((file): Node => ({ kind: "story", file })), ...(happenings.length ? [{ kind: "happenings", dir } as Node] : [])];
};

/** What a project folder's watchers look for: story files, what make wrote, and EDGEwave's takes. */
export const projectWatchGlobs = ["*.quest.yaml", "*.happening.yaml", ".edgequest/*.made.json", "source/raw/edgewave/voice/**/voice.json"];
/** Where make writes a quest's files (source/archive and source/resources): watched for files coming and going. */
export const madeWatchGlob = "source/{archive,resources}/**";

export class ProjectTree implements vscode.TreeDataProvider<Node>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private watched = "";
  private watchers: vscode.Disposable[] = [];
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly redcodeProject: () => string | undefined) {}

  /** The EDGE Library's quests, for "newer in the Library" on quests taken from it; set by the Library view. */
  libraryItems: () => LibraryQuest[] = () => [];

  // ---- Filter: narrows the quests, beats, checklist items and made files in place, by their names ----------
  private filter = "";
  /** The rows' own state, kept here: VS Code forgets a row's state once a filter has hidden it, so clearing gives
   *  each its state back. A row with no entry takes its own default (a project and a checklist with work left
   *  open, the rest closed), so this view keeps a map rather than core/openRows.ts, whose rows all start alike. */
  private readonly openRows = new Map<string, boolean>();
  /** What the modder opened and folded since the filter came on (the EDGE rule, 2026-12-25): a row folded under it
   *  stays folded through new words and after Clear, until a new filter after a Clear finds something in it. */
  private byHand: Map<string, boolean> | undefined;
  private key(n: Node): string {
    return `${n.kind}:${"file" in n ? n.file : "dir" in n ? n.dir : ""}${n.kind === "beat" ? `:${n.name}` : ""}`;
  }
  /** From the view's onDidExpandElement and onDidCollapseElement: noted under the filter, and as the row's own state. */
  rowOpened(n: Node, open: boolean): void {
    this.byHand?.set(this.key(n), open);
    this.openRows.set(this.key(n), open);
  }
  /** Tells the view what narrows it and what to say when it is empty. */
  onState: (s: { description?: string; empty?: string; message?: string; filtering: boolean }) => void = () => undefined;
  get filterText(): string { return this.filter; }
  setFilter(filter: string): void {
    this.filter = filter.trim();
    this.byHand = this.filter ? (this.byHand ?? new Map()) : undefined;
    this.refresh();
  }
  /** A row's own words: its name, what it says beside it, and the file it stands for. */
  private words(n: Node): string {
    const t = this.row(n);
    return [typeof t.label === "string" ? t.label : t.label?.label, t.description, n.kind === "madeFile" || n.kind === "story" ? n.file : ""].filter(Boolean).join(" ");
  }
  /** A row stays when it or a row under it has every word of the filter. */
  private keeps(n: Node, words: string[], depth = 0): boolean {
    if (matchesFilter(this.words(n), words)) return true;
    return depth < 4 && this.children(n).some((c) => this.keeps(c, words, depth + 1));
  }

  /** The projects shown: REDcode's open one first, then workspace folders that are WolvenKit projects. */
  projects(): string[] {
    const out: string[] = [];
    const rc = this.redcodeProject();
    if (rc && isProject(rc)) out.push(rc);
    for (const f of vscode.workspace.workspaceFolders ?? []) if (isProject(f.uri.fsPath) && !out.some((d) => d.toLowerCase() === f.uri.fsPath.toLowerCase())) out.push(f.uri.fsPath);
    return out;
  }

  /** Redraws soon: many files change at once when a quest is made. */
  later(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.refresh(), 300);
  }

  refresh(): void {
    const projects = this.projects();
    this.watch(projects);
    void vscode.commands.executeCommand("setContext", "edgequest.projectState", !projects.length ? "noProject" : projects.some((p) => storiesIn(p).length) ? "ready" : "empty");
    this.changed.fire(undefined);
  }

  /** Watches each shown project's folder, made again when the projects change (REDcode's project may be
   *  outside the workspace, where workspace-wide watchers see nothing). */
  private watch(projects: string[]): void {
    const key = projects.map((p) => p.toLowerCase()).join("|");
    if (key === this.watched) return;
    this.watched = key;
    for (const w of this.watchers) w.dispose();
    this.watchers = [];
    for (const dir of projects) {
      for (const glob of projectWatchGlobs) {
        const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(dir), glob));
        this.watchers.push(w, w.onDidCreate(() => this.later()), w.onDidChange(() => this.later()), w.onDidDelete(() => this.later()));
      }
      // The made files themselves: one deleted or written again comes and goes from Made files (only those on
      // disk are listed). Their contents do not change what the view shows, so changes are not followed.
      const made = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(dir), madeWatchGlob), false, true, false);
      this.watchers.push(made, made.onDidCreate(() => this.later()), made.onDidDelete(() => this.later()));
    }
  }

  dispose(): void {
    clearTimeout(this.timer);
    for (const w of this.watchers) w.dispose();
    this.changed.dispose();
  }

  getChildren(node?: Node): Node[] {
    const words = filterWords(this.filter);
    const list = this.children(node);
    if (!words.length) { if (!node) this.onState({ filtering: false }); return list; }
    // Everything under a row that matches stays; otherwise only the rows on the way to a match.
    const kept = node && matchesFilter(this.words(node), words) ? list : list.filter((c) => this.keeps(c, words));
    if (!node) this.onState({ ...viewState({ filter: this.filter, shown: kept.length }), filtering: true });
    return kept;
  }

  private children(node?: Node): Node[] {
    if (!node) {
      const projects = this.projects();
      return projects.length === 1 ? storyRows(projects[0]) : projects.map((dir) => ({ kind: "project", dir }));
    }
    if (node.kind === "project") return storyRows(node.dir);
    if (node.kind === "happenings") return storiesIn(node.dir).filter(isHappeningFile).map((file) => ({ kind: "story", file }));
    if (node.kind === "story") {
      let text = "";
      try { text = fs.readFileSync(node.file, "utf8"); } catch { return []; }
      const read = readStory(text);
      const list = storyChecklist(text, path.dirname(node.file)).items;
      const out: Node[] = [];
      if (!read.story) out.push({ kind: "problems", file: node.file, count: read.problems.length });
      else out.push({ kind: "beats", file: node.file });
      if (list.length) out.push({ kind: "checklist", file: node.file, items: list });
      const made = madeFilesOf(node.file, storyId(node.file, text));
      if (made.length) out.push({ kind: "made", file: node.file, files: made });
      return out;
    }
    if (node.kind === "made") return node.files.map((file) => ({ kind: "madeFile", file, story: node.file }));
    if (node.kind === "beats") {
      const story = readStory(fs.readFileSync(node.file, "utf8")).story;
      if (!story) return [];
      return storyboard(story).cards.map((c) => ({ kind: "beat", file: node.file, name: c.beat, objective: c.objective, ending: c.ending, unreached: c.unreached }));
    }
    if (node.kind === "checklist") return [...node.items.filter((i) => !i.done), ...node.items.filter((i) => i.done)].map((item) => ({ kind: "item", file: node.file, item }));
    return [];
  }

  getTreeItem(node: Node): vscode.TreeItem {
    const t = this.row(node);
    // A filter opens the rows on the way to its matches.
    if (t.collapsibleState === vscode.TreeItemCollapsibleState.None) return t;
    if (this.filter) {
      // Open on the way to the matches, unless folded by hand under this filter.
      t.collapsibleState = this.byHand?.get(this.key(node)) === false ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.Expanded;
      t.id = `filter:${this.filter}:${this.key(node)}`;
    } else {
      const open = this.openRows.get(this.key(node));
      if (open !== undefined) t.collapsibleState = open ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed;
      t.id = this.key(node);
    }
    return t;
  }

  private row(node: Node): vscode.TreeItem {
    const open = (file: string): vscode.Command => ({ command: "vscode.openWith", title: "Open Storyboard", arguments: [vscode.Uri.file(file), "edgequest.storyboard"] });
    switch (node.kind) {
      case "project": {
        const t = new vscode.TreeItem(path.basename(node.dir), vscode.TreeItemCollapsibleState.Expanded);
        t.iconPath = new vscode.ThemeIcon("folder");
        t.tooltip = node.dir;
        return t;
      }
      case "happenings": {
        const t = new vscode.TreeItem("Happenings", vscode.TreeItemCollapsibleState.Expanded);
        t.iconPath = new vscode.ThemeIcon("sparkle");
        t.tooltip = "Scripted moments in the city that are not quests: no journal, they appear by themselves at their stage (<id>.happening.yaml)";
        return t;
      }
      case "story": {
        let title = path.basename(node.file), desc = "";
        try {
          const text = fs.readFileSync(node.file, "utf8");
          const read = readStory(text);
          if (read.story) title = read.story.title;
          const items = storyChecklist(text, path.dirname(node.file)).items;
          const left = items.filter((i) => !i.done).length;
          desc = read.story ? (left ? `${left} to do` : "nothing to do") : `${read.problems.length} problem${read.problems.length === 1 ? "" : "s"}`;
        } catch { /* unreadable: shown by name */ }
        const t = new vscode.TreeItem(title, vscode.TreeItemCollapsibleState.Collapsed);
        // A quest taken from the EDGE Library, when the Library has a newer version since.
        const newer = newerInLibrary(path.dirname(node.file), node.file, this.libraryItems());
        t.description = newer ? `${desc} · newer in the Library (v${newer.item.asset.version})` : desc;
        t.tooltip = node.file;
        t.iconPath = new vscode.ThemeIcon(isHappeningFile(node.file) ? "sparkle" : "book");
        t.contextValue = newer ? "storyNewer" : "story";
        t.resourceUri = vscode.Uri.file(node.file);
        t.command = open(node.file);
        return t;
      }
      case "beats": {
        const t = new vscode.TreeItem("Beats", vscode.TreeItemCollapsibleState.Collapsed);
        t.iconPath = new vscode.ThemeIcon("type-hierarchy");
        return t;
      }
      case "beat": {
        // A happening's beat has no objective: it shows by its name.
        const t = new vscode.TreeItem(node.objective || node.name, vscode.TreeItemCollapsibleState.None);
        t.description = node.ending ? `${node.name} · quest ${node.ending}` : node.unreached ? `${node.name} · nothing leads here` : node.name;
        t.iconPath = new vscode.ThemeIcon(node.ending === "failed" ? "error" : node.ending ? "pass" : "circle-outline");
        t.command = open(node.file);
        return t;
      }
      case "checklist": {
        const left = node.items.filter((i) => !i.done).length;
        const t = new vscode.TreeItem("Checklist", left ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed);
        t.description = `${left} open, ${node.items.length - left} done`;
        t.iconPath = new vscode.ThemeIcon("checklist");
        return t;
      }
      case "item": {
        const t = new vscode.TreeItem(node.item.do, vscode.TreeItemCollapsibleState.None);
        t.description = node.item.tool;
        t.tooltip = `${node.item.do}${node.item.tool ? `\nCan be done with ${node.item.tool}.` : ""}${node.item.done ? "\nDone." : ""}`;
        t.iconPath = new vscode.ThemeIcon(node.item.done ? "pass-filled" : "circle-large-outline");
        t.command = open(node.file);
        return t;
      }
      case "made": {
        const t = new vscode.TreeItem("Made files", vscode.TreeItemCollapsibleState.Collapsed);
        t.description = String(node.files.length);
        t.tooltip = "The game files making this quest wrote into the project. A phase or scene opens in plain words.";
        t.iconPath = new vscode.ThemeIcon("files");
        return t;
      }
      case "madeFile": {
        const t = new vscode.TreeItem(path.basename(node.file), vscode.TreeItemCollapsibleState.None);
        t.description = path.relative(path.dirname(node.story), path.dirname(node.file));
        t.tooltip = node.file;
        t.resourceUri = vscode.Uri.file(node.file);
        t.contextValue = "madeFile";
        t.command = { command: "edgequest.openMadeFile", title: "Open", arguments: [node] };
        return t;
      }
      case "problems": {
        const t = new vscode.TreeItem(`${node.count} problem${node.count === 1 ? "" : "s"} in the story file`, vscode.TreeItemCollapsibleState.None);
        t.iconPath = new vscode.ThemeIcon("warning");
        t.command = { command: "workbench.actions.view.problems", title: "Show Problems" };
        return t;
      }
    }
  }
}

/** New Quest, or New Happening (H1): a story file from its template in a WolvenKit project, opened on the Storyboard. */
export async function newQuest(tree: ProjectTree, author: () => string | undefined, happening = false): Promise<void> {
  const what = happening ? "Happening" : "Quest";
  const projects = tree.projects();
  let project = projects[0];
  if (projects.length > 1) {
    const pick = await vscode.window.showQuickPick(projects.map((d) => ({ label: path.basename(d), description: d, dir: d })), { title: `New ${what}: which project?` });
    if (!pick) return;
    project = pick.dir;
  }
  if (!project) {
    const picked = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, title: `New ${what}: a WolvenKit project folder (the one holding its .cpmodproj)` });
    project = picked?.[0]?.fsPath ?? "";
    if (!project) return;
    if (!isProject(project)) return void vscode.window.showErrorMessage(`${project} is not a WolvenKit project: it has no .cpmodproj. Make one in REDcode or WolvenKit first.`);
  }
  const title = happening
    ? await vscode.window.showInputBox({ title: "New Happening (1/2): its name", prompt: "For you: a happening is not in the journal", placeHolder: "Radio static", validateInput: (v) => (v.trim() ? undefined : "The happening needs a name.") })
    : await vscode.window.showInputBox({ title: "New Quest (1/2): its title", prompt: "The name the journal shows", placeHolder: "Lost Shard", validateInput: (v) => (v.trim() ? undefined : "The quest needs a title.") });
  if (!title) return;
  const taken = storiesIn(project).map((f) => idOfStoryFile(f));
  const id = await vscode.window.showInputBox({
    title: `New ${what} (2/2): its id`,
    prompt: "Names its files and starts its facts: lower case letters, digits and _",
    value: beatNameFor(title, taken),
    validateInput: (v) => (!/^[a-z][a-z0-9_]*$/.test(v) ? "Lower case letters, digits and _, starting with a letter." : taken.includes(v) ? "The project already has a quest or happening with this id." : undefined),
  });
  if (!id) return;
  let who = author();
  if (!who) {
    const guess = os.userInfo().username.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^[^a-z]+/, "") || "modder";
    who = await vscode.window.showInputBox({ title: "Your modder name", prompt: "Lower case: the quest's files go in mod\\<name>\\<id>. Kept in the setting edgequest.author.", value: guess, validateInput: (v) => (/^[a-z][a-z0-9_]*$/.test(v) ? undefined : "Lower case letters, digits and _, starting with a letter.") });
    if (!who) return;
    await vscode.workspace.getConfiguration("edgequest").update("author", who, vscode.ConfigurationTarget.Global);
  }
  const file = path.join(project, `${id}.${happening ? "happening" : "quest"}.yaml`);
  fs.writeFileSync(file, happening ? happeningTemplate({ title: title.trim(), id, author: who }) : storyTemplate({ title: title.trim(), id, author: who }), "utf8");
  tree.refresh();
  await vscode.commands.executeCommand("vscode.openWith", vscode.Uri.file(file), "edgequest.storyboard");
  void vscode.window.showInformationMessage(happening
    ? `${title.trim()} starts from the template: at V's apartment at night, on a chance, a sound on the radio and V's thought. Its game files are being made; saving makes them again.`
    : `${title.trim()} starts from the template: a place, a scene with a choice and two endings. Its game files are being made; saving makes them again.`);
  await vscode.commands.executeCommand("edgequest.make", vscode.Uri.file(file));
  tree.refresh();
}
