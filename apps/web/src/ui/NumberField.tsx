import type { Source, Unit } from '@metal-made/catalog';
import { isPast, mayStop, type Limit } from '@metal-made/job';
import { useId, useState, type ReactNode } from 'react';
import text from '../config/text.json';
import { fill, showNumber, unitLabel } from './format';
import { RangeBar } from './RangeBar';
import { readNumber } from './read-number';
import { TroubleButton, TroublePanel, type Setting } from './Trouble';

const DECIMALS = 3;

interface Props {
  /** For a field that a link elsewhere leads to. */
  id?: string;
  label: string;
  /** What the person entered. Null follows the suggestion. */
  value: number | null;
  suggested: number | null;
  unit: Unit | 'in';
  decimals?: number;
  /** How the value is kept, for one shown in another unit. */
  scale?: number;
  mayBeNegative?: boolean;
  min?: number;
  max?: number;
  whole?: boolean;
  note?: ReactNode;
  /** What to look out for with the value that is entered. */
  warning?: string | false | undefined;
  /** Measured on the machine rather than chosen, so a suggestion is only a guess. */
  measure?: boolean;
  /** Adds a button with what can go wrong and how this setting can help. */
  trouble?: { setting: Setting; source?: Source | null };
  /** Draws where the value stands between what is fine and what could go wrong. `now` is the value the app works with. */
  range?: { now: number; limit: Limit };
  /** When the person turns to this field. */
  onActive?: () => void;
  onChange: (value: number | null) => void;
}

export function NumberField({ id: given, label, value, suggested, unit, decimals = DECIMALS, scale = 1, mayBeNegative, min, max, whole, note, warning, measure, trouble, range, onActive, onChange }: Props) {
  const own = useId();
  const id = given ?? own;
  const shown = value === null ? '' : String(Number((value * scale).toFixed(decimals)));
  const [helping, setHelping] = useState(false);
  const [draft, setDraft] = useState<string | null>(null); // what is being typed, until it is a number
  const guess = suggested === null ? '' : showNumber(suggested * scale, decimals);
  const read = (raw: string) => {
    const n = readNumber(raw);
    return n !== null && (mayBeNegative || n > 0) && (min === undefined || n >= min) && (max === undefined || n <= max) && (!whole || Number.isInteger(n)) ? n : undefined;
  };
  const wrong = draft !== null && draft.trim() !== '' && read(draft) === undefined;
  const words = measure ? text.fields.measure : text.fields.choose;
  const state = wrong ? text.fields.wrong : suggested === null ? '' : value === null ? words.open : words.done;
  return (
    <div className="field" onFocus={onActive} onClick={onActive}>
      <span className="name">
        <label htmlFor={id}>{label}</label>
        {trouble && <TroubleButton label={label} open={helping} controls={`${id}-trouble`} onToggle={() => setHelping(!helping)} />}
      </span>
      <span className="entry">
        <input
          id={id}
          inputMode={mayBeNegative ? 'text' : 'decimal'} // a phone's number pad has no minus
          autoComplete="off"
          value={draft ?? shown}
          placeholder={guess.replaceAll(',', '')}
          aria-invalid={wrong || undefined}
          aria-describedby={`${id}-note`}
          onChange={(e) => {
            const raw = e.target.value;
            setDraft(raw);
            if (raw.trim() === '') return onChange(null);
            const n = read(raw);
            if (n !== undefined) onChange(n / scale);
          }}
          onBlur={() => !wrong && setDraft(null)}
        />
        {unitLabel(unit)}
      </span>
      {range && suggested !== null && <RangeBar {...range} suggested={suggested} min={min === undefined ? min : min / scale} max={max === undefined ? max : max / scale} unit={unitLabel(unit)} scale={scale} />}
      <small id={`${id}-note`}>
        {range && !wrong && !warning && !isPast(range.now, range.limit) && !mayStop(range.now, range.limit) && <span className="good">{text.plan.range.isFine} </span>}
        {range && suggested !== null && <i className="ring" />}
        <span className={wrong ? 'bad' : value === null && measure ? 'basis guess inline' : undefined}>
          {fill(state, { value: guess })}
        </span>
        {note && <> {note}</>}
        {!measure && suggested !== null && value !== null && (
          <button
            type="button"
            className="link"
            aria-label={`${text.fields.reset} ${label}`}
            onClick={() => {
              setDraft(null);
              onChange(null);
            }}
          >
            {text.fields.reset}
          </button>
        )}
        {warning && <strong className="warn">{warning}</strong>}
        {range && mayStop(range.now, range.limit) && <strong className="bad">{text.plan.range[range.limit.bad === 'above' ? 'stopsWarning' : 'bend']}</strong>}
      </small>
      {trouble && <TroublePanel id={`${id}-trouble`} open={helping} {...trouble} />}
    </div>
  );
}
