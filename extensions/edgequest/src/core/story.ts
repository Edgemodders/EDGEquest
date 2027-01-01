// The story file: one quest in words, `<id>.quest.yaml` in a WolvenKit project. EDGEquest makes the game
// files from it (see write/make.ts); people and assistants edit only this file. Reading it checks it and
// names every problem in plain words, with where it is.
//
// A quest is a sequence of beats that can branch (agreed 2026-10-23). Each beat has its journal objective
// and its steps; the next beat follows, unless a choice in a scene says go: to another. A beat ending in
// done or failed ends the quest.
//
//   quest: Lost Shard
//   id: lost_shard
//   author: myname
//   type: side
//   description: Someone left a shard at the overlook.
//   places:
//     home: { marker: quests/minor_quest/mq055_romance_apartment/01_megabuilding/judy_megabuilding/apartment, area: "#mq000_tr_vs_apartment" }
//   beats:
//     go_home:
//       objective: Go home
//       marker: home
//       steps: [ { arrive: home }, { scene: thoughts } ]
//     sell_it:
//       objective: Sell the shard
//       steps: [ done ]
//     give_it_back:
//       objective: Return the shard
//       steps: [ done ]
//   scenes:
//     thoughts:
//       - V: Huh. Someone's been here.
//       - choice:
//           Keep it: [ { V: Mine now. }, { go: sell_it } ]
//           Give it back: [ { V: Not my business. }, { go: give_it_back } ]
//           Read the shard:            # an option with a kind: its items go under then:
//             check: { intelligence: medium }
//             then: [ { V: Encrypted. Corpo work. } ]
//   todo:
//
// An option that goes to a beat or sets a fact shows yellow, as the game marks options that move the story
// on; main: yes or no says otherwise. lifepath:, check: or pay: put the game's blue tag in front of it.
//     - Decide what the reward is
//
// A file with a plain steps: list (before beats) still reads: a new beat starts at each objective.

import { parseDocument } from "yaml";
import { findStandIns, readChecklist, syncChecklist, TemplateDescription, type ChecklistItem } from "./checklist";
import { readVoiceRecord, type LineVoice } from "./voice";
import { customSoundNames, loadSoundEvents } from "./soundEvents";
import { defaultCacheDir } from "./config";

export type QuestType = "side" | "minor";

export interface Place {
  name: string;
  /** A game map marker's journal path. The quest's marker stands on the world node it stands on. */
  marker: string;
  /** A game trigger area's NodeRef ("#mq000_tr_vs_apartment"): arriving means V is inside it. Absent: the
   *  area the game's own quest uses with that marker, from the quest index. */
  area?: string;
}

/** The default place of a new quest: the map marker at V's apartment door in Megabuilding H10. */
export const DefaultPlaceMarker = "quests/minor_quest/mq055_romance_apartment/01_megabuilding/judy_megabuilding/apartment";
/** ...and V's apartment's own trigger area, from the apartment quest that runs most of the game (mq000). */
export const DefaultPlaceArea = "#mq000_tr_vs_apartment";

export type StoryStep =
  | { kind: "arrive"; place: string }
  | { kind: "wait"; seconds: number }
  | { kind: "scene"; scene: string }
  | { kind: "set"; fact: string; value: number; add: boolean }
  /** Posts one of the game's sound events (or a custom sound's, from EDGEwave): music starts or stops a
   *  music cue (a mus_ event), sound plays on V, or on a thing in the world (`on:` its NodeRef). */
  | { kind: "music"; event: string }
  | { kind: "sound"; event: string; on?: string }
  | { kind: "done" }
  | { kind: "failed" };

export interface Beat {
  /** The beat's name, which is also its journal objective's id. */
  name: string;
  /** The objective the journal shows during the beat: the card's title on the Storyboard. */
  objective: string;
  /** A place whose map marker the objective shows. */
  marker?: string;
  /** Its steps. done or failed, last, ends the quest. */
  steps: StoryStep[];
  /** The beat after this one when no choice says otherwise: next:, or the next beat in the list. Absent on
   *  an ending, on next: none, and on a last beat that does not end the quest. */
  next?: string;
}

/** The lifepaths an option can be for, and the game's records for them. */
export const Lifepaths = { corpo: "LifePaths.Corporate", nomad: "LifePaths.Nomad", streetkid: "LifePaths.StreetKid" } as const;
export type Lifepath = keyof typeof Lifepaths;
/** The attributes an option can check, and the game's build records for them (Solo is Body). */
export const Attributes = { body: "PlayerBuilds.Solo", intelligence: "PlayerBuilds.Netrunner", reflexes: "PlayerBuilds.Reflexes", tech: "PlayerBuilds.Techie", cool: "PlayerBuilds.Cool" } as const;
export type Attribute = keyof typeof Attributes;
/** How hard a check or a payment is. The game turns it into a number that grows with V's level. */
export const Difficulties = ["easy", "medium", "hard", "impossible"] as const;
export type Difficulty = (typeof Difficulties)[number];

export interface ChoiceOption {
  text: string;
  then: SceneItem[];
  /** main: yes or no as written: yellow, or white. Absent: mainOption works it out. */
  main?: boolean;
  /** Only V with this lifepath sees the option. */
  lifepath?: Lifepath;
  /** V needs the attribute at the difficulty's level, or the option shows locked. */
  check?: { attribute: Attribute; difficulty: Difficulty };
  /** V pays this on choosing it: eddies, or a difficulty's price for V's level. Without the money it shows locked. */
  pay?: number | Difficulty;
  /** Written as a map, with its items under then: (the file's list is at the option's path + "then"). */
  map?: boolean;
}

export type SceneItem =
  | { kind: "line"; speaker: string; text: string; voice?: LineVoice }
  | { kind: "choice"; options: ChoiceOption[] }
  | { kind: "set"; fact: string; value: number; add: boolean }
  /** A sound event played on V at this point of the scene. */
  | { kind: "sound"; event: string }
  /** Ends the scene and goes on to this beat. */
  | { kind: "go"; beat: string };

export interface SceneSpec {
  name: string;
  /** A phone call with this person, one of the game's contacts (calls.ts): their name as the line speaker.
   *  Absent: V alone. */
  call?: string;
  /** A call V rejected, or that came while the phone was muted, rings again after this many seconds. */
  retry?: number;
  /** A copy of this game scene (copyScene.ts), played as it is: it has no items. */
  copy?: string;
  /** A copy's way in, its ways out that go to another beat, and where it plays ("V", or a NodeRef). */
  entry?: string;
  exits?: Map<string, string>;
  at?: string;
  items: SceneItem[];
}

/** How long a rejected or muted call waits before it rings again (agreed 2026-12-16). */
export const DefaultRetry = 60;

/**
 * A happening's own parts (design, Happenings, H1; agreed 2027-01-01): a scripted moment in the city that is not a
 * quest, made as the game makes its city scenes, a phase with no journal.
 */
export interface HappeningSpec {
  /** Where it happens: a game trigger area V arrives in, and must be out of for it to appear. */
  stage: { area: string };
  /** When it may appear; every part is optional. Facts are prefixed as set: facts are, `game:` for the game's. */
  appears: { near?: string; time?: "day" | "night"; after?: string; until?: string; chance?: number; called?: boolean };
  /** once, or again after this many game hours once V has left (24 when not written). */
  repeat: "once" | { every: number };
}

/** Game hours a happening waits before it may appear again, when repeat: is not written (agreed 2027-01-01). */
export const DefaultRepeatHours = 24;

export interface Story {
  title: string;
  id: string;
  author: string;
  type: QuestType;
  /** A happening (a `happening:` file) instead of a quest: no journal, no places; its stage, appears: and repeat:. */
  happening?: HappeningSpec;
  description?: string;
  places: Map<string, Place>;
  /** In order; the first starts the quest. */
  beats: Beat[];
  scenes: Map<string, SceneSpec>;
  /** The checklist: what is left for the modder (see checklist.ts). */
  todo: ChecklistItem[];
}

export interface StoryProblem {
  /** Where: "beats go_home 2", "scenes thoughts 2", "id". */
  at: string;
  message: string;
  /** 1-based line in the file, when known. */
  line?: number;
}

export interface StoryRead {
  story?: Story;
  problems: StoryProblem[];
}

const Name = /^[a-z][a-z0-9_]*$/;
/** A beat's name is its objective's id: older files numbered them ("01"). */
const BeatName = /^[a-z0-9_]+$/;
const Speakers = new Set(["V"]);
/** A sound event's name, as the game's list and REDmod custom sounds write them. */
const EventName = /^[A-Za-z0-9_]+$/;
/** A world node's NodeRef, as the game's quests and RedHotTools write it: "#name" or "$/path/#name". */
export const WorldNodeRef = /^(#|\$\/)\S+$/;

/** What is wrong with a sound's on: value, or undefined when it is V or a NodeRef. A bare name gets its # offered. */
export function soundOnProblem(on: string): string | undefined {
  if (/^v$/i.test(on) || WorldNodeRef.test(on)) return undefined;
  const hint = /^[A-Za-z0-9_]+$/.test(on) ? ` Did you mean "#${on}"?` : "";
  return `on is V (the default), or a thing in the world by its NodeRef, such as "#ma_hey_spr_04_speaker" or "$/03_night_city/.../#name", as RedHotTools shows it. A sound on a thing plays only while that thing is loaded.${hint}`;
}

/** The beats a scene can go to, in the order its go: items name them. */
export function sceneGoes(spec: SceneSpec): string[] {
  const found: string[] = [];
  const walk = (items: SceneItem[]) => items.forEach((it) => {
    if (it.kind === "go" && !found.includes(it.beat)) found.push(it.beat);
    if (it.kind === "choice") it.options.forEach((o) => walk(o.then));
  });
  walk(spec.items);
  for (const beat of spec.exits?.values() ?? []) if (!found.includes(beat)) found.push(beat);
  return found;
}

/** Every way through these scene items ends in a go:, so nothing after the scene happens in its beat. */
export function alwaysGoes(items: SceneItem[]): boolean {
  return items.some((it) => it.kind === "go" || (it.kind === "choice" && it.options.every((o) => alwaysGoes(o.then))));
}

/** Whether an option shows yellow, as the game marks options that move the story on: as written (main:), or
 *  when what follows it goes to a beat or sets a fact. */
export function mainOption(o: ChoiceOption): boolean {
  const changes = (items: SceneItem[]): boolean => items.some((it) => it.kind === "go" || it.kind === "set" || (it.kind === "choice" && it.options.some((x) => changes(x.then))));
  return o.main ?? changes(o.then);
}

/** The option's condition in a few words, as the game shows it in front of the option: "Corpo", "Body, hard",
 *  "Pay 500", "Pay, medium". */
export function optionTag(o: ChoiceOption): string | undefined {
  const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
  if (o.lifepath) return { corpo: "Corpo", nomad: "Nomad", streetkid: "Street Kid" }[o.lifepath];
  if (o.check) return `${o.check.attribute === "tech" ? "Technical Ability" : cap(o.check.attribute)}, ${o.check.difficulty}`;
  if (o.pay !== undefined) return typeof o.pay === "number" ? `Pay ${o.pay}` : `Pay, ${o.pay}`;
  return undefined;
}

/** Where an option's items are in the story file, from the option's path. */
export const optionItemsPath = (option: (string | number)[], o: ChoiceOption) => (o.map ? [...option, "then"] : option);

/** A quest's own fact: the quest id is its prefix. A name with "game:" in front is the game's own fact. */
export function factName(story: { id: string }, name: string): string {
  if (name.startsWith("game:")) return name.slice(5);
  return name.startsWith(story.id + "_") ? name : `${story.id}_${name}`;
}

/** A happening's stage, appears: and repeat:, each problem named where it is. */
function readHappening(raw: Record<string, unknown>, add: (path: (string | number)[], at: string, message: string) => void): HappeningSpec {
  const ref = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const stageRaw = raw.stage as Record<string, unknown> | undefined;
  const area = stageRaw && typeof stageRaw === "object" && !Array.isArray(stageRaw) ? ref(stageRaw.area) : "";
  if (stageRaw === undefined) add([], "stage", "A happening needs its stage, where V arrives: stage: { area: \"#<a game trigger area>\" }. Find Quest finds the game's trigger areas.");
  else if (!WorldNodeRef.test(area)) add(["stage"], "stage", `The stage's area "${area}" is not a NodeRef. A trigger area's NodeRef starts with # (in quotes: YAML reads # as a comment), for example "${DefaultPlaceArea}".`);
  else for (const k of Object.keys(stageRaw!)) if (k !== "area") add(["stage", k], "stage", `Unknown key "${k}" in stage. H1's stage is a game trigger area: stage: { area: "#..." }; EDGEbuilder's stages come with H2.`);
  const appears: HappeningSpec["appears"] = {};
  const a = raw.appears;
  if (a !== undefined && (!a || typeof a !== "object" || Array.isArray(a))) add(["appears"], "appears", "appears says when it may appear: appears: { near: \"#...\", time: night, after: <fact>, until: <fact>, chance: 30, called: yes }, each one optional.");
  else if (a) for (const [k, v] of Object.entries(a as Record<string, unknown>)) {
    const p = ["appears", k];
    if (k === "near") { if (WorldNodeRef.test(ref(v))) appears.near = ref(v); else add(p, "appears", `near is a game trigger area by its NodeRef, in quotes ("#..."), where V must be for it to be considered; not "${String(v)}".`); }
    else if (k === "time") { if (v === "day" || v === "night") appears.time = v; else add(p, "appears", `time is day (06:02 to 22:00) or night (22:01 to 06:01), as the game's city scenes use; not "${String(v)}".`); }
    else if (k === "after" || k === "until") { if (ref(v)) appears[k] = ref(v); else add(p, "appears", `${k} is a fact: ${k}: q001_done (the happening's own, prefixed), or game:<fact> for one of the game's.`); }
    else if (k === "chance") { const n = Number(v); if (Number.isInteger(n) && n >= 1 && n <= 100) appears.chance = n; else add(p, "appears", `chance is a whole number from 1 to 100: the chance in a hundred that it appears on a visit; not "${String(v)}".`); }
    else if (k === "called") { if (v === true || v === "yes" || v === false || v === "no") appears.called = v === true || v === "yes"; else add(p, "appears", "called is yes or no: yes waits for its start fact, <id>_start, which a quest or a REDnode package sets."); }
    else add(p, "appears", `Unknown key "${k}" in appears. Keys: near, time, after, until, chance, called.`);
  }
  let repeat: HappeningSpec["repeat"] = { every: DefaultRepeatHours };
  const r = raw.repeat;
  if (r === "once") repeat = "once";
  else if (r && typeof r === "object" && !Array.isArray(r) && Object.keys(r).length === 1 && Number((r as { every?: unknown }).every) > 0) repeat = { every: Number((r as { every: unknown }).every) };
  else if (r !== undefined) add(["repeat"], "repeat", `repeat is once, or { every: <game hours> }: how long after V has left it may appear again (${DefaultRepeatHours} when not written).`);
  return { stage: { area }, appears, repeat };
}

export function readStory(text: string): StoryRead {
  const problems: StoryProblem[] = [];
  const doc = parseDocument(text);
  const lineOf = (offset?: number) => (offset === undefined ? undefined : text.slice(0, offset).split("\n").length);
  for (const e of doc.errors) problems.push({ at: "file", message: `The file is not valid YAML: ${e.message.split("\n")[0]}`, line: lineOf(e.pos?.[0]) });
  if (doc.errors.length) return { problems };

  // Line numbers: find a node by its path in the document.
  const lineAt = (path: (string | number)[]) => {
    const node = doc.getIn(path, true) as { range?: [number, number, number] } | undefined;
    return lineOf(node?.range?.[0]);
  };
  const add = (path: (string | number)[], at: string, message: string) => problems.push({ at, message, line: lineAt(path) });

  const raw = doc.toJS() as Record<string, unknown> | null;
  if (!raw || typeof raw !== "object") return { problems: [{ at: "file", message: "The file is empty. It needs at least quest, id, author and steps." }] };

  const str = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string).trim() : raw[k] === undefined ? "" : String(raw[k]));
  // A happening (design, Happenings, H1): happening: instead of quest:, no journal and no places.
  const isHappening = raw.happening !== undefined;
  if (isHappening && raw.quest !== undefined) add(["happening"], "happening", "A file is a quest (quest:) or a happening (happening:), not both.");
  const title = str(isHappening ? "happening" : "quest");
  const id = str("id");
  const author = str("author");
  const type = (str("type") || "side") as QuestType;
  if (!title) add([isHappening ? "happening" : "quest"], isHappening ? "happening" : "quest", isHappening ? "The happening needs a name: happening: Radio static" : "The quest needs a title: quest: Lost Shard");
  if (!Name.test(id)) add(["id"], "id", `The id "${id}" must be lower case letters, digits and _, starting with a letter, for example lost_shard. It names the files and starts every fact.`);
  if (!Name.test(author)) add(["author"], "author", `The author "${author}" must be lower case letters, digits and _. The files go in a folder of that name.`);
  if (!isHappening && type !== "side" && type !== "minor") add(["type"], "type", `type is "side" or "minor" (where the quest shows in the journal), not "${type}".`);
  if (isHappening && raw.places !== undefined) add(["places"], "places", "A happening has no places: it is not in the journal and shows no map marker. Where it happens is its stage: stage: { area: \"#<a game trigger area>\" }.");

  // Places.
  const places = new Map<string, Place>();
  const rawPlaces = (raw.places ?? {}) as Record<string, unknown>;
  if (typeof rawPlaces !== "object" || Array.isArray(rawPlaces)) add(["places"], "places", "places is a list of names, each with marker: <a game map marker>.");
  else for (const [name, v] of Object.entries(rawPlaces)) {
    const p = (v ?? {}) as Record<string, unknown>;
    const area = p.area === undefined ? undefined : String(p.area).trim();
    if (area !== undefined && !/^[#$]/.test(area)) add(["places", name, "area"], `places ${name}`, `The area "${area}" is not a NodeRef. A trigger area's NodeRef starts with #, for example ${DefaultPlaceArea} (in quotes: YAML reads # as a comment).`);
    if (typeof p.marker === "string" && p.marker.trim()) places.set(name, { name, marker: p.marker.trim(), area: area || undefined });
    // A bare world position does not work in the game: a quest's marker and arrival need a world node (in-game test 2026-10-22).
    else if (p.at !== undefined) add(["places", name, "at"], `places ${name}`, `The place "${name}" has at: [x, y, z], which the game cannot use yet: a quest's map marker and arrival need a world node. Use marker: <a game map marker's journal path> near where you want it (Find Quest finds them).`);
    else add(["places", name], `places ${name}`, `The place "${name}" needs marker: <a game map marker's journal path>, for example ${DefaultPlaceMarker} (V's apartment door).`);
  }

  // Scenes (read before steps so steps can refer to them).
  const scenes = new Map<string, SceneSpec>();
  const rawScenes = (raw.scenes ?? {}) as Record<string, unknown>;
  const goes: { beat: string; path: (string | number)[]; at: string }[] = []; // checked once the beats are read
  const voiceIds = new Map<string, string>(); // id -> where, so no two lines share one
  const readVoice = (v: unknown, p: (string | number)[], where: string): LineVoice | undefined => {
    if (v === null || v === undefined) return {}; // an empty voice: gets its id when the quest is made
    if (typeof v !== "object" || Array.isArray(v)) { add(p, where, "voice: says how the line is spoken: voice: { direction: Quiet and tired., say: \"[sighs] Long day.\" }"); return undefined; }
    const o = v as Record<string, unknown>;
    for (const k of Object.keys(o)) if (!["id", "direction", "say"].includes(k)) add([...p, k], where, `Unknown key "${k}" in voice. Keys: direction (how it is spoken, in plain words), say (the line as spoken, with [tags]), id (written by EDGEquest).`);
    const voice: LineVoice = {};
    if (o.id !== undefined) {
      const id = String(o.id);
      if (!/^[a-z0-9]{2,16}$/.test(id)) add([...p, "id"], where, `The voice id "${id}" must be 2 to 16 lower case letters and digits. EDGEquest writes it; a take is kept by it.`);
      else if (voiceIds.has(id)) add([...p, "id"], where, `Two lines have the voice id "${id}" (also ${voiceIds.get(id)}). Remove this one; making the quest gives the line a new one.`);
      voiceIds.set(id, where);
      voice.id = id;
    }
    for (const k of ["direction", "say"] as const) {
      if (o[k] === undefined || o[k] === null) continue;
      if (typeof o[k] !== "string" || !(o[k] as string).trim()) add([...p, k], where, `voice ${k} is text.`);
      else voice[k] = (o[k] as string).trim();
    }
    return voice;
  };
  const readEvent = (v: unknown, p: (string | number)[], where: string, kind: "music" | "sound"): string | undefined => {
    const event = typeof v === "string" ? v.trim() : "";
    if (EventName.test(event)) return event;
    add(p, where, kind === "music"
      ? `music names a music cue, a sound event such as mus_q104_drone_flight_01_START (and its _STOP to end it). EDGEwave's Sound Events finds them.`
      : `sound names a sound event, such as sa_airdrop_package_land, or a custom sound's event from EDGEwave (edgewave_<name>).`);
    return undefined;
  };
  const readItems = (list: unknown, path: (string | number)[], at: string, speakers: Set<string>): SceneItem[] => {
    const items: SceneItem[] = [];
    if (!Array.isArray(list)) { add(path, at, "A scene is a list of lines (V: text), choices, facts to set, sounds and go: <beat>."); return items; }
    list.forEach((it, i) => {
      const p = [...path, i], where = `${at} ${i + 1}`;
      if (!it || typeof it !== "object" || Array.isArray(it)) { add(p, where, `"${String(it)}" is not a line. Write a line as V: text.`); return; }
      const o = it as Record<string, unknown>;
      const keys = Object.keys(o);
      if (keys.length === 1 && keys[0] === "go") {
        const beat = String(o.go ?? "").trim();
        goes.push({ beat, path: [...p, "go"], at: where });
        if (i < list.length - 1) add(p, where, `go: ends the scene and goes on to the beat ${beat}, so it comes last in its list.`);
        items.push({ kind: "go", beat });
      } else if (keys.length === 1 && keys[0] === "choice") {
        const opts = o.choice as Record<string, unknown>;
        if (!opts || typeof opts !== "object" || Array.isArray(opts) || !Object.keys(opts).length) { add(p, where, "A choice lists its options, each with what follows: choice: { Take it: [ ... ], Leave it: [ ... ] }"); return; }
        const options = Object.entries(opts).map(([text, v], j) => readOption(text, v, [...p, "choice", text], `${where} option ${j + 1}`, speakers));
        if (options.every((o) => o.lifepath || o.check || o.pay !== undefined)) add([...p, "choice"], where, "Every option of this choice has a lifepath, a check or a payment, so some V could have none to pick. Leave at least one option open to everyone.");
        items.push({ kind: "choice", options });
      } else if (keys.length === 1 && keys[0] === "set") {
        const f = readFact(o.set);
        if (!f) add(p, where, "set names a fact, optionally with a value: set: took, or set: { fact: took, to: 2 }, or set: { fact: count, add: 1 }.");
        else items.push({ kind: "set", ...f });
      } else if (keys[0] === "sound" && keys.every((k) => k === "sound" || k === "on")) {
        // In a scene a sound plays on a performer, and V is the only one in EDGEquest's scenes so far.
        if (o.on !== undefined && !/^v$/i.test(String(o.on).trim())) add([...p, "on"], where, `In a scene a sound plays on V, the one person in the scene. To play it on something in the world, make it a sound step of the beat, with on: there.`);
        const event = readEvent(o.sound, [...p, "sound"], where, "sound");
        if (event) items.push({ kind: "sound", event });
      } else if (keys.filter((k) => k !== "voice").length === 1) {
        const speaker = keys.find((k) => k !== "voice")!;
        if (["sound", "set", "go", "choice"].includes(speaker)) { add(p, where, `A ${speaker}: item is not spoken, so it takes no voice:. Delete the voice: under it.`); return; }
        if (!speakers.has(speaker)) { add(p, where, `"${speaker}" cannot speak in this scene. Speakers here: ${[...speakers].join(", ")}.`); return; }
        const voice = "voice" in o ? readVoice(o.voice, [...p, "voice"], where) : undefined;
        items.push({ kind: "line", speaker, text: String(o[speaker] ?? "").trim(), ...(voice ? { voice } : {}) });
        if (!String(o[speaker] ?? "").trim()) add(p, where, `${speaker}'s line is empty.`);
      } else add(p, where, `One line per item: ${keys.join(", ")} are in one item.`);
    });
    return items;
  };
  // An option is the list of what follows it, or a map with that list under then: and what kind it is.
  const readOption = (text: string, v: unknown, p: (string | number)[], where: string, speakers: Set<string>): ChoiceOption => {
    if (v === null || v === undefined) return { text, then: [] };
    if (Array.isArray(v)) return { text, then: readItems(v, p, where, speakers) };
    const o: ChoiceOption = { text, then: [], map: true };
    if (typeof v !== "object") { add(p, where, `The option "${text}" is a list of what follows it, or a map with then: (that list) and its kind: main, lifepath, check or pay.`); return o; }
    const m = v as Record<string, unknown>;
    for (const k of Object.keys(m)) if (!["then", "main", "lifepath", "check", "pay"].includes(k)) add([...p, k], where, `Unknown key "${k}" in the option "${text}". Keys: then (what follows it), main, lifepath, check, pay. A plain option is just its list: ${text}: [ { V: ... } ]`);
    if (m.then !== undefined && m.then !== null) o.then = readItems(m.then, [...p, "then"], where, speakers);
    if (m.main !== undefined) {
      const main = m.main === true || m.main === "yes" ? true : m.main === false || m.main === "no" ? false : undefined;
      if (main === undefined) add([...p, "main"], where, "main is yes (the option shows yellow: it moves the story on) or no (white). Without it, an option that goes to a beat or sets a fact is yellow.");
      else o.main = main;
    }
    if (m.lifepath !== undefined) {
      const words = String(m.lifepath).toLowerCase().replace(/[^a-z]/g, "");
      const lifepath = words === "corporate" ? "corpo" : words;
      if (lifepath in Lifepaths) o.lifepath = lifepath as Lifepath;
      else add([...p, "lifepath"], where, `lifepath is corpo, nomad or streetkid, not "${String(m.lifepath)}".`);
    }
    if (m.check !== undefined) {
      const c = m.check as Record<string, unknown>;
      const keys = c && typeof c === "object" && !Array.isArray(c) ? Object.keys(c) : [];
      const attribute = keys[0]?.toLowerCase().replace(/[^a-z]/g, "").replace(/^technical(ability)?$/, "tech");
      const difficulty = keys.length === 1 ? String(c[keys[0]]).toLowerCase() : "";
      if (keys.length !== 1 || !(attribute! in Attributes) || !(Difficulties as readonly string[]).includes(difficulty)) add([...p, "check"], where, `check names one attribute and how hard it is: check: { body: hard }. Attributes: body, intelligence, reflexes, tech, cool. Difficulties: ${Difficulties.join(", ")}.`);
      else o.check = { attribute: attribute as Attribute, difficulty: difficulty as Difficulty };
    }
    if (m.pay !== undefined) {
      const pay = typeof m.pay === "number" ? m.pay : String(m.pay).toLowerCase();
      if ((typeof pay === "number" && Number.isInteger(pay) && pay > 0) || (Difficulties as readonly unknown[]).includes(pay)) o.pay = pay as number | Difficulty;
      else add([...p, "pay"], where, `pay is eddies (pay: 500) or a difficulty, a price that grows with V's level (pay: medium). Difficulties: ${Difficulties.join(", ")}.`);
    }
    if ([o.lifepath, o.check, o.pay].filter((x) => x !== undefined).length > 1) add(p, where, `The option "${text}" has more than one of lifepath, check and pay. Give it one.`);
    return o;
  };
  if (typeof rawScenes !== "object" || Array.isArray(rawScenes)) add(["scenes"], "scenes", "scenes is a list of names, each with its lines.");
  else for (const [name, v] of Object.entries(rawScenes)) {
    if (!Name.test(name)) add(["scenes", name], `scenes ${name}`, `The scene name "${name}" must be lower case letters, digits and _.`);
    if (Array.isArray(v)) scenes.set(name, { name, items: readItems(v, ["scenes", name], `scenes ${name}`, Speakers) });
    else if (v && typeof v === "object" && typeof (v as Record<string, unknown>).call === "string") {
      const call = String((v as Record<string, unknown>).call).trim();
      const raw = (v as Record<string, unknown>).retry;
      const retry = raw === undefined || raw === null ? undefined : Number(raw);
      if (!call || call === "V") add(["scenes", name, "call"], `scenes ${name}`, "call names who calls V: one of the game's contacts, such as call: judy.");
      if (retry !== undefined && !(retry >= 5)) add(["scenes", name, "retry"], `scenes ${name}`, `retry is the seconds until a rejected call rings again, 5 or more (${DefaultRetry} without it).`);
      for (const k of Object.keys(v)) if (!["call", "retry", "lines"].includes(k)) add(["scenes", name, k], `scenes ${name}`, `Unknown key "${k}" in a phone call. Keys: call, retry, lines.`);
      scenes.set(name, { name, call, ...(retry !== undefined ? { retry } : {}), items: readItems((v as Record<string, unknown>).lines, ["scenes", name, "lines"], `scenes ${name}`, new Set(["V", call])) });
    } else if (v && typeof v === "object" && typeof (v as Record<string, unknown>).copy === "string") {
      const o = v as Record<string, unknown>, where = `scenes ${name}`;
      const copy = String(o.copy).trim().replace(/\//g, "\\");
      if (!/^(base|ep1)\\.+\.scene$/i.test(copy)) add(["scenes", name, "copy"], where, "copy names a game scene by its path, such as base\\quest\\minor_quests\\mq017\\scenes\\mq017_streetkid_chicken_test.scene. Copy Scene on a scene's page fills it in.");
      for (const k of Object.keys(o)) if (!["copy", "entry", "exits", "at"].includes(k)) add(["scenes", name, k], where, `Unknown key "${k}" in a copied scene. Keys: copy, entry, exits, at. Its lines stay the game's.`);
      const at = o.at === undefined || o.at === null ? undefined : String(o.at).trim();
      if (at !== undefined && !/^v$/i.test(at) && !WorldNodeRef.test(at)) add(["scenes", name, "at"], where, `at is V (the scene plays around V), or a place in the world by its NodeRef, such as "#sts_sm_ep1_13_holocall_debrief".`);
      const exits = new Map<string, string>();
      if (o.exits !== undefined && o.exits !== null) {
        if (typeof o.exits !== "object" || Array.isArray(o.exits)) add(["scenes", name, "exits"], where, "exits names the ways out that go to another beat: exits: { refused: go_home }. The others go on with the beat.");
        else for (const [exit, beat] of Object.entries(o.exits as Record<string, unknown>)) {
          exits.set(exit, String(beat));
          goes.push({ beat: String(beat), path: ["scenes", name, "exits", exit], at: where });
        }
      }
      scenes.set(name, { name, copy, ...(o.entry ? { entry: String(o.entry) } : {}), ...(exits.size ? { exits } : {}), ...(at ? { at } : {}), items: [] });
    } else add(["scenes", name], `scenes ${name}`, `The scene "${name}" is a list of lines, call: <who> with lines: for a phone call, or copy: <a game scene>.`);
  }

  // Beats, or the older steps: list read as beats.
  const StepKinds = "arrive, wait, scene, set, music, sound, done, failed";
  const readStep = (s: unknown, p: (string | number)[], where: string): StoryStep | undefined => {
    if (s === "done" || s === "failed") return { kind: s };
    if (!s || typeof s !== "object" || Array.isArray(s)) { add(p, where, `"${String(s)}" is not a step. Steps: ${StepKinds}.`); return undefined; }
    const o = s as Record<string, unknown>;
    if ("arrive" in o) {
      const place = String(o.arrive);
      if (!places.has(place)) add([...p, "arrive"], where, `"${place}" is not one of the places (${[...places.keys()].join(", ") || "none yet"}).`);
      // Arriving is V inside the place's trigger area; a distance did not fire in the game (test 2, 2026-10-22).
      if (o.within !== undefined) add([...p, "within"], where, `arrive no longer takes within: V arrives by entering the place's trigger area (the place's area:).`);
      return { kind: "arrive", place };
    }
    if ("wait" in o) {
      const seconds = Number(o.wait);
      if (!(seconds > 0)) add([...p, "wait"], where, "wait is a number of seconds, more than 0.");
      return { kind: "wait", seconds };
    }
    if ("scene" in o) {
      const scene = String(o.scene);
      if (!scenes.has(scene)) add([...p, "scene"], where, `"${scene}" is not one of the scenes (${[...scenes.keys()].join(", ") || "none yet"}).`);
      return { kind: "scene", scene };
    }
    if ("set" in o) {
      const f = readFact(o.set);
      if (!f) { add(p, where, "set names a fact, optionally with a value: set: took, or set: { fact: took, to: 2 }, or set: { fact: count, add: 1 }."); return undefined; }
      return { kind: "set", ...f };
    }
    for (const kind of ["music", "sound"] as const) {
      if (!(kind in o)) continue;
      const event = readEvent(o[kind], [...p, kind], where, kind);
      if (o.on === undefined || o.on === null) return event ? { kind, event } : undefined;
      // Where a sound plays: on V, or on a thing in the world, as 930 of the game's 1,377 quest sound nodes
      // do (an EntityRef to a world node: a speaker, a car, a community; EDGEquest #7, 2026-12-04).
      const on = String(o.on).trim();
      if (kind === "music") { add([...p, "on"], where, "Music plays everywhere, so it takes no on:. A sound step can play on a thing in the world."); return event ? { kind, event } : undefined; }
      const wrong = soundOnProblem(on);
      if (wrong) add([...p, "on"], where, wrong);
      return event ? { kind, event, ...(on !== "V" && WorldNodeRef.test(on) ? { on } : {}) } : undefined;
    }
    add(p, where, "objective" in o ? "A beat has one objective, under its name. Start a new beat for the next objective." : `Unknown step ${Object.keys(o).join(", ")}. Steps: ${StepKinds}.`);
    return undefined;
  };
  const checkMarker = (marker: string | undefined, p: (string | number)[], where: string) => {
    if (marker !== undefined && !places.has(marker)) add(p, where, `The marker "${marker}" is not one of the places (${[...places.keys()].join(", ") || "none yet"}).`);
  };
  const beats: Beat[] = [];
  const explicitNext = new Map<Beat, { name: string; path: (string | number)[] }>();
  const beatPath = new Map<Beat, (string | number)[]>();
  if (raw.beats !== undefined && raw.steps !== undefined) add(["steps"], "steps", "A story has beats: or steps:, not both. Move the steps into beats.");
  else if (raw.beats !== undefined) {
    const rawBeats = raw.beats as Record<string, unknown>;
    if (!rawBeats || typeof rawBeats !== "object" || Array.isArray(rawBeats) || !Object.keys(rawBeats).length) add(["beats"], "beats", "beats names the quest's beats, each with its objective and steps: beats: { go_home: { objective: Go home, steps: [ { arrive: home } ] } }");
    else for (const [name, v] of Object.entries(rawBeats)) {
      const p = ["beats", name], where = `beats ${name}`;
      if (!BeatName.test(name)) add(p, where, `The beat name "${name}" must be lower case letters, digits and _.`);
      if (name === "none") add(p, where, "A beat can't be named none: next: none says that no beat follows.");
      if (!v || typeof v !== "object" || Array.isArray(v)) { add(p, where, `The beat ${name} needs its objective: ${name}: { objective: Go home, steps: [ ... ] }`); continue; }
      const o = v as Record<string, unknown>;
      for (const k of Object.keys(o)) if (!["objective", "marker", "steps", "next"].includes(k)) add([...p, k], where, `Unknown key "${k}" in a beat. Keys: objective, marker, steps, next.`);
      const objective = String(o.objective ?? "").trim();
      if (!objective && !isHappening) add(p, where, `The beat ${name} needs its objective, the line the journal shows: objective: Go home`);
      if (isHappening && (o.objective !== undefined || o.marker !== undefined)) add([...p, o.objective !== undefined ? "objective" : "marker"], where, "A happening's beat has no objective and no marker: a happening is not in the journal.");
      const marker = o.marker === undefined ? undefined : String(o.marker);
      checkMarker(marker, [...p, "marker"], where);
      const beat: Beat = { name, objective, marker, steps: [] };
      if (o.steps !== undefined && o.steps !== null && !Array.isArray(o.steps)) add([...p, "steps"], where, "steps is a list: steps: [ { arrive: home }, done ]");
      else (o.steps as unknown[] | undefined)?.forEach((s, i) => { const st = readStep(s, [...p, "steps", i], `${where} ${i + 1}`); if (st) beat.steps.push(st); });
      if (o.next !== undefined) explicitNext.set(beat, { name: String(o.next), path: [...p, "next"] });
      beatPath.set(beat, p);
      beats.push(beat);
    }
  } else if (raw.steps !== undefined && isHappening) add(["steps"], "steps", "A happening has beats:, each with its steps: beats: { arrival: { steps: [ ... ] } }");
  else if (raw.steps !== undefined) {
    const rawSteps = raw.steps;
    let current: Beat | undefined;
    if (!Array.isArray(rawSteps) || !rawSteps.length) add(["steps"], "steps", "The quest needs steps: at least one objective.");
    else rawSteps.forEach((s, i) => {
      const p = ["steps", i], where = `steps ${i + 1}`;
      if (s && typeof s === "object" && !Array.isArray(s) && "objective" in s) {
        const o = s as Record<string, unknown>;
        const name = o.id === undefined ? String(beats.length + 1).padStart(2, "0") : String(o.id);
        if (!BeatName.test(name)) add([...p, "id"], where, `The objective id "${name}" must be lower case letters, digits and _.`);
        const marker = o.marker === undefined ? undefined : String(o.marker);
        checkMarker(marker, [...p, "marker"], where);
        current = { name, objective: String(o.objective ?? "").trim(), marker, steps: [] };
        if (!current.objective) add(p, where, "The objective's text is empty.");
        beatPath.set(current, ["steps"]);
        beats.push(current);
        return;
      }
      const st = readStep(s, p, where);
      if (!st) return;
      if (!current) add(p, where, "Start the steps with an objective: the journal needs one before anything happens.");
      else current.steps.push(st);
    });
    if (Array.isArray(rawSteps) && rawSteps.length && !beats.length) add(["steps"], "steps", "The quest needs at least one objective, or it never shows in the journal.");
  } else add([], "beats", isHappening ? "The happening needs beats: at least one, with its steps. beats: { arrival: { steps: [ ... ] } }" : "The quest needs beats: at least one, with its objective. beats: { go_home: { objective: Go home, steps: [ ... ] } }");
  if (isHappening) for (const b of beats) b.steps.forEach((st, i) => {
    if (st.kind === "arrive") add([...(beatPath.get(b) ?? ["beats", b.name]), "steps", i], `beats ${b.name} ${i + 1}`, "A happening starts when V arrives in its stage, so its beats have no arrive:.");
    if (st.kind === "done" || st.kind === "failed") add([...(beatPath.get(b) ?? ["beats", b.name]), "steps", i], `beats ${b.name} ${i + 1}`, `A happening is not in the journal, so it has no ${st.kind}: it ends after its last beat, and repeat: says whether it comes again.`);
  });

  const beatNames = beats.map((b) => b.name);
  for (const d of beatNames.filter((x, i) => beatNames.indexOf(x) !== i)) add(["beats"], "beats", `Two beats (objectives) are named "${d}".`);
  const known = (name: string) => beatNames.includes(name);
  const beatList = () => beatNames.join(", ") || "none yet";
  beats.forEach((b, i) => {
    const ending = b.steps.findIndex((s) => s.kind === "done" || s.kind === "failed");
    if (ending >= 0 && ending < b.steps.length - 1 && !isHappening) add(beatPath.get(b)!, `beats ${b.name}`, `${b.steps[ending].kind} ends the quest, so it is the beat ${b.name}'s last step.`);
    const next = explicitNext.get(b);
    if (ending >= 0) { if (next) add(next.path, `beats ${b.name}`, `The beat ${b.name} ends the quest (${b.steps[ending].kind}), so it has no next.`); return; }
    if (next?.name === "none") return; // nothing follows: the quest stays open after this beat
    if (next && !known(next.name)) add(next.path, `beats ${b.name}`, `next: "${next.name}" is not one of the beats (${beatList()}), or none.`);
    b.next = next?.name ?? beats[i + 1]?.name;
  });
  for (const g of goes) if (!known(g.beat)) add(g.path, g.at, `go: "${g.beat}" is not one of the beats (${beatList()}).`);

  const todo = readChecklist(raw.todo);
  for (const p of todo.problems) add(["todo"], p.at, p.message);

  const happening = isHappening ? readHappening(raw, add) : undefined;
  const keys = isHappening ? ["happening", "id", "author", "description", "stage", "appears", "repeat", "beats", "scenes", "todo"] : ["quest", "id", "author", "type", "description", "places", "beats", "steps", "scenes", "todo"];
  for (const k of Object.keys(raw)) if (!keys.includes(k) && !(isHappening && (k === "places" || k === "quest"))) add([k], k, `Unknown key "${k}". Keys: ${keys.filter((x) => x !== "steps").join(", ")}.`);

  if (problems.length) return { problems };
  const story: Story = { title, id, author, type, description: str("description") || undefined, places, beats, scenes, todo: todo.items, ...(happening ? { happening } : {}) };
  if (happening) {
    const a = happening.appears;
    if (a.after) a.after = factName(story, a.after);
    if (a.until) a.until = factName(story, a.until);
  }
  // Facts named without the quest's prefix get it.
  for (const b of beats) for (const s of b.steps) if (s.kind === "set") s.fact = factName(story, s.fact);
  const prefix = (items: SceneItem[]) => items.forEach((it) => {
    if (it.kind === "set") it.fact = factName(story, it.fact);
    if (it.kind === "choice") it.options.forEach((o) => prefix(o.then));
  });
  for (const sc of scenes.values()) prefix(sc.items);
  return { story, problems };
}

/** A story file's checklist as the next make would leave it, without writing anything: the items written in
 *  todo: plus the stand-ins found now; with the project, voice takes count from EDGEwave's record. A story
 *  file with problems gives only what todo: says. */
export function storyChecklist(text: string, project?: string, cacheDir = defaultCacheDir()): { items: ChecklistItem[]; problems: StoryProblem[]; current: boolean } {
  const read = readStory(text);
  if (!read.story) {
    let raw: unknown;
    try { raw = (parseDocument(text).toJS() as Record<string, unknown> | null)?.todo; } catch { raw = undefined; }
    return { items: readChecklist(raw).items, problems: read.problems, current: false };
  }
  const record = project ? readVoiceRecord(project, read.story.id) : undefined;
  const game = loadSoundEvents(cacheDir)?.names;
  const sounds = game && { game, custom: project ? customSoundNames(project) : new Set<string>() };
  return { items: syncChecklist(text, findStandIns(read.story, record, sounds, project)).items, problems: [], current: true };
}

function readFact(v: unknown): { fact: string; value: number; add: boolean } | undefined {
  if (typeof v === "string" && v.trim()) return { fact: v.trim(), value: 1, add: false };
  if (v && typeof v === "object" && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    if (typeof o.fact !== "string" || !o.fact.trim()) return undefined;
    if (o.add !== undefined) return Number.isFinite(Number(o.add)) ? { fact: o.fact.trim(), value: Number(o.add), add: true } : undefined;
    const to = o.to === undefined ? 1 : Number(o.to);
    return Number.isFinite(to) ? { fact: o.fact.trim(), value: to, add: false } : undefined;
  }
  return undefined;
}

/** A new happening file's text: the template New Happening starts from (H1, 2027-01-01). At V's apartment, at night,
 *  on a chance: the radio's sound once it has loaded, then V's thought. */
export function happeningTemplate(o: { title: string; id: string; author: string; area?: string }): string {
  return `# EDGEquest happening file: a moment in the city that is not a quest. EDGEquest makes the game files from it.
happening: ${o.title}
id: ${o.id}
author: ${o.author}
description: A happening made by EDGEquest. Something small V notices at home at night.

stage: { area: "${o.area || DefaultPlaceArea}" }   # where V arrives; any game trigger area works (Find Quest finds them)
appears:                  # when it may appear; each line is optional
  time: night             # day or night
  chance: 50              # in a hundred, each time V arrives
repeat: { every: 24 }     # game hours before it may come again, once V has left; or once

beats:                    # what happens when V arrives; a choice can go: to another beat
  arrival:
    steps:
      - sound: sa_airdrop_package_land
        on: "#q001_v_radio"   # on V's radio, once it has loaded
      - scene: thoughts

scenes:
  thoughts:
    - V: What was that?
      voice:
        direction: Startled, then curious, thinking aloud.
`;
}

/** A new story file's text: the template New Quest starts from. */
export function storyTemplate(o: { title: string; id: string; author: string; type?: QuestType; objective?: string; place?: string; placeName?: string }): string {
  const place = o.placeName || "spot";
  const marker = o.place || `${DefaultPlaceMarker}   # V's apartment door; any game map marker works`;
  // The default marker's own area is a romance quest's; V's apartment quest has the same room as an area.
  const area = o.place ? "" : `\n    area: "${DefaultPlaceArea}"   # V arrives inside this; leave it out to use the marker's own`;
  return `# EDGEquest story file. EDGEquest makes the game files from it: edit this file, not those.
quest: ${o.title}
id: ${o.id}
author: ${o.author}
type: ${o.type ?? "side"}
description: ${TemplateDescription}

places:
  ${place}:
    marker: ${marker}${area}

beats:                    # the quest's beats in order; a choice can go: to another
  arrive:
    objective: ${o.objective || "Go to the place"}
    marker: ${place}
    steps:
      - arrive: ${place}
      - scene: arrival      # the choice in it picks the next beat
  look:
    objective: Look around
    steps:
      - wait: 3
      - done              # an ending
  leave:
    objective: Think it over
    steps:
      - wait: 3
      - done              # the other ending

scenes:
  arrival:
    - V: Here it is.
      # how the line is spoken, for text-to-speech (EDGEwave)
      voice:
        direction: Quiet and a little unsure, thinking aloud.
        say: "[quietly] Here it is."
    - choice:
        Look around:
          - V: Let's see what's here.
          - set: looked
          - go: look
        Leave:
          - V: Not worth it.
          - go: leave
`;
}
