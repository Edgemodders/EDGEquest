// EDGEquest as an MCP server over stdio: Cyberpunk 2077's quests in plain words, for AI assistants such
// as Claude Code and REDagent. Every tool is the twin of a part of the extension's UI.
//
//   edgequest-mcp [--bridge <REDbridge.exe or its folder>] [--game <Cyberpunk 2077 folder>] [--dotnet-root <dir>] [--cache <dir>]
//
// Without options (or with empty ones) it finds the game and REDbridge as the extension does, from the
// VS Code settings (edgequest.*, then redcode.*). Variables: EDGEQUEST_GAME_PATH, REDBRIDGE_EXE,
// DOTNET_ROOT, EDGEQUEST_CACHE. The bridge starts only when a tool needs it. stdout is the MCP channel;
// logs go to stderr.

import * as fs from "node:fs";
import * as path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import {
  BridgeClient, buildIndex, checklistMarkdown, checkMarkdown, checkQuestMod, modFromArchive, modFromFolder, defaultCacheDir, findQuests, isGameFolder, isIndexCurrent, loadIndex, nonEmpty, questMarkdown, questOf, readQuestFile, readScene, resolveBridge, resolveGame,
  assignVoiceIds, edgewaveLines, hasPrompt, readStory, readVoiceRecord, sceneMarkdown, storyChecklist, storyLines, storyboard, storyboardMarkdown, takeBackTakes, takeStatus, usedBy,
  voiceArchiveDir, voiceFile, vscodeUserSettings, addBeat, beatNameFor, convertToBeats, deleteBeat, isProject, makeQuest, optionPath, renameObjective, setChoiceGo, setOption, setLineVoice, setPath, setThen,
  setTodoDone, storyTemplate, insertItem, moveItem, removeItem, addScene, setCall, addCopy, addStep, copyName, copyWords, readGameScene, setExit, contactName, gameContacts, writeSpeakingFiles, type QuestIndex, type SettingsReader,
  libraryRoot, libraryQuests, addQuestToProject, newerInLibrary, storyFilesIn, QuestThereError,
  chooseSector, findBox, gamePlaces, placeAt, storyPlaces, type QuestPlace, answerFree, StoryFileName, idOfStoryFile, happeningTemplate, setHappening,
} from "../../../extensions/edgequest/src/core";

declare const __VERSION__: string;

// An empty option or variable counts as unset: a Claude Code plugin passes an unset optional setting
// as an empty string, which must not hide the VS Code settings behind it.
const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? nonEmpty(process.argv[i + 1]) : undefined;
};
const env = (name: string) => nonEmpty(process.env[name]);
const log = (line: string) => process.stderr.write(`[edgequest-mcp] ${line}\n`);

const fromVsCode = vscodeUserSettings();
const settings: SettingsReader = (key) =>
  key === "edgequest.gamePath" ? arg("--game") ?? env("EDGEQUEST_GAME_PATH") ?? fromVsCode(key)
  : key === "edgequest.bridgePath" ? arg("--bridge") ?? env("REDBRIDGE_EXE") ?? fromVsCode(key)
  : key === "edgequest.dotnetRoot" ? arg("--dotnet-root") ?? env("DOTNET_ROOT") ?? fromVsCode(key)
  : fromVsCode(key);
const cacheDir = arg("--cache") ?? env("EDGEQUEST_CACHE") ?? defaultCacheDir();

let bridge: BridgeClient | undefined;
let starting: Promise<BridgeClient> | undefined;

async function getBridge(): Promise<BridgeClient> {
  if (bridge?.running) return bridge;
  if (starting) return starting;
  starting = (async () => {
    const game = await resolveGame(settings, {}, true);
    if (!game || !isGameFolder(game.path)) throw new Error("No Cyberpunk 2077 folder found. Pass --game, set EDGEQUEST_GAME_PATH, or set edgequest.gamePath or redcode.gamePath in VS Code.");
    const choice = resolveBridge(settings);
    if (!choice) throw new Error("REDbridge.exe not found. Pass --bridge, set REDBRIDGE_EXE, or set edgequest.bridgePath or redcode.bridgePath in VS Code. REDcode's Install REDbridge command fetches it.");
    log(`starting ${choice.exe} for ${game.path}`);
    // Ends after 15 minutes without a call and starts again at the next (EDGEquest #14, as redcode-mcp does).
    const b = new BridgeClient({ exe: choice.exe, gamePath: game.path, dotnetRoot: choice.dotnetRoot, idleMs: 15 * 60_000 });
    b.on("log", (line: string) => log(`bridge | ${line}`));
    b.on("exit", () => (bridge = undefined));
    b.start();
    const info = await b.info();
    if (!info.gameLoaded) await b.load(game.path);
    bridge = b;
    return b;
  })().finally(() => (starting = undefined));
  return starting;
}

/** The build running now, which every call that needs the index waits for: one build, not one per call. */
let building: Promise<QuestIndex> | undefined;

/** The cached index; built first when there is none (a few minutes, once per game version). */
async function index(): Promise<QuestIndex> {
  const cached = loadIndex(cacheDir);
  if (cached) return cached;
  return buildShared();
}

/** Builds the index, or waits for the build already running (EDGEweb's run of 2027-01-01 saw two side by side). */
function buildShared(): Promise<QuestIndex> {
  building ??= (async () => {
    log("building the quest index from the game");
    try {
      return await buildIndex(await getBridge(), cacheDir, (m, d, t) => t !== undefined && d !== undefined && d % 500 === 0 && log(`${m} ${d}/${t}`));
    } finally {
      building = undefined;
    }
  })();
  return building;
}

const text = (v: unknown): CallToolResult => ({ content: [{ type: "text", text: typeof v === "string" ? v : JSON.stringify(v, null, 2) }] });
const failure = (e: unknown): CallToolResult => ({ isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] });

/** A file's WolvenKit JSON: a game path through the bridge, a CR2W file on disk through the bridge, or a .json file as it is. */
async function loadJson(source: { path?: string; file?: string }): Promise<{ json: unknown; title: string }> {
  if (source.file) {
    if (!fs.existsSync(source.file)) throw new Error(`No such file: ${source.file}`);
    if (source.file.toLowerCase().endsWith(".json")) return { json: JSON.parse(fs.readFileSync(source.file, "utf8")), title: path.basename(source.file) };
    const r = await (await getBridge()).fileToJson(source.file);
    return { json: JSON.parse(r.json ?? "null"), title: path.basename(source.file) };
  }
  if (!source.path) throw new Error("Give path (a game path) or file (a file on disk).");
  const r = await (await getBridge()).toJson(source.path);
  return { json: JSON.parse(r.json ?? "null"), title: source.path };
}

const Source = {
  path: z.string().optional().describe("A game path, such as base\\quest\\side_quests\\sq030\\phases\\sq030.questphase."),
  file: z.string().optional().describe("Or a file on disk: the CR2W file, or its WolvenKit .json."),
};

const server = new McpServer(
  { name: "edgequest", version: __VERSION__ },
  {
    instructions:
      "EDGEquest reads Cyberpunk 2077's quests in plain words. Start with quest_find (by quest title, file name, fact, journal entry, person or place) " +
      "to get a game path, then quest_describe for a quest or phase, and quest_scene for a dialogue scene's lines and choices. " +
      "A quest is a .quest file whose phase nodes play .questphase files; phases nest, and a phase's scene nodes play .scene files. " +
      "The game's own quests start from base\\quest\\cyberpunk2077.quest (the root) and ep1\\quest for Phantom Liberty.",
  },
);

// MCP tool annotations (EDGEquest #10): Codex runs a read-only tool, or one that is not destructive and stays on
// this PC, without asking, and asks before anything else. Claude Code asks by its own rules.
const READ = { readOnlyHint: true, openWorldHint: false };
/** Writes only in the modder's own project, or EDGEquest's cache: nothing of the game's or of another tool's. */
const PROJECT = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

server.registerTool(
  "quest_index",
  {
    description:
      "EDGEquest's quest index, built from the user's own game: every quest and phase with the facts, journal entries, scenes, phases and people or places it uses, and the journal's quest titles. " +
      "action 'status' says whether it exists and still matches the game; 'build' builds or rebuilds it (about 90 seconds, once per game version). quest_find builds it when missing.",
    annotations: PROJECT,
    inputSchema: { action: z.enum(["status", "build"]).default("status") },
  },
  async ({ action }) => {
    try {
      if (action === "build") {
        const idx = await buildShared();
        return text({ built: true, seconds: idx.seconds, files: idx.files.length, journalEntries: Object.keys(idx.journal).length, failed: idx.failed.slice(0, 20) });
      }
      const idx = loadIndex(cacheDir);
      if (!idx) return text({ exists: false, cache: cacheDir, hint: "Call quest_index with action 'build', or quest_find, which builds it." });
      const current = bridge?.running ? await isIndexCurrent(idx, bridge) : undefined;
      return text({ exists: true, builtAt: idx.builtAt, files: idx.files.length, journalEntries: Object.keys(idx.journal).length, matchesGame: current ?? "not checked (the bridge is not running)", cache: cacheDir });
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  "quest_find",
  {
    description:
      "Find the game's quests and phases by words: a quest title (\"Pyramid Song\"), a file or folder name (sq030), a fact name, a journal entry's path or words, a scene, or a person or place by its NodeRef (judy). " +
      "Every word must match. Returns game paths with the quest each belongs to and why it matched; pass a path to quest_describe.",
    annotations: READ,
    inputSchema: { query: z.string().min(1), limit: z.number().int().min(1).max(200).default(25) },
  },
  async ({ query, limit }) => {
    try {
      const idx = await index();
      const hits = findQuests(idx, query, limit);
      if (!hits.length) return text(`Nothing matches "${query}". Try fewer words, a fact name, or part of a file name.`);
      return text(hits.map((h) => `- \`${h.file.path}\` (${h.file.kind}, ${h.file.nodes} nodes)${h.quest ? `, quest ${h.quest.title ? `"${h.quest.title}" ` : ""}\`${h.quest.path}\`` : ""}: ${h.why.join("; ")}`).join("\n"));
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  "quest_contacts",
  {
    description:
      "Who can call V on the phone with their picture: the game's own contacts, each with the id a story's phone call names (scenes: <name>: { call: <id>, lines: [...] }), the name the game shows, and whether V can reject the call. Optionally only those whose id or name has the words.",
    annotations: READ,
    inputSchema: { query: z.string().optional().describe("Part of an id or a name, such as \"judy\" or \"regina\".") },
  },
  async ({ query }) => {
    try {
      const names = loadIndex(cacheDir)?.journal;
      const q = query?.trim().toLowerCase();
      const all = (await gameContacts(await getBridge(), cacheDir)).map((c) => ({ id: c.id, name: contactName(c, names), rejectable: c.rejectable }));
      const hits = q ? all.filter((c) => c.id.includes(q) || c.name.toLowerCase().includes(q)) : all;
      return text(hits.length ? hits.map((c) => `- \`${c.id}\`: ${c.name}${c.rejectable ? "" : " (V cannot reject their call)"}`).join("\n") : `Nobody who can call V matches "${query}". Leave query out for all ${all.length}.`);
    } catch (e) {
      return failure(e);
    }
  },
);

// The EDGE Library (2026-12-26): the folder every EDGE tool shares, where quests are kept for any project and
// for other modders. Adding a quest to it waits on the Library's `quest` kind (EDGEbuilder #20).
server.registerTool(
  "quest_library",
  {
    description:
      "The quests kept in the EDGE Library, the folder of the modder's own that every EDGE tool shares: each with its name, quest id, version, folder and story file. " +
      "With project, also which of that project's quests came from the Library and whether the Library has a newer version. Take one into a project with quest_from_library.",
    annotations: READ,
    inputSchema: { project: z.string().optional().describe("A WolvenKit project folder, to say which of its quests came from the Library.") },
  },
  async ({ project }) => {
    try {
      const root = libraryRoot();
      if (!root) return text("The modder has no EDGE Library yet. It is set up from EDGEquest's Library view (Set Up the Library) or by any other EDGE tool.");
      const quests = libraryQuests(root);
      const out = [`EDGE Library at ${root}: ${quests.length} quest${quests.length === 1 ? "" : "s"}.`, ...quests.map((q) => `- **${q.asset.name}** (\`${q.asset.quest}\`), version ${q.asset.version}, in ${q.place || "the top folder"}: ${q.story}`)];
      if (project) for (const file of storyFilesIn(project)) {
        const newer = newerInLibrary(project, file, quests);
        if (newer) out.push(`${path.basename(file)} in the project came from the Library: version ${newer.had ?? "?"}, the Library has ${newer.item.asset.version}.`);
      }
      return text(out.join("\n"));
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  "quest_from_library",
  {
    description:
      "Copies a quest from the EDGE Library into a WolvenKit project: its story file to the project's top (where quest_make makes it from) and its voice takes, noted in the project's source/library.json. " +
      "A story file of that name in the project is replaced only with replace: true (its changes since are lost). Also takes a newer version of a quest that came from the Library.",
    annotations: PROJECT,
    inputSchema: {
      quest: z.string().describe("The quest's id or name, as quest_library lists it."),
      project: z.string().describe("The WolvenKit project folder (the one holding its .cpmodproj)."),
      replace: z.boolean().default(false).describe("Replace the project's story file of that name."),
    },
  },
  async ({ quest, project, replace }) => {
    try {
      const root = libraryRoot();
      if (!root) return failure("The modder has no EDGE Library yet.");
      if (!isProject(project)) return failure(`${project} is not a WolvenKit project: it has no .cpmodproj.`);
      const q = quest.trim().toLowerCase();
      const hits = libraryQuests(root).filter((x) => x.asset.quest.toLowerCase() === q || x.asset.name.toLowerCase() === q);
      if (hits.length !== 1) return failure(hits.length ? `${hits.length} Library quests are called "${quest}": ${hits.map((h) => `${h.place}/${h.asset.name}`).join(", ")}. Name it by its quest id.` : `No Library quest is called "${quest}". quest_library lists them.`);
      try {
        const files = addQuestToProject(root, hits[0], project, replace);
        return text(`${hits[0].asset.name}, version ${hits[0].asset.version}, is in the project: ${files.map((f) => path.relative(project, f)).join(", ")}. Make its game files with quest_make.`);
      } catch (e) {
        if (e instanceof QuestThereError) return failure(`${e.message} Say replace: true to take the Library's version in its place (its changes since are lost).`);
        throw e;
      }
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  "quest_describe",
  {
    description:
      "A .quest or .questphase in plain words: every step in reading order (wait until, if, set fact, journal, scene, phase, spawn and so on) with where it leads, " +
      "then the facts it sets and tests, its journal entries, the scenes and phases it plays, and the NodeRefs it uses. Also which quest it belongs to and which files play it, from the index when built. " +
      "For a story file (file: <id>.quest.yaml, or a happening's <id>.happening.yaml), its beats instead: the Storyboard in words, each beat with its objective (a happening's beats by name) and steps and where it goes on to, with the choice that leads there.",
    annotations: READ,
    inputSchema: { ...Source, limit: z.number().int().min(20).max(5000).default(400).describe("The most step lines to list.") },
  },
  async ({ path: p, file, limit }) => {
    try {
      if (file && StoryFileName.test(file)) {
        const read = readStory(fs.readFileSync(file, "utf8"));
        if (!read.story) return text(`The story file has problems:\n${read.problems.map((x) => `- ${x.line ? `line ${x.line}, ` : ""}${x.at}: ${x.message}`).join("\n")}`);
        const list = storyChecklist(fs.readFileSync(file, "utf8"), path.dirname(file), cacheDir).items;
        return text(`# ${read.story.title}\n\n${storyboardMarkdown(read.story, storyboard(read.story, list))}`);
      }
      const { json, title } = await loadJson({ path: p, file });
      const q = readQuestFile(json);
      let md = questMarkdown(title, q, limit);
      const idx = p ? loadIndex(cacheDir) : undefined;
      const entry = idx?.files.find((f) => f.path.toLowerCase() === p!.toLowerCase());
      if (idx && entry) {
        const quest = questOf(idx, entry);
        const parents = usedBy(idx, p!);
        const extra = [
          quest ? `Belongs to the journal quest ${quest.title ? `"${quest.title}" ` : ""}\`${quest.path}\`.` : "",
          parents.length ? `Played by: ${parents.slice(0, 10).map((f) => `\`${f.path}\``).join(", ")}${parents.length > 10 ? ` and ${parents.length - 10} more` : ""}.` : "",
        ].filter(Boolean);
        if (extra.length) md = md.replace(/\n\n/, `\n\n${extra.join(" ")}\n\n`);
      }
      return text(md);
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  "quest_scene",
  {
    description:
      "A dialogue scene (.scene) in plain words: who is in it, its entry and exit points, then its steps in reading order with each line (speaker, to whom, text) and each choice (its options, conditions, and where each leads). " +
      "Text comes from the scene's own store (en-us where present).",
    annotations: READ,
    inputSchema: { ...Source, limit: z.number().int().min(20).max(5000).default(600).describe("The most lines to list.") },
  },
  async ({ path: p, file, limit }) => {
    try {
      const { json, title } = await loadJson({ path: p, file });
      return text(sceneMarkdown(title, readScene(json), limit));
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  "quest_places",
  {
    description:
      "Where a quest happens in the world, from the quest index: for a story file (file: <id>.quest.yaml) each of its places, for a game .quest or .questphase (path) its map pins and trigger areas the index knows. " +
      "Each place has its map marker's world position, its trigger area (the NodeRef, its floor's corners in world axes and its height in metres, the quest sector that holds it), the beats that use it, " +
      "and the streaming sector to open to see it (the most detailed one whose cell holds it, an interior sector first). Positions are the game's world axes in metres, Z up. " +
      "The same places EDGEquest's Show in Sector View draws in REDcode's 3D sector view; pass the sector and positions to REDcode's tools.",
    annotations: READ,
    inputSchema: { ...Source },
  },
  async ({ path: p, file }) => {
    try {
      const idx = await index();
      let places: QuestPlace[];
      if (file && StoryFileName.test(file)) {
        const read = readStory(fs.readFileSync(file, "utf8"));
        if (!read.story) return text(`The story file has problems:\n${read.problems.map((x) => `- ${x.line ? `line ${x.line}, ` : ""}${x.at}: ${x.message}`).join("\n")}`);
        places = storyPlaces(read.story, idx);
      } else if (p) {
        const entry = idx.files.find((f) => f.path.toLowerCase() === p.toLowerCase());
        if (!entry) return text(`${p} is not a quest or phase in the quest index.`);
        places = gamePlaces(entry.journal, entry.refs, idx);
      } else return text("Give a story file (file: <id>.quest.yaml) or a game quest or phase (path).");
      if (!places.length) return text("No places with a known position: the index has none for this quest's markers and trigger areas.");
      const bridge = await getBridge();
      const out = [];
      for (const place of places) {
        const at = placeAt(place);
        const sector = at ? chooseSector((await bridge.sectorFind({ box: findBox(at), kinds: ["interior", "exterior"], levels: [0, 1, 2] })).sectors ?? [], at)?.path : undefined;
        out.push({ ...place, ...(sector ? { sector } : {}), ...(place.area && !place.area.outline ? { note: "No shape for this area: the game keeps none for it, or the index was built before version 7 (build it again)." } : {}) });
      }
      return text({ places: out });
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  "quest_check",
  {
    description:
      "Check a quest mod's files against each other and against the game, in plain words: the .xl entries (phases, journal, texts, world blocks) and the files they need, " +
      "how each phase starts, child phases' sockets, files that replace the game's own, journal entries and their texts, onscreens keys that clash with the game's, " +
      "scene lines without subtitles, leftovers from a copied scene, and the game's own facts the mod sets. Give archive (a mod .archive with its .xl beside it) or folder " +
      "(a WolvenKit project, or a folder of extracted files laid out by game path). Uses the quest index for the game-side checks.",
    annotations: READ,
    inputSchema: {
      archive: z.string().optional().describe("A mod .archive, such as <game>\\archive\\pc\\mod\\MyQuest.archive; its .xl files beside it are read too."),
      folder: z.string().optional().describe("Or a WolvenKit project folder (with its .cpmodproj), or a folder of extracted files."),
    },
  },
  async ({ archive, folder }) => {
    try {
      if (!archive && !folder) throw new Error("Give archive (a mod .archive) or folder (a WolvenKit project or extracted files).");
      const target = (archive ?? folder)!;
      if (!fs.existsSync(target)) throw new Error(`No such ${archive ? "file" : "folder"}: ${target}`);
      const b = await getBridge();
      const mod = archive ? await modFromArchive(b, archive) : modFromFolder(folder!);
      const result = await checkQuestMod(mod, b, await index());
      return text(checkMarkdown(path.basename(target), result));
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  "quest_checklist",
  {
    description:
      "What is left for the modder in a quest made from a story file (<id>.quest.yaml): its checklist. Where the quest uses a stand-in (a line shown as text with no voice, " +
      "the template's description), EDGEquest puts an item on the list with the EDGE tool that can do it; items written under todo: in the story file are listed too. " +
      "To add an item, write it under todo: in the story file (- Decide what the reward is); to tick one, give it done: true. Making the quest keeps the found items up to date " +
      "in the file. Open items never stop the quest from playing. Give story (a .quest.yaml) or project (a WolvenKit project: every story file at its top).",
    annotations: READ,
    inputSchema: {
      story: z.string().optional().describe("A story file, <project>\\<id>.quest.yaml."),
      project: z.string().optional().describe("Or a WolvenKit project folder: lists the checklist of every story file at its top."),
    },
  },
  async ({ story, project }) => {
    try {
      if (!story && !project) throw new Error("Give story (a .quest.yaml) or project (a WolvenKit project folder).");
      const files = story ? [story] : fs.readdirSync(project!).filter((n) => StoryFileName.test(n)).map((n) => path.join(project!, n));
      if (!files.length) return text(`No story files (*.quest.yaml or *.happening.yaml) at the top of ${project}.`);
      const parts: string[] = [];
      for (const f of files) {
        if (!fs.existsSync(f)) throw new Error(`No such file: ${f}`);
        const c = storyChecklist(fs.readFileSync(f, "utf8"), path.dirname(f), cacheDir);
        parts.push(`## ${path.basename(f)}\n\n${checklistMarkdown(c.items)}` +
          (c.current ? "" : `\n\nThe story file has ${c.problems.length} problem(s), so the stand-ins in it were not looked for: ${c.problems.slice(0, 5).map((p) => `${p.at}: ${p.message}`).join(" ")}`));
      }
      return text(parts.join("\n\n"));
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  "quest_voice",
  {
    description:
      "A story file's spoken lines, each with how it is spoken (voice: direction, and say with ElevenLabs v3 [tags]; text is the subtitle, without the line's tags, and say what is spoken: say:, or the line with its tags) and its take's status from EDGEwave's voice.json: none, made, or stale (the line changed since). " +
      "Gives the lines in the shape EDGEwave's voice_lines takes, with the project, quest and archiveDir to pass it; voice_lines with redo and one line regenerates that line. " +
      "A line's id is stable only once it has a voice id: prepare: true writes one into every line of the story file first (comments kept), and a line whose voice id changed gets its old id and take back when its words are the same. Make the quest after voicing so the checklist updates.",
    annotations: PROJECT,
    inputSchema: {
      story: z.string().describe("A story file, <project>\\<id>.quest.yaml."),
      scene: z.string().optional().describe("Only this scene's lines."),
      prepare: z.boolean().default(false).describe("Write a voice id into every line that has none, so takes stay on their lines."),
    },
  },
  async ({ story: file, scene, prepare }) => {
    try {
      let src = fs.readFileSync(file, "utf8"), takenBack = 0;
      if (prepare) {
        // First the lines whose voice id changed: they take their old takes back, not a new id.
        const story = readStory(src).story;
        const back = story ? takeBackTakes(src, story, readVoiceRecord(path.dirname(file), story.id), path.dirname(file)) : { text: src, lines: [] };
        const ids = assignVoiceIds(back.text, true);
        takenBack = back.lines.length;
        if (ids.added || takenBack) { src = ids.text; fs.writeFileSync(file, src, "utf8"); }
      }
      const read = readStory(src);
      if (!read.story) return text(`The story file has problems:\n${read.problems.map((x) => `- ${x.line ? `line ${x.line}, ` : ""}${x.at}: ${x.message}`).join("\n")}`);
      const project = path.dirname(file);
      const record = readVoiceRecord(project, read.story.id);
      let lines = storyLines(read.story);
      if (scene) {
        if (!read.story.scenes.has(scene)) throw new Error(`No scene "${scene}" in the story. Scenes: ${[...read.story.scenes.keys()].join(", ")}.`);
        lines = lines.filter((l) => l.scene === scene);
      }
      const status = lines.map((l) => takeStatus(l, record));
      return text({
        quest: read.story.id,
        project,
        archiveDir: voiceArchiveDir(read.story),
        voiceFile: record ? voiceFile(project, read.story.id) : "none yet",
        summary: `${lines.length} lines: ${status.filter((s) => s === "made").length} with a current take, ${status.filter((s) => s === "stale").length} changed since their take, ${status.filter((s) => s === "none").length} with none; ${lines.filter((l) => !hasPrompt(l)).length} without a voice prompt; ${lines.filter((l) => !l.voice?.id).length} without a stable id.${takenBack ? ` ${takenBack} took back an old take: the line's voice id had changed and its words are the same.` : ""}`,
        lines: edgewaveLines(lines).map((l, k) => ({ ...l, status: status[k], stable: !!lines[k].voice?.id, path: lines[k].path })),
      });
    } catch (e) {
      return failure(e);
    }
  },
);

/** A story file after a change: its problems with their lines, its beats in words, what is left to do. */
function storySummary(file: string): string {
  const src = fs.readFileSync(file, "utf8");
  const read = readStory(src);
  const list = storyChecklist(src, path.dirname(file), cacheDir);
  const open = list.items.filter((i) => !i.done);
  const parts = [`Story file: ${file}`];
  if (!read.story) parts.push(`${read.problems.length} problem(s); fix them, the quest cannot be made until then:\n${read.problems.map((x) => `- ${x.line ? `line ${x.line}, ` : ""}${x.at}: ${x.message}`).join("\n")}`);
  else parts.push(`# ${read.story.title}\n\n${storyboardMarkdown(read.story, storyboard(read.story, list.items))}`);
  parts.push(open.length ? `Open on the checklist (${open.length}):\n${open.map((i) => `- ${i.do}${i.tool ? ` (${i.tool})` : ""}`).join("\n")}` : "The checklist has nothing open.");
  return parts.join("\n\n");
}

/** Makes a story's game files and says what happened. */
async function makeStory(file: string): Promise<string> {
  const r = await makeQuest(path.dirname(file), file, await getBridge(), { index: loadIndex(cacheDir), cacheDir });
  const lines = [
    r.problems.length ? `Not made: ${r.problems.length} problem(s):\n${r.problems.map((x) => `- ${x.line ? `line ${x.line}, ` : ""}${x.at}: ${x.message}`).join("\n")}` : `Made: ${r.files.map((f) => `${f.file} (${f.result})`).join(", ")}.`,
    ...r.findings.filter((f) => f.level !== "info").map((f) => `- quest_check ${f.level}: ${f.message}`),
    r.takenBack?.length ? `${r.takenBack.length} line(s) took back an old voice take: their voice id had changed and their words are the same.` : "",
    r.storyUpdated ? "The story file was updated (voice ids, checklist)." : "",
  ];
  return lines.filter(Boolean).join("\n");
}

const StoryFormat =
  "A story file (<project>\\<id>.quest.yaml) holds: quest (title), id, author, type (side or minor), description, places (name: { marker: <a game map marker's journal path>, area: \"#<trigger area>\" }), " +
  "beats (name: { objective, marker?, steps: [ { arrive: <place> } | { wait: <seconds> } | { scene: <name> } | { set: <fact> } | { music: <music cue event> } | { sound: <sound event>, on?: \"<a world NodeRef>\" } | done | failed ], next? }), " +
  "scenes (name: [ { V: <line>, voice?: { direction, say } } | { choice: { <option text>: [ ...items, { go: <beat> } ] | { main?: yes|no, lifepath?: corpo|nomad|streetkid, check?: { body|intelligence|reflexes|tech|cool: easy|medium|hard|impossible }, pay?: <eddies>|<difficulty>, then: [ ...items ] } } } | { set: <fact> } | { sound: <sound event> } ], or a phone call: { call: <who, from quest_contacts>, retry?: <seconds until a rejected call rings again, 60>, lines: [ ...items, with { <who>: <line> } for the caller's lines ] }, or a copied game scene: { copy: <game path>, entry?: <way in>, exits?: { <way out>: <beat> }, at?: V|\"#<NodeRef>\" }, from quest_copy_scene) and todo (the checklist). " +
  "Beats run in order (next: <beat> goes elsewhere, next: none stops there); a choice's go: sends the quest to another beat; done or failed, last in a beat, ends the quest. An option that goes to a beat or sets a fact shows yellow, as the game marks options that move the story on; main: says otherwise. lifepath (only that lifepath sees it), check (locked below the level) and pay (taken on choosing) put the game's blue tag in front of it, one per option, and every choice keeps one option open to all. A line may carry ElevenLabs v3 tags ([whispers], [sighs]): they are spoken and left out of the subtitle (quote a line that starts with [). A line's voice says how it is spoken: direction in plain words, and say only when the spoken words differ from the subtitle (say wins over the line when set). " +
  "A happening file (<project>\\<id>.happening.yaml, a scripted moment in the city that is not a quest: no journal, no places) holds instead: happening (its name), id, author, description, stage: { area: \"#<game trigger area>\" } (where V arrives), " +
  "appears: { near?: \"#<trigger area V must be in>\", time?: day|night, after?: <fact>, until?: <fact>, chance?: <1 to 100, drawn as V arrives>, called?: yes (waits for <id>_start) }, repeat: once | { every: <game hours, 24> }, " +
  "beats (name: { steps, next? }, no objective or marker, no arrive, done or failed: it begins when V arrives in its stage) and scenes as above. It appears only while V is out of its stage, plays its beats when V arrives, and comes again after repeat: once V has left. " +
  "music starts or stops one of the game's music cues (mus_<quest>_..._START, then its _STOP); sound plays a game sound event, or a custom sound made with EDGEwave (edgewave_<name>), on V, or in a beat's step on a thing in the world with on: \"#<NodeRef>\" (only while it is loaded). EDGEwave's MCP tools sound_events and sound_custom find and make them; a name that is neither the game's nor the project's gets a checklist item.";

server.registerTool(
  "quest_new",
  {
    description:
      "Starts a new quest in a WolvenKit project: writes its story file (<project>\\<id>.quest.yaml), from EDGEquest's template (a place, a scene with a choice, two endings) or from the text you give, " +
      "or with kind: happening a happening file (<id>.happening.yaml: at V's apartment at night on a chance, a sound on the radio and V's thought), " +
      "and returns it with its beats, its problems and what is left on its checklist. Then change it with quest_edit, or write the file directly, and make its game files with quest_make. " + StoryFormat,
    annotations: PROJECT,
    inputSchema: {
      project: z.string().describe("The WolvenKit project folder (the one holding its .cpmodproj)."),
      title: z.string().describe("The quest's title, as the journal shows it; a happening's name."),
      kind: z.enum(["quest", "happening"]).default("quest").describe("quest, or happening: a scripted moment in the city that is not a quest (H1)."),
      id: z.string().optional().describe("Lower case letters, digits and _: names its files and starts its facts. Default: from the title."),
      author: z.string().describe("The modder's name, lower case: the files go in mod\\<author>\\<id>."),
      text: z.string().optional().describe("The whole story file to write instead of the template, for a quest written from a description."),
      make: z.boolean().default(false).describe("Make the game files right away."),
    },
  },
  async ({ project, title, kind, id, author, text: given, make }) => {
    try {
      if (!isProject(project)) throw new Error(`${project} is not a WolvenKit project (no .cpmodproj).`);
      const taken = fs.readdirSync(project).filter((n) => StoryFileName.test(n)).map((n) => idOfStoryFile(n));
      const qid = id ?? beatNameFor(title, taken);
      if (!/^[a-z][a-z0-9_]*$/.test(qid)) throw new Error(`The id "${qid}" must be lower case letters, digits and _, starting with a letter.`);
      if (!/^[a-z][a-z0-9_]*$/.test(author)) throw new Error(`The author "${author}" must be lower case letters, digits and _, starting with a letter.`);
      if (taken.includes(qid)) throw new Error(`The project already has a quest or happening with the id ${qid}: change it with quest_edit.`);
      const file = path.join(project, `${qid}.${kind === "happening" ? "happening" : "quest"}.yaml`);
      fs.writeFileSync(file, given ?? (kind === "happening" ? happeningTemplate({ title, id: qid, author }) : storyTemplate({ title, id: qid, author })), "utf8");
      const made = make ? `\n\n${await makeStory(file)}` : "";
      return text(`${storySummary(file)}${made}\n\nThe file as written:\n\n\`\`\`yaml\n${fs.readFileSync(file, "utf8")}\`\`\``);
    } catch (e) {
      return failure(e);
    }
  },
);

const Edit = z.discriminatedUnion("op", [
  z.object({ op: z.literal("addBeat"), objective: z.string(), after: z.string().optional().describe("The beat it follows; default: the end, where nothing leads to it yet.") }),
  z.object({ op: z.literal("setThen"), beat: z.string(), then: z.string().describe("What follows the beat when no choice says otherwise: another beat's name, \"follow\" (the next beat in the list), \"none\" (the quest stays open), \"done\" or \"failed\" (the quest ends).") }),
  z.object({ op: z.literal("renameObjective"), beat: z.string(), objective: z.string() }),
  z.object({ op: z.literal("deleteBeat"), beat: z.string() }),
  z.object({ op: z.literal("setGo"), scene: z.string(), option: z.string().describe("The option's text."), beat: z.string().optional().describe("The beat it goes on to; absent: the scene goes on after the choice.") }),
  z.object({
    op: z.literal("setOption"), scene: z.string(), option: z.string().describe("The option's text."),
    main: z.boolean().nullable().optional().describe("true: yellow (moves the story on); false: white; null: worked out (yellow when it goes to a beat or sets a fact)."),
    lifepath: z.enum(["corpo", "nomad", "streetkid"]).optional().describe("Only V with this lifepath sees it."),
    check: z.object({ attribute: z.enum(["body", "intelligence", "reflexes", "tech", "cool"]), difficulty: z.enum(["easy", "medium", "hard", "impossible"]) }).optional().describe("V needs the attribute at this difficulty (scaled to V's level), or it shows locked."),
    pay: z.union([z.number().int().positive(), z.enum(["easy", "medium", "hard", "impossible"])]).optional().describe("Eddies, or a difficulty's price for V's level, taken on choosing it."),
    open: z.boolean().optional().describe("true: no lifepath, check or pay; anyone can pick it."),
  }),
  z.object({ op: z.literal("setVoice"), line: z.array(z.union([z.string(), z.number()])).optional().describe("The line's path, from quest_voice."), lineId: z.string().optional().describe("Or the line's id, from quest_voice."), direction: z.string().optional(), say: z.string().optional() }),
  z.object({ op: z.literal("setTodo"), index: z.number().int().describe("The item's place in todo:, from 0."), done: z.boolean() }),
  z.object({ op: z.literal("convertToBeats") }),
  z.object({ op: z.literal("insert"), list: z.array(z.union([z.string(), z.number()])).describe("A list's path: a scene [\"scenes\", \"arrival\"], an option's [\"scenes\", \"arrival\", 1, \"choice\", \"Leave\"], or a beat's steps [\"beats\", \"go_home\", \"steps\"]."), index: z.number().int().describe("Its place; past the end adds it last (before a go:)."), value: z.unknown().describe("{ V: \"Hi.\" }, { choice: { \"Yes\": [], \"No\": [] } }, { wait: 3 }, \"done\"...") }),
  z.object({ op: z.literal("move"), list: z.array(z.union([z.string(), z.number()])), from: z.number().int(), to: z.number().int() }),
  z.object({ op: z.literal("remove"), list: z.array(z.union([z.string(), z.number()])), index: z.number().int() }),
  z.object({ op: z.literal("addScene"), name: z.string(), firstLine: z.string().optional(), call: z.string().optional().describe("Who calls V, an id from quest_contacts: the scene is a phone call, and the first line theirs.") }),
  z.object({ op: z.literal("setCall"), scene: z.string(), call: z.string().describe("Who calls V in this phone call, an id from quest_contacts; the old caller's lines become theirs.") }),
  z.object({ op: z.literal("setExit"), scene: z.string(), exit: z.string(), beat: z.string().optional().describe("Where this way out of a copied scene goes; absent: on with the beat (a rejected call rings again).") }),
  z.object({ op: z.literal("set"), path: z.array(z.union([z.string(), z.number()])).describe("Where, such as [\"beats\", \"go_home\", \"steps\"] or [\"scenes\", \"arrival\"]."), value: z.unknown().describe("Plain JSON; absent removes it.") }),
  z.object({
    op: z.literal("setHappening"),
    field: z.enum(["area", "near", "time", "after", "until", "chance", "called", "repeat"]).describe("A happening's field: the stage's area, one of appears:, or repeat:."),
    value: z.union([z.string(), z.number(), z.boolean()]).optional().describe("area and near: \"#<trigger area>\"; time: day or night; after and until: a fact (game:<fact> for the game's); chance: 1 to 100; called: true; repeat: once, or game hours. Absent, empty or false takes an appears: field out."),
  }),
]);

server.registerTool(
  "quest_edit",
  {
    description:
      "Changes a story file in story words, as the Storyboard does: add, rename or delete a beat, say what follows a beat (setThen), send a choice to a beat (setGo), make an option yellow or white or give it a lifepath, attribute check or payment (setOption), say how a line is spoken (setVoice), tick a checklist item, " +
      "add, move or remove lines, choices and steps in their lists, add a scene, convert an old steps: list to beats, or set any value by its path. The edits apply in order and the file is written once, comments kept; an edit that cannot apply stops them all. " +
      "Returns the beats, the problems and what is left on the checklist. " + StoryFormat,
    annotations: PROJECT,
    inputSchema: {
      story: z.string().describe("A story file, <project>\\<id>.quest.yaml."),
      edits: z.array(Edit).min(1),
      make: z.boolean().default(false).describe("Make the game files after the edits, when the story has no problems."),
    },
  },
  async ({ story: file, edits, make }) => {
    try {
      let src = fs.readFileSync(file, "utf8");
      const notes: string[] = [];
      for (const [k, e] of edits.entries()) {
        try {
          switch (e.op) {
            case "addBeat": { const r = addBeat(src, e.objective, e.after); src = r.text; notes.push(`Added the beat ${r.name}.`); break; }
            case "setThen": src = setThen(src, e.beat, e.then); break;
            case "renameObjective": src = renameObjective(src, e.beat, e.objective); break;
            case "deleteBeat": src = deleteBeat(src, e.beat); break;
            case "setGo": {
              const s = readStory(src).story;
              const at = s && optionPath(s, e.scene, e.option);
              if (!at) throw new Error(`No option "${e.option}" in the scene ${e.scene} (or the story has problems to fix first).`);
              src = setChoiceGo(src, at, e.beat);
              break;
            }
            case "setOption": {
              const s = readStory(src).story;
              const at = s && optionPath(s, e.scene, e.option);
              if (!at) throw new Error(`No option "${e.option}" in the scene ${e.scene} (or the story has problems to fix first).`);
              src = setOption(src, at, { main: e.main, lifepath: e.lifepath, check: e.check, pay: e.pay, condition: e.open ? null : undefined });
              break;
            }
            case "setVoice": {
              let at = e.line;
              if (!at && e.lineId) { const s = readStory(src).story; at = s ? storyLines(s).find((l) => l.id === e.lineId)?.path : undefined; }
              if (!at) throw new Error("Give the line's path or id, from quest_voice.");
              src = setLineVoice(src, at, { direction: e.direction, say: e.say });
              break;
            }
            case "setTodo": src = setTodoDone(src, e.index, e.done); break;
            case "convertToBeats": src = convertToBeats(src); break;
            case "insert": src = insertItem(src, e.list, e.index, e.value); break;
            case "move": src = moveItem(src, e.list, e.from, e.to); break;
            case "remove": src = removeItem(src, e.list, e.index); break;
            case "addScene": src = addScene(src, e.name, e.firstLine, e.call); break;
            case "setCall": src = setCall(src, e.scene, e.call); break;
            case "setExit": src = setExit(src, e.scene, e.exit, e.beat); break;
            case "set": src = setPath(src, e.path, e.value); break;
            case "setHappening": src = setHappening(src, e.field, e.value); notes.push(`Set the happening's ${e.field}.`); break;
          }
        } catch (err) {
          throw new Error(`Edit ${k + 1} (${e.op}) did not apply, so nothing was written: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      fs.writeFileSync(file, src, "utf8");
      const made = make && readStory(src).story ? `\n\n${await makeStory(file)}` : "";
      return text(`${notes.length ? notes.join(" ") + "\n\n" : ""}${storySummary(file)}${made}`);
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  "quest_copy_scene",
  {
    description:
      "Copies one of the game's own scenes into a quest as it is, so it plays there with the game's own voice and subtitles in every language: adds it to the story file (scenes: <name>: { copy: <path> }) and a step that plays it in a beat. " +
      "Says who is in it, its ways in and out (each way out can go to a beat: exits, or quest_edit's setExit; the others go on with the beat, and a rejected call rings again), and what it still has from its old quest: people that quest puts there, its place, the facts it asks for and sets, journal entries, sounds. Nothing in the copy is changed. " +
      "Best are scenes with V alone or on the phone; people of the old quest are missing when it does not run. Find scenes with quest_find and quest_describe, read one with quest_scene. The mod then carries a copy of the game's scene: tell the modder. Make the quest after (quest_make).",
    annotations: PROJECT,
    inputSchema: {
      story: z.string().describe("A story file, <project>\\<id>.quest.yaml."),
      scene: z.string().describe("The game scene's path, such as base\\quest\\...\\x.scene."),
      name: z.string().optional().describe("Its name in the quest; made from the file's name when absent."),
      beat: z.string().optional().describe("The beat that plays it, after its other steps. Absent: only added under scenes."),
      exits: z.record(z.string(), z.string()).optional().describe("Ways out that go to a beat, by name."),
    },
  },
  async ({ story: file, scene, name, beat, exits }) => {
    try {
      let src = fs.readFileSync(file, "utf8");
      const story = readStory(src).story;
      if (!story) throw new Error("The story file has problems to fix first (quest_describe lists them).");
      const from = scene.trim().replace(/\//g, "\\");
      const info = await readGameScene(await getBridge(), from, loadIndex(cacheDir));
      if (!info.exits.length) throw new Error("That scene has no way out, so the quest would stop in it. Pick another.");
      const as = name?.trim() || copyName(from, story.scenes.keys());
      src = addCopy(src, as, from);
      if (beat) src = addStep(src, beat, { scene: as });
      for (const [exit, to] of Object.entries(exits ?? {})) {
        if (!info.exits.includes(exit)) throw new Error(`The scene has no way out called "${exit}". Ways out: ${info.exits.join(", ")}.`);
        src = setExit(src, as, exit, to);
      }
      const bad = readStory(src).problems;
      if (bad.length) throw new Error(bad.map((p) => `${p.at}: ${p.message}`).join(" "));
      fs.writeFileSync(file, src, "utf8");
      return text(`${copyWords(as, info)}\n\n${beat ? `The beat ${beat} plays it.` : "No beat plays it yet: add a step { scene: " + as + " }."} Run quest_make to copy the file into the project.`);
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  "quest_make",
  {
    description:
      "Makes a quest's game files from its story file in its WolvenKit project (the phase, journal, scenes, texts and .archive.xl), checks them with quest_check, and updates the story's checklist. " +
      "A made file changed by hand is kept, not overwritten. Pack and play it with REDcode (Pack and Play) or install it with EDGEdeck afterwards.",
    annotations: PROJECT,
    inputSchema: { story: z.string().describe("A story file, <project>\\<id>.quest.yaml.") },
  },
  async ({ story: file }) => {
    try {
      return text(`${await makeStory(file)}\n\n${storySummary(file)}`);
    } catch (e) {
      return failure(e);
    }
  },
);

const SpeakingActorSchema = z.object({
  name: z.string().describe("The actor's name in the scene; lines name their speaker by it. Not V."),
  tag: z.string().describe("The entity tag the scene finds them by: REDnode's world.spawn({ tags }) gives it."),
  from: z.object({ scene: z.string(), actor: z.string().optional(), voiceTag: z.string().optional() }).optional()
    .describe("A game scene where this character speaks: their record, voice tag, lip sync set, cinematic sets and facial idle are copied from its actor named actor; without actor, the one whose voice tag is voiceTag (here, else the actor's own voiceTag); without either, the one called name."),
  record: z.string().optional().describe("Their character record (TweakDB), in place of from's."),
  voiceTag: z.string().optional().describe("Their voice tag id (decimal), in place of from's."),
  lipsync: z.string().optional().describe("Their lip sync set (.anims game path), in place of from's: a made set from REDcode."),
});
const SpeakingLineSchema = z.object({
  speaker: z.string().describe("An actor's name, or V."),
  stringId: z.string().describe("The line's string id, decimal or 0x hex. It must be registered (a subtitle entry and a voice-over map entry, in the game or the mod) for voice, text and lips."),
  at: z.number().optional().describe("Start in ms; default 1000 for the first line, then right after the one before."),
  ms: z.number().optional().describe("Length in ms; default the voice's length in the game's voice-over maps (needed for a line only the mod has)."),
  text: z.string().optional().describe("Its words, kept in the scene's text store; default read from the subtitle files."),
  to: z.string().optional().describe("Who it is spoken to: an actor's name or V."),
});

server.registerTool(
  "quest_write_scene",
  {
    description:
      "Writes speaking scenes for people REDnode spawned (EDGEquest #12): each person is found by an entity tag and speaks lines by their string id, with voice, subtitle and lips. Optionally also writes a phase of slots " +
      "(per scene: wait for its fact, set it back to 0, play the scene around V, set <fact>_done to 1 when it ends, wait again; what REDnode's scenes.play waits for) and the .archive.xl that adds it under the game's root quest. " +
      "Files go under outDir at their game paths; pack them afterwards (REDcode's Pack, or the calling tool). The scene keeps the rules that stop the game crashing: its own actors numbered from 0 and V after them, every speaker in the scene, " +
      "no spawns of its own, no body idle (a workspot keeps the body), each speaker's lip sync set listed. Nothing is written when a rule is broken; the answer names it. The same as EDGEquest's extension API writeSpeakingFiles.",
    annotations: PROJECT,
    inputSchema: {
      outDir: z.string().describe("The archive folder to write under: a WolvenKit project's source\\archive, or a folder you pack."),
      scenes: z.array(z.object({
        path: z.string().describe("The scene's game path: mod\\<yours>\\<name>.scene."),
        actors: z.array(SpeakingActorSchema),
        lines: z.array(SpeakingLineSchema).describe("What is said. Empty for a placeholder scene (an unused slot), which may have no actors."),
        holdMs: z.number().optional().describe("How long the scene lasts after its last line, ms (default 3000)."),
      })).optional(),
      phase: z.object({
        path: z.string().describe("The phase's game path: mod\\<yours>\\<name>.questphase."),
        slots: z.array(z.object({ scene: z.string(), fact: z.string() })),
      }).optional(),
      xl: z.string().optional().describe("Full path of the .archive.xl to write for the phase (beside the packed archive)."),
      projectDir: z.string().optional().describe("A WolvenKit project whose subtitle entries count as registered, beside the game's."),
      language: z.string().optional().describe("Language for subtitles and voice lengths (en-us)."),
    },
  },
  async (req) => {
    try {
      const r = await writeSpeakingFiles(await getBridge(), req);
      const parts = [
        r.errors.length ? `Nothing written. ${r.errors.length} error(s):\n${r.errors.map((e) => `- ${e}`).join("\n")}` : `${r.files.length} file(s) written:\n${r.files.map((f) => `- ${f}`).join("\n")}`,
        r.lines.length ? `Lines:\n${r.lines.map((l) => `- ${l.scene}: ${l.speaker} at ${l.at} ms for ${l.ms} ms, ${l.stringId}${l.registered ? "" : " (not registered)"}: "${l.text}"`).join("\n")}` : "",
        r.warnings.length ? `Warnings:\n${r.warnings.map((w) => `- ${w}`).join("\n")}` : "",
      ];
      return text(parts.filter(Boolean).join("\n\n"));
    } catch (e) {
      return failure(e);
    }
  },
);

async function main(): Promise<void> {
  // REDcode's Stop REDbridge: this assistant's REDbridge ends when it is not in use (#14).
  answerFree(() => bridge, () => "assistant", log);
  await server.connect(new StdioServerTransport());
  log(`${__VERSION__} ready (cache ${cacheDir})`);
  const stop = () => {
    bridge?.stop();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  process.stdin.on("close", stop);
}

main().catch((e) => {
  log(`fatal: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
