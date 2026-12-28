import { isRound, madeForOther, mayCut, sourceOf, toolsToPlanWith, type Catalog, type Material, type Tool, type Unit } from '@metal-made/catalog';
import { emptyTool, inMaterial, otherTool, finishingValues, laid, looksDown, sourceOfCutting, type CuttingValue, type JobTool, type SettledJob } from '@metal-made/job';
import { multiply, type Matrix } from '@metal-made/toolpath';
import text from '../config/text.json';
import type { AdviceState } from '../job/use-advice';
import type { JobState } from '../job/use-job';
import type { PlanState } from '../job/use-plan';
import { fill, familyNames, showNumber } from '../ui/format';
import { NumberField } from '../ui/NumberField';
import { TroubleToggle } from '../ui/TroubleToggle';
import { Improvements } from './Improvements';
import { placeId } from './plan-words';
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
  leaveWalls: { unit: 'mm' },
  leaveFlats: { unit: 'mm' },
  finishDepth: { unit: 'mm' },
  finishStep: { unit: 'ratio', percent: true, max: 100 },
};
/** How the values are grouped on the screen. What a pass takes is in sight, the rest is folded away. */
const GROUPS: { id: keyof typeof t.groups; values: CuttingValue[]; open?: boolean }[] = [
  { id: 'rough', values: ['depthPerPass', 'sidewaysStep', 'leaveWalls', 'leaveFlats'], open: true },
  { id: 'finish', values: ['finishDepth', 'finishStep'], open: true },
  { id: 'speeds', values: ['spindle', 'feed', 'plunge', 'rampAngle'] },
];
/** Narrow cuts go straight to a flat face, so nothing is left there for a finishing pass. */
const NOT_NARROW: CuttingValue[] = ['leaveFlats', 'finishStep'];
/** The next one down, because a thinner tool reaches what the last one left. */
const nextTool = (list: Tool[], last: Tool, material: Material) =>
  list.filter((o) => !madeForOther(o, material) && mayCut(o, material) && o.diameter.value < last.diameter.value).sort((a, b) => b.diameter.value - a.diameter.value)[0] ?? last;

interface Props {
  state: JobState;
  settled: SettledJob;
  catalog: Catalog;
  plan: PlanState;
  advice: AdviceState;
}

export function PlanScreen({ state, settled, catalog, plan, advice }: Props) {
  const { job, change } = state;
  const usable = toolsToPlanWith(catalog, settled.mill);
  const changeTool = (at: number, edit: (tool: JobTool) => JobTool) => change((j) => ({ ...j, tools: j.tools.map((own, i) => (i === at ? edit(own) : own)) }));
  const suits = new Set(settled.suitable.map((o) => o.id));
  // changed cutting values belong to the material and tool they were set for
  const pick = (id: string, label: string, list: { id: string; name: string; disabled?: boolean }[], value: string, onPick: (id: string) => void) => (
    <label className="pick">
      {label}
      <select id={id} value={value} onChange={(e) => onPick(e.target.value)}>
        {list.map(({ id, name, disabled }) => (
          <option key={id} value={id} disabled={disabled}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <>
      <h1>{text.steps.plan}</h1>
      <PlanResult plan={plan} settled={settled} advice={advice} />
      {pick(placeId('material'), t.material, catalog.materials, settled.material.id, (materialId) =>
        change((j) => inMaterial(j, materialId)),
      )}
      {settled.material.beta && (
        <p className="warn">
          <strong>{t.beta}</strong> {settled.material.beta.why}
        </p>
      )}
      {settled.material.care && (
        <p>
          <strong>{t.care}</strong> {settled.material.care.text}
        </p>
      )}
      <p>
        <a href="#materials">{t.allMaterials}</a>
      </p>

      <h2>{t.tools}</h2>
      {settled.tools.map(({ tool, cutting, past, rubs, suggested }, at) => {
        const name = settled.tools.length > 1 ? fill(t.toolN, { n: String(at + 1) }) : t.tool;
        return (
          <div key={at} className="tool">
            {pick(placeId('tool', at + 1), name, usable.map((o) => ({ id: o.id, name: o.name, disabled: !suits.has(o.id) })), tool.id, (toolId) => changeTool(at, (own) => otherTool({ ...own, toolId: tool.id }, toolId)))}
            {madeForOther(tool, settled.material) && (
              <p className="warn">
                {fill(t.madeForOther, { materials: familyNames(tool.cuts!.families), material: settled.material.name })}
              </p>
            )}
            {isRound(tool) && <p className="soft">{fill(t.roundEnd, { radius: showNumber(tool.diameter.value / 2, 2) })}</p>}
            {settled.tools.length > 1 && (
              <button type="button" className="link" aria-label={`${t.removeTool} ${name}`} onClick={() => change((j) => ({ ...j, tools: j.tools.filter((_, i) => i !== at) }))}>
                {t.removeTool}
              </button>
            )}
            {GROUPS.map(({ id, values, open }) => {
              const used = values.filter((key) => (job.finish || !finishingValues.includes(key)) && !(settled.material.narrow && NOT_NARROW.includes(key)));
              return (
                used.length > 0 && (
                  <details key={id} open={open}>
                    <summary>
                      {t.groups[id]}
                      {id === 'speeds' && (
                        <small className="note">
                          {fill(t.speedsNow, { spindle: showNumber(cutting.spindle, 0), feed: showNumber(cutting.feed, 0), material: settled.material.name })}
                        </small>
                      )}
                    </summary>
                    {used.map((key) => {
                      const { unit, percent, max } = FIELDS[key];
                      const from = sourceOfCutting(settled.material, key);
                      const source = from && sourceOf(settled.material, from);
                      return (
                        <NumberField
                          id={placeId(key, at + 1)}
                          key={`${key} ${settled.material.id} ${tool.id}`}
                          label={t.values[key] + (percent ? ' (%)' : '')}
                          value={job.tools[at]!.cutting[key] === null ? null : cutting[key]}
                          suggested={suggested.cutting[key]}
                          unit={unit}
                          scale={percent ? 100 : 1}
                          {...(max !== undefined && { max })}
                          note={
                            <>
                              {t.suggestedFrom[source?.basis ?? 'guess']} {key in t.notes && t.notes[key as keyof typeof t.notes]}
                            </>
                          }
                          warning={past.includes(key) ? t.cautions[key] : key === 'feed' && rubs && t.rubs}
                          trouble={{ setting: key, source }}
                          onChange={(value) => changeTool(at, (own) => ({ ...own, cutting: { ...own.cutting, [key]: value } }))}
                        />
                      );
                    })}
                  </details>
                )
              );
            })}
            {Object.values(job.tools[at]!.cutting).some((v) => v !== null) && (
              <button type="button" className="link" onClick={() => changeTool(at, (own) => ({ ...own, cutting: emptyTool.cutting }))}>
                {t.resetAll}
              </button>
            )}
          </div>
        );
      })}
      <button type="button" onClick={() => change((j) => ({ ...j, tools: [...j.tools, { ...emptyTool, toolId: nextTool(usable, settled.tools.at(-1)!.tool, settled.material).id }] }))}>
        {t.addTool}
      </button>
      {settled.tools.length > 1 && <p className="soft">{t.toolsNote}</p>}
      <TroubleToggle setting="finish" label={t.finish} checked={job.finish} onChange={(finish) => change((j) => ({ ...j, finish }))} />

      <h2 id={placeId('lie')} tabIndex={-1}>
        {t.lie}
      </h2>
      <div className="buttons">
        {Object.entries(QUARTERS).map(([axis, quarter]) => (
          <button
            key={axis}
            type="button"
            onClick={() => change((j) => laid(j, multiply(quarter, j.turned)))}
          >
            {t.turn[axis as keyof typeof t.turn]}
          </button>
        ))}
      </div>
      <small>{t.lieNote}</small>

      <fieldset id={placeId('sides')} tabIndex={-1}>
        <legend>{t.sides}</legend>
        <div className="checks">
          {settled.mill.sides.map((side) => {
            const always = looksDown(settled.mill, side);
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
      <Improvements state={state} settled={settled} catalog={catalog} advice={advice} />
    </>
  );
}
