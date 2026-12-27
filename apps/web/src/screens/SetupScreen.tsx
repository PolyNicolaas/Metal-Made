import type { Catalog } from '@metal-made/catalog';
import { toolMeasurements, type JobTool, type Measurement, type SettledJob } from '@metal-made/job';
import { comparisonsOf, namesOf } from '../camera/compare';
import type { CameraState } from '../camera/use-camera';
import settings from '../config/job.json';
import text from '../config/text.json';
import type { JobState } from '../job/use-job';
import { fill, showNumber } from '../ui/format';
import { NumberField } from '../ui/NumberField';

const t = text.setup;
const GROUPS: { id: keyof typeof t.groups; values: Measurement[] }[] = [
  { id: 'blank', values: ['stockX', 'stockY', 'stockZ'] },
  { id: 'vise', values: ['viseX', 'viseY', 'viseCentreX', 'viseCentreY'] },
  { id: 'place', values: ['jawTop', 'stockTop', 'centreX', 'centreY'] },
  { id: 'mill', values: ['tableOffset'] },
];
const MAY_BE_NEGATIVE: Measurement[] = ['centreX', 'centreY', 'viseCentreX', 'viseCentreY'];
const notes: Partial<Record<Measurement, string>> = t.notes;

interface Props {
  state: JobState;
  settled: SettledJob;
  catalog: Catalog;
  camera: CameraState;
}

/** Everything the person measures on the mill. An empty field works with a guess and says so. */
export function SetupScreen({ state: { job, change }, settled, catalog, camera }: Props) {
  const { suggested, asked } = settled;
  const done = asked.all - asked.guessed;
  const checked = camera.practised ? null : comparisonsOf(camera, settled); // practice says nothing about this blank
  const differs = checked?.filter((c) => c.verdict === 'differs') ?? [];
  return (
    <>
      <h1>{text.steps.setup}</h1>
      <p role="status">{done === asked.all ? <strong className="good">{t.all}</strong> : fill(t.count, { n: String(done), all: String(asked.all) })}</p>
      <p className="soft">{t.keep}</p>
      <p>
        <a className="button" href="#camera">
          {t.camera.open}
        </a>
      </p>
      {differs.length > 0 && <p className="bad">{fill(t.camera.differs, { names: namesOf(differs) })}</p>}
      {checked?.every((c) => c.verdict === 'agrees') && <p className="good">{t.camera.agrees}</p>}
      {GROUPS.map(({ id, values }) => (
        <section key={id}>
          <h2>{t.groups[id]}</h2>
          {values.map((key) => (
            <NumberField
              key={key}
              label={t.values[key]}
              value={job.measured[key]}
              suggested={suggested.measured[key]}
              unit="mm"
              measure
              mayBeNegative={MAY_BE_NEGATIVE.includes(key)}
              {...(notes[key] && { note: notes[key] })}
              onChange={(value) => change((j) => ({ ...j, measured: { ...j.measured, [key]: value } }))}
            />
          ))}
        </section>
      ))}
      {settled.tools.map((_, at) => (
        <ToolSection
          key={at}
          own={job.tools[at]!}
          at={at}
          settled={settled}
          catalog={catalog}
          onChange={(edit) => change((j) => ({ ...j, tools: j.tools.map((own, i) => (i === at ? edit(own) : own)) }))}
        />
      ))}
    </>
  );
}

interface ToolProps {
  own: JobTool;
  at: number;
  settled: SettledJob;
  catalog: Catalog;
  onChange: (edit: (tool: JobTool) => JobTool) => void;
}

/** One tool in its holder. */
function ToolSection({ own, at, settled: { mill, tools }, catalog, onChange }: ToolProps) {
  const { tool, holder, number, measured, suggested } = tools[at]!;
  const { title, values, notes, ...w } = t.tool;
  const away = Math.abs(measured.offset - suggested.measured.offset);
  const { maxDiameter, maxStickOut } = mill.probe;
  const noProbe = tool.diameter.value > maxDiameter.value || measured.stickOut > maxStickOut.value;
  return (
    <section>
      <h2>{fill(title, { number: String(number), tool: tool.name })}</h2>
      <label className="pick">
        {w.holder}
        <select value={holder.id} onChange={(e) => onChange((j) => ({ ...j, holderId: e.target.value, measured: { ...j.measured, offset: null } }))}>
          {catalog.holders
            .filter((h) => mill.holders.includes(h.id))
            .map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
        </select>
      </label>
      {toolMeasurements.map((key) => (
        <NumberField
          key={key}
          label={values[key]}
          value={own.measured[key]}
          suggested={suggested.measured[key]}
          unit="mm"
          measure
          mayBeNegative={key === 'offset'}
          note={notes[key]}
          onChange={(value) => onChange((j) => ({ ...j, measured: { ...j.measured, [key]: value } }))}
        />
      ))}
      {away > settings.offsetTolerance && <p className="warn">{fill(w.offsetFar, { n: showNumber(away, 1) })}</p>}
      {noProbe && <p className="warn">{fill(w.noProbe, { diameter: showNumber(maxDiameter.value, 2), stickOut: showNumber(maxStickOut.value, 1) })}</p>}
      <NumberField label={w.number} value={own.number} suggested={suggested.number} unit="count" whole onChange={(n) => onChange((j) => ({ ...j, number: n }))} />
    </section>
  );
}
