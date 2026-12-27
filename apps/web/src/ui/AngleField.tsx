import { useState } from 'react';

/** A small field for an angle the mill shows. */
export function AngleField({ label, value, disabled, onChange }: { label: string; value: number; disabled: boolean; onChange: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null); // what is being typed, until it is a number
  const read = (raw: string) => (raw.trim() === '' ? NaN : Number(raw.replace(',', '.')));
  return (
    <input
      inputMode="decimal"
      autoComplete="off"
      aria-label={label}
      disabled={disabled}
      value={draft ?? String(value)}
      aria-invalid={(draft !== null && !Number.isFinite(read(draft))) || undefined}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = read(e.target.value);
        if (Number.isFinite(n)) onChange(n);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}
