// Where the keyboard focus is and goes when a page is replaced: the button pressed is gone with the
// old page, and without this a screen reader starts at the top again.
import { useCallback, useEffect, useRef } from 'react';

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
 * For a button that goes with its entry while the page stays ("leer lassen", "entfernen"): call the
 * returned function with it when it is pressed. A focus lost by then goes to the heading of its
 * card, or of the first card beside it once that card is gone too (audit 2026-12-24).
 */
export function useCardFocus(): (pressed: HTMLElement) => void {
  const from = useRef<{ card: HTMLElement; beside: HTMLElement | null } | undefined>(undefined);
  useEffect(() => {
    const left = from.current;
    if (left === undefined) return;
    from.current = undefined;
    if (focusIsLost()) focusHeading(left.card.isConnected ? left.card : left.beside);
  });
  return useCallback((pressed) => {
    const card = pressed.closest<HTMLElement>('.card');
    from.current = card ? { card, beside: card.parentElement } : undefined;
  }, []);
}
