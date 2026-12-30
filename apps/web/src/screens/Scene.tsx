import type { Solid } from '@metal-made/catalog';
import type { SettledJob } from '@metal-made/job';
import { useId } from 'react';
import settings from '../config/viewer.json';
import { Line, Word, type Frame, type Pair } from './drawing';
import { EndMill } from './solid';

const S = settings.scene;

/** A place on the table in millimetres: to the right, to the back and up from the middle of its top. */
export type Spot = readonly [x: number, y: number, z: number];
export interface View {
  /** From the front, or from the right with the front on the left. */
  side: 'front' | 'right';
  /** Straight on, so that both sides can be seen as well, or from a corner. */
  straight?: boolean;
}

const RADIANS = Math.PI / 180;
const [SIN_PITCH, COS_PITCH] = [Math.sin(S.pitch * RADIANS), Math.cos(S.pitch * RADIANS)];

/** Where a spot is seen, from a little above. A round table stays level this way, which a slanted drawing would tilt. */
export const seen = ({ side, straight }: View, [x, y, z]: Spot): Pair => {
  const [across, back] = side === 'front' ? [x, y] : [y, -x];
  const yaw = straight ? 0 : S.yaw * RADIANS;
  return [across * Math.cos(yaw) + back * Math.sin(yaw), z * COS_PITCH + (back * Math.cos(yaw) - across * Math.sin(yaw)) * SIN_PITCH];
};
/** What surrounds all of these places in the drawing. */
export const around = (points: Pair[]): Frame => [Math.min(...points.map(([x]) => x)), Math.min(...points.map(([, y]) => y)), Math.max(...points.map(([x]) => x)), Math.max(...points.map(([, y]) => y))];
export const middleOf = ([ax, ay]: Pair, [bx, by]: Pair): Pair => [(ax + bx) / 2, (ay + by) / 2];

export interface Body {
  /** Its lowest corner at the left and the front. */
  from: Spot;
  to: Spot;
  round: boolean;
}

const ring = ({ from, to }: Body, view: View, z: number) => {
  const [cx, cy, r] = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (to[0] - from[0]) / 2];
  return Array.from({ length: S.smooth }, (_, i) => (i * 2 * Math.PI) / S.smooth).map((a) => seen(view, [cx + r * Math.cos(a), cy + r * Math.sin(a), z]));
};

/** Every place where it could reach the edge of the drawing. */
export const outline = (body: Body, view: View): Pair[] => {
  const { from, to, round } = body;
  if (round) return [...ring(body, view, from[2]), ...ring(body, view, to[2])];
  return [from[0], to[0]].flatMap((x) => [from[1], to[1]].flatMap((y) => [from[2], to[2]].map((z) => seen(view, [x, y, z]))));
};

/** The tightest line around points, against the clock. */
function hull(points: Pair[]): Pair[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (from: Pair[]) => {
    const kept: Pair[] = [];
    for (const p of from) {
      for (let a = kept.at(-2), b = kept.at(-1); a && b && (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) <= 0; a = kept.at(-2), b = kept.at(-1)) kept.pop();
      kept.push(p);
    }
    return kept.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.toReversed())];
}

/** Points for a line or a face in the drawing. */
export const line = (points: Pair[]) => points.map(([x, y]) => `${x},${-y}`).join(' ');

/** A box or an upright cylinder, seen from a side and a little from above. */
export function Shape({ of, view, kind }: { of: Body; view: View; kind: string }) {
  const { from, to, round } = of;
  if (!round) {
    const [[x0, y0, z0], [x1, y1, z1]] = [from, to];
    const faces: Record<'top' | 'side' | 'front', Spot[]> = {
      top: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
      front: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
      side: [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]],
    };
    // seen from the right, the right side is the front, and the back is the side
    if (view.side === 'right') [faces.front, faces.side] = [faces.side, [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]];
    return (
      <g className={`solid ${kind}`}>
        {(['top', 'side', 'front'] as const).map((face) => (face === 'side' && view.straight ? null : <polygon key={face} className={face} points={line(faces[face].map((spot) => seen(view, spot)))} />))}
      </g>
    );
  }
  return (
    <g className={`solid ${kind}`}>
      <polygon className="front" points={line(hull(outline(of, view)))} />
      <polygon className="top" points={line(ring(of, view, to[2]))} />
    </g>
  );
}

/** Left, front, right and back of the table's top, and how thick it is. */
function tableFrame(table: Solid): { top: Frame; thick: number; round: boolean } {
  if (table.shape === 'box') return { top: [table.min[0], table.min[1], table.max[0], table.max[1]], thick: table.max[2] - table.min[2], round: false };
  const r = table.radius;
  return { top: [-r, -r, r, r], thick: table.to - table.from, round: true };
}

const JAW_WALL = settings.drawing.jawWall; // of the vise's width, only for the drawing

export const tableOf = (settled: SettledJob): Body => {
  const { top, thick, round } = tableFrame(settled.mill.shapes.table);
  return { from: [top[0], top[1], -Math.min(thick, S.tableShown)], to: [top[2], top[3], 0], round };
};

/** The middle of its rim, where its name is written. */
export function nameOfTable({ from, to, round }: Body, view: View): Pair {
  const rim = around(outline({ from, to: [to[0], to[1], from[2]], round }, view));
  return [(rim[0] + rim[2]) / 2, rim[1] - from[2] / 2];
}

/** What stands on the table, by its measurements. The vise is its floor and then its two jaws, or the nut around a bar. */
export function bodiesOf(settled: SettledJob, lift = 0): { table: Body; vise: Body[]; blank: Body; floor: number } {
  const { measured: m, bar } = settled;
  const under = Math.max(0, m.stockTop - m.stockZ);
  const floor = Math.max(0, Math.min(under, m.jawTop));
  const [vx0, vx1, vy0, vy1] = [m.viseCentreX - m.viseX / 2, m.viseCentreX + m.viseX / 2, m.viseCentreY - m.viseY / 2, m.viseCentreY + m.viseY / 2];
  const [bx0, bx1, by0, by1] = [m.centreX - m.stockX / 2, m.centreX + m.stockX / 2, m.centreY - m.stockY / 2, m.centreY + m.stockY / 2];
  const wall = m.viseX * JAW_WALL;
  const box = (x0: number, z0: number, x1: number, z1: number): Body => ({ from: [x0, vy0, z0 + lift], to: [x1, vy1, z1 + lift], round: !!bar });
  return {
    table: tableOf(settled),
    vise: bar ? [box(vx0, 0, vx1, m.jawTop)] : [box(vx0, 0, vx1, floor), box(vx0, floor, Math.min(vx0 + wall, bx0), m.jawTop), box(Math.max(vx1 - wall, bx1), floor, vx1, m.jawTop)],
    blank: { from: [bx0, by0, bar ? Math.max(under, m.jawTop) : under], to: [bx1, by1, m.stockTop], round: !!bar },
    floor,
  };
}

/** In front of a collet's nut, which is too low to write on. */
export function underNut({ measured: m }: SettledJob, view: View, words: number, lift = 0): Pair {
  const [x, y] = seen(view, view.side === 'front' ? [m.viseCentreX, m.viseCentreY - m.viseY / 2, lift] : [m.viseCentreX + m.viseX / 2, m.viseCentreY, lift]);
  return [x, y - words * 0.6];
}

/** A place to measure from or to, with its letter. */
export const Mark = ({ at: [x, y], size, children }: { at: Pair; size: number; children: string }) => (
  <g className="mark">
    <circle cx={x} cy={-y} r={size * S.mark} />
    <text x={x} y={-y} style={{ fontSize: size * S.mark * 1.5 }}>
      {children}
    </text>
  </g>
);

interface SpanProps {
  from: Pair;
  to: Pair;
  size: number;
  /** Where its words stand. */
  words: 'above' | 'below' | 'left' | 'right';
  /** The letters of its two ends. */
  marks?: string;
  /** What it is measured with, and to which side of the line that is held. A ruler goes on beyond one of the ends. */
  held?: { tool: 'calipers' | 'ruler'; to: Pair; beyond?: 'from' | 'to' };
  children: string;
}

/** A size to measure, in any direction, with what measures it in place. */
export function Span({ from, to, size, words, marks, held, children }: SpanProps) {
  const long = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  const along: Pair = [(to[0] - from[0]) / long, (to[1] - from[1]) / long];
  const reach = held ? size * (held.tool === 'calipers' ? S.jaw + S.beam : S.beam * 2) : 0;
  const out: Pair = held ? held.to : [0, 0];
  const gap = size * S.letter;
  const [mx, my] = middleOf(from, to);
  const past: Pair = [mx + out[0] * reach, my + out[1] * reach];
  const low = Math.min(from[0], to[0]) + out[0] * reach;
  const at: Pair = ({ above: [past[0], past[1] + gap], below: [past[0], past[1] - gap], left: [low - gap * (held ? 0.5 : 0.9), past[1]], right: [past[0] + gap * 0.7, past[1]] } as const)[words];
  const spot = (p: Pair, a: number, o: number): Pair => [p[0] + along[0] * a + out[0] * o, p[1] + along[1] * a + out[1] * o];
  const [jaw, beam] = [size * S.jaw, size * S.beam];
  // two letters that would cover each other move apart along the line
  const apart = Math.max(0, size * S.mark * 2.2 - long) / 2;
  const beyond = held?.beyond === 'from' ? [beam * 2, 0] : [0, beam * 2];
  const marksOf = Array.from({ length: Math.floor(long / S.every) + 1 }, (_, i) => i * S.every);
  return (
    <g>
      {held?.tool === 'calipers' && (
        <g className="gauge">
          <polygon points={line([spot(from, 0, -beam * 0.6), spot(from, 0, jaw), spot(from, -beam, jaw), spot(from, -beam * 0.3, -beam * 0.6)])} />
          <polygon points={line([spot(to, 0, -beam * 0.6), spot(to, 0, jaw), spot(to, beam, jaw), spot(to, beam * 0.3, -beam * 0.6)])} />
          <polygon points={line([spot(from, -beam, jaw), spot(to, beam, jaw), spot(to, beam, jaw + beam), spot(from, -beam, jaw + beam)])} />
        </g>
      )}
      {held?.tool === 'ruler' && (
        <g className="gauge">
          <polygon points={line([spot(from, -beyond[0]!, beam * 0.5), spot(to, beyond[1]!, beam * 0.5), spot(to, beyond[1]!, beam * 2), spot(from, -beyond[0]!, beam * 2)])} />
          {marksOf.map((a) => (
            <Line key={a} from={spot(from, a, beam * 0.5)} to={spot(from, a, beam * 1.1)} kind="tick" />
          ))}
        </g>
      )}
      <Line from={from} to={to} kind="size" />
      {marks && <Mark at={spot(from, -apart, 0)} size={size}>{marks[0]!}</Mark>}
      {marks && <Mark at={spot(to, apart, 0)} size={size}>{marks[1]!}</Mark>}
      <Word at={at} kind={{ above: 'amount', below: 'amount', left: 'amount before', right: 'amount aside' }[words]}>
        {children}
      </Word>
    </g>
  );
}

/** A tool in its holder, standing with the middle of its tip at a place in the drawing. */
export function StandingTool({ of: { tool, holder, measured }, at: [x, y], round }: { of: SettledJob['tools'][number]; at: Pair; round: boolean }) {
  const id = useId();
  const [shank, nut] = [tool.shankDiameter.value / 2, holder.nutRadius.value];
  const [stickOut, long] = [measured.stickOut, holder.length.value];
  const edge = Math.min(tool.cuttingLength.value, stickOut);
  const part = (r: number, from: number, to: number) => <rect className="nut" x={x - r} y={-y - to} width={2 * r} height={to - from} fill={`url(#${id})`} />;
  return (
    <>
      <linearGradient id={id}>
        <stop className="dark-steel" offset="0" />
        <stop className="light-steel" offset="0.35" />
        <stop className="middle-steel" offset="0.65" />
        <stop className="dark-steel" offset="1" />
      </linearGradient>
      {part(shank, edge, stickOut)}
      <EndMill at={[x, y]} radius={tool.diameter.value / 2} round={round} cutting={edge} length={edge} />
      {part(nut * S.body, stickOut + long * S.nut, stickOut + long)}
      {part(nut, stickOut, stickOut + long * S.nut)}
    </>
  );
}
