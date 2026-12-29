import { reachOf, withinReach, withinReachAsLaid } from '@metal-made/advice';
import type { Mill } from '@metal-made/catalog';
import { useMemo } from 'react';
import { boxOf, sizeOf, volumeOf, type LengthUnit } from '@metal-made/import';
import text from '../config/text.json';
import type { AdviceState } from '../job/use-advice';
import type { JobState } from '../job/use-job';
import type { PartState } from '../part/use-part';
import { fill, showNumber } from '../ui/format';
import { Confirm } from './Confirm';
import { isAsDrawn, Lie, type Way } from './Lie';
import { LieOffer } from './LieOffer';

const t = text.part;
const showSize = (size: readonly number[]) => fill(t.size, { size: size.map((v) => showNumber(v, 1)).join(' × ') });

interface Props {
  state: PartState;
  mill: Mill;
  job: JobState;
  advice: AdviceState;
  picking: { way: Way | null; choose: (way: Way | null) => void };
}

export function PartScreen({ state, mill, job, advice, picking }: Props) {
  const { part, fileName } = state;
  const size = job.settled?.partSize;
  const drawn = useMemo(() => part && sizeOf(boxOf(part)), [part]);
  const volume = useMemo(() => (part ? volumeOf(part) : 0), [part]);
  return (
    <>
      <h1>{text.steps.part}</h1>
      <div className="buttons">
        <label className={part ? 'button' : 'button main'}>
          {part ? t.openAnother : t.open}
          <input
            type="file" // without a list of types, because iPhones then gray out the ones they don't know
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) state.openFile(file);
              e.target.value = ''; // so the same file can be opened again after a change
            }}
          />
        </label>
        <button type="button" onClick={state.openSample}>
          {t.sample}
        </button>
      </div>
      {!part && (
        <p className="soft">
          {t.formats} <span className="mouse-only">{t.drop}</span>
        </p>
      )}
      <div role="status">
        {state.busy && <p>{t.busy}</p>}
        {state.problem && <p className="bad">{state.problem}</p>}
      </div>
      {part && drawn && size && (
        <>
          <dl className="facts">
            <dt>{t.file}</dt>
            <dd>{fileName}</dd>
            {!isAsDrawn(job.job.turned) && (
              <>
                <dt>{t.sizeAsLaid}</dt>
                <dd>{showSize(size)}</dd>
              </>
            )}
            {part.bodies.length > 1 && (
              <>
                <dt>{t.bodies}</dt>
                <dd>{part.bodies.length}</dd>
              </>
            )}
          </dl>
          {!part.unitsKnown && (
            <label className="pick">
              {t.unit}
              <select value={state.unit} onChange={(e) => {
                  state.setUnit(e.target.value as LengthUnit);
                  job.change((j) => ({ ...j, confirmed: false })); // another unit makes it another size
                }}>
                {Object.entries(t.units).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
              <small>{t.unitNote}</small>
            </label>
          )}
          <Confirm size={drawn} volume={volume} confirmed={job.job.confirmed} onConfirm={(confirmed) => job.change((j) => ({ ...j, confirmed }))} />
          <h2>{t.fitTitle}</h2>
          {withinReachAsLaid(size, mill) ? (
            <p>
              <strong className="good">{t.fits}</strong> {t.fitsNote}
            </p>
          ) : withinReach(size, mill) ? (
            <p>
              <strong className="bad">{t.tooBigThisWay}</strong> {fill(t.tooBigThisWayNote, { mill: mill.name, size: showSize(reachOf(mill)) })}
            </p>
          ) : (
            <p>
              <strong className="bad">{t.tooBig}</strong> {fill(t.tooBigNote, { mill: mill.name, size: showSize(reachOf(mill)) })}
            </p>
          )}
          <h2>{text.plan.lie}</h2>
          {job.job.improve.advice && (
            <div role="status">
              {advice.busy && <p className="soft">{text.plan.lieOffer.busy}</p>}
              {advice.advice && !advice.advice.lie && <p className="soft">{text.plan.lieOffer.none}</p>}
              {advice.advice?.lie && <LieOffer lie={advice.advice.lie} change={job.change} />}
            </div>
          )}
          <Lie state={job} picking={picking} />
        </>
      )}
    </>
  );
}
