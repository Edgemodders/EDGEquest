# EDGEquest's API

Other VS Code extensions call EDGEquest through the API its `activate()` returns. Each call has an MCP twin in `edgequest-mcp`, for assistants and for tools outside VS Code. Version 1 has one call so far, `writeSpeakingFiles`, built for [EDGEquest #12](https://github.com/Edgemodders/EDGEquest/issues/12).

```ts
const ext = vscode.extensions.getExtension("edgemodders.edgequest");
const api = ext && (ext.isActive ? ext.exports : await ext.activate());
if (api?.apiVersion === 1) {
  const r = await api.writeSpeakingFiles({ outDir, scenes, phase, xl });
}
```

EDGEquest needs the game and REDbridge, as for anything else it reads or writes. It uses REDcode's running bridge when REDcode reads the same game.

## writeSpeakingFiles

Writes **speaking scenes**, in which people REDnode spawned speak lines with their voice, subtitle and lips. It can also write a **phase** that plays each scene when its fact is set, and the **.archive.xl** that adds that phase to the game. The MCP twin is `quest_write_scene`, which takes the same request.

The files go under `outDir` at their game paths. Packing them is the caller's job (REDcode's Pack, or the calling tool). When any part of the request would crash the game or cannot be made, nothing is written: `errors` says why.

### The request

| Field | What it is |
|---|---|
| `outDir` | The archive folder to write under: a WolvenKit project's `source\archive`, or a folder you pack |
| `scenes` | Speaking scenes (below) |
| `phase` | `{ path, slots }`: the phase's game path (`mod\<yours>\<name>.questphase`) and its slots, each `{ scene, fact }` |
| `xl` | The full path of the `.archive.xl` to write for the phase, usually beside the packed archive |
| `projectDir` | A WolvenKit project whose subtitle entries count as registered, beside the game's |
| `language` | The language of subtitles, voice lengths and lip sync sets: `en-us` by default |

A scene:

| Field | What it is |
|---|---|
| `path` | Its game path: `mod\<yours>\<name>.scene`. Never under `base\` or `ep1\` |
| `actors` | The people in it, each found in the world by a tag. They are numbered from 0, with V after them, as the game's scenes number them |
| `lines` | What is said, in order. Empty for a **placeholder**, such as an unused slot of a fixed phase: it plays nothing for `holdMs` and ends, and it may have no actors (V alone). Written with a warning: unverified in the game. Several placeholders in one request give one warning, naming the first and last |
| `holdMs` | How long the scene lasts after its last line, in ms: 3000 by default. Then it ends and gives each person back to their workspot. Any value from 0 is written; 3000 is the one tested in the game (REDnode's S1) |

An actor:

| Field | What it is |
|---|---|
| `name` | Their name in the scene; lines name their speaker by it. Not V, who is in every scene already |
| `tag` | The entity tag the scene finds them by. REDnode's `world.spawn({ tags })` gives it |
| `from` | `{ scene, actor?, voiceTag? }`: a game scene where this character speaks. Their record, voice tag, lip sync set, cinematic animation sets and facial idle are copied from one of its actors: the one called `actor`; without `actor`, the one whose voice tag is `voiceTag` (given here, else the actor's own `voiceTag`); without either, the one called `name`. The lip sync set is the language's own file |
| `record`, `voiceTag`, `lipsync` | In place of what `from` gives: a TweakDB character record, a voice tag id, an `.anims` lip sync set (a made one from REDcode, for example) |

A line:

| Field | What it is |
|---|---|
| `speaker` | An actor's name, or `V` |
| `stringId` | The line's string id, decimal or `0x` hex: a game line's, or one of the mod's own lines |
| `at` | When it starts, in ms. By default 1000 for the first line, then right after the line before |
| `ms` | How long it lasts. By default the length of its voice in the game's voice-over maps. Give it for a line only the mod has |
| `text` | Its words, kept in the scene's own text store. By default they are read from the subtitle files. What shows in the game is the registered subtitle, not this |
| `to` | Who it is spoken to: an actor's name or `V`. By default V, or the first actor when V speaks |

A line plays its voice, subtitle and lips only when its string id is **registered**: a subtitle entry and a voice-over map entry, in the game or in the mod. The game's own lines are registered already. A quest made with EDGEquest registers its own voiced lines.

The game reads the subtitle and voice-over maps once, at its start. A string id registered while the game runs (a new subtitle and voice-over entry swapped in) is not read, even after a save load: the line shows only the speaker's name until the game restarts. A new voice file swapped in under an id that is already registered plays at once. So register a mod's lines before the game starts (REDnode's TR1, 2026-12-12).

### The phase

Each slot does this, over and over: it waits for its fact to reach 1 and sets the fact back to 0. Then it plays the scene around V, and when the scene ends it sets `<fact>_done` to 1. REDnode's `scenes.play(fact, { people })` (REDnode 0.92.3) sets the fact and waits for `<fact>_done`.

The `.xl` adds the phase under the game's root quest. The game merges it when a save loads, so a new or changed phase needs a save load. A scene changed later can be swapped into the running game without one.

### The result

| Field | What it is |
|---|---|
| `files` | The files written, as full paths. It is empty when there are errors |
| `errors` | What stopped the files being written. Each error would crash the game or could not be made: for example, a line whose speaker is not in the scene, a speaker with no lip sync set, or a line with no voice to time it by and no `ms` |
| `warnings` | What was written but may not play as hoped: a line that is not registered, a speaker with no facial idle, an actor with no cinematic sets, lines that could not be looked up in the game (then none was checked) |
| `lines` | Each line as written: `scene`, `speaker`, `stringId`, `at`, `ms`, `text`, and `registered` (false also when the lines could not be looked up) |

### An example

Angie, spawned by REDnode with the tag `me_angie`, says one of her lines from the game. The example also writes a phase that plays her scene on the fact `me_angie_01`:

```json
{
  "outDir": "E:\\Mods\\MyScenes\\source\\archive",
  "scenes": [{
    "path": "mod\\me\\lines\\angie_01.scene",
    "actors": [{ "name": "Angie", "tag": "me_angie", "from": { "scene": "ep1\\quest\\minor_quests\\mq306\\scenes\\mq306_04b_angie_meeting.scene" } }],
    "lines": [{ "speaker": "Angie", "stringId": "0x2CE9C077837E0000" }]
  }],
  "phase": { "path": "mod\\me\\lines.questphase", "slots": [{ "scene": "mod\\me\\lines\\angie_01.scene", "fact": "me_angie_01" }] },
  "xl": "E:\\Mods\\MyScenes\\packed\\archive\\pc\\mod\\me.archive.xl"
}
```

The rules behind it come from REDnode's tests in the game. They are listed in the [design](design.html#speaking-scenes-for-other-tools).
