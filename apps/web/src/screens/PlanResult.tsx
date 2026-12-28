import { isLooselyHeld, type SettledJob } from '@metal-made/job';
import type { Finding } from '@metal-made/toolpath';
import text from '../config/text.json';
import type { PlanState } from '../job/use-plan';
import { fill, showAmount, showNumber } from '../ui/format';
import { looselyHeld } from './setup-words';

const t = text.plan;
const list = new Intl.ListFormat('en', { type: 'conjunction' });
const either = new Intl.ListFormat('en', { type: 'disjunction' });
const LEVEL_CLASS = { problem: 'bad', warning: 'warn', note: 'soft' };

function showTime(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes < 60 ? fill(t.minutes, { n: String(minutes) }) : fill(t.hours, { h: String(Math.floor(minutes / 60)), m: String(minutes % 60) });
}

export const isTooLarge = (files: string[], { mill }: SettledJob) => files.some((file) => file.length > mill.controller.maxFileSize.value);

/** What the planner made of the job, in words. */
export function PlanResult({ plan: { answer, busy, failed }, settled }: { plan: PlanState; settled: SettledJob }) {
  if (failed) return <p role="status" className="bad">{t.failed}</p>;
  if (busy || !answer) return <p role="status">{t.busy}</p>;
  const { plan, files } = answer;
  const { guessed, all } = settled.asked;
  const { maxFileSize } = settled.mill.controller;
  const tooLarge = isTooLarge(files, settled);
  const sideName = (id?: string) => settled.sides.find((s) => s.id === id)?.name ?? '';
  const inWords = ({ code, side, axis, values = {} }: Finding) =>
    fill(t.findings[code], {
      side: sideName(side),
      axis: axis?.toUpperCase() ?? '',
      material: settled.material.name,
      why: settled.material.notReady?.why ?? '',
      tools: either.format(settled.suitable.map((o) => o.name)),
      ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k, showNumber(v, k === 'volume' ? 0 : 1)])),
    });
  const words = (f: Finding) => (f.tool !== undefined && settled.tools.length > 1 ? fill(t.about, { number: String(f.tool), finding: inWords(f) }) : inWords(f));
  return (
    <div role="status">
      <p>
        <strong className={plan.usable && !tooLarge ? 'good' : 'bad'}>{plan.usable && !tooLarge ? t.ready : t.notReady}</strong>{' '}
        {plan.usable && fill(t.time, { minutes: showTime(plan.seconds) })}
      </p>
      {settled.material.beta && (
        <p className="warn">
          <strong>{t.beta}</strong> {settled.material.beta.why}
        </p>
      )}
      <ul className="findings">
        {files.length > 1 && !tooLarge && <li className="soft">{fill(t.inFiles, { n: String(files.length), size: showAmount(maxFileSize) })}</li>}
        {tooLarge && <li className="bad">{fill(t.tooLarge, { size: showAmount(maxFileSize) })}</li>}
        {settled.tools.map(({ number, past }) =>
          past.length ? (
            <li key={`past ${number}`} className="warn">
              {settled.tools.length > 1 && `T${number}: `}
              {fill(t.pastAdvice, { values: list.format(past.map((key) => t.values[key].toLowerCase())) })}
            </li>
          ) : null,
        )}
        {settled.tools.map((own) =>
          isLooselyHeld(own) ? (
            <li key={`held ${own.number}`} className="warn">
              {settled.tools.length > 1 && `T${own.number}: `}
              {looselyHeld(own)}
            </li>
          ) : null,
        )}
        {plan.findings.map((f, i) => (
          <li key={i} className={LEVEL_CLASS[f.level]}>
            {words(f)}
          </li>
        ))}
        {guessed > 0 && <li className="soft">{fill(t.guesses, { n: String(guessed), all: String(all) })}</li>}
      </ul>
    </div>
  );
}
