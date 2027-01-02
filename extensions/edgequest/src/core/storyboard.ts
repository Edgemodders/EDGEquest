// The Storyboard: a story's beats as cards and the arrows between them (agreed 2026-10-23). A card is a
// beat, titled with its journal objective; an arrow is the beat that follows, or the beat a choice goes
// to, labelled with that choice. The VS Code Storyboard draws this; quest_describe gives it in words.

import * as fs from "fs";
import * as path from "path";
import { DefaultRetry, alwaysGoes, mainOption, optionItemsPath, optionTag, readStory, storyChecklist, type Beat, type SceneItem, type SceneSpec, type Story, type StoryStep } from "./story";
import type { ChecklistItem } from "./checklist";
import { happeningFields, type HappeningFields } from "./storyEdit";
import { AroundPlayer, copyPlace, leftovers, loadCopies, rejectedExits, type CopiedScene } from "./copyScene";
import { readVoiceRecord, sceneItemsPath, sceneLines, spokenDiffers, takeFiles, takeStatus, type StoryLine, type TakeStatus } from "./voice";

export interface BoardCard {
  beat: string;
  objective: string;
  /** done or failed: the quest ends with this beat. */
  ending?: "succeeded" | "failed";
  /** Its steps in words: "arrive at home", "scene thoughts". */
  steps: string[];
  /** The scenes it plays, and how many lines they have. */
  scenes: string[];
  lines: number;
  /** Open checklist items about its scenes. */
  open: number;
  /** No arrow leads here and it is not the first beat. */
  unreached?: boolean;
}

export interface BoardArrow {
  from: string;
  to: string;
  /** The choice that leads there ("Keep it"); absent when the beat simply follows. */
  choice?: string;
  /** The scene the choice is in. */
  scene?: string;
}

export interface Board {
  cards: BoardCard[];
  arrows: BoardArrow[];
}

const stepWords = (s: StoryStep): string => {
  switch (s.kind) {
    case "arrive": return `arrive at ${s.place}`;
    case "wait": return `wait ${s.seconds} s`;
    case "scene": return `scene ${s.scene}`;
    case "set": return `${s.add ? "add" : "set"} ${s.fact}${s.add ? ` ${s.value}` : s.value !== 1 ? ` to ${s.value}` : ""}`;
    case "music": return `music ${s.event}`;
    case "sound": return `sound ${s.event}${s.on ? ` on ${s.on}, once it has loaded` : ""}`;
    case "done": return "the quest succeeds";
    case "failed": return "the quest fails";
  }
};

/** The go: items in scene items, each with the choice that leads to it (the innermost option's text). */
function goesWithChoice(items: SceneItem[], choice?: string): { beat: string; choice?: string }[] {
  const out: { beat: string; choice?: string }[] = [];
  for (const it of items) {
    if (it.kind === "go") out.push({ beat: it.beat, choice });
    if (it.kind === "choice") for (const o of it.options) out.push(...goesWithChoice(o.then, o.text));
  }
  return out;
}

const countLines = (items: SceneItem[]): number =>
  items.reduce((n, it) => n + (it.kind === "line" ? 1 : it.kind === "choice" ? it.options.reduce((m, o) => m + countLines(o.then), 0) : 0), 0);

export function storyboard(story: Story, checklist: ChecklistItem[] = []): Board {
  const cards: BoardCard[] = [], arrows: BoardArrow[] = [];
  for (const b of story.beats) {
    const card: BoardCard = { beat: b.name, objective: b.objective || b.name, steps: [], scenes: [], lines: 0, open: 0 };
    let cut = false;
    for (const s of b.steps) {
      if (cut) break;
      card.steps.push(stepWords(s));
      if (s.kind === "done") card.ending = "succeeded";
      if (s.kind === "failed") card.ending = "failed";
      if (s.kind !== "scene") continue;
      const spec = story.scenes.get(s.scene);
      card.scenes.push(s.scene);
      if (!spec) continue;
      card.lines += countLines(spec.items);
      card.open += checklist.filter((i) => !i.done && i.found?.endsWith(`/${s.scene}`)).length;
      for (const g of goesWithChoice(spec.items)) arrows.push({ from: b.name, to: g.beat, choice: g.choice, scene: s.scene });
      for (const [exit, beat] of spec.exits ?? []) arrows.push({ from: b.name, to: beat, choice: `exit ${exit}`, scene: s.scene });
      cut = alwaysGoes(spec.items);
    }
    if (!cut && !card.ending && b.next) arrows.push({ from: b.name, to: b.next });
    cards.push(card);
  }
  const reached = new Set(arrows.map((a) => a.to));
  cards.forEach((c, i) => { if (i > 0 && !reached.has(c.beat)) c.unreached = true; });
  return { cards, arrows };
}

/** The Storyboard in words, for quest_describe and assistants. */
export function storyboardMarkdown(story: Story, board = storyboard(story)): string {
  const title = (name: string) => story.beats.find((b: Beat) => b.name === name)?.objective ?? name;
  const out = [`${board.cards.length} beat${board.cards.length === 1 ? "" : "s"}, starting with ${board.cards[0]?.beat ?? "none"}.`, ""];
  board.cards.forEach((c, i) => {
    const note = c.unreached ? " Nothing leads here yet." : "";
    out.push(`${i + 1}. **${c.objective}** (${c.beat}): ${c.steps.join(", ") || "no steps"}.${note}`);
    for (const a of board.arrows.filter((x) => x.from === c.beat)) out.push(`   - ${a.choice ? `"${a.choice}" → ` : "then → "}${title(a.to)} (${a.to})`);
  });
  return out.join("\n");
}

// ---- the Storyboard's model ----------------------------------------------------------------------

// The block's sizes; media/storyboard.css draws the same (the title bar, a line of words, a port's row).
const CardW = 240, CardH = 104, GapX = 120, GapY = 32, Pad = 32;
const TitleH = 32, InfoH = 22, PortH = 24, FootH = 10;

/** A way out of a beat, drawn as a port on its block's right edge: what follows it, a choice's option or a
 *  copied scene's exit. `to` is the beat it goes to; a port without one is not wired. */
export interface BoardOut {
  kind: "then" | "option" | "exit";
  label: string;
  to?: string;
  /** The option's path in the story file (setChoiceGo), and whether it is yellow. */
  option?: Path; main?: boolean;
  /** The copied scene and its exit (setExit). */
  scene?: string; exit?: string;
}

type Path = (string | number)[];
/** Where a row sits for editing: its list's path in the story file, its place there, whether it can move. */
interface Placed { list: Path; index: number; first: boolean; last: boolean }

export type BoardRow =
  | ({
      kind: "line"; depth: number; speaker: string; text: string; direction?: string; say?: string; status: TakeStatus; path: Path; id: string;
      /** The take files, relative to the project (EDGEwave's record); the editor plays them. */
      female?: string; male?: string;
      /** say: speaks other words than the subtitle shows. */
      differs?: boolean;
    } & Placed)
  | ({ kind: "choice"; depth: number; choice: Path } & Placed)
  | {
      kind: "option"; depth: number; text: string; path: Path; choice: Path; go?: string; first: boolean; last: boolean;
      /** Yellow; `mainSet` is main: as written, absent when worked out. */
      main: boolean; mainSet?: boolean;
      /** The option's lifepath, check or payment as the editor's picker names it ("lifepath:corpo", "check:body",
       *  "pay"), with the check's difficulty or the payment, and the game's tag for it. */
      condition?: string; difficulty?: string; pay?: string; tag?: string;
    }
  | ({ kind: "set"; depth: number; words: string } & Placed)
  | ({ kind: "sound"; depth: number; event: string; path: Path } & Placed)
  /** The end of a list: where a new line or choice goes. */
  | { kind: "add"; depth: number; list: Path; index: number };

/** What the Storyboard draws: the board laid out, a page per beat, the checklist. */
export interface BoardModel {
  title: string;
  id: string;
  description?: string;
  problems: { line?: number; at: string; message: string }[];
  usesSteps: boolean;
  board?: Board & {
    pos: Record<string, { x: number; y: number }>; width: number; height: number; cardW: number; cardH: number;
    /** Each block's ports and height (the graph study, 2026-12-26). */
    outs: Record<string, BoardOut[]>; heights: Record<string, number>;
  };
  beats: Record<string, {
    name: string; objective: string; marker?: string;
    /** The places it uses: its marker's, and where V arrives, for Show in Sector View. */
    places: string[];
    /** The beat that follows when no choice says otherwise; `follows` is the next in the list, the default. */
    next?: string; follows?: string;
    /** Every step, in words; those after a scene whose every way out goes elsewhere never happen. */
    steps: { words: string; index: number; first: boolean; last: boolean; never: boolean; sound?: { kind: "music" | "sound"; event: string; on?: string } }[];
    scenes: { name: string; call?: string; retry?: number; speakers: string[]; rows: BoardRow[]; lines: number;
      /** A copied game scene: what was read from it, or only where it is from until the quest is made once. */
      copy?: { from: string; read: boolean; lines: number; options: number; people: string[]; place?: string; entry?: string; exits: { name: string; beat?: string; again?: boolean }[]; left: { text: string; serious: boolean }[] };
    }[];
  }>;
  beatNames: { name: string; objective: string }[];
  /** A happening's stage, appears: and repeat:, as written (H1): the Storyboard's header edits them. */
  happening?: HappeningFields;
  checklist: { do: string; done: boolean; tool?: string }[];
  voiced: boolean;
}

/** Cards in columns: a beat sits one column right of the furthest beat earlier in the list that leads to it.
 *  In a column, a card sits level with the beats that lead to it, and the beats one choice leads to sit
 *  together in the choice's order, centred on it; cards that would overlap push each other apart evenly. */
function layOut(story: Story, board: Board, outs: Record<string, BoardOut[]>, heights: Record<string, number>): NonNullable<BoardModel["board"]> {
  const order = story.beats.map((b) => b.name);
  const col: Record<string, number> = {};
  order.forEach((name, i) => {
    const from = board.arrows.filter((a) => a.to === name && order.indexOf(a.from) < i && order.indexOf(a.from) >= 0).map((a) => col[a.from]);
    col[name] = from.length ? Math.max(...from) + 1 : i === 0 ? 0 : col[order[i - 1]] + 1;
  });
  // Blocks differ in height by their ports; each takes the tallest one's slot, so the runs below stay even.
  const tallest = Math.max(CardH, ...Object.values(heights));
  const cols = Math.max(0, ...Object.values(col)) + 1, Slot = tallest + GapY;
  // Arrows into a card from columns to its left, with their place in the board's arrows (a beat's choices in
  // their order, then the beat that follows it), which keeps the beats one choice leads to in its order.
  const into = (name: string) => board.arrows.flatMap((a, k) => (a.to === name && col[a.from] < col[name] ? [{ from: a.from, k }] : []));
  const y: Record<string, number> = {};
  for (let c = 0; c < cols; c++) {
    const cards = order.filter((n) => col[n] === c).map((n, i) => {
      const from = into(n).filter((a) => y[a.from] !== undefined);
      return { n, i, target: from.length ? from.reduce((s, a) => s + y[a.from], 0) / from.length : undefined, k: Math.min(Infinity, ...from.map((a) => a.k)) };
    });
    cards.sort((a, b) => (a.target ?? Infinity) - (b.target ?? Infinity) || a.k - b.k || a.i - b.i);
    // Each run of touching cards sits where its cards would like to on average (a run's sum is its cards'
    // wished tops less their places in the run, so sum / n is the run's top).
    const runs: { first: number; n: number; sum: number }[] = [];
    let last: number | undefined;
    cards.forEach((card, i) => {
      last = card.target ?? (last === undefined ? 0 : last + Slot);
      runs.push({ first: i, n: 1, sum: last });
      for (let a = runs[runs.length - 2], b = runs[runs.length - 1]; a && a.sum / a.n + a.n * Slot > b.sum / b.n; a = runs[runs.length - 2], b = runs[runs.length - 1]) {
        a.sum += b.sum - b.n * a.n * Slot;
        a.n += b.n;
        runs.pop();
      }
    });
    for (const r of runs) for (let j = 0; j < r.n; j++) y[cards[r.first + j].n] = r.sum / r.n + j * Slot;
  }
  const top = Math.min(...order.map((n) => y[n])), bottom = Math.max(...order.map((n) => y[n])) - top;
  const pos: Record<string, { x: number; y: number }> = {};
  // Laid out exactly (a beat centred on the ones it leads to); a block moved by hand snaps to the paper's grid.
  for (const n of order) pos[n] = { x: Pad + col[n] * (CardW + GapX), y: Pad + 18 + y[n] - top };
  return { ...board, pos, width: Pad * 2 + cols * CardW + (cols - 1) * GapX, height: Pad * 2 + 18 + bottom + tallest + 60, cardW: CardW, cardH: tallest, outs, heights };
}

function sceneRows(story: Story, name: string, record: ReturnType<typeof readVoiceRecord>): { rows: BoardRow[]; lines: number } {
  const spec = story.scenes.get(name);
  if (!spec) return { rows: [], lines: 0 };
  const lines = sceneLines(story, spec);
  const byPath = new Map(lines.map((l) => [JSON.stringify(l.path), l]));
  const rows: BoardRow[] = [];
  // Indexes are the items' places in the file's list; a go: is not a row (its option shows it) and stays last.
  const walk = (items: SceneItem[], at: Path, depth: number) => {
    const movable = items.filter((x) => x.kind !== "go").length;
    items.forEach((it, i) => {
      const p = [...at, i];
      const placed: Placed = { list: at, index: i, first: i === 0, last: i === movable - 1 };
      if (it.kind === "line") {
        const l = byPath.get(JSON.stringify(p)) as StoryLine;
        rows.push({
          kind: "line", depth, speaker: it.speaker, text: it.text, direction: it.voice?.direction, say: it.voice?.say, status: takeStatus(l, record), path: p, id: l.id,
          ...takeFiles(l, record), ...(spokenDiffers(l) ? { differs: true } : {}), ...placed,
        });
      } else if (it.kind === "choice") {
        rows.push({ kind: "choice", depth, choice: [...p, "choice"], ...placed });
        it.options.forEach((o, j) => {
          const last = o.then[o.then.length - 1];
          const condition = o.lifepath ? `lifepath:${o.lifepath}` : o.check ? `check:${o.check.attribute}` : o.pay !== undefined ? "pay" : undefined;
          rows.push({
            kind: "option", depth: depth + 1, text: o.text, path: [...p, "choice", o.text], choice: [...p, "choice"], go: last?.kind === "go" ? last.beat : undefined, first: j === 0, last: j === it.options.length - 1,
            main: mainOption(o), mainSet: o.main, condition, difficulty: o.check?.difficulty, pay: o.pay === undefined ? undefined : String(o.pay), tag: optionTag(o),
          });
          walk(o.then, optionItemsPath([...p, "choice", o.text], o), depth + 2);
        });
      } else if (it.kind === "sound") rows.push({ kind: "sound", depth, event: it.event, path: p, ...placed });
      else if (it.kind === "set") rows.push({ kind: "set", depth, words: `${it.add ? "add" : "set"} ${it.fact}${it.add || it.value !== 1 ? ` ${it.value}` : ""}`, ...placed });
    });
    rows.push({ kind: "add", depth, list: at, index: movable });
  };
  walk(spec.items, sceneItemsPath(spec), 0);
  return { rows, lines: lines.length };
}

/** A copied scene on the beat page: its ways out, and what it still has from its old quest. */
function copyModel(spec: SceneSpec, info?: CopiedScene): NonNullable<BoardModel["beats"][string]["scenes"][number]["copy"]> {
  const known = info?.from === spec.copy ? info : undefined;
  const place = known && copyPlace(known, spec.at);
  const names = [...new Set([...(known?.exits ?? []), ...(spec.exits?.keys() ?? [])])];
  return {
    from: spec.copy!, read: !!known, lines: known?.lines ?? 0, options: known?.options ?? 0, people: known?.people.map((p) => p.name) ?? [],
    ...(place ? { place: place === AroundPlayer ? "around V" : `at ${place}` } : {}), ...(spec.entry ?? known?.entry ? { entry: spec.entry ?? known!.entry } : {}),
    exits: names.map((name) => ({ name, beat: spec.exits?.get(name), ...(known && rejectedExits(known).includes(name) ? { again: true } : {}) })), left: known ? leftovers(known, spec.at) : [],
  };
}

// ---- blocks moved by hand ------------------------------------------------------------------------
// Kept in the project, out of the story file, so the story stays the story (the owner, 2026-12-26):
// .edgequest/<id>.board.json, { "format": 1, "places": { "<beat>": { "x": 0, "y": 0 } } }. A beat with no
// place, such as a new one, takes the automatic layout's; Layout forgets them all.

type Places = Record<string, { x: number; y: number }>;
export const boardPlacesFile = (project: string, id: string): string => path.join(project, ".edgequest", `${id}.board.json`);

export function readBoardPlaces(project: string, id: string): Places {
  try {
    const j = JSON.parse(fs.readFileSync(boardPlacesFile(project, id), "utf8"));
    const out: Places = {};
    if (j?.format === 1 && j.places && typeof j.places === "object")
      for (const [beat, p] of Object.entries(j.places as Record<string, { x?: unknown; y?: unknown }>))
        if (Number.isFinite(p?.x) && Number.isFinite(p?.y)) out[beat] = { x: p.x as number, y: p.y as number };
    return out;
  } catch {
    return {};
  }
}

/** Keeps a block's place, or forgets it with no place given. */
export function placeBlock(project: string, id: string, beat: string, at?: { x: number; y: number }): void {
  const places = readBoardPlaces(project, id);
  if (at) places[beat] = { x: Math.round(at.x), y: Math.round(at.y) };
  else delete places[beat];
  const file = boardPlacesFile(project, id);
  if (!Object.keys(places).length) return forgetBoardPlaces(project, id);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ format: 1, places }, null, 2) + "\n");
}

export function forgetBoardPlaces(project: string, id: string): void {
  fs.rmSync(boardPlacesFile(project, id), { force: true });
}

/** The Storyboard's model of a story file's text; `file` places it in its project, for EDGEwave's record. */
export function boardModel(text: string, file: string): BoardModel {
  const read = readStory(text);
  const usesSteps = /^steps:/m.test(text) && !/^beats:/m.test(text);
  const project = path.dirname(file);
  const list = storyChecklist(text, project);
  const base: BoardModel = { title: path.basename(file), id: "", problems: read.problems, usesSteps, beats: {}, beatNames: [], checklist: list.items.map((i) => ({ do: i.do, done: i.done, tool: i.tool })), voiced: false };
  const story = read.story;
  if (!story) return base;
  const record = readVoiceRecord(project, story.id);
  const board = storyboard(story, list.items);
  const beats: BoardModel["beats"] = {};
  const copies = [...story.scenes.values()].some((s) => s.copy) ? loadCopies(project, story.id) : {};
  story.beats.forEach((b, i) => {
    let never = false;
    const steps = b.steps.map((s, i) => {
      const row = { words: stepWords(s), index: i, first: i === 0, last: i === b.steps.length - 1, never, ...(s.kind === "music" ? { sound: { kind: s.kind, event: s.event } } : s.kind === "sound" ? { sound: { kind: s.kind, event: s.event, ...(s.on ? { on: s.on } : {}) } } : {}) };
      if (s.kind === "scene" && alwaysGoes(story.scenes.get(s.scene)?.items ?? [])) never = true;
      return row;
    });
    const scenes = [...new Set(b.steps.flatMap((s) => (s.kind === "scene" ? [s.scene] : [])))];
    beats[b.name] = {
      name: b.name, objective: b.objective || b.name, marker: b.marker, next: b.next, follows: story.beats[i + 1]?.name, steps,
      places: [...new Set([...(b.marker ? [b.marker] : []), ...b.steps.flatMap((s) => (s.kind === "arrive" ? [s.place] : []))])].filter((p) => story.places.has(p)),
      scenes: scenes.map((s) => {
        const spec = story.scenes.get(s), call = spec?.call;
        return { name: s, call, ...(call ? { retry: spec!.retry ?? DefaultRetry } : {}), speakers: call ? ["V", call] : ["V"], ...(spec?.copy ? { rows: [], lines: 0, copy: copyModel(spec, copies[s]) } : sceneRows(story, s, record)) };
      }),
    };
  });
  // Each block's ports: every option of its scenes (wired when it has a go:), a copied scene's exits, and
  // what follows the beat unless a scene always leaves it or the quest ends there.
  const outs: Record<string, BoardOut[]> = {}, heights: Record<string, number> = {};
  for (const card of board.cards) {
    const b = beats[card.beat], beat = story.beats.find((x) => x.name === card.beat)!;
    const list: BoardOut[] = [];
    for (const s of b.scenes) {
      if (s.copy) for (const x of s.copy.exits) list.push({ kind: "exit", label: `exit ${x.name}`, to: x.beat, scene: s.name, exit: x.name });
      for (const r of s.rows) if (r.kind === "option") list.push({ kind: "option", label: r.text, to: r.go, option: r.path, main: r.main });
    }
    const cut = beat.steps.some((s) => s.kind === "scene" && alwaysGoes(story.scenes.get(s.scene)?.items ?? []));
    if (!card.ending && !cut) list.push({ kind: "then", label: "then", to: b.next });
    outs[card.beat] = list;
    const badges = !!(card.ending || card.open || card.unreached);
    heights[card.beat] = TitleH + InfoH + (badges ? InfoH : 0) + PortH * list.length + FootH;
  }
  // Blocks moved by hand stand where they were left; the rest where the layout puts them.
  const laid = layOut(story, board, outs, heights);
  for (const [beat, at] of Object.entries(readBoardPlaces(project, story.id))) if (laid.pos[beat]) laid.pos[beat] = at;
  return { ...base, title: story.title, id: story.id, description: story.description, ...(story.happening ? { happening: happeningFields(text) } : {}), board: laid, beats, beatNames: story.beats.map((b) => ({ name: b.name, objective: b.objective || b.name })), voiced: !!record };
}
