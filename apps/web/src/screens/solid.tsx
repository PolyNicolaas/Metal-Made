import { useId } from 'react';
import settings from '../config/viewer.json';
import type { Pair } from './drawing';

const { away: AWAY, flat: FLAT, flutes: FLUTES, lean: LEAN, groove: GROOVE } = settings.solid;

/** Where a spot this far behind the front of the drawing is seen. Fronts keep their true size, so sizes can be read off them. */
export const behind = ([x, y]: Pair, deep: number): Pair => [x + deep * AWAY[0]!, y + deep * AWAY[1]!];
const line = (points: Pair[]) => points.map(([x, y]) => `${x},${-y}`).join(' ');

interface BlockProps {
  /** Left, bottom, right and top of its front. */
  of: readonly [number, number, number, number];
  deep: number;
  kind: string;
}

/** A block seen from the front, and a little from above and from the right. */
export function Block({ of: [x0, y0, x1, y1], deep, kind }: BlockProps) {
  return (
    <g className={`solid ${kind}`}>
      <polygon className="top" points={line([[x0, y1], [x1, y1], behind([x1, y1], deep), behind([x0, y1], deep)])} />
      <polygon className="side" points={line([[x1, y0], [x1, y1], behind([x1, y1], deep), behind([x1, y0], deep)])} />
      <polygon className="front" points={line([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])} />
    </g>
  );
}

/** The front of something that is made of several blocks, without the lines between them. */
export const Front = ({ of, kind }: { of: Pair[]; kind: string }) => (
  <g className={`solid ${kind}`}>
    <polygon className="front" points={line(of)} />
  </g>
);

interface EndMillProps {
  /** The middle of its tip. */
  at: Pair;
  radius: number;
  round: boolean;
  /** How far up from the tip it has cutting edges. */
  cutting: number;
  /** How far up it is drawn. */
  length: number;
}

/** An end mill, standing up, with its cutting edges winding around it. */
export function EndMill({ at: [x, y], radius: r, round, cutting, length }: EndMillProps) {
  const id = useId();
  const squash = r * FLAT;
  const edge = Math.min(cutting, length);
  const start = round ? r : 0;
  const tip = round ? `A${r} ${r} 0 0 0 ${x + r} ${-y - r}` : `A${r} ${squash} 0 0 0 ${x + r} ${-y}`;
  const outline = `M${x - r} ${-y - length}V${-y - start}${tip}V${-y - length}Z`;
  const pitch = (2 * r * LEAN) / FLUTES;
  const bands = Array.from({ length: Math.ceil((edge + 2 * r * LEAN) / pitch) + 1 }, (_, i) => y - 2 * r * LEAN + i * pitch);
  return (
    <g className="endmill">
      <linearGradient id={`${id}-metal`}>
        <stop className="dark" offset="0" />
        <stop className="light" offset="0.35" />
        <stop className="middle" offset="0.65" />
        <stop className="dark" offset="1" />
      </linearGradient>
      <clipPath id={`${id}-edges`}>
        <path d={`M${x - r} ${-y - edge}V${-y - start}${tip}V${-y - edge}Z`} />
      </clipPath>
      <path className="body" d={outline} fill={`url(#${id}-metal)`} />
      <g clipPath={`url(#${id}-edges)`}>
        {bands.map((low) => (
          <path key={low} className="flute" strokeWidth={pitch * GROOVE} d={`M${x - r * 1.1} ${-low}C${x - r * 0.4} ${-low - r * LEAN * 0.3} ${x + r * 0.4} ${-low - r * LEAN * 1.7} ${x + r * 1.1} ${-low - 2 * r * LEAN}`} />
        ))}
      </g>
      <path className="outline" d={outline} />
    </g>
  );
}

/** An arrow for a movement. */
export function Arrow({ from: [x0, y0], to: [x1, y1], size }: { from: Pair; to: Pair; size: number }) {
  const long = Math.hypot(x1 - x0, y1 - y0);
  const [ux, uy] = [(x1 - x0) / long, (y1 - y0) / long];
  const neck: Pair = [x1 - ux * size, y1 - uy * size];
  return (
    <g className="arrow">
      <line x1={x0} y1={-y0} x2={neck[0]} y2={-neck[1]} strokeWidth={size * 0.32} />
      <polygon points={line([[x1, y1], [neck[0] - uy * size * 0.55, neck[1] + ux * size * 0.55], [neck[0] + uy * size * 0.55, neck[1] - ux * size * 0.55]])} />
    </g>
  );
}
