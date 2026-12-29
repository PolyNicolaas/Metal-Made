import { Barrel, stockMesh, type StockMesh, type Step, type View } from '@metal-made/simulator';
import { HeightMap } from '@metal-made/toolpath';
import settings from '../config/simulate.json';
import type { SimulatedProgram } from '../job/plan-worker';

const ROUNDING = 1e-6;

/** The step that is running at a moment. */
export function stepAt(steps: Step[], time: number): number {
  let low = 0;
  let high = steps.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (steps[middle]!.time < time) low = middle + 1;
    else high = middle;
  }
  return low;
}

export type Moment = Pick<Step, 'tip' | 'angles' | 'tool'>;

/** How the mill stands at a moment. */
export function momentAt({ steps }: SimulatedProgram['result'], time: number): Moment {
  const i = stepAt(steps, time);
  const b = steps[i]!;
  const a = steps[i - 1] ?? b;
  const f = b.time > a.time ? Math.min(1, Math.max(0, (time - a.time) / (b.time - a.time))) : 1;
  const mix = (p: number, q: number) => p + (q - p) * f;
  return { tip: [mix(a.tip[0], b.tip[0]), mix(a.tip[1], b.tip[1]), mix(a.tip[2], b.tip[2])], angles: b.angles.map((v, k) => mix(a.angles[k]!, v)), tool: b.tool };
}

export interface AxisPosition {
  letter: string;
  value: number;
  turns: boolean;
  /** Whether it is within the mill's travel. */
  inside: boolean;
}

/** The position of each axis in machine coordinates, the straight ones first. */
export function positionAt({ input, result }: SimulatedProgram, time: number): AxisPosition[] {
  const { tip, angles, tool } = momentAt(result, time);
  const { travel, turning, centre } = input.mill;
  const read = (letter: string, value: number, { min, max }: { min: number; max: number }, turns = false) => ({ letter, value, turns, inside: value >= min - ROUNDING && value <= max + ROUNDING });
  return [
    read('X', tip[0] + centre.x.value, travel.x),
    read('Y', tip[1] + centre.y.value, travel.y),
    read('Z', tip[2] + input.tools[tool]!.offset, travel.z),
    ...turning.map((t, i) => read(t.letter, angles[i]!, t, true)),
  ];
}

/** Plays a simulated job back: what is left of the blank. */
export class Replay {
  private views: View[] = [];
  private barrels: Barrel[] = [];
  private done = 0; // steps already cut away

  constructor(private readonly job: SimulatedProgram) {
    this.restart();
  }

  stock(time: number): StockMesh {
    const { steps } = this.job.result;
    const now = stepAt(steps, time);
    if (now <= this.done) this.restart();
    for (let i = this.done + 1; i < now; i++) this.cut(steps[i - 1]!, steps[i]!, steps[i]!);
    this.done = Math.max(0, now - 1);
    if (now > 0) this.cut(steps[now - 1]!, momentAt(this.job.result, time), steps[now]!);
    return stockMesh(this.job.input.stock, { views: this.views, barrels: this.barrels }, settings.stockDetail, this.job.input.bar);
  }

  private restart(): void {
    this.done = 0;
    this.barrels = [];
    this.views = this.job.result.views.map(({ pose, box }) => ({ pose, heights: new HeightMap(box, settings.stockCell) }));
  }

  private cut(from: Step, to: Pick<Moment, 'tip' | 'angles'>, { kind, view, tool, angles }: Step): void {
    const { mill, stock, tools } = this.job.input;
    if (kind === 'around') {
      const axis = angles.findIndex((v, i) => v !== from.angles[i]);
      let barrel = this.barrels.find((b) => b.holds(axis, angles));
      if (!barrel) {
        const made = Barrel.around(mill, axis, angles, stock, Math.max(...tools.map((t) => t.diameter / 2)), settings.stockCell, settings.turnStep);
        if (!made) return;
        this.barrels.push((barrel = made));
      }
      barrel.cut(from.tip, from.angles[axis]!, to.tip, to.angles[axis]!, tools[tool]!.diameter / 2);
    }
    if (kind === 'feed' || kind === 'rapid') this.views[view]!.heights.cut(...from.tip, ...to.tip, tools[tool]!.diameter / 2, { round: tools[tool]!.round });
  }
}
