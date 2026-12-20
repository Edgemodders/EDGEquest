// "Connect an Assistant (MCP)...": connects EDGEquest's MCP server, the npm package @edgemodders/edgequest-mcp, to
// an assistant. It registers it with Claude Code, or copies the command or a JSON entry for other clients. Taken
// from EDGEfx's src/mcp.ts (MIT, Edgemodders), which follows EDGEhack's and EDGEmat's; EDGEquest's server is the
// npm package rather than a file in the extension, so it runs through npx. No keys are passed.

import * as vscode from "vscode";
import { exec } from "child_process";

const Package = "@edgemodders/edgequest-mcp";

export async function connectAssistant(out: vscode.OutputChannel): Promise<void> {
  const log = (line: string) => out.appendLine(line);
  const picked = await vscode.window.showQuickPick(
    [
      { label: "$(plug) Connect Claude Code", description: "claude mcp add edgequest ...", detail: "Registers EDGEquest for every Claude Code session, replacing an older registration. Then start a new Claude Code session, in your WolvenKit project's folder. It needs Node 20 or later.", action: "claude" as const },
      { label: "$(terminal) Copy the Claude Code command", description: "to run it yourself", detail: "The same registration, as one line to paste in a terminal.", action: "copy" as const },
      { label: "$(json) Copy a JSON entry", description: "for other MCP clients", detail: `The server entry for a client's MCP settings file: npx runs ${Package} from npm.`, action: "json" as const },
    ],
    { title: "EDGEquest: Connect an Assistant (MCP)", placeHolder: "With the EDGE plugin for Claude Code (EDGEchat), EDGEquest is already connected: no need to add it again" },
  );
  if (!picked) return;
  const line = `claude mcp add --scope user edgequest -- npx -y ${Package}`;
  if (picked.action === "copy") {
    await vscode.env.clipboard.writeText(line);
    void vscode.window.showInformationMessage("Copied. Paste it in a terminal, then start a new Claude Code session.");
    log(`MCP: ${line}`);
    return;
  }
  if (picked.action === "json") {
    await vscode.env.clipboard.writeText(JSON.stringify({ edgequest: { command: "npx", args: ["-y", Package] } }, null, 2));
    void vscode.window.showInformationMessage("Copied the JSON entry for EDGEquest's server.");
    return;
  }
  log(`MCP: ${line}`);
  const shell = (cmd: string) =>
    new Promise<{ ok: boolean; out: string }>((resolve) => exec(cmd, { windowsHide: true, timeout: 60000 }, (err, stdout, stderr) => resolve({ ok: !err, out: `${stdout}${stderr}`.trim() })));
  await shell("claude mcp remove --scope user edgequest");
  const added = await shell(line);
  if (added.ok) {
    log(`MCP: ${added.out}`);
    void vscode.window.showInformationMessage("EDGEquest is connected to Claude Code. Start a new Claude Code session and ask it about a quest, such as \"what happens in Pyramid Song?\"");
    return;
  }
  log(`MCP: claude mcp add failed: ${added.out}`);
  const notFound = /not recognized|not found|ENOENT/i.test(added.out);
  const choice = await vscode.window.showWarningMessage(
    notFound ? "EDGEquest: Claude Code's claude command isn't on the PATH. Copy the command and run it where Claude Code works?" : `EDGEquest: Claude Code didn't take the server: ${added.out.split(/\r?\n/)[0]}`,
    "Copy the Command",
    "Show Log",
  );
  if (choice === "Copy the Command") await vscode.env.clipboard.writeText(line);
  if (choice === "Show Log") out.show();
}
