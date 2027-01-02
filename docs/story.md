# The story file

A quest in EDGEquest is one file in your WolvenKit project: `<id>.quest.yaml`, the **story file**. You write the quest in story words: its beats, places, scenes, lines and choices. EDGEquest makes the game's quest files from it each time you save. The **Storyboard** edits the same file as cards, and every change it makes goes into the file, your comments kept.

This page describes everything a story file can hold. [Getting started](guide.html) walks through making and playing one.

## A whole quest

```yaml
quest: Something at the Door      # the title the journal shows
id: door_mystery                   # names the files and starts every fact
author: yourname                   # your modder name: files go in mod\yourname\door_mystery
type: side                         # side or minor
description: Go home and see what happens.

places:
  home:
    marker: quests/minor_quest/mq055_romance_apartment/01_megabuilding/judy_megabuilding/apartment
    area: "#mq000_tr_vs_apartment"

beats:
  go_home:
    objective: Go to your apartment
    marker: home
    steps:
      - arrive: home
  at_home:
    objective: You're home
    steps:
      - music: mus_q104_drone_flight_01_START
      - scene: at_the_door
  look_closer:
    objective: Look at the door
    steps:
      - wait: 3
      - music: mus_q104_drone_flight_02_STOP
      - done
  go_inside:
    objective: Get some rest
    steps:
      - music: mus_q104_drone_flight_02_STOP
      - failed

scenes:
  at_the_door:
    - V: Home. Something feels different.
    - V: Was the door always this color?
    - choice:
        Look closer:
          - V: Huh. Same as ever.
          - set: looked
          - sound: sa_airdrop_package_land
          - go: look_closer
        Go inside:
          - V: Long day. Not now.
          - go: go_inside
        Pay the doorman:
          pay: 500
          then: []
```

This quest starts as soon as a save loads. Its first objective, "Go to your apartment", shows in the journal with a map marker on V's door. When V gets there, the music starts and V thinks aloud, then picks one of three options. "Look closer" ends the quest as succeeded, "Go inside" as failed.

## The quest

| Key | What it is |
|---|---|
| `quest` | The title the journal shows |
| `id` | Lower case letters, digits and `_`, starting with a letter (`door_mystery`). It names the quest's files and starts every fact the quest sets. Keep it unique: two quests with one id overwrite each other |
| `author` | Your modder name, lower case letters, digits and `_`. The quest's files go in `mod\<author>\<id>` in the project. New Quest asks once and remembers it (setting `edgequest.author`) |
| `type` | `side` (a side job) or `minor` |
| `description` | The text the journal shows under the title |

A quest made from the template starts on load, in any save. Its first beat begins at once.

## Places

A place is a map marker the game already has. A beat's `marker:` shows it on the map and the minimap; an `arrive:` step waits until V gets there.

| Key | What it is |
|---|---|
| `marker` | The marker's path, as the game's journal names it. A game quest's page lists the places it uses, and **Search** finds a quest by a place's name |
| `area` | Optional: the trigger area V must step into, by its NodeRef, in quotes because it starts with `#`. Without it, EDGEquest uses the area the game's own quest uses with that marker |

V arrives when inside the trigger area, as in the game's own quests: never by distance to the marker. The made quest switches on the world part the area belongs to.

Tested in the game: V's apartment door in Megabuilding H10, the template's place. Other markers are made the same way, but have not been tried in the game yet.

## Beats

The quest is a set of beats under `beats:`, in order. Each beat has a name (lower case letters, digits and `_`), a journal objective, and steps. The first beat starts the quest.

| Key | What it is |
|---|---|
| `objective` | The objective the journal shows while the beat runs; the card's title on the Storyboard |
| `marker` | Optional: a place whose map marker the objective shows |
| `steps` | What happens, in order (below) |
| `next` | Optional: the beat after this one. Without it, the next beat in the list follows. `next: none` stops there |

### Steps

| Step | What it does |
|---|---|
| `arrive: <place>` | Waits until V is inside the place's trigger area |
| `scene: <scene>` | Plays one of the story's scenes, and waits until it ends |
| `wait: <seconds>` | Waits that long |
| `set: <fact>` | Sets one of the quest's facts (see [Facts](#facts)) |
| `music: <cue>` | Starts or stops one of the game's music cues (see [Music and sound](#music-and-sound)) |
| `sound: <event>` | Plays a sound event on V, or with `on:` on a thing in the world (see [Music and sound](#music-and-sound)) |
| `done` | Ends the quest, succeeded. Last in its beat |
| `failed` | Ends the quest, failed. Last in its beat |

A beat that ends with `done` or `failed` is an **ending**. A quest can have several, and branches can join again before them.

## Scenes

Scenes are listed under `scenes:` by name. A scene is a list of items, played in order:

| Item | What it is |
|---|---|
| `V: <text>` | A line V says. It shows as a subtitle; until it is voiced (see [Voice in the game](#how-a-line-is-spoken)), it plays as text |
| `choice:` | A choice: options the player picks from (below) |
| `set: <fact>` | Sets a fact at this point of the scene |
| `sound: <event>` | Plays a sound event on V between lines |
| `go: <beat>` | Ends the scene and sends the quest to that beat. Last in its list |

A scene has V alone, is a phone call, or is a copy of one of the game's own scenes (both below). People standing in a scene are coming.

### Phone calls

A scene can be a phone call: one of the game's contacts calls V, with their picture on the phone.

```yaml
scenes:
  judy_calls:
    call: judy        # who calls
    retry: 60         # optional: seconds until a rejected call rings again
    lines:
      - judy: Hey V. Got a minute?
      - V: For you, sure.
      - choice:
          I'm in.:
            - judy: Knew it.
          Not now.:
            - go: another_time
```

| Key | What it is |
|---|---|
| `call` | Who calls: a contact's id (`judy`, `panam`, `mr_hands`), or their name as the game shows it (`Regina Jones`, or just `Regina`). The caller's lines start with the same word |
| `lines` | The call's items, as in any scene: lines by the caller and V, choices, `set:`, `sound:` and `go:` |
| `retry` | Optional: how long a rejected call waits before it rings again, in seconds (5 or more; 60 without it) |

A beat plays it like any scene, with `scene: judy_calls`. On the Storyboard, **+ Step > Phone call** lists everyone who can call V, 64 people on game 2.51; clicking the caller's name above the scene picks someone else, and their lines go with them.

| What happens | How |
|---|---|
| The call starts | The phone rings as in the game's own quests. If V is on another call, it waits its turn |
| V rejects it, or the phone is muted | The quest waits and the call rings again after `retry` seconds. Phantom Liberty's contacts cannot be rejected |
| A fight breaks out | The caller hangs up, and calls back when it is over |
| The call ends | After the last line, or at a `go:`, the caller hangs up and the quest goes on |

The caller's lines are voiced like any others, one take each. Their lips do not move to new lines yet. Contacts who call only by voice, and V calling someone, are not in this build. **Not yet tried in the game.**

### Copying a game scene

A quest can play one of the game's own scenes, with the game's voice and its subtitles in every language.

```yaml
scenes:
  kirk_talk:
    copy: base\quest\minor_quests\mq017\scenes\mq017_streetkid_01_kirk_calling.scene
    exits:
      call_rejected: go_home     # this way out goes to another beat
```

| Key | What it is |
|---|---|
| `copy` | The game scene's path |
| `exits` | Optional: ways out of the scene that go to another beat, each with the beat. The others go on with the beat |
| `entry` | Optional: which way in, when the scene has several. Without it, the one the game's own quest uses |
| `at` | Optional: where it plays. `V` plays it around V; or a place in the world by its NodeRef, in quotes. Without it, a scene with V alone or a phone call plays around V, and any other where the game plays it |

Press **Copy Scene** on a scene's page, or **copy** beside a step that plays a scene on a quest's page; or, on the Storyboard, **+ Step > Copy a game scene**. Pick the quest and the beat, and the scene is added with a step that plays it. Making the quest copies the file into your project as it is.

The copy still belongs to its old quest in some ways. The beat's page lists them, the ones that can stop the scene first:

| It says | What it means |
|---|---|
| People put there by the old quest | They are only there while that quest runs. Without them the scene can wait and never start. Scenes with V alone or on the phone copy best |
| It plays at a place of the old quest | That part of the world may not be loaded. `at: V` plays the scene around V instead |
| It asks for facts of the old quest | Some ways through the scene may never open. A `set: game:<fact>` step before it can set one |
| It sets facts, or changes journal entries | That can change the old quest for the player, also after your mod is removed |
| Things in the world, sounds, rewards, save points | Worth knowing: they happen in your quest too |

EDGEquest changes nothing in the copy. Each step's **raw** link opens the scene in REDcode to read it; editing the copied file by hand is possible, and EDGEquest then keeps your version. A copied phone call keeps its caller, rings again when V rejects it unless you send that way out to a beat, and waits for a muted phone.

Your mod then carries a copy of a scene of the game. That is common in mods; say so where you share yours. **Not yet tried in the game.**

### How a line is spoken

A line can say how it is spoken, for voicing it later with EDGEwave:

```yaml
    - V: Here it is.
      voice:
        direction: Quiet and a little unsure, thinking aloud.
        say: "[quietly] Here it is."
```

`direction` is plain words for a voice actor or a text-to-speech service. EDGEquest adds the line's `id` itself when it makes the quest: leave it as it is, since a voice take is kept by it. If a line's `id` changes or goes all the same, the line takes its old take back the next time you make the quest or open EDGEwave's Voice Lines from the Storyboard, as long as its words are the same: EDGEquest puts the old `id` back.

**Tags in the line.** A line can carry ElevenLabs v3 delivery tags in square brackets, such as `[softly]` or `[sighs]`. They are spoken, and left out of the subtitle. EDGEwave converts them for other services:

```yaml
    - V: "[whispers] Home. Something feels different."
```

The subtitle reads "Home. Something feels different." Put quotes around a line that starts with `[`, as YAML reads a bare `[` as a list.

**Say, when the spoken words differ.** The line is the subtitle; `say` is what is spoken. Use `say` only when they should differ on purpose, for example when the spoken line tells more than the screen shows. While `say` is set, Generate speaks `say`: changing the line then changes only the subtitle. The beat page notes "Spoken words differ from the subtitle" when `say`'s words, without tags, are not the line's.

**Hearing a take.** On the beat page, **▶ F** and **▶ M** play V's female and male takes from EDGEwave; anyone else's line has one **▶**. They are greyed out until there is a take. A take made before the line changed still plays, as it was made.

**Voice in the game.** A line plays its voice in the game once its take is current and EDGEwave has made its `.wem` files: EDGEwave's `.wem` step, with the modder's own Wwise 2023.1.14, puts them in the project's `source\archive\mod\<author>\<quest>\vo`. Making the quest then writes a voice-over map (`loc\en-us\voiceovermap.json`) from each such line to its `.wem` files, and the `.xl` loads it under `localization: vomaps:`. V's line needs both takes, female and male; anyone else's one take serves both, as in the game's own maps. A voiced line lasts as long as its longer take. Any other line plays as text, with its subtitle, and the checklist says how many lines have a take but no `.wem` yet. Pack and install as usual: the `.wem` files go in the mod's archive. *Not heard in the game yet.*

### Choices

A choice is a list of options, each with its text and what follows. The short form lists the items under the option:

```yaml
    - choice:
        Look closer:
          - V: Huh. Same as ever.
          - go: look_closer
```

The long form gives the option a kind, with its items under `then:`:

```yaml
        Pay the doorman:
          pay: 500
          then:
            - V: Keep the change.
            - go: look_closer
```

An option with nothing after it (`then: []`) ends the scene, and the beat goes on with its next step.

| Key | What it does | In the game |
|---|---|---|
| `main: yes` or `main: no` | Yellow or white. Without it, an option that goes to a beat or sets a fact is yellow, as the game marks options that move the story on | Yellow text, or white |
| `lifepath: corpo`, `nomad` or `streetkid` | Only a V with that lifepath sees the option; for any other V it is not there at all (seen in the game, test 8) | The lifepath's tag in front of it |
| `check: { <attribute>: <difficulty> }` | V needs the attribute at that level. Attributes: `body`, `intelligence`, `reflexes`, `tech` (Technical Ability), `cool`. Difficulties: `easy`, `medium`, `hard`, `impossible` | The attribute's tag. Passed, it shows V's value (`15`), and the option can be chosen. Failed, it shows V's value over the number needed (`15 / 20`), and the option is dimmed and locked |
| `pay: <eddies>` or `pay: <difficulty>` | V pays on choosing it: that many eddies, or a price that grows with V's level | The price's tag; locked when V has too little. Choosing it takes the money |

One kind per option. Every choice keeps at least one option open to everyone, so no V is ever stuck.

The difficulty's number grows with V's level, on the game's own curves (`attribute_checks.curveset`):

| Difficulty | V at level 1 | V at level 40 |
|---|---|---|
| `easy` | 4 | 10 |
| `medium` | 5 | 15 |
| `hard` | 6 | 20 |
| `impossible` | 20 | 20 |

So at a high level, `hard` asks for 20, the top of the attribute scale. For a check most players can pass, use `easy` or `medium`.

A failed check in a dialogue looks different from a failed check on an object. In a dialogue, the option is dimmed and only its tag shows the fail colour. On a door or a container (Force Open), the whole prompt turns red.

## Facts

A fact is a number the game keeps in the save. Quests use them to remember what happened.

| Written | What it does |
|---|---|
| `set: looked` | Sets the quest's fact `looked` to 1 |
| `set: { fact: looked, to: 2 }` | Sets it to 2 |
| `set: { fact: visits, add: 1 }` | Adds 1 to it |

A fact you name is the quest's own: EDGEquest puts the quest's id in front (`door_mystery_looked`), so two quests never share one by mistake. To set one of the game's own facts, write `game:` in front (`set: game:some_fact`).

## Music and sound

A quest plays music and sounds by the game's **event names**, as the game's own quests do.

| Where | Written | What it does |
|---|---|---|
| A beat's steps | `music: <cue>` | Starts or stops a music cue |
| A beat's steps | `sound: <event>` | Plays a sound event on V |
| A beat's steps | `sound: <event>` with `on: "<NodeRef>"` | Plays it on a thing in the world |
| A scene's items, or an option's | `sound: <event>` | Plays a sound event on V at that point of the scene |

**Where a sound plays.** A sound plays on V unless a beat's sound step says `on:` a thing in the world, by its NodeRef, as RedHotTools shows it:

```yaml
      - sound: sa_airdrop_package_land
        on: "#ma_hey_spr_04_speaker"
```

The game's own quests do this for most of their sounds: 930 of the 1,377 sound nodes in their phases play on a placed speaker, a car or a crowd. In a scene, a sound plays on V, as V is the only one in EDGEquest's scenes so far.

**A sound on a thing waits until the thing has loaded.** Tried in the game on 2026-12-31 with V's radio (`on: "#q001_v_radio"`, right after `arrive: home`): walking in, the sound played from the radio as V arrived; coming straight from 95 m away, the radio was not loaded yet and nothing played. So since then, making the quest puts a wait before such a sound, as the game's own quests do: it plays as soon as its thing has loaded. The wait is on a side branch: the beat's next steps go on meanwhile, and a thing that never loads (V far away, or a NodeRef that is wrong) only loses its sound, not the quest. After the thing has loaded the sound waits a few frames more, about a third of a second: frames do not pass while the game is loading, so after a load or a fast travel the sound comes just after the game lets sounds play again, not into the loading screen. It can still come a second or two before the picture is back; for a sound that must be heard with the picture after a load, put a `wait:` of a few seconds before it. A place's trigger area can also be larger than it looks: V's apartment's (`#mq000_tr_vs_apartment`) also takes in the corridor outside and a floor below.

**Music cues.** The game's quests post their music as cues, one per moment: a cue whose name ends in `_START` begins it, and a matching `_STOP` ends it (`mus_q104_drone_flight_01_START`, then `mus_q104_drone_flight_02_STOP`). Start the music in one beat and stop it in each ending, or it plays on after the quest. A game quest's cues work outside that quest: q104's drone cues start and stop from a new quest (in-game test 6).

**Sound events.** Any of the game's sound events, such as `sa_airdrop_package_land`. EDGEquest knows the game's event names and puts a name it does not know on the checklist.

**Your own sounds.** A sound you make with EDGEwave's **Custom Sound** is a new event called `edgewave_<name>`, and a quest plays it like any other. EDGEwave adds it to the project's `source\resources\info.json` and copies the WAV beside it. To hear it in the game:

1. Switch on REDcode's setting `redcode.pack.redmod`: custom sounds are packed only as a REDmod.
2. Pack and Install.
3. Start the game again, with `-modded` (REDcode's **Run Game** does it). The game reads custom sounds when it starts.

A story that names an `edgewave_` sound the project does not have gets a checklist item: make it with EDGEwave's Custom Sound.

**The picker.** On the Storyboard, **+ Step** has **Music** and **Sound**, and every scene's add row has **+ Sound**. Click a sound's name to pick another. With EDGEwave installed, the picker searches the project's own sounds (first) and the game's events, and **▶** plays one before you pick it: a sound plays at once in VS Code, and a music cue plays in the running game through REDnode, since music lives in the game's sound banks. Closing the picker stops it. Without EDGEwave, you type the name. Some of the game's events mute or duck the whole game while you try them: if the game goes quiet, open the pause menu and come back. On the beat page, a sound step has an **on** box: empty is V, or type a thing's NodeRef.

## The checklist

Under `todo:`, EDGEquest lists what in the quest is still a stand-in, each with the EDGE tool that can do it:

```yaml
todo:
  - do: Voice the 4 lines in the scene at_the_door. Until then they show as text only.
    found: voice/at_the_door
    tool: EDGEwave
```

Each make updates the list, and an item ticks itself (`done: true`) once the thing is done. Items you or an assistant write by hand are kept as they are; write `done: true` to tick one. Open items never stop the quest from playing.

## What saving makes

Saving the story file makes the quest's game files in the project (setting `edgequest.makeOnSave`; or **EDGEquest: Make Quest**):

| File | What it is |
|---|---|
| `mod\<author>\<id>\<id>.questphase` | The quest's steps, as the game's quest nodes |
| `mod\<author>\<id>\<id>.journal` | The journal entry: title, description, objectives, map markers |
| `mod\<author>\<id>\scenes\<scene>.scene` | Each scene |
| `mod\<author>\<id>\loc\en-us\...` | The texts: subtitles and on-screen texts |
| `source\resources\<id>.archive.xl` | Tells ArchiveXL to add the quest to the game |

They are checked against each other, as **Check Quest Mod** does. Problems show in the Problems panel at their line in the story file. A made file you changed by hand is kept, not overwritten. **Made Files** lists them, and opens a phase or scene in plain words.

Then **Pack and Install** with REDcode, and load a save from before you installed the quest. ArchiveXL must be installed in the game.

## Two quests in one place

Two quests can wait at the same place. When V arrives, both scenes play, and the game merges their choices into one list. One quest's options may show a moment before the other's. Seen in in-game test 8: it is not a fault, but a reason to keep test quests apart.

## Happenings

A happening is a moment in the city that is not a quest: the journal never shows it, and it has no map marker. The game makes its own the same way, as its city scenes: a street performer, a vending machine being refilled. A happening is a file of its own, `<id>.happening.yaml`, beside the quests. **New Happening...** in the Project view's **...** menu starts one, and the Project view lists them under **Happenings**.

```yaml
happening: Radio static
id: hp_radio
author: yourname
stage: { area: "#mq000_tr_vs_apartment" }   # where V arrives: a game trigger area
appears:                  # when it may appear; each line is optional
  time: night
  chance: 50
repeat: { every: 24 }     # game hours before it may come again; or once
beats:
  arrival:
    steps:
      - sound: sa_airdrop_package_land
        on: "#q001_v_radio"
      - scene: thoughts
scenes:
  thoughts:
    - V: What was that?
```

| Key | Means |
|---|---|
| `happening` | Its name, for you |
| `stage` | Where it happens: `area:` a game trigger area, by its NodeRef in quotes. When V comes into it, the beats play. EDGEbuilder's stages, with props and people, come later |
| `appears` | When it may appear. `near:` another trigger area V must be in; `time:` `day` (06:02 to 22:00) or `night` (22:01 to 06:01); `after:` a fact that must be set; `until:` a fact that stops it for good; `chance:` a whole number from 1 to 100, drawn each time V arrives; `called: yes` waits for its start fact, `<id>_start`, which a quest or a REDnode package sets (it goes back to 0 as the happening begins, so each call brings it once). Facts take the happening's prefix as `set:` does, or `game:<fact>` for one of the game's |
| `repeat` | `once`, or `{ every: <game hours> }`: how long after its beats it may come again, once V has left the stage. 24 when not written |
| `beats` | What happens when V arrives, as a quest's beats, without an objective or a marker: `wait:`, `scene:`, `set:`, `music:`, `sound:`, and choices that `go:` to another beat. No `arrive:` (it begins when V arrives), and no `done` or `failed` (it is not in the journal) |

**On the Storyboard** a happening's header has a row of fields for its stage, `appears:` and `repeat:`; each saves to the file as it changes. Assistants set them with `quest_edit`'s `setHappening`.

**Out of sight.** A happening appears only while V is outside its stage, as the game's do: it waits until V has left before it may begin again, and V never sees it set itself up.

*Built on the branch `h1-happenings`; tried in the game before it comes to a release.*
