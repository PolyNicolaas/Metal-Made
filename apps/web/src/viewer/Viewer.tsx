import type { Part } from '@metal-made/import';
import { useEffect, useRef, useState } from 'react';
import text from '../config/text.json';
import { createScene, type PartScene } from './scene';

export function Viewer({ part, onFile }: { part: Part | null; onFile: (file: File) => void }) {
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
  useEffect(() => scene?.show(part), [scene, part]);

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
      {(failed || !part) && <p>{failed ? text.viewer.failed : text.viewer.empty}</p>}
    </div>
  );
}
