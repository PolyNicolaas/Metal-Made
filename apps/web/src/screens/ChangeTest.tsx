import { writeChangeTest } from '@metal-made/gcode';
import { gcodeJob, looksDown, sideFor, simulatorInput, type SettledJob } from '@metal-made/job';
import { simulate } from '@metal-made/simulator';
import type { Plan } from '@metal-made/toolpath';
import { useMemo } from 'react';
import settings from '../config/job.json';
import text from '../config/text.json';
import type { ChangeTested } from '../job/use-change-tested';
import { fill, showNumber } from '../ui/format';
import { saveFile } from '../ui/save-file';
import { Steps } from '../ui/Steps';

const t = text.make.change;
const { clearance, tellApart, approach, feed } = settings.changeTest;

interface Props {
  settled: SettledJob;
  plan: Pick<Plan, 'stock' | 'bar' | 'placed' | 'post'>;
  change: ChangeTested;
}

/** A small program that shows whether a tool change works, before any job relies on it. */
export function ChangeTest({ settled, plan, change }: Props) {
  const { mill, measured } = settled;
  const height = measured.stockTop + clearance;
  const gcode = useMemo(() => {
    const written = writeChangeTest(gcodeJob(settled, ''), { side: sideFor(mill, mill.sides.find((s) => looksDown(mill, s))!), height, approach, feed });
    const { issues } = simulate(written, simulatorInput(settled, plan));
    return issues.some((i) => i.level === 'problem') ? null : written;
  }, [settled, plan]);
  const offsets = settled.tools.map((s) => s.measured.offset);
  // each change must show a new length, or the test proves nothing
  const alike = offsets.some((o, i) => i > 0 && Math.abs(o - offsets[i - 1]!) < tellApart);
  const at = { height: showNumber(height, 1) };
  return (
    <section>
      <h2>{t.title}</h2>
      <p>{t.intro}</p>
      <Steps steps={t.steps.map((s) => fill(s, at))} />
      {alike && <p className="warn">{fill(t.alike, { n: String(tellApart) })}</p>}
      {gcode === null && <p className="bad">{t.blocked}</p>}
      <div className="buttons">
        <button type="button" className="main button" disabled={gcode === null || alike} onClick={() => saveFile(gcode!, t.file + mill.controller.fileExtension)}>
          {t.save}
        </button>
        <button type="button" disabled={alike} onClick={() => change.setTested(true)}>
          {fill(t.worked, at)}
        </button>
      </div>
      <p className="soft">{t.failed}</p>
    </section>
  );
}
