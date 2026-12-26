import type { Catalog } from '@metal-made/catalog';
import type { Storage } from '@metal-made/connections';
import { useEffect, useState } from 'react';
import app from './config/app.json';
import text from './config/text.json';
import { Workshop } from './screens/Workshop';

const MILL_KEY = 'mill';

export function App({ catalog, storage }: { catalog: Catalog; storage: Storage }) {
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
                {name} <small>{text.notBuilt}</small>
              </li>
            ))}
          </ol>
        </nav>
      </header>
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
      <footer>
        <a href={app.repository}>{text.source}</a>
      </footer>
    </>
  );
}
