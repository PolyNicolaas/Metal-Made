import { isLooselyHeld, type SettledJob } from '@metal-made/job';
import type { Finding } from '@metal-made/toolpath';
import { useEffect, useState } from 'react';
import settings from '../config/job.json';
import text from '../config/text.json';
import type { AdviceState } from '../job/use-advice';
import { canRun, inOrder } from '../job/programs';
import type { PlanState } from '../job/use-plan';
import { fill, showAmount } from '../ui/format';
import { goTo } from '../ui/go-to';
import { CopyDetails } from './CopyDetails';
import { changesFor, failureWords, findingWords, stepWords } from './plan-words';
import { PlanFailed } from './PlanFailed';
import { looselyHeld } from './setup-words';

const t = text.plan;
const list = new Intl.ListFormat('en', { type: 'conjunction' });
const LEVEL_CLASS = { problem: 'bad', warning: 'warn', note: 'soft' };
const LEVELS: Finding['level'][] = ['problem', 'warning', 'note'];

function showTime(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes < 60 ? fill(t.minutes, { n: String(minutes) }) : fill(t.hours, { h: String(Math.floor(minutes / 60)), m: String(minutes % 60) });
}

export const isTooLarge = (files: string[], { mill }: SettledJob) => files.some((file) => file.length > mill.controller.maxFileSize.value);

/** Says what the planner is doing, and after a while that it is not stuck. */
function Busy({ step }: { step: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), settings.slowAfter);
    return () => clearTimeout(timer);
  }, []);
  return (
    <>
      <p role="status">
        {t.busy} {slow && t.slow}
      </p>
      {step && <p className="soft">{step}</p>}
    </>
  );
}

/** One thing that is wrong or good to know, with what to do about it and links to the settings that can solve it. */
function Told({ finding, why, settled }: { finding: Finding; why: string; settled: SettledJob }) {
  const { fix } = findingWords(finding, settled);
  const changes = finding.level === 'note' ? [] : changesFor(finding, settled);
  return (
    <li className={LEVEL_CLASS[finding.level]}>
      {why} <span className="fix">{fix}</span>
      {changes.length > 0 && (
        <span className="changes">
          {t.change.title}
          {changes.map(({ name, setup, plan }) =>
            setup ? (
              <a key={setup} href={`#setup/${setup}`}>
                {name}
              </a>
            ) : (
              <button key={plan} type="button" className="link" onClick={() => goTo('plan', plan!)}>
                {name}
              </button>
            ),
          )}
        </span>
      )}
    </li>
  );
}

/** What the planner made of the job, in words. */
export function PlanResult({ plan: { answer, busy, doing, failed, retry }, settled, advice }: { plan: PlanState; settled: SettledJob; advice?: AdviceState }) {
  if (failed && !answer) return <PlanFailed failure={failed} settled={settled} retry={retry} />;
  if (busy || !answer) return <Busy step={stepWords(doing, settled)} />;
  const { plan, under } = answer;
  const files = inOrder(answer).flatMap((program) => program.files);
  const usable = canRun(answer);
  const { guessed, all } = settled.asked;
  const { maxFileSize } = settled.mill.controller;
  const tooLarge = isTooLarge(files, settled);
  // what both programs run into needs saying once, and notes on the first would only be about what the second one does
  const said = new Set(plan.findings.map((f) => JSON.stringify(f)));
  const below = (under?.plan.findings ?? []).filter((f) => f.level !== 'note' && !said.has(JSON.stringify(f)));
  const findings = [...plan.findings, ...below].sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
  const problems = findings.filter((f) => f.level === 'problem').length;
  const say = (f: Finding) => (below.includes(f) ? fill(t.ofUnder, { finding: findingWords(f, settled).why }) : findingWords(f, settled).why);
  const noAdvice = advice?.failed && failureWords(advice.failed, settled);
  return (
    <div role="status">
      <p>
        <strong className={usable && !tooLarge ? 'good' : 'bad'}>{usable && !tooLarge ? t.ready : t.notReady}</strong>{' '}
        {usable && fill(under ? t.timeOfTwo : t.time, { minutes: showTime(plan.seconds + (under?.plan.seconds ?? 0)) })}
        {problems > 0 && fill(problems === 1 ? t.toFix.one : t.toFix.other, { n: String(problems) })}
      </p>
      <ul className="findings">
        {findings.slice(0, problems).map((f, i) => (
          <Told key={i} finding={f} why={say(f)} settled={settled} />
        ))}
        {noAdvice && advice.failed && (
          <li className="warn">
            {noAdvice.why} {t.failure.noAdvice} <span className="soft">{fill(t.failure.reported, { detail: advice.failed.detail })}</span>{' '}
            <button type="button" className="link" onClick={advice.retry}>
              {t.failure.retry}
            </button>
          </li>
        )}
        {files.length > (under ? 2 : 1) && !tooLarge && <li className="soft">{fill(t.inFiles, { n: String(files.length), size: showAmount(maxFileSize) })}</li>}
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
        {findings.slice(problems).map((f, i) => (
          <Told key={i} finding={f} why={say(f)} settled={settled} />
        ))}
        {guessed > 0 && <li className="soft">{fill(t.guesses, { n: String(guessed), all: String(all) })}</li>}
      </ul>
      {(problems > 0 || tooLarge) && <CopyDetails settled={settled} messages={[...findings.map(say), ...(tooLarge ? [fill(t.tooLarge, { size: showAmount(maxFileSize) })] : [])]} />}
      {failed && <PlanFailed failure={failed} settled={settled} retry={retry} />}
    </div>
  );
}
