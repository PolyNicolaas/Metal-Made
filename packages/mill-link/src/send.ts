import type { LinkSettings } from '@metal-made/catalog';
import { MillError, type GcodeFile } from '@metal-made/connections';
import rules from './rules.json';
import type { Later, Session } from './session';
import { AUTOMATIC, errorOf, IDLE, TYPED } from './status';

type Commands = LinkSettings['sending'][number];
const EXISTS = 'occupied';

/** Uploads a file, loads it and reads it back. The mill must be idle, before and after the upload. */
export async function sendFile(session: Session, commands: Commands, chunk: number, { name, text }: GcodeFile, replace: boolean, onProgress: (share: number) => void, later: Later): Promise<void> {
  const wait = (ms: number) => new Promise<void>((done) => void later(done, ms));
  const mustBeIdle = async () => {
    if ((await session.get('interp_state')) !== IDLE) throw new MillError('busy');
  };
  await mustBeIdle();

  let path: unknown = null;
  for (let at = 0; at < text.length; at += chunk) {
    const last = at + chunk >= text.length;
    path = await session.put(commands.upload, name, text.slice(at, at + chunk), at === 0, last, replace);
    if (path === EXISTS) throw new MillError('exists');
    onProgress(Math.min(1, (at + chunk) / text.length));
  }
  if (typeof path !== 'string' || !path) throw new MillError('not-loaded');

  // someone at the mill may have pressed start during the upload
  await mustBeIdle();
  const before = errorOf(await session.get('error'))?.id;
  const newError = async () => {
    const now = errorOf(await session.get('error'));
    return now && now.id !== before ? now.text : '';
  };
  const change = async (item: string, value: unknown, ...command: [string, ...string[]]) => {
    await session.put(...command);
    for (let waited = 0; (await session.get(item)) !== value; waited += rules.settleStep) {
      if (waited >= rules.settleWithin) throw new MillError('not-loaded', await newError());
      await wait(rules.settleStep);
    }
  };
  // leaving and entering automatic mode makes the controller let go of an older file with this name
  await change('task_mode', TYPED, commands.mode, 'MODE_MDI');
  await change('task_mode', AUTOMATIC, commands.mode, 'MODE_AUTO');
  await change('file', path, commands.open, path);
  await wait(rules.errorsArriveWithin);
  const error = await newError();
  if (error) throw new MillError('not-loaded', error);

  let back = '';
  if ((await session.put(commands.size)) === text.length)
    for (let at = 0; at < text.length; at += chunk) back += String(await session.put(commands.readBack, at, chunk));
  if (back !== text) throw new MillError('not-the-same');
}
