import { boardLine, isLineLikely, sheetPictures, type Comparison } from '@metal-made/camera';
import type { SettledJob } from '@metal-made/job';
import { useEffect, useRef, useState } from 'react';
import { comparisonsOf, namesOf } from '../camera/compare';
import { CameraSource, troubleWords } from '../camera/CameraSource';
import type { CameraState } from '../camera/use-camera';
import text from '../config/text.json';
import { AngleField } from '../ui/AngleField';
import { fill, showNumber, unitLabel } from '../ui/format';
import { NumberField } from '../ui/NumberField';
import { Steps } from '../ui/Steps';

const t = text.camera;
/** Brings news into view, because the buttons that lead to it can be far down the panel. */
function useReveal(news: unknown) {
  const place = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (news) place.current?.scrollIntoView({ block: 'start' });
  }, [news]);
  return place;
}
function Lens({ state }: { state: CameraState }) {
  const { source, lens, lines, setLines, sheet, sheetView, busy } = state;
  const l = t.lens;
  const ready = lines.every((v) => v !== null && isLineLikely(v));
  if (lens)
    return (
      <section>
        <h2>{l.title}</h2>
        <p>{fill(l.done, { miss: showNumber(lens.miss, 2) })}</p>
        {source && (
          <button type="button" disabled={busy} onClick={state.calibrateAgain}>
            {l.redo}
          </button>
        )}
      </section>
    );
  if (!source) return null;
  const watching = sheetView !== null && source.kind === 'camera';
  return (
    <section>
      <h2>{l.title}</h2>
      <p className="soft">{l.once}</p>
      <Steps steps={l.steps} />
      {source.kind === 'camera' &&
        ([l.across, l.down] as const).map((label, i) => (
          <NumberField
            key={label}
            label={label}
            value={lines[i]!}
            suggested={boardLine}
            unit="mm"
            measure
            onChange={(v) => setLines(i === 0 ? [v, lines[1]] : [lines[0], v])}
          />
        ))}
      {lines.every((v) => v !== null) && !ready && <p className="warn">{troubleWords({ code: 'lines-wrong', value: boardLine })}</p>}
      <div role="status">
        <p>{fill(l.progress, { n: String(sheet.length), all: String(sheetPictures) })}</p>
        <progress max={sheetPictures} value={sheet.length} aria-label={l.title} />
        <p>{sheet.length >= sheetPictures ? l.working : watching ? l.views[sheetView.view] : ''}</p>
      </div>
      {source.kind === 'practice' ? (
        <button type="button" className="main button" disabled={busy} onClick={state.practiseSheet}>
          {l.practise}
        </button>
      ) : watching ? (
        <button type="button" onClick={state.stopSheet}>
          {l.stop}
        </button>
      ) : (
        <button type="button" className="main button" disabled={busy || !ready} onClick={state.watchSheet}>
          {l.start}
        </button>
      )}
    </section>
  );
}

function Results({ list, tableOffset }: { list: Comparison[]; tableOffset: number }) {
  const b = t.blank;
  const [differs, unsure] = (['differs', 'unsure'] as const).map((v) => list.filter((c) => c.verdict === v)) as [Comparison[], Comparison[]];
  const show = (c: Comparison, value: number) => {
    // people measure heights from the table, the maths from the centre of rotation
    const shown = c.value === 'top' ? value + tableOffset : value;
    return showNumber(Math.abs(shown) < 0.05 ? 0 : shown, 1) + (c.value === 'twist' ? unitLabel('deg') : '');
  };
  return (
    <>
      <div role="status">
        {differs.length > 0 && <p className="bad">{fill(b.differs, { names: namesOf(differs) })}</p>}
        {unsure.length > 0 && <p className="warn">{fill(b.unsure, { names: namesOf(unsure) })}</p>}
        {!differs.length && !unsure.length && <p className="good">{b.agrees}</p>}
      </div>
      <table>
        <thead>
          <tr>
            {Object.entries(b.columns).map(([key, name]) => (
              <th key={key} scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {list.map((c) => (
            <tr key={c.value}>
              <th scope="row">{b.values[c.value]}</th>
              <td>{show(c, c.hand)}</td>
              <td>
                {show(c, c.camera)} <small>{fill(b.within, { n: showNumber(c.error, 1) })}</small>
              </td>
              <td className={{ agrees: 'good', differs: 'bad', unsure: 'warn' }[c.verdict]}>{showNumber(Math.abs(c.difference), 1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

const COMPARED = ['stockX', 'stockY', 'stockTop', 'centreX', 'centreY', 'jawTop', 'tableOffset'] as const;

function Blank({ state, settled }: { state: CameraState; settled: SettledJob }) {
  const { source, shots, busy, result, practised, still } = state;
  const b = t.blank;
  const spin = { axis: state.mill.turning.at(-1)?.letter ?? '' }; // turns the table round
  const [start, setStart] = useState<number>(0);
  const list = comparisonsOf(state, settled);
  const taken = shots.filter((s) => s.taken);
  const noStill = source?.kind === 'camera' && taken.length > 0 && !state.stillSeen;
  if (!state.mill.cameraAngles) return <p className="warn">{b.noAngles}</p>;
  return (
    <section>
      <h2>{b.title}</h2>
      {list ? (
        <>
          <Results list={list} tableOffset={settled.measured.tableOffset} />
          {practised && <p className="soft">{b.practice}</p>}
          {!practised && COMPARED.some((k) => settled.guesses.includes(k)) && <p className="warn">{b.guesses}</p>}
          <p className="soft">
            {b.keep} {b.directions} {b.drag}
          </p>
        </>
      ) : result ? (
        <p role="status" className="warn">
          {b.unclear}
        </p>
      ) : (
        <Steps steps={b.steps.map((s) => fill(s, spin))} />
      )}
      {!list && source?.kind === 'camera' && (
        <label className="angle">
          {fill(b.startAngle, spin)}
          <AngleField
            label={fill(b.startAngle, spin)}
            value={start}
            disabled={busy}
            onChange={(v) => {
              setStart(v);
              state.startAt(v);
            }}
          />
        </label>
      )}
      <table className="shots">
        <thead>
          <tr>
            <td />
            {state.mill.turning.map(({ letter }) => (
              <th key={letter} scope="col">
                {letter}
              </th>
            ))}
            <td />
          </tr>
        </thead>
        <tbody>
          {shots.map((s, i) => {
            const n = String(i + 1);
            return (
              <tr key={i}>
                <th scope="row" aria-label={fill(b.picture, { n })}>
                  {n}
                </th>
                {state.mill.turning.map(({ letter }, axis) => (
                  <td key={letter}>
                    <AngleField label={fill(b.angle, { axis: letter, n })} value={s.angles[axis]!} disabled={busy} onChange={(v) => state.setAngle(i, axis, v)} />
                  </td>
                ))}
                <td>
                  <span className="buttons">
                    <button type="button" disabled={busy || !source} onClick={() => state.takeShot(i)}>
                      {s.taken ? b.retake : b.take}
                    </button>
                    {s.taken && (
                      <button type="button" aria-pressed={state.selected === i} onClick={() => state.show(i)}>
                        {b.show}
                      </button>
                    )}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {noStill && <p className="warn">{b.noStill}</p>}
      <p role="status">{busy && b.working}</p>
      <div className="buttons">
        {source?.kind === 'practice' && (
          <button type="button" className={taken.length ? undefined : 'main button'} disabled={busy} onClick={state.practiseShots}>
            {b.practise}
          </button>
        )}
        {taken.length > 0 && !list && (
          <button type="button" className="main button" disabled={busy} onClick={state.measure}>
            {b.measure}
          </button>
        )}
        {source?.kind === 'camera' && still && (
          <button type="button" disabled={busy} onClick={state.showLive}>
            {b.live}
          </button>
        )}
        {taken.length > 0 && (
          <button type="button" disabled={busy} onClick={state.forgetBlank}>
            {b.clear}
          </button>
        )}
      </div>
    </section>
  );
}

/** Checks the blank with a camera. It only ever asks to measure again, and never changes a number itself. */
export function CameraScreen({ state, settled }: { state: CameraState; settled: SettledJob | null }) {
  const { source, lens, trouble } = state;
  const hasPictures = state.shots.some((s) => s.taken);
  const top = useReveal(trouble ?? state.result);
  return (
    <>
      <p>
        <a className="back" href="#setup">{t.back}</a>
      </p>
      <h1 ref={top}>{t.title}</h1>
      {!settled ? (
        <p>
          <a href="#part">{t.needsPart}</a>
        </p>
      ) : settled.bar ? (
        <p className="warn">{text.setup.bar.noCamera}</p>
      ) : (
        <>
          {!source && !hasPictures && (
            <>
              <p>{t.intro}</p>
              <p className="soft">{t.tested}</p>
            </>
          )}
          <CameraSource state={state} sheets />
          {!source && !hasPictures && (
            <section>
              <h2>{t.placing}</h2>
              <Steps steps={t.placingSteps} />
            </section>
          )}
          {(source || hasPictures) && lens && <Blank state={state} settled={settled} />}
          {(source || hasPictures) && <Lens state={state} />}
        </>
      )}
    </>
  );
}
