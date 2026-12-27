import type { Catalog, Unit } from '@metal-made/catalog';
import { cuttingValues, looksDown, measurements, type CuttingValue, type SettledJob } from '@metal-made/job';
import { multiply, type Matrix } from '@metal-made/toolpath';
import text from '../config/text.json';
import type { JobState } from '../job/use-job';
import type { PlanState } from '../job/use-plan';
import { NumberField } from '../ui/NumberField';
import { PlanResult } from './PlanResult';

const t = text.plan;
/** A quarter turn about each axis of the part. */
const QUARTERS: Record<keyof typeof t.turn, Matrix> = {
  x: [1, 0, 0, 0, 0, -1, 0, 1, 0],
  y: [0, 0, 1, 0, 1, 0, -1, 0, 0],
  z: [0, -1, 0, 1, 0, 0, 0, 0, 1],
};
const FIELDS: Record<CuttingValue, { unit: Unit; percent?: true; max?: number }> = {
  spindle: { unit: 'rpm' },
  feed: { unit: 'mm/min' },
  plunge: { unit: 'mm/min' },
  depthPerPass: { unit: 'mm' },
  sidewaysStep: { unit: 'ratio', percent: true, max: 100 },
  rampAngle: { unit: 'deg', max: 45 },
};
const NO_CUTTING = Object.fromEntries(cuttingValues.map((k) => [k, null])) as Record<CuttingValue, null>;

interface Props {
  state: JobState;
  settled: SettledJob;
  catalog: Catalog;
  plan: PlanState;
}

export function PlanScreen({ state: { job, change }, settled, catalog, plan }: Props) {
  const pick = (label: string, list: { id: string; name: string }[], value: string, key: 'materialId' | 'toolId') => (
    <label className="pick">
      {label}
      {/* changed cutting values belong to the material and tool they were set for */}
      <select value={value} onChange={(e) => change((j) => ({ ...j, [key]: e.target.value, cutting: NO_CUTTING }))}>
        {list.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <>
      <h1>{text.steps.plan}</h1>
      <PlanResult plan={plan} settled={settled} guesses={measurements.filter((k) => job.measured[k] === null).length} />
      {pick(t.material, catalog.materials, settled.material.id, 'materialId')}
      {pick(t.tool, catalog.tools, settled.tool.id, 'toolId')}
      {!settled.mill.controller.toolChange.tested && <small>{t.oneTool}</small>}

      <h2>{t.lie}</h2>
      <div className="buttons">
        {Object.entries(QUARTERS).map(([axis, quarter]) => (
          <button
            key={axis}
            type="button"
            onClick={() =>
              // the blank's sizes were for the way it lay before
              change((j) => ({ ...j, turned: multiply(quarter, j.turned), measured: { ...j.measured, stockX: null, stockY: null, stockZ: null, stockTop: null } }))
            }
          >
            {t.turn[axis as keyof typeof t.turn]}
          </button>
        ))}
      </div>
      <small>{t.lieNote}</small>

      <fieldset>
        <legend>{t.sides}</legend>
        <div className="checks">
          {settled.mill.sides.map((side) => {
            const always = looksDown(side);
            return (
              <label key={side.id}>
                <input
                  type="checkbox"
                  checked={always || job.sideIds.includes(side.id)}
                  disabled={always}
                  onChange={(e) => change((j) => ({ ...j, sideIds: e.target.checked ? [...j.sideIds, side.id] : j.sideIds.filter((id) => id !== side.id) }))}
                />
                {side.name}
              </label>
            );
          })}
        </div>
        <small>{t.sidesNote}</small>
      </fieldset>

      <details>
        <summary>{t.cutting}</summary>
        {cuttingValues.map((key) => {
          const { unit, percent, max } = FIELDS[key];
          return (
            <NumberField
              key={`${key} ${settled.material.id} ${settled.tool.id}`}
              label={t.values[key] + (percent ? ' (%)' : '')}
              value={job.cutting[key]}
              suggested={settled.suggested.cutting[key]}
              unit={unit}
              scale={percent ? 100 : 1}
              {...(max !== undefined && { max })}
              onChange={(value) => change((j) => ({ ...j, cutting: { ...j.cutting, [key]: value } }))}
            />
          );
        })}
        <label className="check">
          <input type="checkbox" checked={job.finish} onChange={(e) => change((j) => ({ ...j, finish: e.target.checked }))} />
          {t.finish}
        </label>
      </details>
    </>
  );
}
