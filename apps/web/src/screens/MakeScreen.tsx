import type { SettledJob } from '@metal-made/job';
import { millFileName } from '@metal-made/mill-link';
import text from '../config/text.json';
import type { ChangeTested } from '../job/use-change-tested';
import type { MillState } from '../job/use-mill';
import type { PlanState } from '../job/use-plan';
import { fill } from '../ui/format';
import { saveFile } from '../ui/save-file';
import { ChangeTest } from './ChangeTest';
import { GcodeView } from './GcodeView';
import { MillPanel } from './MillPanel';
import { isTooLarge } from './PlanResult';

const t = text.make;

interface Props {
  plan: PlanState;
  settled: SettledJob;
  partName: string;
  change: ChangeTested;
  mill: MillState;
}

/** Hands over the gcode, but only when the simulator found no problem in exactly this text. */
export function MakeScreen({ plan: { answer, busy, failed, simulated }, settled, partName, change, mill }: Props) {
  const gcode = busy ? null : (answer?.gcode ?? null);
  const noPlan = failed || (!busy && answer !== null && (gcode === null || isTooLarge(gcode, settled)));
  const blocked = simulated !== null && simulated.result.issues.some((i) => i.level === 'problem');
  const changes = !busy && answer !== null && new Set(answer.plan.sides.map((s) => s.tool)).size > 1;
  const locked = changes && !change.tested;
  const ready = gcode !== null && simulated !== null && !noPlan && !blocked && !locked;
  const { guessed, all } = settled.asked;
  return (
    <>
      <h1>{text.steps.make}</h1>
      <p className="soft">{mill.linked ? text.workflow.notes.makeLinked : text.workflow.notes.make}</p>
      <button type="button" className="main button" disabled={!ready} onClick={() => saveFile(gcode!, partName + settled.mill.controller.fileExtension, 'text/plain')}>
        {t.save}
      </button>
      <div role="status">
        {!ready && (!locked || noPlan || blocked) && <p className={noPlan || blocked ? 'bad' : undefined}>{noPlan ? t.noPlan : blocked ? t.blocked : t.waiting}</p>}
        {ready && guessed > 0 && <p className="warn">{fill(t.guesses, { n: String(guessed), all: String(all) })}</p>}
        {ready && <p>{t.first}</p>}
      </div>
      {mill.linked && <MillPanel mill={mill} settled={settled} file={ready ? { name: millFileName(partName, settled.mill.controller.fileExtension), text: gcode } : null} />}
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
      {gcode !== null && !locked && <GcodeView gcode={gcode} />}
    </>
  );
}
