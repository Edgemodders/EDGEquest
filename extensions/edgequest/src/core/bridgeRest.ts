// Stop REDbridge (EDGEquest #14, asked through REDcode for the owner on 2026-12-31): REDcode's command asks every
// program with a REDbridge of its own to end it while it is not using it, since each holds about 1 GB. This is the
// answering side, taken from REDcode's extensions/redcode/src/bridgeRest.ts (MIT, Edgemodders; answerFree), as its
// docs/api.md (Stop REDbridge) describes: watch %LOCALAPPDATA%\REDcode for free-request.json, end an unused REDbridge,
// and write free\<id>\<pid>.json. No VS Code imports: the extension and the MCP server both use it.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { BridgeClient } from "./bridgeClient";

/** What became of one REDbridge. */
export interface FreeAnswer {
  /** REDbridge's process id. */
  pid: number;
  /** Whose it is, for the modder. */
  tool: string;
  /** The window's workspace, or "assistant" for an MCP server. */
  where?: string;
  result: "freed" | "busy" | "documents";
}

interface FreeRequest {
  id: string;
  at: string;
  /** The process that asks. */
  pid: number;
}

/** REDcode's folder of state, where the request and the answers go (EDGEQUEST_REDCODE_STATE for tests). */
export const redcodeStateDir = (): string =>
  process.env.EDGEQUEST_REDCODE_STATE || path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"), "REDcode");

/** Others keep a REDbridge used this short a time ago: it is likely in the middle of a longer job. */
const QuietMs = 5000;

function write(file: string, value: unknown): void {
  const part = `${file}.${process.pid}.part`;
  fs.writeFileSync(part, JSON.stringify(value));
  fs.renameSync(part, file);
}

/** Answers one request now; what it did, for tests and the log. Exported for the unit checks. */
export function answerFreeRequest(client: BridgeClient | undefined, where: string | undefined, seen: { id: string }, dir = redcodeStateDir()): FreeAnswer | undefined {
  let request: FreeRequest;
  try {
    request = JSON.parse(fs.readFileSync(path.join(dir, "free-request.json"), "utf8")) as FreeRequest;
  } catch {
    return undefined;
  }
  if (!request.id || request.id === seen.id || !/^[\w-]+$/.test(request.id)) return undefined;
  seen.id = request.id;
  if (Math.abs(Date.now() - Date.parse(request.at)) > 10_000) return undefined;
  const pid = client?.pid;
  if (!client || pid === undefined) return undefined;
  const result = client.free(QuietMs);
  if (result === "off") return undefined;
  const answer: FreeAnswer = { pid, tool: "EDGEquest", where, result };
  try {
    write(path.join(dir, "free", request.id, `${pid}.json`), answer);
  } catch {
    // The one that asked has gone (its folder with it).
  }
  return answer;
}

/**
 * The answering side for a window or an assistant with a REDbridge of its own. `client` gives EDGEquest's own bridge
 * (not REDcode's shared one, which REDcode answers for); `where` the window's workspace name, or "assistant".
 */
export function answerFree(client: () => BridgeClient | undefined, where: () => string | undefined, log: (line: string) => void = () => undefined): { dispose(): void } {
  const seen = { id: "" };
  const check = (): void => {
    const answer = answerFreeRequest(client(), where(), seen);
    if (answer) log(`Stop REDbridge: ${answer.result} (REDbridge ${answer.pid})`);
  };
  let watcher: fs.FSWatcher | undefined;
  try {
    const dir = redcodeStateDir();
    fs.mkdirSync(dir, { recursive: true });
    watcher = fs.watch(dir, (_event, file) => {
      if (!file || file.toLowerCase() === "free-request.json") setTimeout(check, 50);
    });
    watcher.on("error", () => undefined);
    watcher.unref();
  } catch {
    // No watch: this one's REDbridge ends after its idle time only.
  }
  return { dispose: () => watcher?.close() };
}
