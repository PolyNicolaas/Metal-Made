import type { CSSProperties, ReactNode } from 'react';
import settings from '../config/viewer.json';
import { LETTER, type Pair } from './drawing';

const ASPECT = settings.sketch.aspect;

/** The height of a sketch that is this wide. */
export const heightOf = (width: number) => width / ASPECT;

interface Props {
  /** Left and bottom of what is shown, in millimetres with up as plus. */
  from: Pair;
  width: number;
  /** What it shows, for someone who can't see it. */
  label: string;
  children: ReactNode;
}

/** A small drawing beside a setting. What goes on past its edges is cut off. */
export function Sketch({ from: [x, y], width, label, children }: Props) {
  const height = heightOf(width);
  return (
    <div className="drawing sketch">
      <svg viewBox={`${x} ${-y - height} ${width} ${height}`} role="img" aria-label={label} style={{ '--letter': height * LETTER } as CSSProperties}>
        {children}
      </svg>
    </div>
  );
}

export const Shape = ({ points, kind }: { points: Pair[]; kind: string }) => <polygon className={`shape ${kind}`} points={points.map(([x, y]) => `${x},${-y}`).join(' ')} />;

/** What the colours of a sketch mean. */
export const SketchKey = ({ children }: { children: [kind: string, words: string][] }) => (
  <ul className="key">
    {children.map(([kind, words]) => (
      <li key={kind} className={kind}>
        {words}
      </li>
    ))}
  </ul>
);
