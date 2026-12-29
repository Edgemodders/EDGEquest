// Writes a story scene as a .scene, with V alone or as a phone call: lines in sections, choices, and facts
// set through quest nodes inside the scene. Shapes follow the game's smallest scenes with V alone (studied 2026-10-21, see
// docs/design/formats.md). Lines are unvoiced: their text comes from the mod's subtitle file, keyed by
// the line's locstring id, and is also kept in the scene's own text store.

import type { Json } from "../graph";
import { Attributes, Lifepaths, mainOption, type ChoiceOption, type SceneItem, type SceneSpec, type Story } from "../story";
import { Instances, cname, handle, nodeRef, resource, stableId, tweakId } from "./wk";
import { GraphBuilder } from "./phase";
import type { Contact } from "../calls";
import { CallInterruption, SceneEntry, SceneExit, SceneRejected, goExit } from "./layout";
import { lineKey, subtitleText } from "../voice";


const NoId = 4294967295;
/** The caller speaks with a lip sync set listed, as all 391 callers in the game's scenes do: a speaker without
 *  one crashed the game in REDnode's tests. No line plays a clip from it, so whose it is does not matter. */
const CallerLipsync = "base\\localization\\en-us\\lipsync\\base\\quest\\side_quests\\sq026\\scenes\\sq026_09_holocall_judy\\judy.anims";
/** V's voice tag, as the game's scenes with V give it. */
const VVoiceTag = "1103967280742240864";

export interface SceneText {
  /** The locstring id (ruid): the subtitle entry's stringId. */
  id: string;
  text: string;
}

export interface WrittenScene {
  root: Json;
  texts: SceneText[];
  problems: string[];
}

/** How long an unvoiced line stays up, in ms: a reading pace with a floor. *Unverified* in the game. */
export const lineMs = (text: string) => Math.max(2000, 1000 + 60 * text.length);

const nodeId = (id: number) => ({ $type: "scnNodeId", id });
const out = (name: number, ordinal: number, to: { id: number; ordinal: number }[]) => ({
  $type: "scnOutputSocket",
  stamp: { $type: "scnOutputSocketStamp", name, ordinal },
  destinations: to.map((d) => ({ $type: "scnInputSocketId", isockStamp: { $type: "scnInputSocketStamp", name: 0, ordinal: d.ordinal }, nodeId: nodeId(d.id) })),
});

interface Node {
  id: number;
  data: Json;
  /** Where its main output goes; filled as the scene is laid out. */
  next: { id: number; ordinal: number }[];
  /** A choice's per-option targets. */
  options?: { id: number; ordinal: number }[][];
  /** Output sockets given whole, for the nodes that ring and hang up a call. */
  sockets?: Json[];
  /** Input ordinal for a link into this node: 1 for quest nodes (0 is the cut socket), else 0. */
  inOrdinal: number;
}

/** The bits of an option's gameinteractionsChoiceType that EDGEquest sets: yellow, the blue tag, paying. */
const QuestImportant = 1, Blueline = 256, Pay = 512;
/** The game's content assignment that scales a check's number and a price with V's level. */
const Autoscaling = "DeviceContentAssignment.Autoscaling";

/** An option's colour and its lifepath, check or payment, as the game's scenes write them (studied
 *  2026-10-29: a blueline condition puts the tag in front of the option and greys it when V fails it; a
 *  lifepath option for another lifepath is also hidden by the same test as its quest condition). */
async function optionKind(o: ChoiceOption, inst: Instances): Promise<Json> {
  const player = async () => handle(await inst.make("questUniversalRef", { refLocalPlayer: 1 }));
  const lifepath = async () => handle(await inst.make("questStatsCondition", {
    type: handle(await inst.make("questLifePath_ConditionType", { entityRef: await player(), scriptCondition: handle(await inst.make("LifePath_ScriptConditionType", { lifePathId: tweakId(Lifepaths[o.lifepath!]), inverted: 0 })) })),
  }));
  let blueline: Json | undefined, quest: Json | undefined;
  if (o.lifepath) [blueline, quest] = [await lifepath(), await lifepath()];
  else if (o.check) blueline = handle(await inst.make("questStatsCondition", {
    type: handle(await inst.make("questBuild_ConditionType", {
      entityRef: await player(),
      scriptCondition: handle(await inst.make("Build_ScriptConditionType", { buildId: tweakId(Attributes[o.check.attribute]), comparisonType: "CO_GreaterEq", difficulty: o.check.difficulty.toUpperCase(), questAssignment: tweakId(Autoscaling) })),
    })),
  }));
  else if (typeof o.pay === "number") blueline = handle(await inst.make("questPaymentCondition", {
    type: handle(await inst.make("questPaymentFixedAmount_ConditionType", { scriptCondition: handle(await inst.make("PaymentFixedAmount_ScriptConditionType", { inverted: 0, payAmount: o.pay, payWhenSucceded: 1 })) })),
  }));
  else if (o.pay) blueline = handle(await inst.make("questPaymentCondition", {
    type: handle(await inst.make("questPaymentBalanced_ConditionType", { scriptCondition: handle(await inst.make("PaymentBalanced_ScriptConditionType", { difficulty: o.pay.toUpperCase(), inverted: 0, payWhenSucceded: 1, questAssignment: tweakId(Autoscaling) })) })),
  }));
  const flags = (mainOption(o) ? QuestImportant : 0) | (blueline ? Blueline : 0) | (o.pay !== undefined ? Pay : 0);
  return { type: { $type: "gameinteractionsChoiceTypeWrapper", properties: flags }, ...(blueline ? { bluelineCondition: blueline } : {}), ...(quest ? { questCondition: quest } : {}) };
}

/** `voiced`: a voiced line's length in ms by its locstring id; such a line lasts as long as its take. */
export async function writeScene(story: Story, spec: SceneSpec, inst: Instances, voiced?: Map<string, number>, caller?: Contact): Promise<WrittenScene> {
  const problems: string[] = [];
  // Performer id = actorId * 256 + 1. V comes after the scene's own actors: 0 alone, 1 on the phone.
  const V = caller ? 1 : 0, Caller = 0;
  if (spec.call && !caller) problems.push(`The scene "${spec.name}" is a phone call with ${spec.call}, who is not one of the game's contacts that can call V. The Storyboard's Phone call step lists them all, as does the MCP tool quest_contacts: judy, panam, reggie (Regina Jones), mr_hands and others.`);

  const key = (s: string) => stableId(`edgequest/${story.id}/${spec.name}/${s}`);
  const nodes: Node[] = [];
  let nextNode = 3; // 1 start, 2 end
  // A screenplay item's id is its place in its list: line k is k*256+1, option k is k*256+2. Every game
  // scene numbers them so (141 scenes, 2026-10-22), and the game finds an item by it: one shared counter
  // left the options pointing past the end of their list (no text, crash on choosing; in-game test 3).
  const lineId = () => lines.length * 256 + 1;
  const optionId = () => options.length * 256 + 2;
  const lines: Json[] = [], options: Json[] = [], texts: SceneText[] = [];
  const eventSymbols: Json[] = [];
  const qb = new GraphBuilder(inst);
  /** A quest node inside the scene: its input, and an output socket per name. */
  const questNode = async (type: string, fields: Json, outs = ["Out"]): Promise<Node> => {
    const id = nextNode++;
    const q = await qb.node(type, fields, ["In"], outs);
    q.node.data.id = id;
    const n: Node = { id, inOrdinal: 1, next: [], data: await inst.make("scnQuestNode", { ffStrategy: "automatic", isockMappings: [cname("CutDestination"), cname("In")], nodeId: nodeId(id), osockMappings: outs.map(cname), questNode: q.node }) };
    nodes.push(n);
    return n;
  };
  const setFact = async (factName: string, value: number, add = false) =>
    questNode("questFactsDBManagerNodeDefinition", { type: handle(await inst.make("questSetVar_NodeType", { factName, value, setExactValue: add ? 0 : 1 })) });

  const start: Node = { id: 1, data: await inst.make("scnStartNode", { ffStrategy: "automatic", nodeId: nodeId(1) }), next: [], inOrdinal: 0 };
  const end: Node = { id: 2, data: await inst.make("scnEndNode", { ffStrategy: "automatic", nodeId: nodeId(2), type: "Terminating" }), next: [], inOrdinal: 0 };
  nodes.push(start, end);

  // Lays out items; returns the first node and the open ends that continue to whatever comes after.
  type Ends = { node: Node; option?: number }[];
  const link = (ends: Ends, to: Node) => {
    for (const e of ends) {
      const target = { id: to.id, ordinal: to.inOrdinal };
      if (e.option !== undefined) e.node.options![e.option].push(target);
      else e.node.next.push(target);
    }
  };
  let lastLineEvent: string | undefined;
  // A go: ends the scene at its own end node, one per beat, with an exit named for it (game scenes name an
  // exit per way out). The quest's scene node has an output per exit.
  const goEnds = new Map<string, Node>();

  // On the phone, what goes to a beat meets at a hub first, so the call is hung up once for that way out.
  const goInto = new Map<string, Node>();
  const hub = async (): Promise<Node> => {
    const id = nextNode++;
    const n: Node = { id, inOrdinal: 0, next: [], data: await inst.make("scnHubNode", { ffStrategy: "automatic", nodeId: nodeId(id) }) };
    nodes.push(n);
    return n;
  };

  // ---- a phone call, as the game's own call scenes make one (sts_ep1_13_holocall_debrief.scene and 381
  // others, read 2026-12-16). The contact's phase does the ringing, the picture and the hanging up.
  const factIs = async (factName: string, comparisonType: string, value: number) =>
    handle(await inst.make("questFactsDBCondition", { type: handle(await inst.make("questVarComparison_ConditionType", { comparisonType, factName, value })) }));
  const seconds = async (n: number) =>
    questNode("questPauseConditionNodeDefinition", { condition: handle(await inst.make("questTimeCondition", { type: handle(await inst.make("questRealtimeDelay_ConditionType", { hours: 0, minutes: 0, seconds: n, miliseconds: 0 })) })) });
  /** Combat, a chase or a cutscene interrupts a call: the quest's scene node hears it through this scenario. As the
   *  game's own calls do (sq026_02_holocall_judy, read 2026-12-29): on answering, the Holocall scenario on, the 6 m
   *  rule off and interruption itself on; on hanging up, the Holocall scenario off and the 6 m rule on again. The first
   *  build turned interruption off, so a fight never interrupted a call (EDGEweb's run of test 11 step 7, 2026-12-28). */
  const interruption = async (on: boolean): Promise<Node> => {
    const id = nextNode++;
    const toggle = async (scenario: number, enable: number) => handle(await inst.make("scnOverrideInterruptionScenario_InterruptionOperation", {
      scenarioId: { $type: "scnInterruptionScenarioId", id: scenario }, scenarioOperations: [handle(await inst.make("scnToggleScenario_InterruptionScenarioOperation", { enable }))],
    }));
    const n: Node = {
      id, inOrdinal: 0, next: [],
      data: await inst.make("scnInterruptManagerNode", {
        ffStrategy: "automatic", nodeId: nodeId(id),
        interruptionOperations: [await toggle(2, on ? 1 : 0), await toggle(0, on ? 0 : 1), ...(on ? [handle(await inst.make("scnToggleInterruption_InterruptionOperation", { enable: 1 }))] : [])],
      }),
    };
    nodes.push(n);
    return n;
  };
  let rejectedEnd: Node | undefined;
  /** Rings until V answers or rejects. Returns the first node, and the node the lines follow. */
  const ring = async (c: Contact): Promise<{ first: Node; answered: Node }> => {
    const f = (s: string) => `holo_${c.fact}_calls_v_${s}`;
    const first = await setFact(f("start_activate"), 1);
    let from = first;
    if (c.rejectable) {
      const can = await setFact(f("rejectable"), 1);
      link([{ node: first }], can);
      from = can;
      const no = await questNode("questPauseConditionNodeDefinition", { condition: await factIs(f("rejected"), "Greater", 0) });
      const clear = await setFact(f("rejected"), 0);
      const id = nextNode++;
      rejectedEnd = { id, inOrdinal: 0, next: [], data: await inst.make("scnEndNode", { ffStrategy: "automatic", nodeId: nodeId(id), type: "Terminating" }) };
      nodes.push(rejectedEnd);
      link([{ node: from }], no);
      link([{ node: no }], clear);
      link([{ node: clear }], rejectedEnd);
    }
    const yes = await questNode("questPauseConditionNodeDefinition", { condition: await factIs(f("start_done"), "Greater", 0) });
    link([{ node: from }], yes);
    // The contact's phase drops a call it could not start (another call, a locked moment): asked again every
    // few seconds until it is answered, as the game's scenes do.
    const open = async () => handle(await inst.make("questContentCondition", { type: handle(await inst.make("questContentLock_ConditionType", { isContentBlocked: 0 })) }));
    const wait = await seconds(2);
    const idle = await questNode("questPauseConditionNodeDefinition", {
      condition: handle(await inst.make("questLogicalCondition", {
        operation: "AND", conditions: [await factIs("holo_setup_active", "Less", 1), await factIs("holo_setup_started", "Less", 1), await factIs(f("start_activate"), "Less", 1), await open()],
      })),
    });
    const settle = await seconds(2);
    const check = await questNode("questConditionNodeDefinition", { condition: await open() }, ["True", "False"]);
    const again = await setFact(f("start_activate"), 1);
    const back = await hub();
    link([{ node: from }], wait);
    link([{ node: wait }], idle);
    link([{ node: idle }], settle);
    link([{ node: settle }], check);
    check.sockets = [out(0, 0, [{ id: again.id, ordinal: 1 }]), out(0, 1, [{ id: back.id, ordinal: 0 }])];
    link([{ node: again }], back);
    link([{ node: back }], wait);
    // Answered: that loop stops, the fact is cleared, and the lines start.
    const cutId = nextNode++;
    const clear = await setFact(f("start_done"), 0);
    const cut: Node = {
      id: cutId, inOrdinal: 0, next: [], data: await inst.make("scnCutControlNode", { ffStrategy: "automatic", nodeId: nodeId(cutId) }),
      sockets: [out(0, 0, [{ id: clear.id, ordinal: 1 }]), out(1, 0, [wait, idle, settle].map((n) => ({ id: n.id, ordinal: 0 })))],
    };
    nodes.push(cut);
    link([{ node: yes }], cut);
    const on = await interruption(true);
    link([{ node: clear }], on);
    return { first, answered: on };
  };

  const layoutItems = async (items: SceneItem[], ends: Ends, path: string): Promise<Ends> => {
    let i = 0;
    while (i < items.length) {
      const it = items[i];
      if (it.kind === "line" || it.kind === "sound") {
        // Consecutive lines share one section; a sound plays in it on V where it stands, taking no time.
        const id = nextNode++;
        const events: Json[] = [];
        let t = 0;
        while (i < items.length && (items[i].kind === "line" || items[i].kind === "sound")) {
          const item = items[i];
          if (item.kind === "sound") {
            const eventId = key(`${path}/${i}/sound`);
            events.push(handle({
              $type: "scnAudioEvent", ambientUniqueName: cname("None"), audioEventName: cname(item.event), duration: 0, emitterName: cname("default"), executionTagFlags: 0,
              fastForwardSupport: "MuteDuringFastForward", id: { $type: "scnSceneEventId", id: eventId }, performer: { $type: "scnPerformerId", id: V * 256 + 1 }, scalingData: null, startTime: t, type: "0",
            }));
            eventSymbols.push({ $type: "scnSceneEventSymbol", editorEventId: String(268435456 + eventSymbols.length), originNodeId: nodeId(id), sceneEventIds: [{ $type: "scnSceneEventId", id: eventId }] });
            i++;
            continue;
          }
          const l = item as Extract<SceneItem, { kind: "line" }>;
          const itemId = lineId();
          const ruid = lineKey(story, spec.name, `${path}/${i}`, l.voice?.id); // the same id sceneLines gives
          const onPhone = !!caller && l.speaker !== "V";
          const speaker = onPhone ? Caller : V;
          lines.push({
            $type: "scnscreenplayDialogLine", addressee: { $type: "scnActorId", id: caller ? (onPhone ? V : Caller) : V }, femaleLipsyncAnimationName: cname(""), maleLipsyncAnimationName: cname(""),
            itemId: { $type: "scnscreenplayItemId", id: itemId }, locstringId: { $type: "scnlocLocstringId", ruid }, speaker: { $type: "scnActorId", id: speaker },
            usage: { $type: "scnscreenplayLineUsage", playerGenderMask: { $type: "scnGenderMask", mask: 3 } },
          });
          // Delivery tags ([whispers]) are spoken, never shown.
          texts.push({ id: ruid, text: subtitleText(l.text) });
          // A voiced line lasts as long as its take, with a moment after it; an unvoiced one by its length.
          const take = voiced?.get(ruid);
          const ms = take ? take + 300 : lineMs(subtitleText(l.text));
          const eventId = key(`${path}/${i}/event`);
          lastLineEvent = eventId;
          events.push(handle({
            $type: "scnDialogLineEvent",
            additionalSpeakers: { $type: "scnAdditionalSpeakers", executionTag: 0, role: "Full", speakers: [] },
            duration: ms, executionTagFlags: 0, id: { $type: "scnSceneEventId", id: eventId }, scalingData: null,
            screenplayLineId: { $type: "scnscreenplayItemId", id: itemId }, startTime: t, type: "0", visualStyle: "regular",
            voParams: { $type: "scnDialogLineVoParams", alwaysUseBrainGender: 0, customVoEvent: cname(""), disableHeadMovement: 0, ignoreSpeakerIncapacitation: 0, isHolocallSpeaker: onPhone ? 1 : 0, voContext: "Vo_Context_Quest", voExpression: onPhone ? "Vo_Expression_Phone" : "Vo_Expression_Spoken" },
          }));
          eventSymbols.push({ $type: "scnSceneEventSymbol", editorEventId: String(268435456 + eventSymbols.length), originNodeId: nodeId(id), sceneEventIds: [{ $type: "scnSceneEventId", id: eventId }] });
          t += ms;
          i++;
        }
        const n: Node = {
          id, inOrdinal: 0, next: [],
          data: await inst.make("scnSectionNode", {
            actorBehaviors: (caller ? [Caller, V] : [V]).map((a) => ({ $type: "scnSectionInternalsActorBehavior", actorId: { $type: "scnActorId", id: a }, behaviorMode: "OnlyIfAlive" })),
            events, ffStrategy: "automatic", isFocusClue: 0, nodeId: nodeId(id), sectionDuration: { $type: "scnSceneTime", stu: t + 1 },
          }),
        };
        nodes.push(n);
        link(ends, n);
        ends = [{ node: n }];
      } else if (it.kind === "set") {
        const n = await setFact(it.fact, it.value, it.add);
        link(ends, n);
        ends = [{ node: n }];
        i++;
      } else if (it.kind === "go") {
        let e = goEnds.get(it.beat);
        if (!e) {
          const id = nextNode++;
          e = { id, inOrdinal: 0, next: [], data: await inst.make("scnEndNode", { ffStrategy: "automatic", nodeId: nodeId(id), type: "Terminating" }) };
          nodes.push(e);
          goEnds.set(it.beat, e);
          goInto.set(it.beat, caller ? await hub() : e);
        }
        link(ends, goInto.get(it.beat)!);
        ends = [];
        i++;
      } else if (it.kind === "choice") {
        const id = nextNode++;
        const opts: Json[] = [];
        for (const [j, o] of it.options.entries()) {
          const itemId = optionId();
          const ruid = key(`${path}/${i}/option/${j}`);
          options.push({ $type: "scnscreenplayChoiceOption", itemId: { $type: "scnscreenplayItemId", id: itemId }, locstringId: { $type: "scnlocLocstringId", ruid }, usage: { $type: "scnscreenplayOptionUsage", playerGenderMask: { $type: "scnGenderMask", mask: 3 } } });
          texts.push({ id: ruid, text: o.text });
          opts.push(await inst.make("scnChoiceNodeOption", { screenplayOptionId: { $type: "scnscreenplayItemId", id: itemId }, caption: cname(""), gameplayAction: tweakId(""), mappinReferencePointId: { $type: "scnReferencePointId", id: NoId }, ...(await optionKind(o, inst)) }));
        }
        const n: Node = {
          id, inOrdinal: 0, next: [], options: it.options.map(() => []),
          data: await inst.make("scnChoiceNode", {
            nodeId: nodeId(id), options: opts, mode: "attachToScreen", ffStrategy: "automatic",
            persistentLineEvents: lastLineEvent ? [{ $type: "scnSceneEventId", id: lastLineEvent }] : [],
            mappinParams: handle(await inst.make("scnChoiceNodeNsMappinParams", { locationType: "None", mappinSettings: tweakId("") })),
          }),
        };
        nodes.push(n);
        link(ends, n);
        const after: Ends = [];
        for (const [j, o] of it.options.entries()) after.push(...(await layoutItems(o.then, [{ node: n, option: j }], `${path}/${i}/${j}`)));
        ends = after;
        i++;
      }
    }
    return ends;
  };
  const call = caller ? await ring(caller) : undefined;
  if (call) link([{ node: start }], call.first);
  const ends = await layoutItems(spec.items, call ? [{ node: call.answered }] : [{ node: start }], "main");
  // A call is hung up on every way out: the contact's phase puts the phone away and says when it has.
  const leave = async (exit: Node): Promise<Node> => {
    if (!caller) return exit;
    const off = await interruption(false);
    const bye = await setFact(`holo_${caller.fact}_calls_v_end_activate`, 1);
    const gone = await questNode("questPauseConditionNodeDefinition", { condition: await factIs(`holo_${caller.fact}_calls_v_end_done`, "Greater", 0) });
    const clear = await setFact(`holo_${caller.fact}_calls_v_end_done`, 0);
    link([{ node: off }], bye);
    link([{ node: bye }], gone);
    link([{ node: gone }], clear);
    link([{ node: clear }], exit);
    return off;
  };
  const hangUp = await leave(end);
  link(ends, hangUp);
  for (const [beat, e] of goEnds) {
    const into = goInto.get(beat)!;
    if (caller) link([{ node: into }], await leave(e));
  }
  if (!spec.items.length) problems.push(`The scene "${spec.name}" has no lines.`);

  const graph = nodes.map((n) => {
    const sockets: Json[] = [];
    if (n.sockets) sockets.push(...n.sockets);
    else if (n.options) {
      n.options.forEach((to, j) => sockets.push(out(0, j, to)));
      // On the phone, a choice with no option V can pick hangs up (socket 4), as the game's calls do.
      for (let k = 1; k <= 6; k++) sockets.push(out(k, 0, caller && k === 4 ? [{ id: hangUp.id, ordinal: hangUp.inOrdinal }] : []));
    } else if (n.data.$type === "scnSectionNode") sockets.push(out(0, 0, n.next), out(1, 0, []));
    else if (n.data.$type !== "scnEndNode") sockets.push(out(0, 0, n.next));
    return handle({ ...n.data, outputSockets: sockets });
  });

  const vd: Json[] = [], vp: Json[] = [];
  for (const t of texts) for (const locale of ["db_db", "en_us"]) {
    const variant = stableId(`${t.id}/${locale}`);
    vd.push({ $type: "scnlocLocStoreEmbeddedVariantDescriptorEntry", localeId: locale, locstringId: { $type: "scnlocLocstringId", ruid: t.id }, signature: { $type: "scnlocSignature", val: "3" }, variantId: { $type: "scnlocVariantId", ruid: variant }, vpeIndex: vp.length });
    vp.push({ $type: "scnlocLocStoreEmbeddedVariantPayloadEntry", content: t.text, variantId: { $type: "scnlocVariantId", ruid: variant } });
  }

  const player = await inst.make("scnPlayerActorDef", {
    acquisitionPlan: "findInContext", actorId: { $type: "scnActorId", id: V }, playerName: "Player",
    findActorInContextParams: { $type: "scnFindEntityInContextParams", contextActorName: cname(""), contextualName: "Player", forceMaxVisibility: 0, specRecordId: tweakId("Character.Player_Puppet_Base"), voiceVagId: { $type: "scnVoicetagId", id: "0" } },
    specCharacterRecordId: tweakId("Character.Player_Puppet_Base"),
    lipsyncAnimSet: { $type: "scnLipsyncAnimSetSRRefId", id: NoId },
    voicetagId: { $type: "scnVoicetagId", id: VVoiceTag },
  });

  const actor = caller && await inst.make("scnActorDef", {
    acquisitionPlan: "spawnSet", actorId: { $type: "scnActorId", id: Caller }, actorName: spec.call,
    spawnSetParams: { $type: "scnSpawnSetParams", entryName: cname(caller.entry), forceMaxVisibility: 1, reference: nodeRef(caller.node) },
    lipsyncAnimSet: { $type: "scnLipsyncAnimSetSRRefId", id: 0 }, voicetagId: { $type: "scnVoicetagId", id: caller.voiceTag },
  });

  // The game's default: the scene pauses when speakers are more than 6 m apart and goes on under 5 m.
  const tooFar = await inst.make("scnInterruptionScenario", {
    enabled: 1, id: { $type: "scnInterruptionScenarioId", id: 0 }, name: cname("Default"), playInterruptLine: 1, playingLinesBehavior: "Default", talkOnReturn: 1,
    interruptConditions: [handle(await inst.make("scnCheckSpeakersDistanceInterruptCondition", { params: { $type: "scnCheckSpeakersDistanceInterruptConditionParams", comparisonType: "Greater", distance: 6 } }))],
    returnConditions: [handle(await inst.make("scnCheckSpeakersDistanceReturnCondition", { params: { $type: "scnCheckSpeakersDistanceReturnConditionParams", comparisonType: "Less", distance: 5 } }))],
  });

  // A call's own: something interrupts it, and it goes on once that is over. The facts are the game's own.
  const varIs = async (factName: string, comparisonType: string, value: number) => handle(await inst.make("scnVarComparison_FactConditionType", {
    params: { $type: "scnVarComparison_FactConditionTypeParams", comparisonType, factName: cname(factName), value },
  }));
  const called = caller && await inst.make("scnInterruptionScenario", {
    enabled: 0, id: { $type: "scnInterruptionScenarioId", id: 2 }, name: cname(CallInterruption), playInterruptLine: 1, playingLinesBehavior: "Holocall", queueName: cname("holocall_queue"), talkOnReturn: 0,
    interruptConditions: [handle(await inst.make("scnCheckFactInterruptCondition", { params: { $type: "scnCheckFactInterruptConditionParams", factCondition: await varIs("holo_interrupt_call", "Greater", 0) } }))],
    returnConditions: [handle(await inst.make("scnCheckFactReturnCondition", { params: { $type: "scnCheckFactReturnConditionParams", factCondition: await varIs("holo_interrupt_call", "Less", 1) } }))],
    postInterruptSignalFactCondition: await varIs("holo_setup_ended", "Greater", 0),
    postReturnSignalFactCondition: await varIs("holo_setup_started", "Greater", 0),
  });

  const root = await inst.make("scnSceneResource", {
    cookingPlatform: "PLATFORM_PC",
    actors: actor ? [actor] : [],
    playerActors: [player],
    interruptionScenarios: [tooFar, ...(called ? [called] : [])],
    ...(caller ? {
      resouresReferences: await inst.make("scnSRRefCollection", {
        lipsyncAnimSets: [{ $type: "scnLipsyncAnimSetSRRef", asyncRefLipsyncAnimSet: resource(CallerLipsync), lipsyncAnimSet: resource("") }],
      }),
    } : {}),
    sceneGraph: handle(await inst.make("scnSceneGraph", { graph, startNodes: [nodeId(1)], endNodes: [nodeId(2), ...[...goEnds.values(), ...(rejectedEnd ? [rejectedEnd] : [])].map((n) => nodeId(n.id))] })),
    entryPoints: [{ $type: "scnEntryPoint", name: cname(SceneEntry), nodeId: nodeId(1) }],
    exitPoints: [
      { $type: "scnExitPoint", name: cname(SceneExit), nodeId: nodeId(2) },
      ...[...goEnds].map(([beat, n]) => ({ $type: "scnExitPoint", name: cname(goExit(beat)), nodeId: nodeId(n.id) })),
      ...(rejectedEnd ? [{ $type: "scnExitPoint", name: cname(SceneRejected), nodeId: nodeId(rejectedEnd.id) }] : []),
    ],
    screenplayStore: await inst.make("scnscreenplayStore", { lines, options }),
    locStore: await inst.make("scnlocLocStoreEmbedded", { vdEntries: vd, vpEntries: vp }),
    debugSymbols: await inst.make("scnDebugSymbols", {
      performersDebugSymbols: [...(caller ? [{
        $type: "scnPerformerSymbol", editorPerformerId: key("performer/caller"), performerId: { $type: "scnPerformerId", id: Caller * 256 + 1 },
        entityRef: { $type: "gameEntityReference", dynamicEntityUniqueName: cname(""), names: [cname(caller.entry)], reference: nodeRef(caller.node), sceneActorContextName: cname(""), slotName: cname(""), type: "EntityRef" },
      }] : []), {
        $type: "scnPerformerSymbol", editorPerformerId: key("performer/V"), performerId: { $type: "scnPerformerId", id: V * 256 + 1 },
        entityRef: { $type: "gameEntityReference", dynamicEntityUniqueName: cname(""), names: [], reference: nodeRef("#player"), sceneActorContextName: cname(""), slotName: cname(""), type: "EntityRef" },
      }],
      sceneEventsDebugSymbols: eventSymbols,
      // No event: the game's scenes write 2^64-1. REDbridge 0.10.0 saved 2^63-1 as that; 0.11.0 keeps what is given.
      sceneNodesDebugSymbols: nodes.map((n) => ({ $type: "scnNodeSymbol", editorEventId: "18446744073709551615", editorNodeId: nodeId(n.id), nodeId: nodeId(n.id) })),
      workspotsDebugSymbols: [],
    }),
    sceneCategoryTag: story.type === "side" ? "sideQuests" : "minorQuests",
    version: 5,
  });
  return { root, texts, problems };
}
