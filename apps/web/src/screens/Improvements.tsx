import type { Slanted, Spots } from '@metal-made/advice';
import { isRound, type Catalog } from '@metal-made/catalog';
import { followAdvice, hasMore, toolAdvised, type Improvement, type Job, type SettledJob } from '@metal-made/job';
import type { ReactNode } from 'react';
import text from '../config/text.json';
import type { AdviceState } from '../job/use-advice';
import type { JobState } from '../job/use-job';
import { fill, showNumber } from '../ui/format';
import { Fold } from '../ui/Fold';
import { NumberField } from '../ui/NumberField';
import type { Setting } from '../ui/Trouble';
import { TroubleToggle } from '../ui/TroubleToggle';
import { LieOffer } from './LieOffer';
import { placeId } from './plan-words';

const t = text.plan.improve;
/** Those that change the cut, and so can help when something goes wrong. */
const TROUBLE: Partial<Record<Improvement, Setting>> = { post: 'post', steps: 'steps' };
const plural = new Intl.PluralRules('en');
const list = new Intl.ListFormat('en', { type: 'conjunction' });
const mm3 = (volume: number) => showNumber(volume, 0);
const spotsIn = ({ count }: Spots) => fill(plural.select(count) === 'one' ? t.spots.one : t.spots.other, { n: String(count) });
const reason = (why: Slanted) => (why.kind === 'hole' ? fill(t.angledHole, { diameter: showNumber(why.diameter, 1) }) : fill(t.angledFace, { area: mm3(why.area) }));

interface Props {
  state: JobState;
  settled: SettledJob;
  catalog: Catalog;
  advice: AdviceState;
}

/** Ways to a better cut. Each one can be turned on or off, and none changes the design. */
export function Improvements({ state: { job, change }, settled, catalog, advice: { advice, busy, failed } }: Props) {
  const { post, steps, under, angled, canStep, canTilt, canTurnAround, around, mill, material, bar } = settled;
  const squareOnly = fill(t.notes.notInMaterial, { material: material.name });
  // what keeps a choice off: the material, a round end, or the mill itself
  const whyNot = (byMill: string, round: boolean) => (material.narrow ? squareOnly : round ? t.notes.notWithRound : byMill);
  const on = job.improve;
  const set = (edit: Partial<Job['improve']>) => change((j) => ({ ...j, improve: { ...j.improve, ...edit } }));
  const toggle = (id: Improvement, children?: ReactNode, able = true) => (
    <div className="improve" id={placeId(id)} tabIndex={-1}>
      <TroubleToggle setting={TROUBLE[id]} label={t.names[id]} checked={on[id] && able} disabled={!able} onChange={(checked) => set({ [id]: checked })} />
      {children}
    </div>
  );
  const suggested = (now: boolean) => on.advice && now && <span className="good"> {t.suggested}</span>;
  const underSuits = on.advice && !on.under && !bar && !material.notReady && post?.round === true;
  const toolName = (id: string) => catalog.tools.find((o) => o.id === id)?.name ?? '';
  const tip = (words: string, button: string, edit: (job: Job) => Job) => (
    <li>
      {words}{' '}
      <button type="button" className="link" onClick={() => change(edit)}>
        {button}
      </button>
    </li>
  );
  const { lie, addSides, tool, details } = advice ?? { lie: null, addSides: [], tool: null, details: null };
  return (
    <fieldset>
      <legend>{t.title}</legend>
      <small>{t.note}</small>
      {on.advice && advice && hasMore(job, advice) && (
        <p>
          <button type="button" onClick={() => change((j) => followAdvice(j, advice))}>
            {t.useAll}
          </button>
        </p>
      )}
      {toggle(
        'post',
        <>
          <small>
            {t.notes.post}
            {suggested(!on.post && advice?.post === true)}
          </small>
          {post?.round && <small>{fill(t.postRound, { width: showNumber(post.width, 1) })}</small>}
          {post !== null && post.intoPart > 0 && <small className="warn">{fill(t.postInto, { height: showNumber(post.intoPart, 1) })}</small>}
          {post?.slanted && <small>{t.postSlanted}</small>}
          {post && !post.round && post.widest > 0 && <NumberField id={placeId('postWidth')} label={t.postWidth} value={on.postWidth} suggested={post.suggested} unit="mm" max={post.widest} note={fill(t.postNote, { widest: showNumber(post.widest, 1) })} warning={post.width < post.suggested && t.postWarning} trouble={{ setting: 'postWidth' }} onChange={(postWidth) => set({ postWidth })} />}
          {post && <NumberField id={placeId('postHeight')} label={t.postHeight} value={on.postHeight} suggested={post.suggestedHeight} unit="mm" min={post.leastHeight} note={t.postHeightNote} warning={post.height < post.suggestedHeight && t.postHeightWarning} trouble={{ setting: 'postHeight' }} onChange={(postHeight) => set({ postHeight })} />}
        </>,
      )}
      {toggle(
        'steps',
        <>
          <small>
            {canStep ? t.notes.steps : t.notes.noSteps}
            {suggested(!on.steps && canStep && advice?.step != null)}
          </small>
          {steps && <NumberField label={t.stepAngle} value={on.stepAngle} suggested={steps.suggested} unit="deg" min={steps.least} max={90} warning={steps.angle > steps.suggested && t.stepWarning} trouble={{ setting: 'stepAngle' }} onChange={(stepAngle) => set({ stepAngle })} />}
        </>,
        canStep,
      )}
      <Fold title={t.others} note={underSuits ? t.othersSuggested : t.othersNote} startsOpen={on.under || on.angled || on.around}>
        {toggle(
          'under',
          <>
            <small>
              {material.notReady ? squareOnly : bar ? t.notes.notInBar : t.notes.under}
              {suggested(underSuits)}
            </small>
            {under?.found && <p className="warn">{t.underCaution}</p>}
            {under && !under.found && <small>{t.underNone}</small>}
          </>,
          !material.notReady && !bar,
        )}
        {toggle(
          'angled',
          <>
            <small>{canTilt ? t.notes.angled : whyNot(t.notes.noAngled, settled.tools.every((o) => isRound(o.tool)))}</small>
            {angled && <p className="warn">{t.angledCaution}</p>}
            {angled?.sides.map(({ side, for: why, on: used }) => (
              <label key={side.id} className="check">
                <input
                  type="checkbox"
                  checked={used}
                  onChange={(e) => set({ skipAngles: e.target.checked ? on.skipAngles.filter((id) => id !== side.id) : [...on.skipAngles, side.id] })}
                />
                {side.name}: {list.format(why.map(reason))}
              </label>
            ))}
            {angled && !angled.sides.length && !angled.unreachable && <small>{t.angledNone}</small>}
            {angled !== null && angled.unreachable > 0 && <small>{fill(t.angledUnreachable, { n: String(angled.unreachable) })}</small>}
          </>,
          canTilt,
        )}
        {toggle(
          'around',
          <>
            <small>{canTurnAround ? t.notes.around : whyNot(t.notes.noAround, isRound(settled.tools.at(-1)!.tool))}</small>
            {canTurnAround && !steps && <small>{t.notes.aroundNeedsSteps}</small>}
            {around && <p className="warn">{t.aroundCaution}</p>}
          </>,
          canTurnAround && steps !== null,
        )}
      </Fold>
      {toggle(
        'advice',
        on.advice && (
          <ul className="findings" role="status">
            {busy && <li className="soft">{t.busy}</li>}
            {lie && (
              <li>
                <LieOffer lie={lie} change={change} />
              </li>
            )}
            {!lie &&
              addSides.length > 0 &&
              tip(fill(t.sides, { sides: list.format(addSides.map((id) => mill.sides.find((s) => s.id === id)!.name)) }), t.useSides, (j) => ({ ...j, sideIds: [...j.sideIds, ...addSides] }))}
            {advice?.postMissing && <li>{t.postMissing}</li>}
            {tool &&
              tip(fill(t.tool, { tool: toolName(tool.id), left: mm3(tool.left), now: mm3(tool.leftNow) }), t.useTool, (j) => toolAdvised(j, tool.id))}
            {failed && <li className="warn">{t.noAdvice}</li>}
            {advice && !lie && !addSides.length && !tool && !advice.postMissing && <li className="soft">{t.nothing}</li>}
          </ul>
        ),
      )}
      {toggle(
        'details',
        on.details && (
          <ul className="findings" role="status">
            {busy && !on.advice && <li className="soft">{t.busy}</li>}
            {details && details.tight.count > 0 && (
              <li className="warn">
                {fill(t.tight, { n: spotsIn(details.tight), volume: mm3(details.tight.volume) })} {details.tightTool && fill(t.tightTool, { tool: toolName(details.tightTool) })}
              </li>
            )}
            {details && details.hidden.count > 0 && <li className="warn">{fill(t.hidden, { n: spotsIn(details.hidden), volume: mm3(details.hidden.volume) })}</li>}
            {details && !details.tight.count && !details.hidden.count && <li className="soft">{t.noDetails}</li>}
          </ul>
        ),
      )}
      {toggle(
        'thin',
        <>
          <small>{t.notes.thin}</small>
          {!on.thin && <p className="warn">{t.thinOff}</p>}
        </>,
      )}
    </fieldset>
  );
}
