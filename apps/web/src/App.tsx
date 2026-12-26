import type { Catalog } from '@metal-made/catalog';
import type { Connections } from '@metal-made/connections';
import { useEffect, useState } from 'react';
import app from './config/app.json';
import text from './config/text.json';
import { usePart } from './part/use-part';
import { PartScreen } from './screens/PartScreen';
import { StepScreen } from './screens/StepScreen';
import { Workshop } from './screens/Workshop';
import { usePlace } from './use-place';
import { Viewer } from './viewer/Viewer';
import { workflow } from './workflow';

const MILL_KEY = 'mill';
const WORKSHOP = 'workshop';
const steps = workflow.map((w) => w.step);
const places = [...steps, WORKSHOP] as const;

type Props = { catalog: Catalog } & Pick<Connections, 'storage' | 'mill'>;

export function App({ catalog, storage, mill: millLink }: Props) {
  const place = usePlace(places, 'part');
  const part = usePart();
  const [millId, setMillId] = useState<string | null>(null);
  useEffect(() => {
    // a browser that blocks storage still gets a working page
    storage.read(MILL_KEY).then(setMillId, () => {});
  }, [storage]);
  const mill = catalog.mills.find((m) => m.id === millId) ?? catalog.mills[0]!;

  const link = (id: string, name: string) => (
    <a href={`#${id}`} aria-current={place === id ? 'page' : undefined}>
      {name}
    </a>
  );
  return (
    <div className="app">
      <header>
        <strong>{app.name}</strong>
        <nav aria-label={text.stepsLabel}>
          <ol>
            {steps.map((id) => (
              <li key={id}>{link(id, text.steps[id])}</li>
            ))}
          </ol>
        </nav>
        {link(WORKSHOP, text.workshop.title)}
      </header>
      {place === WORKSHOP ? (
        <main className="page">
          <Workshop
            catalog={catalog}
            mill={mill}
            onMill={(id) => {
              setMillId(id);
              storage.write(MILL_KEY, id).catch(() => {});
            }}
          />
          <p>
            <a href={app.repository}>{text.source}</a> · <a href={app.licences}>{text.licences}</a>
          </p>
        </main>
      ) : (
        <main className="job">
          <Viewer part={part.part} onFile={part.openFile} />
          <section className="panel">
            {place === 'part' ? (
              <PartScreen state={part} mill={mill} />
            ) : (
              <>
                <h1>{text.steps[place]}</h1>
                <p className="soft">{text.workflow.notes[place]}</p>
              </>
            )}
            <StepScreen step={place} hasMillLink={millLink !== null} />
          </section>
        </main>
      )}
    </div>
  );
}
