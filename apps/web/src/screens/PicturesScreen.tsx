import type { SettledJob } from '@metal-made/job';
import { zipSync } from 'fflate';
import { useEffect, useMemo, useState } from 'react';
import { CameraSource } from '../camera/CameraSource';
import type { CameraState } from '../camera/use-camera';
import type { CutPictures } from '../camera/use-cut-pictures';
import type { PartCheckState } from '../camera/use-part-check';
import settings from '../config/camera.json';
import text from '../config/text.json';
import { AngleField } from '../ui/AngleField';
import { fill, showNumber } from '../ui/format';
import { saveFile } from '../ui/save-file';
import { Steps } from '../ui/Steps';

const t = text.pictures;
const time = new Intl.DateTimeFormat('en', { hour: '2-digit', minute: '2-digit', hour12: false });
const SECONDS = 60;
const everyWords = (s: number) => (s < SECONDS ? fill(t.seconds, { n: String(s) }) : fill(t.minutes, { n: String(s / SECONDS) }));

/** Names that sort by time, in the person's own time. */
function fileName(takenAt: number, reason: string): string {
  const d = new Date(takenAt);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}-${takenAt % 1000}-${reason}.jpg`;
}

function Thumbnail({ picture, onShow }: { picture: CutPictures['pictures'][number]; onShow: () => void }) {
  const url = useMemo(() => URL.createObjectURL(new Blob([picture.jpeg], { type: 'image/jpeg' })), [picture]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const label = fill(t.picture, { time: time.format(picture.takenAt), reason: t.reasons[picture.reason] });
  return (
    <button type="button" onClick={onShow}>
      <img src={url} alt="" />
      {label}
    </button>
  );
}

function DuringCut({ camera, cut, onShow }: { camera: CameraState; cut: CutPictures; onShow: () => void }) {
  const { source, busy, still } = camera;
  const { pictures, running } = cut;
  const [sure, setSure] = useState(false);
  const last = pictures.at(-1);
  return (
    <section>
      <h2>{t.during}</h2>
      <p className="soft">{t.duringNote}</p>
      {source && (
        <>
          <label className="pick">
            {t.every}
            <select value={cut.every} onChange={(e) => cut.setEvery(Number(e.target.value))}>
              {settings.cut.every.map((s) => (
                <option key={s} value={s}>
                  {everyWords(s)}
                </option>
              ))}
            </select>
          </label>
          <div className="buttons">
            <button type="button" className={running ? undefined : 'main button'} disabled={busy} onClick={running ? cut.stop : cut.start}>
              {running ? t.stop : t.start}
            </button>
            <button type="button" disabled={busy} onClick={cut.takeNow}>
              {t.now}
            </button>
            {source.kind === 'camera' && still && (
              <button
                type="button"
                onClick={() => {
                  onShow();
                  camera.showLive();
                }}
              >
                {t.live}
              </button>
            )}
          </div>
        </>
      )}
      <div role="status">
        {running && <p>{t.running}</p>}
        {source && last?.bumped && <p className="bad">{t.bumped}</p>}
      </div>
      {!cut.kept && <p className="warn">{t.notKept}</p>}
      {pictures.length > 0 && (
        <>
          <p>
            {pictures.length === 1 ? t.one : fill(t.count, { n: String(pictures.length) })}{' '}
            {pictures.length > settings.cut.shown && fill(t.latest, { n: String(settings.cut.shown) })}
          </p>
          <div className="strip">
            {pictures
              .slice(-settings.cut.shown)
              .reverse()
              .map((p) => (
                <Thumbnail
                  key={p.takenAt}
                  picture={p}
                  onShow={() => {
                    onShow();
                    void cut.show(p);
                  }}
                />
              ))}
          </div>
          <div className="buttons">
            <button
              type="button"
              onClick={() => {
                const files = Object.fromEntries(pictures.map((p) => [fileName(p.takenAt, p.reason), p.jpeg]));
                saveFile(zipSync(files, { level: 0 }) as Uint8Array<ArrayBuffer>, settings.cut.file, 'application/zip'); // JPEG is packed already
              }}
            >
              {t.save}
            </button>
            <button
              type="button"
              onBlur={() => setSure(false)}
              onClick={() => {
                if (sure) cut.clear();
                setSure(!sure);
              }}
            >
              {sure ? t.sure : t.clear}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function FinishedPart({ camera, part, settled }: { camera: CameraState; part: PartCheckState; settled: SettledJob }) {
  const b = text.camera.blank;
  const { source, busy } = camera;
  const { shots } = part;
  const taken = shots.flatMap((s, i) => (s.taken ? [{ i, check: s.taken.check }] : []));
  const differ = taken.flatMap(({ i, check }) => (check.worst ? [{ i, worst: check.worst }] : []));
  if (settled.bar)
    return (
      <section>
        <h2>{t.part}</h2>
        <p>{text.setup.bar.noCamera}</p>
      </section>
    );
  if (!part.ready)
    return (
      <section>
        <h2>{t.part}</h2>
        <p>{camera.result ? t.needsPlan : <a href="#camera">{t.needsBlank}</a>}</p>
      </section>
    );
  return (
    <section>
      <h2>{t.part}</h2>
      <Steps steps={t.partSteps} />
      <div role="status">
        {part.bumped === 'yes' && <p className="bad">{t.bumped}</p>}
        {part.bumped === 'hidden' && <p className="bad">{t.hidden}</p>}
        {part.bumped === 'unknown' && <p className="warn">{b.noStill}</p>}
        {differ.map(({ i, worst: { by, on } }) => (
          <p key={i} className="bad">
            {fill(t.where, {
              n: String(i + 1),
              by: showNumber(by, 1),
              x: showNumber(on[0], 0),
              y: showNumber(on[1], 0),
              z: showNumber(on[2] + settled.measured.tableOffset, 0),
            })}
          </p>
        ))}
        {!busy && taken.some(({ check }) => check.clear) && !differ.length && <p className="good">{t.allSame}</p>}
      </div>
      {camera.practised && <p className="soft">{t.practice}</p>}
      <table className="shots">
        <thead>
          <tr>
            <td />
            {camera.mill.turning.map(({ letter }) => (
              <th key={letter} scope="col">
                {letter}
              </th>
            ))}
            <td />
          </tr>
        </thead>
        <tbody>
          {shots.map((s, i) => {
            const n = String(i + 1);
            const check = s.taken?.check;
            return (
              <tr key={i}>
                <th scope="row" aria-label={fill(b.picture, { n })}>
                  {n}
                </th>
                {camera.mill.turning.map(({ letter }, axis) => (
                  <td key={letter}>
                    <AngleField label={fill(b.angle, { axis: letter, n })} value={s.angles[axis]!} disabled={busy} onChange={(v) => part.setAngle(i, axis, v)} />
                  </td>
                ))}
                <td>
                  <span className="buttons">
                    <button type="button" disabled={busy || !source} onClick={() => part.take(i)}>
                      {check ? b.retake : b.take}
                    </button>
                    {check && (
                      <button type="button" aria-pressed={part.selected === i} onClick={() => part.show(i)}>
                        {b.show}
                      </button>
                    )}
                  </span>
                  {check && (
                    <small className={check.worst ? 'bad' : undefined}>
                      {check.worst ? fill(t.off, { n: showNumber(check.worst.by, 1) }) : check.clear ? t.same : t.unclear}
                    </small>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {source?.kind === 'practice' && (
        <button type="button" className="main button" disabled={busy} onClick={part.takeAll}>
          {t.practiseAll}
        </button>
      )}
      <p className="soft">{t.limits}</p>
    </section>
  );
}

interface Props {
  camera: CameraState;
  cut: CutPictures;
  part: PartCheckState;
  settled: SettledJob | null;
}

/** Pictures while the mill cuts, and of the part once it is done. */
export function PicturesScreen({ camera, cut, part, settled }: Props) {
  return (
    <>
      <p>
        <a className="back" href="#make">{t.back}</a>
      </p>
      <h1>{t.title}</h1>
      <CameraSource state={camera} />
      <DuringCut camera={camera} cut={cut} onShow={part.deselect} />
      {settled ? (
        <FinishedPart camera={camera} part={part} settled={settled} />
      ) : (
        <p>
          <a href="#part">{text.openFirst}</a>
        </p>
      )}
    </>
  );
}
