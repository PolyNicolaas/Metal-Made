import { recordCut, type SettledJob, type Went } from '@metal-made/job';
import { useState } from 'react';
import text from '../config/text.json';
import type { CutsState } from '../job/use-cuts';

const t = text.cuts;

/** Asks how the cut went, and keeps the answer with the settings of this job. */
export function RecordCut({ settled, part, cuts }: { settled: SettledJob; part: string; cuts: CutsState }) {
  const [went, setWent] = useState<Went | null>(null);
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState(false);
  return (
    <details className="record">
      <summary>{t.title}</summary>
      <p className="soft">{t.intro}</p>
      <div className="buttons" role="group" aria-label={t.title}>
        {(Object.keys(t.went) as Went[]).map((key) => (
          <button key={key} type="button" aria-pressed={went === key} onClick={() => (setWent(key), setSaved(false))}>
            {t.went[key]}
          </button>
        ))}
      </div>
      <label className="pick">
        {t.note}
        <textarea rows={3} value={note} placeholder={t.example} onChange={(e) => (setNote(e.target.value), setSaved(false))} />
      </label>
      <button
        type="button"
        disabled={!went}
        onClick={async () => {
          if (!(await cuts.add(recordCut(settled, { at: Date.now(), part, went: went!, note: note.trim() })))) return;
          setWent(null);
          setNote('');
          setSaved(true);
        }}
      >
        {t.save}
      </button>
      <p role="status">
        {cuts.failed && <span className="bad">{t.failed}</span>}
        {saved && !cuts.failed && (
          <>
            {t.saved} <a href="#materials">{text.materials.title}</a>
          </>
        )}
      </p>
    </details>
  );
}
