import type { PartStore } from '@metal-made/connections';
import { ImportError, importPart, inUnit, type LengthUnit, type Part } from '@metal-made/import';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import settings from '../config/import.json';
import text from '../config/text.json';
import { fill, showNumber } from '../ui/format';
import { stepReader } from './step-reader';

const FIRST_UNIT: LengthUnit = 'millimeter';
interface Opened {
  fileName: string;
  bytes: Uint8Array;
  part: Part;
}

/** The part being worked on, and everything needed to open another one. The last one comes back after a reload. */
export function usePart(store: PartStore, onOpened: () => void) {
  const [file, setFile] = useState<Opened | null>(null);
  const [unit, setUnit] = useState<LengthUnit>(FIRST_UNIT);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(true); // until it is known whether a part was kept
  const latest = useRef(0);

  const load = useCallback(async (fileName: string, bytes: Uint8Array): Promise<Opened> => {
    // the reader may take the bytes along to a worker, so it gets a copy
    return { fileName, bytes, part: await importPart(fileName, bytes.slice(), { stepReader, maxTriangles: settings.maxTriangles }) };
  }, []);
  const keep = useCallback(({ fileName, bytes }: Opened, unit: LengthUnit) => void store.write({ name: fileName, bytes, unit }).catch(() => {}), [store]);

  useEffect(() => {
    const turn = ++latest.current;
    const restore = async () => {
      const kept = await store.read();
      const opened = kept && (await load(kept.name, kept.bytes));
      if (turn !== latest.current || !opened) return;
      setFile(opened);
      if (kept.unit in text.part.units) setUnit(kept.unit as LengthUnit);
    };
    // a file that no longer opens is as good as none
    void restore()
      .catch(() => {})
      .finally(() => turn === latest.current && setBusy(false));
  }, [store, load]);

  const open = useCallback(
    async (fileName: string, read: () => Promise<ArrayBuffer>) => {
      const turn = ++latest.current; // a newer file wins over one that is still loading
      setBusy(true);
      setProblem(null);
      try {
        const opened = await load(fileName, new Uint8Array(await read()));
        if (turn !== latest.current) return;
        setFile(opened);
        setUnit(FIRST_UNIT);
        keep(opened, FIRST_UNIT);
        onOpened();
      } catch (error) {
        if (turn !== latest.current) return;
        if (!(error instanceof ImportError)) console.error(error);
        setProblem(error instanceof ImportError ? fill(text.part.problems[error.problem], { height: showNumber((error.height ?? 0) * 100, 0) }) : text.part.problems.failed);
      } finally {
        if (turn === latest.current) setBusy(false);
      }
    },
    [load, keep, onOpened],
  );
  const chooseUnit = (chosen: LengthUnit) => {
    setUnit(chosen);
    if (file) keep(file, chosen);
  };

  const openFile = useCallback((f: File) => open(f.name, () => f.arrayBuffer()), [open]);
  const openSample = useCallback(
    () =>
      open(settings.sample, async () => {
        const response = await fetch(settings.sample);
        if (!response.ok) throw new Error(`${settings.sample}: ${response.status}`);
        return response.arrayBuffer();
      }),
    [open],
  );

  const part = useMemo(() => (file ? inUnit(file.part, file.part.unitsKnown ? FIRST_UNIT : unit) : null), [file, unit]);
  return { fileName: file?.fileName ?? null, part, unit, setUnit: chooseUnit, problem, busy, openFile, openSample };
}
export type PartState = ReturnType<typeof usePart>;
