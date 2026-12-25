// Packages the extension with vsce, with the book in EDGEkit's side bar header put in (the owner, 2026-12-24).
//   node tools/package-extension.mjs [more arguments for vsce package]
// That header's menu, viewContainer/title, is a proposed one that only EDGEkit offers. In the source, VS Code shows an
// error for it at every F5, and an installed copy logs it, so the entry is not in package.json: it is written there for
// the packaging alone, and the file is put back byte for byte, also when vsce fails. This is the copy for EDGEkit: its
// local builds (npm run edgequest:package) and Open VSX, where it gets its extensions. The release workflow packages
// the Marketplace's, GitHub's and Nexus's copy with vsce itself, without the entry. Taken from REDcode's
// tools/package-extension.mjs (MIT, Edgemodders).
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

const repo = path.resolve(import.meta.dirname, "..");
const folder = path.join(repo, "extensions", "edgequest");
const manifest = path.join(folder, "package.json");
/** The command in the header: the wiki's front page for EDGEquest. */
const command = "edgequest.openWiki";
const source = fs.readFileSync(manifest);

let args = process.argv.slice(2);
if (!args.includes("--out")) {
  fs.mkdirSync(path.join(repo, "dist"), { recursive: true });
  args = [...args, "--out", path.join(repo, "dist") + path.sep];
}

let status = 1;
try {
  const pkg = JSON.parse(source.toString("utf8"));
  const c = pkg.contributes;
  if (!c.commands.some((x) => x.command === command)) throw new Error(`the extension has no command ${command}`);
  const container = c.viewsContainers.activitybar[0].id;
  c.menus = { "viewContainer/title": [{ command, when: `viewContainer == workbench.view.extension.${container}`, group: "navigation" }], ...c.menus };
  fs.writeFileSync(manifest, JSON.stringify(pkg, null, 2) + "\n");
  const vsce = path.join(repo, "node_modules", "@vscode", "vsce", "vsce");
  status = spawnSync(process.execPath, [vsce, "package", "--no-dependencies", ...args], { cwd: folder, stdio: "inherit" }).status ?? 1;
} finally {
  fs.writeFileSync(manifest, source);
}
process.exit(status);
