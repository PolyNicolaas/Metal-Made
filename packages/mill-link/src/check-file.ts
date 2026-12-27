import type { LinkSettings } from '@metal-made/catalog';
import { MillError, type GcodeFile } from '@metal-made/connections';

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,59}(\.[a-z0-9]+)$/;

/** A name the mill's server takes, made from any name. */
export function millFileName(name: string, extension: string): string {
  const plain = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '') // accents
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^[-_]+|-+$/g, '')
    .slice(0, 60);
  return (plain || 'job') + extension;
}

/** Refuses a file that could be read wrongly or cut short. */
export function checkFile({ name, text }: GcodeFile, { longestLine }: Pick<LinkSettings, 'longestLine'>, extension: string, maxSize: number): void {
  if (NAME.exec(name)?.[1] !== extension) throw new MillError('file-name');
  if (!text.trim()) throw new MillError('file-empty');
  const odd = /[^\n\r\t\x20-\x7e]/.exec(text);
  if (odd) throw new MillError('file-characters', String(text.slice(0, odd.index).split('\n').length));
  if (text.length > maxSize) throw new MillError('file-too-large');
  text.split('\n').forEach((line, i) => {
    // the server takes out comments that start with "py,", so the file would no longer be the same
    if (line.length > longestLine || /[(;]py,/.test(line)) throw new MillError('file-long-line', String(i + 1));
  });
  const words = text.replace(/\([^)]*\)|;[^\n]*/g, '').toUpperCase();
  if (!/G\s*2[01](?![\d.])/.test(words)) throw new MillError('file-units');
  if (!/M\s*0*(2|30)(?!\d)/.test(words)) throw new MillError('file-end');
}
