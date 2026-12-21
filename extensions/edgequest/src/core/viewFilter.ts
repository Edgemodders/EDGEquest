// Search and Filter in the side bar views (the EDGE rule of 2026-12-20, EDGEweb's CLAUDE.md, Conventions).
// Filter narrows what a view shows, in place, keeping the tree: it matches exactly what was typed, in a row's
// path or name, every word needed, in any order, and never adds a row. Search decides what is in the view: loose
// words, matched against what the quest index knows. Clearing one keeps the other.

/** The words of a filter, as typed, without case. */
export const filterWords = (typed: string): string[] => typed.toLowerCase().split(/\s+/).filter(Boolean);

/** Every word of the filter is in the text. No words: everything matches. */
export const matchesFilter = (text: string, words: string[]): boolean => {
  const hay = text.toLowerCase();
  return words.every((w) => hay.includes(w));
};

/** What narrows a view: a short header ("search · filter": the side bar's header is narrow, and the title bar's
 *  buttons cover it when the view is pointed at), and the full line for the message above the rows, which wraps;
 *  an empty view's message also says which of the two emptied it. */
export function viewState(o: { filter?: string; search?: string; shown: number; searchHits?: number }): { description?: string; empty?: string; message?: string } {
  const parts = [o.search ? `Search: "${o.search}"` : "", o.filter ? `Filter: "${o.filter}"` : ""].filter(Boolean);
  let empty: string | undefined;
  if (!o.shown && o.search && o.searchHits === 0) empty = `The search for "${o.search}" found nothing. Clear the Search, or search for other words.`;
  else if (!o.shown && o.filter) empty = `Nothing ${o.search ? "the search found" : "here"} has every word of the filter "${o.filter}" in its path or name. Clear the Filter to see ${o.search ? "the search's hits" : "everything"} again.`;
  const short = [o.search ? "search" : "", o.filter ? "filter" : ""].filter(Boolean).join(" · ");
  const message = [parts.join(" · "), empty].filter(Boolean).join(". ");
  return { ...(short ? { description: short } : {}), ...(empty ? { empty } : {}), ...(message ? { message } : {}) };
}
