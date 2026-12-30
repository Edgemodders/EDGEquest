// Which rows of a side bar view are open, kept by the view itself: the EDGE rule for every tool (the owner,
// 2026-12-25; CLAUDE.md, "Side bar views"). The logic is REDcode's extensions/redcode/src/openRows.ts (1d6be04),
// written again here. VS Code forgets a row's open or closed state once a Filter or a Search has taken it out of
// the view, so the view notes what the modder opens and closes and gives each row its state back from here.
//
// While a filter or a search is on, the view opens rows by itself so the matches show. One the modder folds then
// stays folded, whatever words come next and after Clear too, until a new filter after a Clear finds something
// inside it; one they open stays open. The fold is written to the row's own state as well, so it is still folded
// once both are off. VS Code sends its expand and collapse events only for what the modder does, never for a row
// drawn open, so the rows the filter opened by itself go back to what the modder had. No VS Code imports, so
// scripts/unit.mjs checks it.

export class OpenRows {
  /** The keys whose state is not the view's default: the open ones where rows start closed, and the other way. */
  private readonly differ = new Set<string>();
  /** What the modder opened and folded since a filter or a search came on; undefined with neither on. */
  private byHand: Map<string, boolean> | undefined;

  /** openAtFirst: whether the view's rows start open. */
  constructor(readonly openAtFirst = false) {}

  /** Says whether a filter or a search is on, before the view is drawn again. Off forgets what was done under it. */
  narrow(on: boolean): void {
    if (!on) this.byHand = undefined;
    else this.byHand ??= new Map();
  }

  /** Notes a row the modder opened or folded. A row with no key notes nothing. */
  note(key: string | undefined, open: boolean): void {
    if (key === undefined) return;
    this.byHand?.set(key, open);
    if (open === this.openAtFirst) this.differ.delete(key);
    else this.differ.add(key);
  }

  /** Whether a row is open with nothing narrowing the view: as the modder left it, or as the view starts. */
  isOpen(key: string): boolean {
    return this.differ.has(key) !== this.openAtFirst;
  }

  /** The same while a filter or a search is on: as the modder left it since then, else as the view opens it by itself. */
  isOpenNarrowed(key: string, byItself: boolean): boolean {
    return this.byHand?.get(key) ?? byItself;
  }
}
