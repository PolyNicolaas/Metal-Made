import { useEffect, useRef, useState, type CSSProperties } from 'react';
import settings from '../config/viewer.json';
import text from '../config/text.json';
import type { SimulatedJob } from '../job/plan-worker';
import { createScene, type PartScene, type Shown } from './scene';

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
