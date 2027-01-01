// Makes a story's game files in a WolvenKit project: the .questphase, .journal, scenes, text files under
// source/archive, and the .archive.xl under source/resources. A made file changed by hand since EDGEquest
// last wrote it is noticed by its hash (kept in .edgequest/<id>.made.json) and not overwritten unless the
// caller says so. quest_check then runs on the project.

import * as crypto from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { BridgeClient } from "../bridgeClient";
import { checkQuestMod, modFromFolder, type Finding } from "../check";
import { findStandIns, syncChecklist, type ChecklistItem } from "../checklist";
import type { Json } from "../graph";
import type { QuestIndex } from "../questIndex";
import { readStory, type Story, type StoryProblem } from "../story";
import { writeJournal } from "./journal";
import { layout, type AreaLookup, type Layout, type PlaceLookup } from "./layout";
import { writePhase } from "./phase";
import { writeScene } from "./scene";
import { writeOnscreens, writeSubtitleMap, writeSubtitles, writeVoiceoverMap } from "./texts";
import { assignVoiceIds, readVoiceRecord, takeBackTakes, voiceOverEntries, type StoryLine } from "../voice";
import { Instances, cr2wJson } from "./wk";
import { customSoundNames, soundEvents } from "../soundEvents";
import { findContact, gameContacts, type Contact } from "../calls";
import { readCopies } from "../copyScene";
import { defaultCacheDir } from "../config";

export interface MadeFile {
  /** Path in the project, with forward slashes: source/archive/mod/... or source/resources/... */
  file: string;
  /** What happened: written, unchanged, kept because it was changed by hand, or removed because the
   *  story no longer makes it. */
  result: "written" | "unchanged" | "kept" | "removed";
}

export interface MakeResult {
  story?: Story;
  problems: StoryProblem[];
  files: MadeFile[];
  findings: Finding[];
  /** The quest's checklist after this make: what is left for the modder. */
  checklist: ChecklistItem[];
  /** The story file was updated: the checklist items EDGEquest found, or ids for new voice: blocks. */
  storyUpdated?: boolean;
  /** Lines whose voice id had changed and that took back their old take (takeBackTakes). */
  takenBack?: StoryLine[];
}

export interface MakeOptions {
  /** Overwrite made files changed by hand. */
  force?: boolean;
  /** The quest index: the game map markers (and their world nodes) places are named by. */
  index?: QuestIndex;
  /** Where the game's sound event names are cached; EDGEquest's cache folder by default. */
  cacheDir?: string;
  /** Skip quest_check (tests). */
  noCheck?: boolean;
  /** Game frames a sound on a thing waits after the thing has loaded (10 unless given; 0 for none): "Sounds that
   *  wait for their thing", decided on EDGEweb's loading-screen probe of 2026-12-31. */
  loadedTicks?: number;
}

export const isProject = (dir: string) => fs.existsSync(dir) && fs.readdirSync(dir).some((n) => n.toLowerCase().endsWith(".cpmodproj"));
const manifestFile = (project: string, id: string) => path.join(project, ".edgequest", `${id}.made.json`);
const sha1 = (b: Buffer) => crypto.createHash("sha1").update(b).digest("hex");

/** The .xl that loads the quest: the phase under the game's root quest, the journal and the texts, and the
 *  voice-over map when lines are voiced. */
export function xlText(files: Layout, voiced = false, happening = false): string {
  // A happening has no journal, so no journal file and no journal texts (design, Happenings, H1).
  const journal = happening ? "" : `journal:\n  - ${files.journal}\n`;
  const onscreens = happening ? "" : `  onscreens:\n    en-us: ${files.onscreens("en-us")}\n`;
  return `# Made by EDGEquest from the story file. Edit the story file, not this.
quest:
  phases:
    - path: ${files.phase}
      parent: cyberpunk2077.quest
${journal}localization:
${onscreens}  subtitles:
    en-us: ${files.subtitleMap("en-us")}
${voiced ? `  vomaps:\n    en-us: ${files.voiceoverMap("en-us")}\n` : ""}`;
}

/** Makes every file from a story file in a WolvenKit project. */
export async function makeQuest(project: string, storyFile: string, bridge: BridgeClient, options: MakeOptions = {}): Promise<MakeResult> {
  const result: MakeResult = { problems: [], files: [], findings: [], checklist: [] };
  if (!isProject(project)) {
    result.problems.push({ at: "project", message: `${project} is not a WolvenKit project (no .cpmodproj). Make one in WolvenKit or REDcode first.` });
    return result;
  }
  let text = fs.readFileSync(storyFile, "utf8");
  let read = readStory(text);
  result.problems.push(...read.problems);
  if (!read.story) return result;
  // A line whose voice id changed takes its old take back, when the words are the same.
  const back = takeBackTakes(text, read.story, readVoiceRecord(project, read.story.id), project);
  if (back.lines.length) { text = back.text; result.takenBack = back.lines; }
  // A voice: block gets its id before anything is made from it, so its line's id never changes again.
  const ids = assignVoiceIds(text);
  if (ids.added) text = ids.text;
  if (ids.added || back.lines.length) read = readStory(text);
  if (!read.story) { result.problems.push(...read.problems); return result; }
  const story = (result.story = read.story);
  result.checklist = story.todo;
  const files = layout(story);
  const inst = Instances.fromBridge(bridge);

  const place: PlaceLookup = (name) => {
    const p = story.places.get(name);
    return p ? options.index?.places?.[p.marker] : undefined;
  };
  // Arriving: the place's own area, or the one the game's quest uses with its marker. An area the index does
  // not know (a mod's own, or one always in the world) is used as it is, with no prefab to list.
  const areaOf: AreaLookup = (name) => {
    const p = story.places.get(name);
    const area = p?.area ?? (p ? options.index?.places?.[p.marker]?.area : undefined);
    return area ? { area, prefabs: options.index?.areas?.[area]?.prefabs ?? [] } : undefined;
  };
  if (story.places.size && !options.index) result.problems.push({ at: "places", message: "Places are game map markers, found in the quest index, which is not built yet. Build it first (Game Quests view, or the MCP tool quest_index)." });

  // Who calls: the game's own contacts, read from the game once per version.
  const callers = new Map<string, Contact>();
  const calls = [...story.scenes.values()].filter((s) => s.call);
  if (calls.length) {
    const contacts = await gameContacts(bridge, options.cacheDir ?? defaultCacheDir());
    for (const s of calls) {
      const c = findContact(contacts, s.call!, options.index?.journal);
      if (c) callers.set(s.name, c);
    }
  }

  // Copied game scenes: read from the game once, for their ways in and out and what they bring along.
  const copied = [...story.scenes.values()].filter((s) => s.copy);
  let copies: Awaited<ReturnType<typeof readCopies>> = {};
  try {
    copies = await readCopies(bridge, project, story.id, new Map(copied.map((s) => [s.name, s.copy!])), options.index);
  } catch (e) {
    result.problems.push({ at: "scenes", message: `A copied scene could not be read from the game: ${e instanceof Error ? e.message : String(e)}` });
  }
  for (const s of copied) {
    const info = copies[s.name];
    if (!info) continue;
    if (!info.exits.length) result.problems.push({ at: `scenes ${s.name}`, message: `The copied scene has no way out, so the quest would stop in it. Copy another scene.` });
    if (s.entry && !info.entries.includes(s.entry)) result.problems.push({ at: `scenes ${s.name}`, message: `The copied scene has no way in called "${s.entry}". Ways in: ${info.entries.join(", ")}.` });
    for (const exit of s.exits?.keys() ?? []) if (!info.exits.includes(exit)) result.problems.push({ at: `scenes ${s.name}`, message: `The copied scene has no way out called "${exit}". Ways out: ${info.exits.join(", ")}.` });
  }

  // Build everything in memory first, so a problem stops before any file is touched.
  const areaPrefabs = (area: string) => options.index?.areas?.[area]?.prefabs ?? [];
  if (story.happening && !options.index) result.problems.push({ at: "stage", message: "A happening's stage is a game trigger area, whose world prefab the quest index knows; it is not built yet. Build it first (Game Quests view, or the MCP tool quest_index)." });
  const phase = await writePhase(story, files, inst, areaOf, (scene) => callers.get(scene), copies, { loadedTicks: options.loadedTicks, areaPrefabs });
  result.problems.push(...phase.problems);
  // A happening has no journal (design, Happenings, H1).
  const journal = story.happening ? undefined : await writeJournal(story, files, inst, place);
  for (const m of journal?.problems ?? []) result.problems.push({ at: "places", message: m });
  const scenes: [string, Json][] = [];
  const subtitles: [string, Json][] = [];
  // Lines with a current take and its .wem files (EDGEwave) play their voice; the rest stay subtitles (EQ10).
  const record = readVoiceRecord(project, story.id);
  const vo = voiceOverEntries(project, story, record);
  const voiced = new Map(vo.filter((e) => e.ms).map((e) => [e.stringId, e.ms!]));
  for (const spec of story.scenes.values()) {
    if (spec.copy) continue;
    const s = await writeScene(story, spec, inst, voiced, callers.get(spec.name));
    for (const m of s.problems) result.problems.push({ at: `scenes ${spec.name}`, message: m });
    scenes.push([files.scene(spec.name), s.root]);
    subtitles.push([files.subtitles("en-us", spec.name), await writeSubtitles(s.texts, inst)]);
  }
  for (const name of story.scenes.keys()) if (!story.beats.some((b) => b.steps.some((s) => s.kind === "scene" && s.scene === name))) result.problems.push({ at: `scenes ${name}`, message: `The scene "${name}" is never played: no beat's step says scene: ${name}.` });
  if (result.problems.length) return result;

  const cr2w: [string, Json][] = [
    [files.phase, phase.root],
    ...(journal ? [[files.journal, journal.root] as [string, Json]] : []),
    ...scenes,
    ...(journal ? [[files.onscreens("en-us"), await writeOnscreens(journal.texts, inst)] as [string, Json]] : []),
    ...subtitles,
    [files.subtitleMap("en-us"), await writeSubtitleMap(subtitles.map(([p]) => p), inst)],
    ...(vo.length ? [[files.voiceoverMap("en-us"), await writeVoiceoverMap(vo, inst)] as [string, Json]] : []),
  ];

  // Turn the JSON into game files in a temp folder, then compare with what is in the project.
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "edgequest-make-"));
  const out: { rel: string; bytes: Buffer }[] = [];
  try {
    for (const [gamePath, root] of cr2w) {
      const tmp = path.join(temp, `${out.length}.bin`);
      await bridge.fromJson(tmp, { json: JSON.stringify(cr2wJson(root)) });
      out.push({ rel: `source/archive/${gamePath.replace(/\\/g, "/")}`, bytes: fs.readFileSync(tmp) });
    }
    // A copied scene is the game's own file, byte for byte.
    for (const s of copied) {
      const tmp = path.join(temp, `${out.length}.scene`);
      await bridge.extract(s.copy!, tmp);
      out.push({ rel: `source/archive/${files.scene(s.name).replace(/\\/g, "/")}`, bytes: fs.readFileSync(tmp) });
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  out.push({ rel: `source/resources/${files.xl}`, bytes: Buffer.from(xlText(files, vo.length > 0, !!story.happening), "utf8") });

  const mf = manifestFile(project, story.id);
  const made: Record<string, string> = fs.existsSync(mf) ? JSON.parse(fs.readFileSync(mf, "utf8")).files ?? {} : {};
  const kept: string[] = [];
  for (const f of out) {
    const disk = path.join(project, f.rel);
    const now = fs.existsSync(disk) ? sha1(fs.readFileSync(disk)) : undefined;
    const next = sha1(f.bytes);
    if (now === next) { result.files.push({ file: f.rel, result: "unchanged" }); made[f.rel] = next; continue; }
    if (now !== undefined && made[f.rel] !== now && !options.force) { kept.push(f.rel); result.files.push({ file: f.rel, result: "kept" }); continue; }
    fs.mkdirSync(path.dirname(disk), { recursive: true });
    fs.writeFileSync(disk, f.bytes);
    made[f.rel] = next;
    result.files.push({ file: f.rel, result: "written" });
  }
  // Files an earlier make wrote that this one does not (a scene renamed, an older layout): removed when
  // untouched since, kept when changed by hand.
  for (const rel of Object.keys(made)) {
    if (out.some((f) => f.rel === rel)) continue;
    const disk = path.join(project, rel);
    if (!fs.existsSync(disk)) { delete made[rel]; continue; }
    if (sha1(fs.readFileSync(disk)) === made[rel] || options.force) {
      fs.rmSync(disk);
      delete made[rel];
      result.files.push({ file: rel, result: "removed" });
    } else { kept.push(rel); result.files.push({ file: rel, result: "kept" }); }
  }
  fs.mkdirSync(path.dirname(mf), { recursive: true });
  fs.writeFileSync(mf, JSON.stringify({ story: path.relative(project, storyFile).replace(/\\/g, "/"), madeAt: new Date().toISOString(), files: made }, null, 2));
  if (kept.length) result.problems.push({ at: "files", message: `${kept.length} file(s) were changed by hand since EDGEquest made them, so they were kept: ${kept.join(", ")}. Make again with force to overwrite them, or move your changes into the story file.` });

  // The checklist: the stand-ins this make found go in the story file's todo:, kept up to date; voice takes
  // count from EDGEwave's record. The story file is written with it, and with any voice ids given above.
  const sounds = { game: await soundEvents(bridge, options.cacheDir ?? defaultCacheDir()).catch(() => undefined), custom: customSoundNames(project) };
  const list = syncChecklist(text, findStandIns(story, record, sounds.game && { game: sounds.game, custom: sounds.custom }, project));
  result.checklist = list.items;
  if (list.changed || ids.added || back.lines.length) { fs.writeFileSync(storyFile, list.text, "utf8"); result.storyUpdated = true; }

  if (!options.noCheck) result.findings = (await checkQuestMod(modFromFolder(project), bridge, options.index)).findings;
  return result;
}
