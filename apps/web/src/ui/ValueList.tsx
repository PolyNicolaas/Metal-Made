import { sourceOf, type Amount, type CatalogEntry, type Range } from '@metal-made/catalog';
import text from '../config/text.json';
import { showAmount, showRange } from './format';

export interface Row {
  label: string;
  value: Amount | Range | string;
}

/** Catalog values with where each one comes from. */
export function ValueList({ entry, rows }: { entry: CatalogEntry; rows: Row[] }) {
  return (
    <dl className="values">
      {rows.map(({ label, value }) => {
        const source = typeof value === 'string' ? null : sourceOf(entry, value);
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
