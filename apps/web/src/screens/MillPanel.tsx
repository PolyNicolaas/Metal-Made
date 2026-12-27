import type { SettledJob } from '@metal-made/job';
import settings from '../config/job.json';
import text from '../config/text.json';
import type { MillState } from '../job/use-mill';
import { fill, showNumber } from '../ui/format';

const t = text.make.mill;
const AXES = ['x', 'y', 'z', 'a', 'b'] as const;

interface Props {
  mill: MillState;
  settled: SettledJob;
  /** The file to send. Null while it may not be sent. */
  file: { name: string; text: string } | null;
}

/** The mill at the other end of the cable: what it is doing, and sending it the gcode. */
export function MillPanel({ mill: { status, sending, send }, settled, file }: Props) {
  if (!status) return null;
  const { guessed } = settled.asked; // a loaded file is one press from cutting, so guesses never get that far
  const connected = status.state !== 'offline' && status.state !== 'starting';
  const busy = sending.state === 'busy';
  const about = sending.state === 'done' || sending.state === 'failed' ? sending : null;
  const current = about && file && about.file.text === file.text && about.file.name === file.name ? about : null;
  // the mill uses its own list, so a number that differs from the job's would cut at another depth
  const wrong = connected
    ? settled.tools.flatMap(({ number, measured: { offset } }) => {
        const own = status.tools.find((o) => o.number === number);
        if (own && Math.abs(own.offset - offset) <= settings.offsetAgrees) return [];
        return fill(own ? t.offsetDiffers : t.offsetMissing, { number: String(number), mill: showNumber(own?.offset ?? 0, 2), job: showNumber(offset, 2) });
      })
    : [];
  return (
    <section>
      <h2>{t.title}</h2>
      <div role="status">
        <p>
          <strong className={status.state === 'idle' ? 'good' : status.state === 'emergency-stop' ? 'bad' : undefined}>{t.states[status.state]}</strong>
          {connected && status.homed === false && ` ${t.notHomed}`}
        </p>
        {status.state === 'offline' && <p className="soft">{t.offline}</p>}
      </div>
      {connected && (
        <>
          <dl className="readout">
            {status.position &&
              AXES.map((axis) => (
                <div key={axis}>
                  <dt>{axis.toUpperCase()}</dt>
                  <dd>{showNumber(status.position![axis], 2)}</dd>
                </div>
              ))}
          </dl>
          {status.file && <p>{fill(status.state === 'idle' || !status.line ? t.loaded : t.at, { file: status.file, line: String(status.line) })}</p>}
          {status.message && <p className="warn">{fill(t.says, { message: status.message })}</p>}
          {wrong.map((w) => (
            <p key={w} className="warn">
              {w}
            </p>
          ))}
          {!status.canSend && <p className="soft">{status.version ? fill(t.unknownVersion, { version: status.version }) : t.noVersion}</p>}
        </>
      )}
      {guessed > 0 && <p className="soft">{fill(t.guesses, { n: String(guessed) })}</p>}
      <button type="button" disabled={!file || guessed > 0 || !connected || !status.canSend || status.state !== 'idle' || busy} onClick={() => void send(file!, false)}>
        {busy ? fill(t.sending, { n: showNumber(sending.share * 100, 0) }) : t.send}
      </button>
      <div role="status">
        {current?.state === 'done' && <p className="good">{fill(t.sent, { file: current.file.name })}</p>}
        {current?.state === 'failed' && (
          <p className="bad">
            {current.code ? fill(t.errors[current.code], { detail: current.detail, file: current.file.name }) : t.failed}{' '}
            {current.code === 'exists' && (
              <button type="button" className="link" onClick={() => void send(current.file, true)}>
                {t.replace}
              </button>
            )}
          </p>
        )}
      </div>
    </section>
  );
}
