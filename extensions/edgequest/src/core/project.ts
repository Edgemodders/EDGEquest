// What a WolvenKit project holds for EDGEquest: its story files (*.quest.yaml at its top, beside the .cpmodproj,
// where make looks for them) and the files make wrote from each, from the list make keeps in the project
// (.edgequest/<id>.made.json). The Project view lists these.

import * as fs from "fs";
import * as path from "path";

/** The story files at the top of a project folder, sorted by name. */
export function storyFilesIn(dir: string): string[] {
  try {
    return fs.readdirSync(dir).filter((n) => n.toLowerCase().endsWith(".quest.yaml")).sort().map((n) => path.join(dir, n));
  } catch {
    return [];
  }
}

/** The files made from a story that are in the project now: those .edgequest/<id>.made.json beside it names
 *  and that are still on disk (one deleted by hand drops out). None when it has not been made. */
export function madeFilesOf(storyFile: string, id: string): string[] {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(path.dirname(storyFile), ".edgequest", `${id}.made.json`), "utf8")) as { files?: Record<string, string> };
    return Object.keys(m.files ?? {}).map((rel) => path.join(path.dirname(storyFile), rel)).filter((f) => fs.existsSync(f));
  } catch {
    return [];
  }
}
