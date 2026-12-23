import {
  MAX_POINTS,
  MAX_STROKES,
  MIN_SIGNATURE_POINTS,
  MIN_SIGNATURE_WIDTH,
  STROKE_BOX,
  decodeStrokes,
  encodeStrokes,
  signatureShapeProblem,
  strokesFull,
  strokesProblem,
  withoutRestingHands,
  type PadStroke,
  type Point,
} from './strokes';

const SAMPLE: Point[][] = [
  [
    { x: 10, y: 20 },
    { x: 13, y: 18 },
    { x: 13, y: 25 },
  ],
  [{ x: 500, y: 0 }],
];

describe('encodeStrokes / decodeStrokes', () => {
  it('stores the first point and then deltas', () => {
    expect(encodeStrokes(SAMPLE)).toBe('10,20,3,-2,0,7;500,0');
  });

  it('round-trips exactly', () => {
    expect(decodeStrokes(encodeStrokes(SAMPLE))).toEqual({ ok: true, strokes: SAMPLE });
  });

  it('round-trips random signatures and stays compact', () => {
    let state = 42;
    const next = (n: number) => (state = (state * 1103515245 + 12345) % 2147483648) % n;
    for (let run = 0; run < 100; run++) {
      const strokes: Point[][] = Array.from({ length: 1 + next(6) }, () => {
        let x = next(STROKE_BOX.width + 1);
        let y = next(STROKE_BOX.height + 1);
        return Array.from({ length: 1 + next(80) }, () => {
          x = Math.min(STROKE_BOX.width, Math.max(0, x + next(11) - 5));
          y = Math.min(STROKE_BOX.height, Math.max(0, y + next(11) - 5));
          return { x, y };
        });
      });
      const text = encodeStrokes(strokes);
      expect(decodeStrokes(text)).toEqual({ ok: true, strokes });
      const points = strokes.reduce((sum, stroke) => sum + stroke.length, 0);
      expect(text.length).toBeLessThan(points * 6 + 10);
    }
  });

  it.each<[string, Point[][], string]>([
    ['no strokes', [], 'no stroke'],
    ['an empty stroke', [[]], 'empty stroke'],
    ['a fractional coordinate', [[{ x: 1.5, y: 2 }]], 'integer box'],
    ['a negative coordinate', [[{ x: -1, y: 2 }]], 'integer box'],
    ['a point beyond the box', [[{ x: STROKE_BOX.width + 1, y: 0 }]], 'integer box'],
    [
      'too many strokes',
      Array.from({ length: MAX_STROKES + 1 }, () => [{ x: 1, y: 1 }]),
      'strokes',
    ],
    ['too many points', [Array.from({ length: MAX_POINTS + 1 }, () => ({ x: 1, y: 1 }))], 'points'],
  ])('refuses %s', (_label, strokes, reason) => {
    expect(strokesProblem(strokes)).toContain(reason);
    expect(() => encodeStrokes(strokes)).toThrow(RangeError);
  });

  it.each([
    ['', 'empty text'],
    ['10,20,3', 'odd number of values'],
    ['10,20;;5,5', 'empty stroke'],
    ['10,-0', 'negative zero'],
    ['010,20', 'leading zero'],
    ['+10,20', 'plus sign'],
    ['10, 20', 'space'],
    ['10.5,20', 'decimal'],
    ['10,20,-11,0', 'leaves the box'],
    ['1001,0', 'outside the box'],
  ])('rejects the non-canonical or invalid text %j (%s)', (text) => {
    expect(decodeStrokes(text).ok).toBe(false);
  });
});

describe('withoutRestingHands', () => {
  const stroke = (points: [number, number][], touch = true): PadStroke => ({
    points: points.map(([x, y]) => ({ x, y })),
    touch,
    beside: [],
  });
  const together = (a: PadStroke, b: PadStroke) => {
    a.beside.push(b);
    b.beside.push(a);
  };
  const line = (touch = true) =>
    stroke(
      [
        [10, 20],
        [60, 90],
      ],
      touch,
    );
  /** Trembles by exactly the allowance. */
  const still = (touch = true) =>
    stroke(
      [
        [900, 380],
        [910, 370],
      ],
      touch,
    );

  it('drops a motionless touch that was down together with a stroke, by finger or pen', () => {
    for (const touch of [true, false]) {
      const [hand, drawn] = [still(), line(touch)];
      together(hand, drawn);
      expect(withoutRestingHands([hand, drawn])).toEqual([drawn]);
      expect(withoutRestingHands([drawn, hand])).toEqual([drawn]);
      // Also when the stroke itself is not among them.
      expect(withoutRestingHands([hand])).toEqual([]);
    }
  });

  it('keeps a dot that was alone, or beside other motionless touches only', () => {
    const [dot, hand, drawn] = [still(), still(), line()];
    together(dot, hand);
    together(hand, drawn);
    expect(withoutRestingHands([dot, hand, drawn])).toEqual([dot, drawn]);
  });

  it('keeps every touch that drew, in order: a hand that drifts too, and a line back to its start', () => {
    const drifted = stroke([
      [900, 380],
      [911, 380],
    ]);
    const back = stroke([
      [10, 20],
      [10, 60],
      [10, 20],
    ]);
    const drawn = line();
    together(drifted, drawn);
    together(back, drawn);
    expect(withoutRestingHands([drawn, back, drifted])).toEqual([drawn, back, drifted]);
  });

  it('keeps a dot of the pen or mouse', () => {
    const [dot, drawn] = [still(false), line()];
    together(dot, drawn);
    expect(withoutRestingHands([dot, drawn])).toEqual([dot, drawn]);
  });
});

// Audit 2026-12-23 (cycle 8): the pad stopped drawing at its caps without a word.
describe('strokesFull', () => {
  const stroke = (points: number) => Array.from({ length: points }, () => ({ x: 1, y: 1 }));
  it('is reached with the last stroke or point that fits, which still encodes', () => {
    const manyStrokes = Array.from({ length: MAX_STROKES }, () => stroke(2));
    const manyPoints = [stroke(MAX_POINTS)];
    expect(strokesFull(manyStrokes)).toBe(true);
    expect(strokesFull(manyPoints)).toBe(true);
    expect(strokesProblem(manyStrokes)).toBeUndefined();
    expect(strokesProblem(manyPoints)).toBeUndefined();
  });

  it('is not reached before', () => {
    expect(strokesFull([])).toBe(false);
    expect(strokesFull(Array.from({ length: MAX_STROKES - 1 }, () => stroke(2)))).toBe(false);
    expect(strokesFull([stroke(MAX_POINTS - 1)])).toBe(false);
  });
});

describe('signatureShapeProblem', () => {
  it.each<[string, Point[][], string | undefined]>([
    [
      'a real signature',
      SAMPLE.concat([
        [
          { x: 40, y: 30 },
          { x: 80, y: 35 },
        ],
      ]),
      undefined,
    ],
    ['a tap', [[{ x: 10, y: 10 }]], 'too few points'],
    [
      'four points',
      [
        [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 200, y: 0 },
          { x: 300, y: 0 },
        ],
      ],
      'too few points',
    ],
    [
      'a vertical line',
      [Array.from({ length: 10 }, (_, i) => ({ x: 500, y: i * 10 }))],
      'too narrow',
    ],
  ])('%s → %s', (_label, strokes, problem) => {
    expect(signatureShapeProblem(strokes)).toBe(problem);
  });

  it('holds the plausibility limits', () => {
    expect(MIN_SIGNATURE_POINTS).toBe(5);
    expect(MIN_SIGNATURE_WIDTH).toBe(40);
  });
});
