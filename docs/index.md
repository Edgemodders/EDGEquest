# EDGE<span class="y">quest</span> docs

EDGEquest is the EDGE quest maker for Cyberpunk 2077, a VS Code extension with an MCP server: read the game's quests in plain words, and write new ones, with their steps, choices, dialogue and journal entries, or ask an assistant to do it.

| Document | What it covers |
|---|---|
| [Getting started](guide.html) | For modders: install EDGEquest, read a game quest, write your first quest and play it |
| [The story file](story.html) | Everything a story file holds: places, beats and steps, scenes, lines and choices (yellow, lifepath, checks, payments), facts, music and sound, the checklist, and what saving makes |
| [Design](design.html) | The mission, the decisions, what quest data is made of, what EDGEquest owns and what the other EDGE tools do, its shape, the MCP server, the phases, open questions. Draft 0.2, agreed 2026-10-21 |
| [Quest formats](design/formats.html) | The game's quest files, how one id ties a spoken line together, how a mod adds a quest through ArchiveXL, what must agree across files, two quest mods studied, how the game stages its city scenes |
| [API](api.html) | For other extensions and assistants: `EDGEquestApi` 1 and its MCP twins. `writeSpeakingFiles` writes speaking scenes for people REDnode spawned (#12) |
| [Tests](testing.html) | Every test run on the dev PC, with its result |
| [Dev setup](dev-setup.html) | What a PC needs to work on EDGEquest, and how to build, test and package it |
| [Changelog](https://github.com/Edgemodders/EDGEquest/blob/main/CHANGELOG.md) | What changed, newest first; the release notes come from it |
| [REDcode docs](https://edgemodders.github.io/REDcode/) | The editor extension and the bridge EDGEquest builds on |
| [REDnode docs](https://edgemodders.github.io/REDnode/) | The running game, and the game API reference |

## Roadmap status

As of 2026-12-31. 0.1.1, a preview, is released; 0.2.0 is built and waits on one of the owner's tests and the owner's go (EDGEwave's `.wem` step is out since its 0.4.0); [Getting started](guide.html) installs it. [Dev setup](dev-setup.html) section 5 builds it from source.

| Phase | Status |
|---|---|
| Q0 Design | Done 2026-10-21 |
| Q1 Read | Built 2026-10-21; the owner's hand test passed the same day (one fault, fixed). Q1's own test (a modder follows a side quest on the quest page alone) passed 2026-11-03; the step trail it asked for was added the same day |
| Q2 Write | Plan agreed 2026-10-21; being built. The template quest plays in the game from start to end (in-game test 4, 2026-10-22). The checklist added 2026-10-22. Beats, the Storyboard and voice prompts agreed 2026-10-23; beats built, and a choice branches the quest to either ending in the game (test 5, 2026-10-23). The Storyboard and voice prompts built 2026-10-23; make on save, New Quest, the Project Quests view and MCP `quest_new`, `quest_edit`, `quest_make` built 2026-10-24. The owner's hand tests passed. Kinds of choice options (yellow, lifepath, attribute checks, payments) built 2026-10-29; in-game test 8 passed 2026-11-03, and its last two checks (a check V passes, a lifepath option hidden for another lifepath) 2026-12-04. A made quest plays on game 2.5 (test 7, 2026-10-31). The story-file reference page written 2026-11-03 ([The story file](story.html)). Phone calls built 2026-12-16 and Copy Scene 2026-12-17; both passed in the game on 2026-12-29 (tests 11 and 12, by EDGEweb's runs). Speaking scenes for other tools built 2026-12-12 (test 13 passed in the game that day). The Storyboard as graph paper with blocks wired by dragging, the beat page below the board or in a tab, and the Library view, merged 2026-12-29; Search and Filter in the views 2026-12-20; Connect an Assistant on the EDGE pattern 2026-12-30; Show in Sector View (a quest's places in REDcode's 3D sector view) 2026-12-30. Every editor test of these passed. Next: 0.2.0 |
| Q3 Try it | Not started |
| Q4 Voice, sound and world | Started: music and sound in beats and scenes built 2026-10-24, with EDGEwave's sound events; in-game test 6 passed 2026-11-03 (a custom sound and a q104 music cue play from a new quest). On main from 2026-12-04: play a line's takes on the Storyboard, tags in a line, a sound `on:` a thing in the world (#7; its hand test passed 2026-12-29, and in-game test 9 on 2026-12-31 by EDGEweb's run: the sound played on V's radio when it was loaded, and not at all when it was not; since the same day such a sound waits until its thing has loaded, passed in the game), and voiced lines in the game through a voice-over map from EDGEwave's `.wem` files (in-game test 10 passed 2026-12-05: a voiced line heard in the game with its subtitle). Places and people wait for EDGEbuilder |
| Q5 Ship | Started 2026-11-03 for a 0.1.0 preview: the release workflow with Nexus (page 35750), the store READMEs, Getting started and the story-file page. Q1's own test passed 2026-11-03, the step trail 2026-11-04. **0.1.0 released 2026-11-04**: the VS Code Marketplace, Open VSX, GitHub and [Nexus Mods](https://www.nexusmods.com/cyberpunk2077/mods/35750); `edgequest-mcp` 0.1.0 on npm. **0.1.1 released 2026-11-06**, a fix: voicing a scene with a sound in it broke the story file. **0.2.0** is built; it waits on the Claude Desktop step of Connect an Assistant (the owner's) and the owner's go; EDGEwave's `.wem` step, which it waited on too, came out in EDGEwave 0.4.0 on 2026-12-18 |
| Q6 The assistant builds it all | Agreed as a direction 2026-10-22; after Q5 |
| Q7 Mods' tools | Agreed 2026-10-29: a quest calls REDnode packages' functions from a beat, a scene or a choice ([design](design.html#mods-tools-in-a-quest)); after Q3. The player's say: REDnode #22, open |
| Q8 Happenings | Direction agreed 2026-11-02: scripted moments in the city that are not a quest, made like quests, on a stage EDGEbuilder builds ([design](design.html#happenings)); the details are a proposal |

Source code and issues: [github.com/Edgemodders/EDGEquest](https://github.com/Edgemodders/EDGEquest)
