import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { readCatalog } from './catalog';
import app from './config/app.json';
import camera from './config/camera.json';
import text from './config/text.json';
import { browserCamera } from './connections/browser-camera';
import { browserPart } from './connections/browser-part';
import { browserPictures } from './connections/browser-pictures';
import { browserStorage } from './connections/browser-storage';
import './style.css';

const pictures = browserPictures(app.id);
const root = createRoot(document.getElementById('root')!);
try {
  root.render(
    <StrictMode>
      <App
        catalog={readCatalog()}
        storage={browserStorage(app.id)}
        part={browserPart(app.id)}
        camera={browserCamera({ ...camera, picture: camera.picture as [number, number] })}
        pictures={pictures}
        mill={null}
      />
    </StrictMode>,
  );
} catch (error) {
  root.render(
    <main>
      <h1>{text.failed}</h1>
      <pre>{String(error)}</pre>
    </main>,
  );
}
