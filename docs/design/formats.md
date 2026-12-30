# Quest <span class="y">formats</span>

**Status: agreed with the owner on 2026-10-21** (written 2026-10-17 in Q0). What a quest is made of in the game files, how mods add one, and what must agree across files. Checked against the installed game (2.3x with Phantom Liberty) through `redcode-mcp` (REDbridge 0.10.0, WolvenKit 9.1.0), ArchiveXL's source and release notes, the community wiki, and two published quest mods (their file sets and behavior only). Anything not checked is marked *unverified*.

## The files

| File | Count in the game | What it is |
|---|---|---|
| `.quest` | 734 | A quest's top graph (`questQuestResource`). The game's root is `base\quest\cyberpunk2077.quest`; Phantom Liberty adds `ep1\quest\ep1_standalone.quest` (and a second file, `cyberpunk2077_ep1_standalone.quest`) |
| `.questphase` | 3,838 | A phase: a graph of nodes joined socket to socket (`questQuestPhaseResource`). Phases nest: a phase node points at another phase file |
| `.scene` | 8,553 | A dialogue or cinematic scene (`scnSceneResource`): actors, a scene graph (sections, choices, hubs, quest nodes inside the scene), the screenplay (lines and choice options) |
| `.journal` | 2 | The journal tree: quests, contacts and phone messages, codex, shards (onscreens), points of interest and more. Root `gameJournalRootFolderEntry`, nine folders |
| Onscreens `.json` | per language | Short texts by LocKey: journal titles, objectives, text messages (`localizationPersistenceOnScreenEntry`: `primaryKey`, `secondaryKey`, female and male text) |
| Subtitles `.json` | 3,800 in en-us | Spoken-line text by `stringId` (`localizationPersistenceSubtitleEntry`) |
| Voice-over maps | `voiceovermap.json` and `_1` per language (32,767 + 30,184 entries in en-us) | `stringId` to the female and male `.wem` file |
| Line lengths | `stringidvariantlengthsreport.json` per language | `stringId` to the female and male line length in seconds |
| Voice `.wem` | 102,158 in en-us | Named `<speaker>_<quest>_f_<id in hex>.wem` |
| Lip sync | `.anims` per scene and speaker, `<language>.lipmap` | Animation names `f_<ID IN HEX>` and `m_<ID IN HEX>` |
| World data | `.streamingblock`, `.streamingsector` | People, spots, trigger areas and markers a quest refers to by NodeRef |

## One id ties a spoken line together

Checked on `sq030_01_dam_meetup.scene`: for 50 of its 59 lines, the line's `locstringId` is also the subtitle `stringId`, the voice-over map `stringId` and the line-length `stringId`; the `.wem` name and both lip-sync names carry the same id in hex. Choice options use the same `locstringId` to subtitle join (13 of 14). Why 9 lines have no entries is *unverified* (likely unvoiced or unused lines).

## How a mod adds a quest

Through ArchiveXL's `.xl` file, without replacing game files. ArchiveXL documents these keys in its source and release notes rather than its README.

| Need | `.xl` key | Since | Notes |
|---|---|---|---|
| Start a new quest | `quest.phases`: `path`, `parent` | 1.9.0; parent a `.quest` from 1.15.0 | A phase whose parent is a `.quest` starts once per save, also in existing saves. ArchiveXL remembers that in a fact. Parent `cyberpunk2077.quest` is a scope covering the base game and Phantom Liberty roots (1.22.0) |
| Hook into a game phase | `quest.phases` with `input`, `output`, `intercept` | 1.9.0 | Input and output are node-id paths plus a socket. Conflicts with other mods hooking the same place are possible |
| Journal entries | `journal` | 1.4.0 | A partial journal tree, merged by path. Its root id must match the game's |
| Texts | `localization.onscreens` | 1.x | Merged by `secondaryKey` |
| Subtitles, voice, lip sync | `localization.subtitles`, `vomaps`, `lipmaps` | 1.4.3 | One file per language. No key for line lengths (Audioware fills that with a script); whether new lines need one is *unverified* |
| World data | `streaming.blocks` | 1.4.0 | A quest sector with trigger areas, spots and markers; communities from 1.17.0 |
| Scenes, facts | none | | A scene is reached by path from a phase; facts are set and tested by nodes |

New voice needs `.wem` files made with Wwise 2023.1.14 (the wiki calls this version a hard requirement). New lip-sync animation cannot be made from new audio; WolvenKit can copy a game line's animation. V has no lip sync.

**The voice-over map EDGEquest writes (EQ10, built 2026-12-04).** As the game's own maps are, read on 2.5 (`ep1\localization\en-us\voiceovermap_helmet.json`): a `JsonResource` whose `root` is a `locVoiceoverMap` with `entries` of `locVoLineEntry` (`stringId`, the line's `locstringId.ruid`; `femaleResPath` and `maleResPath`, Soft `ResourcePath`s to `.wem` files). A speaker with one voice names the same `.wem` in both, as the game's maps do for NPCs. EDGEquest writes `mod\<author>\<quest>\loc\en-us\voiceovermap.json` with an entry for each line whose take is current and whose `.wem` files (EDGEwave's `wem` in `voice.json`, under `source\archive`) exist, V's line only with both genders; the `.xl` lists it under `localization: vomaps: en-us:`, and only when there is an entry. The scene's `scnDialogLineEvent` lasts the longer take's length (from its WAV) plus 300 ms. *Unverified in the game:* that the line plays its voice, and whether a new line also needs a line-length entry (`stringidvariantlengthsreport.json`, which has no `.xl` key).

## What must agree across files

This is what `quest_check` will test.

| Link | Both ends | Status |
|---|---|---|
| Phase injection | `.xl` path and parent exist; input and output node paths and sockets exist in the parent | ArchiveXL source |
| Phase node and child phase | The child's input and output socket names match the phase node's sockets | Wiki guide |
| Journal | A node's journal path (`realPath`, `className`, `fileEntryIndex`) points at an entry in a loaded journal | Seen in both studied mods |
| Texts | Every LocKey a journal entry uses exists in the onscreens file of each shipped language | Seen; wiki |
| Dialogue | Each line and option id has a subtitle entry; voiced lines also a voice-over map entry and lip sync | Checked in the game |
| Scene actors | Section events use performer ids (`actorId × 256 + 1`), lines use actor ids, debug symbols list them | Wiki stub, *unverified* |
| Facts | Same name in every node that sets or tests it; unique per mod; writes to the game's own facts flagged | Seen in a mod |
| World | Every NodeRef a phase or scene uses is registered by a loaded sector; the phase's prefab ref matches the block's | Seen in a mod |
| Images | `imageId` and avatar ids exist as TweakDB records | Wiki guide, *unverified* |

## Two quest mods studied

| | A Judy side quest (Californication, Nexus 7833) | Jobs of Night City: Trauma Team (Nexus 7427) |
|---|---|---|
| Approach | The game's own quest files | A CyberScript datapack: JSON missions run by a CET mod |
| Files | 10: three phases, two scenes, a journal, onscreens, a subtitle file, a world sector | 50 JSON scripts, 69 WAV voice lines (Audioware), a vehicle and workspots |
| How it starts | Fills slot 3 of a separate quest framework by the same author (not studied yet) | CyberScript's own triggers |
| People | Reuses Judy's spawn entries and game animations | Spawns NPCs at runtime |
| Scene | A game scene copied and edited | CyberScript's dialogue UI |
| What to avoid | Replaces a whole game subtitle file (conflicts, English only); hand-picked text keys; writes the game's own facts | Depends on a framework that may be broken on the current game (owner) |

## Saves and live reload

| Question | What is known | Status |
|---|---|---|
| Are facts saved? | Yes; an unset fact reads 0 | Wiki |
| A new quest after removing and reinstalling the mod | ArchiveXL's start fact stays in the save, so the quest does not start again | ArchiveXL source; effect inferred |
| A save whose running phase file is gone | No source | *Unverified* |
| Reloading archives in a running game | RedHotTools reloads archives and asks ArchiveXL to reload; WolvenKit has a hot reload button | RedHotTools source |
| A running phase or scene picking up changes | Not documented; reloading then loading an earlier save should work | *Unverified* |

## Places, map markers and arriving (Q2 study, 2026-10-21)

What a new quest needs to send V somewhere, checked against the game files, the Judy mod and ArchiveXL's journal source.

| Question | Finding | Status |
|---|---|---|
| Where a map marker's position comes from | `base\worlds\03_night_city\_compiled\default\03_night_city.mappins` (`gameMappinResource`): 4,337 compiled positions, plus 41 GPS and 5 multi-position entries. Each is keyed by the **journal path's hash** (Murmur3, seed `0x5EEDBA5E`, of the full path), not by a NodeRef. 4,266 of them match a journal path in the game, so every game marker has a known name, quest and world position | Checked in the game |
| A new quest's marker | Has no compiled position. ArchiveXL fills it in when the game asks, from the NodeRef in `reference`: that node's transform plus `offset`. ArchiveXL's source also reads "no NodeRef: `offset` is the world position", but **in the game a marker with no NodeRef shows at the world's origin**: the game never asks ArchiveXL (no "Cooked mappin" line in its log), and ArchiveXL has already cleared the offset. The game's own static markers all stand on a node (3,257 compiled, 44 without a node and without a compiled position) | In-game test 2026-10-22 (ArchiveXL 1.27.4) |
| What EDGEquest does | A place is a game map marker. The quest index keeps each marker's NodeRef and offset (`#mq055_mp_megabuilding_apartment`, `0 0 0.5` at V's door); the new marker uses both. **The marker showed at V's door, with its GPS route**, so ArchiveXL resolves the node while V is far away (it reads the node's transform from the world's static data) | In-game test 2, 2026-10-22 |
| V's distance to a node (`questDistanceComparison`) | `questObjectDistance`: a `questUniversalRef` with `refLocalPlayer` 1, and `nodeRef2`, compared with a `questValueDistance`: 2,130 uses with V, 399 to a node a marker also uses. The ones looked at measure to **entities** (the vehicle offers' `_mp` nodes are `worldEntityNode`s: the cars); the rest are *unchecked*. V's door marker node is in no quest sector: a map spot with no entity. **V within 10 m of it never fired.** Not used | In-game test 2, 2026-10-22; the world sectors |
| How game quests wait for V at a place | V inside a trigger area: `questTriggerCondition` with `isPlayerActivator` 1, `type` `IsInside` (or `Entered`), `triggerAreaRef` the area's NodeRef. mq055 shows the door marker, then waits until V is inside `#mq055_tr_megabuilding_apartment`. The Judy mod does the same with its own area | The game, the Judy mod |
| Where trigger areas live | In **quest prefab sectors** (`quest_*.streamingsector`: 2,404 in Night City, 381 in Dogtown, 2 in the main menu). A node's path names its prefabs: `$/.../#mq000_pr_apartment/#mq000_tr_vs_apartment`. Such a sector is loaded only while a running phase lists the prefab in `phasePrefabs` (`questQuestPrefabEntry`). 10,221 trigger areas; game phases list the outer prefab (503 aliases) or an inner one (541). **Game 2.5 through REDbridge 0.11.0 (2026-10-27):** a sector's node entries (`worldCompiledNodeInstanceSetupInfo`) no longer carry the path, only `globalNodeId.hash`: FNV-1a 64 of the full path with every `#` left out. The streaming block's descriptor names the sector's prefab (`questPrefabNodeRef`, `$/.../#mq000_pr_apartment`), and a trigger node's `debugName` gives its alias (`{mq000_tr_vs_apartment}`; copies `{mws_wat_03_tr_start_}_003` for `#mws_wat_03_tr_start_003`, though some real aliases keep a doubled `_`). The hash checks a name only for a node right in its prefab (7,733 of 12,310). 10,795 areas; 5,702 of the 5,723 that game phases wait in are found. Where no phase lists a prefab on the path, the index gives the sector's own prefab (*inferred*: it is what loads the sector) | The game's world |
| What EDGEquest does to arrive | Waits until V is inside the place's trigger area, and **lists the area's prefab in the phase's `phasePrefabs`**, as the Judy mod lists `#dlc6_apart_judy_apartment`. The area is the place's `area:`, or the one the game's own quest waits in after showing that marker (2,417 of the 4,266 markers have one). The template uses V's apartment quest's `#mq000_tr_vs_apartment` (prefab `#mq000_pr_apartment`, which also holds a stash scene object) rather than the romance quest's (its prefab also holds a bottle) | Q2 test 3 |
| GPS distance to a marker (`questMappinGPSComparison`) | Needs no node, only the marker. The game uses it only at 1,000 m and more (courier timers). **It did not fire at 10 m** in test 1, though the marker there was at the origin, so the test was not fair to it. Not used | In-game test 2026-10-22 |
| Subtitles through ArchiveXL | An `.xl` `localization: subtitles:` entry is loaded as a **subtitle map** (`localizationPersistenceSubtitleMap`: entries of `subtitleFile` and `subtitleGroup`), like the game's `base\localization\en-us\subtitles\subtitles.json` (3,538 entries, group `quest` for quest scenes, files named after their scene). A file of lines listed there directly fails to load ("Resource … failed to load" in ArchiveXL's log). Game scenes keep only `db_db` text in `locStore`; the text players see comes from the subtitle files | In-game test 2026-10-22, ArchiveXL source, the game |
| Game NodeRefs from a quest's own prefab | A phase lists its world prefabs (`phasePrefabs`, for example `#mq026_pr_smuggler`); its trigger areas and spots live there. They are in quest prefab sectors (above). Whether another phase listing the prefab brings them in while their own quest is not running is *unverified* | Q2 test 3 |
| The Judy mod's places | Its own sector, added through `streaming.blocks`: a trigger area, two AI spots and a static marker, NodeRefs under a game prefab's path. Its markers point at those NodeRefs with a 0.5 m height offset | Seen in the mod |
| `fileEntryIndex` in a journal path | The position in the path of the entry that owns the file: the quest (`quests/minor_quest/mq026_conspiracy/...` is 2; the Judy mod's `quests/main_quest/prologue/nq_californication` is 3) or the contact (`contacts/judy/...` is 1). Default -1 | Seen in the game and a mod |
| A scene's place | `sceneLocation` is a `scnWorldMarker`: a NodeRef (5,036 scene nodes in the game) or a tag. **The tag `around_player` (156 uses) plays the scene wherever V is**, so a scene with V alone or a phone call needs no place | Checked in the game |

## Trigger areas and sectors (Show in Sector View, 2026-12-30)

What Show in Sector View needs to draw a place in REDcode's 3D sector view, read from game 2.5 through REDbridge 0.25.0 on 2026-12-30 (probe scripts in the session's scratchpad; V's apartment area `#mq000_tr_vs_apartment` as the worked example).

| Question | Finding | Status |
|---|---|---|
| Where a trigger area's shape is | `worldTriggerAreaNode.outline` (`AreaShapeOutline`). In game 2.5 its `points` hold the class default, a 2 m square, and the real shape is in its `buffer`: a `uint32` count, then that many points as four floats (x, y, z, 1) local to the node, then one float, the height. V's apartment: 6 corners, 3.66 m high (its `height` field says 2, the default). All 10,797 areas in the index read; 140 have no buffer and the default square and height, so EDGEquest gives them no shape | The game's world |
| From local to world | The node data entry's `transform` (position, orientation as a quaternion `i j k r`) and `scale`: each corner is scaled, turned and moved. V's apartment's corners then lie round its map marker (`-1382.88, 1270.62`) | The game's world, unit-checked |
| Which sector holds a place | REDbridge's `sector.find` with a box round a point lists 168 sectors near V's apartment, as their streaming boxes are load ranges far larger than the sector. The sector's **grid** decides: each grid number is the position divided by the cell's size, rounded down. A cell is **32 m for an interior sector and 64 m for an exterior one at level 0**, doubling with each level (checked on the medians of eight sectors' placed things). V's apartment is in `interior_-44_39_3_0` (1,116 things at the apartment's height) and `exterior_-22_19_1_0` | The game's world |
| The quest sector | A trigger area lives in a quest prefab sector (`quest_adca550d8d6c41f5.streamingsector` for V's apartment), which holds only the quest's own nodes; the interior or exterior sector holds the building. EDGEquest opens the building's sector and draws the area there from its world corners | The game's world |

## The smallest scenes (Q2 study, 2026-10-21)

A scan of 4,627 of the game's 8,612 `.scene` files (the rest were missed: REDbridge gives at most 5,000 files a search, found 2026-12-16; 4 failed to read): 102 have V as the only actor, 96 of them with a choice. The smallest with lines and a choice is `mq017_streetkid_chicken_test.scene` (2 lines, 4 options); the smallest phone call is `courier_sandbox_holocall_ambush.scene` (5 lines). What a scene with V alone holds:

| Part | Content |
|---|---|
| Actors | `playerActors`: one `scnPlayerActorDef`, `findInContext`, contextual name `Player`, record `Character.Player_Puppet_Base`. `actors` is empty |
| Graph | `scnStartNode` → `scnSectionNode` (dialogue line events) → `scnChoiceNode` → … → `scnEndNode`. Node ids are small numbers; an output socket is `(name, ordinal)`, and a choice's option *i* leaves from socket `(0, i)` |
| Lines | A section's `scnDialogLineEvent` has `screenplayLineId`, `startTime` and `duration` in ms, `voParams` (`Vo_Context_Quest`, `Vo_Expression_Spoken`). A screenplay item's id is its place in its own list: line k is `k*256+1`, option k is `k*256+2` (all 9,591 lines and 1,897 options in 141 sampled quest scenes, 2026-10-22). The game finds an item by that id: in-game test 3 numbered lines and options with one shared counter, so the options pointed past the end of their list; the choice showed no text and choosing it crashed the game |
| Text | `screenplayStore` lines and options point at a `locstringId`; `locStore` maps it per locale (`db_db`, `en_us`, …) to a variant and its text |
| Performers | `debugSymbols` lists each performer: V's `#player` is performer id 1 for actor id 0, so **performer = actorId × 256 + 1 holds** |
| Entry and exit | `entryPoints` `Start 0` and `exitPoints` `End 0`, which become the phase's scene node sockets. **A scene branches its quest by its exits:** each exit point names an `scnEndNode`, and the quest's scene node has an output socket of the same name. 375 of 392 scene nodes in 300 side and minor quest phases have several outputs (2026-10-23); `mq000_03_secret_room.scene` has exits `try_get_inside`, `whats_this`, `dont_believe` and `End 3`. End nodes are `Terminating` or `NonTerminating`. EDGEquest makes a `go_<beat>` exit per beat a choice goes on to |
| Other | Empty workspots, props, effects; an `interruptionScenarios` default; `resouresReferences` lists the lip sync anim set; `sceneCategoryTag` (`minorQuests`, `other`, …) |
| A phone call | The caller is a `scnActorDef` (`spawnSet`); their lines have `isHolocallSpeaker` 1 and `Vo_Expression_Phone`. The rest is under [Phone calls](#phone-calls-q2-study-2026-12-16) |

### Choice options

How the game marks an option, from 2,722 options in 579 sampled scenes and the game's scripts (`questCondition.swift`, `rpgManager.swift`), 2026-10-29, game 2.5:

| Part | Content |
|---|---|
| Colour | `scnChoiceNodeOption.type` is a `gameinteractionsChoiceTypeWrapper` whose `properties` are bits of `gameinteractionsChoiceType`: `QuestImportant` 1 (yellow), `Blueline` 256, `Pay` 512 (`AlreadyRead` 2 is set by the engine as an option is chosen). 1,433 options had 1, 1,147 had 0, 72 had 257, 68 had 256 |
| Blue tag | `bluelineCondition`: a `questStatsCondition` with `questLifePath_ConditionType` (`LifePath_ScriptConditionType`, `lifePathId` `LifePaths.Corporate`, `.Nomad`, `.StreetKid`) or `questBuild_ConditionType` (`Build_ScriptConditionType`: `buildId` `PlayerBuilds.Solo` (Body), `.Netrunner` (Intelligence), `.Techie` (Technical Ability), `.Reflexes`, `.Cool`; `difficulty` an `EGameplayChallengeLevel`; `comparisonType` `CO_GreaterEq`, or `CO_Lesser` for the option shown to V below it; `questAssignment` a content assignment whose power level picks the number from the `attribute_checks` curves); or a `questPaymentCondition` with `PaymentFixedAmount_ScriptConditionType` (`payAmount`) or `PaymentBalanced_ScriptConditionType` (`difficulty`, `questAssignment`), `payWhenSucceded` 1 takes the money. Both `entityRef`s are a `questUniversalRef` with `refLocalPlayer` 1. The dialogue UI shows a failed blueline with its fail background |
| Showing it | `questCondition` hides an option when false: 489 options, mostly fact tests. Some lifepath options repeat the lifepath test there (`sq012_07a_conclusions.scene`) |
| Other | `iconTagIds` (`ChoiceCaptionParts.SitIcon`, `JackInIcon`, …) for action options; `isSingleChoice` (157); `timedParams` (timed choices, rare); `gameplayAction` (`Interactions.Inspect`) |

EDGEquest writes yellow from the story (worked out or `main:`), a lifepath as both blueline and quest condition, a check with `DeviceContentAssignment.Autoscaling` (power level `Character.ScaleToPlayerLevel`), a payment with `Pay` set too. In-game test 8 (2026-11-03) confirmed that paying takes the money and that a failed check shows locked; on 2026-12-04 a passed check (Body medium, 15 needed, V's 15) could be chosen and the quest went on (dimmed, `15 / 20`: V's value over the number needed; a passed check shows V's value alone). On the same day, with V's lifepath set to Nomad, the Corpo option was hidden.

## Copying a game scene (Q2 study, 2026-12-17)

Of 4,069 game scenes read (the contacts' own and the `versions` folders left out), 514 have V alone or on the phone, and 226 of those carry nothing of their old quest: no facts, journal entries, rewards, places or sounds. 145 of the clean ones are in files named for a call or a briefing. In a sample of 167 of all scenes, people come mostly by context (150), a community (124) or a spawn set (85); the scene brings its own in 46 places. Half of the sample have one way in (85), and 92 have one way out; 16 have none, so a quest could never go on after them.

## Phone calls (Q2 study, 2026-12-16)

Every scene of the game outside its `versions` folders was read on game 2.51: 384 scenes talk to the phone, beside the contacts' own 88.

| Part | What the game does |
|---|---|
| The contact's side | `base\quest\holocalls\<who>\<who>_holocall.questphase` and its scene, running from the start of the game (`holocall_initializers`). They wait for facts, ring, show the picture, hang up and answer with facts. 64 of the 88 contacts have a figure to show (a `spawnSet` actor, such as entry `judy_holo` at `#judy_holo`); the others are voice only or belong to one quest |
| The facts | `holo_<who>_calls_v_start_activate` 1 rings; `..._rejectable` 1 lets V reject; then `..._start_done` 1 (V answered) or `..._rejected` 1. `..._end_activate` 1 hangs up, and `..._end_done` 1 says it is over. The quest puts each answer back to 0. `<who>` is nearly always the folder's name (`frank` is `frank_nostra`, `sandra` is `sandra_dorsett`). Phantom Liberty's contacts do not read `rejectable` |
| Asking again | The contact's phase drops a start it cannot do. The quest's scene waits 2 s, then until no call is being set up (`holo_setup_active`, `holo_setup_started` and its own start below 1) and content is not locked, waits 2 s more and sets the start fact again; a `scnCutControlNode` stops this once V answers |
| The caller in the quest's scene | Always `acquisitionPlan` `spawnSet` on the contact's own figure, with their voice tag and a lip sync set listed (all 391). V is the actor after them |
| Lines | The caller's: `isHolocallSpeaker` 1, `Vo_Expression_Phone`. V's: 0, `Vo_Expression_Spoken` |
| Interrupted | The scene has a second interruption scenario, `Holocall` (id 2, queue `holocall_queue`), which a `scnInterruptManagerNode` switches on when V answers (the 6 m rule off, and interruption itself on with `scnToggleInterruption_InterruptionOperation` `enable: 1`) and off before hanging up (the 6 m rule on again). Read in `sq026_02_holocall_judy.scene` on 2026-12-29, after EDGEquest's first build had written `enable: 0` and a fight during a call changed nothing (test 11 step 7). It starts on `holo_interrupt_call` above 0. The quest's scene node then has the outputs `Holocall INT`, which sets the end fact, and `Holocall RET`, which sets the start fact: the caller hangs up and calls back (382 of 393 call scene nodes) |
| Rejected | The scene ends by its own exit (`rejected_out`), and the quest goes on, usually with a text message |
| Muted | The phase tests `questPhoneMuted_ConditionType` before the scene: group `fixer_briefs_and_debriefs` in 216 places, `ncpd_dispatcher` in 18, none in 2 |
| Where | 346 of the call scene nodes name a marker node, 47 use the tag `around_player` |

EDGEquest writes this, with `around_player`, no mute group, and a wait that leads back to the muted test for a call that was rejected or muted.

## Music and sound in quests (Q4 study, 2026-10-24)

A sample of 300 of the 3,837 quest phases and 150 of 4,627 scenes (the game has 8,612), read through REDbridge on game 2.31:

| Where | Class | Fields | Seen |
|---|---|---|---|
| Phase | `questAudioNodeDefinition`, type `questAudioEventNodeType` | `event`, `isMusic`, `musicEvents`, `events`, `switches`, `params`, `objectRef`, `isPlayer`, `emitter` | 143 nodes in 36 phases |
| Phase | type `questAudioMixNodeType` | `mixSignpost` | 144 |
| Phase | types `questAudioSwitchNodeType` (`switch`, `isMusic`), `questAudioMusicSyncNodeType` | | 2 and 1 |
| Scene | `scnAudioEvent` | `audioEventName`, `emitterName`, `ambientUniqueName`, performer | in 24 of the 150 scenes |

Music is posted as cue events per quest: `mus_q001_v_meets_dex_01_START_intro_dialogue_choice`, `..._02_take_the_chip` to `..._05_STOP_end_silent`; `mus_q104_drone_flight_01_START` and `_02_STOP`. Sound events are names such as `sa_airdrop_package_land`; scene events are mostly a performer's foley (`q004_sc_06_v_stands_up`). The two switches seen set `radio_station`. *Unverified:* whether a cue plays well outside its quest, and what the mix signposts do.

**Where a phase's sound plays (every phase, game 2.5, 2026-12-04, for EDGEquest #7).** Of 1,377 `questAudioEventNodeType` nodes: 930 play on an object, through `objectRef`, always `type` `EntityRef` with a world NodeRef (`#ma_hey_spr_04_speaker`, a placed speaker; `#ue_metro_com_train`; `#mws_com_trauma_team_av_model`; a community's NodeRef with an entry in `names`, such as `cyberpsycho`; a few with `sceneActorContextName`); 148 on V (`isPlayer` 1); 11 are music; 288 name neither. 116 also set `emitter`. EDGEquest writes `on: "<NodeRef>"` as `objectRef` with that NodeRef and `isPlayer` 0. *Unverified in the game:* that a sound on such a node plays while it is loaded, and nothing when it is not.

## City scenes: how the game stages happenings (study, 2026-11-02)

The game's random happenings in Night City are quest phases with no journal entry. Read through REDbridge 0.11.0 on game 2.5, with EDGEquest's own describer.

| Folder under `base\open_world\` | What it holds |
|---|---|
| `city_scenes\` | **City scenes**, the game's own name for them: 113 `.questphase`, about 1,171 `.community`, 8 `.scene` (4 scenes, each also in a `versions\gold\` copy). About 90 templates under `templates\combat\` and `templates\noncombat\` (a vending machine being refilled, a street performer, a highway patrol, gangs at a barbecue), a phase per district, and the root `open_world_city_scenes.questphase` |
| `street_stories\` (`sts_`), `mini_world_stories\` (`mws_`), `minor_activities\` (`ma_`) | Other open-world content, also as quest phases (not studied yet) |

How they fit together:

| Level | What it does | Seen in |
|---|---|---|
| Root | Starts every district phase, unless the fact `disable_city_scenes` is on (only the game's own test quests set it), and ends at `q115_point_of_no_return` | `open_world_city_scenes` |
| District | Waits until V is inside the district's content trigger area, then starts every instance at once. Each instance is an **inline copy** of a template, not a link to the template file (no phase node in the two districts read names a file), with its own world prefab in `phaseInstancePrefabs` (53 instances in Little China, 63 in the Glen). Each is behind a gate, open at first | `cs_wat_lch_phase` (1,307 steps), `cs_hey_gle_phase` |
| Instance | **Appears out of sight:** waits until V is *outside* its reset area (`cs_tr_reset`), then switches on its prop variant (`questTogglePrefabVariant`), clears the crowd from its stage (`questCrowdManagerNodeType_EnableNullArea`) and switches on its community (`questSpawnManager`, `questCommunityTemplate_NodeType`). **Is seen** when V is inside the area *and looks at* one of its people (`questTriggerCondition` with `questCameraFocus_ConditionType`). Then it sets its `_triggered` fact and the group's `_disabled` fact, which hides the group's other instances, waits (30 minutes or 24 hours of game time), waits until V is outside again, and clears away. Its gate closes | Every instance read |
| Rotation | Counts the instances seen; at 11 the counter resets and every gate opens again | Little China's intervention group |

| Part | Class and fields | Seen |
|---|---|---|
| The people | `.community` (`communityCommunityTemplate`): spawn entries, each with a `characterRecordId` (`Character.WorkerMaleDE`), a list of appearances, and time periods (`hour` Day or Night, `quantity`, `markings` that name the AI spots in the world where they stand) | `cs_workers_break.community`: three workers by day at spots marked `cs_worker` |
| The props | A prefab with variants, switched on and off by the phase | Every template read |
| A scene, when there is one | V alone with one choice option at a scene marker, played over and over while a fact is on (`cs_warm_hands_on`; by its names, V warms their hands at a homeless camp's fire). It has a workspot for V and the scene category `cityOpenWorld` | `cs_homeless_trashcan_player_scene` |
| Waits | 49 game-time waits, 31 real-time waits, 151 trigger area conditions, 46 "V looks at" conditions, 36 "has spawned" conditions in Little China | `cs_wat_lch_phase` |

*Unverified:* what `city_scenes_advanced_spawning_system_enabled` changes; what `unfreezingTriggerNodeRef` on a phase node does (0 on every instance read); whether a mod's phase can use `phaseInstancePrefabs` as the game does.

## Arrivals near V: MaxTac and dynamic spawns (study, 2026-11-03)

Read from the game's TweakDB and REDnode's game API types (game 2.5); nothing here is tried in game yet.

| What | How the game does it |
|---|---|
| MaxTac at the top wanted level | **Not a quest or a scene:** the police system (the `PreventionSystem` script and the native `gamePreventionSpawnSystem`). Each faction's heat stages are TweakDB records (`gamedataPreventionHeatData_Record`, 38): a unit pool, how many, spawn ranges. Only the top stage of `PreventionData.NCPD`, `NCPDLowSec` and `KurtzArmy` sets `avRecord`: `Vehicle.max_tac_av`, spawned 5 to 100 m from V at any angle (`avSpawnDistanceRange`) |
| The MaxTac AV | `Vehicle.max_tac_av`: entity `av_zetatech_surveyor_basic_01_ep1.ent`, appearance `zetatech_surveyor__basic_maxtac_camo_01`, tags `Av` and `MaxTac`, and `preventionPassengers`, the four MaxTac characters who drop out (rifle, mantis blades, netrunner, sniper) |
| Calls behind it | `gamePreventionSpawnSystem` (native): `RequestAVSpawn(record, distanceRange, useOffTrafficPoints)`, `RequestAVSpawnAtLocation(record, location)`, `RequestUnitSpawn(record, transform)`, `RequestChaseVehicle`, `RequestRoadBlockadeSpawn`, and despawns. REDnode's `api` reaches them. *Unverified:* whether they work outside a police chase, and whether the passengers then act as police (hostile, raising the wanted level) |
| A quest spawning near V, wherever V is | `questDynamicSpawnSystemNodeDefinition` with `questDynamicVehicleSpawn_NodeType`: `VehicleData` (records of `gamedataDynamicVehicleData_Record`, a vehicle with weighted characters, such as `DynamicSpawnSystem.courier_chase_scavs_bike_ma` for delivery chases), `waveTag`, `spawnDirectionPreference`, `distanceRange`; and despawn types. *Unverified:* whether it can bring an AV |
| Trauma Team AVs | `Vehicle.av_trauma` and quest copies; Phantom Liberty adds a Trauma Team look for the Militech Manticore AV (`ep1\vehicles\appearances\special\militech_manticore_trauma_team.app`). In `ma_hey_spr_12` the AV is a placed world object that the activity's phase switches on and off; it does not fly in |
| What a story scene can stage (`sq024_05b_trauma_team.scene`, read 2026-11-03) | **The scene brings its own cast:** 27 actors, each spawned by the scene itself (`spawner`, `spawnSet` or `community`), cars among them. **Vehicles move inside the scene:** quest nodes in the scene drive cars along splines (`questVehicleNodeDefinition`, `questMoveOnSpline`, `#sq024_spl_big_crash_player_spline`). **Synced animations** move people and a vehicle together (`sq024_05b_trauma_team__quadra_type66.anims`, `__villefort_columbus.anims`). People **get out of vehicles** (`scnUnmountEvent`, 9). VFX events (4), sounds, 70 skeletal animations, lines and choices. The AV itself is not an actor in this scene: bystanders play `av_reaction` animations to it. A scene where an AV lands and its crew jump down is *not found yet* |
| The prologue's Trauma Team arrival (q001 `00c_rescuing_girl`, read 2026-11-03) | **Made of animations.** The AV: `synced__q001_00c__trauma_av.anims` (landing with the soldiers, two variants of 7.9 s; arriving 7.3 s; leaving 15 s; an idle). The medic's pack: `synced__q001_00c__trauma_pack.anims` (arriving with a medic 7.8 s, leaving 27.3 s). The crew: `q001_00c_trauma_arrives_male_average.anims` (13 idle, shift, look and point loops for two medics and two soldiers), with idle workspots under `base\workspots\quest\main_quests\prologue\q001\q001_00c_rescuing_girl\`, and stretchers. Synced files play people and a vehicle or prop together from one reference point. **The scene** (`base\quest\main_quests\prologue\q001\scenes\q001_00c_rescuing_girl.scene`) has the arrival as its own part, entry `q001_trauma_arrives_in` and exit `q001_trauma_arrives_out`: the AV flies in (10.9 s, dust and sound, a pilot's line), lands (7.9 s), the two soldiers jump down with it and the medics come with the stretchers and the pack (14.2 s), then idles, pointing and the leaving (36.5 s, Sandra on the stretchers). Its actors `AV`, `tt_soldier1`, `tt_soldier2`, `tt_medic1`, `tt_medic2` come from the prologue's community `#q001_com_trauma` in the world; its props (stretchers, pack, defibrillator, the soldiers' guns) are spawned by the scene itself (`scnSpawnDespawnEntityParams`: `specRecordId`, `appearance`, `spawnMarkerNodeRef` `#q001_00c_sm_rescuing_girl_props`, `spawnMarkerType` Global, `spawnOffset`). The Trauma Team AVs in TweakDB are Zetatech Atlus (`base\vehicles\special\av_zetatech_atlus_basic_02.ent`) or quest entities (`q001\entities\av_trauma.ent`); MaxTac's is a Zetatech Surveyor |
| Where a scene plays | A phase's scene node places the scene at a `scnWorldMarker`: a NodeRef or a tag. Inside a scene, markers are `Local`, `Global` or `Entity` (relative to an entity), and actor placement (`scnRidActorPlacement`) can be `SceneOrigin`, `Actual` or `Player`. *Unverified:* whether a scene can play around V with no marker placed in the world |

## Tools that already edit quests

WolvenKit edits `.questphase` and `.scene` as node graphs (since 8.12.1, reworked in 8.17.0): add and connect nodes, a scene editor with a timeline, dialogue import from JSON (9.0.0), copying game lip sync. It has no undo yet. Whether it opens `.quest` as a graph is *unverified*. EDGEquest's place next to it: the story layer, checks across files, and assistants; raw graph editing stays in WolvenKit and REDcode's CR2W editor.

## Sources and credits

ArchiveXL by psiberx (source, release notes, `QuestBaseScope.xl`); WolvenKit and its wiki; the Cyberpunk 2077 modding wiki (quest guides on facts, sockets, text messages, holocalls, Johnny scenes, custom voice lines, lip sync, shards, communities, NodeRefs); RedHotTools by psiberx; Audioware docs; the authors of the two studied mods.
