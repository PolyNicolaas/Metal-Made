import type { Source } from '@metal-made/catalog';
import text from '../config/text.json';
import { fill } from './format';

const t = text.plan.trouble;
export type Setting = keyof typeof t.settings;
type Change = keyof typeof t.change;

interface ButtonProps {
  label: string;
  open: boolean;
  /** Id of the panel it opens. */
  controls: string;
  onToggle: () => void;
}

/** The wrench beside a setting. */
export const TroubleButton = ({ label, open, controls, onToggle }: ButtonProps) => (
  <button type="button" className="wrench" aria-label={fill(t.open, { setting: label })} title={t.title} aria-expanded={open} aria-controls={controls} onClick={onToggle}>
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z" />
    </svg>
  </button>
);

interface PanelProps {
  id: string;
  open: boolean;
  setting: Setting;
  /** Where the suggested value comes from. */
  source?: Source | null | undefined;
}

/** What can go wrong that this setting has a say in, and which way to change it. */
export const TroublePanel = ({ id, open, setting, source }: PanelProps) => (
  <div id={id} className="trouble" role="group" aria-label={t.title} hidden={!open}>
    <strong>{t.title}</strong>
    <dl>
      {t.settings[setting].map(({ see, change, how }) => (
        <div key={see}>
          <dt>{see}</dt>
          <dd>
            <b>{t.change[change as Change]}</b> {how}
          </dd>
        </div>
      ))}
    </dl>
    <p>{t.after}</p>
    {source !== undefined && (
      <p>
        {t.source} {source ? <>{text.basis[source.basis]}: {source.url ? <a href={source.url}>{source.title}</a> : source.title}</> : t.ownChoice}
      </p>
    )}
  </div>
);
