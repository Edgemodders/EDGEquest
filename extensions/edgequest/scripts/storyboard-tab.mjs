// The Storyboard's beat page in a tab of its own, in a real VS Code (the owner's find of 2026-12-26: Back to the
// Storyboard closed the tab but the page did not come back). Runs a VS Code of its own with this checkout's
// EDGEquest, a scratch user folder and a scratch project holding a story from EDGEquest's template, and drives
// the webviews over the DevTools protocol, as EDGEhack's smoke test does. It checks that the tab opens on the
// beat chosen, that a beat picked in the tab shows on the board, and that the page comes back below the board
// by Back to the Storyboard, by the board's "Bring it back here" and by the tab's own close. It writes only in
// its own folder (%TEMP%\eqstoryboard). Build first.
//   npm run build && node scripts/storyboard-tab.mjs
// EQ_CODE: the Code.exe to run (default: EDGEwave's cached copy in %TEMP%\ewsmoke\vsc, else the per-user install).
import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const ext = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const core = createRequire(import.meta.url)(path.join(ext, "dist", "core.js"));
const HOME = path.join(os.tmpdir(), "eqstoryboard");
// A folder of its own for each run: a VS Code just closed can hold the last run's files for some seconds.
const T = path.join(HOME, `run-${Date.now()}`);
const cached = path.join(os.tmpdir(), "ewsmoke", "vsc");
const cachedCode = fs.existsSync(cached) ? fs.readdirSync(cached).sort().reverse().map((d) => path.join(cached, d, "Code.exe")).find((f) => fs.existsSync(f)) : undefined;
const CODE = process.env.EQ_CODE ?? cachedCode ?? path.join(process.env.LOCALAPPDATA ?? "", "Programs", "Microsoft VS Code", "Code.exe");
const PORT = 9351;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log("[storyboard-tab]", ...a);
if (!fs.existsSync(CODE)) throw new Error(`No VS Code at ${CODE}: set EQ_CODE`);
// A VS Code already on the port (one left open by an earlier run) would answer in place of ours.
if (await fetch(`http://127.0.0.1:${PORT}/json`).then(() => true, () => false)) throw new Error(`Something already answers on port ${PORT}: close the VS Code an earlier run left open`);

// Only its own folder, which carries its mark; the mark is never removed. Earlier runs' folders go when they can
// (one still held by a closing VS Code is left for the next run).
if (fs.existsSync(HOME) && !fs.existsSync(path.join(HOME, ".eqstoryboard"))) throw new Error(`${HOME} is not this script's folder`);
fs.mkdirSync(HOME, { recursive: true });
fs.writeFileSync(path.join(HOME, ".eqstoryboard"), "");
for (const e of fs.readdirSync(HOME)) if (/^run-\d+$/.test(e)) try { fs.rmSync(path.join(HOME, e), { recursive: true, force: true }); } catch { /* still held */ }
fs.mkdirSync(path.join(T, "ud", "User"), { recursive: true });
fs.mkdirSync(path.join(T, "proj"), { recursive: true });
const story = path.join(T, "proj", "eq_tabtest.quest.yaml");
fs.writeFileSync(story, core.storyTemplate({ title: "Tab Test", id: "eq_tabtest", author: "me" }));
const story2 = path.join(T, "proj", "eq_second.quest.yaml");
fs.writeFileSync(story2, core.storyTemplate({ title: "Second Test", id: "eq_second", author: "me" }));
// The Storyboard named for story files, so VS Code waits for EDGEquest rather than showing the text when it is slow to start.
fs.writeFileSync(path.join(T, "ud", "User", "settings.json"), JSON.stringify({ "security.workspace.trust.enabled": false, "edgequest.makeOnSave": false, "workbench.startupEditor": "none", "workbench.editorAssociations": { "*.quest.yaml": "edgequest.storyboard" } }));
log("code", CODE);
// A VS Code started from another folder makes itself the PC's vscode:// link handler (EDGEweb saw it, 2026-12-28; EDGEhack's
// smoke test keeps the same guard): the handler is kept here and put back at the end, also when the script dies. A test
// copy's own path (this one, or any under a temp or .vscode-test folder) is never kept, so another test's leftover is not restored.
const LINK_KEY = "HKCU\\Software\\Classes\\vscode\\shell\\open\\command";
const readLink = () => { try { return /REG_(?:EXPAND_)?SZ\s+(.*)$/m.exec(spawnSync("reg", ["query", LINK_KEY, "/ve"], { encoding: "utf8" }).stdout ?? "")?.[1].trim() ?? null; } catch { return null; } };
const isTestCopy = (v) => !!v && (v.toLowerCase().includes(path.dirname(CODE).toLowerCase()) || /[\\/]\.vscode-test[\\/]|[\\/]Te?mp[\\/]|[\\/]ewsmoke[\\/]/i.test(v));
const linkBefore = readLink();
const keptLink = isTestCopy(linkBefore) ? null : linkBefore;
if (linkBefore && !keptLink) log("note: the vscode:// link handler is on a test copy already; left alone");
const putLinkBack = () => {
  const now = keptLink ? readLink() : null;
  if (!now || now === keptLink || !isTestCopy(now)) return;
  const r = spawnSync("reg", ["add", LINK_KEY, "/ve", "/t", "REG_SZ", "/d", keptLink, "/f"], { stdio: "ignore" });
  log(r.status === 0 ? "note: put the vscode:// link handler back to the VS Code it was before the test" : "FAIL could not put the vscode:// link handler back: open the installed VS Code once to fix it");
};
process.on("exit", putLinkBack);
const dirs = ["--user-data-dir", path.join(T, "ud"), "--extensions-dir", path.join(T, "ex")];
const code = spawn(CODE, ["--new-window", ...dirs, "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--disable-extensions", "--extensionDevelopmentPath", ext, `--remote-debugging-port=${PORT}`, "--skip-welcome", "--skip-release-notes", "--disable-workspace-trust", path.join(T, "proj")], { stdio: "ignore" });
// The story opens once EDGEquest has registered the Storyboard, in the same window: opened at once, it shows as text.
setTimeout(() => spawn(CODE, ["--reuse-window", ...dirs, story], { stdio: "ignore" }), 12000);
let failed = 0;
const started = Date.now();
const check = (ok, what) => { log(ok ? "ok  " : "FAIL", `${what} (${Math.round((Date.now() - started) / 1000)} s)`); if (!ok) failed++; };
// The whole VS Code it started, not only the launcher: one left open keeps the DevTools port and the folder.
const stop = () => { try { spawnSync("taskkill", ["/F", "/T", "/PID", String(code.pid)], { stdio: "ignore" }); } catch {} };
// Exits once the port is free, so the next run neither meets this VS Code nor its locked files (up to 15 s).
const done = async (msg) => {
  log(failed ? `FAILED: ${failed}` : "PASS", msg ?? "");
  stop();
  for (let i = 0; i < 30 && (await fetch(`http://127.0.0.1:${PORT}/json`).then(() => true, () => false)); i++) await sleep(500);
  await sleep(1000);
  process.exit(failed ? 1 : 0);
};
setTimeout(() => { failed++; done("timed out"); }, 300000);

// ---- DevTools: every frame's execution context, the webviews' among them
let ws, nextId = 1;
const waiting = new Map(), contexts = [];
for (let i = 0; i < 60 && !ws; i++) {
  try {
    const page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((p) => p.type === "page" && p.url.includes("workbench"));
    if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener("open", r)); }
  } catch {}
  if (!ws) await sleep(1000);
}
if (!ws) { failed++; done("no DevTools target"); }
// Test editors go to Desktop 2 (the owner's word, 2026-12-28: "Desktop 1 is where I work"), by EDGEweb's script when it is there.
const desk2 = path.join(ext, "..", "..", "..", "EDGEweb", "tools", "dashboard", "desk2.ps1");
if (fs.existsSync(desk2)) spawnSync("powershell", ["-NoProfile", "-File", desk2, "-Id", String(code.pid)], { stdio: "ignore", timeout: 20000 });
const cdp = (method, params = {}, sessionId) => new Promise((resolve, reject) => { const id = nextId++; waiting.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params, sessionId })); });
// Input events wait for the window to show a frame, which a window on another desktop may never do: 5 s at most each
// (a run hung at the tab's own close, 2026-12-28). The event has reached VS Code by then.
const input = (method, params) => Promise.race([cdp(method, params).catch(() => undefined), sleep(5000)]);
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && waiting.has(m.id)) { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.reject(new Error(m.error.message)) : w.resolve(m.result); return; }
  if (m.method === "Runtime.executionContextCreated") contexts.push({ id: m.params.context.id, origin: m.params.context.origin, sessionId: m.sessionId });
  if (m.method === "Runtime.executionContextDestroyed") { const i = contexts.findIndex((c) => c.id === m.params.executionContextId && c.sessionId === m.sessionId); if (i >= 0) contexts.splice(i, 1); }
  if (m.method === "Target.attachedToTarget") {
    const s = m.params.sessionId;
    cdp("Runtime.enable", {}, s).catch(() => {});
    cdp("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, s).catch(() => {});
    cdp("Runtime.runIfWaitingForDebugger", {}, s).catch(() => {});
  }
});
await cdp("Runtime.enable");
await cdp("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
const evalIn = async (c, expression) => {
  const r = await cdp("Runtime.evaluate", { expression, contextId: c.id, awaitPromise: true, returnByValue: true }, c.sessionId);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
const webviews = () => contexts.filter((c) => c.origin.startsWith("vscode-webview"));
async function pageWith(test, what, seconds = 60) {
  for (let i = 0; i < seconds; i++) {
    for (const c of webviews()) { try { if (await evalIn(c, test)) return c; } catch {} }
    await sleep(1000);
  }
  failed++;
  done(`${what} never appeared`);
  await sleep(100000);
}
const run = (c, js) => evalIn(c, `(async () => { ${js} })()`);
const state = (c) => run(c, `return { page: !!document.querySelector('.detail'), beat: document.querySelector('.beat h2')?.textContent ?? '', note: document.querySelector('.intab')?.textContent ?? '' };`);
const tabsOpen = async () => { let n = 0; for (const c of webviews()) { try { if (await evalIn(c, "document.body.dataset.mode === 'page'")) n++; } catch {} } return n; };
const isTab = "document.body.dataset.mode === 'page' && !!document.querySelector('.beat')";
const same = (a, b) => (a ?? "").toLowerCase() === (b ?? "").toLowerCase();

/** Where an element of a webview is on the window, for real mouse input: the webview's frame on the workbench
 *  (the largest visible one: run while one webview shows) plus the element's place in it. */
async function onWindow(page, selector) {
  const inner = await run(page, `const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 14) };`);
  const outer = (await cdp("Runtime.evaluate", { returnByValue: true, expression: `(() => { const f = [...document.querySelectorAll('iframe')].map((x) => x.getBoundingClientRect()).filter((r) => r.width > 100 && r.height > 100).sort((a, b) => b.width * b.height - a.width * a.height)[0]; return f && { x: f.left, y: f.top }; })()` })).result.value;
  return { x: outer.x + inner.x, y: outer.y + inner.y };
}
async function mouseClick(at, count) {
  for (let n = 1; n <= count; n++) for (const type of ["mousePressed", "mouseReleased"]) await input("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: n });
}

// 0. A real double-click (mouse input, two clicks) on a beat not chosen yet opens its page: the first click's redraw
// had replaced the block before the browser's dblclick could come (EDGEweb's find, 2026-12-28).
const board = await pageWith("!!document.querySelector('.board .card')", "the Storyboard", 90);
await sleep(1000);
const second = await run(board, `return document.querySelectorAll('.card')[1].dataset.beat;`);
await mouseClick(await onWindow(board, `.card[data-beat="${second}"] .title`), 2);
await sleep(800);
const opened = await state(board);
check(opened.page && same(opened.beat, await run(board, `return document.querySelector('.card[data-beat="${second}"] .title').textContent;`)), `a real double-click on the beat "${second}" opens its page (${opened.beat || "no page"})`);
await run(board, `document.querySelector('.splitter-toggle').click();`); // hidden again for step 1

// 1. A double-click opens the first beat's page; To Tab opens it in a tab on that beat; Back to the Storyboard brings it back.
const first = await run(board, `const c = document.querySelector('.card'); c.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await new Promise(r => setTimeout(r, 300)); return c.querySelector('.title').textContent;`);
check((await state(board)).page, `a double-click on "${first}" opens its page below the board`);
await run(board, `document.querySelector('[data-act="toTab"]').click();`);
const tab = await pageWith(isTab, "the beat page's tab", 30);
await sleep(700);
const inTab = await state(tab), boardNow = await state(board);
check(same(inTab.beat, first), `the tab opens on the beat chosen: ${inTab.beat}`);
check(!boardNow.page && /its tab/.test(boardNow.note), "the board has the whole tab, and says where the page is");
// The note's links in full, in the half-width pane To Tab leaves (EDGEweb, 2026-12-28: at 402 px "Bring it back here" was cut off).
const fits = await run(board, `const s = document.querySelector('.intab'), a = s.querySelector('[data-act="fromTab"]').getBoundingClientRect(); return { fits: s.scrollWidth <= s.clientWidth + 1 && a.right <= s.getBoundingClientRect().right + 1, pane: document.querySelector('.splitter').clientWidth };`);
check(fits.fits, `the note shows "Bring it back here" whole, in a pane of ${fits.pane} px`);
await run(tab, `document.querySelector('[data-act="fromTab"]').click();`);
await sleep(1500);
const back = await state(board);
check(back.page && (await tabsOpen()) === 0, `Back to the Storyboard: the tab closes and the page is back below the board (${back.beat})`);

// 2. A beat picked in the tab shows on the board; the board's "Bring it back here" closes the tab.
await run(board, `document.querySelector('[data-act="toTab"]').click();`);
const tab2 = await pageWith(isTab, "the second tab", 30);
await sleep(700);
await run(tab2, `document.querySelector('a[data-select]')?.click();`); // the page's Then → link: the next beat
await sleep(700);
const picked = await run(tab2, `return document.querySelector('.beat h2')?.textContent;`);
const onBoard = await run(board, `return document.querySelector('.card.selected .title')?.textContent;`);
check(!!picked && same(picked, onBoard), `a beat picked in the tab is picked on the board: ${picked} / ${onBoard}`);
await run(board, `document.querySelector('.intab [data-act="fromTab"]').click();`);
await sleep(1500);
check((await state(board)).page && (await tabsOpen()) === 0, "the board's Bring it back here: the tab closes and the page is back");

// 3. The tab's own close (Ctrl+F4 on the focused tab).
await run(board, `document.querySelector('[data-act="toTab"]').click();`);
await pageWith(isTab, "the third tab", 30);
await sleep(1000);
for (const type of ["rawKeyDown", "keyUp"]) await input("Input.dispatchKeyEvent", { type, key: "F4", code: "F4", windowsVirtualKeyCode: 115, modifiers: 2 });
await sleep(1500);
check((await state(board)).page && (await tabsOpen()) === 0, "the tab's own close: the page is back below the board");

// 4. Hide folds the header, and the story closed and opened again keeps it folded (EDGEweb's find, 2026-12-28:
// it lived only in the tab's own state).
await run(board, `document.querySelector('[data-act="toggleHead"]').click();`);
await sleep(500);
check(await run(board, `return !!document.querySelector('header.slim');`), "Hide folds the header to one row");
await mouseClick(await onWindow(board, ".viewport"), 1); // the Storyboard has the focus
await sleep(500);
for (const type of ["rawKeyDown", "keyUp"]) await input("Input.dispatchKeyEvent", { type, key: "F4", code: "F4", windowsVirtualKeyCode: 115, modifiers: 2 });
await sleep(2000);
spawn(CODE, ["--reuse-window", ...dirs, story], { stdio: "ignore" });
await sleep(3000);
const again = await pageWith("!!document.querySelector('.board .card')", "the Storyboard opened again", 30);
check(again.id !== board.id && await run(again, `return !!document.querySelector('header.slim') && /Tab Test/.test(document.querySelector('header.slim').textContent);`), "the story opened again keeps its header folded");

// 5. A second story open beside it follows Show and Hide at once (EDGEweb's find, 2026-12-28: it kept its header until
// it next redrew).
spawn(CODE, ["--reuse-window", ...dirs, story2], { stdio: "ignore" });
const other = await pageWith("!!document.querySelector('header') && /Second Test/.test(document.querySelector('header').textContent)", "the second story", 30);
await sleep(500);
await run(other, `document.querySelector('[data-act="toggleHead"]').click();`); // Show
await sleep(1000);
check(!(await run(again, `return !!document.querySelector('header.slim');`)), "Show in another story's Storyboard unfolds this one's header too");
await run(other, `document.querySelector('[data-act="toggleHead"]').click();`); // Hide
await sleep(1000);
check(await run(again, `return !!document.querySelector('header.slim');`), "and Hide there folds it again");
done();
