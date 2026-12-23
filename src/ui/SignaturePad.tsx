// Drawing area for the signature (finger, pen or mouse). Points are stored in the fixed box
// 1000 × 400 as integers — shape only, no timing or pressure (strokes.ts).
import { useEffect, useRef, type PointerEvent } from 'react';
import { isDot, MAX_POINTS, MAX_STROKES, STROKE_BOX, type Point } from '../logic/strokes';

interface Props {
  strokes: Point[][];
  onChange: (strokes: Point[][]) => void;
}

/** A touch on the pad; `landed` counts the touches in the order they came. */
interface Touch {
  id: number;
  type: string;
  landed: number;
  /** How many touches had landed when it last moved, and when it lifted. */
  moved: number;
  lifted: number;
  points: Point[];
}

/**
 * A touch that travelled no further than this, in CSS pixels, may still be a hand that settles. The
 * box's units would not do: on a phone 10 of them (isDot) are about 3 pixels.
 */
const RESTING = 20;
/**
 * After a short stroke the touch still waiting beside it is the hand, and it moves on with the
 * writing: only what goes further than this, in CSS pixels, is a stroke (a finger whose palm lifted
 * right after it had landed).
 */
const MOVING_ON = 80;
/** The contacts of one hand that rests on the pad lie no further apart than this, in CSS pixels. */
const HAND = 70;
/** A second touch draws once it travelled this much further than the first one. */
const FURTHER = 1.5;

function draw(canvas: HTMLCanvasElement, strokes: readonly (readonly Point[])[]): void {
  const context = canvas.getContext('2d');
  if (!context) return;
  const { width, height } = canvas;
  context.clearRect(0, 0, width, height);
  context.lineWidth = Math.max(2, width / 300);
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.strokeStyle = getComputedStyle(canvas).color || '#111';
  for (const stroke of strokes) {
    context.beginPath();
    stroke.forEach((point, i) => {
      const x = (point.x / STROKE_BOX.width) * width;
      const y = (point.y / STROKE_BOX.height) * height;
      if (i === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    if (stroke.length === 1) {
      const [only] = stroke;
      if (only)
        context.lineTo(
          (only.x / STROKE_BOX.width) * width + 0.5,
          (only.y / STROKE_BOX.height) * height,
        );
    }
    context.stroke();
  }
}

export function SignaturePad({ strokes, onChange }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<Point[][] | undefined>(undefined);
  // The one finger, pen or mouse that draws. Any other touch meanwhile (a resting palm) is ignored:
  // it would join the stroke or end it (audit 2026-12-23).
  const active = useRef<Touch | undefined>(undefined);
  // The other touches while none is clearly a stroke, with their points: the palm may touch the pad
  // first and slide a little, so the stroke belongs to the one that travels further.
  const waiting = useRef(new Map<number, Touch>());
  // Touches that came and lifted while the active one only rested: a finger's dots beside the hand
  // that lay there first, or a hand's tap beside the finger that then draws. Drawn meanwhile, they
  // are kept or dropped once that is clear (settle, dropTaps).
  const tapped = useRef<Touch[]>([]);
  const landings = useRef(0);
  // The resting touch that last gave its line to the active one: the hand.
  const hand = useRef<Touch | undefined>(undefined);
  // The line of a touch that only rested and lay still before the next one landed: a hand that left
  // before the finger moved, or a short stroke. It goes once one of those later touches draws.
  const yielding = useRef<{ line: Point[]; to: Touch[] } | undefined>(undefined);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const resize = () => {
      const rect = element.getBoundingClientRect();
      element.width = Math.round(rect.width * devicePixelRatio);
      element.height = Math.round(rect.height * devicePixelRatio);
      draw(element, [...(drawing.current ?? strokes), ...tapped.current.map((t) => t.points)]);
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [strokes]);

  const point = (event: PointerEvent<HTMLCanvasElement>): Point => {
    const rect = event.currentTarget.getBoundingClientRect();
    const clamp = (value: number, max: number) => Math.min(max, Math.max(0, Math.round(value)));
    return {
      x: clamp(((event.clientX - rect.left) / rect.width) * STROKE_BOX.width, STROKE_BOX.width),
      y: clamp(((event.clientY - rect.top) / rect.height) * STROKE_BOX.height, STROKE_BOX.height),
    };
  };

  const total = (all: readonly Point[][]) => all.reduce((sum, stroke) => sum + stroke.length, 0);

  /** How far a touch travelled, in CSS pixels. */
  const travel = (points: readonly Point[]): number => {
    const rect = canvas.current?.getBoundingClientRect();
    const extent = (values: number[]) => Math.max(...values) - Math.min(...values);
    return Math.hypot(
      (extent(points.map((p) => p.x)) / STROKE_BOX.width) * (rect?.width ?? 0),
      (extent(points.map((p) => p.y)) / STROKE_BOX.height) * (rect?.height ?? 0),
    );
  };
  const rests = (points: readonly Point[]) => isDot(points) || travel(points) <= RESTING;

  const taps = () => tapped.current.map((touch) => touch.points);
  const redraw = (all: readonly Point[][]) => {
    if (canvas.current) draw(canvas.current, [...all, ...taps()]);
  };

  /** How near a touch came to where another one landed and moved, in CSS pixels. */
  const distance = (a: Touch, b: Touch): number =>
    Math.min(...a.points.flatMap((p) => b.points.map((q) => travel([p, q]))));

  /**
   * The active touch is a real stroke, so it was the finger: what tapped after it was the hand, and
   * so was an earlier tap beside the resting hand (its second contact, audit 2026-12-23) — beside
   * it, not only nearer to it than to the new stroke: dots of the finger may lie between the two.
   */
  const dropTaps = (current: Touch) => {
    const rested = hand.current;
    tapped.current = tapped.current.filter(
      (touch) =>
        touch.landed < current.landed &&
        (!rested ||
          distance(touch, rested) > HAND ||
          distance(touch, current) < distance(touch, rested)),
    );
    hand.current = undefined;
  };

  /** Between two strokes: how far a waiting hand drifted so far says nothing about the next one. */
  const forgetDrift = (but: readonly Touch[] = []) => {
    for (const touch of waiting.current.values()) {
      if (!but.includes(touch)) touch.points = touch.points.slice(-1);
    }
  };

  /**
   * The finished drawing: taps later than a touch that only rested take the place of its line —
   * unless it was a short stroke with the palm's tap beside it: it went clearly further than each of
   * them and on after they landed, and they are one hand, not dots set one after the other.
   */
  const settle = (all: Point[][], current: Touch): Point[][] => {
    const later = tapped.current.filter((touch) => touch.landed > current.landed);
    const drew =
      !isDot(current.points) &&
      later.every((touch) => later.every((other) => touch.landed < other.lifted)) &&
      current.moved > Math.min(...later.map((touch) => touch.landed)) &&
      later.every((touch) => travel(current.points) > FURTHER * travel(touch.points));
    if (drew) tapped.current = tapped.current.filter((touch) => !later.includes(touch));
    const rested = !drew && later.length > 0 && rests(current.points);
    return [...all.slice(0, -1), ...taps(), ...(rested ? [] : [current.points])];
  };

  /** `next` draws from now on, its points being the line so far; the line of a resting touch goes. */
  const takeOver = (next: Touch): boolean => {
    const before = drawing.current ?? strokes.map((s) => [...s]);
    const last = active.current;
    const yields = yielding.current?.to.includes(next) && strokes.at(-1) === yielding.current.line;
    const kept = yields || (last && rests(last.points)) ? before.slice(0, -1) : before;
    const all = [...kept, ...taps()];
    if (all.length >= MAX_STROKES || total(all) + next.points.length > MAX_POINTS) return false;
    drawing.current = [...kept, next.points];
    active.current = next;
    hand.current = last;
    yielding.current = undefined;
    if (!rests(next.points)) dropTaps(next);
    redraw(drawing.current);
    return true;
  };

  /** A waiting touch moved: it draws once it is clearly the one that signs. */
  const moveWaiting = (touch: Touch, next: Point) => {
    const last = touch.points.at(-1);
    if (last && last.x === next.x && last.y === next.y) return;
    touch.points.push(next);
    touch.moved = landings.current;
    const current = active.current;
    const least = yielding.current?.to.includes(touch) ? RESTING : MOVING_ON;
    if (current ? isDot(touch.points) : travel(touch.points) <= least) return;
    if (current && travel(touch.points) <= FURTHER * travel(current.points)) return;
    if (!takeOver(touch)) return;
    waiting.current.delete(touch.id);
    // Still open which one is the hand: the other may take the stroke back.
    if (!rests(touch.points)) waiting.current.clear();
    else if (current) waiting.current.set(current.id, current);
  };

  /** A waiting touch lifted: remembered while the touch that landed before it still rests. */
  const rememberTap = (touch: Touch) => {
    const all = drawing.current;
    if (!all || !active.current || touch.landed < active.current.landed) return;
    // The resting touch's line makes room for it.
    if (all.length + tapped.current.length > MAX_STROKES) return;
    if (total([...all, ...taps()]) + touch.points.length > MAX_POINTS) return;
    tapped.current.push(touch);
    redraw(all);
  };

  const finish = (event: PointerEvent<HTMLCanvasElement>) => {
    const lifted = waiting.current.get(event.pointerId);
    waiting.current.delete(event.pointerId);
    if (lifted) lifted.lifted = landings.current;
    if (lifted && event.type === 'pointerup') rememberTap(lifted);
    const current = active.current;
    if (event.pointerId !== current?.id) return;
    // The palm lifted before the finger that came after it moved: the finger goes on.
    const other = isDot(current.points)
      ? [...waiting.current.values()].find((touch) => touch.landed > current.landed)
      : undefined;
    if (other && takeOver(other)) {
      waiting.current.delete(other.id);
      return;
    }
    const to = [...waiting.current.values()].filter((touch) => touch.landed >= current.moved);
    yielding.current = rests(current.points) ? { line: current.points, to } : undefined;
    if (drawing.current) onChange(settle(drawing.current, current));
    active.current = undefined;
    hand.current = undefined;
    drawing.current = undefined;
    tapped.current = [];
    forgetDrift(to);
  };

  return (
    <canvas
      ref={canvas}
      className="signature-pad"
      aria-label="Unterschriftsfeld: hier mit Finger, Stift oder Maus unterschreiben"
      onPointerDown={(event) => {
        const current = active.current;
        const touch: Touch = {
          id: event.pointerId,
          type: event.pointerType,
          landed: landings.current++,
          moved: landings.current,
          lifted: Infinity,
          points: [point(event)],
        };
        // A pen always goes before a touch; a second touch waits while the first one rests.
        if (current && !(touch.type === 'pen' && current.type === 'touch')) {
          if (current.type === 'touch' && rests(current.points)) {
            waiting.current.set(touch.id, touch);
          }
          return;
        }
        event.currentTarget.setPointerCapture(event.pointerId);
        if (!current) forgetDrift();
        yielding.current = undefined;
        if (touch.type !== 'touch') {
          waiting.current.clear();
          tapped.current = [];
        }
        takeOver(touch);
      }}
      onPointerMove={(event) => {
        const next = point(event);
        const waited = waiting.current.get(event.pointerId);
        if (waited) {
          moveWaiting(waited, next);
          return;
        }
        const current = drawing.current;
        const stroke = active.current?.points;
        if (!stroke || event.pointerId !== active.current?.id) return;
        if (!current || total([...current, ...taps()]) >= MAX_POINTS) return;
        const last = stroke[stroke.length - 1];
        if (last && last.x === next.x && last.y === next.y) return;
        stroke.push(next);
        active.current.moved = landings.current;
        if (waiting.current.size + tapped.current.length > 0 && !rests(stroke)) {
          waiting.current.clear();
          dropTaps(active.current);
        }
        redraw(current);
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
    />
  );
}
