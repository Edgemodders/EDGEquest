// Unit tests that need neither the game nor REDbridge. Build first (npm run build).
//   npm run unit

import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const core = require("../dist/core.js");
const here = path.dirname(fileURLToPath(import.meta.url));

let failures = 0;
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? `: ${detail}` : ""}`);
  if (!ok) failures++;
};

// The game's file list: the bridge gives at most 5,000 files a search, so a cut answer is asked again in parts.
{
  const game = [...Array(7000).keys()].map((i) => `base\\q\\s${i}${"abcxyz019_"[i % 10]}.scene`).concat([...Array(3000).keys()].map((i) => `base\\q\\r${i}.scenerid`)).sort();
  const asked = [];
  const capped = { search: async (q) => { asked.push(q); const hit = game.filter((n) => n.includes(q)); return { total: hit.length, items: hit.slice(0, 5000).map((name) => ({ name })) }; } };
  const all = await core.listGameFiles(capped, ".scene");
  check(all.length === 7000 && all.every((n) => n.endsWith(".scene")), "every .scene is listed when the bridge cuts the search at 5,000", `${all.length} of 7000, ${asked.length} searches`);
  const few = { search: async (q) => { asked.length = 0; asked.push(q); return { total: 1, items: [{ name: "a.quest" }] }; } };
  check((await core.listGameFiles(few, ".quest")).join() === "a.quest" && asked.length === 1, "a whole answer is not asked again");
  const never = { search: async () => ({ total: 9000, items: game.slice(0, 5000).map((name) => ({ name })) }) };
  check(await core.listGameFiles(never, ".scene").then(() => false, (e) => /too many \.scene files/.test(e.message)), "a list that stays cut is an error, not a short list");
}

// Phone calls: who calls, the story's words for one, and its edits.
{
  const fact = (name) => ({ $type: "questVarComparison_ConditionType", factName: name });
  const contact = (who, { actor = true, rejectable = true, journal = who, node = `#${who}_holo` } = {}) => ({
    actors: actor ? [{ acquisitionPlan: "spawnSet", spawnSetParams: { reference: { $value: node }, entryName: { $value: `${who}_holo` } }, voicetagId: { id: "7" } }] : [],
    sceneGraph: { Data: { graph: [...["start_done", "end_done", ...(rejectable ? ["rejectable"] : [])].map((s) => fact(`holo_${who}_calls_v_${s}`)), { $type: "questCallContact_NodeType", caller: { Data: { realPath: `contacts/${journal}` } }, addressee: { Data: { realPath: "contacts/player" } } }] } },
  });
  const at = (who) => `base\\quest\\holocalls\\${who}\\${who}_holocall.scene`;
  const judy = core.readContact(at("judy"), contact("judy"));
  check(judy?.id === "judy" && judy.fact === "judy" && judy.node === "#judy_holo" && judy.entry === "judy_holo" && judy.voiceTag === "7" && judy.rejectable && judy.journal === "contacts/judy", "a contact is read from their own holocall scene", JSON.stringify(judy));
  check(core.readContact(at("frank"), contact("frank_nostra"))?.fact === "frank_nostra" && core.readContact(at("reed"), contact("reed", { rejectable: false }))?.rejectable === false && !core.readContact(at("weyland"), contact("weyland", { actor: false })) && !core.readContact("base\\quest\\q1\\judy.scene", contact("judy")),
    "the facts' own name is used, an unrejectable contact is known, and one with no picture cannot call");
  const regina = core.readContact(at("reggie"), contact("reggie", { journal: "regina_jones" })), cap = core.readContact(at("muamar"), contact("muamar", { journal: "muamar_el_capitan_reyes" }));
  const names = { "contacts/judy": { text: "Judy Alvarez" }, "contacts/regina_jones": { text: "Regina Jones" }, "contacts/muamar_el_capitan_reyes": { text: 'Muamar "El Capitan" Reyes' } };
  const who = (q, n = names) => core.findContact([judy, regina, cap], q, n)?.id;
  check([who("judy"), who("Judy Alvarez"), who("Regina"), who("El Capitan"), who("Regina", {}), who("Johnny"), who("")].join() === "judy,judy,reggie,muamar,reggie,,", "a caller is found by id, full name or a part of the name only they have");
  check([regina, cap, judy, { ...judy, id: "cynthia", journal: "contacts/rachel_joestar_mq040" }].map((c) => core.contactName(c)).join() === "Regina Jones,Muamar El Capitan Reyes,Judy,Cynthia", "before the quest index is built, a name comes from the journal entry when it says more than the id");

  const story = `quest: A Call\nid: a_call\nauthor: me\nbeats:\n  one:\n    objective: Answer\n    steps: [ { scene: judy_calls }, done ]\nscenes:\n  judy_calls:\n    call: judy # who\n    lines:\n      - judy: Hey V.\n      - choice:\n          Hi.: [ { judy: "Good." } ]\n          Bye.: { main: yes, then: [ { judy: "Fine." }, { V: "Bye." } ] }\n`;
  const read = core.readStory(story);
  check(!read.problems.length && read.story.scenes.get("judy_calls").call === "judy" && core.storyLines(read.story).map((l) => l.speaker).join() === "judy,judy,judy,V", "a phone call reads, its lines by the caller and V", JSON.stringify(read.problems));
  const bad = core.readStory(story.replace("call: judy # who", "call: judy\n    retry: 1\n    ring: 2"));
  check(bad.problems.some((p) => /5 or more/.test(p.message)) && bad.problems.some((p) => /Unknown key "ring"/.test(p.message)) && core.readStory(story.replace("# who", "\n    retry: 30")).story.scenes.get("judy_calls").retry === 30, "retry is 5 seconds or more, and an unknown key in a call is named");
  const changed = core.setCall(story, "judy_calls", "panam");
  check(/call: panam # who/.test(changed) && !/judy:/.test(changed.replace("judy_calls:", "")) && core.storyLines(core.readStory(changed).story).map((l) => l.speaker).join() === "panam,panam,panam,V", "another caller takes over the lines, inside options too, and the comment stays", changed);
  const added = core.readStory(core.addScene(story, "second", undefined, "reggie"));
  check(!added.problems.length && added.story.scenes.get("second").call === "reggie" && added.story.scenes.get("second").items[0].speaker === "reggie", "a new phone call starts with the caller's line");
  const board = core.boardModel(story, path.join(os.tmpdir(), "none", "a_call.quest.yaml")).beats.one.scenes[0];
  check(board.call === "judy" && board.retry === 60 && board.speakers.join() === "V,judy", "the Storyboard shows who calls and when it rings again");

  // The scene and the phase, from bare type defaults.
  const inst = new core.Instances(async (type) => ({ $type: type }));
  const s = read.story, spec = s.scenes.get("judy_calls");
  const unwrap = (x) => (x && typeof x === "object" && "Data" in x && "HandleId" in x ? x.Data : x);
  const root = core.cr2wJson((await core.writeScene(s, spec, inst, undefined, judy)).root).Data.RootChunk;
  const nodes = root.sceneGraph.Data.graph.map(unwrap), lines = nodes.flatMap((n) => (n.events ?? []).map(unwrap)).filter((e) => e.$type === "scnDialogLineEvent");
  const factsSet = nodes.map((n) => n.questNode?.Data?.type?.Data).filter((t) => t?.$type === "questSetVar_NodeType").map((t) => `${t.factName}=${t.value}`);
  check(root.actors[0].actorId.id === 0 && root.playerActors[0].actorId.id === 1 && root.screenplayStore.lines.map((l) => l.speaker.id).join() === "0,0,0,1" && lines.map((e) => e.voParams.isHolocallSpeaker).join() === "1,1,1,0" && root.actors[0].lipsyncAnimSet.id === 0 && root.resouresReferences.lipsyncAnimSets.length === 1,
    "the caller is actor 0 on the phone and V after them, and only the caller's lines are phone lines");
  check(["start_activate=1", "rejectable=1", "rejected=0", "start_done=0", "end_activate=1", "end_done=0"].every((f) => factsSet.includes(`holo_judy_calls_v_${f}`)) && root.exitPoints.map((e) => e.name.$value).join() === "end,rejected" && root.interruptionScenarios[1]?.name.$value === "Holocall",
    "it rings, hears V answer or reject, and hangs up, by the phone's facts", factsSet.join());
  // As the game's calls (sq026_02_holocall_judy): answering turns the Holocall scenario and interruption itself on and the
  // 6 m rule off; hanging up turns Holocall off and the 6 m rule on again (EDGEweb's run of test 11 step 7, 2026-12-28).
  const ops = nodes.filter((n) => n.$type === "scnInterruptManagerNode").map((n) => n.interruptionOperations.map(unwrap).map((o) => o.$type === "scnToggleInterruption_InterruptionOperation" ? `all=${o.enable}` : `${o.scenarioId.id}=${unwrap(o.scenarioOperations[0]).enable}`).join(","));
  check(ops[0] === "2=1,0=0,all=1" && ops.length > 1 && ops.slice(1).every((o) => o === "2=0,0=1"), "answering lets a fight interrupt the call, as the game's calls do, and hanging up puts the 6 m rule back", ops.join(" | "));
  const ids = new Set(nodes.map((n) => n.nodeId.id)), goesTo = nodes.flatMap((n) => (n.outputSockets ?? []).flatMap((o) => o.destinations.map((d) => d.nodeId.id)));
  check(ids.size === nodes.length && goesTo.every((i) => ids.has(i)) && nodes.every((n) => n.$type === "scnStartNode" || goesTo.includes(n.nodeId.id)), "every step of the call is reached, and leads to one that exists");
  const alone = core.cr2wJson((await core.writeScene(s, { name: "x", items: [{ kind: "line", speaker: "V", text: "Hm." }] }, inst)).root).Data.RootChunk;
  check(alone.actors.length === 0 && alone.playerActors[0].actorId.id === 0 && alone.interruptionScenarios.length === 1 && alone.exitPoints.length === 1, "a scene with V alone is as before");
  check((await core.writeScene(s, spec, inst)).problems.some((p) => /phone call with judy, who is not one of the game's contacts/.test(p)), "a caller who is no contact is a problem that says where to find them");
  const phase = core.cr2wJson((await core.writePhase(s, core.layout(s), inst, () => undefined, () => judy)).root);
  check(/questPhoneMuted_ConditionType/.test(JSON.stringify(phase)) && /"seconds":60/.test(JSON.stringify(phase)) && ["rejected", "Holocall INT", "Holocall RET"].every((n) => JSON.stringify(phase).includes(`"${n}"`)), "the phase rings again after 60 s when muted or rejected, and hangs up and calls back around a fight");
}

// Copy Scene: what a game scene brings along, the story's words for a copy, and how the quest plays it.
{
  const named = (v) => ({ $value: v });
  const actor = (name, plan, params) => ({ actorName: name, acquisitionPlan: plan, actorId: { id: 0 }, ...params });
  const quest = (id, q, to) => ({ $type: "scnQuestNode", nodeId: { id }, questNode: { HandleId: `q${id}`, Data: q }, outputSockets: [{ stamp: { name: 0, ordinal: 0 }, destinations: [{ nodeId: { id: to } }] }] });
  const setVar = (id, fact, to) => quest(id, { $type: "questFactsDBManagerNodeDefinition", type: { HandleId: `t${id}`, Data: { $type: "questSetVar_NodeType", factName: fact, value: 1, setExactValue: 1 } } }, to);
  const scene = (extra = {}, graph = []) => ({
    actors: [], playerActors: [{ actorId: { id: 1 }, playerName: "Player" }], entryPoints: [{ name: named("Start 0"), nodeId: { id: 1 } }, { name: named("late"), nodeId: { id: 1 } }], exitPoints: [{ name: named("End 0"), nodeId: { id: 9 } }, { name: named("call_rejected"), nodeId: { id: 8 } }],
    interruptionScenarios: [{ name: named("Default"), playingLinesBehavior: "Default" }], screenplayStore: { lines: [], options: [] }, locStore: {},
    sceneGraph: { HandleId: "g", Data: { graph: [{ $type: "scnStartNode", nodeId: { id: 1 }, outputSockets: [] }, ...graph] } }, ...extra,
  });
  const from = "base\\quest\\minor_quests\\mq1\\scenes\\mq1_talk.scene";
  const alone = core.readCopiedScene(from, scene());
  check(alone.entries.join() === "Start 0,late" && alone.exits.join() === "End 0,call_rejected" && core.copyPlace(alone) === "around_player" && !core.leftovers(alone).length && !core.rejectedExits(alone).length, "a scene with V alone copies clean, around V");
  const phone = core.readCopiedScene(from, scene({ actors: [actor("Kirk", "spawnSet", { spawnSetParams: { reference: named("#kirk_holo") } })], interruptionScenarios: [{ name: named("Holocall"), playingLinesBehavior: "Holocall" }] }, [setVar(2, "holo_kirk_calls_v_start_activate", 3), setVar(3, "mq1_refused", 9)]));
  check(phone.caller === "kirk" && phone.callScenarios.join() === "Holocall" && phone.sets.join() === "mq1_refused" && core.copyPlace(phone) === "around_player" && core.rejectedExits(phone).join() === "call_rejected", "a copied call keeps its caller; the phone's own switches are not leftovers", JSON.stringify(phone.sets));
  const peopled = { ...core.readCopiedScene(from, scene({ actors: [actor("Barman", "community", { communityParams: { reference: named("#bar_com") } }), actor("Guard", "spawnDespawn", {})] })), place: "#mq1_sm_bar" };
  const left = core.leftovers(peopled);
  check(peopled.people.map((p) => p.how).join() === "quest,scene,player" && core.copyPlace(peopled) === "#mq1_sm_bar" && left.filter((l) => l.serious).length === 2 && /Barman \(#bar_com\) is put there by the old quest/.test(left[0].text) && !core.leftovers(peopled, "V").some((l) => /plays at/.test(l.text)), "people and places of the old quest are said to be missing, and at: V moves the scene", left.map((l) => l.text).join(" | "));
  const played = core.scenePlayedAt({ a: { $type: "questSceneNodeDefinition", sceneFile: { DepotPath: named(from.toUpperCase()) }, sceneLocation: { type: "NodeRef", nodeRef: named("#mq1_sm_bar") }, sockets: [{ HandleId: "1", Data: { type: "Input", name: named("Prefetch"), connections: [1] } }, { HandleId: "2", Data: { type: "Input", name: named("late"), connections: [1] } }] } }, from);
  check(played.place === "#mq1_sm_bar" && played.entry === "late", "where and by which way in the game's quest plays it");

  const story = `quest: C\nid: c\nauthor: me\nbeats:\n  one:\n    objective: One\n    steps: [ done ] # end\n  two:\n    objective: Two\n    steps: [ failed ]\n`;
  let t = core.addStep(core.addCopy(story, "talk", from), "one", { scene: "talk" });
  check(/steps: \[ \{ scene: talk \}, done \] # end/.test(t) && core.readStory(t).story.scenes.get("talk").copy === from, "a copy goes in the story, with a step before the beat's ending", t);
  t = core.setExit(t, "talk", "call_rejected", "two");
  const spec = core.readStory(t).story.scenes.get("talk");
  check(spec.exits.get("call_rejected") === "two" && core.sceneGoes(spec).join() === "two" && !/exits/.test(core.setExit(t, "talk", "call_rejected")), "a way out goes to a beat, and back to going on", t);
  const says = (extra) => core.readStory(t.replace(/(copy: .*)/, `$1\n    ${extra}`)).problems.map((p) => p.message).join(" ");
  check(/at is V/.test(says("at: somewhere")) && /Unknown key "lines"/.test(says("lines: []")) && !says("at: V") && /names a game scene by its path/.test(core.readStory(t.replace(from, "mod\\x.scene")).problems[0]?.message ?? "") && /not one of the beats/.test(core.readStory(t.replace("call_rejected: two", "call_rejected: nine")).problems[0]?.message ?? ""), "a copy's mistakes are named");
  check(core.copyName(from, []) === "mq1_talk" && core.copyName(from, ["mq1_talk"]) === "mq1_talk_2" && core.copyName("base\\8ug.scene", []) === "scene_8ug", "a copy is named after its file");

  const inst = new core.Instances(async (type) => ({ $type: type }));
  const nodesOf = async (text, info) => {
    const s = core.readStory(text).story;
    const p = core.cr2wJson((await core.writePhase(s, core.layout(s), inst, () => undefined, undefined, { talk: info })).root);
    const q = core.readQuestFile(p), list = core.steps(q.graph, q.handles);
    return { text: core.questMarkdown("p", q), scene: list.find((x) => x.scene), list };
  };
  const a = await nodesOf(t, phone);
  const goesTo = (r, socket) => r.list.find((x) => x.id === r.scene.next.find((n) => n.socket === socket)?.node)?.text ?? "nowhere";
  check(/becomes succeeded/.test(goesTo(a, "End 0")) && /becomes succeeded/.test(goesTo(a, "call_rejected")) && /If phone muted/.test(a.text) && /end_activate to 1/.test(goesTo(a, "Holocall INT")), "the quest goes on from each way out, and hangs a copied call up around a fight", a.scene.next.map((n) => `${n.socket}>${n.node}`).join());
  const again = await nodesOf(core.setExit(t, "talk", "call_rejected"), phone);
  check(/Wait until 1 minute|Wait until 60 seconds/.test(goesTo(again, "call_rejected")), "a rejected copied call rings again when the story sends it nowhere", goesTo(again, "call_rejected"));
  const plain = await nodesOf(core.setExit(t, "talk", "call_rejected"), alone);
  check(goesTo(plain, "End 0") === goesTo(plain, "call_rejected") && !/muted/.test(plain.text), "both ways out of a scene that is no call go on with the beat");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edgequest-copied-"));
  try {
    const file = path.join(dir, "c.quest.yaml");
    const unread = core.boardModel(t, file).beats.one.scenes[0].copy;
    fs.mkdirSync(path.join(dir, ".edgequest"));
    fs.writeFileSync(path.join(dir, ".edgequest", "c.copies.json"), JSON.stringify({ version: 1, key: "k", scenes: { talk: phone } }));
    const m = core.boardModel(t, file), copy = m.beats.one.scenes[0].copy;
    check(!unread.read && unread.exits.map((e) => e.name).join() === "call_rejected" && copy.read && copy.exits.map((e) => `${e.name}:${e.beat ?? ""}:${e.again ?? ""}`).join() === "End 0::,call_rejected:two:true" && m.board.arrows.some((x) => x.to === "two" && x.choice === "exit call_rejected") && m.checklist.some((i) => /copied scene talk/.test(i.do)),
      "the Storyboard shows a copy's ways out and arrows, and the checklist asks to look it over", JSON.stringify(m.checklist));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Search and Filter in the views: what a filter keeps, and what the view's header and an empty view say.
{
  const w = core.filterWords("  Q105  Judy ");
  check(w.join() === "q105,judy" && core.matchesFilter("base\\quest\\main_quests\\part1\\q105\\scenes\\q105_04a_judy_holocall.scene", w) && !core.matchesFilter("base\\quest\\q105\\x.scene", w) && core.matchesFilter("anything", []),
    "a filter needs every word, in any order and any case, and no words keep everything");
  const both = core.viewState({ filter: "judy", search: "pyramid song", shown: 0, searchHits: 4 }), none = core.viewState({ search: "nothing like it", shown: 0, searchHits: 0 }), plain = core.viewState({ shown: 10 });
  check(both.description === "search · filter" && /^Search: "pyramid song" · Filter: "judy"\. Nothing/.test(both.message) && /filter "judy"/.test(both.empty) && /the search found/.test(both.empty) && /search for "nothing like it" found nothing/.test(none.empty) && !plain.description && !plain.empty,
    "the header shows the search and the filter, and an empty view says which emptied it", JSON.stringify([both, none]));
}

// EDGEkit's header book is only in the copy packaged for EDGEkit (tools/package-extension.mjs): VS Code reports the
// proposed menu as an error, and the Marketplace refuses enabledApiProposals.
{
  const manifest = JSON.parse(fs.readFileSync(path.join(here, "..", "package.json"), "utf8"));
  check(!manifest.contributes.menus["viewContainer/title"] && !manifest.enabledApiProposals && manifest.contributes.commands.some((c) => c.command === "edgequest.openWiki"),
    "the source has no viewContainer/title and no enabledApiProposals, and keeps the Open the EDGEquest Wiki command");
}

// The Project view: what a project holds for EDGEquest.
const proj = fs.mkdtempSync(path.join(os.tmpdir(), "edgequest-unit-"));
try {
  check(core.storyFilesIn(proj).length === 0 && core.madeFilesOf(path.join(proj, "a.quest.yaml"), "a").length === 0, "an empty folder has no story files and no made files");
  check(core.storyFilesIn(path.join(proj, "missing")).length === 0, "a folder that is not there has no story files");
  fs.writeFileSync(path.join(proj, "test.cpmodproj"), "<Project />");
  fs.writeFileSync(path.join(proj, "b_quest.quest.yaml"), "quest: B\n");
  fs.writeFileSync(path.join(proj, "a_quest.Quest.YAML"), "quest: A\n");
  fs.writeFileSync(path.join(proj, "notes.yaml"), "x: 1\n");
  fs.mkdirSync(path.join(proj, "source", "archive", "mod", "me", "b_quest"), { recursive: true });
  fs.writeFileSync(path.join(proj, "source", "archive", "mod", "me", "b_quest", "inner.quest.yaml"), "quest: C\n");
  const stories = core.storyFilesIn(proj).map((f) => path.basename(f));
  check(core.isProject(proj) && stories.join() === "a_quest.Quest.YAML,b_quest.quest.yaml", "story files are the *.quest.yaml at the project's top, any case, sorted; others and deeper ones are left out", stories.join());

  const story = path.join(proj, "b_quest.quest.yaml");
  const phase = path.join("source", "archive", "mod", "me", "b_quest", "b_quest.questphase");
  const scene = path.join("source", "archive", "mod", "me", "b_quest", "arrival.scene");
  const gone = path.join("source", "archive", "mod", "me", "b_quest", "gone.journal");
  fs.writeFileSync(path.join(proj, phase), "");
  fs.writeFileSync(path.join(proj, scene), "");
  fs.mkdirSync(path.join(proj, ".edgequest"));
  fs.writeFileSync(path.join(proj, ".edgequest", "b_quest.made.json"), JSON.stringify({ files: { [phase]: "h1", [scene]: "h2", [gone]: "h3" } }));
  const made = core.madeFilesOf(story, "b_quest").map((f) => path.relative(proj, f));
  check(made.length === 2 && made.includes(phase) && made.includes(scene), "made files come from the project's record, full paths in the project", made.join(", "));
  check(!made.includes(gone), "a made file the record names but deleted from disk drops out");
  fs.writeFileSync(path.join(proj, ".edgequest", "b_quest.made.json"), "{ not json");
  check(core.madeFilesOf(story, "b_quest").length === 0, "a broken record gives no made files, without an error");
} finally {
  fs.rmSync(proj, { recursive: true, force: true });
}

// The story file, its checklist, the Storyboard's model and edits, and choice kinds: the New Quest template as
// making it leaves it (voice ids given, the checklist written), with no game files made. Moved here from
// npm run smoke on 2026-12-07, so they run without the game.
{
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), "edgequest-unit-story-"));
  try {
    fs.writeFileSync(path.join(proj, "smoke.cpmodproj"), "<CP77Mod><Name>smoke</Name></CP77Mod>");
    const storyFile = path.join(proj, "smoke_test.quest.yaml");
    const ids = core.assignVoiceIds(core.storyTemplate({ title: "Smoke Test", id: "smoke_test", author: "edgequest" }));
    const storyNow = core.syncChecklist(ids.text, core.findStandIns(core.readStory(ids.text).story, undefined, undefined, proj)).text;
    fs.writeFileSync(storyFile, storyNow);
    check(ids.added === 1 && /found: voice\/arrival/.test(storyNow) && /^# EDGEquest story file/.test(storyNow), "the template as making leaves it: a voice id, the checklist written, comments kept");
    const names = [["{mq000_tr_vs_apartment}", "0"], ["{a_}_003", "0"], ["{a_}_003", core.fnv1a64("$/x/p/a__003")], ["trigger", "0"]].map(([n, h]) => core.triggerNames(n, "$/x/#p", h));
    check(JSON.stringify(names) === JSON.stringify([["#mq000_tr_vs_apartment"], ["#a_003", "#a__003"], ["#a__003"], []]), "a trigger node's NodeRef names come from its debugName, the node's hash settling a doubled _", JSON.stringify(names));
    // A hand-written item, a ticked one, a written description, a scene gone: the list follows.
    const edited = fs.readFileSync(storyFile, "utf8").replace(/^description: .*$/m, "description: A real one.").replace(/^todo:\n/m, "todo:\n  - Decide what the reward is\n  - do: Name the bar\n    done: true\n");
    const synced = core.syncChecklist(edited, [{ found: "description", do: "x", settled: true }, { found: "voice/other", do: "Voice the 2 lines in the scene other.", tool: "EDGEwave", settled: false }]);
    check(synced.items.map((i) => `${i.found ?? i.do}${i.done ? "+" : ""}`).join() === "Decide what the reward is,Name the bar+,description+,voice/other", "the checklist keeps hand-written items, ticks settled ones and drops what is gone",
      synced.items.map((i) => `${i.found ?? i.do}${i.done ? " (done)" : ""}`).join(", "));
    // A story from before beats (a steps: list) still reads, a beat per objective; go: and next: are checked.
    const old = core.readStory("quest: Old\nid: old\nauthor: me\nsteps:\n  - objective: One\n  - wait: 1\n  - objective: Two\n  - done\n");
    check(old.story?.beats.map((b) => `${b.name}>${b.next ?? "end"}`).join() === "01>02,02>end", "a story with a steps: list reads as beats, one per objective", old.problems.map((p) => p.message).join("; ") || old.story.beats.map((b) => b.name).join());
    const bad = core.readStory("quest: Bad\nid: bad\nauthor: me\nbeats:\n  a:\n    objective: A\n    steps: [ { scene: s } ]\n    next: nowhere\nscenes:\n  s:\n    - go: b\n    - V: Too late.\n");
    check(bad.problems.length === 3 && bad.problems.every((p) => p.line), "a go: to no beat, a go: not last, and a next: to no beat are named with their lines", bad.problems.map((p) => `${p.line}: ${p.message}`).join(" | "));
    // The Storyboard: its model of the template, and its edits, each a change to the story file's text.
    const m = core.boardModel(storyNow, storyFile);
    const p = m.board.pos;
    const opts = m.beats.arrive.scenes[0].rows.filter((r) => r.kind === "option").map((r) => `${r.text}>${r.go}`).join();
    check(p.look.x === p.leave.x && p.look.x > p.arrive.x && p.look.y !== p.leave.y && opts === "Look around>look,Leave>leave" && m.checklist.length === 3,
      "the Storyboard lays out the template: the start, then its two endings side by side; each option says where it goes", `${opts}; arrive ${p.arrive.x}, look ${p.look.x},${p.look.y}, leave ${p.leave.x},${p.leave.y}`);
    let t = core.addBeat(storyNow, "Celebrate the find", "look");
    const added = t.name;
    t = core.setChoiceGo(t.text, ["scenes", "arrival", 1, "choice", "Leave"], added);
    t = core.renameObjective(t, added, "Celebrate");
    t = core.setLineVoice(t, ["scenes", "arrival", 1, "choice", "Leave", 0], { direction: "Flat, already walking away.", say: "" });
    t = core.setTodoDone(t, 0, true);
    const edited2 = core.readStory(t);
    const b2 = edited2.story && core.storyboard(edited2.story);
    const leaveLine = edited2.story?.scenes.get("arrival").items[1].options[1].then[0];
    check(added === "celebrate_the_find" && !!b2 && b2.arrows.some((a) => a.to === added && a.choice === "Leave") && edited2.story.beats.map((b) => b.name).join() === "arrive,look,celebrate_the_find,leave" &&
      leaveLine.voice?.direction === "Flat, already walking away." && edited2.story.todo[0].done && /^# EDGEquest story file/.test(t),
      "Storyboard edits: add a beat, send a choice to it, rename it, say how a line is spoken, tick an item; comments kept", edited2.problems.map((x) => x.message).join("; ") || b2.arrows.map((a) => `${a.from}>${a.to}`).join());
    const gone = core.readStory(core.deleteBeat(t, added));
    check(gone.problems.length === 1 && /go: "celebrate_the_find" is not one of the beats/.test(gone.problems[0].message), "deleting a beat a choice goes to leaves one problem naming it", gone.problems.map((x) => x.message).join("; "));
    // What assistants edit with (quest_edit): an option found by its text, any value set by its path.
    const s0 = core.readStory(storyNow).story;
    const opt = core.optionPath(s0, "arrival", "Leave");
    const set = core.readStory(core.setPath(storyNow, ["beats", "leave", "steps"], [{ wait: 1 }, "failed"])).story;
    check(JSON.stringify(opt) === '["scenes","arrival",1,"choice","Leave"]' && set?.beats.find((b) => b.name === "leave").steps.map((x) => x.kind).join() === "wait,failed",
      "an option is found by its text, and any value can be set by its path", JSON.stringify(opt));
    // Editing a scene and a beat's steps on the beat page: a new line goes before an option's go:, a go: never
    // moves, an option is added, renamed, moved and (not the last) deleted, a line's words change and keep
    // its voice, a new scene is played by a new step.
    const leave = ["scenes", "arrival", 1, "choice", "Leave"];
    let e = core.insertItem(storyNow, leave, 99, { V: "One more thing." });
    let refused = "";
    try { core.moveItem(e, leave, 1, 2); } catch (x) { refused = x.message; }
    e = core.addOption(e, ["scenes", "arrival", 1, "choice"], "Wait");
    e = core.renameOption(e, ["scenes", "arrival", 1, "choice"], "Wait", "Wait here");
    e = core.moveOption(e, ["scenes", "arrival", 1, "choice"], "Wait here", -2);
    e = core.setLine(e, ["scenes", "arrival", 0], { text: "Here it is, then." });
    e = core.insertItem(core.addScene(e, "later"), ["beats", "look", "steps"], 1, { scene: "later" });
    let lastOne = "";
    try { core.removeOption(core.removeOption(core.removeOption(e, ["scenes", "arrival", 1, "choice"], "Wait here"), ["scenes", "arrival", 1, "choice"], "Leave"), ["scenes", "arrival", 1, "choice"], "Look around"); } catch (x) { lastOne = x.message; }
    const es = core.readStory(e);
    const choiceNow = es.story?.scenes.get("arrival").items[1];
    const leaveNow = choiceNow?.options.find((o) => o.text === "Leave").then.map((x) => x.kind).join();
    const firstLine = es.story?.scenes.get("arrival").items[0];
    check(!es.problems.length && leaveNow === "line,line,go" && /stays last/.test(refused) && choiceNow.options.map((o) => o.text).join() === "Wait here,Look around,Leave" &&
      firstLine.text === "Here it is, then." && firstLine.voice?.say && es.story.beats.find((b) => b.name === "look").steps.map((x) => x.kind).join() === "wait,scene,done" && /at least one option/.test(lastOne),
      "beat page edits: lines and choices added, moved and deleted around a go:, options added, renamed and moved, a new scene played", es.problems.map((x) => x.message).join("; ") || `${leaveNow}; ${choiceNow?.options.map((o) => o.text)}`);
    // What follows a beat: a beat added at the end is not followed onto (the last beat gets next: none), and
    // Then sets another beat, the next in the list, nothing, or an ending. A choice's beats sit together, in
    // its order, centred on the beat they come from.
    const branch = "quest: Branch\nid: branch\nauthor: me\nbeats:\n  a: { objective: A, steps: [ { scene: s } ] }\n  b: { objective: B, steps: [] }\nscenes:\n  s:\n    - choice: { One: [ { go: b } ], Two: [ { V: Hm. } ] }\n";
    const withC = core.addBeat(branch, "C").text;
    const arrowsOf = (text) => core.storyboard(core.readStory(text).story).arrows.map((a) => `${a.from}>${a.to}${a.choice ? `:${a.choice}` : ""}`).join();
    const thenC = core.setThen(withC, "b", "c"), thenDone = core.setThen(thenC, "b", "done"), thenFollow = core.setThen(thenDone, "b", "follow");
    const sent = core.setChoiceGo(withC, ["scenes", "s", 0, "choice", "Two"], "c");
    const bp = core.boardModel(sent, storyFile).board.pos;
    check(arrowsOf(withC) === "a>b:One,a>b" && /next: none/.test(withC) && arrowsOf(thenC) === "a>b:One,a>b,b>c" && /- done|\[\s*done\s*\]/.test(thenDone) && !/next:/.test(thenDone) &&
      arrowsOf(thenFollow) === "a>b:One,a>b,b>c" && !/next:|done/.test(thenFollow.split("scenes:")[0].split("b:")[1]) && bp.b.y < bp.c.y && bp.a.y === (bp.b.y + bp.c.y) / 2 && bp.b.x === bp.c.x,
      "a beat added at the end is not followed onto; Then sets another beat, an ending or the next in the list; a choice's beats sit together beside it",
      `${arrowsOf(withC)} | ${arrowsOf(thenC)} | ${arrowsOf(thenFollow)} | a ${bp.a.y}, b ${bp.b.y}, c ${bp.c.y}`);
    // The graph study (2026-12-26): a block's ports are its ways out, each with what the beat page's pickers edit.
    const sentBoard = core.boardModel(sent, storyFile).board;
    const portsOf = (b) => sentBoard.outs[b].map((o) => `${o.kind}:${o.label}>${o.to ?? "-"}`).join();
    // b got next: none when c was added, so its port is not wired; a has a "to do" badge row under its words.
    check(portsOf("a") === "option:One>b,option:Two>c" && portsOf("b") === "then:then>-" && portsOf("c") === "then:then>-" &&
      JSON.stringify(sentBoard.outs.a[1].option) === '["scenes","s",0,"choice","Two"]' && sentBoard.heights.a === 32 + 22 + 22 + 2 * 24 + 10,
      "the Storyboard's blocks: a port per option, then what follows unless every option leaves, each with its edit's path", `${portsOf("a")} | ${portsOf("b")} | ${portsOf("c")} | ${sentBoard.heights.a}`);
    // Blocks moved by hand keep their places in the project's .edgequest/<id>.board.json; Layout forgets them.
    const laidC = core.boardModel(sent, storyFile).board.pos.c;
    core.placeBlock(proj, "branch", "b", { x: 640.4, y: 96 });
    core.placeBlock(proj, "branch", "gone", { x: 1, y: 1 });
    const placed = core.boardModel(sent, storyFile).board.pos;
    const kept = JSON.parse(fs.readFileSync(core.boardPlacesFile(proj, "branch"), "utf8"));
    core.forgetBoardPlaces(proj, "branch");
    const forgot = core.boardModel(sent, storyFile).board.pos;
    check(placed.b.x === 640 && placed.b.y === 96 && placed.c.x === laidC.x && !placed.gone && kept.format === 1 && kept.places.b.x === 640 &&
      !fs.existsSync(core.boardPlacesFile(proj, "branch")) && forgot.b.x !== 640,
      "a block moved by hand keeps its place in the project, a beat that is gone is passed over, Layout forgets them", JSON.stringify({ placed: placed.b, kept }));
    const conv = core.readStory(core.convertToBeats("quest: Old\nid: old\nauthor: me\nsteps:\n  - objective: One   # first\n  - wait: 1\n  - objective: Two\n  - done\n"));
    check(conv.story?.beats.map((b) => `${b.name}:${b.steps.length}`).join() === "01:1,02:1", "Convert to beats turns a steps: list into beats", conv.problems.map((x) => x.message).join("; "));
    const kindProblems = core.readStory("quest: K\nid: k\nauthor: me\nbeats:\n  a: { objective: A, steps: [ { scene: s } ] }\nscenes:\n  s:\n    - choice:\n        One: { lifepath: corpo, pay: 5 }\n        Two: { check: { luck: hard } }\n        Three: { main: maybe, colour: red }\n").problems.map((x) => x.message);
    check(kindProblems.length === 4 && /more than one of lifepath/.test(kindProblems.join()) && /attributes: body/i.test(kindProblems.join()) && /main is yes/.test(kindProblems.join()) && /Unknown key "colour"/.test(kindProblems.join()),
      "an option with two kinds, an unknown attribute, a bad main: and an unknown key are named", kindProblems.join(" | "));
    const allLocked = core.readStory("quest: K\nid: k\nauthor: me\nbeats:\n  a: { objective: A, steps: [ { scene: s } ] }\nscenes:\n  s:\n    - choice:\n        One: { lifepath: corpo }\n        Two: { pay: 5 }\n").problems.map((x) => x.message).join();
    check(/Leave at least one option open/.test(allLocked), "a choice whose every option has a lifepath, check or payment is named", allLocked);
    // setOption: an option becomes a map with its items under then:, edits and voice paths follow, and with
    // nothing left it is a plain list again.
    let k = core.setOption(storyNow, leave, { lifepath: "nomad" });
    k = core.setOption(k, leave, { check: { attribute: "cool", difficulty: "easy" } });
    k = core.setOption(k, leave, { main: false });
    k = core.insertItem(k, [...leave, "then"], 0, { V: "Not today." });
    k = core.setChoiceGo(k, leave, "look");
    const ks = core.readStory(k).story;
    const kLeave = ks?.scenes.get("arrival").items[1].options[1];
    const kLine = ks && core.storyLines(ks).find((l) => l.text === "Not today.");
    const back = core.setOption(core.setOption(k, leave, { condition: null }), leave, { main: null });
    check(kLeave?.check?.attribute === "cool" && !kLeave.lifepath && kLeave.main === false && kLeave.then.map((x) => x.kind).join() === "line,line,go" && JSON.stringify(kLine?.path) === JSON.stringify([...leave, "then", 0]) &&
      /Leave:\n\s+check:[^\n]*\n\s+main: no\n\s+then:/.test(k) && core.readStory(back).story?.scenes.get("arrival").items[1].options[1].map === undefined,
      "setOption writes an option's kind before then:, edits and voice paths follow then:, and an option with no kind left is a plain list again", k.split("Leave:")[1]?.slice(0, 160));
    const every = core.assignVoiceIds(storyNow, true);
    const after = core.readStory(every.text).story;
    check(every.added === 2 && core.storyLines(after).every((l) => l.voice?.id), "preparing for voicing gives every line a voice id, and nothing else", `${every.added} added`);
    // A line whose voice id changed takes its old take back when the words are the same (#7, EQ20).
    {
      const vp = fs.mkdtempSync(path.join(os.tmpdir(), "edgequest-take-"));
      try {
        const lines = core.storyLines(after), old = lines.map((l) => l.voice.id);
        const rec = { edgewave: "voice", quest: after.id, lines: {} };
        for (const [i, l] of lines.entries()) {
          const f = `source/raw/edgewave/voice/${after.id}/take${i}.wav`;
          fs.mkdirSync(path.dirname(path.join(vp, f)), { recursive: true });
          fs.writeFileSync(path.join(vp, f), "x");
          const [e] = core.edgewaveLines([l]);
          rec.lines[l.id] = { scene: l.scene, speaker: l.speaker, text: e.text, say: e.say, direction: e.direction, female: f, made: "2026-11-06T10:00:00Z" };
        }
        const ids = (t) => core.storyLines(core.readStory(t).story).map((l) => l.voice?.id);
        const take = (t, r = rec) => core.takeBackTakes(t, core.readStory(t).story, r, vp);
        check(take(every.text).lines.length === 0 && take(every.text).text === every.text, "lines that have their takes are left alone");
        let lost = every.text;
        old.forEach((id, i) => { lost = lost.replace(`id: ${id}`, `id: zz${i}q`); });
        const t0 = Date.now(), back = take(lost), took = Date.now() - t0;
        check(ids(lost).join() !== old.join() && ids(back.text).join() === old.join() && back.text === every.text && took < 3000, "lines whose voice id changed get their old ids back, so their takes, and the file is as it was", `${back.lines.length} of ${old.length}, ${took} ms`);
        const gone = take(storyNow.replace(/\n\s+id: \w+(?=\r?\n)/, "").replace(/\n\s+voice: ?(?=\r?\n\s+-)/, ""));
        check(gone.lines.length >= 1 && gone.lines.every((l) => old.includes(l.voice.id)), "a line whose voice id is gone takes its old take back too", `${gone.lines.length}`);
        const other = core.storyLines(core.readStory(lost).story)[0];
        const reworded = core.setLine(lost, other.path, { text: "Quite other words." });
        check(!take(reworded).lines.some((l) => l.text === "Quite other words."), "a line with other words does not take a take");
        const tagged = core.setLineVoice(lost, other.path, { say: `[softly] ${core.subtitleText(other.text)}` });
        const tb = take(tagged), tl = core.storyLines(core.readStory(tb.text).story)[0];
        check(tl.voice.id === old[0] && core.takeStatus(tl, rec) === "stale", "a delivery tag added since: the take comes back as stale, not lost");
        const newer = core.lineKey(after, lines[0].scene, "", "nnnn");
        const two = { ...rec, lines: { ...rec.lines, [newer]: { ...rec.lines[lines[0].id], made: "2026-11-07T10:00:00Z" } } };
        check(ids(take(lost, two).text)[0] === "nnnn", "of two old takes with the same words the newest comes back");
        const tagNewer = { ...rec, lines: { ...rec.lines, [newer]: { ...rec.lines[lines[0].id], say: `[loudly] ${core.subtitleText(lines[0].text)}`, made: "2026-11-07T10:00:00Z" } } };
        check(ids(take(lost, tagNewer).text)[0] === old[0], "a take of the line exactly as it is comes back before a newer one with other tags");
        fs.rmSync(path.join(vp, "source"), { recursive: true });
        check(take(lost).lines.length === 0 && take(lost, undefined).lines.length === 0, "a take whose files are gone, or no record at all, changes nothing");
      } finally {
        fs.rmSync(vp, { recursive: true, force: true });
      }
    }
    // A sound in a scene is not a line: Generate on such a scene left the file unreadable in 0.1.0.
    const withSound = core.insertItem(core.insertItem(storyNow, leave, 0, { sound: "edgewave_test" }), ["scenes", "arrival"], 1, { sound: "sa_airdrop_package_land" });
    const voiced = core.assignVoiceIds(withSound, true);
    const voicedRead = core.readStory(voiced.text);
    const soundHasVoice = /sound: \w+\r?\n\s+voice:/;
    check(voiced.added === every.added && !soundHasVoice.test(voiced.text) && !voicedRead.problems.length && core.storyLines(voicedRead.story).length === core.storyLines(after).length,
      "preparing for voicing leaves a scene's sounds alone, inside a choice too", voiced.text);
    const damaged = withSound.replace(/^(\s*)- sound: sa_airdrop_package_land\r?$/m, "$1- sound: sa_airdrop_package_land\n$1  voice:\n$1    id: abcd");
    const repaired = core.assignVoiceIds(damaged, true);
    const byHand = damaged.replace("id: abcd", "id: abcd\n        direction: Loud");
    check(soundHasVoice.test(damaged) && !soundHasVoice.test(repaired.text) && repaired.added === every.added + 1 && core.readStory(damaged).problems.some((x) => /sound: item is not spoken/.test(x.message)) && core.assignVoiceIds(byHand, true).text.includes("direction: Loud"),
      "a sound 0.1.0 gave a voice id is named and repaired, and words written by hand are kept", repaired.text);
  } finally {
    fs.rmSync(proj, { recursive: true, force: true });
  }
}

// The view's contribution follows the EDGE Project view convention.
const pkg = JSON.parse(fs.readFileSync(path.join(here, "..", "package.json"), "utf8"));
const views = pkg.contributes.views.edgequest;
check(views[0]?.id === "edgequest.project" && views[0]?.name === "Project", "the side bar's first view is Project (edgequest.project)", views.map((v) => v.id).join(", "));
check(!JSON.stringify(pkg).includes("projectQuests"), "nothing names the old view id");
const welcome = pkg.contributes.viewsWelcome.filter((w) => w.view === "edgequest.project");
check(welcome.some((w) => /noProject/.test(w.when)) && welcome.some((w) => /empty/.test(w.when) && /\.quest\.yaml/.test(w.contents) && /\.edgequest/.test(w.contents)),
  "the view says when no project is open, and where it looks when the project has nothing");
const title = pkg.contributes.menus["view/title"].filter((m) => m.when === "view == edgequest.project").map((m) => m.command);
check(title.includes("edgequest.refreshProjects"), "the view has Refresh in its title", title.join(", "));
const rows = pkg.contributes.menus["view/item/context"].filter((m) => m.when.startsWith("view == edgequest.project"));
const on = (cmd, item, group) => rows.some((m) => m.command === cmd && (m.when.includes(`viewItem == ${item}`) || (m.when.includes("viewItem =~") && m.when.includes(item))) && (!group || (m.group ?? "").startsWith(group)));
check(on("edgequest.make", "story", "inline") && on("edgequest.reveal", "story") && on("edgequest.copyPath", "story"), "a quest row: Make inline; Reveal in File Explorer and Copy Path on right-click");
check(on("edgequest.reveal", "madeFile", "inline") && on("edgequest.copyPath", "madeFile"), "a made-file row: Reveal inline; Copy Path on right-click");
const cmd = (id) => pkg.contributes.commands.find((c) => c.command === id);
check(cmd("edgequest.reveal")?.icon === "$(folder-opened)" && cmd("edgequest.reveal")?.title === "Reveal in File Explorer" && cmd("edgequest.copyPath")?.title === "Copy Path", "Reveal and Copy Path have the convention's titles and icon");
const hidden = pkg.contributes.menus.commandPalette.filter((m) => m.when === "false").map((m) => m.command);
check(["edgequest.reveal", "edgequest.copyPath", "edgequest.openMadeFile"].every((c) => hidden.includes(c)), "row-only commands are kept out of the command palette");
const shown = pkg.contributes.commands.filter((c) => !hidden.includes(c.command)).map((c) => `${c.category}: ${c.title}`);
check(shown.length === new Set(shown).size, "no two commands in the palette have the same name", shown.filter((t, i) => shown.indexOf(t) !== i).join(", "));
const tree = fs.readFileSync(path.join(here, "..", "src", "projectTree.ts"), "utf8");
check(/madeWatchGlob = "source\/\{archive,resources\}\/\*\*"/.test(tree) && /madeWatchGlob\), false, true, false\)/.test(tree), "the view watches where made files go for files coming and going, not their changes");

// Speaking scenes (#12): the rules from REDnode's #69, with type defaults and the game stood in for.
{
  const inst = new core.Instances(async (type) => ({ $type: type }));
  const H = (id, Data) => ({ HandleId: String(id), Data });
  const meeting = {
    actors: [
      { actorName: "Aaron", actorId: { id: 0 }, lipsyncAnimSet: { id: 4294967295 }, bodyCinematicAnimSets: [] },
      { actorName: "Angie", actorId: { id: 1 }, specCharacterRecordId: { $value: "Character.mq306_angie" }, voicetagId: { id: "2918415133783777280" }, lipsyncAnimSet: { id: 0 }, bodyCinematicAnimSets: [{ id: 1 }] },
    ],
    resouresReferences: {
      lipsyncAnimSets: [{ asyncRefLipsyncAnimSet: { DepotPath: { $value: "ep1\\quest\\mq306\\scenes\\lipsync\\en\\mq306_04b_angie_meeting\\angelica_whelan.anims" } } }],
      cinematicAnimSets: [{ asyncAnimSet: { DepotPath: { $value: "base\\a.anims" } } }, { asyncAnimSet: { DepotPath: { $value: "base\\sit.anims" } } }],
    },
    sceneGraph: H(0, { graph: [H(1, { events: [
      H(2, { $type: "scnChangeIdleAnimEvent", performer: { id: 257 }, actorComponent: { $value: "body" } }),
      H(3, { $type: "scnChangeIdleAnimEvent", performer: { id: 257 }, actorComponent: { $value: "head" }, idleAnimName: { $value: "face_idle" } }),
    ] })] }),
  };
  const known = { "3236329426782126080": { stringId: "3236329426782126080", female: "There you are.", male: "There you are.", length: { female: 1.62, male: 1.62 } } };
  const source = { language: "en-us", exists: async (p) => /^base\\localization\\en-us\\lipsync\\/.test(p), scene: async (p) => (/mq306/.test(p) ? meeting : null), lines: async (ids) => ids.map((id) => known[id] ?? { stringId: id, female: null, male: null, length: null }) };
  const angie = { name: "Angie", tag: "rednode_s69_angie", from: { scene: "ep1\\quest\\mq306_04b_angie_meeting.scene" } };
  const spec = { path: "mod\\me\\lines\\angie_01.scene", actors: [angie], lines: [{ speaker: "Angie", stringId: "0x2CE9C077837E0000" }] };

  check(core.stringIdOf("0x2CE9C077837E0000") === "3236329426782126080" && core.stringIdOf("3236329426782126080") === "3236329426782126080" && !core.stringIdOf("abc") && !core.stringIdOf("0"),
    "a string id is read from decimal or 0x hex");
  check(core.lipClip("3236329426782126080", "f") === "f_2CE9C077837E0000", "a line's lip clip is f_/m_ and its id in 16 hex digits");
  const errs = (s) => core.speakingSceneErrors(s).join(" | ");
  check(/not one of the scene's actors/.test(errs({ ...spec, lines: [{ speaker: "Judy", stringId: "1" }] })), "a line whose speaker the scene has not got is refused");
  check(/replace a game file/.test(errs({ ...spec, path: "base\\quest\\x.scene" })) && /folder on disk/.test(errs({ ...spec, path: "C:\\x.scene" })), "a scene at a game path or a disk path is refused");
  check(/cannot be an actor's name/.test(errs({ ...spec, actors: [{ name: "V", tag: "x" }] })) && /must be one word/.test(errs({ ...spec, actors: [{ ...angie, tag: "two words" }] })), "an actor called V, or a tag of two words, is refused");
  check(/lines but no actors/.test(errs({ ...spec, actors: [] })) && errs({ ...spec, actors: [], lines: [] }) === "", "a scene with lines but no actors is refused; an empty one (a placeholder) is not");
  check(errs(spec) === "", "the spike's scene passes", errs(spec));

  const w = await core.writeSpeakingScene(spec, inst, source);
  const r = w.root;
  check(w.errors.length === 0 && r?.$type === "scnSceneResource", "the scene is written", w.errors.join(" | "));
  check(r.actors[0].actorId.id === 0 && r.playerActors[0].actorId.id === 1, "the scene's own actors are numbered from 0, V after them");
  check(r.actors.every((a) => a.acquisitionPlan === "findInWorld" && a.findActorInWorldParams.actorRef.type === "Tag" && a.findActorInWorldParams.actorRef.names[0].$value === "rednode_s69_angie") && !JSON.stringify(r).includes("spawnDespawn"),
    "each actor is found in the world by their tag; the scene spawns no one");
  check(r.actors[0].voicetagId.id === "2918415133783777280" && r.actors[0].specCharacterRecordId.$value === "Character.mq306_angie", "the actor's record and voice tag are copied from the game scene");
  check(r.resouresReferences.lipsyncAnimSets.length === 1 && r.resouresReferences.lipsyncAnimSets[0].asyncRefLipsyncAnimSet.DepotPath.$value === "base\\localization\\en-us\\lipsync\\ep1\\quest\\mq306\\scenes\\mq306_04b_angie_meeting\\angelica_whelan.anims" && r.actors[0].lipsyncAnimSet.id === 0,
    "the speaker's lip sync set is listed in the scene");
  check(r.resouresReferences.cinematicAnimSets.length === 1 && r.actors[0].bodyCinematicAnimSets[0].id === 0, "her cinematic sets are copied");
  const section = r.sceneGraph.data.graph.map((h) => h.data).find((n) => n.$type === "scnSectionNode");
  const events = section.events.map((h) => h.data);
  check(events.length === 2 && events.some((e) => e.$type === "scnChangeIdleAnimEvent" && e.actorComponent?.$value === "head" && e.performer.id === 1 && e.startTime === 0) && !events.some((e) => e.actorComponent?.$value === "body"),
    "a facial idle on the head from the start, and no body idle (the workspot keeps the body)");
  const line = r.screenplayStore.lines[0];
  const ev = events.find((e) => e.$type === "scnDialogLineEvent");
  check(line.speaker.id === 0 && line.addressee.id === 1 && line.locstringId.ruid === "3236329426782126080" && line.femaleLipsyncAnimationName.$value === "f_2CE9C077837E0000",
    "the line is hers, to V, by its string id, with its lip clip names");
  check(ev.startTime === 1000 && ev.duration === 1920 && section.sectionDuration.stu === 1000 + 1620 + 3000 && w.lines[0].registered && w.lines[0].text === "There you are.",
    "the line is timed by its voice, the scene holds 3 s after it, and its words come from the subtitles");
  check(r.debugSymbols.performersDebugSymbols.map((p) => p.performerId.id).join() === "1,257", "the performers are her (1) and V (257)");

  const byTag = await core.writeSpeakingScene({ ...spec, actors: [{ name: "Woman", tag: "x", voiceTag: "2918415133783777280", from: { scene: angie.from.scene } }], lines: [{ speaker: "Woman", stringId: "0x2CE9C077837E0000" }] }, inst, source);
  const byFromTag = await core.writeSpeakingScene({ ...spec, actors: [{ name: "Woman", tag: "x", from: { scene: angie.from.scene, voiceTag: "1" } }], lines: [{ speaker: "Woman", stringId: "0x2CE9C077837E0000" }] }, inst, source);
  check(byTag.root?.actors[0].specCharacterRecordId.$value === "Character.mq306_angie" && byTag.root.actors[0].actorName === "Woman" && byFromTag.errors.some((e) => /no actor with the voice tag 1/.test(e)),
    "from finds the game scene's actor by voice tag when no actor name is given", byTag.errors.concat(byFromTag.errors).join(" | "));
  const empty = await core.writeSpeakingScene({ path: "mod\\me\\slots\\unused_3.scene", actors: [], lines: [], holdMs: 500 }, inst, source);
  const emptySection = empty.root?.sceneGraph.data.graph.map((h) => h.data).find((n) => n.$type === "scnSectionNode");
  check(empty.root && empty.root.actors.length === 0 && empty.root.playerActors[0].actorId.id === 0 && emptySection.events.length === 0 && emptySection.sectionDuration.stu === 500 && empty.warnings.some((w) => /placeholder/.test(w)),
    "a placeholder scene with no actors and no lines: V alone, no event, ended after holdMs, with a warning", empty.errors.join(" | "));

  const noSet = await core.writeSpeakingScene({ ...spec, actors: [{ name: "Angie", tag: "x" }] }, inst, source);
  check(!noSet.root && noSet.errors.some((e) => /no lip sync set/.test(e)), "a speaker with no lip sync set is refused");
  const quiet = await core.writeSpeakingScene({ ...spec, lines: [{ speaker: "V", stringId: "42" }] }, inst, source);
  check(!quiet.root && quiet.errors.some((e) => /give ms/.test(e)), "a line with no voice to time it by needs ms");
  const own = await core.writeSpeakingScene({ ...spec, lines: [{ speaker: "V", stringId: "42", ms: 2000, at: 500 }] }, inst, source);
  check(own.root && own.warnings.some((e) => /plays only the speaker's name/.test(e)) && own.root.screenplayStore.lines[0].speaker.id === 1 && own.root.screenplayStore.lines[0].addressee.id === 0,
    "V's own unregistered line is written with a warning, spoken by V to the first actor");
  const made = await core.writeSpeakingScene({ ...spec, actors: [{ name: "Angie", tag: "x", lipsync: "mod\\me\\judy.anims" }] }, inst, source);
  check(made.root && made.warnings.some((e) => /facial idle/.test(e)) && made.root.resouresReferences.lipsyncAnimSets[0].asyncRefLipsyncAnimSet.DepotPath.$value === "mod\\me\\judy.anims",
    "a made lip sync set can be given without from, with a warning for the missing facial idle");
  const blind = await core.writeSpeakingScene({ ...spec, lines: [{ speaker: "Angie", stringId: "0x2CE9C077837E0000", ms: 1600 }] }, inst, { ...source, lines: async () => { throw new Error("no loc.lines"); } });
  check(blind.root && blind.warnings.some((w) => /could not be looked up in the game \(no loc\.lines\)/.test(w)) && !blind.warnings.some((w) => /no subtitle entry/.test(w)),
    "when the lines cannot be looked up, the warning says so and does not call a game line unregistered (EDGEweb, 2026-12-13)", blind.warnings.join(" | "));
  const blindNoMs = await core.writeSpeakingScene(spec, inst, { ...source, lines: async () => { throw new Error("x"); } });
  check(!blindNoMs.root && blindNoMs.errors.some((e) => /could not be looked up to time it by; give ms/.test(e)), "with no lookup and no ms, the line is refused for that reason");

  // REDcode's running bridge, used through SharedBridge: every wrapper goes through its request (EDGEweb's finding
  // of 2026-12-13: REDcode's own client has no locLines).
  const calls = [];
  const redcodeLike = { running: true, request: async (method, params) => { calls.push([method, params]); return method === "loc.lines" ? [{ stringId: "1" }] : {}; } };
  const shared = new core.SharedBridge(redcodeLike);
  const got = await shared.locLines(["1"], "en-us");
  shared.stop();
  check(shared.running && got[0].stringId === "1" && calls[0][0] === "loc.lines" && calls[0][1].stringIds[0] === "1" && calls[0][1].language === "en-us",
    "SharedBridge sends locLines through the other tool's request and never stops its bridge", JSON.stringify(calls));
  redcodeLike.running = false;
  check(!shared.running, "SharedBridge is running only while the other tool's bridge is");

  const phase =await core.writeScenePhase([{ scene: spec.path, fact: "me_angie_01" }, { scene: "mod\\me\\lines\\b.scene", fact: "me_b" }], inst);
  const nodes = phase.graph.data.nodes.map((h) => h.data);
  const sets = nodes.filter((n) => n.$type === "questFactsDBManagerNodeDefinition").map((n) => `${n.type.data.factName}=${n.type.data.value}`);
  check(sets.join() === "me_angie_01=0,me_angie_01_done=1,me_b=0,me_b_done=1", "per slot: the fact set back to 0, then <fact>_done set to 1", sets.join());
  const sock = (n, name) => n.sockets.find((s) => s.data.name.$value === name);
  const done = nodes.find((n) => n.type?.data?.factName === "me_angie_01_done");
  const wait = nodes.find((n) => n.$type === "questPauseConditionNodeDefinition");
  const scene = nodes.find((n) => n.$type === "questSceneNodeDefinition");
  check(sock(done, "Out").data.connections[0].data.destination === sock(wait, "In") && sock(scene, "end").data.connections[0].data.destination === sock(done, "In"),
    "after the scene ends, <fact>_done is set, then the slot waits for its fact again");
  check(/phases:\n {4}- path: mod\\me\\lines\.questphase\n {6}parent: cyberpunk2077\.quest/.test(core.scenePhaseXl("mod/me/lines.questphase")), "the .xl adds the phase under the game's root quest");
  check(/Two slots/.test(core.scenePhaseErrors({ path: "mod\\me\\p.questphase", slots: [{ scene: "mod\\a.scene", fact: "f" }, { scene: "mod\\b.scene", fact: "F" }] }).join()), "two slots on one fact are refused");

  const out = fs.mkdtempSync(path.join(os.tmpdir(), "edgequest-speaking-"));
  try {
    const written = [];
    const bridge = { fromJson: async (file) => { written.push(file); fs.writeFileSync(file, ""); return {}; } };
    const bad = await core.writeSpeakingFiles(bridge, { outDir: out, scenes: [spec, { ...spec, path: "mod\\me\\b.scene", lines: [{ speaker: "Judy", stringId: "1" }] }] }, inst, source);
    check(bad.errors.length === 1 && bad.files.length === 0 && written.length === 0, "one scene that breaks a rule stops every file being written");
    const xl = path.join(out, "packed", "me.archive.xl");
    const ok = await core.writeSpeakingFiles(bridge, { outDir: out, scenes: [spec], phase: { path: "mod\\me\\lines.questphase", slots: [{ scene: spec.path, fact: "me_angie_01" }] }, xl }, inst, source);
    check(ok.errors.length === 0 && fs.existsSync(path.join(out, "mod", "me", "lines", "angie_01.scene")) && fs.existsSync(path.join(out, "mod", "me", "lines.questphase")) && /lines\.questphase/.test(fs.readFileSync(xl, "utf8")),
      "the scene and phase are written under outDir at their game paths, and the .xl where asked", ok.errors.join(" | "));
    const slot = (n) => ({ path: `mod\\me\\slots\\slot_0${n}.scene`, actors: [], lines: [] });
    const slots = await core.writeSpeakingFiles(bridge, { outDir: out, scenes: [spec, slot(2), slot(3), slot(4)] }, inst, source);
    const notes = slots.warnings.filter((w) => /plays nothing/.test(w));
    check(slots.errors.length === 0 && notes.length === 1 && /^3 scenes have no lines \(mod\\me\\slots\\slot_02\.scene to mod\\me\\slots\\slot_04\.scene\)/.test(notes[0]),
      "many placeholder scenes give one warning, naming the first and last (EDGEweb, 2026-12-13)", notes.join(" | "));
    const one = await core.writeSpeakingFiles(bridge, { outDir: out, scenes: [slot(5)] }, inst, source);
    check(one.warnings.length === 1 && /slot_05\.scene" has no lines: it plays nothing for 3000 ms/.test(one.warnings[0]), "one placeholder keeps its own warning", one.warnings.join(" | "));
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
}

// Folded stays folded (the EDGE rule of 2026-12-25, core/openRows.ts): a folder folded by hand under a filter stays
// folded through new words and after Clear; one the filter opened by itself goes back to how the modder had it.
{
  const rows = new core.OpenRows();
  rows.note("a", true); // opened by hand, nothing narrowing
  rows.narrow(true); // a filter comes on
  const firstWords = [rows.isOpenNarrowed("a", true), rows.isOpenNarrowed("b", true)];
  rows.note("a", false); // folded under the filter
  rows.narrow(true); // new words
  const newWords = [rows.isOpenNarrowed("a", true), rows.isOpenNarrowed("b", true)];
  rows.narrow(false); // Clear
  const cleared = [rows.isOpen("a"), rows.isOpen("b")];
  rows.narrow(true); // a new filter after the Clear
  const again = rows.isOpenNarrowed("a", true);
  check(JSON.stringify([firstWords, newWords, cleared, again]) === JSON.stringify([[true, true], [false, true], [false, false], true]),
    "a folder folded under a filter stays folded through new words and Clear, until a new filter finds something in it", JSON.stringify([firstWords, newWords, cleared, again]));
}

// The EDGE Library for quests (2026-12-26): a quest item read from the shared root, taken into a project with
// the came-from note other tools' entries share, "newer in the Library" after a change, and Add to Library
// waiting on the `quest` kind (EDGEbuilder #20). All in a scratch folder, with EDGE_LIBRARY_CONFIG.
{
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "edgequest-library-"));
  const keptConfig = process.env.EDGE_LIBRARY_CONFIG;
  process.env.EDGE_LIBRARY_CONFIG = path.join(scratch, "library.json");
  try {
    fs.writeFileSync(process.env.EDGE_LIBRARY_CONFIG, JSON.stringify({ root: "", other: "kept" }));
    const root = core.setLibraryRoot(path.join(scratch, "EDGE Library"));
    const config = JSON.parse(fs.readFileSync(process.env.EDGE_LIBRARY_CONFIG, "utf8"));
    // An item as the shared rules have it, written by hand while Add to Library waits on the kind.
    const story = "quest: Lost Shard\nid: eq_lost\nauthor: me\nbeats:\n  a: { objective: A, steps: [ done ] }\n";
    const itemDir = path.join(root, "Quests", "Templates", "lost_shard.quest.asset");
    fs.mkdirSync(path.join(itemDir, "source", "raw", "edgewave", "voice", "eq_lost"), { recursive: true });
    fs.writeFileSync(path.join(itemDir, "eq_lost.quest.yaml"), story);
    fs.writeFileSync(path.join(itemDir, "source", "raw", "edgewave", "voice", "eq_lost", "voice.json"), "{}");
    fs.writeFileSync(path.join(itemDir, "asset.json"), JSON.stringify({ format: 1, id: "abc123", name: "Lost Shard", kind: "quest", main: "eq_lost.quest.yaml", version: 2, quest: "eq_lost" }));
    fs.mkdirSync(path.join(root, "Props", "drum.prop.asset"), { recursive: true }); // another tool's: passed over
    const quests = core.libraryQuests(root);
    check(config.other === "kept" && core.libraryRoot() === root && quests.length === 1 && quests[0].place === "Quests/Templates" && quests[0].asset.version === 2 && core.libraryFolders(root).join() === "Props,Quests,Quests/Templates",
      "the Library's quests are read from the shared root, other tools' items and the file's other fields left alone", JSON.stringify(quests.map((q) => q.place)));
    // Into a project: the story file at its top, the takes beside, the note beside another tool's entry.
    const proj = path.join(scratch, "proj");
    fs.mkdirSync(path.join(proj, "source"), { recursive: true });
    fs.writeFileSync(path.join(proj, "source", "library.json"), JSON.stringify({ format: 1, items: [{ id: "x", kind: "prop", by: "edgefab", files: ["source/archive/a.ent"] }] }));
    const files = core.addQuestToProject(root, quests[0], proj);
    const note = JSON.parse(fs.readFileSync(path.join(proj, "source", "library.json"), "utf8"));
    let there = "";
    try { core.addQuestToProject(root, quests[0], proj); } catch (e) { there = e instanceof core.QuestThereError ? "there" : String(e); }
    const storyInProject = path.join(proj, "eq_lost.quest.yaml");
    const ours = note.items.find((i) => i.by === "edgequest");
    check(files.length === 2 && fs.existsSync(storyInProject) && fs.existsSync(path.join(proj, "source", "raw", "edgewave", "voice", "eq_lost", "voice.json")) &&
      note.items.length === 2 && ours.kind === "quest" && ours.id === "abc123" && ours.version === 2 && ours.path === "Quests/Templates/lost_shard.quest.asset" && ours.files[0] === "eq_lost.quest.yaml" && there === "there",
      "Add to Project copies the story file and its takes, notes them in source/library.json beside other tools' entries, and asks before replacing", JSON.stringify(note));
    // A change saved in the Library raises its version: the project's quest is then newer in the Library.
    const before = core.newerInLibrary(proj, storyInProject, core.libraryQuests(root));
    core.raiseVersion(quests[0]);
    const after = core.newerInLibrary(proj, storyInProject, core.libraryQuests(root));
    core.addQuestToProject(root, core.libraryQuests(root)[0], proj, true);
    const taken = core.newerInLibrary(proj, storyInProject, core.libraryQuests(root));
    const found = core.itemOfFile(path.join(itemDir, "eq_lost.quest.yaml"), root);
    check(!before && after?.item.asset.version === 3 && after.had === 2 && !taken && found?.asset.id === "abc123" && !core.itemOfFile(storyInProject, root),
      "a Library quest changed since is newer in the Library, and refreshing takes it; a story file is known as the Library's copy", JSON.stringify({ after: after?.item.asset.version, had: after?.had }));
    let waits = "";
    try { core.addQuestToLibrary(root, storyInProject, "Quests"); } catch (e) { waits = String(e); }
    check(core.QuestKindAgreed || /EDGEbuilder \(#20\)/.test(waits), "Add to Library waits on the Library's quest kind (EDGEbuilder #20)", waits);
  } finally {
    if (keptConfig === undefined) delete process.env.EDGE_LIBRARY_CONFIG; else process.env.EDGE_LIBRARY_CONFIG = keptConfig;
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

// Show in Sector View: a trigger area's shape as game 2.5 keeps it, the sector chosen, and the overlay. The numbers
// are V's apartment area (#mq000_tr_vs_apartment) and the sectors around it, read from the game on 2026-12-30.
{
  const buffer = "BgAAAIj6qsC0bRnBALyuvQAAgD8AkqhAALsZwQC8rr0AAIA/AHuoQAAtvcAAvK69AACAP2xZEkFYcLzAALyuvQAAgD+AJhBBgFICQQC8rr0AAIA/ALqJwADW3EAAvK69AACAPyCIakA=";
  const square = [{ X: -1, Y: -1, Z: 0 }, { X: 1, Y: -1, Z: 0 }, { X: 1, Y: 1, Z: 0 }, { X: -1, Y: 1, Z: 0 }];
  const local = core.readOutline({ $type: "AreaShapeOutline", buffer, height: 2, points: square });
  check(local?.points.length === 6 && Math.abs(local.height - 3.66) < 0.01 && Math.abs(local.points[0][0] + 5.34) < 0.01, "a trigger area's shape is read from its outline's buffer, not the default points", JSON.stringify(local?.points[0]));
  check(core.readOutline({ points: square, height: 3 })?.points.length === 4 && core.readOutline({ points: square, height: 3 }).height === 3, "without a buffer, the outline's points and height");
  check(core.readOutline({ points: square, height: 2, buffer: "" }) === undefined && core.placeItems([{ id: "p", name: "p", beats: [], area: { ref: "#a", at: [0, 0, 0] } }]).length === 0, "the class's default square with no buffer is no shape: nothing is made up, and no volume is drawn");
  const transform = { orientation: { i: 0, j: 0, k: 0.999048233, r: 0.0436200127 }, position: { X: -1379.27002, Y: 1268.98694, Z: 122.66494 } };
  const world = core.toWorld(local.points, transform, { X: 1, Y: 1, Z: 1 });
  const near = (a, b) => a.every((n, k) => Math.abs(n - b[k]) < 0.05);
  check(near(world[0], [-1373.11, 1278.07, 122.58]), "its corners turned by the node's orientation and moved to its place", JSON.stringify(world[0]));
  const at = [-1379.27, 1268.99, 122.66];
  const sector = (kind, grid, level) => ({ path: `base\\worlds\\03_night_city\\_compiled\\default\\${kind}_${grid.join("_")}_${level}.streamingsector`, kind, grid, level });
  const found = [sector("exterior", [-9, 7, 1], 0), sector("exterior", [-22, 19, 1], 0), sector("interior", [-44, 39, 2], 0), sector("interior", [-44, 39, 3], 0), sector("interior", [-22, 19, 1], 1), sector("exterior", [-11, 9, 0], 1)];
  check(core.chooseSector(found, at)?.path.endsWith("interior_-44_39_3_0.streamingsector"), "the sector opened: the interior one whose 32 m cell holds the place");
  check(core.chooseSector(found.filter((s) => s.kind === "exterior"), at)?.path.endsWith("exterior_-22_19_1_0.streamingsector"), "with no interior sector there, the exterior one whose 64 m cell holds it");
  check(core.chooseSector([sector("exterior", [-9, 7, 1], 0)], at) === undefined, "a sector whose streaming box only reaches the place is not chosen");
  const story = core.readStory(core.storyTemplate({ title: "Sector Test", id: "sv_test", author: "unit" })).story;
  const marker = [...story.places.values()][0].marker, area = [...story.places.values()][0].area;
  const index = { places: { [marker]: { at: [-1376.5, 1271.2, 122.7], node: "#mq055_mp_megabuilding_apartment", offset: [0, 0, 1] } }, areas: { [area]: { at: transform.position && [-1379.27, 1268.99, 122.66], prefabs: [], sector: "base\\worlds\\03_night_city\\_compiled\\default\\quest_adca550d8d6c41f5.streamingsector", outline: world, height: 3.66 } }, journal: {} };
  const places = core.storyPlaces(story, index);
  check(places.length === 1 && places[0].marker?.at.join() === "-1376.5,1271.2,122.7" && places[0].area?.ref === area && places[0].beats.length >= 1, "a story's place: its marker where the game shows it, its area, the beats that use it", JSON.stringify(places[0]?.beats));
  const items = core.placeItems(places);
  check(items.length === 2 && items[0].kind === "point" && items[0].shape === "pin" && items[0].id === `${places[0].id}#marker` && items[1].kind === "volume" && items[1].outline.length === 6 && items[1].height === 3.66 && items.every((i) => i.colour === "#fcee0a"), "the overlay: a yellow pin for the marker, a volume for the area");
  check(core.placeOfItem(items[1].id)?.place === places[0].id && core.placeOfItem(items[1].id)?.part === "area" && core.placeOfItem("nothing") === undefined, "a picked item names its place");
  check(core.placesInSector(places, found[3].path).length === 1 && core.placesInSector(places, found[0].path).length === 0 && core.placesInSector(places, "base\\x\\quest_1.streamingsector").length === 0, "a place is drawn in a sector the modder opens only when its cell holds it");
  const game = core.gamePlaces([marker, "quests/none"], [area, "#unknown"], { ...index, journal: { [marker]: { text: "Go home" } } });
  check(game.length === 2 && game[0].id === `pin:${marker}` && game[0].name === "Go home" && game[1].id === `area:${area}` && core.placeItems(game).length === 2, "a game quest's places: its map pins and trigger areas the index knows");
}

// Sounds that wait for their thing (design, agreed 2026-12-31): a sound on a thing waits until it has loaded, on a
// branch of its own, and the beat goes on from the step before.
{
  const inst = new core.Instances(async (type) => ({ $type: type }));
  const text = 'quest: Sound Test\nid: snd_test\nauthor: unit\ntype: side\nbeats:\n  start:\n    objective: Listen\n    steps:\n      - set: before\n      - sound: sa_airdrop_package_land\n        on: "#q001_v_radio"\n      - set: after\n      - sound: sa_airdrop_package_land\n      - done\n';
  const read = core.readStory(text);
  const stepsOf = async (opts) => {
    const s = read.story;
    const q = core.readQuestFile(core.cr2wJson((await core.writePhase(s, core.layout(s), inst, () => undefined, undefined, {}, opts)).root));
    return core.steps(q.graph, q.handles);
  };
  const list = await stepsOf({ loadedTicks: 0 });
  const by = (re) => list.find((x) => re.test(x.text));
  const next = (st) => st.next.map((n) => list.find((x) => x.id === n.node)?.text ?? "?");
  const before = by(/before to 1/), loaded = by(/#q001_v_radio has loaded/), onRadio = by(/Play sound sa_airdrop_package_land on #q001_v_radio/), onV = by(/Play sound sa_airdrop_package_land on V/);
  check(read.problems.length === 0 && !!before && !!loaded && !!onRadio && !!onV, "a sound on a thing is made with a wait until the thing has loaded", JSON.stringify(read.problems));
  check(next(before).some((t) => /has loaded/.test(t)) && next(before).some((t) => /after to 1/.test(t)), "the step before leads both to the wait and to the next step: the beat goes on", next(before).join(" | "));
  check(next(loaded).length === 1 && /on #q001_v_radio/.test(next(loaded)[0]) && onRadio.next.length === 0, "the wait leads to the sound, and the branch ends there", `${next(loaded).join()} / ${onRadio.next.length}`);
  check(!list.some((x) => /has loaded/.test(x.text) && next(x).some((t) => /on V/.test(t))), "a sound on V does not wait");
  const probe = await stepsOf({});
  const pl = probe.find((x) => /has loaded/.test(x.text));
  const after = pl && probe.find((x) => x.id === pl.next[0]?.node);
  check(/10 frames pass/.test(after?.text ?? "") && /on #q001_v_radio/.test(probe.find((x) => x.id === after?.next[0]?.node)?.text ?? ""), "by default, 10 frames between the load and the sound (frames do not pass while the game is loading: EDGEweb's probe)", after?.text);
}

// Stop REDbridge (#14): the answer to REDcode's request, with stand-in clients and a scratch state folder.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edgequest-free-"));
  try {
    const ask = (id, at = new Date().toISOString()) => {
      fs.mkdirSync(path.join(dir, "free", id), { recursive: true });
      fs.writeFileSync(path.join(dir, "free-request.json"), JSON.stringify({ id, at, pid: 1 }));
    };
    const client = (result, pid = 4711) => ({ pid, asked: [], free(q) { this.asked.push(q); return result; } });
    const answerOf = (id, pid = 4711) => { try { return JSON.parse(fs.readFileSync(path.join(dir, "free", id, `${pid}.json`), "utf8")); } catch { return undefined; } };
    const seen = { id: "" };
    const idle = client("freed");
    ask("12-1");
    const a = core.answerFreeRequest(idle, "MyMod", seen, dir);
    check(a?.result === "freed" && idle.asked[0] === 5000 && JSON.stringify(answerOf("12-1")) === JSON.stringify({ pid: 4711, tool: "EDGEquest", where: "MyMod", result: "freed" }), "Stop REDbridge: an unused REDbridge is ended and the answer written as REDcode reads it");
    check(core.answerFreeRequest(client("freed"), "MyMod", seen, dir) === undefined, "a request already answered is left out");
    ask("12-2");
    check(core.answerFreeRequest(client("busy", 5), "assistant", seen, dir)?.result === "busy" && answerOf("12-2", 5)?.where === "assistant", "a REDbridge in use answers busy");
    ask("12-3");
    check(core.answerFreeRequest(client("off"), "x", seen, dir) === undefined && !fs.existsSync(path.join(dir, "free", "12-3", "4711.json")), "no REDbridge running: no answer");
    ask("12-4", new Date(Date.now() - 60_000).toISOString());
    check(core.answerFreeRequest(client("freed"), "x", seen, dir) === undefined, "a request older than 10 seconds is left out");
    ask("bad id!");
    check(core.answerFreeRequest(client("freed"), "x", { id: "" }, dir) === undefined, "an id with other than letters, digits, - and _ is left out");
    ask("12-5");
    check(core.answerFreeRequest(undefined, "x", { id: "" }, dir) === undefined, "with no REDbridge of its own (REDcode's shared one), EDGEquest does not answer");
    check(new core.SharedBridge({ running: true, request: async () => ({}) }).free() === "off", "REDcode's shared REDbridge is never ended by EDGEquest");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// #15: the game files EDGEquest opens, declared for REDcode's Open In... and EDGEdb (REDcode #70's edgemodders.opens).
{
  const opens = pkg.edgemodders?.opens ?? [];
  const claim = opens.find((o) => o.files);
  const commands = new Set(pkg.contributes.commands.map((c) => c.command));
  check(opens.length === 1 && claim && claim.files.ext.join() === "quest,questphase,scene" && !claim.files.also && claim.command === "edgequest.open" && commands.has(claim.command) && claim.arg === undefined && !claim.tweakdb,
    "the game quests, phases and scenes are declared for Open In..., with edgequest.open taking the game path as it is", JSON.stringify(opens));
}

// H1 Happenings, step 1: the story file reads happening: files (design, Happenings, agreed 2027-01-01).
{
  const good = 'happening: Radio static\nid: hp_radio\nauthor: unit\nstage: { area: "#mq000_tr_vs_apartment" }\nappears: { near: "#mq000_tr_in_room", time: night, after: game:q001_done, until: stop, chance: 30, called: yes }\nrepeat: { every: 12 }\nbeats:\n  arrival:\n    steps:\n      - sound: sa_airdrop_package_land\n        on: "#q001_v_radio"\n      - scene: thoughts\n      - set: heard\nscenes:\n  thoughts:\n    - V: Static again.\n';
  const r = core.readStory(good);
  const h = r.story?.happening;
  check(r.problems.length === 0 && r.story.title === "Radio static" && h?.stage.area === "#mq000_tr_vs_apartment" && h.appears.near === "#mq000_tr_in_room" && h.appears.time === "night" && h.appears.chance === 30 && h.appears.called === true && JSON.stringify(h.repeat) === '{"every":12}',
    "a happening file reads: its name, stage, appears: and repeat:", JSON.stringify(r.problems));
  check(h?.appears.after === "q001_done" && h.appears.until === "hp_radio_stop" && r.story.beats[0].steps[2].fact === "hp_radio_heard" && r.story.beats[0].objective === "" && r.story.places.size === 0,
    "its facts get the happening's prefix, game: ones stay the game's; its beats have no objective", JSON.stringify(h?.appears));
  check(JSON.stringify(core.readStory(good.replace("repeat: { every: 12 }\n", "")).story?.happening?.repeat) === '{"every":24}' && core.readStory(good.replace("repeat: { every: 12 }", "repeat: once")).story?.happening?.repeat === "once",
    "repeat: 24 game hours when not written, or once");
  const bad = (from, to, re, what) => {
    const p = core.readStory(good.replace(from, to)).problems;
    check(p.some((x) => re.test(x.message)), what, p.map((x) => x.message).join(" | ") || "no problem found");
  };
  bad('stage: { area: "#mq000_tr_vs_apartment" }\n', "", /needs its stage/, "a happening without a stage is named");
  bad('area: "#mq000_tr_vs_apartment"', "area: mq000_tr_vs_apartment", /is not a NodeRef/, "a stage area that is not a NodeRef is named");
  bad("time: night", "time: evening", /time is day/, "time: other than day or night is named");
  bad("chance: 30", "chance: 0", /chance is a whole number from 1 to 100/, "a chance of 0 is named");
  bad("chance: 30", "chance: 101", /chance is a whole number from 1 to 100/, "a chance over 100 is named");
  bad("called: yes", "called: maybe", /called is yes or no/, "called: other than yes or no is named");
  bad("repeat: { every: 12 }", "repeat: always", /repeat is once/, "repeat: other than once or every is named");
  bad("author: unit\n", "author: unit\nplaces:\n  home:\n    marker: x\n", /A happening has no places/, "places in a happening are named");
  bad("      - scene: thoughts\n", "      - scene: thoughts\n      - done\n", /has no done/, "done in a happening is named");
  bad("    steps:\n", "    steps:\n      - arrive: home\n", /no arrive/, "arrive in a happening is named");
  bad("  arrival:\n", "  arrival:\n    objective: Listen\n", /no objective and no marker/, "an objective in a happening's beat is named");
  bad("happening: Radio static\n", "happening: Radio static\nquest: Also a quest\n", /not both/, "a file with both quest: and happening: is named");
  bad("author: unit\n", "author: unit\ntype: side\n", /Unknown key "type"/, "type: in a happening is an unknown key");
  check(core.readStory(good.replace("happening: Radio static", "happening: Radio static\nappears_typo: 1")).problems.some((x) => /Unknown key "appears_typo"\. Keys: happening, id, author, description, stage, appears, repeat, beats, scenes, todo/.test(x.message)), "a happening's unknown key names its keys");

  // Step 2: the phase, a loop with no journal, read back in words.
  const inst = new core.Instances(async (type) => ({ $type: type }));
  const phaseOf = async (text) => {
    const s = core.readStory(text).story;
    const q = core.readQuestFile(core.cr2wJson((await core.writePhase(s, core.layout(s), inst, () => undefined, undefined, {}, { loadedTicks: 0, areaPrefabs: (a) => (a === "#mq000_tr_vs_apartment" ? ["#mq000_pr_apartment"] : []) })).root));
    return { list: core.steps(q.graph, q.handles), md: core.questMarkdown("p", q, 400), prefabs: JSON.stringify(q) };
  };
  const ph = await phaseOf(good);
  const find = (re) => ph.list.find((x) => re.test(x.text));
  const after = (st, socket) => ph.list.find((x) => x.id === st?.next.find((n) => !socket || n.socket === socket)?.node);
  const appear = find(/^Wait until \(V is outside #mq000_tr_vs_apartment and V is inside #mq000_tr_in_room and the time is between 22:01 and 06:01 and fact q001_done > 0 and fact hp_radio_start > 0\)/);
  const stop = find(/^If fact hp_radio_stop > 0/);
  const arrive = find(/^Wait until V is inside #mq000_tr_vs_apartment/);
  const draw = ph.list.find((x) => x.kind === "flow" && x.next.length === 2 && x.next.some((n) => n.socket === "Out2"));
  check(!/Journal/.test(ph.md) && !!stop && !!appear && !!arrive && !!draw, "a happening's phase: no journal; until:, everything appears: asks at once, V's arrival and the chance", ph.md.split("\n").filter((l) => /\*\*\d+\*\*/.test(l)).slice(0, 12).join(" / "));
  check(/arrive|Wait until V is inside/.test(after(appear)?.text ?? "") && after(arrive)?.id === draw?.id && /Wait until V is outside #mq000_tr_vs_apartment/.test(after(draw, "Out2")?.text ?? "") && /Set fact hp_radio_start to 0/.test(after(draw, "Out1")?.text ?? ""),
    "the chance is drawn as V arrives: one way starts it (the start fact back to 0), the other waits until V has left", `${after(draw, "Out1")?.text} | ${after(draw, "Out2")?.text}`);
  const wait12 = find(/12 hours of game time pass/);
  check(!!wait12 && /Wait until V is outside #mq000_tr_vs_apartment/.test(after(wait12)?.text ?? "") && /#mq000_pr_apartment/.test(ph.prefabs), "after the beats it waits 12 game hours, then until V has left, and starts again; the stage's prefab is listed", wait12?.text);
  const once = await phaseOf(good.replace("repeat: { every: 12 }", "repeat: once").replace(/appears: .*\n/, ""));
  check(!once.list.some((x) => /game time pass|If fact/.test(x.text)) && once.list.some((x) => /^Wait until V is outside #mq000_tr_vs_apartment/.test(x.text)) && !once.list.some((x) => x.next.some((n) => n.socket === "Out2")), "repeat: once ends after the beats; with no appears:, it waits only until V is out of the stage, with no chance to draw");

  // Step 3: happening files in a project, and their cards titled by the beat's name.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edgequest-h1-"));
  try {
    for (const f of ["b.quest.yaml", "a.happening.yaml", "notes.yaml", "c.HAPPENING.yaml"]) fs.writeFileSync(path.join(dir, f), "");
    const names = core.storyFilesIn(dir).map((f) => path.basename(f));
    check(names.join() === "a.happening.yaml,b.quest.yaml,c.HAPPENING.yaml" && core.isHappeningFile("x/a.happening.yaml") && !core.isHappeningFile("b.quest.yaml") && core.idOfStoryFile("x\\hp_radio.happening.yaml") === "hp_radio" && core.idOfStoryFile("q.quest.yaml") === "q",
      "a project's story files are its quests and its happenings; a happening's id comes from its name too", names.join());
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const cards = core.storyboard(r.story).cards;
  check(cards.length === 1 && cards[0].objective === "arrival" && !cards[0].ending, "a happening's card is titled by its beat's name, and ends no quest", JSON.stringify(cards[0]));

  // Step 4: the template, a beat added with no objective, and the stage as a happening's place.
  const tpl = core.readStory(core.happeningTemplate({ title: "Radio static", id: "hp_radio", author: "me" }));
  check(tpl.problems.length === 0 && tpl.story.happening.stage.area === "#mq000_tr_vs_apartment" && tpl.story.happening.appears.time === "night" && tpl.story.happening.appears.chance === 50 && tpl.story.beats[0].steps[0].on === "#q001_v_radio",
    "New Happening's template reads with no problems: V's apartment, at night, on a chance, the radio's sound", JSON.stringify(tpl.problems));
  const added = core.addBeat(good, "After the static");
  const addedRead = core.readStory(added.text);
  check(addedRead.problems.length === 0 && added.name === "after_the_static" && !/objective:/.test(added.text) && addedRead.story.beats.length === 2, "a beat added to a happening is named by the words and has no objective", JSON.stringify(addedRead.problems));
  const idx = { places: {}, journal: {}, areas: { "#mq000_tr_vs_apartment": { at: [-1379.27, 1268.99, 122.66], prefabs: [], outline: [[0, 0, 0], [1, 0, 0], [1, 1, 0]], height: 3 } } };
  const hp = core.storyPlaces(r.story, idx);
  // The Storyboard's header edits a happening's fields, and MCP quest_edit's setHappening: facts stay as written.
  const f0 = core.happeningFields(good);
  check(f0?.area === "#mq000_tr_vs_apartment" && f0.after === "game:q001_done" && f0.until === "stop" && f0.chance === "30" && f0.called === true && f0.repeat === "12" && f0.time === "night" && core.happeningFields("quest: x\n") === undefined,
    "a happening's fields as the file writes them, game: facts kept; none for a quest", JSON.stringify(f0));
  let ed = core.setHappening(good, "chance", 75);
  ed = core.setHappening(ed, "time", "day");
  ed = core.setHappening(ed, "repeat", "once");
  ed = core.setHappening(ed, "area", "#mq000_tr_in_room");
  const edRead = core.readStory(ed).story?.happening;
  check(edRead?.appears.chance === 75 && edRead.appears.time === "day" && edRead.repeat === "once" && edRead.stage.area === "#mq000_tr_in_room" && edRead.appears.after === "q001_done" && /after: game:q001_done/.test(ed),
    "its fields are set one at a time, and the rest stay as written", JSON.stringify(edRead?.appears));
  let cleared = good;
  for (const f of ["near", "time", "after", "until", "chance", "called"]) cleared = core.setHappening(cleared, f, f === "called" ? false : undefined);
  cleared = core.setHappening(core.setHappening(cleared, "repeat", 6), "called", true);
  const clRead = core.readStory(cleared);
  check(clRead.problems.length === 0 && /appears: \{? ?called: yes|appears:\n\s+called: yes/.test(cleared) && !/chance|near:|time:/.test(cleared) && JSON.stringify(clRead.story.happening.repeat) === '{"every":6}' && !/appears: \{\}/.test(core.setHappening(cleared, "called", false)) && !/appears/.test(core.setHappening(cleared, "called", false)),
    "emptied fields go, an appears: left empty goes too; repeat: every 6 and called: yes are written as the file reads them", cleared.split("\n").filter((l) => /appears|called|repeat/.test(l)).join(" / "));
  check(["area", "repeat"].every((f) => { try { core.setHappening(good, f, f === "area" ? "" : -1); return false; } catch (e) { return e instanceof core.StoryEditError; } }) && (() => { try { core.setHappening("quest: x\nid: x\n", "chance", 5); return false; } catch { return true; } })(),
    "an empty stage, a repeat that is not above 0 and a quest file are refused in words");
  check(JSON.stringify(core.boardModel(good, "x.happening.yaml").happening) === JSON.stringify(f0) && core.boardModel(core.storyTemplate({ title: "Q", id: "q", author: "a" }), "q.quest.yaml").happening === undefined, "the Storyboard's model carries a happening's fields, a quest's none");

  // Step 5: the checklist has no journal description for a happening.
  const noDesc = core.findStandIns(core.readStory(good.replace("author: unit\n", `author: unit\ndescription: ${core.TemplateDescription}\n`)).story).map((i) => i.found);
  check(!noDesc.includes("description") && noDesc.includes("voice/thoughts"), "a happening's checklist asks for no journal description, and still for its voices", noDesc.join());
  check(hp.length === 2 && hp[0].id === "stage" && hp[0].area?.ref === "#mq000_tr_vs_apartment" && hp[0].beats[0].objective === "arrival" && hp[1].id === "near" && !hp[1].area, "a happening's places are its stage and its near: area (Show in Sector View, quest_places)", JSON.stringify(hp.map((p) => [p.id, p.area?.ref])));
}

// Connect an Assistant: its own file, ported from EDGEfx's tests.
await (await import("./unit-connect.mjs")).connectChecks(core, check);

console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
