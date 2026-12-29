import { isRound } from '@metal-made/catalog';
import { measurementsFor, type CuttingValue, type Measurement, type SettledJob, type ToolMeasurement } from '@metal-made/job';
import type { Finding } from '@metal-made/toolpath';
import text from '../config/text.json';
import type { Doing, Failure } from '../job/failure';
import { fill, showNumber } from '../ui/format';
import { wordsOf } from './setup-words';

const t = text.plan;
const either = new Intl.ListFormat('en', { type: 'disjunction' });

/** What is wrong, and what to do about it. */
export interface Words {
  why: string;
  fix: string;
}
type Key = keyof typeof t.findings;

const placeOf = ({ tool, values }: Finding, { tools }: SettledJob) => values?.place ?? Math.max(1, tools.findIndex((own) => own.number === tool) + 1);
const sideName = (settled: SettledJob, id = '') => settled.sides.find((s) => s.id === id)?.name ?? '';

const OF_BAR = '-bar';
/** The words for a finding. A round bar has its own where the vise would be wrong. */
function keyOf(finding: Finding, settled: SettledJob): Key {
  const key = causeOf(finding, settled);
  return settled.bar && key + OF_BAR in t.findings ? ((key + OF_BAR) as Key) : key;
}

/** The same finding can come from different causes, which need different words. */
function causeOf(finding: Finding, settled: SettledJob): Key {
  const { code, cause, toward } = finding;
  if (code === 'tool-not-for-material') return isRound(settled.tools[placeOf(finding, settled) - 1]!.tool) ? 'tool-not-for-material-round' : code;
  if (code === 'past-travel' && cause === 'place' && !toward) return 'past-travel-tilted';
  if (code === 'past-travel' && cause === 'lift') {
    const { tool, measured } = settled.tools[placeOf(finding, settled) - 1]!;
    // pushed in that far, the cutting edges would be in the holder
    if (measured.stickOut - finding.values!.distance! < tool.cuttingLength.value) return 'past-travel-lift-far';
  }
  const own = `${code}-${cause}`;
  return (own in t.findings ? own : code) as Key;
}

/** An amount to move by is never rounded to less than what is needed. */
const shown = (name: string, value: number) => (name === 'distance' ? showNumber(Math.ceil(value * 10 - 1e-6) / 10, 1) : showNumber(value, name === 'volume' ? 0 : 2));

export function findingWords(finding: Finding, settled: SettledJob): Words {
  const { code, side, axis, tool, toward, values = {} } = finding;
  const { stockX, stockY, stockZ } = settled.suggested.measured;
  const suggested = code === 'part-too-tall' ? Math.max(stockZ, values.needed ?? 0) : axis === 'y' ? stockY : stockX;
  const all = {
    side: sideName(settled, side),
    axis: axis?.toUpperCase() ?? '',
    toward: toward ? t.toward[toward] : '',
    material: settled.material.name,
    why: settled.material.notReady?.why ?? '',
    tools: either.format(settled.suitable.map((o) => `“${o.name}”`)),
    suggested: showNumber(suggested, 1),
    ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k, shown(k, v)])),
  };
  const { why, fix } = t.findings[keyOf(finding, settled)];
  const about = fill(why, all);
  return { why: tool !== undefined && settled.tools.length > 1 ? fill(t.about, { number: String(tool), finding: about }) : about, fix: fill(fix, all) };
}

type OfTool = CuttingValue | ToolMeasurement | 'tool' | 'number';
type OfJob = Measurement | 'material' | 'lie' | 'sides' | 'post' | 'postWidth' | 'postHeight' | 'steps';
/** What a person can change to solve each finding, most likely first. */
const TO_CHANGE: Partial<Record<Key, (OfTool | OfJob)[]>> = {
  'part-too-tall': ['stockZ', 'lie'],
  'part-outside-bar': ['stockX', 'lie'],
  'bar-not-for-collet': ['stockX'],
  'bar-too-low': ['stockZ', 'stockTop'],
  'bar-too-short': ['stockTop', 'stockZ', 'jawTop'],
  'stock-below-table': ['stockTop', 'stockZ'],
  'stock-not-held': ['jawTop', 'stockTop', 'stockZ'],
  'spindle-speed': ['spindle'],
  'feed-too-fast': ['feed'],
  'plunge-too-fast': ['plunge'],
  'cuts-into-part': ['tool', 'lie'],
  'past-travel-lift': ['stickOut', 'stockTop', 'stockZ', 'lie'],
  'past-travel-lift-far': ['lie', 'stockTop', 'stockZ', 'postHeight'],
  'past-travel-tilted': ['centreX', 'centreY', 'sides'],
  'tool-not-for-material': ['tool', 'material'],
  'tool-not-for-material-round': ['tool', 'material'],
  'material-not-ready': ['material'],
  'nothing-to-cut-travel': ['stickOut', 'stockTop'],
  'nothing-to-cut-stick-out': ['stickOut'],
  'nothing-to-cut-vise': ['jawTop', 'stockTop'],
  'nothing-to-cut-empty': ['stockX', 'stockY', 'stockZ', 'tool'],
  'deeper-than-tool': ['depthPerPass'],
  'material-left': ['sides', 'tool'],
  'round-foot': ['stockZ', 'jawTop'],
  'out-of-reach-travel': ['stickOut', 'sides'],
  'out-of-reach-stick-out': ['stickOut'],
  'out-of-reach-vise': ['jawTop', 'stockTop'],
  'same-tool-number': ['number'],
  'post-too-short': ['postHeight', 'stockZ', 'jawTop'],
  'post-no-room': ['post', 'lie'],
  'post-not-shaped': ['sides', 'steps'],
};
const OF_TOOL = new Set<string>([...Object.keys(t.values), 'stickOut', 'offset', 'tool', 'number']);
const SETUP = new Set<string>([...Object.keys(text.setup.values), 'number']);

/** The id of a setting on the Plan or Part screen, so that a message about it can lead there. */
export const placeId = (setting: string, tool?: number) => ['plan', setting, tool].filter((v) => v !== undefined).join('-');

export interface Change {
  name: string;
  /** Where Setup asks for it. */
  setup?: string;
  /** Or the screen that has the setting, and its id there. */
  on?: { screen: 'part' | 'plan'; id: string };
}

function toChange(finding: Finding, settled: SettledJob): (OfTool | OfJob)[] {
  const key = causeOf(finding, settled);
  if (key === 'part-outside-stock') return [finding.axis === 'y' ? 'stockY' : 'stockX', 'lie'];
  if (key === 'past-travel-size') return ['stockX', 'stockY', 'stockZ', 'lie'];
  if (key === 'past-travel-place') return finding.toward === 'up' || finding.toward === 'down' ? ['stockTop', 'jawTop'] : [finding.toward === 'left' || finding.toward === 'right' ? 'centreX' : 'centreY'];
  return TO_CHANGE[key] ?? [];
}

export function changesFor(finding: Finding, settled: SettledJob): Change[] {
  const at = placeOf(finding, settled);
  const names: Record<string, string> = { ...wordsOf(settled.bar).values, ...t.values, ...t.improve.names, postWidth: t.improve.postWidth, postHeight: t.improve.postHeight, material: t.material, tool: t.tool, lie: t.change.lie, sides: t.change.sides, number: fill(t.change.number, { n: String(at) }) };
  // a collet gives some of the numbers itself, so nobody can change those
  const asked: string[] = measurementsFor(settled.mill, { fixtureId: settled.bar?.fixture.id ?? null });
  const given = (setting: string) => setting in settled.measured && !asked.includes(setting);
  const there = (setting: string) => !given(setting) && (settled.post !== null || (setting !== 'postHeight' && setting !== 'postWidth'));
  return toChange(finding, settled).filter(there).map((setting): Change => {
    const guessed = (settled.guesses as string[]).includes(setting);
    const name = guessed ? fill(t.change.guess, { name: names[setting]! }) : names[setting]!;
    if (SETUP.has(setting)) return { name, setup: setting === 'number' ? `fit-${at}` : OF_TOOL.has(setting) ? `${setting}-${at}` : setting };
    return { name, on: { screen: setting === 'lie' ? 'part' : 'plan', id: OF_TOOL.has(setting) ? placeId(setting, at) : placeId(setting) } };
  });
}

/** What the planner is busy with. */
export function stepWords(doing: Doing | null, settled: SettledJob): string {
  if (doing?.doing !== 'plan' || !doing.step) return '';
  const { step } = doing;
  const tool = fill(t.step.tool, { n: String(step.tool) });
  return step.doing === 'side' ? fill(t.step.side, { tool, side: sideName(settled, step.side) }) : fill(t.step.around, { tool });
}

export function failureWords({ kind, during: doing }: Failure, settled: SettledJob): Words {
  const step = stepWords(doing, settled);
  const during = step ? fill(t.failure.during.planStep, { step }) : t.failure.during[doing.doing];
  const { why, fix } = t.failure[kind];
  return { why: fill(why, { during }), fix };
}
