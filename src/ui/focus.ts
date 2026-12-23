// Where the keyboard focus is and goes when a page is replaced: the button pressed is gone with the
// old page, and without this a screen reader starts at the top again.

/** Whether no element has the focus: the one that had it is gone. */
export function focusIsLost(): boolean {
  const active = document.activeElement;
  return active === null || active === document.body;
}

/** Puts the focus on the first heading of a card in there; the page scrolls by itself. */
export function focusHeading(container: HTMLElement | null): void {
  container?.querySelector<HTMLElement>('.card h2')?.focus({ preventScroll: true });
}
