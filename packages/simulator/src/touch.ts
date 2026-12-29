import type { Point } from '@metal-made/toolpath';
import { Collider, type Pose } from './collide';
import type { Log } from './log';
import rules from './rules.json';
import type { Cuts, Moving, SimulatorInput } from './types';

/** How near each piece may pass, in mm. About as far off as a hand measurement and a simple shape can be together. The tip works closer to the jaws than the rest. */
const NEAR: { of: Moving[]; gap: number }[] = [
  { of: ['tool', 'shank'], gap: rules.touch.tool },
  { of: ['holder', 'spindle'], gap: rules.touch.holder },
];

/** What one tool of the job, and all that holds it, runs into. */
export class Touch {
  readonly collider: Collider;
  /** The same tool with every piece a little bigger, to find what it only just misses. */
  private readonly near: { gap: number; collider: Collider }[];

  constructor(
    private readonly input: SimulatorInput,
    tool: SimulatorInput['tools'][number],
    cuts: Cuts,
    cell: number,
    private readonly log: Log,
  ) {
    this.collider = new Collider(input, tool, cuts, cell);
    this.near = NEAR.map(({ of, gap }) => ({ gap, collider: new Collider(input, tool, cuts, cell, { of, gap }) }));
  }

  /** Whether nothing is even near a tip at this position. */
  isClear(pose: Pose, tip: Point): boolean {
    return this.collider.isClear(pose, tip) && this.near.every(({ collider }) => collider.isClear(pose, tip));
  }

  /** Whether the tool is in anything at all. */
  meets(pose: Pose, tip: Point): boolean {
    let found = this.collider.tipInStock(pose, tip);
    this.collider.contacts(pose, tip, () => (found = true));
    return found;
  }

  /** Reports what the tool runs into, or only just misses, at one place of a move. A tool that `cuts` may be in the blank. */
  feel(pose: Pose, tip: Point, kind: 'turn' | 'rapid' | 'feed', cuts: boolean, when: number): void {
    const { collider, near, log } = this;
    const hit = new Set<string>();
    collider.contacts(pose, tip, (moving, obstacle, detail) => {
      const guessed = obstacle === 'vise' && this.input.vise.guessed;
      hit.add(moving + obstacle);
      log.report(guessed ? 'warning' : 'problem', guessed ? 'hits-guessed-vise' : 'hits', { moving, obstacle, ...(detail && { detail }) }, when);
    });
    for (const { gap, collider: bigger } of near)
      bigger.contacts(pose, tip, (moving, obstacle, detail) => {
        if (hit.has(moving + obstacle)) return;
        log.report('warning', 'passes-close', { moving, obstacle, value: gap, ...(detail && { detail }) }, when);
      });
    if (!cuts && !collider.isClear(pose, tip) && collider.tipInStock(pose, tip))
      log.report('problem', kind === 'feed' ? 'cuts-with-spindle-off' : kind === 'turn' ? 'turns-inside-stock' : 'rapid-through-stock', {}, when);
  }
}
