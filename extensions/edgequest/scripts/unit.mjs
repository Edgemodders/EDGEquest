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

console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
