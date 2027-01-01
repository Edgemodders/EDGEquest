// Copied from REDcode (MIT), extensions/redcode/src/bridgeClient.ts at commit 8ba7879. EDGEquest's changes:
// locLines (loc.lines) added, and call() made protected for SharedBridge below. From REDcode's main of 2026-12-31
// (EDGEquest #14): the idle stop (idleMs), free() for Stop REDbridge, and pid.
// EDGEquest keeps a copy until the EDGE tools share it as a package, as EDGEmat does.

// A client for REDbridge that depends on Node only, so it can be used from tools and tests
// as well as from the extension. Spawns the bridge, speaks JSON-RPC 2.0 over its stdio
// (Content-Length framed, like a language server) and forwards its stderr log.

import { spawn, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import * as readline from "node:readline";
import { createMessageConnection, StreamMessageReader, StreamMessageWriter, type MessageConnection } from "vscode-jsonrpc/node";
import type { ArchiveInfo, BridgeInfo, LineDetail, LocEntry, LocLanguage, LocNewFile, LocProjectFile, LocSearch, DocumentInfo, ExtractManyResult, ExtractResult, FileList, HashResult, ExportOptions, JsonResult, ModArchiveInfo, ModkitResult, SoundEvents, SoundImportResult, TweakFlatValue, TweakRecordFull, TweakRecords, TweakRecordsQuery, TweakTypes, PackResult, NodeInfo, PatchOp, PatchResult, ResolveResult, SearchResult, TreeResult, TypeDescription } from "./types";

export interface BridgeOptions {
  /** Path to REDbridge.exe. */
  exe: string;
  /** The Cyberpunk 2077 folder. Passed as --game so the bridge loads it at start. */
  gamePath?: string;
  /** DOTNET_ROOT for a per-user .NET runtime. Inherits the environment when empty. */
  dotnetRoot?: string;
  /**
   * Ends the process after this long without a call, and starts it again at the next one: an idle REDbridge holds
   * about 1 GB, and every editor window and assistant session has its own (EDGEquest #14, REDcode's way). `running`
   * stays true meanwhile. An open document (cr2w.open) keeps it awake, since its unsaved changes live in the process.
   */
  idleMs?: number;
}

export interface BridgeEvents {
  log: [line: string];
  /** The process ended on its own. Not emitted after stop(). */
  exit: [code: number | null, signal: NodeJS.Signals | null];
  /** The process could not be started, for example because the path is wrong. */
  error: [error: Error];
}

/**
 * One bridge process and its connection. `start()` spawns it; every method returns a promise
 * that rejects with the bridge's error message when a call fails.
 */
export class BridgeClient extends EventEmitter<BridgeEvents> {
  private process: ChildProcess | undefined;
  private connection: MessageConnection | undefined;
  private stopping = false;
  /** Ended for being idle or for Stop REDbridge: the next call starts it again (#14, from REDcode's client). */
  private asleep = false;
  private idle: NodeJS.Timeout | undefined;
  private calls = 0;
  /** When the last call ended. */
  private lastCall = 0;
  private readonly documentsOpen = new Set<string>();
  /** The game folder a call loaded, which a new process does not know. */
  private loaded: string | undefined;

  constructor(readonly options: BridgeOptions) {
    super();
  }

  get running(): boolean {
    return this.asleep || (this.process !== undefined && this.process.exitCode === null);
  }

  /** The REDbridge process's id while it runs. */
  get pid(): number | undefined {
    return this.process?.exitCode === null ? this.process.pid : undefined;
  }

  start(): void {
    if (this.running && !this.asleep) {
      return;
    }
    this.asleep = false;
    this.documentsOpen.clear();
    this.spawnBridge();
    this.rest();
  }

  private spawnBridge(): void {
    const args = this.options.gamePath ? ["--game", this.options.gamePath] : [];
    const env = { ...process.env };
    if (this.options.dotnetRoot) {
      env.DOTNET_ROOT = this.options.dotnetRoot;
    }
    this.stopping = false;
    const child = spawn(this.options.exe, args, { env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    this.process = child;

    readline.createInterface({ input: child.stderr! }).on("line", (line) => this.emit("log", line));
    child.on("error", (error) => {
      if (this.process !== child) return;
      this.connection?.dispose();
      this.connection = undefined;
      this.emit("error", error);
    });
    child.on("exit", (code, signal) => {
      // A process stopped before can go after the next one has started: its end is no news of this one's (REDcode's).
      if (this.process !== child) return;
      this.connection?.dispose();
      this.connection = undefined;
      if (!this.stopping) {
        this.emit("exit", code, signal);
      }
    });

    const connection = createMessageConnection(new StreamMessageReader(child.stdout!), new StreamMessageWriter(child.stdin!));
    connection.listen();
    this.connection = connection;
  }

  /**
   * Ends the process now to free its memory, as the idle time does: the next call starts it again. It is kept while a
   * call runs or ended less than `quietMs` ago ("busy"), and while a document is open ("documents").
   */
  free(quietMs = 0): "freed" | "off" | "busy" | "documents" {
    if (!this.running || this.asleep) return "off";
    if (this.calls > 0 || Date.now() - this.lastCall < quietMs) return "busy";
    if (this.documentsOpen.size > 0) return "documents";
    this.stop();
    this.asleep = true;
    this.emit("log", "REDbridge was stopped to free its memory. The next call starts it again.");
    return "freed";
  }

  /** Counts the idle time from now. */
  private rest(): void {
    clearTimeout(this.idle);
    if (!this.options.idleMs || this.calls > 0 || this.documentsOpen.size > 0) return;
    this.idle = setTimeout(() => {
      if (this.calls > 0 || this.documentsOpen.size > 0 || !this.running) return;
      this.stop();
      this.asleep = true;
      this.emit("log", `REDbridge was idle for ${Math.round(this.options.idleMs! / 60_000)} minutes and was ended to free its memory. The next call starts it again.`);
    }, this.options.idleMs);
    this.idle.unref?.();
  }

  stop(): void {
    clearTimeout(this.idle);
    this.asleep = false;
    this.stopping = true;
    this.connection?.dispose();
    this.connection = undefined;
    this.process?.kill();
    this.process = undefined;
  }

  /** Stops the process and resolves once it has exited, so the files it held (its own exe) can be replaced. */
  stopAndWait(timeoutMs = 5000): Promise<void> {
    const child = this.process;
    this.stop();
    if (!child || child.exitCode !== null) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, timeoutMs);
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  /** Protected (EDGEquest's change) so SharedBridge can send every wrapper through REDcode's bridge. */
  protected async call<T>(method: string, params?: Record<string, unknown>): Promise<T> {
    if (this.asleep) {
      this.emit("log", "Starting REDbridge again.");
      this.start();
      if (this.loaded && method !== "archive.load") void this.connection?.sendRequest("archive.load", { gameDir: this.loaded }).catch(() => undefined);
    }
    const connection = this.connection;
    if (!connection) throw new Error("The bridge is not running.");
    this.calls++;
    clearTimeout(this.idle);
    try {
      const result = await connection.sendRequest<T>(method, params ?? {});
      // An answer that a process ended meanwhile gave is no document of the one running now.
      if (connection === this.connection) {
        if (method === "cr2w.open") this.documentsOpen.add((result as DocumentInfo).doc);
        else if (method === "cr2w.close") this.documentsOpen.delete(String(params?.doc));
        else if (method === "archive.load") this.loaded = params?.gameDir as string | undefined;
      }
      return result;
    } finally {
      this.calls--;
      this.lastCall = Date.now();
      if (connection === this.connection) this.rest();
    }
  }

  // ---- the bridge's methods, one wrapper each ---------------------------------------------

  info(): Promise<BridgeInfo> {
    return this.call("bridge.info");
  }

  load(gameDir: string): Promise<BridgeInfo> {
    return this.call("archive.load", { gameDir });
  }

  archives(): Promise<ArchiveInfo[]> {
    return this.call("archive.archives");
  }

  list(params: { archive?: string; prefix?: string; offset?: number; limit?: number } = {}): Promise<FileList> {
    return this.call("archive.list", params);
  }

  search(query: string, limit = 200): Promise<FileList> {
    return this.call("archive.search", { query, limit });
  }

  /** One level of the archive folder tree. An empty path is the root. */
  tree(path = ""): Promise<TreeResult> {
    return this.call("archive.tree", { path });
  }

  extract(path: string, outFile: string): Promise<ExtractResult> {
    return this.call("archive.extract", { path, outFile });
  }

  extractMany(items: { path: string; outFile: string }[]): Promise<ExtractManyResult> {
    return this.call("archive.extractMany", { items });
  }

  toJson(path: string, outFile?: string): Promise<JsonResult> {
    return this.call("cr2w.toJson", outFile ? { path, outFile } : { path });
  }

  /** Converts a CR2W file on disk, for example one in a project, to JSON. */
  fileToJson(file: string, outFile?: string): Promise<JsonResult> {
    return this.call("cr2w.fileToJson", outFile ? { file, outFile } : { file });
  }

  fromJson(outFile: string, source: { json: string } | { jsonFile: string }): Promise<ExtractResult> {
    return this.call("cr2w.fromJson", { outFile, ...source });
  }

  toPng(path: string, outFile: string): Promise<ExtractResult> {
    return this.call("texture.toPng", { path, outFile });
  }

  /** Converts a texture file on disk, for example one in a project, to PNG. Needs REDbridge 0.3.0. */
  fileToPng(file: string, outFile: string): Promise<ExtractResult> {
    return this.call("texture.fileToPng", { file, outFile });
  }

  /** Packs a folder (a project's source/archive) into outDir/modName.archive through WolvenKit's packer. Bridge 0.6.0. */
  pack(dir: string, outDir: string, modName: string): Promise<PackResult> {
    return this.call("project.pack", { dir, outDir, modName });
  }

  /** Converts a plain image (TGA, DDS, TIFF, BMP, JPG, PNG) to PNG for viewing. Bridge 0.7.0. */
  imageToPng(file: string, outFile: string): Promise<ExtractResult> {
    return this.call("texture.imageToPng", { file, outFile });
  }

  /** Extracts resources (by path or hash) from a mod archive on disk. No game needed. Bridge 0.7.1. */
  extractFromMod(archivePath: string, items: { path: string; outFile: string }[]): Promise<ExtractManyResult> {
    return this.call("archive.extractFromMod", { archivePath, items });
  }

  /** Lists the resources inside a mod archive on disk. No game needed. Bridge 0.4.0. */
  openMod(path: string): Promise<ModArchiveInfo> {
    return this.call("archive.openMod", { path });
  }

  /** Exports a file under archiveDir into rawDir at the same relative path, through WolvenKit's exporter. Bridge 0.7.0. */
  exportFile(file: string, archiveDir: string, rawDir: string, options?: ExportOptions): Promise<ModkitResult> {
    return this.call("project.export", { file, archiveDir, rawDir, options: options ?? null });
  }

  /** Imports a raw file under rawDir back into archiveDir, through WolvenKit's importer. keep: an existing file keeps its settings. Bridge 0.7.0. */
  importFile(file: string, rawDir: string, archiveDir: string, keep = true, template?: string): Promise<ModkitResult> {
    // template (bridge 0.9.0): a game path or .mesh to start a new mesh from, for a GLB with no mesh to go over.
    return this.call("project.import", { file, rawDir, archiveDir, keep, template: template ?? null });
  }

  /** The sound event names WolvenKit knows, with their Wwise hashes, which name the groups in an .opusinfo. Bridge 0.7.2. */
  soundEvents(): Promise<SoundEvents> {
    return this.call("sound.events", {});
  }

  /** The streaming sectors whose box meets a world box, with their kind, grid and level. Bridge 0.12.0. */
  sectorFind(params: { box: { min: number[]; max: number[] }; kinds?: string[]; levels?: number[] }): Promise<{ total: number; sectors: { path: string; kind: string; level: number; grid?: number[] }[] }> {
    return this.call("sector.find", params);
  }

  /** Overrides game sound effects in a project from <hash>.wav files: the changed packs and index go under archiveDir. Bridge 0.9.0. */
  importWavs(wavFiles: string[], archiveDir: string): Promise<SoundImportResult> {
    return this.call("sound.importWavs", { wavFiles, archiveDir });
  }

  // ---- tweakdb (bridge 0.8.0): read offline from the game's tweakdb.bin, loaded on the first call (about 12 s) ----

  tweakTypes(): Promise<TweakTypes> {
    return this.call("tweakdb.types", {});
  }

  tweakRecords(query: TweakRecordsQuery): Promise<TweakRecords> {
    return this.call("tweakdb.records", { ...query });
  }

  tweakRecord(path: string, resolveLocKeys = false, language = "en-us"): Promise<TweakRecordFull> {
    return this.call("tweakdb.record", { path, resolveLocKeys, language });
  }

  tweakFlat(path: string, resolveLocKeys = false, language = "en-us"): Promise<TweakFlatValue> {
    return this.call("tweakdb.flat", { path, resolveLocKeys, language });
  }

  tweakSearch(text: string, type?: string, limit = 200): Promise<TweakRecords> {
    return this.call("tweakdb.search", { text, type: type ?? null, limit });
  }

  /** Paths for TweakDB ids (0x hex or decimal); only the low 40 bits count. Needs no TweakDB load. */
  tweakNames(ids: string[]): Promise<Record<string, string | null>> {
    return this.call("tweakdb.names", { ids });
  }

  // ---- on-screen texts (bridge 0.10.0) ------------------------------------------------

  /** The languages with on-screen texts in the game, and whether the base game and Phantom Liberty have them. */
  locLanguages(): Promise<LocLanguage[]> {
    return this.call("loc.languages");
  }

  /**
   * On-screen texts: "LocKey#123" or a number finds that LocKey; otherwise every word must be in the
   * secondary key or a text. With projectDir, the project's onscreens entries win over the game's.
   */
  locSearch(query: string, language = "en-us", limit = 200, projectDir?: string): Promise<LocSearch> {
    return this.call("loc.search", { query, language, limit, projectDir: projectDir ?? null });
  }

  /** Entries by LocKey number or secondary key, with or without "LocKey#"; null where there is no text. */
  locGet(keys: string[], language = "en-us", projectDir?: string): Promise<Record<string, LocEntry | null>> {
    return this.call("loc.get", { keys, language, projectDir: projectDir ?? null });
  }

  /** Spoken lines by string id (decimal), in the order asked: subtitle texts, voice-over files and lengths.
   *  With projectDir, the project's subtitle entries replace the game's ones with the same id. Bridge 0.11.0. */
  locLines(stringIds: string[], language = "en-us", projectDir?: string): Promise<LineDetail[]> {
    return this.call("loc.lines", { stringIds, language, projectDir: projectDir ?? null });
  }

  /** The project's onscreens files for a language: those its .xl files name, then any in source/archive under <language>\onscreens. */
  locProjectFiles(projectDir: string, language = "en-us"): Promise<LocProjectFile[]> {
    return this.call("loc.projectFiles", { projectDir, language });
  }

  /** The project's onscreens file for a language, written empty (and named in an .xl) when it has none. */
  locNewFile(projectDir: string, modName: string, language = "en-us"): Promise<LocNewFile> {
    return this.call("loc.newFile", { projectDir, modName, language });
  }

  // ---- cr2w document sessions (bridge 0.5.0) -------------------------------------------

  /** Parses a file once and keeps it open in the bridge. A game path opens read-only. */
  openDocument(source: { file: string } | { path: string }): Promise<DocumentInfo> {
    return this.call("cr2w.open", source);
  }

  closeDocument(doc: string): Promise<void> {
    return this.call("cr2w.close", { doc });
  }

  documents(): Promise<DocumentInfo[]> {
    return this.call("cr2w.documents");
  }

  /** One node by dotted path from the root chunk; an empty path is the root. Arrays page from offset. */
  getNode(doc: string, path = "", offset = 0, limit = 200): Promise<NodeInfo> {
    return this.call("cr2w.getNode", { doc, path, offset, limit });
  }

  /** Several nodes in one call; a path that fails gives a node of kind "error" whose type holds the message. */
  getNodes(doc: string, paths: string[], limit = 200): Promise<NodeInfo[]> {
    return this.call("cr2w.getNodes", { doc, paths, limit });
  }

  /** Leaves whose text or property name contains the query, below a path. Total counts all; hits holds the first limit. */
  searchDocument(doc: string, query: string, path = "", limit = 200): Promise<SearchResult> {
    return this.call("cr2w.search", { doc, query, path, limit });
  }

  /** Applies the operations atomically and returns the inverse, for undo. */
  patch(doc: string, ops: PatchOp[]): Promise<PatchResult> {
    return this.call("cr2w.patch", { doc, ops });
  }

  /** What a RED type is made of: properties with types and defaults, enum values, element types. Cached by the bridge. */
  describeType(type: string): Promise<TypeDescription> {
    return this.call("cr2w.describeType", { type });
  }

  /** A default instance of a RED type in WolvenKit JSON form, for adding array items and filling handles. */
  createInstance(type: string): Promise<unknown> {
    return this.call("cr2w.createInstance", { type });
  }

  /** Writes the document through WolvenKit's writer, to its own file or outFile. */
  saveDocument(doc: string, outFile?: string): Promise<ExtractResult> {
    return this.call("cr2w.save", outFile ? { doc, outFile } : { doc });
  }

  fnv1a64(value: string): Promise<HashResult> {
    return this.call("hash.fnv1a64", { value });
  }

  resolve(hash: string): Promise<ResolveResult> {
    return this.call("hash.resolve", { hash });
  }
}

/** What EDGEquest needs of another tool's running bridge: REDcode's BridgeClient has both (REDcodeApi.bridge()). */
export interface BridgeRequester {
  readonly running: boolean;
  request<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
}

/**
 * Another tool's running bridge seen as EDGEquest's client: every wrapper above goes through its
 * `request`, so methods its own client lacks (such as locLines) still work. It never starts or stops
 * that bridge.
 */
export class SharedBridge extends BridgeClient {
  constructor(private readonly shared: BridgeRequester) {
    super({ exe: "" });
  }

  override get running(): boolean {
    return this.shared.running;
  }

  override start(): void {}

  override stop(): void {}

  /** REDcode's own bridge: REDcode answers Stop REDbridge for it. */
  override free(): "off" {
    return "off";
  }

  override stopAndWait(): Promise<void> {
    return Promise.resolve();
  }

  protected override call<T>(method: string, params?: Record<string, unknown>): Promise<T> {
    return this.shared.request<T>(method, params ?? {});
  }
}
