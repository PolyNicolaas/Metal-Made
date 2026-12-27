import type { DesktopBridge, MillStatus } from '@metal-made/connections';
import { contextBridge, ipcRenderer } from 'electron';
import { PROGRESS, SEND, STATUS, UNWATCH, WATCH } from './channels';

/** All that the page can ask of the app. It gets no other way to the computer. */
const watchers = new Map<string, Set<(status: MillStatus) => void>>();
ipcRenderer.on(STATUS, (_, millId: string, status: MillStatus) => watchers.get(millId)?.forEach((w) => w(status)));

const bridge: DesktopBridge = {
  watchMill(millId, onStatus) {
    const own = watchers.get(millId) ?? new Set();
    watchers.set(millId, own);
    const watcher = (status: MillStatus) => onStatus(status);
    own.add(watcher);
    ipcRenderer.send(WATCH, millId); // also when it is watched already, which repeats the last status
    return () => {
      if (own.delete(watcher) && !own.size) ipcRenderer.send(UNWATCH, millId);
    };
  },
  async sendToMill(millId, file, replace, onProgress) {
    const listen = (_: unknown, share: number) => onProgress(share);
    ipcRenderer.on(PROGRESS, listen);
    try {
      return (await ipcRenderer.invoke(SEND, millId, { name: file.name, text: file.text }, replace)) as Awaited<ReturnType<DesktopBridge['sendToMill']>>;
    } finally {
      ipcRenderer.off(PROGRESS, listen);
    }
  },
};
contextBridge.exposeInMainWorld('desktop', bridge); // the web app looks for this name
