import { useEffect, useRef, useState, type CSSProperties } from 'react';
import settings from '../config/viewer.json';
import text from '../config/text.json';
import type { SimulatedProgram } from '../job/plan-worker';
import { fill, showNumber, showSteady } from '../ui/format';
import type { Look } from './machine';
import { positionAt } from './replay';
import { createScene, type PartScene, type Shown } from './scene';

const LOOKS = Object.keys(text.viewer.views) as Look[];
type Mark = (typeof settings.difference)[number];
const [deepest, , , some, most] = settings.difference as [Mark, Mark, Mark, Mark, Mark];
/** How far a finger or mouse may move, in pixels, before it turns the view instead of choosing a face. */
const STILL = settings.still;
const DIFFERENCE = [
  ['deep', deepest],
  ['close', { at: 0, colour: settings.colours.part }],
  ['some', some],
  ['left', most],
  ['held', { at: 0, colour: settings.colours.blank }],
] as const;

const MARKS = ['tight', 'hidden'] as const;
const COLOURS = [...settings.axes.straight, ...settings.axes.turning];

interface Props {
  shown: Shown | null;
  /** A simulated job to show instead, and the moment in it. */
  job: SimulatedProgram | null;
  time: number;
  /** Whether the tool path shows before the person says so. */
  withPath: boolean;
  /** The person wants to see the end of the job. */
  onFinish: () => void;
  onFile: (file: File) => void;
  /** Lets the person choose a face, and says which way it will point. */
  pick: { way: string; onPick: (body: Float32Array, triangle: number) => void } | null;
}

export function Viewer({ shown, job, time, withPath, onFinish, onFile, pick }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<PartScene | null>(null);
  const [failed, setFailed] = useState(false);
  const [over, setOver] = useState(false);
  const [path, setPath] = useState(withPath);
  useEffect(() => setPath(withPath), [withPath]);
  const pressed = useRef<{ x: number; y: number } | null>(null);
  const [chosen, setChosen] = useState<Look>('mill');
  // the finished part belongs to the end, so any other moment shows the tool at work
  // and there is none yet when another program goes on with the blank
  const looks = job?.input.goesOn ? LOOKS.filter((id) => id !== 'finished') : LOOKS;
  const look = chosen === 'finished' && job && (job.input.goesOn || time < job.result.seconds) ? 'part' : chosen;
  const choose = (next: Look) => {
    setChosen(next);
    if (next === 'finished') onFinish();
  };

  useEffect(() => {
    let made: PartScene;
    try {
      made = createScene(host.current!);
    } catch (error) {
      console.error(error);
      setFailed(true);
      return;
    }
    setScene(made);
    return () => made.close();
  }, []);
  const picking = pick !== null;
  // on a phone the buttons are below the 3D view
  useEffect(() => void (picking && host.current?.scrollIntoView({ block: 'nearest' })), [picking]);
  useEffect(() => scene?.show(shown), [scene, shown]);
  useEffect(() => scene?.showPath(path), [scene, path]);
  useEffect(() => scene?.setJob(job), [scene, job]);
  useEffect(() => scene?.lookAt(look), [scene, look]);
  useEffect(() => scene?.playTo(time), [scene, job, time]);

  return (
    <div
      className={`viewer${over ? ' over' : ''}${shown || job ? '' : ' empty'}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const file = e.dataTransfer.files[0];
        if (file) onFile(file);
      }}
    >
      <div
        ref={host}
        className={pick ? 'canvas picking' : 'canvas'}
        role="img"
        aria-label={pick ? fill(text.viewer.choose, { way: pick.way }) : text.viewer.label}
        // a second finger means the person zooms
        onPointerDown={(e) => void (pressed.current = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY } : null)}
        onPointerUp={(e) => {
          const from = pressed.current;
          pressed.current = null;
          if (!pick || !from || Math.hypot(e.clientX - from.x, e.clientY - from.y) > STILL) return;
          const hit = scene?.faceAt(e.clientX, e.clientY);
          if (hit) pick.onPick(hit.body, hit.triangle);
        }}
      />
      {(failed || !shown) && <p>{failed ? text.viewer.failed : text.viewer.empty}</p>}
      {job && !failed && (
        <>
          <div className="looks" role="group" aria-label={text.viewer.from}>
            {looks.map((id) => (
              <button key={id} type="button" aria-pressed={id === look} onClick={() => choose(id)}>
                {text.viewer.views[id]}
              </button>
            ))}
          </div>
          {look === 'finished' ? (
            <ul className="legend spots">
              {DIFFERENCE.map(([id, { at, colour }]) => (
                <li key={id} style={{ '--colour': colour } as CSSProperties}>
                  {fill(text.viewer.difference[id], { mm: showNumber(at, 1) })}
                </li>
              ))}
            </ul>
          ) : (
            <dl className="axes" aria-label={text.viewer.position}>
              {positionAt(job, time).map(({ letter, value, turns, inside }, i) => (
                <div key={letter} className={inside ? '' : 'bad'} style={{ '--colour': COLOURS[i] } as CSSProperties}>
                  <dt>{letter}</dt>
                  <dd>
                    {showSteady(value, 1)}
                    {turns && text.units.deg}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </>
      )}
      {shown?.plan && !job && !failed && (
        <div className="looks">
          <button type="button" aria-pressed={path} onClick={() => setPath(!path)}>
            {text.viewer.path}
          </button>
        </div>
      )}
      {shown?.plan && !job && !failed && (
        <ul className="legend">
          {Object.entries(text.viewer.toolpath).filter(([id]) => path || id === 'stock').map(([id, name]) => (
            <li key={id} style={{ '--colour': settings.colours[id as keyof typeof text.viewer.toolpath] } as CSSProperties}>
              {name}
            </li>
          ))}
          {MARKS.filter((id) => shown.marks?.spots[id].points.length).map((id) => (
            <li key={id} className="spot" style={{ '--colour': settings.colours[id] } as CSSProperties}>
              {text.viewer.marks[id]}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
