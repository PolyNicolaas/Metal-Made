import { isRound, madeForOther, mayCut, toolsToPlanWith, type Catalog, type Material, type Tool } from '@metal-made/catalog';
import { emptyTool, inMaterial, otherTool, looksDown, type JobTool, type SettledJob } from '@metal-made/job';
import text from '../config/text.json';
import type { AdviceState } from '../job/use-advice';
import type { JobState } from '../job/use-job';
import type { PlanState } from '../job/use-plan';
import { fill, familyNames, showNumber } from '../ui/format';
import { TroubleToggle } from '../ui/TroubleToggle';
import { CutSettings } from './CutSettings';
import { Holding } from './Holding';
import { Improvements } from './Improvements';
import { placeId } from './plan-words';
import { PlanResult } from './PlanResult';

const t = text.plan;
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
      <Holding state={state} settled={settled} catalog={catalog} />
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
      {settled.tools.map(({ tool }, at) => {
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
            <CutSettings job={job} settled={settled} at={at} change={(edit) => changeTool(at, (own) => ({ ...own, cutting: { ...own.cutting, ...edit } }))} />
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
        <small>
          {t.sidesNote} <a href="#part">{t.faces.here}</a>
        </small>
      </fieldset>
      <Improvements state={state} settled={settled} catalog={catalog} advice={advice} />
    </>
  );
}
