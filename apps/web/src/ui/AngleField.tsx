import { useState } from 'react';
import { readNumber } from './read-number';

/** A small field for an angle the mill shows. */
export function AngleField({ label, value, disabled, onChange }: { label: string; value: number; disabled: boolean; onChange: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null); // what is being typed, until it is a number
  return (
    <input
      inputMode="text" // a phone's number pad has no minus
      autoComplete="off"
      aria-label={label}
      disabled={disabled}
      value={draft ?? String(value)}
      aria-invalid={(draft !== null && readNumber(draft) === null) || undefined}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = readNumber(e.target.value);
        if (n !== null) onChange(n);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}
