import { MM_PER_UNIT } from '@metal-made/import';
import { Fragment } from 'react';
import text from '../config/text.json';
import { fill, showNumber } from '../ui/format';

const t = text.part.confirm;
const MM_PER_INCH = MM_PER_UNIT.inch;
const MM3_PER_CM3 = 1000;
const SIDES = ['width', 'depth', 'height'] as const;

interface Props {
  /** As it was drawn, in mm: along X, Y and Z. */
  size: readonly [number, number, number];
  /** In cubic mm. */
  volume: number;
  confirmed: boolean;
  onConfirm: (confirmed: boolean) => void;
}

/** Asks whether the app opened what the person drew, because a wrong unit or a lost piece can look fine at a glance. */
export function Confirm({ size, volume, confirmed, onConfirm }: Props) {
  return (
    <section aria-label={t.title}>
      <h2>{t.title}</h2>
      <dl className="facts">
        {SIDES.map((side, i) => (
          <Fragment key={side}>
            <dt>{t[side]}</dt>
            <dd>
              {fill(t.length, { mm: showNumber(size[i]!, 2) })} <span className="soft">{fill(t.inches, { in: showNumber(size[i]! / MM_PER_INCH, 3) })}</span>
            </dd>
          </Fragment>
        ))}
        <dt>{t.volume}</dt>
        <dd>
          {fill(t.cubic, { cm3: showNumber(volume / MM3_PER_CM3, 3) })} <span className="soft">{fill(t.cubicInches, { in3: showNumber(volume / MM_PER_INCH ** 3, 4) })}</span>
        </dd>
      </dl>
      {!confirmed && <p>{t.how}</p>}
      <div className="buttons" role="status">
        {confirmed ? (
          <>
            <strong className="good">{t.done}</strong>
            <button type="button" className="link" onClick={() => onConfirm(false)}>
              {t.undo}
            </button>
          </>
        ) : (
          <button type="button" className="main button" onClick={() => onConfirm(true)}>
            {t.yes}
          </button>
        )}
      </div>
      {!confirmed && (
        <details>
          <summary>{t.no}</summary>
          <ul>
            {t.wrong.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
