import { strips } from './codes';
import { board, boardLine, cards, still, type Grid } from './sheets';
import sheets from './sheets.json';
import words from './words.json';

const POINTS_PER_MM = 72 / 25.4;
const [WIDTH, HEIGHT] = sheets.paper as [number, number];

function page() {
  const lines: string[] = [];
  const n = (mm: number) => (mm * POINTS_PER_MM).toFixed(3);
  const up = (y: number) => n(HEIGHT - y); // a PDF counts from the bottom
  return {
    lines,
    text: (x: number, y: number, words: string, size = 10) => lines.push(`BT /F ${size} Tf ${n(x)} ${up(y)} Td (${words.replace(/[()\\]/g, '\\$&')}) Tj ET`),
    line: (x: number, y: number, x2: number, y2: number) => lines.push(`0.5 w 0 G ${n(x)} ${up(y)} m ${n(x2)} ${up(y2)} l S`),
    cut: (x: number, y: number, size: number) => lines.push(`0.4 w 0.6 G ${n(x)} ${up(y + size)} ${n(size)} ${n(size)} re S`),
    grid: (g: Grid, x: number, y: number) => {
      // a hair wider, so no white line shows between two strips
      for (const [a, b, w, h] of strips(g)) lines.push(`${n(x + a)} ${up(y + b + h)} ${n(w + 0.01)} ${n(h + 0.01)} re f`);
    },
  };
}
type Page = ReturnType<typeof page>;

function calibrationPage(): Page {
  const p = page();
  const { sheet: w } = words;
  const [x, y] = [36, 30];
  const bottom = y + (board.rows - 1) * board.pitch + board.marker;
  p.text(x, 14, w.title, 14);
  p.text(x, 20, w.print);
  p.grid(board, x, y);
  p.line(x, 25, x + boardLine, 25);
  for (const end of [x, x + boardLine]) p.line(end, 23.5, end, 26.5);
  p.text(x + boardLine + 4, 26, w.across, 9);
  p.line(28, y, 28, y + boardLine);
  for (const end of [y, y + boardLine]) p.line(26.5, end, 29.5, end);
  p.text(14, y + boardLine / 2, w.down, 9);
  w.measure.forEach((line, i) => p.text(x, bottom + 10 + 6 * i, line.replace('{line}', String(boardLine))));
  return p;
}

function cardPage(): Page {
  const p = page();
  const w = words.cards;
  const left = 24;
  p.text(left, 14, w.title, 14);
  p.text(left, 20, w.print);
  const place = (g: Grid & { size: number }, x: number, y: number) => {
    const edge = (g.size - (g.columns - 1) * g.pitch - g.marker) / 2;
    p.cut(x, y, g.size);
    p.grid(g, x + edge, y + edge);
  };
  let y = 34;
  for (const key of ['small', 'large'] as const) {
    const card = cards[key]!;
    place(card, left, y);
    place(card, left + card.size + 24, y);
    y += card.size + 6;
    p.text(left, y, w[key]);
    y += 16;
  }
  place(still, left, y);
  w.still.forEach((line, i) => p.text(left, y + still.size + 6 + 6 * i, line));
  return p;
}

/** The sheets to print, as a PDF: the calibration sheet, then the cards. */
export function sheetsPdf(): string {
  const pages = [calibrationPage(), cardPage()];
  const size = `${(WIDTH * POINTS_PER_MM).toFixed(3)} ${(HEIGHT * POINTS_PER_MM).toFixed(3)}`;
  const objects = [
    '<</Type/Catalog/Pages 2 0 R/ViewerPreferences<</PrintScaling/None>>>>', // tells viewers not to shrink the page
    '<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>',
    ...[6, 7].map((n) => `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${size}]/Resources<</Font<</F 5 0 R>>>>/Contents ${n} 0 R>>`),
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
    ...pages.map(({ lines }) => {
      const s = lines.join('\n');
      return `<</Length ${s.length}>>stream\n${s}\nendstream`;
    }),
  ];
  let out = '%PDF-1.4\n';
  const starts = objects.map((o, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const end = out.length;
  const table = starts.map((s) => `${String(s).padStart(10, '0')} 00000 n \n`).join('');
  return `${out}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${end}\n%%EOF`;
}
