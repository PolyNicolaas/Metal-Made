import { MillError, type GcodeFile, type MillErrorCode, type MillLink, type MillStatus } from '@metal-made/connections';
import { useCallback, useEffect, useState } from 'react';

export type Sending = { state: 'no' } | { state: 'busy'; share: number } | { state: 'done'; file: GcodeFile } | { state: 'failed'; file: GcodeFile; code: MillErrorCode | null; detail: string };
const NOT: Sending = { state: 'no' };

/** The mill's state while someone looks at it, and sending a file to it. */
export function useMill(link: MillLink | null, wanted: boolean) {
  const [status, setStatus] = useState<MillStatus | null>(null);
  const [sending, setSending] = useState<Sending>(NOT);
  useEffect(() => {
    if (!link || !wanted) return setStatus(null);
    return link.watch(setStatus);
  }, [link, wanted]);
  useEffect(() => setSending(NOT), [link]);

  const send = useCallback(
    async (file: GcodeFile, replace: boolean) => {
      if (!link) return;
      setSending({ state: 'busy', share: 0 });
      try {
        await link.send(file, { replace, onProgress: (share) => setSending({ state: 'busy', share }) });
        setSending({ state: 'done', file });
      } catch (error) {
        const known = error instanceof MillError ? error : null;
        if (!known) console.error(error);
        setSending({ state: 'failed', file, code: known?.code ?? null, detail: known?.detail ?? '' });
      }
    },
    [link],
  );
  return { linked: link !== null, status, sending, send };
}
export type MillState = ReturnType<typeof useMill>;
