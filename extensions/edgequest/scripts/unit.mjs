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

console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
