import type { SettledJob } from '@metal-made/job';
import text from '../config/text.json';
import type { SimulatedProgram } from '../job/plan-worker';
import type { ComparisonState } from '../job/use-comparison';
import { fill, showNumber } from '../ui/format';
import { failureWords } from './plan-words';

const t = text.simulate.compare;
type Result = SimulatedProgram['result'];

/** What the post and the small turns change about this job. */
export function Comparison({ result, comparison: { plain, state, failed, start }, settled, clock }: { result: Result; comparison: ComparisonState; settled: SettledJob; clock: (seconds: number) => string }) {
  if (state === 'done' && !plain) return <p className="soft">{t.none}</p>;
  if (state !== 'done' || !plain)
    return (
      <>
        <button type="button" disabled={state === 'busy'} onClick={start}>
          {state === 'busy' ? t.busy : t.start}
        </button>
        {failed && <p className="bad">{t.failed} {failureWords(failed, settled).why} {failureWords(failed, settled).fix}</p>}
      </>
    );
  const rows: [string, (s: Result) => string][] = [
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
