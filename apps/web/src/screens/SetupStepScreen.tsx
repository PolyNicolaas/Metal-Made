import { sourceOf, type Catalog } from '@metal-made/catalog';
import {
  alsoNeeds,
  doubtsAbout,
  enterMeasured,
  enterReading,
  enterToolMeasured,
  enterToolReading,
  heldBy,
  isWorkedOut,
  otherHolder,
  readingsFor,
  setDone,
  setFitted,
  toolReadings,
  unitSlip,
  type Measurement,
  type SettledJob,
  type SetupStep,
  type SetupTask,
  type WorkedOut,
} from '@metal-made/job';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import settings from '../config/job.json';
import text from '../config/text.json';
import type { JobState } from '../job/use-job';
import type { LengthUnit, ReadFrom, Units } from '../job/use-units';
import { fill, showNumber } from '../ui/format';
import { NumberField } from '../ui/NumberField';
import { Steps } from '../ui/Steps';
import { SetupPicture } from './SetupPicture';
import { isMeasure, openAfter, other, readFrom, titleOf } from './setup-words';

const t = text.setup;
const UNITS: LengthUnit[] = ['mm', 'in'];
const isSideways = (key: WorkedOut) => key === 'viseCentreX' || key === 'centreX';

interface Props {
  step: SetupStep;
  steps: SetupStep[];
  state: JobState;
  settled: SettledJob;
  catalog: Catalog;
  units: Units;
}
type ToolWay = 'probe' | 'block';
type Told = { steps: string[]; from: string };

/** Whether the mill can measure this tool by itself. */
function canProbe({ mill: { probe }, tools }: SettledJob, at: number): boolean {
  const { tool, measured } = tools[at]!;
  return probe !== null && tool.diameter.value <= probe.maxDiameter.value && measured.stickOut <= probe.maxStickOut.value;
}

/** One thing to do or one number to measure, with nothing else on the screen. */
export function SetupStepScreen(props: Props) {
  const { step, steps, state, settled, units } = props;
  const tool = step.kind === 'measure-tool' && step.key === 'offset' ? step.tool : null;
  const [chosen, setWay] = useState<ToolWay>(tool !== null && Object.values(state.job.tools[tool]!.readings).some((v) => v !== null) ? 'block' : 'probe');
  const way = tool !== null && canProbe(settled, tool) ? chosen : 'block';
  const at = steps.indexOf(step);
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => top.current?.focus({ preventScroll: true }), []);
  const next = openAfter(steps, step.id);
  const before = steps[at - 1];
  const go = (event: FormEvent) => {
    event.preventDefault();
    if (step.kind === 'task') state.change((j) => setDone(j, step.task, true));
    if (step.kind === 'fit') state.change((j) => setFitted(j, step.tool, true));
    location.hash = next ? `setup/${next.id}` : 'setup';
  };
  const skip = isMeasure(step) && !step.done;
  return (
    <main className="job">
      <SetupPicture step={step} job={state.job} settled={settled} units={units} touching={way === 'block'} />
      <section className="panel">
        <form className="stepper" onSubmit={go} noValidate>
          <p className="at">
            <span className="soft">{fill(t.at, { n: String(at + 1), all: String(steps.length) })}</span>
            <a className="back" href="#setup">
              {t.list}
            </a>
          </p>
          <progress value={steps.filter((s) => s.done).length} max={steps.length} aria-hidden="true" />
          <h1 ref={top} tabIndex={-1}>
            {titleOf(step)}
          </h1>
          {step.kind === 'task' ? <Task {...props} task={step.task} /> : step.kind === 'fit' ? <Fit {...props} at={step.tool} /> : step.kind === 'measure' ? <Measure {...props} measure={step.key} /> : step.key === 'stickOut' ? <StickOut {...props} at={step.tool} /> : <Offset {...props} at={step.tool} way={way} onWay={setWay} />}
          <p className="turns">
            {before && (
              <a className="button" href={`#setup/${before.id}`}>
                {t.back}
              </a>
            )}
            <button type="submit" className={skip ? undefined : 'main button'}>
              {skip ? t.skip : !step.done ? t.done : next ? t.next : t.finish}
            </button>
          </p>
          {skip && <p className="soft">{t.skipNote}</p>}
          {!isMeasure(step) && step.done && (
            <button type="button" className="link" onClick={() => state.change((j) => (step.kind === 'task' ? setDone(j, step.task, false) : step.kind === 'fit' ? setFitted(j, step.tool, false) : j))}>
              {t.undo}
            </button>
          )}
        </form>
      </section>
    </main>
  );
}

/** Instructions from the mill's own file, and where they come from. */
function FromMill({ settled: { mill }, told, after = [] }: { settled: SettledJob; told: Told; after?: string[] }) {
  const source = sourceOf(mill, told);
  return (
    <>
      <Steps steps={[...told.steps, ...after]} />
      <p className="soft">
        {t.from}: {source.url ? <a href={source.url}>{source.title}</a> : source.title}
      </p>
    </>
  );
}

function Task({ task, state: { job }, settled }: Props & { task: SetupTask }) {
  const { mill, measured, suggested, guesses } = settled;
  if (task === 'mount' || task === 'level') return <FromMill settled={settled} told={task === 'mount' ? mill.guide.mountVise : mill.guide.facing} />;
  if (task === 'ready') {
    const { x, y } = mill.centre;
    return <FromMill settled={settled} told={mill.guide.ready} after={[x.value || y.value ? fill(t.keepOffset, { x: showNumber(x.value, 3), y: showNumber(y.value, 3) }) : t.keep]} />;
  }
  const held = suggested.measured.jawTop - (measured.stockTop - measured.stockZ);
  const known = { x: showNumber(measured.stockX, 1), y: showNumber(measured.stockY, 1), z: showNumber(measured.stockZ, 1), held: showNumber(held, 1) };
  return (
    <>
      <Steps steps={t.clamp.map((s) => fill(s, known))} />
      {!job.done.clamp && !guesses.includes('viseX') && <p className="warn">{t.clampAgain}</p>}
    </>
  );
}

function Fit({ at, state: { job, change }, settled, catalog }: Props & { at: number }) {
  const { mill, tools } = settled;
  const { tool, holder, number, measured, suggested } = tools[at]!;
  return (
    <>
      <p>
        <strong>{tool.name}</strong>
      </p>
      <label className="pick">
        {t.tool.holder}
        <select value={holder.id} onChange={(e) => change((j) => ({ ...j, tools: j.tools.map((own, i) => (i === at ? otherHolder({ ...own, holderId: holder.id }, e.target.value) : own)) }))}>
          {catalog.holders
            .filter((h) => mill.holders.includes(h.id))
            .map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
        </select>
      </label>
      <NumberField
        label={t.tool.number}
        value={job.tools[at]!.number}
        suggested={suggested.number}
        unit="count"
        whole
        onChange={(n) => change((j) => ({ ...j, tools: j.tools.map((own, i) => (i === at ? { ...own, number: n } : own)) }))}
      />
      <FromMill settled={settled} told={mill.guide.fitTool} after={[fill(t.stickOutAim, { n: showNumber(measured.stickOut, 1), number: String(number) }), t.keepTight]} />
    </>
  );
}

/** Chooses the unit the person reads a number in, because papers and screens differ. */
function UnitChoice({ units, from }: { units: Units; from: ReadFrom }) {
  return (
    <div className="segments" role="group" aria-label={fill(t.unitsLabel, { of: t.unitOf[from] })}>
      {UNITS.map((u) => (
        <button key={u} type="button" aria-pressed={units.unit(from) === u} onClick={() => units.choose(from, u)}>
          {t.units[u]}
        </button>
      ))}
    </div>
  );
}

function Ways<T extends string>({ ways, way, onWay }: { ways: { id: T; name: string }[]; way: T; onWay: (way: T) => void }) {
  if (ways.length < 2) return null;
  return (
    <div className="segments" role="group" aria-label={t.waysLabel}>
      {ways.map(({ id, name }) => (
        <button key={id} type="button" aria-pressed={id === way} onClick={() => onWay(id)}>
          {name}
        </button>
      ))}
    </div>
  );
}

function Measure({ measure: key, step, state, settled, units }: Props & { measure: Measurement }) {
  const { job, change } = state;
  const { mill, measured, suggested } = settled;
  const from = readFrom(step);
  const { guide } = mill;
  const worked = isWorkedOut(key) ? key : null;
  const [way, setWay] = useState<'worked' | 'number'>(worked && (job.measured[key] === null || readingsFor[worked].some((k) => job.readings[k] !== null)) ? 'worked' : 'number');
  const steps = way === 'number' && worked ? [] : t.how[key];
  const value = job.measured[key];
  const held = key === 'stockTop' || key === 'jawTop' ? heldBy(settled) : null;
  const doubts = doubtsAbout(key, settled);
  return (
    <>
      {key === 'tableOffset' && guide.tableOffset ? <FromMill settled={settled} told={guide.tableOffset} /> : <Steps steps={steps} />}
      {worked && <Ways ways={[{ id: 'worked', name: t.ways.worked }, { id: 'number', name: t.ways.number }]} way={way} onWay={setWay} />}
      <UnitChoice units={units} from={from} />
      {worked && way === 'worked' ? (
        <>
          {readingsFor[worked].map((k) => (
            <NumberField key={k} label={t.readings[k]} value={job.readings[k]} suggested={null} {...units.field(from)} mayBeNegative onChange={(v) => change((j) => enterReading(j, mill, k, v))} />
          ))}
          <Result of={worked} settled={settled} value={value} complete={readingsFor[worked].every((k) => job.readings[k] !== null)} />
        </>
      ) : (
        <NumberField
          key={from}
          label={t.values[key]}
          value={value}
          suggested={suggested.measured[key]}
          {...units.field(from)}
          measure
          mayBeNegative={worked !== null}
          {...(worked && { note: t.numberNotes[isSideways(worked) ? 'x' : 'y'] })}
          onChange={(v) => change((j) => enterMeasured(j, mill, key, v))}
        />
      )}
      {value !== null && way === 'number' && units.unit(from) === 'in' && <p className="soft worked">{fill(t.same, { n: units.show(measured[key], other('in')) })}</p>}
      {doubts.map((d) => (
        <p key={d.code} className="bad worked" role="status">
          {fill(t.doubts[d.code], { n: showNumber(d.value ?? 0, 1) })}
        </p>
      ))}
      {key === 'tableOffset' && job.tools.some((own) => own.readings.touch !== null) && <p className="warn worked">{t.tool.follows}</p>}
      {!doubts.length && held !== null && held > 0 && <p className="good worked">{fill(t.held, { n: showNumber(held, 1) })}</p>}
    </>
  );
}

/** Where the readings put the middle, in words, so a wrong sign stands out. */
function Result({ of, settled, value, complete }: { of: WorkedOut; settled: SettledJob; value: number | null; complete: boolean }) {
  if (!complete) return null;
  if (value === null) {
    const missing = alsoNeeds[of].filter((k) => settled.guesses.includes(k));
    return <p className="warn worked">{fill(t.missing, { names: missing.map((k) => t.values[k]).join('; ') })}</p>;
  }
  const sides = t.side[isSideways(of) ? 'x' : 'y'];
  return (
    <p className="good worked" role="status">
      {Math.abs(value) < 0.005 ? t.side.middle : fill(t.worked[of], { n: showNumber(Math.abs(value), 2), side: sides[value < 0 ? 0 : 1]! })}
    </p>
  );
}

function StickOut({ at, step, state: { job, change }, settled, units }: Props & { at: number }) {
  const { suggested } = settled.tools[at]!;
  const from = readFrom(step);
  const own = job.tools[at]!;
  const slip = own.measured.stickOut !== null && unitSlip(own.measured.stickOut, suggested.measured.stickOut);
  return (
    <>
      <Steps steps={t.how.stickOut} />
      <UnitChoice units={units} from={from} />
      <NumberField label={t.values.stickOut} value={own.measured.stickOut} suggested={suggested.measured.stickOut} {...units.field(from)} measure onChange={(v) => change((j) => enterToolMeasured(j, at, 'stickOut', v))} />
      {slip && <p className="bad worked">{t.doubts[slip]}</p>}
      {own.measured.offset !== null && <p className="warn worked">{t.tool.clears}</p>}
    </>
  );
}

/** The length of a tool, measured by the mill itself or by hand. */
function Offset({ at, way, onWay, state: { job, change }, settled, units }: Props & { at: number; way: ToolWay; onWay: (way: ToolWay) => void }) {
  const { mill } = settled;
  const { number, suggested } = settled.tools[at]!;
  const own = job.tools[at]!;
  const { probe } = mill;
  const value = own.measured.offset;
  const away = value === null ? 0 : Math.abs(value - suggested.measured.offset);
  const slip = value !== null && unitSlip(value, suggested.measured.offset);
  const complete = toolReadings.every((k) => own.readings[k] !== null);
  const shown = value === null ? '' : units.show(value, units.unit('screen'));
  return (
    <>
      {probe && !canProbe(settled, at) && <p className="warn">{fill(t.tool.noProbe, { diameter: showNumber(probe.maxDiameter.value, 2), stickOut: showNumber(probe.maxStickOut.value, 1) })}</p>}
      {canProbe(settled, at) && <Ways ways={[{ id: 'probe', name: t.ways.probe }, { id: 'block', name: t.ways.block }]} way={way} onWay={onWay} />}
      <FromMill settled={settled} told={way === 'probe' ? mill.guide.probe! : mill.guide.touchBlock} />
      {way === 'probe' ? (
        <>
          <UnitChoice units={units} from="screen" />
          <NumberField label={t.tool.probed} value={value} suggested={suggested.measured.offset} {...units.field('screen')} measure mayBeNegative note={t.tool.offsetNote} onChange={(v) => change((j) => enterToolMeasured(j, at, 'offset', v))} />
        </>
      ) : (
        <>
          <UnitChoice units={units} from="calipers" />
          <NumberField label={t.readings.block} value={own.readings.block} suggested={null} {...units.field('calipers')} onChange={(v) => change((j) => enterToolReading(j, mill, at, 'block', v))} />
          <UnitChoice units={units} from="screen" />
          <NumberField label={t.readings.touch} value={own.readings.touch} suggested={null} {...units.field('screen')} mayBeNegative onChange={(v) => change((j) => enterToolReading(j, mill, at, 'touch', v))} />
          {complete && value === null && <p className="warn worked">{fill(t.missing, { names: t.values.tableOffset })}</p>}
          {value !== null && <p className="good worked">{fill(t.worked.offset, { n: shown })}</p>}
        </>
      )}
      {slip && way === 'probe' ? <p className="bad worked">{t.doubts[slip]}</p> : away > settings.offsetTolerance && <p className="bad worked">{fill(t.tool.offsetFar, { n: showNumber(away, 1) })}</p>}
      {value !== null && !slip && away <= settings.offsetTolerance && <p className="worked">{fill(way === 'probe' ? t.tool.checkRow : t.tool.enterRow, { n: shown, number: String(number) })}</p>}
    </>
  );
}
