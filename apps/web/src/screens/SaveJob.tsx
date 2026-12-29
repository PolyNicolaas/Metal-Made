import { hasDoubts, type SettledJob } from '@metal-made/job';
import text from '../config/text.json';
import type { ProgramAnswer } from '../job/plan-worker';
import { canRun, hasProblem, inOrder } from '../job/programs';
import type { ChangeTested } from '../job/use-change-tested';
import { markOf, type MilledState } from '../job/use-milled';
import type { PlanState } from '../job/use-plan';
import { fill } from '../ui/format';
import { saveFile } from '../ui/save-file';
import { PlanFailed } from './PlanFailed';
import { isTooLarge } from './PlanResult';
import { wordsOf } from './setup-words';

const t = text.make;

export interface SaveProps {
  plan: PlanState;
  settled: SettledJob;
  partName: string;
  change: ChangeTested;
  milled: MilledState;
}

/** Whether the gcode may be saved, and what stands in the way. */
export function savingOf({ plan: { answer, busy, failed, simulated }, settled, change }: Pick<SaveProps, 'plan' | 'settled' | 'change'>) {
  const programs = answer ? inOrder<ProgramAnswer>(answer) : [];
  const made = !busy && answer !== null && canRun(answer);
  const noPlan = failed !== null || (!busy && answer !== null && (!made || programs.some((p) => isTooLarge(p.files, settled))));
  const blocked = simulated !== null && hasProblem(simulated);
  const changes = !busy && answer !== null && programs.some(({ plan }) => new Set(plan.sides.map((s) => s.tool)).size > 1);
  const locked = changes && !change.tested;
  const doubtful = hasDoubts(settled);
  const checked = made && simulated !== null && !noPlan && !blocked && !locked;
  return { programs, made, noPlan, blocked, changes, locked, doubtful, checked, ready: checked && !settled.asked.guessed && !doubtful && settled.extrasChecked && settled.confirmed };
}

interface ProgramProps {
  files: string[];
  name: string;
  label?: string;
  ready: boolean;
  extension: string;
  onSave: () => void;
}
/** The buttons to save one program, which can take several files. */
function SaveProgram({ files, name, label = t.save, ready, extension, onSave }: ProgramProps) {
  const n = String(files.length);
  const save = (file: string, as: string) => {
    saveFile(file, as + extension);
    onSave();
  };
  if (files.length < 2)
    return (
      <button type="button" className="main button" disabled={!ready} onClick={() => save(files[0]!, name)}>
        {label}
      </button>
    );
  return (
    <>
      <p>{fill(t.files, { n })}</p>
      <div className="buttons">
        {files.map((file, i) => (
          <button key={i} type="button" className="main button" disabled={!ready} onClick={() => save(file, `${name}-${i + 1}-${fill(t.of, { n })}`)}>
            {fill(t.saveFile, { i: String(i + 1), n })}
          </button>
        ))}
      </div>
    </>
  );
}

/** Hands over the gcode, but only when every number is measured and the simulator found no problem in exactly this text. */
export function SaveJob({ plan, settled, partName, change, milled }: SaveProps) {
  const { answer, busy, failed, retry } = plan;
  const { noPlan, blocked, locked, doubtful, checked, ready } = savingOf({ plan, settled, change });
  const under = answer?.under;
  const files = busy ? [] : (answer?.files ?? []);
  const { guessed, all } = settled.asked;
  const own = { ready, extension: settled.mill.controller.fileExtension, onSave: () => milled.setSaved(markOf(answer!)) };
  return (
    <>
      {under ? (
        <ol className="programs">
          <li>
            <p>{t.under.first}</p>
            <SaveProgram files={busy ? [] : under.files} name={`${partName}-1`} label={fill(t.under.save, { i: '1' })} {...own} />
          </li>
          <li>
            <p>{t.under.turn}</p>
            <ul>
              {t.under.how.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ul>
          </li>
          <li>
            <p>{t.under.second}</p>
            <SaveProgram files={files} name={`${partName}-2`} label={fill(t.under.save, { i: '2' })} {...own} />
          </li>
        </ol>
      ) : (
        <SaveProgram files={files} name={partName} {...own} />
      )}
      <div role="status">
        {failed ? <PlanFailed failure={failed} settled={settled} retry={retry} /> : !checked && (!locked || noPlan || blocked) && <p className={noPlan || blocked ? 'bad' : undefined}>{noPlan ? <>{t.noPlan} <a href="#plan">{text.steps.plan}</a></> : blocked ? <>{t.blocked} <a href="#simulate">{text.steps.simulate}</a></> : t.waiting}</p>}
        {(guessed > 0 || doubtful) && (
          <p className="bad">
            {doubtful ? t.doubts : fill(t.guesses, { n: String(guessed), all: String(all) })} <a href="#setup">{text.steps.setup}</a>
          </p>
        )}
        {!settled.confirmed && (
          <p className="bad">
            {t.confirm} <a href="#part">{text.steps.part}</a>
          </p>
        )}
        {!settled.extrasChecked && (
          <p className="bad">
            {t.extras} <a href="#setup/extras">{wordsOf(settled.bar).tasks.extras}</a>
          </p>
        )}
      </div>
    </>
  );
}
