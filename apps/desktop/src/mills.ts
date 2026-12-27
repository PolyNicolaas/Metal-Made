import { loadCatalog } from '@metal-made/catalog';
import { MillError, type MillLink } from '@metal-made/connections';
import { linkTo } from '@metal-made/mill-link';
import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { PROGRESS, SEND, STATUS, UNWATCH, WATCH } from './channels';
import { openSocket } from './socket';

const files = import.meta.glob<unknown>('../../../catalog/**/*.json', { eager: true, import: 'default' });

/** Another address for the mill, to try the app with a pretend one. */
const { MILL_HOST } = process.env;

/** Answers the page's questions about mills. `isOurs` tells our own page from anything else. */
export function serveMills(page: WebContents, isOurs: (event: IpcMainEvent | IpcMainInvokeEvent) => boolean) {
  const { mills } = loadCatalog(files);
  const links = new Map<string, MillLink>();
  for (const mill of mills) {
    const link = linkTo(
      mill,
      openSocket,
      (action, after) => {
        const timer = setTimeout(action, after);
        return () => clearTimeout(timer);
      },
      MILL_HOST ? [MILL_HOST] : undefined,
    );
    if (link) links.set(mill.id, link);
  }

  const watched = new Map<string, () => void>();
  const unwatch = (millId: string) => {
    watched.get(millId)?.();
    watched.delete(millId);
  };
  const tell = (channel: string, ...values: unknown[]) => {
    if (!page.isDestroyed()) page.send(channel, ...values);
  };
  ipcMain.on(WATCH, (event, millId: string) => {
    const link = links.get(millId);
    if (!link || !isOurs(event)) return;
    unwatch(millId);
    watched.set(
      millId,
      link.watch((status) => tell(STATUS, millId, status)),
    );
  });
  ipcMain.on(UNWATCH, (event, millId: string) => {
    if (isOurs(event)) unwatch(millId);
  });
  ipcMain.handle(SEND, async (event, millId: string, file: { name: unknown; text: unknown }, replace: unknown) => {
    const link = links.get(millId);
    if (!link || !isOurs(event)) throw new Error('not allowed');
    try {
      await link.send({ name: String(file.name), text: String(file.text) }, { replace: replace === true, onProgress: (share) => tell(PROGRESS, share) });
      return null;
    } catch (error) {
      if (error instanceof MillError) return { code: error.code, detail: error.detail };
      throw error;
    }
  });

  const stop = () => [...watched.keys()].forEach(unwatch);
  // a page that reloads or closes can no longer say that it stopped looking
  page.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => isMainFrame && !isSameDocument && stop());
  page.on('destroyed', () => {
    stop();
    ipcMain.removeAllListeners(WATCH);
    ipcMain.removeAllListeners(UNWATCH);
    ipcMain.removeHandler(SEND);
  });
}
