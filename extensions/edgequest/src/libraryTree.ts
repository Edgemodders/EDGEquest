// The Library view: the quests kept in the EDGE Library, the folder every EDGE tool shares (core/library.ts).
// The modder's folders that hold quests, each quest with its version. A click opens its Storyboard; Add to
// Project copies it into a project; Remove from Library moves it to the Recycle Bin. What other tools keep
// in the Library is left out. Below the Project view, as in the other EDGE tools.

import * as path from "path";
import * as vscode from "vscode";
import { libraryQuests, libraryRoot, type LibraryQuest } from "./core";

export type LibraryNode =
  | { kind: "folder"; place: string; name: string }
  | { kind: "quest"; item: LibraryQuest };

export class LibraryTree implements vscode.TreeDataProvider<LibraryNode>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<LibraryNode | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private watcher: vscode.FileSystemWatcher | undefined;
  private watchedRoot = "";
  private quests: LibraryQuest[] = [];
  private timer: NodeJS.Timeout | undefined;

  constructor() {
    this.read();
  }

  /** The root, or undefined while the modder has none. */
  get root(): string | undefined { return libraryRoot(); }
  get items(): LibraryQuest[] { return this.quests; }

  refresh(): void {
    this.read();
    this.changed.fire(undefined);
  }

  private read(): void {
    const root = this.root;
    this.quests = root ? libraryQuests(root) : [];
    void vscode.commands.executeCommand("setContext", "edgequest.libraryRoot", !!root);
    // Watches the root for items coming, going and changing; made again when another tool moves the root.
    if ((root ?? "") !== this.watchedRoot) {
      this.watcher?.dispose();
      this.watcher = undefined;
      this.watchedRoot = root ?? "";
      if (root) {
        this.watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(root), "**/*.asset/**"));
        const later = () => { clearTimeout(this.timer); this.timer = setTimeout(() => this.refresh(), 300); };
        this.watcher.onDidCreate(later);
        this.watcher.onDidDelete(later);
        this.watcher.onDidChange(later);
      }
    }
  }

  getChildren(node?: LibraryNode): LibraryNode[] {
    const under = node?.kind === "folder" ? node.place : node ? undefined : "";
    if (under === undefined) return [];
    // Folders that hold quests, at any depth below this one, then the quests right here.
    const folders = new Set<string>();
    for (const q of this.quests) {
      if (!q.place || (under && !q.place.startsWith(`${under}/`) && q.place !== under)) continue;
      const rest = under ? q.place.slice(under.length + 1) : q.place;
      if (rest) folders.add(rest.split("/")[0]);
    }
    return [
      ...[...folders].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" })).map((name): LibraryNode => ({ kind: "folder", place: under ? `${under}/${name}` : name, name })),
      ...this.quests.filter((q) => q.place === under).map((item): LibraryNode => ({ kind: "quest", item })),
    ];
  }

  getTreeItem(node: LibraryNode): vscode.TreeItem {
    if (node.kind === "folder") {
      const t = new vscode.TreeItem(node.name, vscode.TreeItemCollapsibleState.Expanded);
      t.id = `folder:${node.place}`;
      t.iconPath = vscode.ThemeIcon.Folder;
      t.contextValue = "libraryFolder";
      t.tooltip = node.place;
      return t;
    }
    const { item } = node;
    const t = new vscode.TreeItem(item.asset.name, vscode.TreeItemCollapsibleState.None);
    t.id = `quest:${item.asset.id}`;
    t.description = `v${item.asset.version} · ${item.asset.quest}`;
    t.tooltip = new vscode.MarkdownString(`**${item.asset.name}**, version ${item.asset.version}\n\n\`${item.asset.quest}\`, in the EDGE Library at \`${path.relative(this.root ?? "", item.dir)}\`\n\nClick to open its Storyboard. A change saved here raises its version.`);
    t.iconPath = new vscode.ThemeIcon("book");
    t.contextValue = "libraryQuest";
    t.resourceUri = vscode.Uri.file(item.story);
    t.command = { command: "vscode.openWith", title: "Open", arguments: [vscode.Uri.file(item.story), "edgequest.storyboard"] };
    return t;
  }

  dispose(): void {
    this.watcher?.dispose();
    this.changed.dispose();
    clearTimeout(this.timer);
  }
}
