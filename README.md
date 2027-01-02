<p align="center">
  <img src="docs/assets/brand/banner.png" alt="EDGEquest: the EDGE quest maker for Cyberpunk 2077. Write new quests: the story, the talk, the journal, in the game. Makes quests and scenes, engine REDbridge, MIT." width="100%">
</p>

<p align="center">
  <a href="https://edgemodders.github.io/EDGEquest/"><img src="docs/assets/brand/badges/docs.svg" alt="docs: read the docs"></a>
  <img src="docs/assets/brand/badges/status.svg" alt="status: 0.1.1 preview">
  <img src="docs/assets/brand/badges/game.svg" alt="game: Cyberpunk 2077">
  <img src="docs/assets/brand/badges/makes.svg" alt="makes: quests">
  <a href="LICENSE"><img src="docs/assets/brand/badges/license.svg" alt="license: MIT"></a>
</p>

The EDGE quest maker for Cyberpunk 2077, a VS Code extension in the EDGE family. Open any of the game's quests and read it in plain words: its steps, its choices, who says what, what goes in the journal. Then write your own: a new gig, a phone call, a conversation with a choice that matters. Or skip the UI: EDGEquest's MCP server lets REDagent or Claude do it when you say "add a side gig where Wakako sends V to collect a debt".

EDGEquest builds on the other EDGE tools: [REDcode](https://github.com/Edgemodders/REDcode) for the project and packing, [REDbridge](https://github.com/Edgemodders/REDbridge) for game files, [EDGEwave](https://github.com/Edgemodders/EDGEwave) for voice, [EDGEbuilder](https://github.com/Edgemodders/EDGEbuilder) for people and places in the world, and [EDGEdeck](https://github.com/Edgemodders/EDGEdeck) and [REDnode](https://github.com/Edgemodders/REDnode) to try the quest in the game.

**[Read the docs](https://edgemodders.github.io/EDGEquest/)** &middot; [Design](docs/design.md) &middot; [Dev setup](docs/dev-setup.md)

> [!NOTE]
> **Status: 0.1.1 preview released on 2026-11-06.** EDGEquest reads the game's quests in plain words and makes new ones from a story file: beats with journal objectives, places on the map, and scenes where V speaks and makes choices that branch the quest to different endings. Choice options can be yellow or white, for one lifepath, an attribute check or a payment; a quest can start and stop the game's music and play its sounds or your own. The Storyboard edits a quest as cards, one per beat, and the MCP server lets an assistant start, edit and make a quest. The quests it makes were played in the game; the Storyboard was tested by hand and the MCP server in a scripted run. Install it from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=edgemodders.edgequest), [Open VSX](https://open-vsx.org/extension/edgemodders/edgequest) or [Nexus Mods](https://www.nexusmods.com/cyberpunk2077/mods/35750), and start with [Getting started](https://edgemodders.github.io/EDGEquest/guide.html). On main for the next release: voiced lines play in the game (tested in the game on 2026-12-05), play buttons for a line's takes, sounds on a thing in the world, a raw link on each step, the Project view (Project Quests renamed, with each quest's made files), and speaking scenes that other tools ask for, in which people REDnode spawned speak lines with voice, subtitle and lips (tested in the game on 2026-12-12), phone calls from the game's contacts, and copying a game scene into your quest (both passed in the game on 2026-12-29), the Storyboard as graph paper with blocks you wire by dragging and the beat's page below or in a tab of its own, the Library view for quests kept in the EDGE Library, Search and Filter in the views, Show in Sector View, which draws a quest's map markers and trigger areas in REDcode's 3D sector view (with REDcode's next release; passed by script on 2026-12-30), and sounds on a thing in the world that wait until the thing has loaded (passed in the game on 2026-12-31). Next: one of the owner's tests (Connect an Assistant's Claude Desktop step), then 0.2.0 (EDGEwave's `.wem` step, which voiced lines need, is out since EDGEwave 0.4.0). What changed is in the [changelog](CHANGELOG.md), and where it goes is in the [design](docs/design.md). For game 2.5, with REDbridge 0.11.0 or later.

## Repository layout

| Path | Contents |
|---|---|
| `extensions/edgequest/` | The VS Code extension; `src/core` holds everything that is not UI, with no VS Code imports |
| `packages/edgequest-mcp/` | The MCP server `edgequest`, which bundles the core |
| `docs/` | Documentation site: the design, the quest formats, the tests and the dev setup |
| `tools/brand/` | Renders the banner, icon and badges; `activity.svg` is the activity bar icon |
| `CHANGELOG.md` | What changed, newest first |

## Legal

EDGEquest is MIT. Like REDcode, it talks to REDbridge (GPL-3.0, because it links WolvenKit) only as a separate process and never links it. This repository contains no game files and no data extracted from them. Single-player modding only. EDGEquest is not affiliated with CD Projekt RED.

## License

[MIT](LICENSE)
