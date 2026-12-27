import { MillError, type DesktopBridge, type MillLinks } from '@metal-made/connections';

/** The desktop app's way to mills. Null in a browser, which can't reach one. */
export function desktopMill(page: { desktop?: DesktopBridge } = window as object): MillLinks | null {
  const bridge = page.desktop;
  if (!bridge) return null;
  return (millId) => ({
    watch: (onStatus) => bridge.watchMill(millId, onStatus),
    async send(file, { replace = false, onProgress = () => {} } = {}) {
      const failed = await bridge.sendToMill(millId, file, replace, onProgress);
      if (failed) throw new MillError(failed.code, failed.detail);
    },
  });
}
