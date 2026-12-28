import { sourceOf, type Amount, type CatalogEntry, type Range } from '@metal-made/catalog';
import text from '../config/text.json';
import { showAmount, showRange } from './format';

export interface Row {
  label: string;
  value: Amount | Range | string;
  /** Where words come from. An amount says so itself. */
  from?: { from: string };
  /** The entry the value is from, when it isn't the one shown. */
  entry?: CatalogEntry;
}

/** Catalog values with where each one comes from. */
export function ValueList({ entry, rows }: { entry: CatalogEntry; rows: Row[] }) {
  return (
    <dl className="values">
      {rows.map(({ label, value, from, entry: other }) => {
        const sourced = typeof value === 'string' ? from : value;
        const source = sourced ? sourceOf(other ?? entry, sourced) : null;
        return (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {typeof value === 'string' ? value : 'min' in value ? showRange(value) : showAmount(value)}
              {source && (
                <small className={`basis ${source.basis}`}>
                  {text.basis[source.basis]}: {source.url ? <a href={source.url}>{source.title}</a> : source.title}
                </small>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
