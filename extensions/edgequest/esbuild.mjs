// Bundles the extension (CommonJS, VS Code's module loader) and the core on its own (for the smoke
// test and other Node tools), and the MCP server for assistants (dist/mcp/edgequest-mcp.cjs, the same server as
// npm's @edgemodders/edgequest-mcp, which the extension copies to a fixed path for Claude Code and the editor).
// `node esbuild.mjs --watch` rebuilds on change.
import * as esbuild from "esbuild";
import * as fs from "node:fs";

const version = JSON.parse(fs.readFileSync("package.json", "utf8")).version;

const watch = process.argv.includes("--watch");

const common = { bundle: true, platform: "node", format: "cjs", target: "node18", sourcemap: true, logLevel: "info" };

const builds = [
  { ...common, entryPoints: ["src/extension.ts"], outfile: "dist/extension.js", external: ["vscode"] },
  { ...common, entryPoints: ["src/core/index.ts"], outfile: "dist/core.js" },
  { ...common, entryPoints: ["../../packages/edgequest-mcp/src/server.ts"], outfile: "dist/mcp/edgequest-mcp.cjs", target: "node20", sourcemap: false, define: { __VERSION__: JSON.stringify(version) } },
];

if (watch) {
  const contexts = await Promise.all(builds.map((b) => esbuild.context(b)));
  await Promise.all(contexts.map((c) => c.watch()));
} else {
  await Promise.all(builds.map((b) => esbuild.build(b)));
}
