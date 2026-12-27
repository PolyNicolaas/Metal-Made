import { useEffect, useRef, useState, type CSSProperties } from 'react';
import settings from '../config/viewer.json';
import text from '../config/text.json';
import { createScene, type PartScene, type Shown } from './scene';

export function Viewer({ shown, onFile }: { shown: Shown | null; onFile: (file: File) => void }) {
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

  return (
    <div
      className={over ? 'viewer over' : 'viewer'}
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
      {shown?.plan && !failed && (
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
