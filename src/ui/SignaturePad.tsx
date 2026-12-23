// Drawing area for the signature (finger, pen or mouse). Points are stored in the fixed box
// 1000 × 400 as integers — shape only, no timing or pressure (strokes.ts).
import { useEffect, useRef, type PointerEvent } from 'react';
import { isDot, MAX_POINTS, MAX_STROKES, STROKE_BOX, type Point } from '../logic/strokes';

interface Props {
  strokes: Point[][];
  onChange: (strokes: Point[][]) => void;
}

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
  const active = useRef<{ id: number; type: string } | undefined>(undefined);
  // Touches that came while the active one still rests, with their points: the palm may touch the
  // pad first, so the stroke belongs to the one that moves first.
  const waiting = useRef(new Map<number, Point[]>());

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const resize = () => {
      const rect = element.getBoundingClientRect();
      element.width = Math.round(rect.width * devicePixelRatio);
      element.height = Math.round(rect.height * devicePixelRatio);
      draw(element, drawing.current ?? strokes);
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

  /** The pointer `next` draws from now on, `stroke` being its line so far; a resting dot goes. */
  const takeOver = (next: { id: number; type: string }, stroke: Point[]): boolean => {
    const before = drawing.current ?? strokes.map((s) => [...s]);
    const last = active.current === undefined ? undefined : before.at(-1);
    const kept = last && isDot(last) ? before.slice(0, -1) : before;
    if (kept.length >= MAX_STROKES || total(kept) + stroke.length > MAX_POINTS) return false;
    drawing.current = [...kept, stroke];
    active.current = next;
    if (canvas.current) draw(canvas.current, drawing.current);
    return true;
  };

  const finish = (event: PointerEvent<HTMLCanvasElement>) => {
    waiting.current.delete(event.pointerId);
    const current = active.current;
    if (event.pointerId !== current?.id) return;
    // The palm lifted before the finger beside it moved: the finger goes on.
    const [other] = waiting.current;
    waiting.current.clear();
    if (other && takeOver({ id: other[0], type: current.type }, other[1])) return;
    active.current = undefined;
    if (drawing.current) onChange(drawing.current);
    drawing.current = undefined;
  };

  return (
    <canvas
      ref={canvas}
      className="signature-pad"
      aria-label="Unterschriftsfeld: hier mit Finger, Stift oder Maus unterschreiben"
      onPointerDown={(event) => {
        const current = active.current;
        const stroke = drawing.current?.at(-1);
        // A pen always goes before a touch; a second touch waits while the first one rests.
        if (current && !(event.pointerType === 'pen' && current.type === 'touch')) {
          if (current.type === 'touch' && stroke && isDot(stroke))
            waiting.current.set(event.pointerId, [point(event)]);
          return;
        }
        event.currentTarget.setPointerCapture(event.pointerId);
        waiting.current.clear();
        takeOver({ id: event.pointerId, type: event.pointerType }, [point(event)]);
      }}
      onPointerMove={(event) => {
        const next = point(event);
        const waited = waiting.current.get(event.pointerId);
        if (waited) {
          waited.push(next);
          if (isDot(waited)) return;
          waiting.current.clear();
          takeOver({ id: event.pointerId, type: event.pointerType }, waited);
          return;
        }
        const current = drawing.current;
        if (event.pointerId !== active.current?.id) return;
        if (!current || total(current) >= MAX_POINTS) return;
        const stroke = current[current.length - 1];
        const last = stroke?.[stroke.length - 1];
        if (!stroke || (last && last.x === next.x && last.y === next.y)) return;
        stroke.push(next);
        if (waiting.current.size > 0 && !isDot(stroke)) waiting.current.clear();
        if (canvas.current) draw(canvas.current, current);
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
    />
  );
}
