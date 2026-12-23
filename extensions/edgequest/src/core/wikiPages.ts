// Which page of the EDGE wiki covers which part of EDGEquest (EDGEquest #11, as REDcode's src/wikiPages.ts). Pages are
// relative to the wiki's root, https://edgemodders.ai/wiki/; anchors are the wiki's own heading ids, so keep those
// headings' names. `npm run check:wiki` fetches each from the live wiki. The wiki follows releases: when 0.2.0's wiki
// sweep renames "The Project Quests view", the project view's anchor changes with it.

export const WikiBase = "https://edgemodders.ai/wiki/";
export const WikiHome = "edgequest/index.html";

/** Each view's page, by the end of its view id (`edgequest.<view>`); each has a command `edgequest.wiki.<view>`. */
export const WikiPages: Record<string, string> = {
  project: "edgequest/writing.html#the-project-quests-view",
  gameQuests: "edgequest/reading.html#game-quests",
};

/** An editor tab's page, by its view type (VS Code may put `mainThreadWebview-` in front of a panel's) and, for the
 *  quest page, by what it shows: its title is the file's name. */
export function wikiPageForTab(viewType?: string, title?: string): string {
  const type = (viewType ?? "").replace(/^.*?(edgequest\.)/, "$1");
  if (type === "edgequest.storyboard") return "edgequest/writing.html#the-storyboard";
  if (type === "edgequest.page") return /\.scene$/i.test(title ?? "") ? "edgequest/reading.html#the-scene-page" : "edgequest/reading.html#the-quest-page";
  return WikiHome;
}
