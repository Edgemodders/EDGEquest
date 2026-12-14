// Speaking scenes for other tools (EDGEquest #12): a .scene in which people REDnode spawned, found in the
// world by an entity tag, speak lines by their string id with voice, lips and subtitle; and a phase of
// slots that plays each scene when its fact is set and sets <fact>_done when it ends, which REDnode's
// scenes.play waits for.
//
// The rules come from REDnode's #69 round 3 (REDnode docs/world.md, "#69 round 3: passed" and "#69 next",
// game 2.51, 2026-12-12) and its spike generator (REDnode tools/spikes/s69-scene/make.mjs), which copied
// EDGEquest's own scene and phase writers:
//   - the scene's own actors are numbered from 0 and V after them (with V at 0 every line and end crashed);
//   - each person is found in the world by a tag (findInWorld); a scene never spawns its own (spawnDespawn:
//     its person is never linked to the actor slot, and its lines and its end crash);
//   - every line's speaker is in the scene (a line without one crashes the game);
//   - each speaking actor's lip sync set is listed in the scene, with a facial idle on the head; no body
//     idle, so a workspot keeps the body;
//   - a line plays voice, subtitle and lips only when its string id is registered (a voice-over map entry
//     and a subtitle entry); the text kept in the scene's own store is not what shows.

import * as fs from "fs";
import * as path from "path";
import type { BridgeClient } from "../bridgeClient";
import type { Json } from "../graph";
import type { LineDetail } from "../types";
import { GraphBuilder } from "./phase";
import { SceneEntry, SceneExit } from "./layout";
import { Instances, cname, cr2wJson, handle, nodeRef, resource, stableId, tweakId } from "./wk";

/** Someone REDnode spawned with a tag (`world.spawn({ tags })`), who the scene finds in the world. */
export interface SpeakingActor {
  /** The actor's name in the scene, and how lines name their speaker. Not "V". */
  name: string;
  /** The entity tag the scene finds them by. */
  tag: string;
  /** A game scene where this character speaks: their record, voice tag, lip sync set, cinematic animation
   *  sets and facial idle are copied from its actor named `actor`; without `actor`, its actor whose voice tag
   *  is `voiceTag` (from.voiceTag, else the actor's own voiceTag); without either, its actor named `name`. */
  from?: { scene: string; actor?: string; voiceTag?: string };
  /** Their character record (TweakDB), when not copied from `from`. */
  record?: string;
  /** Their voice tag id (decimal), when not copied from `from`. */
  voiceTag?: string;
  /** Their lip sync set (.anims game path), in place of the one `from` gives: a made set from REDcode. */
  lipsync?: string;
}

export interface SpeakingLine {
  /** An actor's name, or "V". */
  speaker: string;
  /** The line's string id (a scene line's locstring ruid), decimal or 0x hex. It must be registered in the
   *  game or the mod (a subtitle entry and a voice-over map entry) to play its voice, text and lips. */
  stringId: string;
  /** When it starts in the scene, in ms. By default 1000 ms for the first line, then right after the one before. */
  at?: number;
  /** How long it lasts, in ms. By default the length of its voice in the game's voice-over maps. */
  ms?: number;
  /** Its words, kept in the scene's own text store (the subtitle comes from the registered entry). By default read from the subtitle files. */
  text?: string;
  /** Who it is spoken to: an actor's name or "V". V by default, or the first actor for V's own lines. */
  to?: string;
}

export interface SpeakingScene {
  /** Where the scene goes, as a game path: mod\<yours>\....scene. */
  path: string;
  actors: SpeakingActor[];
  lines: SpeakingLine[];
  /** How long the scene lasts after its last line, in ms (3000: REDnode's S1 ended there and gave the person back). */
  holdMs?: number;
}

/** One scene of a phase of slots: it plays when `fact` is set to 1 and sets `<fact>_done` to 1 when it ends. */
export interface ScenePhaseSlot {
  scene: string;
  fact: string;
}

export interface SpeakingRequest {
  /** The archive folder the files are written under, at their game paths: a WolvenKit project's
   *  source\archive, or a folder the caller packs. */
  outDir: string;
  scenes?: SpeakingScene[];
  /** A phase that plays the scenes by their facts, at a game path. */
  phase?: { path: string; slots: ScenePhaseSlot[] };
  /** Where to write the .archive.xl that adds the phase under the game's root quest (a full file path). */
  xl?: string;
  /** A WolvenKit project whose subtitle entries count as registered, beside the game's. */
  projectDir?: string;
  /** The language whose subtitle files and voice lengths are read; en-us by default. */
  language?: string;
}

export interface SpeakingLineMade {
  scene: string;
  speaker: string;
  stringId: string;
  at: number;
  ms: number;
  text: string;
  /** False when the string id has no subtitle entry in the game or the project. */
  registered: boolean;
}

export interface SpeakingResult {
  /** The files written, full paths. Nothing is written when there are errors. */
  files: string[];
  /** What stops the files being written: each would crash the game or cannot be made. */
  errors: string[];
  /** What is written but may not play as hoped. */
  warnings: string[];
  lines: SpeakingLineMade[];
}

const NoId = 4294967295;
const DefaultHold = 3000;
const DefaultFirstLine = 1000;
/** Words every placeholder warning holds, so writeSpeakingFiles can gather them into one. */
const PlaceholderNote = "plays nothing";
/** V's voice tag, as the game's scenes with V give it. */
const VVoiceTag = "1103967280742240864";
const isV = (s: string | undefined) => /^v$/i.test(s?.trim() ?? "");
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A string id as a decimal string, from decimal or 0x hex; undefined when it is neither or 0. */
export function stringIdOf(s: string): string | undefined {
  const t = String(s ?? "").trim();
  try {
    if (/^0x[0-9a-f]{1,16}$/i.test(t) || /^\d{1,20}$/.test(t)) {
      const n = BigInt(t);
      return n > 0n && n < 1n << 64n ? n.toString() : undefined;
    }
  } catch { /* not a number */ }
  return undefined;
}
/** A line's lip sync clip names: f_ and m_ with its string id in 16 hex digits, as the game names them. */
export const lipClip = (stringId: string, side: "f" | "m") => `${side}_${BigInt(stringId).toString(16).toUpperCase().padStart(16, "0")}`;

/** A game path for a file of the mod's own: relative, with backslashes, not one of the game's. */
function gamePathProblem(what: string, p: string, ext: string): string | undefined {
  const s = String(p ?? "").trim();
  if (!s) return `${what} has no path.`;
  if (/^[a-z]:|^[\\/]/i.test(s)) return `${what}: "${s}" is a folder on disk; give a game path such as mod\\<yours>\\${ext === ".scene" ? "line" : "scenes"}${ext}.`;
  if (!s.toLowerCase().endsWith(ext)) return `${what}: "${s}" does not end in ${ext}.`;
  if (/^(base|ep1)[\\/]/i.test(s)) return `${what}: "${s}" is under base\\ or ep1\\, where it would replace a game file for everyone with the mod. Put it under mod\\<yours>\\.`;
  return undefined;
}
const gamePath = (p: string) => String(p).trim().replace(/\//g, "\\");

/** What in a scene's spec would crash the game or cannot be written: checked before anything is read. */
export function speakingSceneErrors(spec: SpeakingScene): string[] {
  const errors: string[] = [];
  const at = `The scene ${spec?.path ? `"${spec.path}"` : "(no path)"}`;
  const p = gamePathProblem(at, spec?.path, ".scene");
  if (p) errors.push(p);
  const actors = spec?.actors ?? [];
  const lines = spec?.lines ?? [];
  // A scene with no lines is a placeholder (an unused slot of a fixed phase): it may have no actors.
  if (!actors.length && lines.length) errors.push(`${at} has lines but no actors: a speaking scene needs someone REDnode spawned with a tag.`);
  const names = new Set<string>();
  for (const a of actors) {
    const name = String(a?.name ?? "").trim();
    if (!name) { errors.push(`${at}: an actor has no name.`); continue; }
    if (isV(name) || /^player$/i.test(name)) errors.push(`${at}: "${name}" cannot be an actor's name; V is in every scene already.`);
    if (names.has(name.toLowerCase())) errors.push(`${at}: two actors are called "${name}".`);
    names.add(name.toLowerCase());
    if (!/^[A-Za-z0-9_.-]+$/.test(String(a.tag ?? ""))) errors.push(`${at}: ${name}'s tag "${a.tag ?? ""}" must be one word (letters, digits, _ . -): the scene finds them by it.`);
    if (a.voiceTag !== undefined && !/^\d+$/.test(String(a.voiceTag))) errors.push(`${at}: ${name}'s voiceTag "${a.voiceTag}" is not a decimal id.`);
    if (a.from && !String(a.from.scene ?? "").toLowerCase().endsWith(".scene")) errors.push(`${at}: ${name}'s from.scene "${a.from.scene ?? ""}" is not a .scene path.`);
    if (a.from?.voiceTag !== undefined && !/^\d+$/.test(String(a.from.voiceTag))) errors.push(`${at}: ${name}'s from.voiceTag "${a.from.voiceTag}" is not a decimal id.`);
  }
  for (const [i, l] of lines.entries()) {
    const n = `${at}, line ${i + 1}`;
    if (!isV(l?.speaker) && !names.has(String(l?.speaker ?? "").trim().toLowerCase())) errors.push(`${n}: its speaker "${l?.speaker ?? ""}" is not one of the scene's actors or V. A line whose speaker the scene has not got crashes the game.`);
    if (l?.to !== undefined && !isV(l.to) && !names.has(String(l.to).trim().toLowerCase())) errors.push(`${n}: "to" names "${l.to}", who is not in the scene.`);
    if (!stringIdOf(l?.stringId)) errors.push(`${n}: "${l?.stringId ?? ""}" is not a string id (a decimal number or 0x hex).`);
    if (l?.at !== undefined && !(Number.isFinite(l.at) && l.at >= 0)) errors.push(`${n}: "at" must be 0 or more ms.`);
    if (l?.ms !== undefined && !(Number.isFinite(l.ms) && l.ms > 0)) errors.push(`${n}: "ms" must be more than 0.`);
  }
  if (spec?.holdMs !== undefined && !(Number.isFinite(spec.holdMs) && spec.holdMs >= 0)) errors.push(`${at}: holdMs must be 0 or more.`);
  return errors;
}

/** What in a phase of slots cannot be written. */
export function scenePhaseErrors(phase: { path: string; slots: ScenePhaseSlot[] }): string[] {
  const errors: string[] = [];
  const p = gamePathProblem("The phase", phase?.path, ".questphase");
  if (p) errors.push(p);
  const slots = phase?.slots ?? [];
  if (!slots.length) errors.push("The phase has no slots: give each scene and the fact that starts it.");
  const facts = new Set<string>();
  for (const s of slots) {
    const sp = gamePathProblem(`A slot's scene`, s?.scene, ".scene");
    if (sp) errors.push(sp);
    const f = String(s?.fact ?? "");
    if (!/^[a-z0-9_]+$/i.test(f)) errors.push(`The fact "${f}" must be one word of letters, digits and _.`);
    else if (facts.has(f.toLowerCase())) errors.push(`Two slots start on the fact "${f}".`);
    facts.add(f.toLowerCase());
  }
  return errors;
}

// ---- reading the game -----------------------------------------------------------------------------

/** What the writer reads from the game: a scene's root chunk, lines by string id, and whether a file is there. */
export interface SpeakingSource {
  /** The language of the voices and lip sync sets: en-us by default. */
  language?: string;
  scene(gamePath: string): Promise<Json | null>;
  lines(stringIds: string[]): Promise<LineDetail[]>;
  exists?(gamePath: string): Promise<boolean>;
}

export function speakingSourceFromBridge(bridge: BridgeClient, language = "en-us", projectDir?: string): SpeakingSource {
  const scenes = new Map<string, Promise<Json | null>>();
  return {
    language,
    scene: (p) => {
      const key = p.toLowerCase();
      if (!scenes.has(key)) scenes.set(key, bridge.toJson(p).then((r) => JSON.parse(r.json ?? "null")?.Data?.RootChunk ?? null, () => null));
      return scenes.get(key)!;
    },
    lines: (ids) => bridge.locLines(ids, language, projectDir),
    exists: async (p) => (await bridge.search(p, 5)).items.some((i) => i.name.toLowerCase() === p.toLowerCase()),
  };
}

/** A game scene lists a lip sync set under its own folder (<scenes>\lipsync\en\<scene>\<voice>.anims), a
 *  path with no file; the file is the language's, base\localization\<language>\lipsync\<scenes>\<scene>\<voice>.anims
 *  (mq306's meeting scene and q000's, game 2.5). REDnode's spike listed that one and the lips played. */
export function localizedLipsync(listed: string, language = "en-us"): string | undefined {
  const m = /^(.*)\\lipsync\\[a-z]{2}(?:-[a-z]{2})?\\([^\\]+)\\([^\\]+\.anims)$/i.exec(gamePath(listed));
  return m ? `base\\localization\\${language}\\lipsync\\${m[1]}\\${m[2]}\\${m[3]}` : undefined;
}

/** A part copied from a game file's JSON: {HandleId, Data} becomes a Handle again, so the file's own numbering applies. */
function adopt(x: Json): Json {
  if (Array.isArray(x)) return x.map(adopt);
  if (x && typeof x === "object") {
    if ("HandleId" in x && "Data" in x) return handle(adopt(x.Data));
    if ("HandleRefId" in x) throw new Error("a copied part refers to a handle outside it");
    const out: Json = {};
    for (const [k, v] of Object.entries(x)) out[k] = adopt(v);
    return out;
  }
  return x;
}
const value = (x: Json) => (x && typeof x === "object" ? x.$value ?? x.id ?? x.ruid : x);
const data = (x: Json) => (x && typeof x === "object" && "Data" in x ? x.Data : x);

/** An actor as a game scene has them: what a speaking actor copies. */
export interface CopiedActor {
  record?: string;
  voiceTag?: string;
  lipsync?: string;
  cinematicSets: Json[];
  facialIdle?: Json;
}

/** Reads an actor of a game scene, found by name or by voice tag: their record, voice tag, lip sync set,
 *  cinematic sets and head idle. */
export function copyActor(root: Json, by: { name?: string; voiceTag?: string } | string): CopiedActor | undefined {
  const want = typeof by === "string" ? { name: by } : by;
  const actor = (root?.actors ?? []).find((a: Json) =>
    want.name !== undefined ? sameName(String(a.actorName ?? ""), want.name) : String(value(a.voicetagId) ?? "") === String(want.voiceTag));
  if (!actor) return undefined;
  const refs = data(root.resouresReferences) ?? {};
  const setIndex = Number(actor.lipsyncAnimSet?.id ?? NoId);
  const set = setIndex !== NoId ? refs.lipsyncAnimSets?.[setIndex] : undefined;
  const lipsync = set ? value(set.asyncRefLipsyncAnimSet?.DepotPath ?? set.lipsyncAnimSet?.DepotPath) : undefined;
  const cinematicSets = (actor.bodyCinematicAnimSets ?? []).map((r: Json) => refs.cinematicAnimSets?.[Number(r.id)]).filter(Boolean);
  const performer = Number(actor.actorId?.id) * 256 + 1;
  const facialIdle = (data(root.sceneGraph)?.graph ?? []).flatMap((n: Json) => data(n)?.events ?? []).map(data)
    .find((e: Json) => e?.$type === "scnChangeIdleAnimEvent" && Number(e.performer?.id) === performer && value(e.actorComponent) === "head");
  const record = value(actor.specCharacterRecordId);
  const voiceTag = value(actor.voicetagId);
  return {
    record: record && record !== "0" ? String(record) : undefined,
    voiceTag: voiceTag && voiceTag !== "0" ? String(voiceTag) : undefined,
    lipsync: lipsync && lipsync !== "0" ? String(lipsync) : undefined,
    cinematicSets,
    facialIdle,
  };
}

// ---- writing --------------------------------------------------------------------------------------

const nodeId = (id: number) => ({ $type: "scnNodeId", id });
const outSocket = (name: number, ordinal: number, to: { id: number; ordinal: number }[]) => ({
  $type: "scnOutputSocket",
  stamp: { $type: "scnOutputSocketStamp", name, ordinal },
  destinations: to.map((d) => ({ $type: "scnInputSocketId", isockStamp: { $type: "scnInputSocketStamp", name: 0, ordinal: d.ordinal }, nodeId: nodeId(d.id) })),
});
const tagRef = (tag: string): Json => ({ $type: "gameEntityReference", dynamicEntityUniqueName: cname(""), names: [cname(tag)], reference: nodeRef(""), sceneActorContextName: cname(""), slotName: cname(""), type: "Tag" });
const playerRef = (): Json => ({ $type: "gameEntityReference", dynamicEntityUniqueName: cname(""), names: [], reference: nodeRef("#player"), sceneActorContextName: cname(""), slotName: cname(""), type: "EntityRef" });

export interface WrittenSpeakingScene {
  root?: Json;
  errors: string[];
  warnings: string[];
  lines: SpeakingLineMade[];
}

/** Writes one speaking scene as WolvenKit JSON (its root chunk); nothing when it has errors. */
export async function writeSpeakingScene(spec: SpeakingScene, inst: Instances, source: SpeakingSource): Promise<WrittenSpeakingScene> {
  const errors = speakingSceneErrors(spec);
  const warnings: string[] = [];
  if (errors.length) return { errors, warnings, lines: [] };
  const scenePath = gamePath(spec.path);
  const at = `The scene "${scenePath}"`;
  const key = (s: string) => stableId(`edgequest/speaking/${scenePath.toLowerCase()}/${s}`);

  // The actors as the scene numbers them: its own from 0, V after them.
  const speaks = (name: string) => spec.lines.some((l) => sameName(l.speaker, name));
  const actors: (SpeakingActor & { id: number; copied?: CopiedActor })[] = [];
  for (const [id, a] of spec.actors.entries()) {
    let copied: CopiedActor | undefined;
    if (a.from) {
      const root = await source.scene(gamePath(a.from.scene));
      if (!root) errors.push(`${at}: ${a.name}'s from.scene "${a.from.scene}" is not in the game.`);
      else {
        const tag = a.from.voiceTag ?? a.voiceTag;
        const by = a.from.actor !== undefined ? { name: a.from.actor } : tag !== undefined ? { voiceTag: String(tag) } : { name: a.name };
        copied = copyActor(root, by);
        if (!copied) errors.push(`${at}: "${a.from.scene}" has no actor ${by.name !== undefined ? `called "${by.name}"` : `with the voice tag ${by.voiceTag}`}.`);
      }
    }
    // A copied set is the language's file, not the path the game scene lists (which has no file).
    if (copied?.lipsync && !a.lipsync) {
      const local = localizedLipsync(copied.lipsync, source.language);
      const there = async (p: string) => (source.exists ? source.exists(p) : true);
      if (local && (await there(local))) copied = { ...copied, lipsync: local };
      else if (!(await there(copied.lipsync))) warnings.push(`${at}: ${a.name}'s lip sync set from "${a.from?.scene}" is not in the game for ${source.language ?? "en-us"} (${local ?? copied.lipsync}); their lips may not move. Give lipsync.`);
    }
    const lipsync = a.lipsync ?? copied?.lipsync;
    if (speaks(a.name) && !lipsync) errors.push(`${at}: ${a.name} speaks but has no lip sync set. Give lipsync (an .anims path) or from (a game scene where they speak).`);
    if (speaks(a.name) && !copied?.facialIdle) warnings.push(`${at}: ${a.name} has no facial idle (none is copied without from): without one the face sat in its rest pose, mouth open, in REDnode's tests.`);
    if (!copied?.cinematicSets.length) warnings.push(`${at}: ${a.name} has no cinematic animation sets (they come with from). Scenes with none crashed at their end in REDnode's early runs; whether that holds for a person found by tag is unverified.`);
    actors.push({ ...a, id, copied });
  }
  const V = actors.length;
  if (!spec.lines.length) warnings.push(`${at} has no lines: it ${PlaceholderNote} for ${spec.holdMs ?? DefaultHold} ms and ends, a placeholder for a slot. REDnode's probe of a person found by tag with no line ended cleanly (5 s); ${actors.length ? "" : "with no actors at all, "}unverified for this scene.`);
  const actorId = (name: string) => (isV(name) ? V : actors.find((a) => sameName(a.name, name))!.id);

  // The lines: their length and words from the game's voice-over maps and subtitle files, unless given.
  const ids = spec.lines.map((l) => stringIdOf(l.stringId)!);
  let details: LineDetail[] = [];
  let lookedUp = true;
  try {
    if (ids.length) details = await source.lines(ids);
  } catch (e) {
    lookedUp = false;
    warnings.push(`${at}: the lines could not be looked up in the game (${e instanceof Error ? e.message : String(e)}), so none was checked or timed from its voice.`);
  }
  const made: SpeakingLineMade[] = [];
  let t = DefaultFirstLine;
  for (const [i, l] of spec.lines.entries()) {
    const d = details.find((x) => x?.stringId === ids[i]);
    const seconds = Math.max(d?.length?.female ?? 0, d?.length?.male ?? 0);
    const ms = l.ms ?? (seconds > 0 ? Math.round(seconds * 1000) : undefined);
    const registered = Boolean(d?.female || d?.male);
    if (ms === undefined) { errors.push(`${at}, line ${i + 1}: ${ids[i]} ${lookedUp ? "has no voice in the game's voice-over maps" : "could not be looked up"} to time it by; give ms.`); continue; }
    if (!registered && lookedUp) warnings.push(`${at}, line ${i + 1}: ${ids[i]} has no subtitle entry in the game${d ? " or the project" : ""}. Until it is registered (a subtitle entry and a voice-over map entry), it plays only the speaker's name: no voice, no text and no lips.`);
    const start = l.at ?? t;
    made.push({ scene: scenePath, speaker: isV(l.speaker) ? "V" : actors.find((a) => sameName(a.name, l.speaker))!.name, stringId: ids[i], at: start, ms, text: l.text ?? d?.female ?? d?.male ?? "", registered });
    t = start + ms;
  }
  if (errors.length) return { errors, warnings, lines: [] };

  // Lip sync sets and cinematic sets, each listed once; actors point into the lists.
  const lipsyncSets: string[] = [];
  const cinematic: Json[] = [];
  const cinematicKeys: string[] = [];
  const setOf = (p: string) => {
    const k = lipsyncSets.findIndex((x) => sameName(x, p));
    return k >= 0 ? k : lipsyncSets.push(p) - 1;
  };
  const cineOf = (c: Json) => {
    const k = String(value(c?.asyncAnimSet?.DepotPath) ?? JSON.stringify(c)).toLowerCase();
    const i = cinematicKeys.indexOf(k);
    if (i >= 0) return i;
    cinematicKeys.push(k);
    return cinematic.push(adopt(c)) - 1;
  };

  const actorDefs: Json[] = [];
  const events: Json[] = [];
  const eventSymbols: Json[] = [];
  const addEvent = (e: Json) => {
    events.push(handle(e));
    eventSymbols.push({ $type: "scnSceneEventSymbol", editorEventId: String(268435456 + eventSymbols.length), originNodeId: nodeId(3), sceneEventIds: [{ $type: "scnSceneEventId", id: e.id.id }] });
  };
  for (const a of actors) {
    const lipsync = a.lipsync ?? a.copied?.lipsync;
    const record = a.record ?? a.copied?.record ?? "";
    actorDefs.push(await inst.make("scnActorDef", {
      actorId: { $type: "scnActorId", id: a.id },
      actorName: a.name,
      voicetagId: { $type: "scnVoicetagId", id: String(a.voiceTag ?? a.copied?.voiceTag ?? "0") },
      lipsyncAnimSet: { $type: "scnLipsyncAnimSetSRRefId", id: lipsync ? setOf(gamePath(lipsync)) : NoId },
      bodyCinematicAnimSets: (a.copied?.cinematicSets ?? []).map((c) => ({ $type: "scnCinematicAnimSetSRRefId", id: cineOf(c) })),
      specCharacterRecordId: tweakId(record),
      acquisitionPlan: "findInWorld",
      findActorInWorldParams: { $type: "scnFindEntityInWorldParams", actorRef: tagRef(a.tag), forceMaxVisibility: 0 },
    }));
    // The head's idle from the start, as the game's scenes give a speaker one before a line: the lip sync
    // clip is additive and needs a face under it. Never a body idle: the workspot keeps the body.
    if (a.copied?.facialIdle && speaks(a.name)) {
      addEvent({ ...adopt(a.copied.facialIdle), id: { $type: "scnSceneEventId", id: key(`${a.name}/facial`) }, performer: { $type: "scnPerformerId", id: a.id * 256 + 1 }, startTime: 0 });
    }
  }
  const player = await inst.make("scnPlayerActorDef", {
    acquisitionPlan: "findInContext", actorId: { $type: "scnActorId", id: V }, playerName: "Player",
    findActorInContextParams: { $type: "scnFindEntityInContextParams", contextActorName: cname(""), contextualName: "Player", forceMaxVisibility: 0, specRecordId: tweakId("Character.Player_Puppet_Base"), voiceVagId: { $type: "scnVoicetagId", id: "0" } },
    specCharacterRecordId: tweakId("Character.Player_Puppet_Base"),
    lipsyncAnimSet: { $type: "scnLipsyncAnimSetSRRefId", id: NoId },
    voicetagId: { $type: "scnVoicetagId", id: VVoiceTag },
  });

  const screenplay: Json[] = [];
  const vd: Json[] = [], vp: Json[] = [];
  let end = 0;
  for (const [k, m] of made.entries()) {
    const l = spec.lines[k];
    const speaker = actorId(m.speaker);
    const to = l.to !== undefined ? actorId(l.to) : speaker === V ? 0 : V;
    const itemId = k * 256 + 1;
    screenplay.push({
      $type: "scnscreenplayDialogLine", addressee: { $type: "scnActorId", id: to },
      femaleLipsyncAnimationName: cname(lipClip(m.stringId, "f")), maleLipsyncAnimationName: cname(lipClip(m.stringId, "m")),
      itemId: { $type: "scnscreenplayItemId", id: itemId }, locstringId: { $type: "scnlocLocstringId", ruid: m.stringId }, speaker: { $type: "scnActorId", id: speaker },
      usage: { $type: "scnscreenplayLineUsage", playerGenderMask: { $type: "scnGenderMask", mask: 3 } },
    });
    for (const locale of ["db_db", "en_us"]) {
      const variant = stableId(`${m.stringId}/${locale}`);
      vd.push({ $type: "scnlocLocStoreEmbeddedVariantDescriptorEntry", localeId: locale, locstringId: { $type: "scnlocLocstringId", ruid: m.stringId }, signature: { $type: "scnlocSignature", val: "3" }, variantId: { $type: "scnlocVariantId", ruid: variant }, vpeIndex: vp.length });
      vp.push({ $type: "scnlocLocStoreEmbeddedVariantPayloadEntry", content: m.text, variantId: { $type: "scnlocVariantId", ruid: variant } });
    }
    addEvent({
      $type: "scnDialogLineEvent",
      additionalSpeakers: { $type: "scnAdditionalSpeakers", executionTag: 0, role: "Full", speakers: [] },
      duration: m.ms + 300, executionTagFlags: 0, id: { $type: "scnSceneEventId", id: key(`line/${k}`) }, scalingData: null,
      screenplayLineId: { $type: "scnscreenplayItemId", id: itemId }, startTime: m.at, type: "0", visualStyle: "regular",
      voParams: { $type: "scnDialogLineVoParams", alwaysUseBrainGender: 0, customVoEvent: cname(""), disableHeadMovement: 0, ignoreSpeakerIncapacitation: 0, isHolocallSpeaker: 0, voContext: "Vo_Context_Quest", voExpression: "Vo_Expression_Spoken" },
    });
    end = Math.max(end, m.at + m.ms);
  }

  const start = await inst.make("scnStartNode", { ffStrategy: "automatic", nodeId: nodeId(1) });
  const endNode = await inst.make("scnEndNode", { ffStrategy: "automatic", nodeId: nodeId(2), type: "Terminating" });
  const section = await inst.make("scnSectionNode", {
    actorBehaviors: [...actors.map((a) => a.id), V].map((id) => ({ $type: "scnSectionInternalsActorBehavior", actorId: { $type: "scnActorId", id }, behaviorMode: "OnlyIfAlive" })),
    events, ffStrategy: "automatic", isFocusClue: 0, nodeId: nodeId(3), sectionDuration: { $type: "scnSceneTime", stu: end + (spec.holdMs ?? DefaultHold) },
  });
  const graph = [
    handle({ ...start, outputSockets: [outSocket(0, 0, [{ id: 3, ordinal: 0 }])] }),
    handle({ ...endNode, outputSockets: [] }),
    handle({ ...section, outputSockets: [outSocket(0, 0, [{ id: 2, ordinal: 0 }]), outSocket(1, 0, [])] }),
  ];
  // The game's default: the scene pauses when speakers are more than 6 m apart and goes on under 5 m.
  const interruption = await inst.make("scnInterruptionScenario", {
    enabled: 1, id: { $type: "scnInterruptionScenarioId", id: 0 }, name: cname("Default"), playInterruptLine: 1, playingLinesBehavior: "Default", talkOnReturn: 1,
    interruptConditions: [handle(await inst.make("scnCheckSpeakersDistanceInterruptCondition", { params: { $type: "scnCheckSpeakersDistanceInterruptConditionParams", comparisonType: "Greater", distance: 6 } }))],
    returnConditions: [handle(await inst.make("scnCheckSpeakersDistanceReturnCondition", { params: { $type: "scnCheckSpeakersDistanceReturnConditionParams", comparisonType: "Less", distance: 5 } }))],
  });
  const refs = await inst.make("scnSRRefCollection", {
    lipsyncAnimSets: lipsyncSets.map((p) => ({ $type: "scnLipsyncAnimSetSRRef", asyncRefLipsyncAnimSet: resource(p, "Soft"), lipsyncAnimSet: resource("") })),
    cinematicAnimSets: cinematic,
  });
  const root = await inst.make("scnSceneResource", {
    cookingPlatform: "PLATFORM_PC",
    actors: actorDefs,
    playerActors: [player],
    interruptionScenarios: [interruption],
    resouresReferences: refs,
    sceneGraph: handle(await inst.make("scnSceneGraph", { graph, startNodes: [nodeId(1)], endNodes: [nodeId(2)] })),
    entryPoints: [{ $type: "scnEntryPoint", name: cname(SceneEntry), nodeId: nodeId(1) }],
    exitPoints: [{ $type: "scnExitPoint", name: cname(SceneExit), nodeId: nodeId(2) }],
    screenplayStore: await inst.make("scnscreenplayStore", { lines: screenplay, options: [] }),
    locStore: await inst.make("scnlocLocStoreEmbedded", { vdEntries: vd, vpEntries: vp }),
    debugSymbols: await inst.make("scnDebugSymbols", {
      performersDebugSymbols: [
        ...actors.map((a) => ({ $type: "scnPerformerSymbol", editorPerformerId: key(`performer/${a.name}`), performerId: { $type: "scnPerformerId", id: a.id * 256 + 1 }, entityRef: tagRef(a.tag) })),
        { $type: "scnPerformerSymbol", editorPerformerId: key("performer/V"), performerId: { $type: "scnPerformerId", id: V * 256 + 1 }, entityRef: playerRef() },
      ],
      sceneEventsDebugSymbols: eventSymbols,
      sceneNodesDebugSymbols: [1, 2, 3].map((id) => ({ $type: "scnNodeSymbol", editorEventId: "18446744073709551615", editorNodeId: nodeId(id), nodeId: nodeId(id) })),
      workspotsDebugSymbols: [],
    }),
    sceneCategoryTag: "minorQuests",
    version: 5,
  });
  return { root, errors, warnings, lines: made };
}

/** A phase of slots: per scene, wait for its fact, set it back to 0, play the scene around V, set
 *  `<fact>_done` to 1 when it ends (what REDnode's scenes.play waits for), and wait again. */
export async function writeScenePhase(slots: ScenePhaseSlot[], inst: Instances): Promise<Json> {
  const g = new GraphBuilder(inst);
  const input = await g.node("questInputNodeDefinition", { socketName: cname("In1") }, [], ["Out"]);
  for (const s of slots) {
    const cond = handle(await inst.make("questFactsDBCondition", { type: handle(await inst.make("questVarComparison_ConditionType", { factName: s.fact, value: 1, comparisonType: "GreaterOrEqual" })) }));
    const wait = await g.node("questPauseConditionNodeDefinition", { condition: cond }, ["In"], ["Out"]);
    const reset = await g.node("questFactsDBManagerNodeDefinition", { type: handle(await inst.make("questSetVar_NodeType", { factName: s.fact, value: 0, setExactValue: 1 })) }, ["In"], ["Out"]);
    const location = { $type: "scnWorldMarker", type: "Tag", tag: cname("around_player"), nodeRef: nodeRef("") };
    const scene = await g.node("questSceneNodeDefinition", { sceneFile: resource(gamePath(s.scene)), sceneLocation: location }, [SceneEntry], [SceneExit]);
    const done = await g.node("questFactsDBManagerNodeDefinition", { type: handle(await inst.make("questSetVar_NodeType", { factName: `${s.fact}_done`, value: 1, setExactValue: 1 })) }, ["In"], ["Out"]);
    g.connect(input, "Out", wait, "In");
    g.connect(wait, "Out", reset, "In");
    g.connect(reset, "Out", scene, SceneEntry);
    g.connect(scene, SceneExit, done, "In");
    g.connect(done, "Out", wait, "In");
  }
  await g.node("questOutputNodeDefinition", { socketName: cname("Out1"), type: "Terminating" }, ["In"], []);
  const graph = handle(await inst.make("questGraphDefinition", { nodes: g.nodes }));
  return inst.make("questQuestPhaseResource", { cookingPlatform: "PLATFORM_PC", graph, phasePrefabs: [], inplacePhases: [] });
}

/** The .archive.xl that adds a phase of slots under the game's root quest (merged when a save loads). */
export function scenePhaseXl(phasePath: string): string {
  return `# Made by EDGEquest: speaking scenes played by their facts.
quest:
  phases:
    - path: ${gamePath(phasePath)}
      parent: cyberpunk2077.quest
`;
}

/** Writes speaking scenes, their phase and its .xl through REDbridge. Nothing is written when anything
 *  would crash the game or cannot be made; warnings say what is written but may not play as hoped. */
export async function writeSpeakingFiles(bridge: BridgeClient, req: SpeakingRequest, inst = Instances.fromBridge(bridge), source?: SpeakingSource): Promise<SpeakingResult> {
  const result: SpeakingResult = { files: [], errors: [], warnings: [], lines: [] };
  if (!req?.outDir) result.errors.push("No outDir: give the archive folder to write under.");
  if (!req?.scenes?.length && !req?.phase) result.errors.push("Nothing to write: give scenes, a phase, or both.");
  if (req?.xl && !req.phase) result.errors.push("An xl needs a phase to add.");
  for (const s of req?.scenes ?? []) result.errors.push(...speakingSceneErrors(s));
  if (req?.phase) result.errors.push(...scenePhaseErrors(req.phase));
  if (result.errors.length) return result;

  const src = source ?? speakingSourceFromBridge(bridge, req.language ?? "en-us", req.projectDir);
  const roots: [string, Json][] = [];
  const placeholders: { path: string; warning: string }[] = [];
  for (const s of req.scenes ?? []) {
    const w = await writeSpeakingScene(s, inst, src);
    result.errors.push(...w.errors);
    const note = s.lines.length ? undefined : w.warnings.find((x) => x.includes(PlaceholderNote));
    if (note) placeholders.push({ path: s.path, warning: note });
    result.warnings.push(...w.warnings.filter((x) => x !== note));
    result.lines.push(...w.lines);
    if (w.root) roots.push([gamePath(s.path), w.root]);
  }
  // Many empty slots give one warning, not one each (EDGEweb, 2026-12-13: 31 for one line read as noise).
  if (placeholders.length === 1) result.warnings.push(placeholders[0].warning);
  else if (placeholders.length > 1)
    result.warnings.push(`${placeholders.length} scenes have no lines (${placeholders[0].path} to ${placeholders[placeholders.length - 1].path}): each ${PlaceholderNote} for its holdMs and ends, a placeholder for a slot. REDnode's probe of a person found by tag with no line ended cleanly (5 s); unverified for these scenes.`);
  if (req.phase) roots.push([gamePath(req.phase.path), await writeScenePhase(req.phase.slots, inst)]);
  if (result.errors.length) return { ...result, lines: [] };

  for (const [p, root] of roots) {
    const file = path.join(req.outDir, ...p.split("\\"));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await bridge.fromJson(file, { json: JSON.stringify(cr2wJson(root)) });
    result.files.push(file);
  }
  if (req.xl && req.phase) {
    fs.mkdirSync(path.dirname(req.xl), { recursive: true });
    fs.writeFileSync(req.xl, scenePhaseXl(req.phase.path), "utf8");
    result.files.push(req.xl);
  }
  return result;
}
