import type { Log } from './log';
import type { Simulation, SimulatorTool } from './types';
import rules from './rules.json';

/** Times what is advised before it is a problem. The grid can make a full-width cut look heavier than it is, up to `overcounts` times. */
export const MAX_LOAD = rules.load.maxLoad;
const nothing = { volume: 0, length: 0, seconds: 0 };

/** How hard the tool works, over stretches as long as the tool is wide. */
export class LoadMeter {
  readonly hardest: Simulation['load'] = { share: 0, time: 0 };
  private stretch = nothing;

  constructor(private readonly log: Log) {}

  /** What the last tool had not finished is too short to judge it by, and says nothing about the next one. */
  changeTool(): void {
    this.stretch = nothing;
  }

  add(volume: number, length: number, seconds: number, { diameter, advised }: SimulatorTool): void {
    const own = (this.stretch = { volume: this.stretch.volume + volume, length: this.stretch.length + length, seconds: this.stretch.seconds + seconds });
    if (own.length < diameter) return;
    const share = ((own.volume / own.seconds) * 60) / ((advised.narrow?.width ?? diameter) * advised.depthPerPass * advised.feed);
    if (share > this.hardest.share) Object.assign(this.hardest, { share, time: this.log.time });
    if (share > MAX_LOAD) this.log.report('problem', 'overloaded', { value: share });
    this.stretch = nothing;
  }
}
