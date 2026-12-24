// The second click of a double click lands on the page the first one led to: it answered a question
// the person never saw (audit 2026-12-24). The app's frame drops such clicks, also on the pages
// before the workspace (access notice, password of a link).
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

interface CapturedClick {
  detail: number;
  timeStamp: number;
  preventDefault: () => void;
  stopPropagation: () => void;
}

/** Handlers for the element around the pages; `page` changes with every page shown in it. */
export function useStrayClicks(page: string): {
  onPointerDownCapture: (event: { pointerType: string }) => void;
  onClickCapture: (event: CapturedClick) => void;
} {
  const shownAt = useRef(-Infinity);
  const touch = useRef(false);
  const shown = useRef(page);
  useEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    shownAt.current = performance.now();
  }, [page]);
  const onPointerDownCapture = useCallback((event: { pointerType: string }) => {
    touch.current = event.pointerType === 'touch';
  }, []);
  const onClickCapture = useCallback((event: CapturedClick) => {
    if (!isStrayClick(event.detail, touch.current, event.timeStamp - shownAt.current)) return;
    event.preventDefault();
    event.stopPropagation();
  }, []);
  return { onPointerDownCapture, onClickCapture };
}
