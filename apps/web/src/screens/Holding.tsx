import type { Catalog } from '@metal-made/catalog';
import { enterMeasured, heldIn, type SettledJob } from '@metal-made/job';
import text from '../config/text.json';
import type { JobState } from '../job/use-job';
import { fill, showNumber } from '../ui/format';
import { goTo } from '../ui/go-to';
import { NumberField } from '../ui/NumberField';
import { placeId } from './plan-words';

const t = text.plan.holding;

interface Props {
  state: JobState;
  settled: SettledJob;
  catalog: Catalog;
}

/** What the part is cut from: a block in the vise, or a round bar in a fixture that this mill can take. */
export function Holding({ state: { job, change }, settled, catalog }: Props) {
  const { mill, bar, measured, suggested } = settled;
  const fixtures = catalog.fixtures.filter((f) => mill.fixtures.includes(f.id));
  if (!fixtures.length) return null;
  const now = bar?.fixture.id ?? null;
  const choices = [{ id: null, name: t.block }, ...fixtures.map((f) => ({ id: f.id, name: fill(t.bar, { fixture: f.name }) }))];
  return (
    <fieldset className="holding" id={placeId('holding')} tabIndex={-1}>
      <legend>{t.title}</legend>
      {choices.map(({ id, name }) => (
        <label key={id} className="check">
          <input type="radio" name="holding" checked={now === id} onChange={() => change((j) => heldIn(j, id))} />
          {name}
        </label>
      ))}
      {Object.values(job.measured).some((v) => v !== null) && <p className="soft">{t.again}</p>}
      {bar && (
        <>
          <NumberField
            label={t.diameter}
            value={job.measured.stockX}
            suggested={suggested.measured.stockX}
            unit="mm"
            measure
            note={fill(t.between, { min: showNumber(bar.fixture.bar.min, 1), max: showNumber(bar.fixture.bar.max, 1) })}
            onChange={(v) => change((j) => enterMeasured(j, mill, 'stockX', v))}
          />
          {bar.collet === null ? (
            <p className="warn">{fill(t.noCollet, { sizes: bar.fixture.collets.sizes.map((s) => showNumber(s, 2)).join(', '), closes: showNumber(bar.fixture.collets.closes.value, 1) })}</p>
          ) : (
            <p>{fill(t.collet, { n: showNumber(bar.collet, 2) })}</p>
          )}
          <p className="soft">{fill(t.needs, { least: showNumber(Math.ceil(bar.least * 10) / 10, 1), length: showNumber(suggested.measured.stockZ, 1), out: showNumber(measured.stockTop - measured.jawTop, 1) })}</p>
        </>
      )}
    </fieldset>
  );
}

/** The choice in one line, for a screen that only has to say it. */
export const HoldingNow = ({ settled: { bar } }: Pick<Props, 'settled'>) => (
  <p>
    {t.now} {bar ? fill(t.bar, { fixture: bar.fixture.name }) : t.block}.{' '}
    <button type="button" className="link" onClick={() => goTo('plan', placeId('holding'))}>
      {t.change}
    </button>
  </p>
);
