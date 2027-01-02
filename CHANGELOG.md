# Changelog

What changed in EDGEquest, newest first. Add a line under **Unreleased** in the commit that makes the change: one change per bullet, under **New**, **Changed**, **Fixed** or **Other**, written for players and modders. Before a release, rename **Unreleased** to `<version> (<YYYY-MM-DD>)` and start a new empty **Unreleased** above it. Use full URLs for links: the same text goes to GitHub and the stores. Nexus gets a short summary instead: under each version's heading, an HTML comment that starts with `<!-- nexus` and ends with `-->`, one line per change starting with `New:`, `Changed:`, `Fixed:`, `Removed:`, `Other:` or `Needs:`, plain text, at most 120 characters a line and 12 lines (`tools/release-notes.mjs --nexus` checks it and adds the full changelog's link).

## Unreleased

**New**

- Happenings: moments in the city that are not quests, in a file of their own (`<id>.happening.yaml`). A happening has a stage, a game trigger area where its beats play when V arrives, and says when it may appear (by day or night, after or until a fact, on a chance, or when a quest or a REDnode package calls it) and how often it comes back. Like the game's own city scenes, it appears only while V is out of sight. **New Happening...** starts one; the Project view lists them under Happenings, and they open on the Storyboard, whose header edits the stage, when it appears and how often. Assistants start one with `quest_new` and `kind: happening`.
- The Storyboard is graph paper with blocks, in the EDGE look: each beat a block titled with its objective, with a port on its right edge for each way out (every option of its scenes, yellow or white as in the game, a copied scene's exits, and **then**: what follows). Drag a port onto another beat to send that way out there, or onto the paper to take the wire out. Blocks can be moved by their title bar and snap to the grid; their places are kept in the project (`.edgequest/<id>.board.json`), and **Layout** lays the board out afresh.
- The beat's page sits below the board, closed until a block's settings button or a double-click opens it. A button in the middle of the line between them hides and shows it, and **To Tab** puts it in a tab of its own, which can sit beside or below the Storyboard or go to its own window; the two follow each other's beat. Closing that tab puts the page back below the board.
- **Hide** at the Storyboard's top right folds its header to one row, "Storyboard → " and the quest's name, for more room for the board; **Show** brings it back.
- The **Library** view, below Project: quests kept in the EDGE Library, the folder every EDGE tool shares, ready to add to any project (**Add to Project**, with the quest's voice takes) and to share with other modders. A quest added to a project from there says when the Library has a newer version, with **Refresh from Library**. Assistants have `quest_library` and `quest_from_library`. **Add to Library** comes once the Library's rules have a quest kind (asked of EDGEbuilder, https://github.com/Edgemodders/EDGEbuilder/issues/20).

- A book on the Project and Game Quests views and on the Storyboard's and quest pages' tabs opens the wiki page about what you are looking at, in a tab of the editor (https://github.com/Edgemodders/EDGEquest/issues/11).
- **Open the EDGEquest Wiki**: a book in EDGEquest's side bar header opens the wiki's front page for EDGEquest in a tab of the editor (in the system browser where the editor has no browser of its own). It shows in EDGEkit from its next release, whose copy of EDGEquest comes from Open VSX; VS Code and the other stores get a copy without it, and the command is in the palette.
- **Connect an Assistant (MCP)...** in the **...** menu of the Project and Game Quests views has a **Connect** row for each assistant it finds on the PC: Claude Code and Codex through their own commands (found where their installers put them too), and Claude Desktop, Gemini CLI, Cursor, Windsurf and OpenCode by an entry written into their own settings file, after a copy of it is kept beside it; nothing else in the file changes. When the EDGE plugin for Claude Code already brings EDGEquest, it says so and adds nothing, since a second registration would run every tool twice. Each assistant also has a row that copies its command or entry, and the list ends with a JSON entry for any other client and the server file. The server comes with the extension, and agents inside VS Code 1.101 or later see EDGEquest's tools without any setup.
- Copy Scene: a quest can play one of the game's own scenes, with the game's voice and its subtitles in every language. **Copy Scene** is on every scene's page, **copy** beside each step that plays one, and **+ Step > Copy a game scene** on the Storyboard. Each way out of the scene can go to another beat, and the beat's page says in plain words what the copy still has from its old quest: people, places, facts, journal entries and sounds.
- Phone calls: a scene can be a call from one of the game's contacts, with their picture on the phone (`call: judy`, then her lines and V's, with choices). V can reject it, and then it rings again after a minute, or after `retry:` seconds; it also waits for a muted phone, and a fight interrupts it until the fight is over. On the Storyboard, **+ Step > Phone call** lists the 64 people who can call.
- Storyboard: **▶ F** and **▶ M** beside each voice line play V's female and male takes from EDGEwave, and **▶** someone else's; they are greyed out until there is a take.
- A line can carry ElevenLabs v3 delivery tags such as `[whispers]`: they are spoken and left out of the subtitle, so `say:` is needed only when the spoken words really differ. The beat page notes when Say's words differ from the subtitle, and Say's tooltip says that Generate speaks Say while it is set.
- A beat's sound step can play on a thing in the world: `on: "<NodeRef>"`, as most of the game's own quest sounds do. Without it, a sound plays on V, as before. The beat page has an **on** box for it; a value there that is not a NodeRef is not saved, and a name typed without its `#` is offered one.
- The music and sound picker says what to do if the game goes quiet: open the pause menu and come back.
- Voiced lines play in the game: a line whose take is current and whose `.wem` files EDGEwave has made (with Wwise 2023.1.14) gets an entry in a voice-over map that making the quest writes and the `.xl` loads, and it lasts as long as its take. Other lines stay subtitles, and the checklist says how many takes still need their `.wem`. Check Quest Mod names a voice-over map whose `.wem` files are missing or that no `.xl` loads.
- Quest and scene pages: each step has its own **raw** link, which opens the file in REDcode's editor with that node selected (REDcode 0.10.4 or later). The page's **Raw** still opens the whole file.
- Speaking scenes for other tools: people REDnode spawned speak lines, the game's own or a mod's, with voice, subtitle and lips. Each person is found by a tag. EDGEquest writes the scene and, if asked, a quest phase that plays each scene when its fact is set and sets `<fact>_done` when it ends, which REDnode's `scenes.play` waits for. A speaker's lip sync set, face and animations can be copied from a game scene where the character speaks. A scene that would crash the game is refused with the reason, and nothing is written. Other extensions call it through EDGEquest's new API (`writeSpeakingFiles`, https://edgemodders.github.io/EDGEquest/api.html), and assistants through the MCP tool `quest_write_scene` (https://github.com/Edgemodders/EDGEquest/issues/12).
- **Show in Sector View** (with REDcode after 0.10.20): beside each place on a beat's page, and in a game quest's **Where it happens**. It opens REDcode's 3D view of the sector there, the place's map marker as a yellow pin and the trigger area V walks into as a see-through area, with the camera on it; a click on either comes back to the beat. Assistants get the same places, with their world positions, areas and sectors, from the new MCP tool `quest_places`.

**Changed**

- The game's quests, phases and scenes open in EDGEquest from other EDGE tools: REDcode's Game Assets lists **Open in EDGEquest** first in **Open In...** for a `.quest`, `.questphase` or `.scene`, and EDGEdb opens them here too (https://github.com/Edgemodders/EDGEquest/issues/15).
- A beat's sound on a thing in the world (`on:`) now waits until that thing has loaded, as the game's own quests do, so it plays when V comes near instead of being lost, and after a loading screen it comes once the game lets sounds play again; the beat's next steps go on meanwhile.
- Game Quests shows the moving line under its title while it reads the game and while it builds the quest index, as the other EDGE tools' views do.
- While a search or a filter is on, its button is filled: the magnifier on Game Quests, the funnel on Game Quests and Project, as in the other EDGE tools.
- A folder or row you fold while a search or a filter is on stays folded, through new words and after Clear, until a new filter finds something in it.

- The MCP server's tools say whether they only read or write in your project, so assistants that go by that, such as Codex, run the reads without asking (https://github.com/Edgemodders/EDGEquest/issues/10).

- Search and Filter, as in the other EDGE tools: Game Quests' **Find Quest...** is now **Search...**, whose hits show in the view until **Clear the Search**; a new **Filter...** narrows what the view shows by the words in a file's path or name, keeping its folders, until **Clear the Filter**. The Project view has a Filter too. The view's header says what narrows it, and an empty view says which of the two emptied it. One Clear button, the same in every EDGE tool, shows at a time: with both on, it clears the filter first, then the search.

- The Storyboard's and the quest pages' buttons answer as in the other EDGE tools: yellow when pointed at, and a short flash on each click.

- Check Quest Mod, and making a quest, warn about any file in the mod that replaces one of the game's own, such as a garment mesh, a sound bank or a voice line, not only quest files: everyone with the mod gets that copy, wherever the game uses it. Without REDbridge, files at a `base\` or `ep1\` path get the warning as probable.

- The **Project Quests** view is now **Project**, as in the other EDGE tools: the open project's quests, each with its beats, its checklist and, new, its **Made files** (a click opens one as Made Files does). Quest and made-file rows have **Reveal in File Explorer** and **Copy Path**. The view follows REDcode's project even when REDcode starts after EDGEquest or the project is outside the open folders, and with nothing in the project it says where it looks.

- Storyboard: a scene's **Voice all N lines** button is now **Open Voice Lines**, since it only opens EDGEwave's Voice Lines tab with the scene's lines; nothing is generated until you press Generate there.

**Fixed**

- A story file changed outside the editor, such as by an assistant, shows its problems in the Problems panel at once, not only after a save in the editor.
- With no quest index yet, two assistant calls at once built it twice side by side; they now wait for one build.
- Three of the game's scenes could not be opened (`q105_06b_fingers_interrogation`, `sq006_01a_apartment_welcome` and `q302_01_escape_the_cz`): each has a step with an empty entry. They now read.
- The Game Quests view showed only about half of the game's scenes (4,628 of 8,612): REDbridge gives at most 5,000 files for one search, and EDGEquest took that for all of them. It now lists every scene. Find Quest and the quest index were not affected.
- A voice line whose `id` in the story file changed or was lost also lost its takes, which had to be voiced again. It now takes its old take back when its words are the same: making the quest, or Open Voice Lines, puts the old `id` back.
- The Storyboard could stay on "Reading the story…" when it was opened while EDGEquest was busy, such as building the game's index: it now asks for the story again until it comes.
- The command palette listed two **EDGEquest: Refresh** commands: the project view's Refresh is now only on the view's title bar.

**Other**

- A REDbridge that EDGEquest starts itself ends after 30 minutes without use (15 in the MCP server for assistants) and when REDcode's **Stop REDbridge** asks, and starts again by itself at the next need: each one holds about 1 GB (https://github.com/Edgemodders/EDGEquest/issues/14). When EDGEquest uses REDcode's REDbridge, REDcode looks after it.
- `quest_make`'s description names REDcode's button by its new name, Pack and Play.
- The quest index is built again once after updating (a few minutes, in the background), as it now keeps each trigger area's shape and sector.

## 0.1.1 (2026-11-06)

<!-- nexus
Fixed: Voicing a scene with a sound in it no longer breaks the story file ("sound" cannot speak in this scene)
-->

**Fixed**

- Voicing a scene with a sound in it (Generate, or `quest_voice` with `prepare`) no longer breaks the story file with `"sound" cannot speak in this scene`. A file it already broke names the fix in the Storyboard's problems, and `quest_voice` with `prepare` repairs it.

## 0.1.0 (2026-11-04)

**New**

- Game Quests view: every quest, phase and scene in the game, folders titled with their quest's name.
- Quest page: a quest or phase as numbered steps in plain words, with its facts, journal entries, scenes, phases, people and places; phases and scenes it plays are links; Raw opens the file in REDcode.
- Scene page: who is in a scene, each line with its speaker and text, each choice and where it leads.
- The step trail: on a quest or scene page, following a step's link (→ 12) adds the step you came from and the one you went to to a row under the header that stays in view. Click a crumb, or ← Step, to go back to a step you clicked from; following a link from there starts a new trail from that point.
- Find Quest: search the game's quests by in-game title, file name, fact, journal entry, person or place.
- Check Quest Mod: checks a quest mod's `.archive`, WolvenKit project or extracted files and names what is wrong in plain words.
- MCP server `edgequest`: `quest_index`, `quest_find`, `quest_describe`, `quest_scene` and `quest_check`.
- The story file: a quest in words (`<id>.quest.yaml`) with its objectives, places, steps and scenes. EDGEquest makes the quest's game files from it in a WolvenKit project: the phase, the journal, the scenes, the text files and the `.archive.xl`, checked with `quest_check`. A made file you changed by hand is kept, not overwritten.
- Places are map markers the game already has; the quest index now knows 4,394 of them by name (game 2.5), with the world spot each stands on. A new quest's marker stands on the same spot.
- "arrive" waits until V is inside the place's trigger area, as the game's own quests do. The quest index knows the game's 10,795 quest trigger areas; a place names one with `area:`, or gets the one the game's own quest uses with its marker. The made phase switches on the world prefab the area belongs to.
- The quest checklist: what is left for the modder. Where a quest uses a stand-in, such as a line shown as text with no voice or the template's description, making the quest puts an item under `todo:` in the story file, with the EDGE tool that can do it, and keeps it up to date; the item ticks itself once the thing is done. Items you or an assistant write under `todo:` are kept as they are; `done: true` ticks one. Open items never stop the quest from playing.
- MCP `quest_checklist`: a story file's or a project's checklist.
- Beats: a story file is a sequence of beats under `beats:`, each with its journal objective and steps. A choice in a scene can `go:` to another beat, so a quest branches, and branches can join again; a beat ending in `done` or `failed` is an ending. EDGEquest makes the branch from the scene's own exits, as the game's quests do; you never handle facts for it. Story files with a `steps:` list still work.
- The Storyboard: a story file opens as a board of its beats. Each card is a beat titled with its journal objective, with arrows to the beats that follow, labelled with the choice that leads there; endings show whether the quest succeeds or fails. Click a card for its page: its steps, its scenes' lines and choices, and how each line is spoken. Add, rename and delete beats, send a choice to a beat, write a line's voice prompt and tick the checklist there; every change goes into the story file, comments kept, and Open YAML shows the text. Generate voices a line or a scene through EDGEwave once EDGEwave can be asked; until then it copies the line for EDGEwave's Speak Line.
- New Quest: asks a title and an id (and once, your modder name), writes the story file from the template at the top of the WolvenKit project, opens it on the Storyboard and makes its game files.
- Project Quests view: the quests in REDcode's open project or in workspace folders that are WolvenKit projects, each with how much is left to do, its beats, and its checklist; a click opens the Storyboard, and Make Quest and Made Files are on each quest.
- Saving a story file makes its quest (setting `edgequest.makeOnSave`, on by default): the story's problems and Check Quest Mod's findings show in the Problems panel at their lines, and while a story file is in front, the status bar keeps how its last make went: made at what time and how much is on the checklist, or how many problems; a click shows the problems or the made files. **EDGEquest: Make Quest** and the Storyboard's Make button do it on demand.
- Made Files: the game files made from a story, from the Storyboard or the command palette; a phase or scene opens in plain words on the quest page, its scenes are links, and Raw opens the file in REDcode.
- Edit scenes and steps on the beat's page: add lines and choices at the end of any scene or option, add options to a choice, change a line's words (or its speaker in a phone call) and an option's text in place, move each up or down and delete it; a choice's `go:` stays last. Add, move and delete a beat's steps: arrive, play a scene (or a new one), wait, set a fact, or end the quest. `quest_edit` does the same with insert, move, remove and addScene.
- The Storyboard pans and zooms: drag the board to move it, the mouse wheel zooms around the pointer, and buttons in its corner zoom in, out, to fit the story and to actual size. Drag the line under the board to make it taller or shorter; double-click the line to fit the board to the story. The beat's page scrolls on its own below.
- Voice prompts: a line can say how it is spoken, for text-to-speech, under `voice:` with `direction` (plain words) and `say` (the line as spoken, with ElevenLabs v3 tags such as `[softly]`). Making the quest gives each `voice:` an `id`, so a voice take stays on its line when lines are added before it. New quests show one.
- The checklist asks for voice prompts where lines have none, and counts the lines with a current voice take from EDGEwave's record; a line changed since its take counts as not voiced.
- MCP `quest_new`, `quest_edit` and `quest_make`: an assistant starts a quest (from the template or from a story file it wrote), changes it in story words as the Storyboard does (add, rename or delete a beat, send a choice to a beat, a line's voice prompt, a checklist tick, or any value by its path), and makes its game files. Each answers with the quest's beats, its problems and what is left on its checklist.
- MCP `quest_voice`: a story's lines with their voice prompts and take status, ready to pass to EDGEwave; `prepare` gives every line a voice id first.
- `quest_describe` on a story file gives its beats in words: each beat's objective and steps, and where it goes on to, with the choice that leads there.
- Check Quest Mod warns when a phase waits for V in a game trigger area whose world prefab nothing in the mod switches on.
- Check Quest Mod finds scene lines and options whose id is not their place in the list, and choice options that name an option the scene does not have: both leave a choice without text and can crash the game.
- Making a quest again removes the files it made before and no longer needs, unless you changed them by hand.
- Check Quest Mod finds a subtitles entry in the `.xl` that is not a subtitle map, subtitle files nothing loads, and map markers that would show at the world's origin.
- The quest page says who and what a distance check measures between.
- Storyboard: each beat page says what follows the beat when no choice goes elsewhere (the grey arrow): the next beat in the list, another beat, nothing (`next: none`, the quest stays open), or an ending. + Beat at the top adds an unlinked beat at the end, so adding a beat never changes where the story goes; + Beat after still puts it in the chain.
- Storyboard: Layout lays the board out afresh and fits it in view, reading the story and its voice takes again. The layout keeps the beats a choice leads to together, in the choice's order, beside the beat they come from.
- Music and sound: a beat can start or stop one of the game's music cues (`music:`) and play a sound on V (`sound:`); a scene can play a sound between its lines. EDGEquest makes them as the game's own quests do. On the Storyboard, + Step has Music and Sound and every scene list has + Sound; with EDGEwave installed you search the project's own sounds and the game's sound events and play them first, at once from the list (a music cue plays in the running game, the only place music plays), without it you type the name. A name that is neither one of the game's sound events nor one of the project's custom sounds (made with EDGEwave) gets a checklist item.
- Quest pages read the game's music and sound nodes in plain words ("Play music mus_q104_drone_flight_01_START").
- Kinds of choice options: an option that goes on to a beat or sets a fact shows yellow, as the game marks options that move the story on, and `main: yes` or `no` says otherwise. An option can be for one lifepath (`lifepath: corpo`), check an attribute (`check: { body: hard }`, a level that grows with V's) or cost eddies (`pay: 500`, or `pay: medium` for a price that grows with V's level); the game shows its blue tag in front of it. The beat page has a colour and a condition picker on each option, and `quest_edit` has `setOption`. Game scenes show their options' tags and which are yellow.

**Fixed**

- On game 2.5 the quest index found no trigger areas, so a new quest's arrival had none to wait in. With REDbridge 0.11.0 it finds 10,795, each with the world prefab that loads it. EDGEquest now works with game 2.5 and REDbridge 0.11.0 or later; REDbridge 0.11.0 no longer reads game 2.31's world files.
- A made quest's map marker showed far away at the world's origin: it now stands on the place's world spot.
- A made quest's scene lines had no text: the `.xl` now lists a subtitle map, which names one subtitle file per scene.
- Reaching a made quest's place did nothing: V's distance to a map marker's spot never counts, and the game's trigger areas exist only while their quest's world prefab is on.
- A made scene's choice showed no text, and choosing an option crashed the game: lines and options are now numbered by their place in their own lists, as the game expects.

- Check Quest Mod counted one onscreen text too many when texts use only a string key.
