import type { Simulation } from '@metal-made/simulator';
import text from '../config/text.json';
import type { ComparisonState } from '../job/use-comparison';
import { fill, showNumber } from '../ui/format';

const t = text.simulate.compare;

/** What the post and the small turns change about this job. */
export function Comparison({ result, comparison: { plain, state, start }, clock }: { result: Simulation; comparison: ComparisonState; clock: (seconds: number) => string }) {
  if (state === 'done' && !plain) return <p className="soft">{t.none}</p>;
  if (state !== 'done' || !plain)
    return (
      <>
        <button type="button" disabled={state === 'busy'} onClick={start}>
          {state === 'busy' ? t.busy : t.start}
        </button>
        {state === 'failed' && <p className="bad">{t.failed}</p>}
      </>
    );
  const rows: [string, (s: Simulation) => string][] = [
    [fill(t.rows.share, { close: showNumber(result.comparison.close, 1) }), (s) => `${showNumber(Math.floor(s.comparison.share * 100), 0)}%`],
    [t.rows.most, (s) => `${showNumber(s.comparison.most, 1)} mm`],
    [t.rows.issues, (s) => String(s.issues.length)],
    [t.rows.time, (s) => clock(s.seconds)],
  ];
  return (
    <table>
      <thead>
        <tr>
          <td />
          <th scope="col">{t.head.off}</th>
          <th scope="col">{t.head.on}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, show]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>{show(plain)}</td>
            <td>{show(result)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
