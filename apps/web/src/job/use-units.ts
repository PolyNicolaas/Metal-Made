import type { Mill } from '@metal-made/catalog';
import type { Storage } from '@metal-made/connections';
import { MM_PER_UNIT } from '@metal-made/import';
import { useEffect, useMemo, useState } from 'react';
import preferred from '../config/job.json';
import { showNumber } from '../ui/format';

const KEY = 'units';
const MM_PER_INCH = MM_PER_UNIT.inch;
export type LengthUnit = 'mm' | 'in';
/** Where a number is read: from calipers, from the mill's papers or from its screen. Each can have its own unit. */
export type ReadFrom = 'calipers' | 'paper' | 'screen';
type Chosen = Partial<Record<ReadFrom, LengthUnit>>;

const isUnit = (u: unknown): u is LengthUnit => u === 'mm' || u === 'in';

/** Units only change how a number is entered and shown. The job always keeps millimetres. */
export function useUnits(storage: Storage, mill: Mill) {
  const [chosen, setChosen] = useState<Chosen>({});
  const key = `${KEY} ${mill.id}`;
  useEffect(() => {
    let wanted = true;
    setChosen({});
    storage
      .read(key)
      .then((text) => {
        const kept = JSON.parse(text ?? '{}') as Record<string, unknown>;
        if (wanted) setChosen(Object.fromEntries(Object.entries(kept).filter(([, u]) => isUnit(u))));
      })
      .catch(() => {}); // a browser that blocks storage still gets a working page
    return () => void (wanted = false);
  }, [storage, key]);

  return useMemo(() => {
    const usual: Record<ReadFrom, LengthUnit> = { calipers: preferred.calipers as LengthUnit, paper: mill.guide.tableOffset?.unit ?? 'mm', screen: mill.guide.shows };
    const unit = (from: ReadFrom) => chosen[from] ?? usual[from];
    return {
      unit,
      /** How a number in millimetres is entered and shown in this unit. */
      field: (from: ReadFrom) => (unit(from) === 'in' ? { unit: 'in' as const, scale: 1 / MM_PER_INCH, decimals: 4 } : { unit: 'mm' as const, scale: 1, decimals: 3 }),
      show: (mm: number, u: LengthUnit) => (u === 'in' ? `${showNumber(mm / MM_PER_INCH, 4)} in` : `${showNumber(mm, 2)} mm`),
      choose(from: ReadFrom, next: LengthUnit) {
        const all = { ...chosen, [from]: next };
        setChosen(all);
        storage.write(key, JSON.stringify(all)).catch(() => {});
      },
    };
  }, [chosen, mill, storage, key]);
}
export type Units = ReturnType<typeof useUnits>;
