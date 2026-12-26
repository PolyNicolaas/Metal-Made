import type { Catalog } from '@metal-made/catalog';
import type { Connections } from '@metal-made/connections';
import { useEffect, useState } from 'react';
import app from './config/app.json';
import text from './config/text.json';
import { Workflow } from './screens/Workflow';
import { Workshop } from './screens/Workshop';

const MILL_KEY = 'mill';

type Props = { catalog: Catalog } & Pick<Connections, 'storage' | 'mill'>;

export function App({ catalog, storage, mill: millLink }: Props) {
  const [millId, setMillId] = useState<string | null>(null);
  useEffect(() => {
    // a browser that blocks storage still gets a working page
    storage.read(MILL_KEY).then(setMillId, () => {});
  }, [storage]);
  const mill = catalog.mills.find((m) => m.id === millId) ?? catalog.mills[0];

  return (
    <>
      <header>
        <strong>{app.name}</strong>
        <nav aria-label={text.stepsLabel}>
          <ol>
            {Object.entries(text.steps).map(([id, name]) => (
              <li key={id}>
                <a href={`#${id}`}>{name}</a>
              </li>
            ))}
          </ol>
        </nav>
      </header>
      <main>
        <Workflow hasMillLink={millLink !== null} />
        {mill && (
          <Workshop
            catalog={catalog}
            mill={mill}
            onMill={(id) => {
              setMillId(id);
              storage.write(MILL_KEY, id).catch(() => {});
            }}
          />
        )}
      </main>
      <footer>
        <a href={app.repository}>{text.source}</a>
      </footer>
    </>
  );
}
