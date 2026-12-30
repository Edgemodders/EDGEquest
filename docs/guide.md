# Getting started

EDGEquest is the EDGE quest maker for Cyberpunk 2077, a VS Code extension. You read the game's quests in plain words, and you write your own as a story: EDGEquest makes the game's quest files from it. This page takes you from installing it to playing your first quest.

## What you need

| What | Why |
|---|---|
| Windows 10 or 11, 64-bit, and Cyberpunk 2077 2.5 | The game EDGEquest reads and writes for |
| [VS Code](https://code.visualstudio.com/) 1.70 or later (or VSCodium, or EDGEkit) | EDGEquest is an extension for it |
| [REDcode for Cyberpunk 2077](https://marketplace.visualstudio.com/items?itemName=edgemodders.redcode-cyberpunk) | Finds the game, installs REDbridge (0.11.0 or later) and the .NET 10 runtime, makes the WolvenKit project, and packs and installs your quest |
| [ArchiveXL](https://www.nexusmods.com/cyberpunk2077/mods/4198) in the game | Adds your quest's phase, journal and texts to the game |
| Optional: [EDGEwave](https://marketplace.visualstudio.com/items?itemName=edgemodders.edgewave) | Finds, plays and makes sounds for your quest |
| Optional: [REDnode](https://github.com/Edgemodders/REDnode) | Plays music cues in the running game, so you can hear them from the picker |

## Install

1. Install REDcode, and let it find the game and download REDbridge.
2. Install EDGEquest: in VS Code's Extensions view (Ctrl+Shift+X), search for **EDGEquest** and click Install. Or download it from [Nexus Mods](https://www.nexusmods.com/cyberpunk2077/mods/35750), extract it, and in the Extensions view choose **...**, **Install from VSIX...** and pick the `.vsix`.
3. Click the EDGEquest icon in the activity bar. The first time, EDGEquest builds its quest index from your game in the background (about a minute and a half; the status bar shows it), and again when the game updates.

EDGEquest uses REDcode's game folder and REDbridge. When REDcode is not running, it finds them itself (settings `edgequest.gamePath`, `edgequest.bridgePath`).

## Read a game quest

- **Game Quests** lists every quest, phase and scene in the game, in folders titled with their quest's name.
- **Search...** (the magnifier) finds quests by in-game title ("Pyramid Song"), file name, fact, journal entry, person or place, and shows the hits in Game Quests until you clear the search. **Filter...** (the funnel) narrows whatever the view shows by the words in a file's path or name.
- A **quest page** shows a quest or phase as numbered steps in plain words: what starts it, what it waits for, the facts it sets and tests, its journal entries, and the scenes and phases it plays, which are links.
- A **scene page** shows who is in the scene, each line with its speaker and text, and each choice and where it leads.
- A step's links (→ 12) jump to the step they lead to. The steps you follow gather in a **trail** under the page's header, which stays in view: click a crumb, or **← Step**, to go back to where you clicked from.
- **Raw** opens the file in REDcode's editor, when you want the nodes themselves. Each step has its own small **raw** link, which opens the file with that node selected (REDcode 0.10.4 or later; an older REDcode opens the file at its top).

Reading a quest you know is the quickest way to learn how the game builds quests, and where its places, music cues and facts are.

## Write your first quest

1. In REDcode, make a WolvenKit project (**REDcode: New Project**), or open one.
2. Run **EDGEquest: New Quest...**. Give a title and an id (lower case, such as `door_mystery`), and the first time, your modder name.
3. EDGEquest writes `door_mystery.quest.yaml` at the top of the project from its template, opens it on the **Storyboard**, and makes the quest's game files.

The template already plays: its objective sends V to the apartment door in Megabuilding H10, and when V gets there a short scene plays with a choice that leads to one of two endings.

**On the Storyboard**, each beat is a block on graph paper, titled with its journal objective. Down its right edge is a port for each way out: each option of its scenes, and **then**, what follows the beat. Wires go from each port to the beat it leads to.
- **Drag a port** onto another beat to send that way out there, or onto the paper to take its wire out.
- **Drag a block** by its title bar to move it. Its place is kept in the project; **Layout** lays the board out afresh.
- **Double-click a block**, or press the settings button on its title bar, for the beat's page below the board. The button in the middle of the line between them hides and shows the page; **To Tab** puts it in a tab of its own, which follows the beat you pick on the board.

On a beat's page:
- change a line's words or an option's text in place;
- add lines, choices, sounds and steps with the add rows and **+ Step**;
- send a choice to another beat, and make an option yellow or white, or give it a lifepath, an attribute check or a payment;
- add a beat, rename one, or delete it.

Every change goes into the story file. **Open YAML** shows the text, which you can edit directly. [The story file](story.html) describes everything it can hold.

**Saving makes the quest** (or **EDGEquest: Make Quest**). Problems show in the Problems panel at their line. While a story file is in front, the status bar says when it was last made and what is left on its checklist.

## Play it

1. In REDcode, **Pack and Install** the project.
2. Start the game and load a save from **before** you installed the quest.
3. The quest's objective shows in the journal. Follow its marker.

To change it, edit the story, save, pack and install again, and load the save again. If something does not work, **EDGEquest: Check Quest Mod...** on the project names what is wrong, and **EDGEquest: Show Log** shows what EDGEquest did.

## See where it happens

With REDcode's sector view tools (REDcode after 0.10.20), a beat's page has **Show <place> in Sector View** beside each place the beat uses. It opens REDcode's 3D view of the sector there, with the place's map marker as a yellow pin and the trigger area V walks into as a yellow see-through area, and puts the camera on it. Click the pin or the area to come back to the beat. A game quest's page has the same button in **Where it happens**, for its map pins and trigger areas.

The places also show in any sector you open in REDcode while their story is open on the Storyboard; REDcode's **Tools** tab turns them on and off. Positions come from the quest index, so build it first (the Game Quests view does). A scene's `at:` and a sound's `on:` are not drawn yet.

## Keep a quest in the Library

The **Library** view, below Project, shows the quests in the EDGE Library: one folder of your own that every EDGE tool shares, for the work you keep, and the way to share quests with other modders.

- **Set Up the Library** in the view, the first time, picks its folder (`Documents\EDGE Library` is offered). If another EDGE tool set it up already, EDGEquest uses the same one.
- **Add to Project**, beside a quest, copies its story file and voice takes into the open project, where saving makes it. Projects keep their own copy.
- A quest you took from the Library says **newer in the Library** in the Project view when the Library's copy has changed since; **Refresh from Library** takes the new version.
- A click on a Library quest opens its Storyboard. A change saved there raises its version. Its game files are made only in a project.
- **Add to Library**, to keep a project's quest there, comes once the Library's shared rules have a quest kind (asked of EDGEbuilder, [#20](https://github.com/Edgemodders/EDGEbuilder/issues/20)).

## Good to know

- **Keep test quests apart.** Every quest made from the template starts on load and waits at the same door. Two quests installed together both play there, their choices merged into one list. Move an old test quest's story file out of the project (and delete its made files) before you test a new one.
- **Music needs a stop.** A `_START` cue plays until its `_STOP`: stop it in each ending.
- **Your own sounds** need REDcode's `redcode.pack.redmod` setting, and a game restart after installing. See [Music and sound](story.html#music-and-sound).
- **Checks scale with V's level.** A `hard` check can ask for 20, the top of the scale. Use `easy` or `medium` for checks most players can pass.

## For assistants

[edgequest-mcp](https://www.npmjs.com/package/@edgemodders/edgequest-mcp) gives AI assistants such as Claude Code the same quest maker. The server also comes with the extension: **Connect an Assistant (MCP)...** in the **...** menu of the Project or Game Quests view has a **Connect** row for each assistant it finds on your PC.

| Assistant | What Connect does |
|---|---|
| Claude Code, Codex | Runs its own `mcp add` command, for every session, after taking away an older registration of EDGEquest's |
| Claude Desktop, Gemini CLI, Cursor, Windsurf, OpenCode | Adds EDGEquest's entry to its settings file. A copy of the file as it was is kept beside it, and nothing else in it changes. Close Claude Desktop first. A file with comments in it is left alone, and you get the entry to paste |

With the EDGE plugin for Claude Code, EDGEquest is connected already: the row says so and adds nothing, since a second registration would run every tool twice. Each assistant also has a row that copies its command or entry, and the list ends with a JSON entry for any other client and the server file. Agents in VS Code's own chat (1.101 or later, AI features on) see EDGEquest's tools with no setup.

Without the extension, with Claude Code:

```
claude mcp add edgequest -- npx -y @edgemodders/edgequest-mcp
```

Then ask it, for example, to start a side quest where V finds something odd at the apartment door. It writes the story file, makes the quest, and works through the checklist; you watch the Storyboard change.
