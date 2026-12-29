import { setDone, setFitted, type SetupStep } from '@metal-made/job';
import { useEffect, useRef, type FormEvent } from 'react';
import text from '../config/text.json';
import { fill } from '../ui/format';
import { StepFields, useToolWay, type StepProps } from './SetupFields';
import { SetupPicture } from './SetupPicture';
import { isMeasure, openAfter, titleOf } from './setup-words';

const t = text.setup;

/** One thing to do or one number to measure, with nothing else on the screen. */
export function SetupStepScreen(props: StepProps & { steps: SetupStep[]; guided: boolean }) {
  const { step, steps, state, settled, units, guided } = props;
  const [way, setWay] = useToolWay(step, state, settled);
  const at = steps.indexOf(step);
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => top.current?.focus({ preventScroll: true }), []);
  // someone who only looked up one step goes back to the page with all numbers
  const next = guided ? openAfter(steps, step.id) : null;
  const before = steps[at - 1];
  const go = (event: FormEvent) => {
    event.preventDefault();
    if (step.kind === 'task') state.change((j) => setDone(j, step.task, true));
    if (step.kind === 'fit') state.change((j) => setFitted(j, step.tool, true));
    location.hash = next ? `setup/${next.id}` : 'setup';
  };
  const skip = guided && isMeasure(step) && !step.done;
  return (
    <main className="job">
      <SetupPicture step={step} job={state.job} settled={settled} units={units} touching={way === 'block'} />
      <section className="panel">
        <form className="stepper" onSubmit={go} noValidate>
          <p className="at">
            <span className="soft">{fill(t.at, { n: String(at + 1), all: String(steps.length) })}</span>
            <a className="back" href="#setup">
              {t.list}
            </a>
          </p>
          <progress value={steps.filter((s) => s.done).length} max={steps.length} aria-hidden="true" />
          <h1 ref={top} tabIndex={-1}>
            {titleOf(step, settled)}
          </h1>
          <StepFields {...props} way={way} onWay={setWay} />
          <p className="turns">
            {guided && before && (
              <a className="button" href={`#setup/${before.id}`}>
                {t.back}
              </a>
            )}
            <button type="submit" className={skip ? undefined : 'main button'}>
              {skip ? t.skip : !step.done && !isMeasure(step) ? t.done : next ? t.next : guided ? t.finish : t.toNumbers}
            </button>
          </p>
          {skip && <p className="soft">{t.skipNote}</p>}
          {!isMeasure(step) && step.done && (
            <button type="button" className="link" onClick={() => state.change((j) => (step.kind === 'task' ? setDone(j, step.task, false) : step.kind === 'fit' ? setFitted(j, step.tool, false) : j))}>
              {t.undo}
            </button>
          )}
        </form>
      </section>
    </main>
  );
}
