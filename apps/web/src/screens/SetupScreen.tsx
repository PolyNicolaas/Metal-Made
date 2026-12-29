import type { Catalog } from '@metal-made/catalog';
import type { SettledJob, SetupStep } from '@metal-made/job';
import { comparisonsOf, namesOf } from '../camera/compare';
import type { CameraState } from '../camera/use-camera';
import text from '../config/text.json';
import type { Guided } from '../job/use-guided';
import type { JobState } from '../job/use-job';
import type { PlanState } from '../job/use-plan';
import type { Units } from '../job/use-units';
import { fill } from '../ui/format';
import { SetupNumbers } from './SetupNumbers';
import { PlanResult } from './PlanResult';
import { Holding } from './Holding';
import { nameOf, showIn, valueOf, wordsOf } from './setup-words';

const t = text.setup;

interface Props {
  steps: SetupStep[];
  state: JobState;
  settled: SettledJob;
  catalog: Catalog;
  guided: Guided;
  camera: CameraState;
  plan: PlanState;
  units: Units;
}

/** Steps that belong together, tools apart from each other. */
function grouped(steps: SetupStep[]): SetupStep[][] {
  const groups: SetupStep[][] = [];
  const toolOf = (s: SetupStep) => ('tool' in s ? s.tool : null);
  for (const step of steps) {
    const last = groups.at(-1)?.[0];
    if (last && last.group === step.group && toolOf(last) === toolOf(step)) groups.at(-1)!.push(step);
    else groups.push([step]);
  }
  return groups;
}

/** The whole setup at a glance: where to go on, and every number to look over or change. */
export function SetupScreen({ steps, state: job, settled, catalog, guided, camera, plan, units }: Props) {
  const { asked, mill, tools } = settled;
  const open = steps.filter((s) => !s.done);
  const checked = camera.practised || settled.bar ? null : comparisonsOf(camera, settled); // practice says nothing about this blank
  const differs = checked?.filter((c) => c.verdict === 'differs') ?? [];
  const title = ([first]: SetupStep[]) => {
    const own = 'tool' in first! ? tools[first.tool]! : null;
    return fill(wordsOf(settled.bar).groups[first!.group], own ? { number: String(own.number), tool: own.tool.name } : {});
  };
  const state = (step: SetupStep) => {
    const value = valueOf(step, settled);
    if (value === null) return step.done ? t.state.done : t.state.open;
    return step.done ? showIn(units, step, value) : fill(t.state.guess, { value: showIn(units, step, value) });
  };
  return (
    <>
      <h1>{text.steps.setup}</h1>
      <Holding state={job} settled={settled} catalog={catalog} brief />
      {guided.on && open.length === steps.length && <p>{t.intro}</p>}
      <p role="status">
        {open.length ? fill(open.length === 1 ? t.left.one : t.left.other, { n: String(open.length) }) : <strong className="good">{t.finished}</strong>}{' '}
        {asked.guessed ? fill(t.count, { n: String(asked.all - asked.guessed), all: String(asked.all) }) : t.all}
      </p>
      {guided.on && open[0] && (
        <p>
          <a className="main button" href={`#setup/${open[0].id}`}>
            {open.length === steps.length ? t.start : t.continue}
          </a>
        </p>
      )}
      <label className="check">
        <input type="checkbox" checked={guided.on} onChange={(e) => guided.set(e.target.checked)} />
        {t.guide.name}
      </label>
      <p className="soft">
        {guided.on ? t.guide.on : t.guide.off} {t.saved}
      </p>
      {!open.length && (
        <section>
          <h2>{text.plan.result}</h2>
          <PlanResult plan={plan} settled={settled} />
        </section>
      )}
      {mill.cameraAngles && !settled.bar && (
        <p>
          <a className="button" href="#camera">
            {t.camera.open}
          </a>
        </p>
      )}
      {differs.length > 0 && <p className="bad">{fill(t.camera.differs, { names: namesOf(differs) })}</p>}
      {checked?.every((c) => c.verdict === 'agrees') && <p className="good">{t.camera.agrees}</p>}
      {!guided.on && <SetupNumbers groups={grouped(steps)} titleOf={title} state={job} settled={settled} catalog={catalog} units={units} />}
      {guided.on && grouped(steps).map((group) => (
        <section key={group[0]!.id}>
          <h2>{title(group)}</h2>
          <ul className="todo">
            {group.map((step) => (
              <li key={step.id}>
                <a href={`#setup/${step.id}`} className={step.done ? 'done' : undefined}>
                  <span>{nameOf(step, settled)}</span>
                  <span>{state(step)}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
