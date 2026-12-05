// Smoke test: EDGEquest's core against the installed game, through REDbridge. Build first (npm run build).
// Finds the game and the bridge from the VS Code settings, reads the root quest, a side quest's phase
// and one of its scenes in plain words, checks the quest index when it is built, and makes the New Quest
// template in a throwaway WolvenKit project and reads it back.
//   npm run smoke

import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
const require = createRequire(import.meta.url);
const core = require("../dist/core.js");

let failures = 0;
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? `: ${detail}` : ""}`);
  if (!ok) failures++;
};

const settings = core.vscodeUserSettings();
const game = await core.resolveGame(settings, {}, true);
check(!!game, "game folder", game ? `${game.path} (${game.from})` : "not found");
const choice = core.resolveBridge(settings);
check(!!choice, "REDbridge", choice ? `${choice.exe} (${choice.from})` : "not found");
if (!game || !choice) process.exit(1);

const bridge = new core.BridgeClient({ exe: choice.exe, gamePath: game.path, dotnetRoot: choice.dotnetRoot });
bridge.start();
try {
  let info = await bridge.info();
  if (!info.gameLoaded) info = await bridge.load(game.path);
  check(info.gameLoaded, "game loaded", `REDbridge ${info.version}, ${info.archives} archives`);

  const files = await core.listGameFiles(bridge, ".quest", ".questphase");
  check(files.length > 4000, "quest and phase files", String(files.length));

  const read = async (p) => JSON.parse((await bridge.toJson(p)).json);

  const root = core.readQuestFile(await read("base\\quest\\cyberpunk2077.quest"));
  const rootSteps = core.steps(root.graph, root.handles);
  check(rootSteps.some((s) => s.phase?.endsWith("cyberpunk2077.questphase")), "the root quest plays cyberpunk2077.questphase");

  const sq030 = core.readQuestFile(await read("base\\quest\\side_quests\\sq030\\phases\\sq030.questphase"));
  const sum = core.summarize(sq030.graph, sq030.handles);
  const all = (g) => g.nodes.reduce((a, n) => a + 1 + (n.inner ? all(n.inner) : 0), 0);
  check(all(sq030.graph) > 400, "sq030.questphase reads, inline phases included", `${all(sq030.graph)} nodes, ${sq030.graph.nodes.length} at the top`);
  check(sum.facts.length > 0 && sum.journal.length > 0 && sum.scenes.length > 0, "sq030 uses facts, journal entries and scenes", `${sum.facts.length} facts, ${sum.journal.length} journal entries, ${sum.scenes.length} scenes`);
  const md = core.questMarkdown("sq030", sq030);
  check(/Wait until|If |Set fact|Journal:/.test(md), "sq030 in plain words");
  check(!/Phase 0\b/.test(md) && !sum.phases.includes("0") && !sum.scenes.includes("0"), "inline phases do not read as a phase file \"0\"");

  // A step's path finds its node in the file's JSON, inline phases too: the quest page's raw link opens REDcode there (#2).
  const sq030Json = await read("base\\quest\\side_quests\\sq030\\phases\\sq030.questphase");
  const at = (json, p) => p.split(".").reduce((x, k) => x?.[k], json.Data.RootChunk);
  const nodeAt = (json, p) => { const x = at(json, p); return x?.Data ?? x; };
  const flat = (list) => list.flatMap((s) => [s, ...(s.inner ? flat(s.inner) : [])]);
  const sqSteps = flat(core.steps(sq030.graph, sq030.handles));
  const wrong = sqSteps.filter((s) => Number(nodeAt(sq030Json, s.path)?.id) !== s.id);
  check(sqSteps.length > 400 && !wrong.length && sqSteps.some((s) => s.path.includes("phaseGraph")), "every step's path finds its node in the file, inline phases too", wrong.slice(0, 3).map((s) => `${s.id} at ${s.path}`).join(", ") || `${sqSteps.length} steps`);
  const sceneJson = await read("base\\quest\\side_quests\\sq030\\scenes\\sq030_01_dam_meetup.scene");
  const sceneWrong = core.readScene(sceneJson).steps.filter((s) => Number(nodeAt(sceneJson, s.path)?.nodeId?.id) !== s.id);
  check(!sceneWrong.length, "every scene node's path finds it in the file", sceneWrong.slice(0, 3).map((s) => `${s.id} at ${s.path}`).join(", "));

  const scene = core.readScene(await read("base\\quest\\side_quests\\sq030\\scenes\\sq030_01_dam_meetup.scene"));
  check(scene.lines.length === 59 && scene.options.length === 13, "sq030_01_dam_meetup lines, and options in its choices", `${scene.lines.length} lines, ${scene.options.length} options`);
  check(scene.actors.some((a) => a.player), "the scene has the player");
  check(scene.lines.filter((l) => l.text).length >= 50, "scene lines have text", `${scene.lines.length - scene.missingText} of ${scene.lines.length}`);

  const idx = core.loadIndex(core.defaultCacheDir());
  if (!idx) console.log("skip quest index: not built (the extension builds it; or the MCP tool quest_index build)");
  else {
    check(await core.isIndexCurrent(idx, bridge), "quest index matches the game", `${idx.files.length} files, built ${idx.builtAt}`);
    const hits = core.findQuests(idx, "pyramid song", 10);
    check(hits.some((h) => h.file.path.includes("sq030")), "find \"pyramid song\" finds sq030", `${hits.length} hits`);
    const parents = core.usedBy(idx, "base\\quest\\side_quests\\sq030\\phases\\sq030.questphase");
    check(parents.length > 0, "sq030.questphase is played by another file", parents.map((p) => p.path).join(", "));
    const door = idx.places?.[core.DefaultPlaceMarker];
    check(Object.keys(idx.places ?? {}).length > 3000 && door?.node === "#mq055_mp_megabuilding_apartment", "the index knows the game's map markers and their world nodes",
      `${Object.keys(idx.places ?? {}).length}; V's door: ${door?.node} at ${door?.at}`);
    const home = idx.areas?.[core.DefaultPlaceArea];
    check(Object.keys(idx.areas ?? {}).length > 5000 && !!door?.area && home?.prefabs.includes("#mq000_pr_apartment"), "the index knows the game's quest trigger areas and their prefabs",
      `${Object.keys(idx.areas ?? {}).length}; V's door marker's own area: ${door?.area}; ${core.DefaultPlaceArea} in ${home?.prefabs}`);
  }
  const names = [["{mq000_tr_vs_apartment}", "0"], ["{a_}_003", "0"], ["{a_}_003", core.fnv1a64("$/x/p/a__003")], ["trigger", "0"]].map(([n, h]) => core.triggerNames(n, "$/x/#p", h));
  check(JSON.stringify(names) === JSON.stringify([["#mq000_tr_vs_apartment"], ["#a_003", "#a__003"], ["#a__003"], []]), "a trigger node's NodeRef names come from its debugName, the node's hash settling a doubled _", JSON.stringify(names));

  // Writing: the New Quest template, made in a throwaway WolvenKit project, read back.
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), "edgequest-smoke-"));
  try {
    fs.writeFileSync(path.join(proj, "smoke.cpmodproj"), "<CP77Mod><Name>smoke</Name></CP77Mod>");
    const storyFile = path.join(proj, "smoke_test.quest.yaml");
    fs.writeFileSync(storyFile, core.storyTemplate({ title: "Smoke Test", id: "smoke_test", author: "edgequest" }));
    const made = await core.makeQuest(proj, storyFile, bridge, { index: idx });
    const errors = made.findings.filter((f) => f.level !== "info");
    check(!made.problems.length && made.files.filter((f) => f.result === "written").length === 7 && !errors.length, "the template makes 7 files that pass quest_check",
      [...made.problems.map((p) => p.message), ...errors.map((f) => f.message)].join("; ") || made.files.map((f) => f.file.split("/").pop()).join(", "));
    const archive = path.join(proj, "source", "archive", "mod", "edgequest", "smoke_test");
    const phaseJson = JSON.parse((await bridge.fileToJson(path.join(archive, "smoke_test.questphase"))).json);
    const words = core.questMarkdown("smoke", core.readQuestFile(phaseJson));
    check(/Wait until V is inside #mq000_tr_vs_apartment/.test(words) && /Scene arrival/.test(words) && /quest quests\/side_quest\/smoke_test becomes succeeded/.test(words), "the made phase reads back as its steps",
      words.split("\n").find((l) => /Wait until/.test(l)) ?? "");
    check(core.worldRefs(phaseJson).prefabs.join() === "#mq000_pr_apartment", "the made phase lists the area's world prefab", core.worldRefs(phaseJson).prefabs.join());
    const journal = JSON.parse((await bridge.fileToJson(path.join(archive, "smoke_test.journal"))).json);
    check(JSON.stringify(journal).includes("#mq055_mp_megabuilding_apartment"), "the made marker stands on the game marker's world node");
    const sceneJson = JSON.parse((await bridge.fileToJson(path.join(archive, "scenes", "arrival.scene"))).json);
    const scene = core.readScene(sceneJson);
    check(scene.lines.length === 3 && scene.options.length === 2 && scene.lines.every((l) => l.text), "the made scene reads back with its lines and choice", `${scene.lines.length} lines, ${scene.options.length} options`);
    // Beats: each choice leaves the scene by its own exit, and the phase's scene node has an output for each.
    const exits = sceneJson.Data.RootChunk.exitPoints.map((x) => x.name.$value).join();
    let sceneNode;
    const find = (x) => { if (Array.isArray(x)) x.forEach(find); else if (x && typeof x === "object") { if (x.$type === "questSceneNodeDefinition") sceneNode = x; Object.values(x).forEach(find); } };
    find(phaseJson);
    const outs = (sceneNode?.sockets ?? []).map((s) => s.Data).filter((d) => d?.type === "Output").map((d) => d.name.$value).join();
    check(exits === "end,go_look,go_leave" && outs === "end,go_look,go_leave", "a choice that goes on to a beat leaves the scene by its own exit, and the phase follows it", `scene exits ${exits}; phase scene outputs ${outs}`);
    const board = core.storyboard(made.story);
    const arrows = board.arrows.map((a) => `${a.from}>${a.to}${a.choice ? `:${a.choice}` : ""}`).join();
    check(arrows === "arrive>look:Look around,arrive>leave:Leave" && board.cards.filter((c) => c.ending === "succeeded").length === 2, "the storyboard has the template's beats, its branch and its two endings", arrows);
    const store = sceneJson.Data.RootChunk.screenplayStore;
    const ids = [...store.lines.map((l) => l.itemId.id), ...store.options.map((o) => o.itemId.id)];
    check(store.lines.every((l, k) => l.itemId.id === k * 256 + 1) && store.options.every((o, k) => o.itemId.id === k * 256 + 2), "the made scene's lines and options are numbered by their place, as the game's are", ids.join(", "));
    const map = JSON.parse((await bridge.fileToJson(path.join(archive, "loc", "en-us", "subtitlemap.json"))).json).Data.RootChunk.root.Data;
    check(map.$type === "localizationPersistenceSubtitleMap" && map.entries.length === 1, "the .xl's subtitles entry is a subtitle map naming the scene's lines", map.$type);
    const listed = made.checklist.map((i) => i.found ?? i.do);
    check(made.storyUpdated && listed.join() === "description,voice-prompt/arrival,voice/arrival" && /found: voice\/arrival/.test(fs.readFileSync(storyFile, "utf8")) && /^# EDGEquest story file/.test(fs.readFileSync(storyFile, "utf8")),
      "the checklist lists the template's stand-ins and the story file keeps them, comments kept", listed.join(", "));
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
    fs.appendFileSync(path.join(archive, "smoke_test.journal"), Buffer.from([0]));
    const again = await core.makeQuest(proj, storyFile, bridge, { index: idx, noCheck: true });
    const kept = again.files.find((f) => f.file.endsWith(".journal"))?.result;
    check(kept === "kept" && again.files.filter((f) => f.result === "unchanged").length === 6, "a made file changed by hand is kept, the rest are unchanged", again.files.map((f) => f.result).join(", "));
    check(!again.storyUpdated && again.checklist.length === 3, "making again leaves the story file's checklist and voice ids as they are", `${again.checklist.length} items`);

    // Voice: the template's voice: block got an id, and its line's text id comes from it.
    const storyNow = fs.readFileSync(storyFile, "utf8");
    const vid = storyNow.match(/voice:[^\n]*\n\s+id: ([a-z0-9]+)/)?.[1];
    const first = store.lines[0].locstringId.ruid;
    check(!!vid && first === core.lineKey({ id: "smoke_test" }, "arrival", "main/0", vid) && /# how the line is spoken/.test(storyNow), "a voice: block gets an id once, and its line's id comes from it (comments kept)", `id ${vid}, line ${first}`);
    // EDGEwave's record: a take of the line as it is counts; a take of what it said before does not.
    const lines0 = core.storyLines(made.story.id === "smoke_test" ? core.readStory(storyNow).story : made.story);
    // A take plays in the game once EDGEwave's .wem step has made its .wem files (EQ10).
    const hex = BigInt(lines0[0].id).toString(16).padStart(16, "0");
    const wem = { female: `mod\\edgequest\\smoke_test\\vo\\v_smoke_test_f_${hex}.wem`, male: `mod\\edgequest\\smoke_test\\vo\\v_smoke_test_m_${hex}.wem` };
    const rec = (say, withWem) => ({ edgewave: "voice", version: 1, quest: "smoke_test", lines: { [lines0[0].id]: { scene: "arrival", speaker: "V", text: core.subtitleText(lines0[0].text), say, direction: lines0[0].voice.direction, female: "source/raw/edgewave/voice/smoke_test/f.wav", male: "source/raw/edgewave/voice/smoke_test/m.wav", ...(withWem ? { wem } : {}) } } });
    const vf = core.voiceFile(proj, "smoke_test");
    fs.mkdirSync(path.dirname(vf), { recursive: true });
    // Two takes as WAVs, 2.5 s and 2 s at 48 kHz mono 16-bit (headers only matter), and their .wem files.
    const wav = (seconds) => { const data = Math.round(seconds * 96000), b = Buffer.alloc(44); b.write("RIFF", 0, "latin1"); b.writeUInt32LE(36 + data, 4); b.write("WAVEfmt ", 8, "latin1"); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(48000, 24); b.writeUInt32LE(96000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36, "latin1"); b.writeUInt32LE(data, 40); return b; };
    fs.writeFileSync(path.join(path.dirname(vf), "f.wav"), wav(2.5));
    fs.writeFileSync(path.join(path.dirname(vf), "m.wav"), wav(2));
    fs.writeFileSync(vf, JSON.stringify(rec(lines0[0].voice.say, false)));
    const noWemOne = core.storyChecklist(storyNow, proj).items.find((i) => i.found === "voice/arrival")?.do;
    for (const w of Object.values(wem)) { const f = path.join(proj, "source", "archive", ...w.split("\\")); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, "stand-in .wem"); }
    fs.writeFileSync(vf, JSON.stringify(rec(lines0[0].voice.say, true)));
    const madeOne = core.storyChecklist(storyNow, proj).items.find((i) => i.found === "voice/arrival")?.do;
    fs.writeFileSync(vf, JSON.stringify(rec("[shouts] Here it is!", true)));
    const staleOne = core.storyChecklist(storyNow, proj).items.find((i) => i.found === "voice/arrival")?.do;
    check(/^Voice 3 of the 3 lines in the scene arrival \(1 with a take but no \.wem/.test(noWemOne ?? "") && /^Voice 2 of the 3 lines/.test(madeOne ?? "") && /1 changed since its take/.test(staleOne ?? ""),
      "the voice item counts a take once its .wem files are there, and a changed line's take as out of date", `${noWemOne} / ${madeOne} / ${staleOne}`);
    // Making with that take: a voice-over map from the line's id to its .wem files, listed in the .xl, and the
    // line lasting as long as its longer take.
    fs.writeFileSync(vf, JSON.stringify(rec(lines0[0].voice.say, true)));
    // force: an earlier check changed the journal by hand on purpose.
    const voMade = await core.makeQuest(proj, storyFile, bridge, { index: idx, noCheck: true, force: true });
    const voFile = path.join(proj, "source", "archive", "mod", "edgequest", "smoke_test", "loc", "en-us", "voiceovermap.json");
    const voJson = fs.existsSync(voFile) ? JSON.parse((await bridge.fileToJson(voFile)).json).Data.RootChunk.root.Data : undefined;
    const voEntry = voJson?.entries?.[0];
    const xlNow = fs.readFileSync(path.join(proj, "source", "resources", "smoke_test.archive.xl"), "utf8");
    const sceneNow = JSON.parse((await bridge.fileToJson(path.join(proj, "source", "archive", "mod", "edgequest", "smoke_test", "scenes", "arrival.scene"))).json);
    const lineEvents = [];
    const findEvents = (x) => { if (Array.isArray(x)) x.forEach(findEvents); else if (x && typeof x === "object") { if (x.$type === "scnDialogLineEvent") lineEvents.push(x); Object.values(x).forEach(findEvents); } };
    findEvents(sceneNow);
    const firstMs = Number(lineEvents.sort((a, b) => Number(a.startTime) - Number(b.startTime))[0]?.duration);
    const voCheck = core.checkQuestMod(core.modFromFolder(proj), bridge, idx);
    const voFindings = (await voCheck).findings.filter((f) => /vomap|voice-over/.test(f.code + f.message)).map((f) => f.message);
    check(voMade.problems.length === 0 && voJson?.$type === "locVoiceoverMap" && voJson.entries.length === 1 && String(voEntry.stringId) === lines0[0].id &&
      voEntry.femaleResPath.DepotPath.$value === wem.female && voEntry.maleResPath.DepotPath.$value === wem.male &&
      xlNow.includes(`vomaps:\n    en-us: mod\\edgequest\\smoke_test\\loc\\en-us\\voiceovermap.json`) && firstMs === 2800 && !voFindings.length,
      "a voiced line gets a voice-over map entry to its .wem files, listed in the .xl, and lasts as long as its take",
      voMade.problems.map((x) => x.message).join("; ") || `${voJson?.entries?.length} entries, first ${firstMs} ms; ${voFindings.join("; ")}`);
    // Without the take's .wem the map goes again, as a made file the story no longer makes.
    for (const w of Object.values(wem)) fs.rmSync(path.join(proj, "source", "archive", ...w.split("\\")));
    const voGone = await core.makeQuest(proj, storyFile, bridge, { index: idx, noCheck: true, force: true });
    check(!fs.existsSync(voFile) && !fs.readFileSync(path.join(proj, "source", "resources", "smoke_test.archive.xl"), "utf8").includes("vomaps"), "with no .wem left, the voice-over map and its .xl entry go", voGone.files.filter((f) => f.result === "removed").map((f) => f.file).join(", "));
    fs.writeFileSync(vf, JSON.stringify(rec("[shouts] Here it is!", false)));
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
    const conv = core.readStory(core.convertToBeats("quest: Old\nid: old\nauthor: me\nsteps:\n  - objective: One   # first\n  - wait: 1\n  - objective: Two\n  - done\n"));
    check(conv.story?.beats.map((b) => `${b.name}:${b.steps.length}`).join() === "01:1,02:1", "Convert to beats turns a steps: list into beats", conv.problems.map((x) => x.message).join("; "));
    // Music and sound: made as the game's quests post them, read back in words; a name that is neither the
    // game's nor one of the project's custom sounds gets a checklist item, which ticks once the sound exists.
    const soundFile = path.join(proj, "sound_test.quest.yaml");
    fs.writeFileSync(soundFile, "quest: Sound Test\nid: sound_test\nauthor: edgequest\nbeats:\n  a:\n    objective: Listen\n    steps:\n      - music: mus_q104_drone_flight_01_START\n      - scene: s\n      - sound: edgewave_test\n      - sound: sa_airdrop_package_land\n        on: \"#ma_hey_spr_04_speaker\"\n      - music: mus_q104_drone_flight_02_STOP\n      - done\nscenes:\n  s:\n    - V: \"[whispers] Hear that?\"\n    - sound: sa_airdrop_package_land\n    - V: There it is.\n    - sound: sa_nope_not_a_sound\n");
    const sm = await core.makeQuest(proj, soundFile, bridge, { index: idx, noCheck: true });
    const sArchive = path.join(proj, "source", "archive", "mod", "edgequest", "sound_test");
    const sWords = sm.problems.length ? "" : core.questMarkdown("sound", core.readQuestFile(JSON.parse((await bridge.fileToJson(path.join(sArchive, "sound_test.questphase"))).json)));
    const sScene = sm.problems.length ? "" : (await bridge.fileToJson(path.join(sArchive, "scenes", "s.scene"))).json;
    const audio = [...sScene.matchAll(/"audioEventName":\s*\{[^}]*"\$value":\s*"([^"]+)"/g)].map((x) => x[1]).join();
    const soundItems = sm.checklist.filter((i) => i.found?.startsWith("sound/")).map((i) => `${i.found}${i.done ? "+" : ""}`).join();
    fs.mkdirSync(path.join(proj, "source", "resources"), { recursive: true });
    fs.writeFileSync(path.join(proj, "source", "resources", "info.json"), JSON.stringify({ name: "smoke", customSounds: [{ name: "edgewave_test", type: "mod_sfx_low_occlusion", file: "edgewave_test.wav" }] }));
    const afterCustom = core.storyChecklist(fs.readFileSync(soundFile, "utf8"), proj).items.filter((i) => i.found?.startsWith("sound/")).map((i) => `${i.found}${i.done ? "+" : ""}`).join();
    // A line's delivery tags are spoken, never shown: the subtitle has the words only (EDGEquest #7).
    const sSubs = sm.problems.length ? "" : (await bridge.fileToJson(path.join(sArchive, "loc", "en-us", "subtitles", "s.json"))).json ?? "";
    const heard = [...sSubs.matchAll(/"femaleVariant":\s*"([^"]*)"/g)].map((x) => x[1]);
    check(heard.includes("Hear that?") && !heard.some((t) => t.includes("[")), "a line's [tags] are left out of its subtitle", heard.join(" | ") || "no subtitles");
    check(!sm.problems.length && /Play music mus_q104_drone_flight_01_START/.test(sWords) && /Play sound edgewave_test on V/.test(sWords) && /Play music mus_q104_drone_flight_02_STOP/.test(sWords) &&
      /Play sound sa_airdrop_package_land on #ma_hey_spr_04_speaker/.test(sWords) &&
      audio === "sa_airdrop_package_land,sa_nope_not_a_sound" && soundItems === "sound/edgewave_test,sound/sa_nope_not_a_sound" && afterCustom === "sound/edgewave_test+,sound/sa_nope_not_a_sound",
      "music and sound: phase nodes and scene events as the game's, read back in words; unknown names on the checklist until a custom sound exists",
      sm.problems.map((x) => x.message).join("; ") || `${audio} | ${soundItems} | ${afterCustom} | ${sWords.split("\n").filter((l) => /Play/.test(l)).join(" / ")}`);
    // Choice kinds: yellow worked out or as written, a lifepath, an attribute check and payments, made as the
    // game's options are and read back with their tags.
    const kindsFile = path.join(proj, "kinds_test.quest.yaml");
    fs.writeFileSync(kindsFile, "quest: Kinds\nid: kinds_test\nauthor: edgequest\nbeats:\n  a:\n    objective: Talk\n    steps: [ { scene: s } ]\n  b:\n    objective: Done\n    steps: [ done ]\nscenes:\n  s:\n    - V: Well?\n    - choice:\n        Ask: [ { V: What is it? } ]\n        Pull rank:\n          lifepath: corpo\n          then: [ { go: b } ]\n        Force it:\n          check: { body: hard }\n          main: no\n          then: [ { go: b } ]\n        Pay him:\n          pay: 500\n          then: [ { V: Here. } ]\n        Pay more:\n          pay: medium\n          main: yes\n");
    const km = await core.makeQuest(proj, kindsFile, bridge, { index: idx, noCheck: true });
    const kJson = km.problems.length ? undefined : JSON.parse((await bridge.fileToJson(path.join(proj, "source", "archive", "mod", "edgequest", "kinds_test", "scenes", "s.scene"))).json);
    const kOpts = kJson ? core.readScene(kJson).options.map((o) => `${o.text}${o.main ? "*" : ""}${o.tag ? `[${o.tag}]` : ""}${o.condition ? `(${o.condition})` : ""}`).join() : "";
    const kFlags = kJson ? kJson.Data.RootChunk.sceneGraph.Data.graph.map((n) => n.Data).find((d) => d.$type === "scnChoiceNode").options.map((o) => o.type.properties).join() : "";
    check(kOpts === "Ask,Pull rank*[Corpo],Force it[Body, hard],Pay him[Pay 500],Pay more*[Pay, medium]" && kFlags === "0,257,256,768,769",
      "choice kinds: yellow worked out or as written, a lifepath hidden from others, a check and payments, read back as the game tags them", km.problems.map((x) => x.message).join("; ") || `${kOpts} | flags ${kFlags}`);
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
} catch (e) {
  check(false, "smoke test", e instanceof Error ? e.message : String(e));
} finally {
  bridge.stop();
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
