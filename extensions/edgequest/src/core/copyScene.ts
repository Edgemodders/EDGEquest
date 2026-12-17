// Copy Scene (docs/design.md, agreed 2026-12-16): a game scene copied into a quest as it is, under the quest's
// own path. Its lines keep their string ids, so the game's own voice and subtitles in every language go on
// working. What still belongs to the scene's old quest is found and shown in plain words; nothing in the copy
// is changed, only where it plays.
//
//   scenes:
//     kirk_talk:
//       copy: base\quest\minor_quests\...\mq017_streetkid_01_kirk_calling.scene
//       entry: start                  # which way in, when the scene has several
//       at: V                         # plays around V; or a world NodeRef. Left out: worked out
//       exits: { refused: go_home }   # a way out that goes to another beat; the others go on with the beat
//
// What was read from the scene is kept beside the quest's made files (.edgequest/<id>.copies.json), so the
// Storyboard and the checklist can show it without the game.

import * as fs from "fs";
import * as path from "path";
import type { BridgeClient } from "./bridgeClient";
import { deref, value, type Json } from "./graph";
import { gameKey, usedBy, type QuestIndex } from "./questIndex";
import { readScene } from "./scene";

/** Where a scene plays when it plays around V. */
export const AroundPlayer = "around_player";

export interface CopiedPerson {
  name: string;
  /** player: V. phone: a contact's figure, on the phone. scene: the scene brings them. quest: the old quest
   *  puts them there, so without it they are missing. */
  how: "player" | "phone" | "scene" | "quest";
  /** Where the old quest keeps them, when it does. */
  from?: string;
}

export interface CopiedScene {
  /** The game scene's path. */
  from: string;
  entries: string[];
  /** The way in the game's own quest uses, or the first. */
  entry: string;
  exits: string[];
  lines: number;
  options: number;
  people: CopiedPerson[];
  /** Where the game plays it: around_player, or a NodeRef in the old quest's world. Absent when not known. */
  place?: string;
  /** The contact who calls in it, by their name in the facts. */
  caller?: string;
  /** The interruption scenarios of a phone call: the quest's scene node has outputs for them. */
  callScenarios: string[];
  /** The old quest's facts it sets and tests. */
  sets: string[];
  tests: string[];
  journal: string[];
  sounds: string[];
  /** Rewards and save points, in words. */
  does: string[];
  /** Other places, people and objects of the world it uses. */
  refs: string[];
}

const str = (x: Json): string => {
  const v = value(x);
  return v === undefined || v === null || v === "None" || v === "0" || v === 0 ? "" : String(v);
};
/** The phone's own switches, which a copied call needs as they are. */
const PhoneSwitch = /^(holo|audio)_/;

/** Reads what a copy of a scene brings along, from the scene's JSON. */
export function readCopiedScene(from: string, json: Json): CopiedScene {
  const root = json?.Data?.RootChunk ?? json;
  const scene = readScene(json);
  const sets = new Set<string>(), tests = new Set<string>(), sounds = new Set<string>();
  const walk = (x: Json): void => {
    if (!x || typeof x !== "object") return;
    const fact = str(x.factName);
    if (fact) (x.$type === "questSetVar_NodeType" ? sets : tests).add(fact);
    if (x.$type === "scnAudioEvent" && str(x.audioEventName)) sounds.add(str(x.audioEventName));
    if (x.$type === "audioAudEventStruct" && str(x.event)) sounds.add(str(x.event));
    for (const v of Array.isArray(x) ? x : Object.values(x)) walk(v);
  };
  walk(root);
  const caller = [...sets].map((f) => /^holo_(.+)_calls_v_start_activate$/.exec(f)?.[1]).find(Boolean);

  const people: CopiedPerson[] = (root.actors ?? []).map((a: Json): CopiedPerson => {
    const name = str(a.actorName) || `actor ${a.actorId?.id}`;
    const ref = { spawnSet: str(a.spawnSetParams?.reference), community: str(a.communityParams?.reference), spawner: str(a.spawnerParams?.reference), findInWorld: str(a.findActorInWorldParams?.actorRef?.reference) }[String(a.acquisitionPlan)];
    if (a.acquisitionPlan === "spawnDespawn") return { name, how: "scene" };
    if (a.acquisitionPlan === "spawnSet" && /_holo$/.test(ref ?? "")) return { name, how: "phone" };
    return { name, how: "quest", ...(ref ? { from: ref } : {}) };
  });
  people.push(...(root.playerActors ?? []).map((): CopiedPerson => ({ name: "V", how: "player" })));

  const infos = scene.steps.map((s) => s.info).filter((i) => !!i);
  const unique = (list: string[]) => [...new Set(list)].sort();
  return {
    from, entries: scene.entries.map((e) => e.name), entry: scene.entries[0]?.name ?? "", exits: [...new Set(scene.exits.map((e) => e.name))],
    lines: scene.lines.length, options: scene.options.length, people, ...(caller ? { caller } : {}),
    callScenarios: (root.interruptionScenarios ?? []).filter((s: Json) => String(s.playingLinesBehavior) === "Holocall").map((s: Json) => str(s.name)).filter(Boolean),
    sets: unique([...sets].filter((f) => !PhoneSwitch.test(f))), tests: unique([...tests].filter((f) => !PhoneSwitch.test(f))),
    journal: unique(infos.flatMap((i) => i!.journal.map((j) => j.path)).filter(Boolean)), sounds: unique([...sounds]),
    does: unique(infos.filter((i) => i!.kind === "reward" || i!.kind === "save").map((i) => i!.text)),
    refs: unique(infos.flatMap((i) => i!.refs).filter((r) => r.startsWith("#") || r.startsWith("$"))),
  };
}

/** How a game phase plays a scene: where, and by which way in. */
export function scenePlayedAt(phase: Json, scene: string): { place?: string; entry?: string } | undefined {
  const handles = new Map<string, Json>();
  let found: Json;
  const walk = (x: Json): void => {
    if (!x || typeof x !== "object") return;
    if ("HandleId" in x && "Data" in x) handles.set(String(x.HandleId), x.Data);
    if (x.$type === "questSceneNodeDefinition" && String(value(x.sceneFile?.DepotPath) ?? "").toLowerCase() === scene.toLowerCase()) found ??= x;
    for (const v of Array.isArray(x) ? x : Object.values(x)) walk(v);
  };
  walk(phase);
  if (!found) return undefined;
  const at = found.sceneLocation;
  const place = String(at?.type) === "Tag" ? str(at.tag) : str(at?.nodeRef);
  const entry = (found.sockets ?? []).map((s: Json) => deref(s, handles)).find((s: Json) => s?.type === "Input" && (s.connections ?? []).length && str(s.name) !== "Prefetch");
  return { ...(place ? { place } : {}), ...(entry ? { entry: str(entry.name) } : {}) };
}

/** A game scene read for copying, with how the game's own quest plays it when the index knows who does. */
export async function readGameScene(bridge: BridgeClient, from: string, index?: QuestIndex): Promise<CopiedScene> {
  const info = readCopiedScene(from, JSON.parse((await bridge.toJson(from)).json ?? "null"));
  for (const f of index ? usedBy(index, from).slice(0, 3) : []) {
    const at = scenePlayedAt(JSON.parse((await bridge.toJson(f.path)).json ?? "null"), from);
    if (!at) continue;
    if (at.place) info.place = at.place;
    if (at.entry && info.entries.includes(at.entry)) info.entry = at.entry;
    break;
  }
  return info;
}

/** Where a copy plays: as written, around V when nobody else stands there, else where the game plays it. */
export function copyPlace(info: CopiedScene, at?: string): string {
  if (at) return /^v$/i.test(at) ? AroundPlayer : at;
  return info.people.every((p) => p.how === "player" || p.how === "phone") ? AroundPlayer : info.place ?? AroundPlayer;
}

/** The ways out of a copied phone call that V leaves by rejecting it: it rings again, unless the story sends
 *  them to a beat. */
export const rejectedExits = (info: CopiedScene): string[] => (info.caller ? info.exits.filter((e) => /reject/i.test(e)) : []);

/** What a copied scene still has from its old quest, one thing a line, in story words. `serious` things can
 *  leave the scene empty or stuck; the rest is only worth knowing. */
export function leftovers(info: CopiedScene, at?: string): { text: string; serious: boolean }[] {
  const out: { text: string; serious: boolean }[] = [];
  const some = (list: string[], n = 6) => `${list.slice(0, n).join(", ")}${list.length > n ? ` and ${list.length - n} more` : ""}`;
  const missing = info.people.filter((p) => p.how === "quest");
  if (missing.length) out.push({ serious: true, text: `${some(missing.map((p) => (p.from ? `${p.name} (${p.from})` : p.name)))} ${missing.length === 1 ? "is" : "are"} put there by the old quest: while it is not running, the scene can wait for ${missing.length === 1 ? "them" : "them all"} and never start.` });
  const place = copyPlace(info, at);
  if (place !== AroundPlayer && !at) out.push({ serious: true, text: `It plays at ${place}, a place in the old quest's part of the world, which may not be loaded. at: V plays it around V instead.` });
  if (info.tests.length) out.push({ serious: true, text: `It asks for ${info.tests.length === 1 ? "a fact" : `${info.tests.length} facts`} of the old quest, so some ways through it may never open: ${some(info.tests)}. A set: step before it can set ${info.tests.length === 1 ? "it" : "them"} (game:<fact>).` });
  if (info.sets.length) out.push({ serious: false, text: `It sets ${info.sets.length === 1 ? "a fact" : `${info.sets.length} facts`} of the old quest, which can change that quest for the player: ${some(info.sets)}.` });
  if (info.journal.length) out.push({ serious: false, text: `It changes ${info.journal.length === 1 ? "a journal entry" : `${info.journal.length} journal entries`} of the game: ${some(info.journal, 3)}.` });
  if (info.does.length) out.push({ serious: false, text: `It also does this: ${some(info.does, 4)}.` });
  if (info.refs.length) out.push({ serious: false, text: `It uses ${info.refs.length === 1 ? "a thing" : `${info.refs.length} things`} placed in the world: ${some(info.refs, 4)}.` });
  if (info.sounds.length) out.push({ serious: false, text: `It plays ${info.sounds.length === 1 ? "a sound" : `${info.sounds.length} sounds or music cues`}: ${some(info.sounds, 4)}.` });
  return out;
}

// ---- kept beside the quest ------------------------------------------------------------------------------

const Version = 1;
const copiesFile = (project: string, id: string) => path.join(project, ".edgequest", `${id}.copies.json`);

/** What was read from a quest's copied scenes, by the scene's name in the story. */
export function loadCopies(project: string, id: string): Record<string, CopiedScene> {
  try {
    const c = JSON.parse(fs.readFileSync(copiesFile(project, id), "utf8")) as { version: number; scenes: Record<string, CopiedScene> };
    return c.version === Version && c.scenes ? c.scenes : {};
  } catch {
    return {};
  }
}

/** The quest's copied scenes as the game has them now: read once, and again after a game update or when a scene
 *  is copied from another file. Those no longer in the story are dropped. */
export async function readCopies(bridge: BridgeClient, project: string, id: string, wanted: Map<string, string>, index?: QuestIndex): Promise<Record<string, CopiedScene>> {
  const file = copiesFile(project, id);
  const key = `${await gameKey(bridge)}${index ? "+index" : ""}`;
  let had: { key?: string; scenes: Record<string, CopiedScene> } = { scenes: {} };
  try { had = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* none yet */ }
  const scenes: Record<string, CopiedScene> = {};
  let changed = had.key !== key || Object.keys(had.scenes ?? {}).some((n) => !wanted.has(n));
  for (const [name, from] of wanted) {
    const old = had.key === key ? had.scenes?.[name] : undefined;
    if (old?.from === from) { scenes[name] = old; continue; }
    scenes[name] = await readGameScene(bridge, from, index);
    changed = true;
  }
  if (!wanted.size) { fs.rmSync(file, { force: true }); return scenes; }
  if (changed) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ version: Version, key, scenes }, null, 2));
  }
  return scenes;
}

/** A name for a copied scene from its file: "mq017_streetkid_chicken_test", free among the names given. */
export function copyName(from: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const file = (from.split(/[\\/]/).pop() ?? "").replace(/\.scene$/i, "").toLowerCase().replace(/[^a-z0-9_]+/g, "_");
  const base = /^[a-z]/.test(file) ? file : `scene_${file}`;
  let name = base;
  for (let n = 2; used.has(name); n++) name = `${base}_${n}`;
  return name;
}

/** What was read of a copy, in a few lines: for an assistant, and the log. */
export function copyWords(name: string, info: CopiedScene, at?: string): string {
  const left = leftovers(info, at);
  return [
    `${name}: ${info.lines} lines and ${info.options} options from ${info.from}. People: ${info.people.map((p) => p.name).join(", ") || "none"}. Ways in: ${info.entries.join(", ")} (plays from ${info.entry}). Ways out: ${info.exits.join(", ") || "none"}. Plays ${copyPlace(info, at) === AroundPlayer ? "around V" : `at ${copyPlace(info, at)}`}.`,
    left.length ? "Still from the old quest:" : "Nothing of the old quest is left in it.",
    ...left.map((l) => `- ${l.serious ? "**Look at this:** " : ""}${l.text}`),
  ].join("\n");
}
