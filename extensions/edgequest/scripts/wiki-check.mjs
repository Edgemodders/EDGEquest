// The wiki buttons' pages (src/core/wikiPages.ts, EDGEquest #11): wikiPageForTab over each kind of editor tab, then
// every page and heading the buttons can open, fetched from the live wiki. Run it when the wiki's EDGEquest pages
// change, and before a release (build first):
//   npm run check:wiki
// Taken from REDcode's scripts/wiki-check.mjs (MIT, Edgemodders).
import { createRequire } from "node:module";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const ext = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const w = createRequire(import.meta.url)("../dist/core.js");

let failed = 0;
const check = (ok, what) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed++;
};
const tab = (viewType, title, want, what) => {
  const got = w.wikiPageForTab(viewType, title);
  check(got === want, `${what}: ${got}`);
};
tab("edgequest.storyboard", "eq_test.quest.yaml", "edgequest/writing.html#the-storyboard", "the Storyboard");
tab("mainThreadWebview-edgequest.page", "sq030.questphase", "edgequest/reading.html#the-quest-page", "a quest page, with VS Code's prefix");
tab("edgequest.page", "judy_holocall.scene", "edgequest/reading.html#the-scene-page", "a scene's page");
tab("redcode.cr2w", "x.mesh", "edgequest/index.html", "another tool's tab");
tab(undefined, undefined, "edgequest/index.html", "no tab");

// Every page and heading the buttons can open, from the source, on the live wiki.
const src = fs.readFileSync(path.join(ext, "src/core/wikiPages.ts"), "utf8");
const pages = [...new Set([...src.matchAll(/"(edgequest\/[a-z-]+\.html(?:#[a-z0-9-]+)?)"/g)].map((m) => m[1]))];
for (const p of pages) {
  const [file, anchor] = p.split("#");
  const r = await fetch(w.WikiBase + file).catch(() => undefined);
  const html = r?.ok ? await r.text() : "";
  check(!!r?.ok && (!anchor || html.includes(`id="${anchor}"`)), `${p} ${r ? (r.ok ? (anchor && !html.includes(`id="${anchor}"`) ? "(no such heading)" : "") : `(${r.status})`) : "(no answer)"}`);
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
