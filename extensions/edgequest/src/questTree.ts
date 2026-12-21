// The Game Quests view: the game's quest folders with their quests, phases and scenes. A folder shows the
// journal quest its phases belong to, in words, once the index is built. A search puts its hits in the view in
// place of everything; a filter narrows whatever the view shows, keeping the folders (viewFilter.ts).

import * as vscode from "vscode";
import { filterWords, matchesFilter, questOf, viewState, type QuestIndex } from "./core";

/** The folders a quest lives under, first in the tree. Other folders holding quest files follow. */
const Roots = ["base\\quest", "ep1\\quest", "base\\open_world", "ep1\\openworld"];

export interface FolderNode {
  kind: "folder";
  path: string;
  name: string;
  folders: Map<string, FolderNode>;
  files: string[];
}
export interface FileNode {
  kind: "file";
  path: string;
}
export type TreeNode = FolderNode | FileNode;

const folder = (path: string, name: string): FolderNode => ({ kind: "folder", path, name, folders: new Map(), files: [] });

export class QuestTree implements vscode.TreeDataProvider<TreeNode> {
  private readonly changed = new vscode.EventEmitter<TreeNode | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private root = folder("", "");
  private titles = new Map<string, string>();
  private all: string[] = [];
  /** The search's hits, by path, with why each matched; undefined when there is no search. */
  private hits: Map<string, { title?: string; why: string }> | undefined;
  private search = "";
  private filter = "";
  private shown = 0;
  /** Changes with each search and filter, so rows open afresh. */
  private version = 0;
  /** The folders open while nothing narrows the view, kept here: VS Code forgets a row's state once a filter has
   *  hidden it (EDGEfx's finding, 2026-12-21), so clearing gives each folder its state back from this. */
  private readonly openFolders = new Set<string>();
  /** From the view's onDidExpandElement and onDidCollapseElement. */
  folderOpened(n: TreeNode, open: boolean): void {
    if (n.kind !== "folder" || this.hits || this.filter) return;
    if (open) this.openFolders.add(n.path); else this.openFolders.delete(n.path);
  }
  /** Tells the view what narrows it and what to say when it is empty. */
  onState: (s: { description?: string; empty?: string; message?: string; searching: boolean; filtering: boolean }) => void = () => undefined;

  /** Sets the game's quest files (game paths of .quest, .questphase and .scene). */
  setFiles(paths: string[]): void {
    this.all = paths;
    this.rebuild();
  }

  /** A search's hits, or none to clear it. */
  setSearch(search: string, hits?: Map<string, { title?: string; why: string }>): void {
    this.search = hits ? search : "";
    this.hits = hits;
    this.rebuild();
  }

  setFilter(filter: string): void {
    this.filter = filter.trim();
    this.rebuild();
  }

  get filterText(): string { return this.filter; }
  get searchText(): string { return this.search; }

  private rebuild(): void {
    const words = filterWords(this.filter);
    const paths = (this.hits ? [...this.hits.keys()] : this.all).filter((p) => matchesFilter(p, words));
    this.shown = paths.length;
    this.version++;
    this.build(paths);
    const s = viewState({ filter: this.filter, search: this.search, shown: this.shown, searchHits: this.hits?.size });
    this.onState({ ...s, searching: !!this.hits, filtering: !!this.filter });
  }

  private build(paths: string[]): void {
    this.root = folder("", "");
    for (const p of paths) {
      const parts = p.split("\\");
      let at = this.root;
      for (let i = 0; i < parts.length - 1; i++) {
        const sub = parts.slice(0, i + 1).join("\\");
        if (!at.folders.has(parts[i])) at.folders.set(parts[i], folder(sub, parts[i]));
        at = at.folders.get(parts[i])!;
      }
      at.files.push(p);
    }
    this.changed.fire(undefined);
  }

  /** Folder titles from the index: the journal quest most of a folder's phases belong to. */
  setIndex(idx: QuestIndex | undefined): void {
    this.titles.clear();
    if (idx) {
      const votes = new Map<string, Map<string, number>>();
      for (const f of idx.files) {
        const title = questOf(idx, f)?.title;
        if (!title) continue;
        const dir = f.path.slice(0, f.path.lastIndexOf("\\"));
        // vote for the file's folder and, when it is a phases or scenes folder, its parent
        for (const d of [dir, dir.replace(/\\(phases|scenes|quest|definitions)$/, "")]) {
          if (!votes.has(d)) votes.set(d, new Map());
          const m = votes.get(d)!;
          m.set(title, (m.get(title) ?? 0) + 1);
        }
      }
      for (const [d, m] of votes) this.titles.set(d, [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]);
    }
    this.changed.fire(undefined);
  }

  getTreeItem(n: TreeNode): vscode.TreeItem {
    if (n.kind === "folder") {
      // A search or filter that leaves a few hundred files opens the folders, so the hits show.
      const narrowed = !!(this.hits || this.filter);
      const open = narrowed ? this.shown <= 300 : this.openFolders.has(n.path);
      const item = new vscode.TreeItem(n.name, open ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed);
      item.id = narrowed ? `${this.version}:${n.path}` : n.path;
      item.description = this.titles.get(n.path);
      item.tooltip = n.path;
      item.iconPath = new vscode.ThemeIcon("folder");
      item.contextValue = "folder";
      return item;
    }
    const name = n.path.slice(n.path.lastIndexOf("\\") + 1);
    const item = new vscode.TreeItem(name, vscode.TreeItemCollapsibleState.None);
    const hit = this.hits?.get(n.path);
    item.tooltip = hit ? `${n.path}\nFound: ${hit.why}` : n.path;
    if (hit?.title) item.description = hit.title;
    const ext = name.slice(name.lastIndexOf("."));
    item.iconPath = new vscode.ThemeIcon(ext === ".scene" ? "comment-discussion" : ext === ".quest" ? "milestone" : "type-hierarchy");
    item.contextValue = ext.slice(1);
    item.command = { command: "edgequest.open", title: "Open", arguments: [n.path] };
    return item;
  }

  getChildren(n?: TreeNode): TreeNode[] {
    if (!n) {
      // the known quest roots first, as single entries ("base\quest"), then everything else by top folder
      const out: TreeNode[] = [];
      for (const r of Roots) {
        const f = this.find(r);
        if (f) out.push({ ...f, name: r });
      }
      for (const top of [...this.root.folders.values()].sort((a, b) => a.name.localeCompare(b.name))) {
        for (const sub of [...top.folders.values()].sort((a, b) => a.name.localeCompare(b.name))) {
          if (!Roots.includes(sub.path)) out.push({ ...sub, name: sub.path });
        }
      }
      return out;
    }
    if (n.kind === "file") return [];
    return [
      ...[...n.folders.values()].sort((a, b) => a.name.localeCompare(b.name)),
      ...n.files.slice().sort().map((path) => ({ kind: "file" as const, path })),
    ];
  }

  private find(path: string): FolderNode | undefined {
    let at: FolderNode | undefined = this.root;
    for (const part of path.split("\\")) at = at?.folders.get(part);
    return at;
  }
}
