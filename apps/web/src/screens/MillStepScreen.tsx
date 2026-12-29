import { setDone, touchOff, type Job, type SettledJob } from '@metal-made/job';
import { useEffect, useRef, type FormEvent } from 'react';
import text from '../config/text.json';
import { markOf } from '../job/use-milled';
import type { JobState } from '../job/use-job';
import type { Units } from '../job/use-units';
import { inOrder } from '../job/programs';
import { fill } from '../ui/format';
import { saveFile } from '../ui/save-file';
import type { SimulatedProgram } from '../job/plan-worker';
import { Correct, TouchFace, TouchReady } from './TouchFields';
import { FromCatalog } from './SetupFields';
import type { MillStep } from './mill-steps';
import { SaveJob, savingOf, type SaveProps } from './SaveJob';
import { TouchPicture } from './TouchPicture';

const t = text.mill;

export interface MillStepProps extends SaveProps {
  step: MillStep;
  steps: MillStep[];
  state: JobState;
  units: Units;
}

/** One thing to do at the mill, with nothing else on the screen. */
export function MillStepScreen(props: MillStepProps) {
  const { step, steps, state, settled, plan, change, milled } = props;
  const at = steps.indexOf(step);
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => top.current?.focus({ preventScroll: true }), []);
  const before = steps[at - 1];
  const next = steps[at + 1];
  const { ready } = savingOf({ plan, settled, change });
  const mark = plan.answer && !plan.busy ? markOf(plan.answer) : null;
  const ownAnswer = step.kind === 'ready' || step.kind === 'practice'; // the person says so, and the app can't tell
  const mayAnswer = step.kind !== 'practice' || (ready && mark !== null);
  const go = (event: FormEvent) => {
    event.preventDefault();
    if (step.kind === 'ready') state.change((j: Job) => setDone(j, 'touch', true));
    if (step.kind === 'practice') milled.setPractised(mark);
    location.hash = next ? `make/${next.id}` : 'make';
  };
  const asks = ownAnswer && !step.done;
  const skips = !asks && !step.done && next;
  return (
    <main className="job">
      <TouchPicture step={step} settled={settled} units={props.units} />
      <section className="panel">
        <form className="stepper" onSubmit={go} noValidate>
          <p className="at">
            <span className="soft">{fill(text.setup.at, { n: String(at + 1), all: String(steps.length) })}</span>
            <a className="back" href="#make">
              {text.setup.list}
            </a>
          </p>
          <progress value={steps.filter((s) => s.done).length} max={steps.length} aria-hidden="true" />
          <h1 ref={top} tabIndex={-1}>
            {step.name}
          </h1>
          <Fields {...props} />
          <p className="turns">
            {before && (
              <a className="button" href={`#make/${before.id}`}>
                {text.setup.back}
              </a>
            )}
            <button type="submit" className={skips ? undefined : 'main button'} disabled={asks && !mayAnswer}>
              {asks ? (step.kind === 'practice' ? t.practice.worked : text.setup.done) : skips ? text.setup.skip : next ? text.setup.next : t.cut.finish}
            </button>
          </p>
          {asks && step.kind === 'practice' && next && <a href={`#make/${next.id}`}>{text.setup.skip}</a>}
          {ownAnswer && step.done && (
            <button type="button" className="link" onClick={() => (step.kind === 'ready' ? state.change((j) => setDone(j, 'touch', false)) : milled.setPractised(null))}>
              {text.setup.undo}
            </button>
          )}
        </form>
      </section>
    </main>
  );
}

function Fields(props: MillStepProps) {
  const { step } = props;
  if (step.kind === 'ready') return <TouchReady {...props} />;
  if (step.kind === 'touch') return <TouchFace {...props} face={step.key} />;
  if (step.kind === 'correct') return <Correct {...props} />;
  if (step.kind === 'save') return <Save {...props} />;
  return step.kind === 'practice' ? <Practice {...props} /> : <Cut {...props} />;
}

/** What the person skipped on the way here, with the way back to it. */
function Skipped({ settled, steps, of }: { settled: SettledJob; steps: MillStep[]; of: MillStep['kind'][] }) {
  const off = touchOff(settled);
  const open = steps.filter((s) => !s.done && of.includes(s.kind));
  if (!open.length) return null;
  return (
    <p className="warn">
      {t.skipped}{' '}
      {open.map((s, i) => (
        <span key={s.id}>
          {i > 0 && ', '}
          <a href={`#make/${s.kind === 'correct' && !off.complete ? 'touch' : s.id}`}>{s.name}</a>
        </span>
      ))}
    </p>
  );
}

function Save({ settled, steps, milled, plan, ...rest }: MillStepProps) {
  const mark = plan.answer && !plan.busy ? markOf(plan.answer) : null;
  return (
    <>
      <p>{t.save.how}</p>
      <Skipped settled={settled} steps={steps} of={['correct']} />
      {milled.saved !== null && mark !== null && milled.saved !== mark && <p className="warn">{t.save.changed}</p>}
      <SaveJob {...{ settled, milled, plan }} partName={rest.partName} change={rest.change} />
    </>
  );
}

function Practice({ settled, steps, plan, partName, change }: MillStepProps) {
  const { mill } = settled;
  const { ready } = savingOf({ plan, settled, change });
  const programs = !plan.busy && plan.simulated ? inOrder<SimulatedProgram>(plan.simulated) : [];
  const two = programs.length > 1;
  const blocked = programs.some((p) => !p.practice);
  const minutes = programs.reduce((n, p) => n + (p.practice?.seconds ?? 0), 0) / 60;
  return (
    <>
      <p>{t.practice.intro}</p>
      <Skipped settled={settled} steps={steps} of={['correct']} />
      <div className="buttons">
        {(programs.length ? programs : [null]).map((p, i) => (
          <button key={i} type="button" className="main button" disabled={!ready || !p?.practice} onClick={() => saveFile(p!.practice!.gcode, `${partName}-${t.practice.file}${two ? `-${i + 1}` : ''}${mill.controller.fileExtension}`)}>
            {two ? fill(t.practice.saveOf, { i: String(i + 1) }) : t.practice.save}
          </button>
        ))}
      </div>
      {!ready && (
        <p className="bad">
          {t.practice.notReady} <a href="#make/save">{t.steps.save}</a>
        </p>
      )}
      {ready && blocked && <p className="bad">{t.practice.blocked}</p>}
      {ready && !blocked && <p className="soft">{fill(t.practice.time, { n: String(Math.max(1, Math.ceil(minutes))) })}</p>}
      {two && <p>{t.practice.two}</p>}
      <FromCatalog label={t.from} entry={mill} told={mill.guide.run} after={t.practice.look} />
      <p className="warn">{t.practice.wrong}</p>
    </>
  );
}

function Cut({ settled, steps }: MillStepProps) {
  const { mill } = settled;
  return (
    <>
      <Skipped settled={settled} steps={steps} of={['correct', 'save', 'practice']} />
      <FromCatalog label={t.from} entry={mill} told={mill.guide.run} before={t.cut.before} after={t.cut.during} />
      <p>{t.cut.after}</p>
    </>
  );
}
