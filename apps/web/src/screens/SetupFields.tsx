import { sourceOf, type Catalog, type CatalogEntry } from '@metal-made/catalog';
import {
  addClamp,
  alsoNeeds,
  clampMeasurements,
  doubtsAbout,
  clampReading,
  enterClamp,
  enterMeasured,
  enterReading,
  enterToolMeasured,
  enterToolReading,
  heldBy,
  isWorkedOut,
  offsetFar,
  isLooselyHeld,
  otherHolder,
  readingsFor,
  removeClamp,
  toolReadings,
  unitSlip,
  type Measurement,
  type SettledJob,
  type SetupStep,
  type MountTask,
  type WorkedOut,
} from '@metal-made/job';
import { createContext, useContext, useState } from 'react';
import text from '../config/text.json';
import type { JobState } from '../job/use-job';
import type { LengthUnit, ReadFrom, Units } from '../job/use-units';
import { fill, showNumber } from '../ui/format';
import { NumberField } from '../ui/NumberField';
import { Steps } from '../ui/Steps';
import { LETTERS, looselyHeld, nameOf, other, readFrom, wordsOf } from './setup-words';

const t = text.setup;
const UNITS: LengthUnit[] = ['mm', 'in'];
const isSideways = (key: WorkedOut) => key === 'viseCentreX' || key === 'centreX';

/** Whether the person knows the way, and wants the numbers without the instructions. Warnings always show. */
export const Brief = createContext(false);

export interface StepProps {
  step: SetupStep;
  state: JobState;
  settled: SettledJob;
  catalog: Catalog;
  units: Units;
}
type Props = StepProps;
export type ToolWay = 'probe' | 'block';
type Told = { steps: string[]; from: string };

/** Whether the mill can measure this tool by itself. */
export function canProbe({ mill: { probe }, tools }: SettledJob, at: number): boolean {
  const { tool, measured } = tools[at]!;
  return probe !== null && tool.diameter.value <= probe.maxDiameter.value && measured.stickOut <= probe.maxStickOut.value;
}

/** Whether a tool is measured by the mill or with a block. */
export function useToolWay(step: SetupStep, { job }: JobState, settled: SettledJob): [ToolWay, (way: ToolWay) => void] {
  const tool = step.kind === 'measure-tool' && step.key === 'offset' ? step.tool : null;
  const [chosen, setWay] = useState<ToolWay>(tool !== null && Object.values(job.tools[tool]!.readings).some((v) => v !== null) ? 'block' : 'probe');
  return [tool !== null && canProbe(settled, tool) ? chosen : 'block', setWay];
}

/** What a step asks for: its instructions, its numbers and what can't be right about them. */
export function StepFields({ way, onWay, ...props }: Props & { way: ToolWay; onWay: (way: ToolWay) => void }) {
  const { step } = props;
  if (step.kind === 'task' && step.task === 'extras') return <Extras {...props} />;
  if (step.kind === 'task') return <Task {...props} task={step.task} />;
  if (step.kind === 'fit') return <Fit {...props} at={step.tool} />;
  if (step.kind === 'measure') return <Measure {...props} measure={step.key} />;
  return step.key === 'stickOut' ? <StickOut {...props} at={step.tool} /> : <Offset {...props} at={step.tool} way={way} onWay={onWay} />;
}

const How = ({ steps }: { steps: string[] }) => (useContext(Brief) ? null : <Steps steps={steps} />);
/** The places to measure between, with the letters they have in the drawing. */
function Points({ of: { with: tool, at } }: { of: { with: string; at: string[] } }) {
  if (useContext(Brief)) return null;
  return (
    <div className="points">
      <p>{t.points.with[tool as keyof typeof t.points.with]}</p>
      <ul>
        {at.map((place, i) => (
          <li key={place}>
            <b>{LETTERS[i]}</b> {place}
          </li>
        ))}
      </ul>
    </div>
  );
}
/** The way back to the instructions of one step. */
export const HowLink = ({ step, settled }: { step: SetupStep; settled: SettledJob }) =>
  useContext(Brief) ? (
    <a href={`#setup/${step.id}`} aria-label={fill(t.howTo, { name: nameOf(step, settled) })}>
      {t.howLink}
    </a>
  ) : null;

/** Instructions from the mill's own file or that of a fixture, and where they come from. */
export function FromCatalog({ entry, told, before = [], after = [], label = t.from }: { entry: CatalogEntry; told: Told; before?: string[]; after?: string[]; /** Says what comes from there, when most of the steps don't. */ label?: string }) {
  const source = sourceOf(entry, told);
  if (useContext(Brief)) return null;
  return (
    <>
      <Steps steps={[...before, ...told.steps, ...after]} />
      <p className="soft">
        {label}: {source.url ? <a href={source.url}>{source.title}</a> : source.title}
      </p>
    </>
  );
}

function Task({ task, state: { job }, settled }: Props & { task: MountTask }) {
  const { mill, bar, measured, suggested, guesses } = settled;
  if (task === 'mount' && bar) return <FromCatalog entry={bar.fixture} told={bar.fixture.guide.mount} />;
  if (task === 'mount' || task === 'level') return <FromCatalog entry={mill} told={task === 'mount' ? mill.guide.mountVise : mill.guide.facing} />;
  if (task === 'ready') {
    const { x, y } = mill.centre;
    return <FromCatalog entry={mill} told={mill.guide.ready} after={[x.value || y.value ? fill(t.keepOffset, { x: showNumber(x.value, 3), y: showNumber(y.value, 3) }) : t.keep]} />;
  }
  if (bar) {
    const { grip, guide } = bar.fixture;
    const sizes = { x: showNumber(measured.stockX, 1), z: showNumber(measured.stockZ, 1), out: showNumber(measured.stockTop - measured.jawTop, 1), grip: showNumber(grip.value, 0) };
    return (
      <>
        <FromCatalog entry={bar.fixture} told={guide.hold} before={t.bar.clamp.map((s) => fill(s, sizes))} after={[t.bar.clampAfter]} />
        {!job.done.clamp && !guesses.includes('jawTop') && <p className="warn">{t.bar.clampAgain}</p>}
      </>
    );
  }
  // the maker's vise may hold less than the app would like
  const held = Math.min(suggested.measured.jawTop - (measured.stockTop - measured.stockZ), mill.vise?.holds ?? Infinity);
  const known = { x: showNumber(measured.stockX, 1), y: showNumber(measured.stockY, 1), z: showNumber(measured.stockZ, 1), held: showNumber(held, 1) };
  return (
    <>
      {mill.guide.clamp ? <FromCatalog entry={mill} told={mill.guide.clamp} before={t.clamp.slice(0, 2).map((s) => fill(s, known))} after={t.clamp.slice(2)} /> : <How steps={t.clamp.map((s) => fill(s, known))} />}
      {!job.done.clamp && !guesses.includes('viseX') && <p className="warn">{t.clampAgain}</p>}
    </>
  );
}

/** What the vise's own box leaves out. The person adds each piece as a box around it. */
function Extras({ step, state: { job, change }, settled, units }: Props) {
  const from = readFrom(step);
  return (
    <>
      <How steps={wordsOf(settled.bar).extras.how} />
      {job.clamps.length > 0 && <OwnUnit units={units} from={from} />}
      {job.clamps.map((clamp, i) => (
        <fieldset key={clamp.id}>
          <legend>{fill(t.extras.name, { n: String(i + 1) })}</legend>
          {clampMeasurements.map((key) => (
            <NumberField key={key} label={t.extras.values[key]} value={clampReading(clamp, settled.mill, key)} suggested={null} {...units.field(from)} mayBeNegative={key === 'left' || key === 'front'} onChange={(v) => change((j) => enterClamp(j, settled.mill, clamp.id, key, v))} />
          ))}
          <button type="button" className="link" onClick={() => change((j) => removeClamp(j, clamp.id))}>
            {fill(t.extras.remove, { n: String(i + 1) })}
          </button>
        </fieldset>
      ))}
      <p>
        <button type="button" onClick={() => change(addClamp)}>
          {t.extras.add}
        </button>
      </p>
      {job.done.extras && !step.done && <p className="warn">{t.extras.open}</p>}
      <p className="soft">{t.extras.around}</p>
    </>
  );
}

function Fit({ at, state: { job, change }, settled, catalog }: Props & { at: number }) {
  const { mill, tools } = settled;
  const { tool, holder, number, measured, suggested } = tools[at]!;
  const brief = useContext(Brief);
  return (
    <>
      {!brief && (
        <p>
          <strong>{tool.name}</strong>
        </p>
      )}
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
      <FromCatalog entry={mill} told={mill.guide.fitTool} after={[fill(t.stickOutAim, { n: showNumber(measured.stickOut, 1), number: String(number) }), t.keepTight]} />
    </>
  );
}

/** Beside its own number. The page with all numbers has these choices once, at its top. */
const OwnUnit = (props: { units: Units; from: ReadFrom }) => (useContext(Brief) ? null : <UnitChoice {...props} />);

/** Chooses the unit the person reads a number in, because papers and screens differ. */
export function UnitChoice({ units, from }: { units: Units; from: ReadFrom }) {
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

/** A number that the maker printed, so there is nothing to measure. */
function CopyOffset(props: { entry: CatalogEntry; told: Told }) {
  if (useContext(Brief)) return null;
  return (
    <>
      <FromCatalog {...props} />
      <p className="soft">{t.aboutOffset}</p>
    </>
  );
}

function Measure({ measure: key, step, state, settled, units }: Props & { measure: Measurement }) {
  const { job, change } = state;
  const { mill, bar, measured, suggested } = settled;
  const words = wordsOf(bar);
  const from = readFrom(step);
  const { guide } = mill;
  const worked = isWorkedOut(key) ? key : null;
  const [way, setWay] = useState<'worked' | 'number'>(worked && (job.measured[key] === null || readingsFor[worked].some((k) => job.readings[k] !== null)) ? 'worked' : 'number');
  const steps = way === 'number' && worked ? [] : words.how[key];
  const value = job.measured[key];
  const held = key === 'stockTop' || key === 'jawTop' ? heldBy(settled) : null;
  const doubts = doubtsAbout(key, settled);
  return (
    <>
      {key === 'tableOffset' ? guide.tableOffset && <CopyOffset entry={mill} told={guide.tableOffset} /> : way === 'worked' || !worked ? <Points of={words.points[key]} /> : null}
      {key !== 'tableOffset' && <How steps={steps} />}
      {worked && <Ways ways={[{ id: 'worked', name: t.ways.worked }, { id: 'number', name: t.ways.number }]} way={way} onWay={setWay} />}
      <OwnUnit units={units} from={from} />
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
          label={words.values[key]}
          value={value}
          suggested={suggested.measured[key]}
          {...units.field(from)}
          measure
          mayBeNegative={worked !== null}
          note={worked ? t.numberNotes[isSideways(worked) ? 'x' : 'y'] : <HowLink step={step} settled={settled} />}
          onChange={(v) => change((j) => enterMeasured(j, mill, key, v))}
        />
      )}
      {value !== null && way === 'number' && units.unit(from) === 'in' && <p className="soft worked">{fill(t.same, { n: units.show(measured[key], other('in')) })}</p>}
      {doubts.map((d) => (
        <p key={d.code} className="bad worked" role="status">
          {fill(words.doubts[d.code], { n: showNumber(d.value ?? 0, 1), ...(bar && { min: showNumber(bar.fixture.bar.min, 1), max: showNumber(bar.fixture.bar.max, 1) }) })}
        </p>
      ))}
      {key === 'tableOffset' && job.tools.some((own) => own.readings.touch !== null) && <p className="warn worked">{t.tool.follows}</p>}
      <Expected of={key} settled={settled} units={units} from={from} />
      {!doubts.length && held !== null && held > 0 && <p className="good worked">{fill(words.held, { n: showNumber(held, 1) })}</p>}
    </>
  );
}

/** What the maker's own vise measures, to compare with. It is never filled in. */
function Expected({ of, settled: { mill, bar, measured }, units, from }: Pick<Props, 'settled' | 'units'> & { of: Measurement; from: ReadFrom }) {
  const brief = useContext(Brief);
  if (!mill.vise || bar || brief) return null;
  const { size, rest, holds } = mill.vise;
  const sizes: Partial<Record<Measurement, number>> = { viseX: size[0], viseY: size[1], jawTop: rest + holds, stockTop: rest + measured.stockZ };
  const value = sizes[of];
  if (value === undefined) return null;
  const source = sourceOf(mill, mill.vise);
  return <p className="soft">{fill(of === 'stockTop' ? t.expected.stockTop : t.expected.vise, { n: units.show(value, units.unit(from)), source: source.title.split('.')[0]! })}</p>;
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
  const { suggested, tool, holder } = settled.tools[at]!;
  const most = holder.through && tool.overallLength ? tool.overallLength.value - holder.through.value : null;
  const from = readFrom(step);
  const own = job.tools[at]!;
  const slip = own.measured.stickOut !== null && unitSlip(own.measured.stickOut, suggested.measured.stickOut);
  return (
    <>
      <Points of={t.points.stickOut} />
      <How steps={t.how.stickOut} />
      <OwnUnit units={units} from={from} />
      <NumberField label={t.values.stickOut} value={own.measured.stickOut} suggested={suggested.measured.stickOut} {...units.field(from)} measure note={<HowLink step={step} settled={settled} />} onChange={(v) => change((j) => enterToolMeasured(j, at, 'stickOut', v))} />
      {slip && <p className="bad worked">{t.doubts[slip]}</p>}
      {!slip && isLooselyHeld(settled.tools[at]!) && <p className="bad worked">{looselyHeld(settled.tools[at]!)}</p>}
      {most !== null && most < suggested.measured.stickOut && <p className="soft">{fill(t.expected.through, { length: showNumber(holder.through!.value, 1), n: units.show(most, units.unit(from)) })}</p>}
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
  const away = value === null ? null : offsetFar(settled.tools[at]!);
  const slip = value !== null && unitSlip(value, suggested.measured.offset);
  const complete = toolReadings.every((k) => own.readings[k] !== null);
  const shown = value === null ? '' : units.show(value, units.unit('screen'));
  return (
    <>
      {probe && !canProbe(settled, at) && <p className="warn">{fill(t.tool.noProbe, { diameter: showNumber(probe.maxDiameter.value, 2), stickOut: showNumber(probe.maxStickOut.value, 1) })}</p>}
      {canProbe(settled, at) && <Ways ways={[{ id: 'probe', name: t.ways.probe }, { id: 'block', name: t.ways.block }]} way={way} onWay={onWay} />}
      <FromCatalog entry={mill} told={way === 'probe' ? mill.guide.probe! : mill.guide.touchBlock} />
      {way === 'probe' ? (
        <>
          <OwnUnit units={units} from="screen" />
          <NumberField label={fill(t.tool.probed, { number: String(number) })} value={value} suggested={suggested.measured.offset} {...units.field('screen')} measure mayBeNegative note={t.tool.offsetNote} onChange={(v) => change((j) => enterToolMeasured(j, at, 'offset', v))} />
        </>
      ) : (
        <>
          <Points of={t.points.block} />
          <OwnUnit units={units} from="calipers" />
          <NumberField label={t.readings.block} value={own.readings.block} suggested={null} {...units.field('calipers')} onChange={(v) => change((j) => enterToolReading(j, mill, at, 'block', v))} />
          <OwnUnit units={units} from="screen" />
          <NumberField label={t.readings.touch} value={own.readings.touch} suggested={null} {...units.field('screen')} mayBeNegative onChange={(v) => change((j) => enterToolReading(j, mill, at, 'touch', v))} />
          {complete && value === null && <p className="warn worked">{fill(t.missing, { names: t.values.tableOffset })}</p>}
          {value !== null && <p className="good worked">{fill(t.worked.offset, { n: shown })}</p>}
        </>
      )}
      {slip && way === 'probe' ? <p className="bad worked">{t.doubts[slip]}</p> : away !== null && <p className="bad worked">{fill(t.tool.offsetFar, { n: showNumber(away, 1) })}</p>}
      {value !== null && !slip && away === null && <p className="worked">{fill(way === 'probe' ? t.tool.checkRow : t.tool.enterRow, { n: shown, number: String(number) })}</p>}
    </>
  );
}
