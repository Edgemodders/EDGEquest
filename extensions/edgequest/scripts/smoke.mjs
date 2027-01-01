// Smoke test: EDGEquest's core against the installed game, through REDbridge. Build first (npm run build).
// Finds the game and the bridge from the VS Code settings, reads the root quest, a side quest's phase
// and one of its scenes in plain words, checks the quest index when it is built, and makes the New Quest
// template in a throwaway WolvenKit project and reads it back. The checks that need no game (the story file,
// its checklist and edits, the Storyboard's model, the Project view) are in npm run unit.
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
  const contactsDir = fs.mkdtempSync(path.join(os.tmpdir(), "edgequest-contacts-"));
  try {
    const contacts = await core.gameContacts(bridge, contactsDir);
    const c = (id) => contacts.find((x) => x.id === id);
    check(contacts.length > 55 && c("judy")?.node === "#judy_holo" && c("reggie")?.rejectable && c("reed")?.rejectable === false && core.loadContacts(contactsDir)?.contacts.length === contacts.length, "who can call V, from the game", `${contacts.length} contacts`);
    fs.writeFileSync(path.join(contactsDir, "t.cpmodproj"), "<Project />");
    const file = path.join(contactsDir, "a_call.quest.yaml");
    fs.writeFileSync(file, "quest: A Call\nid: a_call\nauthor: test\nbeats:\n  one:\n    objective: Answer\n    steps: [ { scene: hello }, done ]\n  two:\n    objective: Elsewhere\n    steps: [ failed ]\nscenes:\n  hello:\n    call: judy\n    retry: 30\n    lines:\n      - judy: Hey V.\n      - choice:\n          Hi.: [ { judy: Good. } ]\n          Bye.: [ { V: Bye. }, { go: two } ]\n");
    const made = await core.makeQuest(contactsDir, file, bridge, { cacheDir: contactsDir });
    const back = async (f) => JSON.parse((await bridge.fileToJson(path.join(contactsDir, "source", "archive", "mod", "test", "a_call", f))).json);
    const scene = core.sceneMarkdown("hello", core.readScene(await back("scenes/hello.scene"))), phase = core.questMarkdown("a_call", core.readQuestFile(await back("a_call.questphase")));
    check(!made.problems.length && !made.findings.some((f) => f.level !== "info") && /judy \(to Player\): Hey V\./.test(scene) && /Player \(to judy\): Bye\./.test(scene) && /rejected \(7\)/.test(scene) && (scene.match(/end_done > 0/g) ?? []).length === 2,
      "a phone call is made and reads back: it rings, V can reject it, and each way out hangs up", made.problems.concat(made.findings.filter((f) => f.level !== "info")).map((x) => x.message).join(" | "));
    // Copy Scene: a game call and a scene with V alone, copied as they are.
    const all = await core.listGameFiles(bridge, ".scene"), find = (n) => all.find((p) => p.endsWith(`\\${n}.scene`) && !/\\versions\\/.test(p));
    const call = find("mq017_streetkid_01_kirk_calling"), alone = find("mq017_streetkid_chicken_test");
    let copies = "quest: Copies\nid: copies\nauthor: test\nbeats:\n  one:\n    objective: One\n    steps: [ done ]\n  two:\n    objective: Two\n    steps: [ failed ]\n";
    for (const [name, from] of [["kirk", call], ["alone", alone]]) copies = core.addStep(core.addCopy(copies, name, from), "one", { scene: name });
    const copyFile = path.join(contactsDir, "copies.quest.yaml");
    fs.writeFileSync(copyFile, copies);
    const copied = await core.makeQuest(contactsDir, copyFile, bridge, { cacheDir: contactsDir });
    const made2 = path.join(contactsDir, "source", "archive", "mod", "test", "copies"), raw = path.join(contactsDir, "raw.scene");
    await bridge.extract(call, raw);
    const words = core.questMarkdown("copies", core.readQuestFile(JSON.parse((await bridge.fileToJson(path.join(made2, "copies.questphase"))).json))), read = core.loadCopies(contactsDir, "copies");
    check(!copied.problems.length && fs.readFileSync(raw).equals(fs.readFileSync(path.join(made2, "scenes", "kirk.scene"))) && read.kirk?.caller === "kirk" && read.kirk.exits.join() === "End 0,call_rejected" && read.alone?.people.length === 1 && /Holocall INT → \d+/.test(words) && /call_rejected → \d+/.test(words) && copied.checklist.some((i) => i.found === "copy/kirk"),
      "game scenes are copied byte for byte, played by their own ways in and out, and looked over for what their quest left in them", copied.problems.map((p) => p.message).join(" | "));
    check(/If phone muted/.test(phase) && /Wait until 30 seconds pass/.test(phase) && /rejected → \d+/.test(phase) && /Holocall INT → \d+, Holocall RET → \d+/.test(phase), "the quest rings again after a rejected or muted call, and around a fight");
  } finally {
    fs.rmSync(contactsDir, { recursive: true, force: true });
  }
  const scenes = await core.listGameFiles(bridge, ".scene");
  const gap = core.readScene(JSON.parse((await bridge.toJson("base\\quest\\side_quests\\sq006\\scenes\\sq006_01a_apartment_welcome.scene")).json));
  check(gap.lines.length > 0, "a scene whose device step has an empty entry reads", `${gap.lines.length} lines`);
  check(scenes.length > 8000 && scenes.includes("base\\quest\\holocalls\\judy\\judy_holocall.scene"), "every scene, past the 5,000 files a search gives", String(scenes.length));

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
    // Show in Sector View: the area's shape from its outline's buffer (index version 7), and the sector opened for it.
    check(home?.outline?.length === 6 && Math.abs((home?.height ?? 0) - 3.66) < 0.01 && /quest_adca550d8d6c41f5\.streamingsector$/.test(home?.sector ?? ""), "V's apartment area has its shape and its quest sector",
      `${home?.outline?.length} corners, ${home?.height} m high, in ${home?.sector}`);
    const found = (await bridge.sectorFind({ box: core.findBox(home.at), kinds: ["interior", "exterior"], levels: [0, 1, 2] })).sectors;
    const opened = core.chooseSector(found, home.at)?.path;
    check(/interior_-44_39_3_0\.streamingsector$/.test(opened ?? ""), "Show in Sector View opens V's apartment in its interior sector", `${opened}, of ${found.length} sectors sector.find gave`);
  }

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
    // Sounds that wait for their thing (2026-12-31): made with the game's own types, read back from the made file.
    check(/Wait until #ma_hey_spr_04_speaker has loaded\s+→ \d+/.test(sWords) && !/Wait until #ma_hey_spr_04_speaker has loaded[^\n]*→[^\n]*,/.test(sWords) && /Wait until 10 frames pass/.test(sWords), "a sound on a thing waits until the thing has loaded, then 10 frames, in the made file",
      sWords.split("\n").filter((l) => /has loaded|frames pass|on #ma_hey/.test(l)).join(" / "));
    // H1: New Happening's template made in the same project: its phase with the game's own types and no journal,
    // read back from the made file; the .xl lists the phase and no journal.
    const hpFile = path.join(proj, "hp_radio.happening.yaml");
    fs.writeFileSync(hpFile, core.happeningTemplate({ title: "Radio static", id: "hp_radio", author: "edgequest" }));
    const hm = await core.makeQuest(proj, hpFile, bridge, { index: idx, noCheck: true });
    const hArchive = path.join(proj, "source", "archive", "mod", "edgequest", "hp_radio");
    const hJson = hm.problems.length ? "" : (await bridge.fileToJson(path.join(hArchive, "hp_radio.questphase"))).json;
    const hWords = hJson ? core.questMarkdown("hp", core.readQuestFile(JSON.parse(hJson))) : "";
    const hXl = fs.existsSync(path.join(proj, "source", "resources", "hp_radio.archive.xl")) ? fs.readFileSync(path.join(proj, "source", "resources", "hp_radio.archive.xl"), "utf8") : "";
    check(!hm.problems.length && !/Journal/.test(hWords) && /Wait until \(V is outside #mq000_tr_vs_apartment and the time is between 22:01 and 06:01\)/.test(hWords) && /Wait until V is inside #mq000_tr_vs_apartment/.test(hWords) && /Pick one of 2 at random/.test(hWords) && /1 day of game time pass/.test(hWords) &&
      /mq000_pr_apartment/.test(hJson) && !fs.existsSync(path.join(hArchive, "hp_radio.journal")) && /hp_radio\.questphase/.test(hXl) && !/journal:|onscreens/.test(hXl),
      "a happening is made as a phase with no journal: it appears at night while V is out of the stage, draws its chance as V arrives, and comes again a game day later",
      hm.problems.map((x) => x.message).join("; ") || hWords.split("\n").filter((l) => /\*\*\d+\*\*/.test(l)).slice(0, 10).join(" / "));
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
  } finally {
    fs.rmSync(proj, { recursive: true, force: true });
  }

  // A speaking scene (#12) as REDnode's spike wrote it: Angie, found by her tag, says "There you are." with
  // her lip sync set, cinematic sets and facial idle copied from her meeting scene; a phase of one slot.
  const speak = fs.mkdtempSync(path.join(os.tmpdir(), "edgequest-speak-"));
  try {
    const r = await core.writeSpeakingFiles(bridge, {
      outDir: speak,
      scenes: [{ path: "mod\\edgequest\\speak\\angie.scene", actors: [{ name: "Angie", tag: "edgequest_smoke_angie", from: { scene: "ep1\\quest\\minor_quests\\mq306\\scenes\\mq306_04b_angie_meeting.scene" } }], lines: [{ speaker: "Angie", stringId: "0x2CE9C077837E0000" }] }],
      phase: { path: "mod\\edgequest\\speak\\speak.questphase", slots: [{ scene: "mod\\edgequest\\speak\\angie.scene", fact: "edgequest_smoke_angie" }] },
    });
    const j = r.errors.length ? undefined : JSON.parse((await bridge.fileToJson(path.join(speak, "mod", "edgequest", "speak", "angie.scene"))).json);
    const s = j?.Data.RootChunk;
    const set = s?.resouresReferences.lipsyncAnimSets[s.actors[0].lipsyncAnimSet.id]?.asyncRefLipsyncAnimSet.DepotPath.$value ?? "";
    const evs = s ? s.sceneGraph.Data.graph.map((n) => n.Data).flatMap((n) => n.events ?? []).map((e) => `${e.Data.$type}${e.Data.actorComponent ? `/${e.Data.actorComponent.$value}` : ""}`) : [];
    const words = j ? core.readScene(j).lines.map((l) => `${l.speaker}: ${l.text}`).join() : "";
    check(!r.errors.length && s.actors[0].actorId.id === 0 && s.playerActors[0].actorId.id === 1 && set === "base\\localization\\en-us\\lipsync\\ep1\\quest\\minor_quests\\mq306\\scenes\\mq306_04b_angie_meeting\\angelica_whelan.anims" && s.actors[0].bodyCinematicAnimSets.length > 0 &&
      evs.join() === "scnChangeIdleAnimEvent/head,scnDialogLineEvent" && r.lines[0].ms === 1620 && /There you are/.test(words),
      "a speaking scene: Angie found by tag says her game line, timed by its voice, with her lip sync set, cinematic sets and facial idle from her meeting scene; read back in words",
      r.errors.join("; ") || `${set} | ${evs.join()} | ${r.lines[0]?.ms} ms | ${words} | ${r.warnings.join("; ")}`);
    const pj = r.errors.length ? undefined : JSON.parse((await bridge.fileToJson(path.join(speak, "mod", "edgequest", "speak", "speak.questphase"))).json);
    const facts = pj ? pj.Data.RootChunk.graph.Data.nodes.map((n) => n.Data).filter((n) => n.type?.Data?.factName).map((n) => `${n.type.Data.factName.$value ?? n.type.Data.factName}=${n.type.Data.value}`) : [];
    check(facts.join() === "edgequest_smoke_angie=0,edgequest_smoke_angie_done=1", "its phase sets the fact back and <fact>_done when the scene ends, read back", facts.join());
  } finally {
    fs.rmSync(speak, { recursive: true, force: true });
  }

  // #14: a REDbridge of EDGEquest's own ends when idle or asked (Stop REDbridge), and starts again at the next call.
  // A second process with no game loaded, so it starts in seconds.
  const spare = new core.BridgeClient({ exe: choice.exe, dotnetRoot: choice.dotnetRoot, idleMs: 2000 });
  try {
    spare.start();
    await spare.info();
    const first = spare.pid;
    await new Promise((r) => setTimeout(r, 3500));
    const slept = spare.pid === undefined && spare.running;
    const again = (await spare.info()).version;
    const second = spare.pid;
    const freed = spare.free(0);
    const gone = spare.pid === undefined && spare.running;
    await spare.info();
    check(!!first && slept && !!again && !!second && second !== first && freed === "freed" && gone && !!spare.pid && spare.pid !== second,
      "a REDbridge of EDGEquest's own ends after its idle time and when Stop REDbridge asks, and starts again at the next call", `${first} > ${second} > ${spare.pid}, ${freed}`);
  } finally {
    spare.stop();
  }
} catch (e) {
  check(false, "smoke test", e instanceof Error ? e.message : String(e));
} finally {
  bridge.stop();
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
