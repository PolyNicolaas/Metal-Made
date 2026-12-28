import { hasDoubts, type SettledJob } from '@metal-made/job';
import text from '../config/text.json';
import type { ChangeTested } from '../job/use-change-tested';
import type { CutsState } from '../job/use-cuts';
import type { PlanState } from '../job/use-plan';
import { fill, showNumber } from '../ui/format';
import { saveFile } from '../ui/save-file';
import { ChangeTest } from './ChangeTest';
import { GcodeView } from './GcodeView';
import { isTooLarge } from './PlanResult';
import { PlanFailed } from './PlanFailed';
import { RecordCut } from './RecordCut';

const t = text.make;

interface Props {
  plan: PlanState;
  settled: SettledJob;
  partName: string;
  change: ChangeTested;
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

/** Hands over the gcode, but only when every number is measured and the simulator found no problem in exactly this text. */
export function MakeScreen({ plan: { answer, busy, failed, simulated, retry }, settled, partName, change, cuts }: Props) {
  const gcode = busy ? null : (answer?.gcode ?? null);
  const files = busy ? [] : (answer?.files ?? []);
  const noPlan = failed !== null || (!busy && answer !== null && (gcode === null || isTooLarge(files, settled)));
  const blocked = simulated !== null && simulated.result.issues.some((i) => i.level === 'problem');
  const changes = !busy && answer !== null && new Set(answer.plan.sides.map((s) => s.tool)).size > 1;
  const locked = changes && !change.tested;
  const { guessed, all } = settled.asked;
  const doubtful = hasDoubts(settled);
  const checked = gcode !== null && simulated !== null && !noPlan && !blocked && !locked;
  const ready = checked && !guessed && !doubtful && settled.extrasChecked;
  return (
    <>
      <h1>{text.steps.make}</h1>
      <p className="soft">{text.workflow.notes.make}</p>
      {files.length > 1 ? (
        <>
          <p>{fill(t.files, { n: String(files.length) })}</p>
          <div className="buttons">
            {files.map((file, i) => (
              <button key={i} type="button" className="main button" disabled={!ready} onClick={() => saveFile(file, `${partName}-${i + 1}-${fill(t.of, { n: String(files.length) })}${settled.mill.controller.fileExtension}`)}>
                {fill(t.saveFile, { i: String(i + 1), n: String(files.length) })}
              </button>
            ))}
          </div>
        </>
      ) : (
        <button type="button" className="main button" disabled={!ready} onClick={() => saveFile(gcode!, partName + settled.mill.controller.fileExtension)}>
          {t.save}
        </button>
      )}
      <div role="status">
        {failed ? <PlanFailed failure={failed} settled={settled} retry={retry} /> : !checked && (!locked || noPlan || blocked) && <p className={noPlan || blocked ? 'bad' : undefined}>{noPlan ? <>{t.noPlan} <a href="#plan">{text.steps.plan}</a></> : blocked ? <>{t.blocked} <a href="#simulate">{text.steps.simulate}</a></> : t.waiting}</p>}
        {(guessed > 0 || doubtful) && (
          <p className="bad">
            {doubtful ? t.doubts : fill(t.guesses, { n: String(guessed), all: String(all) })} <a href="#setup">{text.steps.setup}</a>
          </p>
        )}
        {!settled.extrasChecked && (
          <p className="bad">
            {t.extras} <a href="#setup/extras">{text.setup.tasks.extras}</a>
          </p>
        )}
        {ready && <p>{t.first}</p>}
        {ready && settled.material.beta && <p className="warn"><strong>{text.plan.beta}</strong> {settled.material.beta.why}</p>}
        {ready && answer?.plan.sides.some((s) => s.side.angled) && <p className="warn">{t.angled}</p>}
        {ready && answer?.plan.around && <p className="warn">{t.around}</p>}
        {ready && <p>{answer?.plan.post ? t.post : t.noPost}</p>}
      </div>
      {ready && settled.mill.simulator && <SecondOpinion simulator={settled.mill.simulator} tools={settled.tools} />}
      {locked && !noPlan && <ChangeTest settled={settled} plan={answer.plan} change={change} />}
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
      {gcode !== null && !locked && <GcodeView gcode={gcode} />}
    </>
  );
}
