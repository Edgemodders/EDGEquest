// Show in Sector View (design, "Show in Sector View", agreed 2026-12-30): a story's places, or a game quest's map pins
// and trigger areas, drawn in REDcode's 3D sector view (REDcode #35, `REDcodeApi.sectorView`, in REDcode's version
// after 0.10.20). The places, the sector and the items are core/sectorView.ts; this file only talks to REDcode.

import * as vscode from "vscode";
import * as fs from "fs";
import * as path from "path";
import { PlaceColour, chooseSector, findBox, gamePlaces, placeAt, placeItems, placeOfItem, placesInSector, readStory, storyPlaces, type BridgeClient, type QuestIndex, type QuestPlace } from "./core";

/** The parts of REDcode's sector view tools EDGEquest uses (REDcode docs/api.md, "Your things in the sector view"). */
export interface SectorViewApi {
  register(o: { name: string }): SectorTool;
}
interface SectorTool extends vscode.Disposable {
  readonly views: SectorView[];
  onDidPick: vscode.Event<{ view: SectorView; thing: { kind: string; tool?: string; overlay?: string; item?: string } | null }>;
  onDidOpenView: vscode.Event<SectorView>;
  open(path: string, o?: { select?: unknown }): Promise<SectorView>;
}
interface SectorView {
  readonly sector: string;
  readonly open: boolean;
  setOverlay(id: string, overlay: { title: string; colour?: string; items: unknown[]; visible?: boolean }): void | Promise<void>;
  show(target: unknown): Promise<boolean>;
}

/** Where places come from: a story file, or a game quest or phase by its game path. */
export type PlaceSource = { file: string } | { game: string };

export interface SectorPlacesHost {
  api(): SectorViewApi | undefined;
  extensionId: string;
  index(): QuestIndex | undefined;
  bridge(): Promise<BridgeClient>;
  /** Opens a story on its Storyboard at a beat (or at its start). */
  openBeat(file: string, beat?: string): void;
  /** Opens a game quest's page. */
  openGame(gamePath: string): void;
  /** The story files open on a Storyboard now, whose places are drawn in any sector view the modder opens. */
  openStories(): string[];
  log(line: string): void;
}

export class SectorPlaces implements vscode.Disposable {
  private tool: SectorTool | undefined;
  private subs: vscode.Disposable[] = [];
  /** What each of EDGEquest's overlays shows, by its id. */
  private readonly drawn = new Map<string, PlaceSource>();
  /** The overlay of the last Show in Sector View: where it and another quest draw the same thing, a click goes here. */
  private lastShown: string | undefined;

  constructor(private readonly host: SectorPlacesHost) {}

  /** Whether REDcode can draw EDGEquest's places now. */
  available(): boolean {
    return !!this.host.api();
  }

  /** Registers with REDcode's sector view once it is there; draws in the views already open. */
  ensure(): SectorTool | undefined {
    if (this.tool) return this.tool;
    const api = this.host.api();
    if (!api) return undefined;
    try {
      this.tool = api.register({ name: "EDGEquest" });
    } catch (e) {
      this.host.log(`Sector view: REDcode refused the registration: ${e instanceof Error ? e.message : String(e)}`);
      return undefined;
    }
    this.subs.push(this.tool, this.tool.onDidPick((e) => this.picked(e.thing)), this.tool.onDidOpenView((v) => this.drawIn(v)));
    for (const v of this.tool.views) this.drawIn(v);
    return this.tool;
  }

  dispose(): void {
    for (const d of this.subs) d.dispose();
    this.subs = [];
    this.tool = undefined;
  }

  /** The places of a story file or a game quest, from the quest index. */
  placesOf(source: PlaceSource): { id: string; title: string; places: QuestPlace[] } | undefined {
    const index = this.host.index();
    if ("file" in source) {
      const open = vscode.workspace.textDocuments.find((d) => d.uri.fsPath.toLowerCase() === source.file.toLowerCase());
      const text = open ? open.getText() : fs.existsSync(source.file) ? fs.readFileSync(source.file, "utf8") : "";
      const story = readStory(text).story;
      return story ? { id: `story:${story.id}`, title: `EDGEquest: ${story.title}`, places: storyPlaces(story, index) } : undefined;
    }
    const entry = index?.files.find((f) => f.path.toLowerCase() === source.game.toLowerCase());
    if (!entry) return undefined;
    return { id: `game:${entry.path}`, title: `EDGEquest: ${path.win32.basename(entry.path)}`, places: gamePlaces(entry.journal, entry.refs, index) };
  }

  /** Opens the sector that holds a place, draws the quest's places there and puts the camera on this one. */
  async show(source: PlaceSource, placeId: string): Promise<void> {
    const tool = this.ensure();
    if (!tool) {
      void vscode.window.showInformationMessage("EDGEquest: Show in Sector View needs REDcode with its sector view tools (the version after 0.10.20).");
      return;
    }
    if (!this.host.index()) {
      void vscode.window.showWarningMessage("EDGEquest: the quest index is not built yet, and it holds where places are. Build it from the Game Quests view, then try again.");
      return;
    }
    const set = this.placesOf(source);
    const place = set?.places.find((p) => p.id === placeId);
    const at = place ? placeAt(place) : undefined;
    if (!set || !place || !at) {
      void vscode.window.showWarningMessage(`EDGEquest: the quest index has no position for ${place?.name ?? placeId}: neither its map marker nor its trigger area is a game one it knows.`);
      return;
    }
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Opening the sector at ${place.name}…` }, async () => {
      try {
        const bridge = await this.host.bridge();
        const found = await bridge.sectorFind({ box: findBox(at), kinds: ["interior", "exterior"], levels: [0, 1, 2] });
        const sector = chooseSector(found.sectors ?? [], at);
        if (!sector) {
          void vscode.window.showWarningMessage(`EDGEquest: no streaming sector of the game holds ${place.name} (${at.join(", ")}).`);
          return;
        }
        const view = await tool.open(sector.path);
        await view.setOverlay(set.id, { title: set.title, colour: PlaceColour, items: placeItems(set.places), visible: true });
        this.drawn.set(set.id, source);
        this.lastShown = set.id;
        const item = `${place.id}#${place.marker ? "marker" : "area"}`;
        if (!(await view.show({ overlay: set.id, item, select: true }))) await view.show({ position: { x: at[0], y: at[1], z: at[2] }, radius: 15 });
        this.host.log(`Sector view: ${place.name} in ${sector.path}`);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        this.host.log(`Sector view: ${msg}`);
        void vscode.window.showErrorMessage(`EDGEquest: could not show ${place.name} in the sector view: ${msg}`);
      }
    });
  }

  /** A view the modder opened: the places of each open story, and of each quest shown before, that lie in its cell. */
  private drawIn(view: SectorView): void {
    const sources = new Map<string, PlaceSource>(this.drawn);
    for (const file of this.host.openStories()) {
      const set = this.placesOf({ file });
      if (set) sources.set(set.id, { file });
    }
    for (const source of sources.values()) {
      const set = this.placesOf(source);
      const here = set ? placesInSector(set.places, view.sector) : [];
      if (!set || !here.length) continue;
      try {
        void Promise.resolve(view.setOverlay(set.id, { title: set.title, colour: PlaceColour, items: placeItems(here) })).catch((e) => this.host.log(`Sector view: ${e instanceof Error ? e.message : String(e)}`));
        this.drawn.set(set.id, source);
      } catch (e) {
        this.host.log(`Sector view: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  /** A click on one of EDGEquest's items: back to its beat, or to the game quest's page. */
  private picked(thing: { kind: string; tool?: string; overlay?: string; item?: string } | null): void {
    if (!thing || thing.kind !== "item" || thing.tool !== this.host.extensionId || !thing.overlay || !thing.item) return;
    let source = this.drawn.get(thing.overlay);
    const which = placeOfItem(thing.item);
    if (!source || !which) return;
    let place = this.placesOf(source)?.places.find((p) => p.id === which.place);
    // A story and a game quest can draw the same area or pin, one over the other: the one last asked for wins
    // (EDGEweb's run, 2026-12-30), not whichever REDcode finds first.
    const keyOf = (p: QuestPlace | undefined) => (which.part === "area" ? p?.area?.ref : p?.marker?.journal);
    const last = this.lastShown && this.lastShown !== thing.overlay ? this.drawn.get(this.lastShown) : undefined;
    const twin = last && keyOf(place) ? this.placesOf(last)?.places.find((p) => keyOf(p) === keyOf(place)) : undefined;
    if (last && twin) {
      source = last;
      place = twin;
    }
    if ("game" in source) return this.host.openGame(source.game);
    this.host.openBeat(source.file, place?.beats[0]?.name);
  }
}
