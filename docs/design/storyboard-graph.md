---
title: "Study: the Storyboard as a graph"
---

# Study: the Storyboard as a graph

The owner asked on 2026-12-26 for a short study, on a branch of its own (`study/storyboard-graph`, merged into main on 2026-12-29 at the owner's word): can the Storyboard take the general style and approach of EDGEfactory's canvas (graph paper, blocks that connect)? The owner's ideas to try: keep the board above and the beat's page below, with graph paper and draggable blocks; or a drawer for the page that slides up from below, with a settings button on each block; or only the paper and the block style, with the layout fixed as now.

All three are built on the branch and can be switched while the Storyboard is open (**Beat page** at the top right). This page says what was tried, what it looks like, and what the owner needs to decide. Nothing here is on `main`.

## What EDGEfactory's canvas is

Read from EDGEfactory's `media/canvas.css`, `src/webview/canvas.ts` and `geometry.ts` (0.16.2) and its `docs/canvas.md`.

| Part | How it works there |
|---|---|
| Graph paper | Two grids drawn as CSS gradients: a fine line every 16 px, a stronger one every 80 px. They move and scale with pan and zoom, and the fine lines go when zoomed out below 50% |
| Blocks | 240 px wide. The EDGE shape (the top right and bottom left corners cut, as REDnode's windows), drawn behind the block so its ports are not cut off. A 32 px title bar with a yellow square, the title and a settings button. Selected: a yellow title bar and rim |
| Ports and wires | Inputs down the left edge, outputs down the right, one 24 px row each, coloured by what they carry. A wire is a curve that leaves to the right and arrives from the left. Drag from an output to an input to wire; drag a wire off to take it out |
| Moving | A block is dragged by its title bar and snaps to the 16 px grid. Positions are kept in the pipeline file; the view (pan and zoom) per PC |
| Drawers | The Blocks and Pipelines drawers slide in from the left; a block's settings panel slides in from the right (its settings button, or a double-click) |

## What the branch tries

| Part | In the study |
|---|---|
| Graph paper | EDGEfactory's grid, as it is, behind the board |
| Blocks | A beat is a block in the EDGE shape: the objective in the title bar, the settings button opening the beat's page, then a line with the beat's name, scenes and lines, then its badges (to do, the quest succeeds or fails, nothing leads here). An ending's rim is green or red |
| Ports | One port in, at the title bar's left. One port out per **way out** of the beat: each option of its scenes (yellow or white as the game shows them), a copied scene's exits, and **then**: what follows, unless every option leaves or the quest ends there. A wired port is filled; one not wired is hollow ("the scene goes on", or "the quest stays open here") |
| Wires | Coloured as the ports: then grey, options cyan or yellow, a copied scene's exits dashed. The choice's words are now on its port, not on the arrow |
| Wiring by drag | Drag a port onto another beat to send that way out there; drop it on the paper to take the wire out. It makes the same edits as the beat page's pickers (`go`, `then`, `exit`), so nothing new is written to the story file, and the MCP server's `quest_edit` already does the same |
| Moving blocks | A block is dragged by its title bar and snaps to the grid. For the study the places are kept only in the page's own state; **Layout** lays the board out afresh |
| The beat's page | Below the board as now, in a drawer from below, or in a drawer from the right. The settings button or a double-click on a block opens it; ✕ or Esc closes it |

## Pictures

The same 7-beat sample story in each, drawn from the branch by a harness in Edge with the REDnode HUD theme's colours (not yet in VS Code itself).

**Before (main):** cards and arrows, the choice's words on the arrows.

![The Storyboard on main](storyboard-graph/before.png)

**Below the board, as now:** graph paper, blocks and ports. The board pane keeps its height, so seven beats fit at about 60%.

![Blocks with the beat page below](storyboard-graph/below.png)

**Close up:** the selected beat's yellow title bar, the settings button, its options as ports.

![A block close up](storyboard-graph/close-up.png)

**Drawer from below, closed:** the board takes the whole page and seven beats show at about full size.

![The board with the drawer closed](storyboard-graph/drawer-closed.png)

**Drawer from below, open:** the beat's page keeps the full width; the board fits the half left above it.

![The drawer from below, open](storyboard-graph/drawer-up.png)

**Drawer from the right, open:** the board keeps its height, but the page is 560 px wide, so its rows wrap.

![The drawer from the right, open](storyboard-graph/drawer-side.png)

**A scripted check of the drags** (the green lines are what the page sent to the extension): wiring a port, taking a wire out, a drop back where it was (nothing sent), moving a block (snapped to the grid, its wires following), a click on a port without a drag (nothing sent).

![The drag check](storyboard-graph/drags.png)

## Findings

| | |
|---|---|
| The paradigm fits better than feared | A beat's lists (steps, lines, choices, voice, sounds) stay on its page; the block shows only what the board is for: where the story goes. The ports are the arrows the board already had, now named where they start and changed by a drag |
| Wiring by drag costs nothing in the story format | Its three edits are the beat page's own. Checked by script: each drag sends the right message, and the core functions write it to the story file (an option with no lines gets `[ { go: fight } ]` on one line: valid, and the same as the picker writes today) |
| The drawer from below suits a quest best | Closed, the board gets the whole page (about full size instead of 60% for seven beats). Open, the beat's page keeps its width, which its line rows (speaker, words, takes, direction, say) need. The drawer from the right keeps the board taller but squeezes those rows |
| Moving blocks needs a home for the places | The study keeps them in the page's state only. A real build needs a place: the story file (shared, but layout in a writer's file), a file of the project's own (such as `.edgequest/<id>.board.json`), or no moving at all (the layout fixed, as the owner's third idea) |
| Tall blocks | A port per option makes a scene with many options a tall block (8 options, 8 rows), and options of nested choices are listed flat. Fine for the sample; worth a look on a large quest |
| A double-click changed meaning | It renamed the beat before; on the branch it opens the beat's page, as on EDGEfactory's canvas. Rename stays on the page |

Not tried: wires chosen with a click and Delete, adding a beat from the paper (EDGEfactory's double-click search), moving with the keyboard, the light theme, and the branch in VS Code itself (only the harness).

## Recommendation

1. Take the graph paper, the blocks and the ports with wiring by drag. They read better than the cards, and wiring by drag needs no new format.
2. Make the drawer from below the page's layout, closed until a block's settings button or double-click opens it.
3. Moving blocks: yes, with the places in a project file of EDGEquest's own, so the story file stays the story. Or leave it out for now: everything else works with the automatic layout.

## Decisions (the owner, 2026-12-26: "Go with your recommendations")

| Question | Decided |
|---|---|
| The beat's page | Below the board, closed until a block's settings button or a double-click opens it, so the board has the whole page until then. The drawer from below and the page below had become the same thing once the splitter had its button (asked for the same day), so the page below stays, with a splitter that can be dragged; the drawers and the layout picker are gone |
| Blocks moved by hand | Kept in the project, in `.edgequest/<id>.board.json` (`{ "format": 1, "places": { "<beat>": { "x", "y" } } }`), so the story file stays the story. A beat with no place takes the automatic layout's; **Layout** forgets them all |
| A double-click on a block | Opens its page. Rename stays on the page |

Asked for the same day and built on the branch: the button in the middle of the splitter that hides and shows the beat page (REDcode's viewer splitter, turned on its side), and **To Tab**, which puts the beat page in a tab of its own that follows the Storyboard's beat both ways (REDcode's sector tree). And the Library: a `quest` kind asked of EDGEbuilder ([#20](https://github.com/Edgemodders/EDGEbuilder/issues/20)); no Desk (the owner agreed the Project view is enough).

## Trying it

On main (the branch was merged on 2026-12-29): `npm install` and `npm run build`, then F5 (or **Developer: Restart Extension Host** if it already runs) and open a story file. The page script is read from disk but the extension from its build, so build after every checkout. The changes are in `media/storyboard.js`, `media/storyboard.css` and `src/core/storyboard.ts` (the ports and block heights in the model); `npm run unit` has a check for the ports.
