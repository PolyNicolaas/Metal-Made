import { useId, useState } from 'react';
import { TroubleButton, TroublePanel, type Setting } from './Trouble';

interface Props {
  label: string;
  checked: boolean;
  disabled?: boolean;
  /** Left out for a choice that doesn't change the cut. */
  setting?: Setting | undefined;
  onChange: (checked: boolean) => void;
}

/** A checkbox, with a button for what can go wrong and how it can help. */
export function TroubleToggle({ label, checked, disabled, setting, onChange }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <>
      <span className="name">
        <label className="check">
          <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
          {label}
        </label>
        {setting && <TroubleButton label={label} open={open} controls={id} onToggle={() => setOpen(!open)} />}
      </span>
      {setting && <TroublePanel id={id} open={open} setting={setting} />}
    </>
  );
}
