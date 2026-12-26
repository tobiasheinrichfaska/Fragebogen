// The second click of a double click lands on the page the first one led to: it answered a question
// the person never saw (audit 2026-12-24). The app's frame drops such clicks, also on the pages
// before the workspace (access notice, password of a link). The same holds where the page stays but
// something else comes under the pointer: a dialog opens or closes, an entry goes and the next one
// moves up (`contentMoved`). A second or held press of Enter does the same where the app itself put the
// focus on a button, as a dialog does (`giveFocus`, audit 2026-12-26).
import { useCallback, useEffect, useRef } from 'react';

/** Longest usual time between the clicks of a double click; the browser counts them (`detail`). */
const DOUBLE_CLICK_MS = 500;
/** Two taps of a finger count as single clicks, so there only the time tells. */
const DOUBLE_TAP_MS = 300;

/**
 * Whether a click belongs to the page before: `count` = the browser's click count (0 from the
 * keyboard), `shownMs` = how long the page has been there.
 */
export function isStrayClick(count: number, touch: boolean, shownMs: number): boolean {
  return (
    (count > 1 && shownMs < DOUBLE_CLICK_MS) || (count > 0 && touch && shownMs < DOUBLE_TAP_MS)
  );
}

/**
 * Whether a press of Enter or Space belongs to what was there before: `pressedMs` = how long before
 * now the key went down (more than 0 when it is held), `shownMs` = how long the content has been
 * there, `given` = a press or click, not Tab or Escape, led to the app putting the focus where this
 * press goes.
 */
export function isStrayKey(pressedMs: number, shownMs: number, given: boolean): boolean {
  return pressedMs > Math.max(shownMs, 0) || (given && shownMs < DOUBLE_CLICK_MS);
}

/** When a page or something in it last changed its place; one for all, as there is one pointer. */
let movedAt = -Infinity;
/** What the app last put the focus on. */
let givenTo: Element | null = null;

/** Call it when a click brings something else under the pointer although the page stays. */
export function contentMoved(): void {
  movedAt = performance.now();
}

/** Puts the focus on a button (or notes the one that has it) after a press brought it there. */
export function giveFocus(element: Element | null | undefined): void {
  if (element instanceof HTMLElement) element.focus();
  givenTo = element ?? null;
  contentMoved();
}

interface CapturedEvent {
  timeStamp: number;
  preventDefault: () => void;
  stopPropagation: () => void;
}
interface CapturedClick extends CapturedEvent {
  detail: number;
}
interface CapturedKey extends CapturedEvent {
  key: string;
  repeat: boolean;
  target: unknown;
}

const drop = (event: CapturedEvent): void => {
  event.preventDefault();
  event.stopPropagation();
};

/** Handlers for the element around the pages; `page` changes with every page shown in it. */
export function useStrayClicks(page: string): {
  onPointerDownCapture: (event: { pointerType: string }) => void;
  onClickCapture: (event: CapturedClick) => void;
  onKeyDownCapture: (event: CapturedKey) => void;
  onKeyUpCapture: (event: CapturedKey) => void;
} {
  const touch = useRef(false);
  // `again`: the last thing the person did was a press or a click, too.
  const press = useRef({ at: 0, dropped: false, again: false });
  const shown = useRef(page);
  useEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    contentMoved();
  }, [page]);
  const onPointerDownCapture = useCallback((event: { pointerType: string }) => {
    touch.current = event.pointerType === 'touch';
    press.current.again = true;
  }, []);
  const onClickCapture = useCallback((event: CapturedClick) => {
    if (isStrayClick(event.detail, touch.current, event.timeStamp - movedAt)) drop(event);
  }, []);
  const onKeyDownCapture = useCallback((event: CapturedKey) => {
    const { again } = press.current;
    press.current.again = event.key === 'Enter' || event.key === ' ';
    if (!press.current.again) return;
    const now = event.timeStamp;
    if (!event.repeat) press.current.at = now;
    // A press that was dropped stays so while the key is held.
    const stray =
      (event.repeat && press.current.dropped) ||
      isStrayKey(now - press.current.at, now - movedAt, again && event.target === givenTo);
    press.current.dropped = stray;
    if (stray) drop(event);
  }, []);
  // A button takes the space bar when it is let go, in Firefox whatever became of the press.
  const onKeyUpCapture = useCallback((event: CapturedKey) => {
    if (event.key === ' ' && press.current.dropped) drop(event);
  }, []);
  return { onPointerDownCapture, onClickCapture, onKeyDownCapture, onKeyUpCapture };
}
