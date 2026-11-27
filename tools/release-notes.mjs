// Prints the release notes for one version from CHANGELOG.md's section for it. The release workflow
// uses it for the GitHub release and Nexus's changelog, and stops before releasing anything when the
// version has no section. The same convention as every Edgemodders repo (REDnode's
// tools/release/notes.mjs, REDcode's tools/release-notes.mjs); EDGEquest keeps one CHANGELOG.md at
// the top for the extension and the MCP server, which release with the same version.
//
//   node tools/release-notes.mjs <folder> [version] [--nexus] [--out <file>]
//     <folder>   extensions/edgequest or packages/edgequest-mcp (its package.json gives the version)
//     version    defaults to the folder's package.json version
//     --nexus    the section's short Nexus summary (see below), for Nexus's changelog field (the Nexus tool's
//                release --notes, EDGErepo's tools/nexus/nexus.mjs); stops when there is none
//     --out      writes the notes to a file (UTF-8)
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const args = process.argv.slice(2);
const nexus = args.includes("--nexus");
if (nexus) args.splice(args.indexOf("--nexus"), 1);
const outAt = args.indexOf("--out");
const out = outAt >= 0 ? args.splice(outAt, 2)[1] : null;
const [folder, given] = args;
if (!folder) {
  console.error("usage: node tools/release-notes.mjs <folder> [version] [--nexus] [--out <file>]");
  process.exit(2);
}
const version = given ?? JSON.parse(readFileSync(join(root, folder, "package.json"), "utf8")).version;
const file = "CHANGELOG.md";
const lines = readFileSync(join(root, file), "utf8").split(/\r?\n/);

// "## 0.1.0" or "## 0.1.0 (2026-11-10)"
const heading = new RegExp(`^## ${version.replace(/\./g, "\\.")}(\\s|$)`);
const start = lines.findIndex((line) => heading.test(line));
if (start < 0) {
  console.error(`${file} has no section for ${version}: rename Unreleased to "## ${version} (date)" first`);
  process.exit(1);
}
let end = lines.findIndex((line, i) => i > start && line.startsWith("## "));
if (end < 0) end = lines.length;
const body = lines.slice(start + 1, end);

// The section for GitHub: without its Nexus summary (below).
const github = [];
for (let i = 0, inBlock = false; i < body.length; i++) {
  if (!inBlock && body[i].trim() === "<!-- nexus") inBlock = true;
  else if (inBlock && body[i].trim() === "-->") inBlock = false;
  else if (!inBlock) github.push(body[i]);
}
const section = github.join("\n").trim();
if (!section) {
  console.error(`${file}: the section for ${version} is empty`);
  process.exit(1);
}

// Nexus shows each line of a version's changelog as one entry, as plain text in a small field, and its
// API cannot edit one once posted. So its lines are a short summary written by hand under the version's
// heading, in an HTML comment that GitHub and the docs site hide (EDGEquest #8, REDnode's way):
//
//   <!-- nexus
//   Fixed: Voicing a scene with a sound in it no longer breaks the story file
//   -->
//
// Each line starts with New:, Changed:, Fixed:, Removed:, Other: or Needs:, has no markdown and at most
// 120 characters; at most 12 lines. A "Full changelog" line with the link is added at the end. EDGErepo's
// Nexus tool checks the same rules (its README, "Nexus changelogs") and stops a release that breaks them.
const NEXUS_LINE = 120;
const NEXUS_LINES = 12;
const FULL = "https://github.com/Edgemodders/EDGEquest/blob/main/CHANGELOG.md";
function nexusSummary() {
  const open = body.findIndex((line) => line.trim() === "<!-- nexus");
  const close = open < 0 ? -1 : body.findIndex((line, i) => i > open && line.trim() === "-->");
  if (open < 0 || close < 0) {
    console.error(`${file}: the section for ${version} has no Nexus summary. Add one under its heading:

<!-- nexus
New: one short line per change, at most ${NEXUS_LINE} characters
-->`);
    process.exit(1);
  }
  const summary = body.slice(open + 1, close).map((line) => line.trim()).filter(Boolean);
  const wrong = [];
  if (!summary.length) wrong.push("it is empty");
  if (summary.length > NEXUS_LINES) wrong.push(`${summary.length} lines, at most ${NEXUS_LINES}`);
  for (const line of summary) {
    const short = line.length > 50 ? `${line.slice(0, 50)}...` : line;
    if (!/^(New|Changed|Fixed|Removed|Other|Needs): \S/.test(line)) wrong.push(`"${short}" does not start with New:, Changed:, Fixed:, Removed:, Other: or Needs:`);
    if (line.length > NEXUS_LINE) wrong.push(`"${short}" is ${line.length} characters, at most ${NEXUS_LINE}`);
    if (/`|\*\*|\]\(|^#|^- /.test(line)) wrong.push(`"${short}" has markdown`);
  }
  if (wrong.length) {
    console.error(`${file}: the Nexus summary for ${version}:\n- ${wrong.join("\n- ")}`);
    process.exit(1);
  }
  return [...summary, `Full changelog: ${FULL}`].join("\n");
}
const notes = nexus ? nexusSummary() : section;

if (out) writeFileSync(out, notes + "\n", "utf8");
else console.log(notes);
