import { sheetsPdf } from '@metal-made/camera';
import settings from '../config/camera.json';
import text from '../config/text.json';
import { fill, showNumber } from '../ui/format';
import { saveFile } from '../ui/save-file';
import type { CameraState, Trouble } from './use-camera';

const t = text.camera;
const COUNTS_FROM_ZERO: Trouble['code'][] = ['card-unclear', 'angles-disagree']; // people count pictures from one
export const troubleWords = ({ code, value }: Trouble) => fill(t.troubles[code], { n: showNumber(COUNTS_FROM_ZERO.includes(code) ? value + 1 : value, 0) });

/** Connecting a camera or the pretend one, and what is wrong with it. `sheets` offers the sheets to print. */
export function CameraSource({ state, sheets }: { state: CameraState; sheets?: true }) {
  const { source, cameras, lens, trouble, busy } = state;
  const focus = source?.kind === 'camera' ? source.focus : null;
  const hasPictures = state.shots.some((s) => s.taken);
  return (
    <>
      {state.practised && <p className="warn">{t.practising}</p>}
      <div className="buttons">
        {source?.kind !== 'camera' && (
          <button type="button" className={source ? undefined : 'main button'} disabled={busy} onClick={() => state.connect()}>
            {hasPictures && !state.practised ? t.again : t.use}
          </button>
        )}
        {!source && (
          <button type="button" disabled={busy} onClick={state.practise}>
            {t.practise}
          </button>
        )}
        {sheets && !lens && (
          <button type="button" onClick={() => saveFile(sheetsPdf(), settings.sheetsFile, 'application/pdf')}>
            {t.sheets}
          </button>
        )}
      </div>
      {source?.kind === 'camera' && cameras.length > 1 && (
        <label className="pick">
          {t.choose}
          <select value={source.feed.id} disabled={busy} onChange={(e) => state.connect(e.target.value)}>
            {cameras.map((c, i) => (
              <option key={c.id} value={c.id}>
                {c.label || fill(t.unnamed, { n: String(i + 1) })}
              </option>
            ))}
          </select>
        </label>
      )}
      {focus && <p className={focus.held === false ? 'warn' : 'soft'}>{focus.held ? t.focus.held : focus.held === false ? t.focus.free : t.focus.unknown}</p>}
      {focus?.held && (
        <button type="button" disabled={busy} onClick={state.refocus}>
          {t.focus.again}
        </button>
      )}
      {trouble && (
        <p role="alert" className="bad">
          {troubleWords(trouble)}
        </p>
      )}
    </>
  );
}
