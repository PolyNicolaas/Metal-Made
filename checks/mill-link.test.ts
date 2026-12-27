import { loadCatalog } from '@metal-made/catalog';
import type { MillStatus } from '@metal-made/connections';
import { linkTo, millFileName, type Later } from '@metal-made/mill-link';
import { beforeEach, expect, it } from 'vitest';
import { catalogFiles } from './project';
import { StandInMill } from './stand-in-mill';

const kind = loadCatalog(catalogFiles()).mills.find((m) => m.controller.link)!;
const extension = kind.controller.fileExtension;
const file = { name: `part${extension}`, text: 'G21\nG0 X1\nM30\n' };
// waits are shortened, so nothing here takes seconds
const later: Later = (action, after) => {
  const timer = setTimeout(action, after / 50);
  return () => clearTimeout(timer);
};

let mill: StandInMill;
const link = (hosts = ['mill']) => linkTo(kind, mill.open, later, hosts)!;
beforeEach(() => void (mill = new StandInMill()));

/** The first status that fits. */
const until = (l: ReturnType<typeof link>, fits: (s: MillStatus) => boolean) =>
  new Promise<MillStatus>((resolve) => {
    const stop = l.watch((s) => {
      if (!fits(s)) return;
      resolve(s);
      queueMicrotask(() => stop());
    });
  });

it('has no link for a mill without a server', () => {
  expect(linkTo({ controller: { ...kind.controller, link: null } }, mill.open, later)).toBeNull();
});

it('reads the state in millimetres, and the list of tools in order', async () => {
  const s = await until(link(), (n) => n.state !== 'offline');
  expect(s).toMatchObject({ state: 'idle', version: 'v4.8.1', canSend: true, homed: true, file: null, tool: null, message: null });
  expect(s.position!.x).toBeCloseTo(25.4);
  expect(s.position).toMatchObject({ a: 45, b: 90 });
  expect(s.tools.map((t) => [t.number, Math.round(t.offset * 10) / 10])).toEqual([[1, 63.5], [2, 76.2]]);
  expect(mill.commands).toEqual([]);
});

it.each([
  [{ task_state: 1 }, 'emergency-stop'],
  [{ task_state: 2 }, 'off'],
  [{ interp_state: 2 }, 'running'],
  [{ interp_state: 3, task_paused: 1 }, 'paused'],
] as const)('%o means %s', async (state, expected) => {
  Object.assign(mill.state, state);
  expect((await until(link(), (n) => n.state !== 'offline')).state).toBe(expected);
});

it('tries every address, and goes on until the mill is on and ready', async () => {
  mill.host = null;
  mill.ready = false;
  const l = link(['one', 'mill']);
  const starting = until(l, (s) => s.state === 'starting');
  const idle = until(l, (s) => s.state === 'idle');
  setTimeout(() => (mill.host = 'mill'), 60);
  await starting;
  expect(mill.opened.slice(0, 2)).toEqual(['one', 'mill']);
  mill.ready = true;
  expect((await idle).tools).toHaveLength(2);
});

it('notices a lost connection and comes back', async () => {
  const seen: string[] = [];
  const l = link();
  const stop = l.watch((s) => seen.at(-1) !== s.state && seen.push(s.state));
  await expect.poll(() => seen).toEqual(['offline', 'idle']);
  mill.host = null;
  mill.hangUp();
  await expect.poll(() => seen).toEqual(['offline', 'idle', 'offline']);
  mill.host = 'mill';
  await expect.poll(() => seen).toEqual(['offline', 'idle', 'offline', 'idle']);
  stop();
});

it('sends in pieces, loads and reads back, and never starts', async () => {
  const text = `G21\n${'G1 X1.234 Y5.678\n'.repeat(30000)}M30\n`;
  const shares: number[] = [];
  await link().send({ ...file, text }, { onProgress: (n) => shares.push(n) });
  expect(mill.files.get(file.name)).toBe(text);
  expect(shares.length).toBeGreaterThan(2);
  expect(shares.at(-1)).toBe(1);
  const { upload, mode, open, size, readBack } = kind.controller.link!.sending[0]!;
  expect([...new Set(mill.commands)].sort()).toEqual([upload, mode, open, size, readBack].sort());
});

it('replaces a file only when told to', async () => {
  await link().send(file);
  const next = { ...file, text: 'G21\nG0 X2\nM30\n' };
  await expect(link().send(next)).rejects.toMatchObject({ code: 'exists' });
  expect(mill.files.get(file.name)).toBe(file.text);
  await link().send(next, { replace: true });
  expect(mill.files.get(file.name)).toBe(next.text);
});

it.each([
  ['cut-short', 'not-the-same'],
  ['refuse-open', 'not-loaded'],
  ['drop-upload', 'offline'],
  ['start-during-upload', 'busy'],
] as const)('says so when things go wrong: %s', async (fault, code) => {
  mill.fault = fault;
  await expect(link().send(file)).rejects.toMatchObject({ code });
});

it('sends nothing while the mill runs, or to a version it does not know', async () => {
  mill.state.interp_state = 2;
  await expect(link().send(file)).rejects.toMatchObject({ code: 'busy' });
  mill.state.interp_state = 1;
  for (const version of ['v5.0.1', 'v40.1', undefined]) {
    mill.state.current_version = version;
    await expect(link().send(file)).rejects.toMatchObject({ code: 'unknown-version' });
  }
  mill.password = 'changed';
  await expect(link().send(file)).rejects.toMatchObject({ code: 'login' });
  expect(mill.commands).toEqual([]);
});

it.each([
  [{ name: `../x${extension}` }, 'file-name'],
  [{ text: ' ' }, 'file-empty'],
  [{ text: 'G21\nG0 X1 – \nM30' }, 'file-characters'],
  [{ text: `G21\n(${'x'.repeat(300)})\nM30` }, 'file-long-line'],
  [{ text: 'G0 X1\n(G21)\nM30' }, 'file-units'],
  [{ text: 'G21\nG0 X1\n(M30)' }, 'file-end'],
] as const)('refuses %o', async (change, code) => {
  await expect(link().send({ ...file, ...change })).rejects.toMatchObject({ code });
  expect(mill.opened).toEqual([]);
});

it('makes a name the mill takes from any name', () => {
  expect(millFileName('Bäse plate (v2).step', extension)).toBe(`Base-plate-v2-step${extension}`);
  expect(millFileName('…', extension)).toBe(`job${extension}`);
});
