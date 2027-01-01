// Show in Sector View (design, "Show in Sector View", agreed 2026-12-30): where a quest happens, for REDcode's 3D
// sector view (REDcode #35, `api.sectorView`). A story's places, or a game quest's map pins and trigger areas, with
// their world positions from the quest index; the sector that holds each; and the overlay REDcode draws. No VS Code
// imports: the extension and the MCP server (`quest_places`) both use it.
//
// Read from game 2.5 on 2026-12-30 (formats, "Trigger areas and sectors"): a trigger area's shape is in its
// outline's `buffer` (a count, that many points local to the node as x, y, z, 1, then the height), while
// `outline.points` holds the class default; and a sector's grid numbers are its cell, the position divided by the
// cell's size and rounded down, a cell being 32 m for an interior sector and 64 m for an exterior one at level 0,
// twice that for each level up.

import type { Story } from "./story";
import type { QuestIndex } from "./questIndex";

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Vec3 = [number, number, number];

const round = (n: number) => Math.round(n * 100) / 100;
const num = (x: Json) => Number(x ?? 0);

/** A trigger area's floor corners (local to its node) and height, from its outline as the game keeps it. */
export function readOutline(outline: Json): { points: Vec3[]; height: number } | undefined {
  if (!outline || typeof outline !== "object") return undefined;
  const buffer = typeof outline.buffer === "string" ? outline.buffer : typeof outline.buffer?.Bytes === "string" ? outline.buffer.Bytes : "";
  if (buffer) {
    const b = Buffer.from(buffer, "base64");
    const n = b.length >= 4 ? b.readUInt32LE(0) : 0;
    if (n >= 3 && b.length >= 4 + n * 16) {
      const points: Vec3[] = [];
      for (let i = 0; i < n; i++) points.push([b.readFloatLE(4 + i * 16), b.readFloatLE(8 + i * 16), b.readFloatLE(12 + i * 16)]);
      const height = b.length >= 8 + n * 16 ? b.readFloatLE(4 + n * 16) : num(outline.height);
      return { points, height: height > 0 ? height : num(outline.height) || 2 };
    }
  }
  const pts = Array.isArray(outline.points) ? outline.points : [];
  if (pts.length < 3) return undefined;
  const points: Vec3[] = pts.map((p: Json) => [num(p.X), num(p.Y), num(p.Z)] as Vec3);
  // No buffer and the class's own default (a 2 m square, 2 m high): the game keeps no shape for it (140 of 10,797
  // areas in game 2.5), so none is made up.
  const square = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  if (points.length === 4 && points.every((p, i) => p[0] === square[i][0] && p[1] === square[i][1] && p[2] === 0) && num(outline.height ?? 2) === 2) return undefined;
  return { points, height: num(outline.height) || 2 };
}

/** Points local to a node, in world axes: scaled, turned by the node's orientation (i, j, k, r), then moved. */
export function toWorld(points: Vec3[], transform: Json, scale?: Json): Vec3[] {
  const p = transform?.position ?? {}, q = transform?.orientation ?? {};
  const at: Vec3 = [num(p.X), num(p.Y), num(p.Z)];
  const u: Vec3 = [num(q.i), num(q.j), num(q.k)], r = q.r === undefined ? 1 : num(q.r);
  const s: Vec3 = [scale?.X ?? 1, scale?.Y ?? 1, scale?.Z ?? 1].map(num) as Vec3;
  const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  return points.map(([x, y, z]) => {
    const v: Vec3 = [x * s[0], y * s[1], z * s[2]];
    const t = cross(u, v).map((c) => 2 * c) as Vec3; // v' = v + r t + u x t
    const ut = cross(u, t);
    return [0, 1, 2].map((k) => round(at[k] + v[k] + r * t[k] + ut[k])) as Vec3;
  });
}

/** A streaming sector as REDbridge's `sector.find` lists it. */
export interface FoundSector { path: string; kind: string; level: number; grid?: number[] }

/** A sector's cell size in metres, for its kind and level; undefined for kinds with no grid of their own. */
export function cellSize(kind: string, level: number): number | undefined {
  if (kind === "interior") return 32 * 2 ** level;
  if (kind === "exterior") return 64 * 2 ** level;
  return undefined;
}

/** Whether a sector's cell holds a world position. */
export function sectorHolds(s: FoundSector, at: Vec3): boolean {
  const c = cellSize(s.kind, s.level);
  const grid = s.grid ?? gridOf(s.path);
  return !!c && !!grid && grid.length === 3 && [0, 1, 2].every((k) => Math.floor(at[k] / c) === grid[k]);
}

/** A sector's kind, grid and level from its file name ("interior_-44_39_3_0.streamingsector"). */
export function sectorOfPath(p: string): FoundSector | undefined {
  const m = /(interior|exterior)_(-?\d+)_(-?\d+)_(-?\d+)_(\d+)\.streamingsector$/i.exec(p);
  return m ? { path: p, kind: m[1].toLowerCase(), grid: [Number(m[2]), Number(m[3]), Number(m[4])], level: Number(m[5]) } : undefined;
}
const gridOf = (p: string) => sectorOfPath(p)?.grid;

/**
 * The sector to open for a place: the most detailed one whose cell holds it, an interior sector before an exterior
 * one (V's apartment is in an interior sector). From the sectors `sector.find` gives around the place.
 */
export function chooseSector(sectors: FoundSector[], at: Vec3): FoundSector | undefined {
  const rank = (s: FoundSector) => s.level * 2 + (s.kind === "interior" ? 0 : 1);
  return sectors.filter((s) => sectorHolds(s, at)).sort((a, b) => rank(a) - rank(b))[0];
}

/** The box to ask `sector.find` about: a metre round the place. */
export const findBox = (at: Vec3) => ({ min: at.map((n) => n - 0.5), max: at.map((n) => n + 0.5) });

/** One place a quest happens: a story's place by its name, or a game quest's map pin or trigger area. */
export interface QuestPlace {
  /** Unique in its quest: the story's place name, or "pin:<journal path>", "area:<NodeRef>". */
  id: string;
  name: string;
  /** The story's beats that show its marker or wait for V to arrive there. */
  beats: { name: string; objective: string }[];
  marker?: { journal: string; at: Vec3 };
  area?: { ref: string; at: Vec3; outline?: Vec3[]; height?: number; sector?: string };
}

/** Where a place is, for the camera and for choosing its sector: its marker, else its area. */
export const placeAt = (p: QuestPlace): Vec3 | undefined => p.marker?.at ?? p.area?.at;

const areaOf = (index: QuestIndex | undefined, ref: string | undefined): QuestPlace["area"] => {
  const a = ref ? index?.areas?.[ref] : undefined;
  return ref && a ? { ref, at: a.at, ...(a.outline ? { outline: a.outline, height: a.height } : {}), ...(a.sector ? { sector: a.sector } : {}) } : undefined;
};

/** A story's places, each with its marker and the area V arrives in (its own, or the one the game uses with the marker). */
export function storyPlaces(story: Story, index: QuestIndex | undefined): QuestPlace[] {
  // A happening (H1): its stage, where V arrives, and the near: area it waits for.
  if (story.happening) {
    const h = story.happening, beats = story.beats.map((b) => ({ name: b.name, objective: b.objective || b.name }));
    const stage: QuestPlace = { id: "stage", name: "stage", beats, ...(areaOf(index, h.stage.area) ? { area: areaOf(index, h.stage.area) } : {}) };
    const near = h.appears.near ? [{ id: "near", name: "near", beats: [], ...(areaOf(index, h.appears.near) ? { area: areaOf(index, h.appears.near) } : {}) } as QuestPlace] : [];
    return [stage, ...near];
  }
  return [...story.places.values()].map((p) => {
    const pin = index?.places?.[p.marker];
    const beats = story.beats.filter((b) => b.marker === p.name || b.steps.some((s) => s.kind === "arrive" && s.place === p.name)).map((b) => ({ name: b.name, objective: b.objective }));
    return {
      id: p.name, name: p.name, beats,
      // The index's position is the game's compiled one, where the pin shows: its node's offset is in it.
      ...(pin ? { marker: { journal: p.marker, at: pin.at } } : {}),
      ...(areaOf(index, p.area ?? pin?.area) ? { area: areaOf(index, p.area ?? pin?.area) } : {}),
    };
  });
}

/** A game quest's or phase's places: its map pins the index has a position for, and the trigger areas it names. */
export function gamePlaces(journal: string[], refs: string[], index: QuestIndex | undefined): QuestPlace[] {
  const out: QuestPlace[] = [];
  for (const j of new Set(journal)) {
    const pin = index?.places?.[j];
    if (!pin) continue;
    out.push({ id: `pin:${j}`, name: index?.journal?.[j]?.text || j.slice(j.lastIndexOf("/") + 1), beats: [], marker: { journal: j, at: pin.at } });
  }
  for (const r of new Set(refs)) {
    const area = areaOf(index, r);
    if (area) out.push({ id: `area:${r}`, name: r, beats: [], area });
  }
  return out;
}

/** The HUD's yellow, which EDGEquest's views and the Storyboard use for what is the quest's own. */
export const PlaceColour = "#fcee0a";

/** A REDcode sector view item (REDcode #35, P1): a pin, or an area with walls. */
export type OverlayItem =
  | { kind: "point"; id: string; label: string; colour: string; position: { x: number; y: number; z: number }; shape: "pin" }
  | { kind: "volume"; id: string; label: string; colour: string; outline: { x: number; y: number; z: number }[]; height: number };

const xyz = (v: Vec3) => ({ x: v[0], y: v[1], z: v[2] });

/** The items REDcode draws for places: each marker as a pin, each area with a shape as a volume. Ids: "<place id>#marker", "#area". */
export function placeItems(places: QuestPlace[]): OverlayItem[] {
  const items: OverlayItem[] = [];
  for (const p of places) {
    const what = p.beats.length ? `${p.name}: ${p.beats.map((b) => b.objective).join(" · ")}` : p.name;
    if (p.marker) items.push({ kind: "point", id: `${p.id}#marker`, label: what, colour: PlaceColour, position: xyz(p.marker.at), shape: "pin" });
    if (p.area?.outline && p.area.outline.length >= 3 && p.area.outline.length <= 256) {
      items.push({ kind: "volume", id: `${p.id}#area`, label: p.beats.length || p.marker ? `V arrives here (${p.name})` : `${p.name}: a trigger area`, colour: PlaceColour, outline: p.area.outline.map(xyz), height: round(p.area.height ?? 2) });
    }
  }
  return items;
}

/** The place an item id names. */
export const placeOfItem = (item: string): { place: string; part: "marker" | "area" } | undefined => {
  const m = /^(.*)#(marker|area)$/.exec(item);
  return m ? { place: m[1], part: m[2] as "marker" | "area" } : undefined;
};

/** The places whose position lies in a sector's cell, for a sector view the modder opened. */
export function placesInSector(places: QuestPlace[], sectorPath: string): QuestPlace[] {
  const s = sectorOfPath(sectorPath);
  if (!s) return [];
  return places.filter((p) => [p.marker?.at, p.area?.at].some((at) => at && sectorHolds(s, at)));
}
