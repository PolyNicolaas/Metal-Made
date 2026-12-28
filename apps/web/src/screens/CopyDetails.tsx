import { useState } from 'react';
import type { SettledJob } from '@metal-made/job';
import text from '../config/text.json';
import { jobDetails } from './job-details';

const t = text.plan.details;

/** Puts everything that someone needs to look into a problem on the clipboard. Nothing is sent anywhere. */
export function CopyDetails({ settled, messages }: { settled: SettledJob; messages: string[] }) {
  const [done, setDone] = useState<'copied' | 'by-hand' | null>(null);
  const details = jobDetails(settled, messages, { build: String(import.meta.env.VITE_BUILD), browser: navigator.userAgent });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(details);
      setDone('copied');
    } catch {
      setDone('by-hand');
    }
  };
  return (
    <div className="copy-details">
      <button type="button" onClick={() => void copy()}>
        {t.copy}
      </button>{' '}
      <small role="status">{done === 'copied' ? t.copied : done ? t.byHand : t.note}</small>
      {done === 'by-hand' && <textarea readOnly rows={8} aria-label={t.byHand} value={details} onFocus={(e) => e.target.select()} />}
    </div>
  );
}
