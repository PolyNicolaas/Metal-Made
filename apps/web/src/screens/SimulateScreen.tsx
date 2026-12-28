import type { Mill } from '@metal-made/catalog';
import type { SettledJob } from '@metal-made/job';
import type { Issue } from '@metal-made/simulator';
import settings from '../config/simulate.json';
import text from '../config/text.json';
import type { ComparisonState } from '../job/use-comparison';
import type { PlanState } from '../job/use-plan';
import type { Playback } from '../job/use-playback';
import { fill, showNumber } from '../ui/format';
import { Comparison } from './Comparison';
import { PlanFailed } from './PlanFailed';
import { stepAt } from '../viewer/replay';

const t = text.simulate;
const LEAST_BEND = 0.01; // less would promise more than the estimate can
const list = new Intl.ListFormat('en', { type: 'conjunction' });

function clock(seconds: number): string {
  const s = Math.round(seconds);
  const two = (n: number) => String(n).padStart(2, '0');
  const hours = Math.floor(s / 3600);
  return `${hours ? `${hours}:` : ''}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}
/** Which axes the tool and the part move along on this mill. */
function axesOf({ carriedBy, turning }: Mill): string {
  const by = (what: 'spindle' | 'table') => (['x', 'y', 'z'] as const).filter((axis) => carriedBy[axis] === what).map((axis) => axis.toUpperCase());
  const say = (sentence: string, letters: string[]) => (letters.length ? [fill(sentence, { axes: list.format(letters) })] : []);
  return [...say(t.axes.tool, by('spindle')), ...say(t.axes.part, by('table')), ...say(t.axes.turns, turning.map((a) => a.letter)), t.axes.arrows].join(' ');
}
const words = ({ code, moving, obstacle, detail = '', value = 0 }: Issue) =>
  fill(t.issues[code], { moving: moving ? t.moving[moving] : '', obstacle: !obstacle ? '' : obstacle === 'mill' ? detail : fill(t.obstacle[obstacle], { n: detail }), detail, value: showNumber(value, 2) });

export function SimulateScreen({ plan: { answer, busy, failed, simulated, retry }, playback, settled, comparison: before }: { plan: PlanState; playback: Playback; settled: SettledJob; comparison: ComparisonState }) {
  const head = (
    <>
      <h1>{text.steps.simulate}</h1>
      <p className="soft">{text.workflow.notes.simulate}</p>
    </>
  );
  if (failed) return <>{head}<PlanFailed failure={failed} settled={settled} retry={retry} /></>;
  if (!busy && answer && answer.gcode === null) return <>{head}<p role="status"><a href="#plan">{t.blocked}</a></p></>;
  if (busy || !simulated || !answer?.gcode) return <>{head}<p role="status">{t.busy}</p></>;

  const { issues, steps, comparison, load, widest, bend } = simulated.result;
  const bad = issues.some((i) => i.level === 'problem');
  const { time, end, playing, speed, setSpeed, seek, toggle } = playback;
  const { guessed, all } = settled.asked;
  const unsure = !bad && guessed > 0;
  const line = steps[stepAt(steps, time)]!.line;
  return (
    <>
      {head}
      <div role="status">
        <p>
          <strong className={bad ? 'bad' : issues.length || unsure ? 'warn' : 'good'}>{bad ? t.bad : issues.length ? t.warned : unsure ? t.unsure : t.clean}</strong>
          {unsure && ` ${fill(t.guesses, { n: String(guessed), all: String(all) })}`}
        </p>
      </div>
      <ul className="findings">
        {issues.map((issue, i) => (
          <li key={i} className={issue.level === 'problem' ? 'bad' : 'warn'}>
            {words(issue)} {issue.count > 1 && fill(t.often, { n: showNumber(issue.count, 0) })}{' '}
            {issue.line > 0 && (
              <button type="button" className="link" onClick={() => seek(issue.time)}>
                {t.show}
              </button>
            )}
          </li>
        ))}
      </ul>
      <p>
        {fill(t.finished, { share: showNumber(Math.floor(comparison.share * 100), 0), close: showNumber(comparison.close, 1), most: showNumber(comparison.most, 1) })}{' '}
        {fill(t.load, { share: showNumber(load.share * 100, 0) })}
        <button type="button" className="link" onClick={() => seek(load.time)}>
          {t.show}
        </button>
      </p>
      {widest && (
        <p>
          {fill(t.widest, { share: showNumber(widest.share * 100, 0), advised: showNumber(settled.material.narrow!.width.value * 100, 0) })}
          <button type="button" className="link" onClick={() => seek(widest.time)}>
            {t.show}
          </button>
        </p>
      )}
      {answer.plan.post && Number.isFinite(bend) && <p>{fill(t.bend, { mm: showNumber(Math.max(bend, LEAST_BEND), 2) })}</p>}
      {(settled.post || settled.steps) && <Comparison result={simulated.result} comparison={before} settled={settled} clock={clock} />}
      <div className="player">
        <button type="button" onClick={toggle}>
          {playing ? t.pause : t.play}
        </button>
        <label>
          {t.speed}{' '}
          <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
            {settings.speeds.map((n) => (
              <option key={n} value={n}>
                {fill(t.times, { n: String(n) })}
              </option>
            ))}
          </select>
        </label>
        <span className="time">{fill(t.clock, { now: clock(time), all: clock(end) })}</span>
        <input
          type="range"
          aria-label={t.position}
          aria-valuetext={fill(t.clock, { now: clock(time), all: clock(end) })}
          min={0}
          max={Math.ceil(end)}
          step={1}
          value={time}
          onChange={(e) => seek(Math.min(end, Number(e.target.value)))}
        />
        <code>
          {line > 0 && `${fill(t.line, { n: String(line) })}: ${answer.gcode.split('\n', line)[line - 1]}`}
        </code>
      </div>
      <p className="soft">{axesOf(simulated.input.mill)}</p>
      <p className="soft">{t.limits}</p>
    </>
  );
}
