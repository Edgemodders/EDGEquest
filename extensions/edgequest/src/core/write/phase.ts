// Writes a story's beats as a .questphase: from the input "In1" (where ArchiveXL starts a phase added under
// the game's root quest) through each beat's steps, branching where a scene's choice goes on to another
// beat, to the output "Out1". Node and socket shapes follow the game's own phases (studied 2026-10-21, see
// docs/design/formats.md).

import type { Json } from "../graph";
import type { Contact } from "../calls";
import { AroundPlayer, copyPlace, rejectedExits, type CopiedScene } from "../copyScene";
import { DefaultRetry, alwaysGoes, sceneGoes, type Story } from "../story";
import { Instances, cname, entityRef, handle, Handle, nodeRef, resource } from "./wk";
import { AreaLookup, Layout, QuestFileEntryIndex, CallInterruption, SceneEntry, SceneExit, SceneRejected, goExit } from "./layout";

type SocketKind = "Input" | "Output" | "CutDestination";

interface Built {
  id: number;
  node: Handle;
  sockets: Map<string, Handle>;
}

/** Builds a quest graph: nodes with their sockets, and connections shared by both ends. */
export class GraphBuilder {
  readonly nodes: Handle[] = [];
  private next = 0;
  constructor(private readonly inst: Instances) {}

  async node(type: string, fields: Json, inputs: string[], outputs: string[]): Promise<Built> {
    const id = this.next++;
    const sockets = new Map<string, Handle>();
    const socket = (name: string, kind: SocketKind) => {
      const s = handle({ $type: "questSocketDefinition", connections: [], name: cname(name), type: kind });
      sockets.set(name, s);
      return s;
    };
    const list = [socket("CutDestination", "CutDestination"), ...inputs.map((n) => socket(n, "Input")), ...outputs.map((n) => socket(n, "Output"))];
    const node = handle(await this.inst.make(type, { ...fields, id, sockets: list }));
    this.nodes.push(node);
    return { id, node, sockets };
  }

  connect(from: Built, out: string, to: Built, input: string): void {
    const a = from.sockets.get(out), b = to.sockets.get(input);
    if (!a || !b) throw new Error(`No socket ${out} on node ${from.id} or ${input} on node ${to.id}`);
    const c = handle({ $type: "graphGraphConnectionDefinition", source: a, destination: b });
    a.data.connections.push(c);
    b.data.connections.push(c);
  }
}

export const journalPath = (realPath: string, className: string): Handle =>
  handle({ $type: "gameJournalPath", className: cname(className), editorPath: "", fileEntryIndex: QuestFileEntryIndex, realPath });

export interface PhaseProblem {
  /** Where in the story: "beats go_home". */
  at: string;
  message: string;
}

type End = { node: Built; out: string };

/** Frames a sound on a thing waits after the thing has loaded (design, "Sounds that wait for their thing"). */
export const SoundLoadedTicks = 10;

export async function writePhase(story: Story, files: Layout, inst: Instances, areaOf: AreaLookup, callerOf: (scene: string) => Contact | undefined = () => undefined, copies: Record<string, CopiedScene> = {}, opts: { loadedTicks?: number; areaPrefabs?: (area: string) => string[] } = {}): Promise<{ root: Json; problems: PhaseProblem[] }> {
  const g = new GraphBuilder(inst);
  const problems: PhaseProblem[] = [];
  const prefabs = new Set<string>();
  const input = await g.node("questInputNodeDefinition", { socketName: cname("In1") }, [], ["Out"]);
  const journal = async (realPath: string, className: string, state: "Active" | "Succeeded" | "Failed", track = false) =>
    g.node("questJournalNodeDefinition", {
      type: handle(await inst.make("questJournalQuestEntry_NodeType", { path: journalPath(realPath, className), sendNotification: 1, trackQuest: track ? 1 : 0, optional: 0, version: "Initial" })),
    }, ["Active", "Inactive", "Succeeded", "Failed"], ["Out"]);

  // Each beat starts by making its objective active; the first also tracks the quest and shows its
  // description. Whatever goes on to a beat connects to its start, so beats can be reached from several.
  const starts = new Map<string, { first: Built; last: Built }>();
  const hp = story.happening;
  const startIn = hp ? "In1" : "Active", startOut = hp ? "Out1" : "Out";
  const hub = () => g.node("questLogicalHubNodeDefinition", { inputSocketCount: 1, outputSocketCount: 1 }, ["In1"], ["Out1"]);
  for (const [k, b] of story.beats.entries()) {
    if (hp) {
      const join = await hub();
      starts.set(b.name, { first: join, last: join });
      continue;
    }
    const on = await journal(files.objective(b.name), "gameJournalQuestObjective", "Active", k === 0);
    let last = on;
    if (k === 0 && story.description) {
      last = await journal(files.description(b.name), "gameJournalQuestDescription", "Active");
      g.connect(on, "Out", last, "Active");
    }
    starts.set(b.name, { first: on, last });
  }
  const toOutput: End[] = [];
  /** A happening stopped for good by its until: fact: straight to the output. */
  const stopped: End[] = [];
  // A happening's loop (design, Happenings, H1): it appears out of sight, when V arrives, on a chance, and again
  // after repeat:, as the game's city scenes do. A quest starts its first beat at once.
  const loop = hp ? await hub() : undefined;
  if (hp && loop) await happeningFront(loop);
  else g.connect(input, "Out", starts.get(story.beats[0].name)!.first, "Active");
  const jumps: { from: End; beat: string; to: string }[] = [];
  for (const b of story.beats) {
    // What the next step follows: one step's output, or every way out of a copied scene that goes on.
    let tail: End[] = [{ node: starts.get(b.name)!.last, out: startOut }];
    const chain = (n: Built, into = "In", out = "Out") => {
      for (const t of tail) g.connect(t.node, t.out, n, into);
      tail = [{ node: n, out }];
    };
    // A phone call: not while the phone is muted. Muted or rejected, it waits and rings again. Interrupted by a
    // fight or a chase, the caller hangs up, and calls back once it is over.
    const phone = async (scene: Built, entry: string, who: string, scenarios: string[], rejected: string[], after = DefaultRetry) => {
      const muted = await g.node("questConditionNodeDefinition", {
        condition: handle(await inst.make("questSystemCondition", { type: handle(await inst.make("questPhoneMuted_ConditionType", { groupName: cname(""), inverted: 0 })) })),
      }, ["In"], ["True", "False"]);
      chain(muted, "In", "False");
      const later = await g.node("questPauseConditionNodeDefinition", {
        condition: handle(await inst.make("questTimeCondition", { type: handle(await inst.make("questRealtimeDelay_ConditionType", { hours: 0, minutes: 0, seconds: Math.floor(after), miliseconds: Math.round((after % 1) * 1000) })) })),
      }, ["In"], ["Out"]);
      g.connect(muted, "True", later, "In");
      g.connect(later, "Out", muted, "In");
      chain(scene, entry);
      for (const exit of rejected) g.connect(scene, exit, later, "In");
      for (const c of scenarios) for (const [end, what] of [["INT", "end"], ["RET", "start"]] as const) {
        const type = handle(await inst.make("questSetVar_NodeType", { factName: `holo_${who}_calls_v_${what}_activate`, value: 1, setExactValue: 1 }));
        g.connect(scene, `${c} ${end}`, await g.node("questFactsDBManagerNodeDefinition", { type }, ["In"], ["Out"]), "In");
      }
    };
    let ended = false, cut = false;
    for (const s of b.steps) {
      if (cut) break;
      switch (s.kind) {
        case "arrive": {
          // V inside a trigger area, as the game's own quests wait at a place. The area lives in a quest's world
          // prefab, which exists only while a running phase lists it, so this phase lists it too (the Judy mod
          // lists a game prefab the same way). In-game tests of 2026-10-22: GPS arrival and V's distance to a
          // marker's node never fired.
          const at = areaOf(s.place);
          if (!at) {
            problems.push({ at: `beats ${b.name}`, message: `arrive: the place "${s.place}" has no trigger area to arrive in. Its marker has none the quest index knows; give the place area: "#<a game trigger area>".` });
            break;
          }
          at.prefabs.forEach((p) => prefabs.add(p));
          const cond = handle(await inst.make("questTriggerCondition", { type: "IsInside", isPlayerActivator: 1, activatorRef: entityRef(""), triggerAreaRef: nodeRef(at.area) }));
          chain(await g.node("questPauseConditionNodeDefinition", { condition: cond }, ["In"], ["Out"]));
          break;
        }
        case "wait": {
          const whole = Math.floor(s.seconds);
          const type = handle(await inst.make("questRealtimeDelay_ConditionType", { hours: 0, minutes: 0, seconds: whole, miliseconds: Math.round((s.seconds - whole) * 1000) }));
          const cond = handle(await inst.make("questTimeCondition", { type }));
          chain(await g.node("questPauseConditionNodeDefinition", { condition: cond }, ["In"], ["Out"]));
          break;
        }
        case "scene": {
          const spec = story.scenes.get(s.scene);
          const copy = spec?.copy ? copies[s.scene] : undefined;
          if (spec?.copy) {
            // A copied game scene: its own ways in and out, where the game plays it or around V.
            if (!copy) break; // make says why
            const place = copyPlace(copy, spec.at);
            const ref = /^[#$]/.test(place);
            const entry = spec.entry ?? copy.entry;
            const scenarios = copy.caller ? copy.callScenarios : [];
            const n = await g.node("questSceneNodeDefinition", {
              sceneFile: resource(files.scene(s.scene)),
              sceneLocation: { $type: "scnWorldMarker", type: ref ? "NodeRef" : "Tag", tag: cname(ref ? "" : place || AroundPlayer), nodeRef: nodeRef(ref ? place : "") },
            }, [entry], [...copy.exits, ...scenarios.flatMap((c) => [`${c} INT`, `${c} RET`])]);
            const again = rejectedExits(copy).filter((e) => !spec.exits?.has(e));
            if (copy.caller) await phone(n, entry, copy.caller, scenarios, again);
            else chain(n, entry);
            for (const [exit, to] of spec.exits ?? []) if (copy.exits.includes(exit)) jumps.push({ from: { node: n, out: exit }, beat: b.name, to });
            tail = copy.exits.filter((e) => !spec.exits?.has(e) && !again.includes(e)).map((out) => ({ node: n, out }));
            if (!tail.length) cut = true; // every way out goes to another beat
            break;
          }
          // A choice that says go: leaves the scene by its own exit, as game scenes branch (375 of 392 scene
          // nodes in 300 game phases have several outputs, 2026-10-23); the rest of the beat follows "end".
          const goes = story.scenes.get(s.scene) ? sceneGoes(story.scenes.get(s.scene)!) : [];
          const location = { $type: "scnWorldMarker", type: "Tag", tag: cname("around_player"), nodeRef: { $type: "NodeRef", $storage: "uint64", $value: "0" } };
          const caller = callerOf(s.scene);
          const exits = [SceneExit, ...goes.map(goExit)];
          if (caller) exits.push(...(caller.rejectable ? [SceneRejected] : []), `${CallInterruption} INT`, `${CallInterruption} RET`);
          const n = await g.node("questSceneNodeDefinition", { sceneFile: resource(files.scene(s.scene)), sceneLocation: location }, [SceneEntry], exits);
          if (!caller) chain(n, SceneEntry, SceneExit);
          else {
            await phone(n, SceneEntry, caller.fact, [CallInterruption], caller.rejectable ? [SceneRejected] : [], story.scenes.get(s.scene)!.retry);
            tail = [{ node: n, out: SceneExit }];
          }
          for (const to of goes) jumps.push({ from: { node: n, out: goExit(to) }, beat: b.name, to });
          if (alwaysGoes(story.scenes.get(s.scene)?.items ?? [])) cut = true; // nothing after it happens
          break;
        }
        case "set": {
          const type = handle(await inst.make("questSetVar_NodeType", { factName: s.fact, value: s.value, setExactValue: s.add ? 0 : 1 }));
          chain(await g.node("questFactsDBManagerNodeDefinition", { type }, ["In"], ["Out"]));
          break;
        }
        case "music":
        case "sound": {
          // As the game's quests post them: a music cue on no object, a sound on V (q104's phases, 2026-10-24),
          // or a sound on a thing in the world by its NodeRef (930 of the game's 1,377 sound nodes, 2026-12-04).
          const music = s.kind === "music";
          const on = s.kind === "sound" ? s.on : undefined;
          const type = handle(await inst.make("questAudioEventNodeType", {
            event: { $type: "audioAudEventStruct", event: cname(s.event) }, isMusic: music ? 1 : 0, isPlayer: music || on ? 0 : 1, ...(on ? { objectRef: entityRef(on) } : {}),
          }));
          const sound = await g.node("questAudioNodeDefinition", { type }, ["In"], ["Out"]);
          if (!on) {
            chain(sound);
            break;
          }
          // A sound on a thing plays only if the thing is loaded (in-game test 9, 2026-12-31): it waits until it has
          // loaded, as q113 and q114 wait before theirs, on a branch of its own, so the beat goes on meanwhile and a
          // thing that never loads cannot stop the quest (design, "Sounds that wait for their thing", agreed that day).
          const loaded = await g.node("questPauseConditionNodeDefinition", {
            condition: handle(await inst.make("questNodeLoadingCondition", { objectRef: nodeRef(on), inverted: 0 })),
          }, ["In"], ["Out"]);
          for (const t of tail) g.connect(t.node, t.out, loaded, "In");
          let last = loaded;
          // Then a few frames: frames do not pass while the game is loading, so after a load the sound comes just
          // after the game unpauses sound instead of into that pause (EDGEweb's probe of 2026-12-31: 0.34 s after it,
          // the picture 1.5 s later; walking in, about a third of a second).
          const frames = opts.loadedTicks ?? SoundLoadedTicks;
          if (frames > 0) {
            const ticks = await g.node("questPauseConditionNodeDefinition", {
              condition: handle(await inst.make("questTimeCondition", { type: handle(await inst.make("questTickDelay_ConditionType", { tickCount: frames })) })),
            }, ["In"], ["Out"]);
            g.connect(loaded, "Out", ticks, "In");
            last = ticks;
          }
          g.connect(last, "Out", sound, "In");
          break; // the tail stays: the next step follows the step before, not the sound
        }
        case "done":
        case "failed": {
          const state = s.kind === "done" ? "Succeeded" : "Failed";
          chain(await journal(files.objective(b.name), "gameJournalQuestObjective", state), state);
          chain(await journal(files.quest, "gameJournalQuest", state), state);
          ended = true;
          break;
        }
      }
    }
    if (cut) continue;
    if (ended) toOutput.push(...tail);
    else if (b.next) for (const from of tail) jumps.push({ from, beat: b.name, to: b.next });
    else toOutput.push(...tail); // the last beat, with no ending: the quest stays open
  }

  // Going on to another beat: this beat's objective is done, the next one's becomes active.
  for (const j of jumps) {
    if (hp) {
      g.connect(j.from.node, j.from.out, starts.get(j.to)!.first, startIn);
      continue;
    }
    const done = await journal(files.objective(j.beat), "gameJournalQuestObjective", "Succeeded");
    g.connect(j.from.node, j.from.out, done, "Succeeded");
    g.connect(done, "Out", starts.get(j.to)!.first, "Active");
  }
  const output = await g.node("questOutputNodeDefinition", { socketName: cname("Out1"), type: "Terminating" }, ["In"], []);
  // A happening's end: once, or again after repeat:'s game hours once V has left the stage.
  if (hp && loop && hp.repeat !== "once") {
    const hours = hp.repeat.every, days = Math.floor(hours / 24), rest = hours - days * 24, whole = Math.floor(rest);
    const wait = await g.node("questPauseConditionNodeDefinition", {
      condition: handle(await inst.make("questTimeCondition", { type: handle(await inst.make("questGameTimeDelay_ConditionType", { days, hours: whole, minutes: Math.round((rest - whole) * 60), seconds: 0 })) })),
    }, ["In"], ["Out"]);
    const gone = await g.node("questPauseConditionNodeDefinition", { condition: await inArea(hp.stage.area, "IsOutside") }, ["In"], ["Out"]);
    for (const e of toOutput) g.connect(e.node, e.out, wait, "In");
    g.connect(wait, "Out", gone, "In");
    g.connect(gone, "Out", loop, "In1");
    for (const e of stopped) g.connect(e.node, e.out, output, "In");
  } else for (const e of [...toOutput, ...stopped]) g.connect(e.node, e.out, output, "In");

  const graph = handle(await inst.make("questGraphDefinition", { nodes: g.nodes }));

  /** V inside or outside a game trigger area. */
  async function inArea(area: string, type: "IsInside" | "IsOutside"): Promise<Handle> {
    return handle(await inst.make("questTriggerCondition", { type, isPlayerActivator: 1, activatorRef: entityRef(""), triggerAreaRef: nodeRef(area) }));
  }
  async function factSet(factName: string): Promise<Handle> {
    return handle(await inst.make("questFactsDBCondition", { type: handle(await inst.make("questVarComparison_ConditionType", { comparisonType: "Greater", factName, value: 0 })) }));
  }
  /** until:, appears: together while V is out of the stage, V's arrival, the chance, then the first beat. */
  async function happeningFront(start: Built): Promise<void> {
    const h = hp!;
    g.connect(input, "Out", start, "In1");
    for (const area of [h.stage.area, h.appears.near]) if (area) (opts.areaPrefabs?.(area) ?? []).forEach((p) => prefabs.add(p));
    let front: End = { node: start, out: "Out1" };
    if (h.appears.until) {
      const stop = await g.node("questConditionNodeDefinition", { condition: await factSet(h.appears.until) }, ["In"], ["True", "False"]);
      g.connect(front.node, front.out, stop, "In");
      stopped.push({ node: stop, out: "True" });
      front = { node: stop, out: "False" };
    }
    // The game's city scenes: day 06:02 to 22:00, night 22:01 to 06:01 (cs_cct_cpz_phase, read 2027-01-01).
    const period = h.appears.time === "day" ? [21720, 79200] : [79260, 21660];
    const parts: Handle[] = [await inArea(h.stage.area, "IsOutside")];
    if (h.appears.near) parts.push(await inArea(h.appears.near, "IsInside"));
    if (h.appears.time) parts.push(handle(await inst.make("questTimeCondition", { type: handle(await inst.make("questTimePeriod_ConditionType", { begin: { $type: "GameTime", seconds: period[0] }, end: { $type: "GameTime", seconds: period[1] } })) })));
    if (h.appears.after) parts.push(await factSet(h.appears.after));
    if (h.appears.called) parts.push(await factSet(`${story.id}_start`));
    const condition = parts.length > 1 ? handle(await inst.make("questLogicalCondition", { operation: "AND", conditions: parts })) : parts[0];
    const appear = await g.node("questPauseConditionNodeDefinition", { condition }, ["In"], ["Out"]);
    g.connect(front.node, front.out, appear, "In");
    const arrive = await g.node("questPauseConditionNodeDefinition", { condition: await inArea(h.stage.area, "IsInside") }, ["In"], ["Out"]);
    g.connect(appear, "Out", arrive, "In");
    let go: End = { node: arrive, out: "Out" };
    if (h.appears.chance !== undefined && h.appears.chance < 100) {
      // Drawn as V arrives, once a visit: the other way waits until V has left the stage, then starts again.
      const draw = await g.node("questRandomizerNodeDefinition", { mode: "Random", outputWeights: [h.appears.chance, 100 - h.appears.chance] }, ["In"], ["Out1", "Out2"]);
      g.connect(arrive, "Out", draw, "In");
      const gone = await g.node("questPauseConditionNodeDefinition", { condition: await inArea(h.stage.area, "IsOutside") }, ["In"], ["Out"]);
      g.connect(draw, "Out2", gone, "In");
      g.connect(gone, "Out", start, "In1");
      go = { node: draw, out: "Out1" };
    }
    if (h.appears.called) {
      // Each call brings it once: the start fact goes back to 0 as it begins.
      const type = handle(await inst.make("questSetVar_NodeType", { factName: `${story.id}_start`, value: 0, setExactValue: 1 }));
      const reset = await g.node("questFactsDBManagerNodeDefinition", { type }, ["In"], ["Out"]);
      g.connect(go.node, go.out, reset, "In");
      go = { node: reset, out: "Out" };
    }
    g.connect(go.node, go.out, starts.get(story.beats[0].name)!.first, startIn);
  }
  const phasePrefabs = [...prefabs].map((p) => ({ $type: "questQuestPrefabEntry", prefabNodeRef: nodeRef(p) }));
  const root = await inst.make("questQuestPhaseResource", { cookingPlatform: "PLATFORM_PC", graph, phasePrefabs, inplacePhases: [] });
  return { root, problems };
}
