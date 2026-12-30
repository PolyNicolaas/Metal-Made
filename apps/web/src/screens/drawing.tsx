import type { CSSProperties, ReactNode } from 'react';
import text from '../config/text.json';
import settings from '../config/viewer.json';

const t = text.setup.picture;
export type Pair = readonly [number, number];
/** Left, bottom, right and top, in millimetres with up as plus. */
export type Frame = readonly [number, number, number, number];

export const LETTER = settings.drawing.letter; // of the picture's size
export const EDGE = settings.drawing.edge;
const WIDE = settings.drawing.wide; // a screen has more room sideways
const TICK = settings.drawing.tick;

/** A drawing in millimetres around what matters, with room for words. */
export function Drawing({ frame: [x0, y0, x1, y1], children }: { frame: Frame; children: (size: number) => ReactNode }) {
  const size = Math.max((x1 - x0) / WIDE, y1 - y0);
  const edge = size * EDGE;
  return (
    <svg viewBox={`${x0 - 1.6 * edge} ${-y1 - edge} ${x1 - x0 + 3.2 * edge} ${y1 - y0 + 2 * edge}`} role="img" aria-label={t.label} style={{ '--letter': size * LETTER } as CSSProperties}>
      {children(size)}
    </svg>
  );
}

export const Box = ({ of: [x0, y0, x1, y1], kind }: { of: Frame; kind: string }) => <rect className={`shape ${kind}`} x={x0} y={-y1} width={Math.max(0, x1 - x0)} height={Math.max(0, y1 - y0)} />;
export const Disc = ({ of: [x0, y0, x1, y1], kind }: { of: Frame; kind: string }) => <circle className={`shape ${kind}`} cx={(x0 + x1) / 2} cy={-(y0 + y1) / 2} r={(x1 - x0) / 2} />;
export const Word = ({ at: [x, y], children, kind }: { at: Pair; children: string; kind?: string }) => (
  <text x={x} y={-y} className={kind}>
    {children}
  </text>
);
export const Line = ({ from: [x0, y0], to: [x1, y1], kind }: { from: Pair; to: Pair; kind: string }) => <line x1={x0} y1={-y0} x2={x1} y2={-y1} className={kind} />;

/** The size to measure, between two points. It can be drawn beside them, with lines back to where it belongs. */
export function Size({ from, to, shift = [0, 0], size, before = false, children }: { from: Pair; to: Pair; shift?: Pair; size: number; /** Writes an upright size on its left. */ before?: boolean; children: string }) {
  const a: Pair = [from[0] + shift[0], from[1] + shift[1]];
  const b: Pair = [to[0] + shift[0], to[1] + shift[1]];
  const flat = a[1] === b[1];
  const tick = size * TICK;
  const end = (p: Pair) => <Line from={flat ? [p[0], p[1] - tick] : [p[0] - tick, p[1]]} to={flat ? [p[0], p[1] + tick] : [p[0] + tick, p[1]]} kind="size" />;
  const middle: Pair = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const gap = size * LETTER;
  return (
    <g>
      <Line from={from} to={a} kind="guide" />
      <Line from={to} to={b} kind="guide" />
      <Line from={a} to={b} kind="size" />
      {end(a)}
      {end(b)}
      <Word at={flat ? [middle[0], middle[1] + gap] : [middle[0] + gap * (before ? -0.6 : 0.6), middle[1]]} kind={flat ? 'amount' : before ? 'amount before' : 'amount aside'}>
        {children}
      </Word>
    </g>
  );
}
