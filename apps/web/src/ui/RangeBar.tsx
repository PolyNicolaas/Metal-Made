import text from '../config/text.json';
import settings from '../config/viewer.json';
import { fill, showNumber } from './format';
import { zonesOf, type RangeOf } from './range';

const t = text.plan.range;
const APART = settings.range.apart;
const PERCENT = 100;

interface Props extends RangeOf {
  unit: string;
  /** How the value is shown, for one kept in another unit. */
  scale: number;
}

/** Where a value stands between what is fine and what could go wrong. Only to look at: the number is changed in its field. */
export function RangeBar({ unit, scale, ...range }: Props) {
  const { now, suggested } = range;
  const zones = zonesOf(range);
  const end = zones.at(-1)!.to;
  const at = (v: number) => `${(v / end) * PERCENT}%`;
  const show = (v: number) => showNumber(v * scale, 2);
  // two numbers that would touch say little more than one
  const marks = zones.slice(1).reduce<number[]>((kept, { from }) => (kept.length && from - kept.at(-1)! < end * APART ? kept : [...kept, from]), []);
  const words = zones.map(({ kind, from, to }, i) => fill(i === zones.length - 1 ? t.from : t.zone, { name: t[kind], from: show(from), to: show(to) })).join(', ');
  return (
    <div className="range" role="img" aria-label={fill(t.label, { now: show(now), suggested: show(suggested), unit, zones: words })}>
      {zones.map(({ kind, from, to }) => (
        <i key={from} className={kind} style={{ left: at(from), width: at(to - from) }} />
      ))}
      <i className="suggested" style={{ left: at(suggested) }} />
      <i className="now" style={{ left: at(now) }} />
      {marks.map((v) => (
        <span key={v} style={{ left: at(v) }}>
          {show(v)}
        </span>
      ))}
    </div>
  );
}

/** What the marks and colours of the bars mean, once for a group of them. */
export const RangeKey = () => (
  <ul className="key">
    <li className="now">{t.now}</li>
    <li className="suggested">{t.suggested}</li>
    <li className="fine">{t.fine}</li>
    <li className="warns">{t.warns}</li>
    <li className="stops">{t.stops}</li>
  </ul>
);
