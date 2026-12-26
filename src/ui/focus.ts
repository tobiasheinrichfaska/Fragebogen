// Where the keyboard focus is and goes when a page is replaced: the button pressed is gone with the
// old page, and without this a screen reader starts at the top again.
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { contentMoved, giveFocus } from './strayClicks';

/** Whether no element has the focus: the one that had it is gone. */
export function focusIsLost(): boolean {
  const active = document.activeElement;
  return active === null || active === document.body;
}

/** Puts the focus on the first heading of a card in there; the page scrolls by itself. */
export function focusHeading(container: HTMLElement | null): void {
  container?.querySelector<HTMLElement>('.card h2')?.focus({ preventScroll: true });
}

/**
 * Scrolls no further than needed to show the element above the row of buttons, which stays at the
 * bottom of a phone's screen in the interview and has one to three lines (audit 2026-12-25).
 */
export function showAboveButtons(element: HTMLElement | null | undefined): void {
  if (!element) return;
  const row = element.closest('.card')?.querySelector<HTMLElement>('.nav');
  // One more for the rounding of the scroll position.
  const sticky = row && getComputedStyle(row).position === 'sticky';
  const covered = sticky ? Math.ceil(row.getBoundingClientRect().height) + 1 : 0;
  element.style.scrollMarginBottom = `${covered}px`;
  element.scrollIntoView?.({ block: 'nearest' });
}

/**
 * For what stands before or above the app's pages and goes with the button pressed in it (access
 * notice, password of a link, offer of an interrupted questionnaire): once `shown` changes, a lost
 * focus goes to the first heading there is; never on opening the app (audit 2026-12-24).
 */
export function useReplacedFocus(shown: string): void {
  const before = useRef(shown);
  useEffect(() => {
    if (before.current === shown) return;
    before.current = shown;
    if (focusIsLost()) focusHeading(document.querySelector<HTMLElement>('main.shell'));
  }, [shown]);
}

/**
 * Opens a dialog as a modal one and closes it before React takes it out of the page: only a closed
 * dialog gives the focus back to the button that opened it (audit 2026-12-24). The second click of
 * a double click, or a second press of Enter, answers neither the dialog nor what is under it.
 */
export function useModalDialog(ref: RefObject<HTMLDialogElement | null>): void {
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    giveFocus(document.activeElement);
    return () => {
      dialog.close();
      giveFocus(document.activeElement);
    };
  }, [ref]);
}

/**
 * For a button that goes with its entry while the page stays ("leer lassen", "entfernen"): call the
 * returned function with it when it is pressed. A focus lost by then goes to the heading of its
 * card, or of the first card beside it once that card is gone too (audit 2026-12-24). The second
 * click of a double click does not hit the entry that moves up. `goesOnIn`: an element of the card
 * the entry goes on in, this one or another; its heading is brought into sight, it may stand far away
 * (audit 2026-12-26).
 */
export function useCardFocus(): (pressed: HTMLElement, goesOnIn?: HTMLElement | null) => void {
  const from = useRef<{ card: HTMLElement; beside: HTMLElement | null; show: boolean } | undefined>(
    undefined,
  );
  useEffect(() => {
    const left = from.current;
    if (left === undefined) return;
    from.current = undefined;
    if (focusIsLost()) focusHeading(left.card.isConnected ? left.card : left.beside);
    if (left.show) left.card.querySelector('h2')?.scrollIntoView({ block: 'nearest' });
  });
  return useCallback((pressed, goesOnIn) => {
    contentMoved();
    const card = (goesOnIn ?? pressed).closest<HTMLElement>('.card');
    from.current = card
      ? { card, beside: card.parentElement, show: goesOnIn !== undefined }
      : undefined;
  }, []);
}
