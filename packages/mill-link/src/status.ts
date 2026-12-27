import type { MillStatus } from '@metal-made/connections';
import rules from './rules.json';
import type { Session } from './session';

export const OFFLINE: MillStatus = {
  state: 'offline',
  version: null,
  canSend: false,
  homed: null,
  position: null,
  file: null,
  line: null,
  tool: null,
  tools: [],
  message: null,
};

// numbers of the controller's own states
const EMERGENCY_STOP = 1;
const ON = 4;
export const AUTOMATIC = 2;
export const TYPED = 3;
export const IDLE = 1;
const AXES = 5;
const OFFSET_Z = 3; // place in an entry of the tool list

const number = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const numbers = (v: unknown): number[] => (Array.isArray(v) && v.every((n) => typeof n === 'number') ? v : []);

/** Reads what changes all the time. */
export async function readState(session: Session): Promise<Omit<MillStatus, 'version' | 'canSend' | 'tools'>> {
  const names = ['task_state', 'interp_state', 'task_paused', 'homed', 'actual_position', 'linear_units', 'file', 'motion_line', 'tool_in_spindle', 'error'];
  const [power, reading, paused, homed, position, units, file, line, tool, error] = await Promise.all(names.map((n) => session.get(n)));
  const busy = reading !== IDLE; // also when it doesn't say, because then nothing may be sent
  // the mill counts in its own unit, and says how many of those go in a millimetre
  const perMm = number(units);
  const axes = numbers(position);
  const flags = Array.isArray(homed) ? homed.slice(0, AXES) : [];
  const [x, y, z, a, b] = axes as [number, number, number, number, number];
  return {
    state: power === EMERGENCY_STOP ? 'emergency-stop' : power !== ON ? 'off' : !busy ? 'idle' : paused ? 'paused' : 'running',
    homed: flags.length === AXES ? flags.every(Boolean) : null,
    position: perMm && axes.length >= AXES ? { x: x / perMm, y: y / perMm, z: z / perMm, a, b } : null,
    file: typeof file === 'string' && file ? file.split('/').at(-1)! : null,
    line: number(line),
    tool: number(tool) || null,
    message: errorOf(error)?.text ?? null,
  };
}

/** What the mill last reported as wrong. Its id tells a new report from an old one. */
export function errorOf(value: unknown): { id: string; text: string } | null {
  if (typeof value !== 'object' || value === null) return null;
  const { id, type, text } = value as Record<string, unknown>;
  return type === 'error' && typeof text === 'string' ? { id: String(id), text } : null;
}

/** The mill's list of tools. Its first place is the spindle, so that one can repeat a tool. */
export async function readTools(session: Session): Promise<MillStatus['tools']> {
  const perMm = number(await session.get('linear_units'));
  if (!perMm) return [];
  const entries = await Promise.all(Array.from({ length: rules.mostTools }, (_, i) => session.get('tool_table', i)));
  const tools = new Map<number, number>();
  for (const entry of entries) {
    const values = numbers(entry);
    const id = values[0] ?? 0;
    if (id > 0 && values.length > OFFSET_Z) tools.set(id, values[OFFSET_Z]! / perMm);
  }
  return [...tools].map(([id, offset]) => ({ number: id, offset })).sort((p, q) => p.number - q.number);
}
