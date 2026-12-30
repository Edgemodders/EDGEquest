// Connect an Assistant (core/connect.ts): which assistants are found, how each reaches EDGEquest now, and what
// connecting runs or writes. Ported from EDGEfx's test/connect.test.ts (416aac4). A scratch home folder and stand-in
// commands: never the owner's real settings or the real claude and codex. Run by unit.mjs.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export async function connectChecks(core, check) {
  const { addLine, connect, findAssistants, pluginWith, stateOf, titled, withCommands } = core.assistants;
  const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), "edgequest-connect-"));
  const write = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof body === "string" ? body : JSON.stringify(body)); };
  const json = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  /** Stand-in commands: the ones named answer, every line is noted. */
  const commands = (answer, fail = []) => {
    const ran = [];
    const run = async (line, cwd) => {
      ran.push({ line, cwd });
      const refused = fail.some((f) => f.test(line));
      return { ok: answer.some((c) => line.startsWith(`${c} `)) && !refused, out: refused ? "refused\nmore" : "ok" };
    };
    return { run, ran };
  };
  const NODE = { command: "node", env: {} };
  const CODE = { command: "C:\\Code\\Code.exe", env: { ELECTRON_RUN_AS_NODE: "1" } };
  const FILE = "C:\\Users\\x\\AppData\\Local\\EDGEquest\\server\\edgequest-mcp.cjs";
  const inScratch = async (fn) => { const home = scratch(); try { await fn(home); } finally { fs.rmSync(home, { recursive: true, force: true }); } };

  // Nothing found on a clean PC; each assistant by its command or by its settings folder.
  await inScratch(async (home) => {
    check((await findAssistants(home, commands([]).run)).length === 0, "connect: nothing found on a clean PC");
    fs.mkdirSync(path.join(home, ".codex"));
    const one = await findAssistants(home, commands([]).run);
    check(same(one.map((a) => [a.id, a.cli]), [["codex", false]]) && /codex command is not on the PATH/.test(stateOf(one[0])), "connect: Codex found by its settings folder, its command not on the PATH");
    const both = await findAssistants(home, commands(["claude", "codex"]).run);
    check(same(both.map((a) => [a.id, a.cli]), [["claude", true], ["codex", true]]), "connect: Claude Code and Codex found by their commands");
  });

  // How each reaches EDGEquest: for every session, in this folder only, or through a plugin.
  await inScratch(async (home) => {
    write(path.join(home, ".claude.json"), { mcpServers: { edgequest: {} }, projects: { "E:/Mods/Proj": { mcpServers: { edgequest: {} } } } });
    write(path.join(home, ".codex", "config.toml"), '[mcp_servers.pencil]\ncommand = "x"\n\n[mcp_servers.edgequest]\ncommand = "node"\n');
    const [claude, codex] = await findAssistants(home, commands(["claude", "codex"]).run, "e:\\mods\\proj\\");
    check(same(claude.connected, { user: true, here: true }) && claude.connected.plugin === undefined && stateOf(claude) === "connected", "connect: Claude Code's entries for every session and in this folder are read");
    check(same(codex.connected, { user: true, here: false }), "connect: Codex's entry in config.toml is read");
    const dir = path.join(home, ".claude", "plugins", "cache", "edgemodders", "edge", "0.3.0");
    write(path.join(home, ".claude", "plugins", "installed_plugins.json"), { version: 2, plugins: { "edge@edgemodders": [{ scope: "user", installPath: dir }] } });
    write(path.join(dir, ".claude-plugin", "plugin.json"), { name: "edge", mcpServers: { rednode: {}, redcode: {} } });
    write(path.join(home, ".claude", "settings.json"), { enabledPlugins: { "edge@edgemodders": true } });
    const without = pluginWith(home, "edgequest");
    write(path.join(dir, ".claude-plugin", "plugin.json"), { name: "edge", mcpServers: { rednode: {}, edgequest: {} } });
    const withIt = pluginWith(home, "edgequest");
    write(path.join(home, ".claude", "settings.json"), { enabledPlugins: { "edge@edgemodders": false } });
    const off = pluginWith(home, "edgequest");
    check(without === undefined && withIt === "plugin:edge:edgequest" && off === undefined, "connect: a plugin counts only when installed, enabled and carrying edgequest");
    write(path.join(home, ".claude", "settings.json"), { enabledPlugins: { "edge@edgemodders": true } });
    write(path.join(dir, ".claude-plugin", "plugin.json"), { name: "edge", mcpServers: "./.mcp.json" });
    write(path.join(dir, ".mcp.json"), { mcpServers: { edgequest: {} } });
    check(pluginWith(home, "edgequest") === "plugin:edge:edgequest", "connect: a plugin's servers in a file its manifest names");
    const [withPlugin] = await findAssistants(home, commands(["claude"]).run);
    check(/connected twice: by the EDGE plugin \(plugin:edge:edgequest\) and by an entry of its own/.test(stateOf(withPlugin)), "connect: the plugin and an entry of its own say connected twice");
    write(path.join(home, ".claude.json"), {});
    const [pluginOnly] = await findAssistants(home, commands(["claude"]).run);
    check(stateOf(pluginOnly) === "connected by the EDGE plugin (plugin:edge:edgequest)", "connect: by the plugin alone");
  });

  // Connecting runs each assistant's own command, after taking the earlier registrations away.
  {
    check(addLine("claude", CODE, FILE) === `claude mcp add --scope user edgequest -e ELECTRON_RUN_AS_NODE=1 -- "C:\\Code\\Code.exe" "${FILE}"` && addLine("codex", NODE, FILE) === `codex mcp add edgequest -- "node" "${FILE}"`, "connect: the add lines for Claude Code and Codex");
    const c = commands(["claude"]);
    const done = await connect({ id: "claude", name: "Claude Code", cli: true, connected: { user: true, here: true } }, c.run, NODE, FILE, "E:\\Mods\\Proj");
    check(done.ok && same(c.ran, [
      { line: "claude mcp remove --scope user edgequest" },
      { line: "claude mcp remove --scope local edgequest", cwd: "E:\\Mods\\Proj" },
      { line: `claude mcp add --scope user edgequest -- "node" "${FILE}"` },
    ]) && same(done.removed, ["for every session", "in this folder"]) && /Pyramid Song/.test(done.said), "connect: Claude Code's earlier registrations go, then one for every session");
    const x = commands(["codex"]);
    const codex = await connect({ id: "codex", name: "Codex", cli: true, connected: { user: false, here: false } }, x.run, NODE, FILE);
    check(codex.ok && same(x.ran.map((r) => r.line), [`codex mcp add edgequest -- "node" "${FILE}"`]), "connect: Codex with nothing to remove first");
  }

  // claude and codex are found where their installers put them when the PATH does not have them.
  await inScratch(async (home) => {
    const c = commands([]);
    check((await withCommands(home, c.run)) === c.run, "connect: neither command anywhere, the lines stay as they are");
    const claude = path.join(home, ".local", "bin", "claude.exe");
    const codex = path.join(home, "AppData", "Roaming", "npm", "codex.cmd");
    write(claude, "");
    write(codex, "");
    const ran = [];
    const run = await withCommands(home, async (line) => { ran.push(line); return { ok: line.startsWith('"'), out: "" }; });
    const ok = (await run("claude --version")).ok;
    await run('codex mcp add edgequest -- "node" "x"');
    await run("node --version");
    check(ok && same(ran.slice(-3), [`"${claude}" --version`, `"${codex}" mcp add edgequest -- "node" "x"`, "node --version"]), "connect: claude and codex found in their installers' folders, only their lines changed");
  });

  // The apps are found by their settings folder, and connected by an entry written into their own file.
  await inScratch(async (home) => {
    write(path.join(home, "AppData", "Roaming", "Claude", "claude_desktop_config.json"), { mcpServers: {}, preferences: { x: 1 } });
    write(path.join(home, ".gemini", "settings.json"), { mcpServers: { pencil: { command: "p", args: [], env: {} } }, theme: "dark" });
    fs.mkdirSync(path.join(home, ".cursor"));
    write(path.join(home, ".codeium", "windsurf", "mcp_config.json"), { mcpServers: { edgequest: { command: "old", args: ["old.cjs"] } } });
    write(path.join(home, ".config", "opencode", "opencode.json"), { $schema: "https://opencode.ai/config.json", mcp: { pencil: { type: "local", command: ["p"], enabled: true } } });
    const found = await findAssistants(home, commands([]).run);
    check(same(found.map((a) => [a.id, stateOf(a)]), [["desktop", ""], ["gemini", ""], ["cursor", ""], ["windsurf", "connected"], ["opencode", ""]]), "connect: the five apps found by their settings folders");
    const by = (id) => found.find((a) => a.id === id);
    const c = commands([]);
    const desktop = await connect(by("desktop"), c.run, NODE, FILE, undefined, "20261226120000");
    const desktopFile = path.join(home, "AppData", "Roaming", "Claude", "claude_desktop_config.json");
    check(desktop.ok && /Start Claude Desktop again \(it should have been closed first/.test(desktop.said) && /claude_desktop_config\.json\.20261226120000\.edgequest-backup/.test(desktop.said)
      && same(json(desktopFile), { mcpServers: { edgequest: { command: "node", args: [FILE] } }, preferences: { x: 1 } })
      && same(json(`${desktopFile}.20261226120000.edgequest-backup`), { mcpServers: {}, preferences: { x: 1 } }), "connect: Claude Desktop's entry written, its preferences kept, the old file kept beside it");
    await connect(by("gemini"), c.run, CODE, FILE, undefined, "s");
    const gemini = json(path.join(home, ".gemini", "settings.json"));
    check(same(gemini.mcpServers.edgequest, { command: "C:\\Code\\Code.exe", args: [FILE], env: { ELECTRON_RUN_AS_NODE: "1" } }) && gemini.mcpServers.pencil && gemini.theme === "dark", "connect: Gemini CLI's entry with its env, every other entry kept");
    const cursor = await connect(by("cursor"), c.run, NODE, FILE, undefined, "s");
    check(cursor.ok && !/kept beside it/.test(cursor.said) && same(json(path.join(home, ".cursor", "mcp.json")), { mcpServers: { edgequest: { command: "node", args: [FILE] } } }), "connect: Cursor's new file, with nothing to keep");
    const windsurf = await connect(by("windsurf"), c.run, NODE, FILE, undefined, "s");
    const wfile = path.join(home, ".codeium", "windsurf", "mcp_config.json");
    const w = json(wfile);
    w.mcpServers.edgequest.env = { EDGEQUEST_GAME: "D:\\Games\\Cyberpunk 2077", ELECTRON_RUN_AS_NODE: "0" };
    fs.writeFileSync(wfile, JSON.stringify(w));
    await connect(by("windsurf"), c.run, CODE, FILE, undefined, "s2");
    check(same(windsurf.removed, ["its earlier entry, replaced"]) && same(json(wfile).mcpServers.edgequest.env, { EDGEQUEST_GAME: "D:\\Games\\Cyberpunk 2077", ELECTRON_RUN_AS_NODE: "1" }), "connect: Windsurf's earlier entry replaced, an env put in by hand kept, EDGEquest's own names win");
    await connect(by("opencode"), c.run, NODE, FILE, undefined, "s");
    const open = json(path.join(home, ".config", "opencode", "opencode.json"));
    check(same(open.mcp.edgequest, { type: "local", command: ["node", FILE], enabled: true }) && open.mcp.pencil && open.$schema, "connect: OpenCode's own shape, the command as a list");
    check(c.ran.length === 0 && stateOf((await findAssistants(home, commands([]).run)).find((a) => a.id === "opencode")) === "connected", "connect: no command run for any app, and OpenCode then reads connected");
  });

  // A settings file that is not plain JSON is left as it is, with the entry to copy.
  await inScratch(async (home) => {
    const file = path.join(home, ".config", "opencode", "opencode.jsonc");
    write(file, '{\n  // mine\n  "mcp": {}\n}\n');
    const [open] = await findAssistants(home, commands([]).run);
    const r = await connect(open, commands([]).run, NODE, FILE, undefined, "s");
    check(open.config === file && !r.ok && /not plain JSON/.test(r.said) && /"mcp"/.test(r.copy ?? "") && fs.readFileSync(file, "utf8") === '{\n  // mine\n  "mcp": {}\n}\n' && same(fs.readdirSync(path.dirname(file)), ["opencode.jsonc"]), "connect: opencode.jsonc with comments left as it is, no backup, no temporary file");
    for (const odd of [null, []]) {
      const gem = path.join(home, ".gemini", "settings.json");
      write(gem, { mcpServers: odd });
      const g = (await findAssistants(home, commands([]).run)).find((a) => a.id === "gemini");
      const r2 = await connect(g, commands([]).run, NODE, FILE, undefined, "s");
      check(!r2.ok && /in a shape EDGEquest does not know/.test(r2.said) && same(json(gem), { mcpServers: odd }), `connect: a servers key that is ${JSON.stringify(odd)} is left as it is`);
    }
    const percent = await connect(open, commands([]).run, NODE, "%LOCALAPPDATA%\\x.cjs", undefined, "s");
    check(!percent.ok && /unexpanded variable/.test(percent.said), "connect: a %VARIABLE% path is refused for an app");
  });

  // A settings file that cannot be written is left as it was, said in words, with no backup or temporary file left.
  {
    const home = scratch();
    const file = path.join(home, ".cursor", "mcp.json");
    try {
      write(file, { mcpServers: { pencil: {} } });
      // Windows refuses a rename over a read-only file (EPERM); elsewhere the folder is made read-only instead.
      const locked = process.platform === "win32" ? file : path.dirname(file);
      fs.chmodSync(locked, process.platform === "win32" ? 0o444 : 0o555);
      const [cursor] = await findAssistants(home, commands([]).run);
      const r = await connect(cursor, commands([]).run, NODE, FILE, undefined, "s");
      fs.chmodSync(locked, process.platform === "win32" ? 0o644 : 0o755);
      check(!r.ok && /was not changed/.test(r.said) && /"mcpServers"/.test(r.copy ?? "") && same(json(file), { mcpServers: { pencil: {} } }) && same(fs.readdirSync(path.dirname(file)), ["mcp.json"]), "connect: a read-only settings file left as it was, nothing left beside it", r.ok ? "" : r.said);
      const gemini = path.join(home, ".gemini", "settings.json");
      fs.mkdirSync(gemini, { recursive: true });
      const g = (await findAssistants(home, commands([]).run)).find((a) => a.id === "gemini");
      const r2 = await connect(g, commands([]).run, NODE, FILE, undefined, "s");
      check(!r2.ok && /was not changed/.test(r2.said), "connect: a folder in the settings file's place, refused in words");
    } finally { try { fs.chmodSync(path.dirname(file), 0o755); fs.chmodSync(file, 0o644); } catch { /* gone */ } fs.rmSync(home, { recursive: true, force: true }); }
  }

  // Claude Desktop's package folder is used when it holds the file.
  await inScratch(async (home) => {
    const roaming = path.join(home, "AppData", "Roaming", "Claude");
    const pkg = path.join(home, "AppData", "Local", "Packages", "Claude_pzs8sxrjxfjjc", "LocalCache", "Roaming", "Claude");
    write(path.join(roaming, "claude_desktop_config.json"), {});
    fs.mkdirSync(pkg, { recursive: true });
    const first = (await findAssistants(home, commands([]).run))[0].config;
    write(path.join(pkg, "claude_desktop_config.json"), {});
    const then = (await findAssistants(home, commands([]).run))[0].config;
    check(first === path.join(roaming, "claude_desktop_config.json") && then === path.join(pkg, "claude_desktop_config.json"), "connect: Claude Desktop's package folder only when it holds the file");
  });

  // A settings file that is a link stays a link, the entry in the file it points at (skipped where no links are made).
  await inScratch(async (home) => {
    const dotfiles = path.join(home, "dotfiles", "mcp.json");
    write(dotfiles, { mcpServers: { pencil: {} } });
    const link = path.join(home, ".cursor", "mcp.json");
    fs.mkdirSync(path.dirname(link), { recursive: true });
    try { fs.symlinkSync(dotfiles, link, "file"); } catch (e) { console.log(`skip connect: a settings file that is a link (this system makes no links: ${e.code})`); return; }
    const cursor = (await findAssistants(home, commands([]).run)).find((a) => a.id === "cursor");
    const r = await connect(cursor, commands([]).run, NODE, FILE, undefined, "s");
    check(r.ok && fs.lstatSync(link).isSymbolicLink() && json(dotfiles).mcpServers.edgequest && fs.existsSync(`${dotfiles}.s.edgequest-backup`), "connect: a linked settings file stays a link, the entry and its backup by the real file");
  });

  check(titled("EDGEquest is connected to Claude Code twice.") === "EDGEquest is connected to Claude Code twice." && titled("Codex didn't take the server.") === "EDGEquest: Codex didn't take the server.", "connect: the tool's name in front of a message, once");

  // Connecting refuses, and says why: a plugin has it, a %VARIABLE% path, no command, or the add failed after a remove.
  {
    const c = commands(["claude"]);
    const P = "plugin:edge:edgequest";
    const plugin = await connect({ id: "claude", name: "Claude Code", cli: true, connected: { user: false, here: false, plugin: P } }, c.run, NODE, FILE);
    check(!plugin.ok && /already connects EDGEquest to Claude Code \(plugin:edge:edgequest\)/.test(plugin.said) && /run every tool twice/.test(plugin.said), "connect: nothing added beside the EDGE plugin");
    const twice = { id: "claude", name: "Claude Code", cli: true, connected: { user: true, here: false, plugin: P } };
    const both = await connect(twice, c.run, NODE, FILE);
    check(/^connected twice: by the EDGE plugin \(plugin:edge:edgequest\) and by an entry of its own$/.test(stateOf(twice)) && !both.ok && /runs twice/.test(both.said) && /Nothing was changed/.test(both.said) && both.copy === "claude mcp remove --scope user edgequest", "connect: connected twice, the remove line only offered to copy");
    const hereToo = { ...twice, connected: { user: false, here: true, plugin: P } };
    const local = await connect(hereToo, c.run, NODE, FILE, "E:\\Mods\\Proj");
    check(/and by an entry of its own in this folder$/.test(stateOf(hereToo)) && local.copy === "claude mcp remove --scope local edgequest" && /\(the local one in this folder\)/.test(local.said), "connect: connected twice by an entry in this folder");
    const bothScopes = await connect({ ...twice, connected: { user: true, here: true, plugin: P } }, c.run, NODE, FILE, "E:\\Mods\\Proj");
    check(bothScopes.copy === "claude mcp remove --scope user edgequest\nclaude mcp remove --scope local edgequest", "connect: two remove lines, no && (PowerShell 5.1 refuses it)");
    const percent = await connect({ id: "codex", name: "Codex", cli: true, connected: { user: false, here: false } }, c.run, NODE, "%LOCALAPPDATA%\\EDGEquest\\server\\edgequest-mcp.cjs");
    const none = await connect({ id: "claude", name: "Claude Code", cli: false, connected: { user: false, here: false } }, c.run, NODE, FILE);
    check(!percent.ok && /unexpanded variable/.test(percent.said) && !none.ok && /isn't on the PATH \(Claude Code's VS Code extension keeps its own\)/.test(none.said) && c.ran.length === 0, "connect: a %VARIABLE% path or a missing command refused, nothing run");
    const f = commands(["codex"], [/^codex mcp add/]);
    const failed = await connect({ id: "codex", name: "Codex", cli: true, connected: { user: true, here: false } }, f.run, NODE, FILE);
    check(!failed.ok && /Codex didn't take the server: refused\. EDGEquest's earlier registration \(for every session\) was removed before, so Codex has none now/.test(failed.said), "connect: a failed add after a remove says so");
  }
}
