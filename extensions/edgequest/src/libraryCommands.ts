// The Library's commands: Add to Project from the Library, Refresh from Library on a project's quest, Remove
// from Library, setting up the Library's folder, and Add to Library (hidden until the EDGE Library's rules
// have the `quest` kind, EDGEbuilder #20). Saving a Library quest raises its version, so projects that took it
// see it is newer.

import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import {
  QuestKindAgreed, QuestThereError, addQuestToLibrary, addQuestToProject, itemOfFile, libraryFolders, libraryRoot, newerInLibrary, raiseVersion,
  readStory, safeFolder, setLibraryRoot, suggestedRoot, type LibraryQuest,
} from "./core";
import type { LibraryNode, LibraryTree } from "./libraryTree";

interface Deps {
  library: LibraryTree;
  /** The projects the Project view shows, REDcode's open one first. */
  projects: () => string[];
  refreshProjects: () => void;
  gameFolder: () => string | undefined;
  log: (line: string) => void;
}

const fail = (log: Deps["log"]) => (e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e);
  log(`Library: ${msg}`);
  void vscode.window.showErrorMessage(msg);
};

/** The story file of a Project view row, an Explorer file or the active editor. */
const storyOf = (n?: { file?: string } | vscode.Uri): string | undefined =>
  n instanceof vscode.Uri ? n.fsPath : n?.file ?? vscode.window.activeTextEditor?.document.uri.fsPath;

export function registerLibrary(context: vscode.ExtensionContext, d: Deps): void {
  void vscode.commands.executeCommand("setContext", "edgequest.libraryKind", QuestKindAgreed);

  /** The Library's root, asking where it goes the first time any EDGE tool needs it. */
  async function root(ask: boolean): Promise<string | undefined> {
    const at = libraryRoot();
    if (at || !ask) return at;
    const offered = suggestedRoot();
    const pick = await vscode.window.showQuickPick([
      { label: offered, description: "Offered", detail: "The EDGE Library: one folder every EDGE tool shares, for the work you keep", at: offered },
      { label: "Choose a Folder...", at: "" },
    ], { title: "Where should the EDGE Library go?", ignoreFocusOut: true });
    if (!pick) return undefined;
    let chosen = pick.at;
    if (!chosen) chosen = (await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, title: "The EDGE Library's folder" }))?.[0]?.fsPath ?? "";
    if (!chosen) return undefined;
    const set = setLibraryRoot(chosen, d.gameFolder());
    d.library.refresh();
    return set;
  }

  /** A project to put a quest in: REDcode's open one, or the one picked. */
  async function project(title: string): Promise<string | undefined> {
    const all = d.projects();
    if (all.length <= 1) {
      if (!all[0]) void vscode.window.showWarningMessage("Open a project in REDcode first: Add to Project puts the quest in it.", "Open REDcode").then((b) => b && vscode.commands.executeCommand("workbench.view.extension.redcode"));
      return all[0];
    }
    return (await vscode.window.showQuickPick(all.map((dir) => ({ label: path.basename(dir), description: dir, dir })), { title }))?.dir;
  }

  async function toProject(item: LibraryQuest): Promise<void> {
    const dir = await project(`Add ${item.asset.name} to which project?`);
    if (!dir) return;
    const libraryAt = libraryRoot();
    if (!libraryAt) return;
    let files: string[];
    try {
      files = addQuestToProject(libraryAt, item, dir);
    } catch (e) {
      if (!(e instanceof QuestThereError)) throw e;
      const ok = await vscode.window.showWarningMessage(`${path.basename(dir)} has ${path.basename(e.file)} already. Replace it with the Library's version ${item.asset.version}? Changes made to it in the project since are lost.`, { modal: true }, "Replace");
      if (ok !== "Replace") return;
      files = addQuestToProject(libraryAt, item, dir, true);
    }
    d.refreshProjects();
    const open = await vscode.window.showInformationMessage(`${item.asset.name} (version ${item.asset.version}) is in ${path.basename(dir)}${files.length > 1 ? `, with ${files.length - 1} voice file${files.length === 2 ? "" : "s"}` : ""}. Saving it there makes its quest.`, "Open");
    if (open) await vscode.commands.executeCommand("vscode.openWith", vscode.Uri.file(files[0]), "edgequest.storyboard");
  }

  context.subscriptions.push(
    vscode.commands.registerCommand("edgequest.library.refresh", () => d.library.refresh()),
    vscode.commands.registerCommand("edgequest.library.setUp", () => root(true).catch(fail(d.log))),
    vscode.commands.registerCommand("edgequest.library.addToProject", (n?: LibraryNode) => {
      if (n?.kind === "quest") return toProject(n.item).catch(fail(d.log));
    }),
    vscode.commands.registerCommand("edgequest.library.reveal", (n?: LibraryNode) => {
      if (n?.kind === "quest") void vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(n.item.story));
    }),
    vscode.commands.registerCommand("edgequest.library.remove", async (n?: LibraryNode) => {
      if (n?.kind !== "quest") return;
      const ok = await vscode.window.showWarningMessage(`Remove ${n.item.asset.name} from the EDGE Library? It goes to the Recycle Bin. Projects that took it keep their copy.`, { modal: true }, "Remove");
      if (ok !== "Remove") return;
      await vscode.workspace.fs.delete(vscode.Uri.file(n.item.dir), { recursive: true, useTrash: true }).then(() => d.library.refresh(), fail(d.log));
    }),
    // On a project's quest that came from the Library, when the Library has a newer version.
    vscode.commands.registerCommand("edgequest.library.refreshQuest", async (n?: { file?: string } | vscode.Uri) => {
      const file = storyOf(n), libraryAt = libraryRoot();
      if (!file || !libraryAt) return;
      const newer = newerInLibrary(path.dirname(file), file, d.library.items);
      if (!newer) return void vscode.window.showInformationMessage(`${path.basename(file)} is the Library's newest version already.`);
      const ok = await vscode.window.showWarningMessage(`Take version ${newer.item.asset.version} of ${newer.item.asset.name} from the Library (the project has version ${newer.had ?? "?"})? Changes made to it in the project since are lost.`, { modal: true }, "Take It");
      if (ok !== "Take It") return;
      try { addQuestToProject(libraryAt, newer.item, path.dirname(file), true); d.refreshProjects(); } catch (e) { fail(d.log)(e); }
    }),
    // Add to Library, hidden until the `quest` kind is in the EDGE Library's rules.
    vscode.commands.registerCommand("edgequest.library.add", async (n?: { file?: string } | vscode.Uri) => {
      const file = storyOf(n);
      if (!file || !file.toLowerCase().endsWith(".quest.yaml")) return;
      if (!QuestKindAgreed) return void vscode.window.showInformationMessage("Add to Library comes once the EDGE Library's rules have a quest kind (asked of EDGEbuilder, #20).");
      const at = await root(true);
      if (!at) return;
      const folders = libraryFolders(at);
      const pick = await vscode.window.showQuickPick([
        { label: "The Library's top folder", place: "" },
        ...folders.map((f) => ({ label: f, place: f })),
        { label: "New Folder...", place: undefined as string | undefined },
      ], { title: "Add to Library: which folder?" });
      if (!pick) return;
      let place = pick.place;
      if (place === undefined) {
        const typed = await vscode.window.showInputBox({ title: "New folder in the Library", prompt: "Quests/Templates makes a folder inside a folder" });
        if (!typed) return;
        place = safeFolder(typed);
      }
      try {
        const item = addQuestToLibrary(at, file, place);
        d.library.refresh();
        d.refreshProjects();
        void vscode.window.showInformationMessage(`${item.asset.name} is in the EDGE Library, version ${item.asset.version}.`);
      } catch (e) { fail(d.log)(e); }
    }),
    // A Library quest saved after a change: its version goes up.
    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (!doc.uri.fsPath.toLowerCase().endsWith(".quest.yaml")) return;
      const item = itemOfFile(doc.uri.fsPath);
      if (!item || !readStory(fs.readFileSync(item.story, "utf8")).story) return;
      raiseVersion(item);
      d.library.refresh();
    }),
  );
}
