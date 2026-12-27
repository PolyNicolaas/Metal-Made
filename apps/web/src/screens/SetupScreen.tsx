import type { Catalog } from '@metal-made/catalog';
import { measurements, type Measurement, type SettledJob } from '@metal-made/job';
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
  { id: 'tool', values: ['tableOffset', 'stickOut', 'toolOffset'] },
];
const MAY_BE_NEGATIVE: Measurement[] = ['centreX', 'centreY', 'viseCentreX', 'viseCentreY', 'toolOffset'];
const notes: Partial<Record<Measurement, string>> = t.notes;

interface Props {
  state: JobState;
  settled: SettledJob;
  catalog: Catalog;
  camera: CameraState;
}

/** Everything the person measures on the mill. An empty field works with a guess and says so. */
export function SetupScreen({ state: { job, change }, settled, catalog, camera }: Props) {
  const { mill, tool, holder, measured, suggested } = settled;
  const done = measurements.length - settled.guesses.length;
  const away = Math.abs(measured.toolOffset - suggested.measured.toolOffset);
  const { maxDiameter, maxStickOut } = mill.probe;
  const noProbe = tool.diameter.value > maxDiameter.value || measured.stickOut > maxStickOut.value;
  const checked = camera.practised ? null : comparisonsOf(camera, settled); // practice says nothing about this blank
  const differs = checked?.filter((c) => c.verdict === 'differs') ?? [];
  return (
    <>
      <h1>{text.steps.setup}</h1>
      <p role="status">{done === measurements.length ? <strong className="good">{t.all}</strong> : fill(t.count, { n: String(done), all: String(measurements.length) })}</p>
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
          {id === 'tool' && (
            <label className="pick">
              {t.holder}
              <select value={holder.id} onChange={(e) => change((j) => ({ ...j, holderId: e.target.value, measured: { ...j.measured, toolOffset: null } }))}>
                {catalog.holders
                  .filter((h) => mill.holders.includes(h.id))
                  .map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
              </select>
            </label>
          )}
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
          {id === 'tool' && (
            <>
              {away > settings.offsetTolerance && <p className="warn">{fill(t.offsetFar, { n: showNumber(away, 1) })}</p>}
              {noProbe && <p className="warn">{fill(t.noProbe, { diameter: showNumber(maxDiameter.value, 2), stickOut: showNumber(maxStickOut.value, 1) })}</p>}
              <NumberField
                label={t.toolNumber}
                value={job.toolNumber}
                suggested={settled.toolNumber}
                unit="count"
                whole
                onChange={(toolNumber) => change((j) => ({ ...j, toolNumber }))}
              />
            </>
          )}
        </section>
      ))}
    </>
  );
}
