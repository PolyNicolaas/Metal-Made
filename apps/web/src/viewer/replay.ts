import { stockMesh, type StockMesh, type Step, type View } from '@metal-made/simulator';
import { HeightMap, type Point } from '@metal-made/toolpath';
import settings from '../config/simulate.json';
import type { SimulatedJob } from '../job/plan-worker';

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

export type Axis = 'x' | 'y' | 'z' | 'a' | 'b';

type Moment = Pick<Step, 'tip' | 'tilt' | 'turn' | 'tool'>;

/** How the mill stands at a moment. */
export function momentAt({ steps }: SimulatedJob['result'], time: number): Moment {
  const i = stepAt(steps, time);
  const b = steps[i]!;
  const a = steps[i - 1] ?? b;
  const f = b.time > a.time ? Math.min(1, Math.max(0, (time - a.time) / (b.time - a.time))) : 1;
  const mix = (p: number, q: number) => p + (q - p) * f;
  return { tip: [mix(a.tip[0], b.tip[0]), mix(a.tip[1], b.tip[1]), mix(a.tip[2], b.tip[2])], tilt: mix(a.tilt, b.tilt), turn: mix(a.turn, b.turn), tool: b.tool };
}

/** The position of each axis in machine coordinates, and whether it is within the mill's travel. */
export function positionAt({ input, result }: SimulatedJob, time: number): { axis: Axis; value: number; inside: boolean }[] {
  const { tip, tilt, turn, tool } = momentAt(result, time);
  const { travel, tilt: tilts, turn: turns } = input.mill;
  const read = (axis: Axis, value: number, { min, max }: { min: number; max: number }) => ({ axis, value, inside: value >= min - ROUNDING && value <= max + ROUNDING });
  return [
    read('x', tip[0], travel.x),
    read('y', tip[1], travel.y),
    read('z', tip[2] + input.tools[tool]!.offset, travel.z),
    read('a', tilt, tilts),
    read('b', turn, turns),
  ];
}

/** Plays a simulated job back: what is left of the blank. */
export class Replay {
  private views: View[] = [];
  private done = 0; // steps already cut away

  constructor(private readonly job: SimulatedJob) {
    this.restart();
  }

  stock(time: number): StockMesh {
    const { steps } = this.job.result;
    const now = stepAt(steps, time);
    if (now <= this.done) this.restart();
    for (let i = this.done + 1; i < now; i++) this.cut(steps[i - 1]!, steps[i]!.tip, steps[i]!);
    this.done = Math.max(0, now - 1);
    if (now > 0) this.cut(steps[now - 1]!, momentAt(this.job.result, time).tip, steps[now]!);
    return stockMesh(this.job.input.stock, this.views, settings.stockDetail);
  }

  private restart(): void {
    this.done = 0;
    this.views = this.job.result.views.map(({ pose, box }) => ({ pose, heights: new HeightMap(box, settings.stockCell) }));
  }

  private cut(from: Step, to: Point, { kind, view, tool }: Step): void {
    if (kind === 'feed' || kind === 'rapid') this.views[view]!.heights.cut(...from.tip, ...to, this.job.input.tools[tool]!.diameter / 2);
  }
}
