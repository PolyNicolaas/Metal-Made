import type { SettledJob } from '@metal-made/job';
import text from '../config/text.json';
import type { CutsState } from '../job/use-cuts';
import { fill, showNumber } from '../ui/format';
import { ChangeTest } from './ChangeTest';
import { GcodeView } from './GcodeView';
import { MillList } from './MillList';
import type { MillStep } from './mill-steps';
import { RecordCut } from './RecordCut';
import { SaveJob, savingOf, type SaveProps } from './SaveJob';

const t = text.make;

interface Props extends SaveProps {
  steps: MillStep[];
  /** Whether every step of Setup is done. */
  mounted: boolean;
  cuts: CutsState;
}

function SecondOpinion({ simulator: { name, url }, tools }: { simulator: NonNullable<SettledJob['mill']['simulator']>; tools: SettledJob['tools'] }) {
  const offsets = tools.map(({ number, measured }) => fill(t.offset, { number: String(number), offset: showNumber(measured.offset, 3) })).join(', ');
  const [before, after] = fill(t.second, { offsets, simulator: '\n' }).split('\n');
  return (
    <p className="soft">
      {before}
      <a href={url} target="_blank" rel="noreferrer">
        {name}
      </a>
      {after}
    </p>
  );
}

/** The way from here to a finished part: the guide for at the mill, and the gcode. */
export function MakeScreen({ steps, mounted, cuts, ...saving }: Props) {
  const { plan, settled, partName, change } = saving;
  const { answer } = plan;
  const { programs, made, noPlan, changes, locked, ready } = savingOf(saving);
  return (
    <>
      <h1>{text.steps.make}</h1>
      <MillList steps={steps} mounted={mounted} />
      <h2>{t.gcode}</h2>
      <p className="soft">{text.workflow.notes.make}</p>
      <SaveJob {...saving} />
      <div role="status">
        {ready && <p>{t.first}</p>}
        {ready && !settled.checksThin && (
          <p className="warn">
            {text.thinUnchecked} <a href="#plan">{text.steps.plan}</a>
          </p>
        )}
        {ready && settled.material.beta && <p className="warn"><strong>{text.plan.beta}</strong> {settled.material.beta.why}</p>}
        {ready && answer?.plan.sides.some((s) => s.side.angled) && <p className="warn">{t.angled}</p>}
        {ready && answer?.plan.around && <p className="warn">{t.around}</p>}
        {ready && answer?.under && <p className="warn">{t.under.hollow}</p>}
        {ready && <p>{answer?.plan.post ? t.post : t.noPost}</p>}
      </div>
      {ready && settled.mill.simulator && <SecondOpinion simulator={settled.mill.simulator} tools={settled.tools} />}
      {made && !locked && programs.map(({ gcode }, i) => <GcodeView key={i} gcode={gcode!} />)}
      {locked && !noPlan && <ChangeTest settled={settled} plan={answer!.plan} change={change} />}
      {changes && change.tested && !change.known && (
        <p className="soft">
          {t.change.tested}{' '}
          <button type="button" className="link" onClick={() => change.setTested(false)}>
            {t.change.forget}
          </button>
        </p>
      )}
      <p>
        <a className="button" href="#pictures">
          {t.pictures}
        </a>
      </p>
      <RecordCut settled={settled} part={partName} cuts={cuts} />
    </>
  );
}
