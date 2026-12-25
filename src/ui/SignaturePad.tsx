// Drawing area for the signature (finger, pen or mouse). Points are stored in the fixed box
// 1000 × 400 as integers — shape only, no timing or pressure (strokes.ts).
import { useEffect, useRef, type PointerEvent } from 'react';
import {
  STROKE_BOX,
  strokesProblem,
  withoutRestingHands,
  type PadStroke,
  type Point,
} from '../logic/strokes';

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

const pointsOf = (strokes: readonly PadStroke[]): Point[][] => strokes.map((s) => s.points);

/**
 * Every pointer draws a stroke of its own, handed on when it lifts; no pointer is chosen over
 * another. Only a motionless touch beside a stroke is left out (withoutRestingHands), and once a pen
 * has touched the pad, touches are ignored until it is cleared.
 */
export function SignaturePad({ strokes, onChange }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  /** All strokes on the pad in the order they were handed on, those still being drawn last. */
  const pad = useRef<PadStroke[]>([]);
  /** The strokes still being drawn, by pointer id. */
  const down = useRef(new Map<number, PadStroke>());
  const penUsed = useRef(false);
  /** The strokes as last handed on: any others come from outside (cleared). */
  const handedOn = useRef<Point[][] | undefined>(undefined);

  const redraw = () => {
    if (canvas.current) draw(canvas.current, pointsOf(withoutRestingHands(pad.current)));
  };

  useEffect(() => {
    if (strokes !== handedOn.current) {
      handedOn.current = strokes;
      pad.current = strokes.map((points) => ({ points, touch: false, beside: [] }));
      down.current.clear();
      penUsed.current = false;
    }
    const element = canvas.current;
    if (!element) return;
    const resize = () => {
      const rect = element.getBoundingClientRect();
      element.width = Math.round(rect.width * devicePixelRatio);
      element.height = Math.round(rect.height * devicePixelRatio);
      redraw();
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

  /** Whether everything on the pad still fits into a stored signature. */
  const fits = (all: readonly PadStroke[]) =>
    strokesProblem(pointsOf(withoutRestingHands(all))) === undefined;

  /** The pointer lifted, was cancelled or lost its capture: its stroke ends here. */
  const lift = (id: number) => {
    const stroke = down.current.get(id);
    if (!stroke) return;
    down.current.delete(id);
    const drawing = new Set(down.current.values());
    pad.current = [
      ...pad.current.filter((s) => s !== stroke && !drawing.has(s)),
      stroke,
      ...drawing,
    ];
    const lifted = withoutRestingHands(pad.current).filter((s) => !drawing.has(s));
    handedOn.current = pointsOf(lifted);
    onChange(handedOn.current);
  };

  const begin = (event: PointerEvent<HTMLCanvasElement>) => {
    // A right click asks for a menu; only the main button draws (audit 2026-12-25).
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const touch = event.pointerType === 'touch';
    if (touch && penUsed.current) return;
    lift(event.pointerId);
    if (event.pointerType === 'pen') {
      penUsed.current = true;
      // The hand that came down before the pen: its input is ignored from now on.
      const hands = [...down.current].filter(([, stroke]) => stroke.touch);
      for (const [id, hand] of hands) {
        down.current.delete(id);
        pad.current = pad.current.filter((stroke) => stroke !== hand);
      }
    }
    const beside = [...down.current.values()];
    const stroke: PadStroke = { points: [point(event)], touch, beside };
    if (fits([...pad.current, stroke])) {
      event.currentTarget.setPointerCapture(event.pointerId);
      for (const other of beside) other.beside.push(stroke);
      pad.current.push(stroke);
      down.current.set(event.pointerId, stroke);
    }
    redraw();
  };

  const move = (event: PointerEvent<HTMLCanvasElement>) => {
    const points = down.current.get(event.pointerId)?.points;
    if (!points) return;
    const next = point(event);
    const last = points.at(-1);
    if (last && last.x === next.x && last.y === next.y) return;
    points.push(next);
    if (!fits(pad.current)) points.pop();
    redraw();
  };

  const finish = (event: PointerEvent<HTMLCanvasElement>) => lift(event.pointerId);

  return (
    <canvas
      ref={canvas}
      className="signature-pad"
      aria-label="Unterschriftsfeld: hier mit Finger, Stift oder Maus unterschreiben"
      onPointerDown={begin}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
    />
  );
}
