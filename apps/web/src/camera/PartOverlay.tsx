import text from '../config/text.json';
import type { PartCheckState } from './use-part-check';

/** The design's edges over the picture, coloured by whether the part matches there. */
export function PartOverlay({ state: { shots, selected } }: { state: PartCheckState }) {
  const taken = selected === null ? null : shots[selected]!.taken;
  if (!taken) return null;
  const { spots, worst } = taken.check;
  return (
    <>
      {spots.map((s, i) => (
        <rect key={i} className={`spot ${s.state}`} x={s.at[0] - 1} y={s.at[1] - 1} width={2} height={2} />
      ))}
      {worst && <ellipse cx={worst.at[0]} cy={worst.at[1]} rx={30} ry={30} />}
    </>
  );
}

export function PartLegend({ state: { shots, selected } }: { state: PartCheckState }) {
  if (selected === null || !shots[selected]!.taken) return null;
  return (
    <ul className="legend">
      {Object.entries(text.pictures.legend).map(([state, name]) => (
        <li key={state} className={`spot ${state}`}>
          {name}
        </li>
      ))}
    </ul>
  );
}
