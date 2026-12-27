import { ImportError, importPart, inUnit, type LengthUnit, type Part } from '@metal-made/import';
import { useCallback, useMemo, useRef, useState } from 'react';
import settings from '../config/import.json';
import text from '../config/text.json';
import { stepReader } from './step-reader';

/** The part being worked on, and everything needed to open another one. */
export function usePart(onOpened: () => void) {
  const [file, setFile] = useState<{ fileName: string; part: Part } | null>(null);
  const [unit, setUnit] = useState<LengthUnit>('millimeter');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);

  const open = useCallback(async (fileName: string, read: () => Promise<ArrayBuffer>) => {
    const turn = ++latest.current; // a newer file wins over one that is still loading
    setBusy(true);
    setProblem(null);
    try {
      const part = await importPart(fileName, new Uint8Array(await read()), { stepReader, maxTriangles: settings.maxTriangles });
      if (turn !== latest.current) return;
      setFile({ fileName, part });
      setUnit('millimeter');
      onOpened();
    } catch (error) {
      if (turn !== latest.current) return;
      if (!(error instanceof ImportError)) console.error(error);
      setProblem(text.part.problems[error instanceof ImportError ? error.problem : 'failed']);
    } finally {
      if (turn === latest.current) setBusy(false);
    }
  }, [onOpened]);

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

  const part = useMemo(() => (file ? inUnit(file.part, file.part.unitsKnown ? 'millimeter' : unit) : null), [file, unit]);
  return { fileName: file?.fileName ?? null, part, unit, setUnit, problem, busy, openFile, openSample };
}
export type PartState = ReturnType<typeof usePart>;
