import { correct, enterTouch, largeCorrection, touchOff, usualPaper, type SettledJob, type Touch, type TouchDoubt, type TouchKey, type TouchOff } from '@metal-made/job';
import settings from '../config/job.json';
import text from '../config/text.json';
import type { Units } from '../job/use-units';
import { fill, showNumber } from '../ui/format';
import { NumberField } from '../ui/NumberField';
import { FromCatalog, UnitChoice } from './SetupFields';
import type { MillStepProps } from './MillStepScreen';
import { wordsOf } from './setup-words';

const t = text.mill.touch;
const DEGREES = text.units.deg;

const onScreen = (units: Units, mm: number) => units.show(mm, units.unit('screen'));

/** Pulls the tool away, and then turns the table. In that order, or the blank swings into the tool. */
function turning({ mill }: SettledJob, { side }: Touch, units: Units): string[] {
  if (!mill.turning.length) return [];
  const { x, y, z } = mill.safePosition;
  const angles = mill.turning.map(({ letter }, i) => fill(t.angle, { letter, n: showNumber(side.angles[i]!, 2) + DEGREES })).join(t.and);
  return [fill(t.away, { x: onScreen(units, x.value - mill.centre.x.value), y: onScreen(units, y.value - mill.centre.y.value), z: onScreen(units, z.value) }), fill(t.turn, { angles })];
}

/** The numbers of Setup that a touch is compared with have to be there first. */
function Missing({ off: { missing, tool }, settled }: { off: TouchOff; settled: SettledJob }) {
  const { values } = wordsOf(settled.bar);
  if (missing.length > settings.mostLinks)
    return (
      <p className="bad">
        {fill(t.missingMany, { n: String(missing.length) })} <a href="#setup">{text.steps.setup}</a>.
      </p>
    );
  return (
    <p className="bad">
      {t.missing}{' '}
      {missing.map((k, i) => (
        <span key={k}>
          {i > 0 && ', '}
          <a href={`#setup/${k === 'offset' ? `offset-${settled.tools.indexOf(tool) + 1}` : k}`}>{values[k]}</a>
        </span>
      ))}
    </p>
  );
}

const doubtWords = ({ code, value }: TouchDoubt) => fill(t.doubts[code], { n: showNumber(Math.abs(value ?? 0), 2) });

export function TouchReady({ state: { job, change }, settled, units }: MillStepProps) {
  const off = touchOff(settled);
  const { mill, tools, bar } = settled;
  const [first] = off.touches;
  const beyond = off.touches.filter((o) => !o.reachable);
  const number = String(off.tool.number);
  return (
    <>
      <p>{bar ? t.introBar : t.intro}</p>
      {off.missing.length > 0 && <Missing off={off} settled={settled} />}
      {!off.missing.length && off.tooLow && <p className="bad">{t.tooLow}</p>}
      {!off.missing.length && beyond.length > 0 && <p className="bad">{fill(t.beyond, { names: beyond.map((o) => text.mill.steps[o.key]).join('; ') })}</p>}
      {tools.length > 1 && (
        <label className="pick">
          {t.tool}
          <select value={tools.indexOf(off.tool)} onChange={(e) => change((j) => ({ ...j, touch: { ...j.touch, tool: Number(e.target.value), top: null, left: null, right: null, front: null, back: null, level: null } }))}>
            {tools.map((own, i) => (
              <option key={i} value={i}>
                {fill(text.setup.groups.tool, { number: String(own.number), tool: own.tool.name })}
              </option>
            ))}
          </select>
        </label>
      )}
      <NumberField label={t.paper} value={job.touch.paper} suggested={usualPaper} {...units.field('calipers')} note={t.paperNote} onChange={(v) => change((j) => enterTouch(j, 'paper', v))} />
      <FromCatalog
        label={text.mill.from}
        entry={mill}
        told={{ ...mill.guide.touchReady, steps: mill.guide.touchReady.steps.map((s) => fill(s, { number })) }}
        before={[fill(t.fitted, { tool: off.tool.tool.name, number })]}
        after={[...(first ? turning(settled, first, units) : []), t.slow]}
      />
      <p className="warn">{t.zero}</p>
    </>
  );
}

/** One face of the blank: how to get there, and the number the mill shows. */
export function TouchFace({ face, state: { change }, settled, units }: MillStepProps & { face: TouchKey }) {
  const off = touchOff(settled);
  const own = off.touches.find((o) => o.key === face)!;
  if (off.missing.length) return <Missing off={off} settled={settled} />;
  if (off.tooLow) return <p className="bad">{t.tooLow}</p>;
  if (!own.reachable) return <p className="bad">{fill(t.beyond, { names: text.mill.steps[face] })}</p>;
  const { mill } = settled;
  const { at, axis, toward, below, side, read, doubt } = own;
  const { offset } = off.tool.measured;
  const show = (mm: number) => onScreen(units, mm);
  // the screen may leave out the length of the tool, and then every Z is another number
  const z = fill(t.either, { n: show(at.z), other: show(at.z + offset) });
  const letter = axis.toUpperCase();
  const words = { x: show(at.x), y: show(at.y), z, below: show(below), axis: letter, away: t.ways[toward > 0 ? 'minus' : 'plus'], way: t.ways[toward > 0 ? 'plus' : 'minus'], edge: side.name.toLowerCase() };
  const group = face === 'top' || face === 'level' ? face : 'side';
  const before = [...(face === 'level' ? turning(settled, own, units) : []), ...t.how[group].map((s) => fill(s, { ...words, where: group === 'side' ? t.where[face as keyof typeof t.where] : '' }))];
  const near = axis === 'z' ? z : show(at[axis]);
  return (
    <>
      <FromCatalog label={text.mill.from} entry={mill} told={mill.guide.touch} before={before} after={[t.leave]} />
      <p>{fill(t.expect, { axis: letter, n: near })}</p>
      <UnitChoice units={units} from="screen" />
      <NumberField key={units.unit('screen')} label={fill(t.read, { axis: letter })} value={read} suggested={null} {...units.field('screen')} mayBeNegative onChange={(v) => change((j) => enterTouch(j, face, v))} />
      {doubt && (
        <p className="bad worked" role="status">
          {doubtWords(doubt)}
        </p>
      )}
      {read !== null && !doubt && <p className="good worked">{t.fine}</p>}
    </>
  );
}

/** What the touches found, next to what Setup says. Nothing changes until the person asks for it. */
export function Correct({ steps, state: { change }, settled, units }: MillStepProps) {
  const off = touchOff(settled);
  if (off.missing.length) return <Missing off={off} settled={settled} />;
  const open = steps.filter((s) => s.kind === 'touch' && !s.done);
  const large = largeCorrection(off);
  const { values } = wordsOf(settled.bar);
  const show = (mm: number) => units.show(mm, units.unit('calipers'));
  return (
    <>
      {open.length > 0 && (
        <p>
          {t.open}{' '}
          {open.map((s, i) => (
            <span key={s.id}>
              {i > 0 && ', '}
              <a href={`#make/${s.id}`}>{s.name}</a>
            </span>
          ))}
        </p>
      )}
      {off.complete && !open.length && off.doubts.map((d) => <p key={d.code} className="bad">{doubtWords(d)}</p>)}
      {off.complete && off.doubts.length > 0 && <p>{t.nothingChanged}</p>}
      {off.found.length > 0 && (
        <dl className="values">
          {off.found.map(({ key, now, next }) => (
            <div key={key}>
              <dt>{values[key]}</dt>
              <dd>{off.corrected ? show(next) : fill(t.change, { now: show(now), next: show(next) })}</dd>
            </div>
          ))}
        </dl>
      )}
      {off.found.length > 0 && !off.corrected && (
        <>
          {large !== null && <p className="warn">{fill(settled.bar ? t.largeBar : t.large, { n: showNumber(large, 1) })}</p>}
          <button type="button" className="main button" onClick={() => change((j) => correct(j, settled, off))}>
            {t.correct}
          </button>
          <p className="soft">{t.correctNote}</p>
        </>
      )}
      {off.corrected && <p className="good">{t.corrected}</p>}
    </>
  );
}
