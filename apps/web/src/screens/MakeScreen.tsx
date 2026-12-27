import { measurements, type SettledJob } from '@metal-made/job';
import text from '../config/text.json';
import type { PlanState } from '../job/use-plan';
import { fill } from '../ui/format';
import { GcodeView } from './GcodeView';
import { isTooLarge } from './PlanResult';

const t = text.make;

function save(gcode: string, name: string) {
  const url = URL.createObjectURL(new Blob([gcode], { type: 'text/plain' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Hands over the gcode, but only when the simulator found no problem in exactly this text. */
export function MakeScreen({ plan: { answer, busy, failed, simulated }, settled, partName }: { plan: PlanState; settled: SettledJob; partName: string }) {
  const gcode = busy ? null : (answer?.gcode ?? null);
  const noPlan = failed || (!busy && answer !== null && (gcode === null || isTooLarge(gcode, settled)));
  const blocked = simulated !== null && simulated.result.issues.some((i) => i.level === 'problem');
  const ready = gcode !== null && simulated !== null && !noPlan && !blocked;
  const guesses = settled.guesses.length;
  return (
    <>
      <h1>{text.steps.make}</h1>
      <p className="soft">{text.workflow.notes.make}</p>
      <button type="button" className="main button" disabled={!ready} onClick={() => save(gcode!, partName + settled.mill.controller.fileExtension)}>
        {t.save}
      </button>
      <div role="status">
        {!ready && <p className={noPlan || blocked ? 'bad' : undefined}>{noPlan ? t.noPlan : blocked ? t.blocked : t.waiting}</p>}
        {ready && guesses > 0 && <p className="warn">{fill(t.guesses, { n: String(guesses), all: String(measurements.length) })}</p>}
        {ready && <p>{t.first}</p>}
      </div>
      {gcode !== null && <GcodeView gcode={gcode} />}
    </>
  );
}
