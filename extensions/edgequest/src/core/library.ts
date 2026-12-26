// The EDGE Library for quests: one folder of the modder's own that every EDGE tool shares (EDGEbuilder's
// shared rules, its docs/library.md). A quest is kept there as `<name>.quest.asset/`: `asset.json`, the story
// file at the item's top, and the voice takes when it has some, laid out as in a project. It has no game path:
// the game files are made again in each project. The `quest` kind is asked of EDGEbuilder in its #20 (the
// owner's ask of 2026-12-26: Library support is needed, and sharing quests across modders is planned); until
// it is in the rules, Add to Library stays hidden and the rest works on items already there.

import { execFileSync } from "child_process";
import { randomBytes } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { readStory } from "./story";

/** False until EDGEbuilder's shared rules have the `quest` kind (EDGEbuilder #20): Add to Library waits on it. */
export const QuestKindAgreed = false;

export const QuestSuffix = ".quest.asset";
const AnyItem = /\.[a-z0-9]+\.asset$|\.bake$/i;

export interface QuestAsset {
  format: 1;
  id: string;
  name: string;
  kind: "quest";
  /** The story file in the item: `<quest id>.quest.yaml`. */
  main: string;
  version: number;
  /** The quest's id in the story file. */
  quest: string;
  madeBy?: string;
  [more: string]: unknown;
}

export interface LibraryQuest {
  /** The item's folder. */
  dir: string;
  /** The modder's folder it sits in, relative to the root with `/`; "" at the top. */
  place: string;
  asset: QuestAsset;
  /** The story file in it. */
  story: string;
}

// ---- the root --------------------------------------------------------------------------------------

/** Where every EDGE tool finds the Library's root: %APPDATA%\EDGE\library.json. EDGE_LIBRARY_CONFIG for tests. */
export const libraryConfig = (): string => process.env.EDGE_LIBRARY_CONFIG ?? path.join(process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming"), "EDGE", "library.json");

export function libraryRoot(file = libraryConfig()): string | undefined {
  try {
    const { root } = JSON.parse(fs.readFileSync(file, "utf8")) as { root?: unknown };
    return typeof root === "string" && root.trim() ? root.trim() : undefined;
  } catch {
    return undefined;
  }
}

/** Makes the root and records it for every EDGE tool; what else the file holds stays. */
export function setLibraryRoot(root: string, game?: string, file = libraryConfig()): string {
  const at = path.resolve(root);
  if (game && isInside(at, game)) throw new Error("The Library cannot be inside the game's folder: deploys must never touch it.");
  fs.mkdirSync(at, { recursive: true });
  let data: Record<string, unknown> = {};
  if (fs.existsSync(file)) data = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>; // one that cannot be read is not written over
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ ...data, root: at }, null, 2));
  return at;
}

/** The folder offered the first time: `Documents\EDGE Library`, wherever Windows keeps Documents. */
export function suggestedRoot(): string {
  let documents = path.join(os.homedir(), "Documents");
  try {
    const out = execFileSync("reg", ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders", "/v", "Personal"], { encoding: "utf8", windowsHide: true, timeout: 5000, stdio: ["ignore", "pipe", "ignore"] });
    const said = /Personal\s+REG_(?:EXPAND_)?SZ\s+(.+)/.exec(out)?.[1].trim();
    if (said) documents = said.replace(/%([^%]+)%/g, (all, name: string) => process.env[name] ?? all);
  } catch { /* the usual place */ }
  return path.join(documents, "EDGE Library");
}

const isInside = (dir: string, parent: string) => {
  const rel = path.relative(path.resolve(parent), path.resolve(dir));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
};

// ---- the items -------------------------------------------------------------------------------------

/** Goes through the modder's folders under the root. Items of any kind are not folders. */
function walk(root: string, folder: (rel: string) => void, item: (dir: string, place: string) => void): void {
  const into = (dir: string, rel: string, depth: number): void => {
    let entries: fs.Dirent[] = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith(".")) continue;
      const at = path.join(dir, e.name);
      if (AnyItem.test(e.name)) { item(at, rel); continue; }
      const child = rel ? `${rel}/${e.name}` : e.name;
      folder(child);
      if (depth < 16) into(at, child, depth + 1);
    }
  };
  into(root, "", 0);
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });

/** A quest item, or undefined for a folder that is not one or cannot be read. */
export function readQuestItem(dir: string, place = ""): LibraryQuest | undefined {
  if (!dir.toLowerCase().endsWith(QuestSuffix)) return undefined;
  try {
    const a = JSON.parse(fs.readFileSync(path.join(dir, "asset.json"), "utf8")) as Partial<QuestAsset>;
    if (a.kind !== "quest" || typeof a.main !== "string" || typeof a.id !== "string") return undefined;
    const story = path.join(dir, ...a.main.split(/[\\/]/));
    if (!fs.existsSync(story)) return undefined;
    return { dir, place, story, asset: { ...a, format: 1, name: a.name ?? path.basename(dir, QuestSuffix), version: Number(a.version) || 1, quest: a.quest ?? path.basename(a.main, ".quest.yaml") } as QuestAsset };
  } catch {
    return undefined;
  }
}

/** The Library's quests, by folder, then by name. What other tools keep there is passed over. */
export function libraryQuests(root: string): LibraryQuest[] {
  const out: LibraryQuest[] = [];
  walk(root, () => {}, (dir, place) => { const q = readQuestItem(dir, place); if (q) out.push(q); });
  return out.sort((a, b) => byName(a.place, b.place) || byName(a.asset.name, b.asset.name));
}

/** The modder's folders in the Library, with `/`. */
export function libraryFolders(root: string): string[] {
  const out: string[] = [];
  walk(root, (rel) => out.push(rel), () => {});
  return out.sort(byName);
}

/** A folder as the modder typed it, with `/`. Throws on one that could leave the root or that Windows does not allow. */
export function safeFolder(typed: string): string {
  const parts = typed.split(/[\\/]+/).filter(Boolean);
  for (const p of parts) {
    if (/^\.+$/.test(p) || /[<>:"|?*\u0000-\u001f]/.test(p) || /[. ]$/.test(p)) throw new Error(`Not a folder's name: "${p}"`);
    if (AnyItem.test(p)) throw new Error(`"${p}" would be a Library item, not a folder.`);
  }
  return parts.join("/");
}

/** A changed Library copy: its version goes up, so projects that took it can be refreshed. */
export function raiseVersion(item: LibraryQuest): number {
  const file = path.join(item.dir, "asset.json");
  const a = JSON.parse(fs.readFileSync(file, "utf8")) as QuestAsset;
  a.version = (Number(a.version) || 1) + 1;
  fs.writeFileSync(file, `${JSON.stringify(a, null, 2)}\n`);
  return a.version;
}

/** The Library item a file is in, for a story file opened from the Library. */
export function itemOfFile(file: string, root = libraryRoot()): LibraryQuest | undefined {
  if (!root || !isInside(file, root)) return undefined;
  for (let dir = path.dirname(file); isInside(dir, root) && dir !== path.dirname(dir); dir = path.dirname(dir))
    if (dir.toLowerCase().endsWith(QuestSuffix)) return readQuestItem(dir, path.relative(root, path.dirname(dir)).split(path.sep).join("/"));
  return undefined;
}

// ---- moving quests between a project and the Library -------------------------------------------------

const takesIn = (base: string, quest: string) => path.join(base, "source", "raw", "edgewave", "voice", quest);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "quest";
const rel = (from: string, file: string) => path.relative(from, file).split(path.sep).join("/");

function copyTree(from: string, to: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(from)) return out;
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) out.push(...copyTree(a, b));
    else { fs.mkdirSync(to, { recursive: true }); fs.copyFileSync(a, b); out.push(b); }
  }
  return out;
}

/**
 * Puts a project's quest into the Library. A quest that came from a Library item still there takes that item's
 * place, with its version raised; else it goes into `place` as a new item under a free name. Waits on the
 * `quest` kind (QuestKindAgreed).
 */
export function addQuestToLibrary(root: string, storyFile: string, place: string): LibraryQuest {
  if (!QuestKindAgreed) throw new Error("Add to Library waits on the EDGE Library's `quest` kind, asked of EDGEbuilder (#20).");
  const story = readStory(fs.readFileSync(storyFile, "utf8")).story;
  if (!story) throw new Error(`${path.basename(storyFile)} has problems: fix them before keeping it in the Library.`);
  const project = path.dirname(storyFile);
  const came = cameFrom(project, storyFile);
  const was = came ? libraryQuests(root).find((q) => q.asset.id === came.id) : undefined;
  let dir = was?.dir;
  if (!dir) {
    const into = path.join(root, ...safeFolder(place).split("/").filter(Boolean));
    const base = slug(story.title);
    for (let n = 1; ; n++) { dir = path.join(into, `${base}${n > 1 ? `_${n}` : ""}${QuestSuffix}`); if (!fs.existsSync(dir)) break; }
  }
  const main = `${story.id}.quest.yaml`;
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(storyFile, path.join(dir, main));
  fs.rmSync(path.join(dir, "source"), { recursive: true, force: true }); // only ever the item's own folder
  copyTree(takesIn(project, story.id), takesIn(dir, story.id));
  const asset: QuestAsset = { format: 1, id: was?.asset.id ?? randomBytes(8).toString("hex"), name: story.title, kind: "quest", main, version: was ? was.asset.version + 1 : 1, quest: story.id, madeBy: "edgequest" };
  fs.writeFileSync(path.join(dir, "asset.json"), `${JSON.stringify(asset, null, 2)}\n`);
  const item = readQuestItem(dir, rel(root, path.dirname(dir)))!;
  setCameFrom(project, storyFile, root, item, [storyFile, ...listFiles(takesIn(project, story.id))]);
  return item;
}

function listFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listFiles(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

/** Where a Library quest's story file goes in a project: at its top, where make finds it. */
export const storyInProject = (item: LibraryQuest, project: string): string => path.join(project, path.basename(item.asset.main));

/**
 * Copies a Library quest into a project: its story file to the project's top, its takes to
 * source/raw/edgewave/voice/<quest>/, noted in the project's source/library.json. A story file there already
 * is replaced only with `replace`.
 */
export function addQuestToProject(root: string, item: LibraryQuest, project: string, replace = false): string[] {
  const target = storyInProject(item, project);
  if (fs.existsSync(target) && !replace) throw new QuestThereError(target);
  fs.copyFileSync(item.story, target);
  const takes = copyTree(takesIn(item.dir, item.asset.quest), takesIn(project, item.asset.quest));
  const files = [target, ...takes];
  setCameFrom(project, target, root, item, files);
  return files;
}

export class QuestThereError extends Error {
  constructor(readonly file: string) { super(`The project has ${path.basename(file)} already.`); }
}

// ---- the project's came-from note (source/library.json, shared by every EDGE tool) --------------------

interface NoteItem { id?: string; kind: string; path?: string; version?: number; added?: string; by?: string; files: string[]; [more: string]: unknown }
type Note = { format: 1; items: NoteItem[]; [more: string]: unknown };

const noteFile = (project: string) => path.join(project, "source", "library.json");
const ours = (i: NoteItem) => i.by === "edgequest" && i.kind === "quest" && Array.isArray(i.files) && i.files.length > 0;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The note, empty when there is none. Throws on one that cannot be read, so it is never written over. */
export function readNote(project: string): Note {
  if (!fs.existsSync(noteFile(project))) return { format: 1, items: [] };
  let note: Partial<Note> | undefined;
  try { note = JSON.parse(fs.readFileSync(noteFile(project), "utf8")) as Partial<Note>; } catch { /* said below */ }
  if (!Array.isArray(note?.items)) throw new Error("The project's source/library.json cannot be read. It notes what came from the EDGE Library. Repair it or move it away, then try again.");
  return { ...note, format: 1, items: note.items };
}

/** What the note says of one of the project's quests, by its story file. */
export function cameFrom(project: string, storyFile: string): NoteItem | undefined {
  try { return readNote(project).items.find((i) => ours(i) && same(i.files[0], rel(project, storyFile))); } catch { return undefined; }
}

function setCameFrom(project: string, storyFile: string, root: string, item: LibraryQuest, files: string[]): void {
  const note = readNote(project);
  const first = rel(project, storyFile);
  note.items = [...note.items.filter((i) => !(ours(i) && same(i.files[0], first))), {
    id: item.asset.id, kind: "quest", path: rel(root, item.dir), version: item.asset.version, added: new Date().toISOString(), by: "edgequest", files: files.map((f) => rel(project, f)),
  }];
  fs.mkdirSync(path.dirname(noteFile(project)), { recursive: true });
  fs.writeFileSync(noteFile(project), `${JSON.stringify(note, null, 2)}\n`);
}

/** Takes a quest out of the note, when it leaves the project. Other tools' entries stay as they are. */
export function forgetCameFrom(project: string, storyFile: string): void {
  const note = readNote(project), first = rel(project, storyFile);
  const left = note.items.filter((i) => !(ours(i) && same(i.files[0], first)));
  if (left.length === note.items.length) return;
  note.items = left;
  fs.writeFileSync(noteFile(project), `${JSON.stringify(note, null, 2)}\n`);
}

/** The Library item a project's quest came from, when the Library has a newer version than the one taken. */
export function newerInLibrary(project: string, storyFile: string, quests: LibraryQuest[]): { item: LibraryQuest; had?: number } | undefined {
  const came = cameFrom(project, storyFile);
  const item = came && quests.find((q) => q.asset.id === came.id);
  return item && item.asset.version > (came!.version ?? 0) ? { item, had: came!.version } : undefined;
}
