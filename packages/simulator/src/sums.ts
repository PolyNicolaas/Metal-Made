/** Thrown when a line can't be read. */
export class UnreadableSum extends Error {}

const TOKEN = /\d+\.?\d*|\.\d+|ABS|[A-Z]|[-+*/#[\]]/y;
const isNumber = (token: string) => /^[\d.]/.test(token);

function tokensOf(code: string): string[] {
  const out: string[] = [];
  for (let at = 0; at < code.length; at += out.at(-1)!.length) {
    TOKEN.lastIndex = at;
    const found = TOKEN.exec(code);
    if (!found) throw new UnreadableSum();
    out.push(found[0]);
  }
  return out;
}

/**
 * The letters of a line of gcode, each with its number. A number can be a sum in square brackets, as LinuxCNC reads it:
 * + - * / and ABS, and # for something the controller keeps. Any other sum counts as unreadable.
 */
export function readWords(code: string, parameter: (number: number) => number): [string, number][] {
  const tokens = tokensOf(code);
  let i = 0;
  const next = () => tokens[i++] ?? '';
  const take = (token: string) => {
    if (next() !== token) throw new UnreadableSum();
  };
  const value = (): number => {
    const token = next();
    if (isNumber(token)) return Number(token);
    if (token === '-') return -value();
    if (token === '+') return value();
    if (token === '#') return parameter(value());
    if (token === '[') return sum();
    if (token !== 'ABS') throw new UnreadableSum();
    take('[');
    return Math.abs(sum());
  };
  const product = (): number => {
    let out = value();
    while (tokens[i] === '*' || tokens[i] === '/') out = next() === '*' ? out * value() : out / value();
    return out;
  };
  /** What follows an opening bracket, up to its end. */
  const sum = (): number => {
    let out = product();
    while (tokens[i] === '+' || tokens[i] === '-') out = next() === '+' ? out + product() : out - product();
    take(']');
    return out;
  };
  const words: [string, number][] = [];
  while (i < tokens.length) {
    const letter = next();
    if (!/^[A-Z]$/.test(letter)) throw new UnreadableSum();
    words.push([letter, value()]);
  }
  return words;
}
