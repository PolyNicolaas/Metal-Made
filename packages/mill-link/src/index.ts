import type { Mill } from '@metal-made/catalog';
import { MillError, type MillLink, type MillStatus } from '@metal-made/connections';
import { checkFile } from './check-file';
import rules from './rules.json';
import { sendFile } from './send';
import { Session, type Later, type OpenSocket } from './session';
import { OFFLINE, readState, readTools } from './status';

export { millFileName } from './check-file';
export type { Later, OpenSocket, Socket } from './session';

/** A link to the server of a mill, or null when its catalog file has none. Nothing in this package makes the mill move. */
export function linkTo({ controller }: Pick<Mill, 'controller'>, openSocket: OpenSocket, later: Later, hosts?: string[]): MillLink | null {
  const { link, pages, fileExtension, maxFileSize } = controller;
  if (!link) return null;
  const places = hosts ?? pages.map((p) => p.url.replace(/^\w+:\/\/([^/:]+).*$/, '$1'));
  const watchers = new Set<(status: MillStatus) => void>();
  let status = OFFLINE;
  let session: Session | null = null;
  let opening: Promise<Session> | null = null;
  let sending = false;
  let stopTimer = () => {};

  const commandsFor = (version: string | null) => link.sending.find((s) => version?.startsWith(s.version));
  const tell = (next: MillStatus) => {
    status = next;
    for (const w of watchers) w(status);
  };
  const connect = (): Promise<Session> => {
    if (session && !session.closed) return Promise.resolve(session);
    return (opening ??= Session.open(places, link, openSocket, later)
      .then((s) => (session = s))
      .finally(() => (opening = null)));
  };
  const hangUp = () => {
    session?.end();
    session = null;
  };

  let run = 0; // a later watch() must not go on beside an older one
  const read = async (mine: number, turn = 0): Promise<void> => {
    let again = rules.readEvery;
    try {
      const fresh = !session || session.closed;
      const s = await connect();
      const known = fresh || status.version === null ? await s.get('current_version') : status.version;
      const version = typeof known === 'string' ? known.trim() : null;
      const state = await readState(s);
      // the list is long and only changes between cuts, so a mill that is cutting is left alone
      const readList = fresh || status.state === 'offline' || status.state === 'starting' || (state.state === 'idle' && turn % rules.roundsPerToolList === 0);
      const tools = readList ? await readTools(s) : status.tools;
      if (mine === run) tell({ ...state, version, canSend: commandsFor(version) !== undefined, tools });
    } catch (error) {
      const starting = error instanceof MillError && error.code === 'starting';
      if (!starting) hangUp();
      if (mine === run) tell({ ...OFFLINE, state: starting ? 'starting' : 'offline' });
      again = rules.tryAgainAfter;
    }
    if (mine === run && watchers.size) stopTimer = later(() => void read(mine, turn + 1), again);
  };

  return {
    watch(onStatus) {
      watchers.add(onStatus);
      onStatus(status);
      if (watchers.size === 1) void read(++run);
      return () => {
        watchers.delete(onStatus);
        if (watchers.size) return;
        run++;
        stopTimer();
        status = OFFLINE; // what was read may be old by the time someone looks again
        if (!sending) hangUp();
      };
    },
    async send(file, { replace = false, onProgress = () => {} } = {}) {
      if (sending) throw new MillError('busy');
      checkFile(file, link, fileExtension, maxFileSize.value);
      sending = true;
      try {
        const s = await connect();
        const version = await s.get('current_version');
        const commands = commandsFor(typeof version === 'string' ? version : null);
        if (!commands) throw new MillError('unknown-version', typeof version === 'string' ? version : '');
        await sendFile(s, commands, link.chunk.value, file, replace, onProgress, later);
      } finally {
        sending = false;
        if (!watchers.size) hangUp();
      }
    },
  };
}
