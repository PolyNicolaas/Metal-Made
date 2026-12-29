import { readWords, UnreadableSum } from './sums';

export interface Line {
  g: number[];
  m: number[];
  values: Partial<Record<string, number>>;
}
/** The words of one line, or null when some of it makes no sense. Comments are dropped. */
export function readLine(raw: string, parameter: (number: number) => number): Line | null {
  const code = raw
    .replace(/\([^)]*\)/g, '')
    .replace(/;.*/, '')
    .replace(/\s+/g, '')
    .toUpperCase();
  const line: Line = { g: [], m: [], values: {} };
  if (code === '%') return line;
  try {
    for (const [letter, number] of readWords(code, parameter)) {
      if (letter === 'G') line.g.push(number);
      else if (letter === 'M') line.m.push(number);
      else if (line.values[letter] !== undefined) return null; // controllers refuse a letter that comes twice
      else line.values[letter] = number;
    }
  } catch (error) {
    if (error instanceof UnreadableSum) return null;
    throw error;
  }
  return line;
}

/** Every line of the program with the file it starts, because each file is a program of its own. */
export function linesOf(gcode: string | readonly string[]): { raw: string; starts: boolean }[] {
  const files = [gcode].flat();
  // a file ends its last line, so what comes after that is only a line in the last file
  return files.flatMap((file, i) =>
    file
      .split(/\r?\n/)
      .slice(0, i + 1 < files.length ? -1 : undefined)
      .map((raw, k) => ({ raw, starts: k === 0 && i > 0 })),
  );
}
