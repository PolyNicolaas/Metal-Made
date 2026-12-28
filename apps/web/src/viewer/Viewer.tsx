import { useEffect, useRef, useState, type CSSProperties } from 'react';
import settings from '../config/viewer.json';
import text from '../config/text.json';
import type { SimulatedJob } from '../job/plan-worker';
import { showSteady } from '../ui/format';
import type { Look } from './machine';
import { positionAt } from './replay';
import { createScene, type PartScene, type Shown } from './scene';

const LOOKS = Object.keys(text.viewer.views) as Look[];

const COLOURS = [...settings.axes.straight, ...settings.axes.turning];

interface Props {
  shown: Shown | null;
  /** A simulated job to show instead, and the moment in it. */
  job: SimulatedJob | null;
  time: number;
  onFile: (file: File) => void;
}

export function Viewer({ shown, job, time, onFile }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<PartScene | null>(null);
  const [failed, setFailed] = useState(false);
  const [over, setOver] = useState(false);
  const [look, setLook] = useState<Look>('mill');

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
  useEffect(() => scene?.show(shown), [scene, shown]);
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
      <div ref={host} className="canvas" role="img" aria-label={text.viewer.label} />
      {(failed || !shown) && <p>{failed ? text.viewer.failed : text.viewer.empty}</p>}
      {job && !failed && (
        <>
          <div className="looks" role="group" aria-label={text.viewer.from}>
            {LOOKS.map((id) => (
              <button key={id} type="button" aria-pressed={id === look} onClick={() => setLook(id)}>
                {text.viewer.views[id]}
              </button>
            ))}
          </div>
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
        </>
      )}
      {shown?.plan && !job && !failed && (
        <ul className="legend">
          {Object.entries(text.viewer.toolpath).map(([id, name]) => (
            <li key={id} style={{ '--colour': settings.colours[id as keyof typeof text.viewer.toolpath] } as CSSProperties}>
              {name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
