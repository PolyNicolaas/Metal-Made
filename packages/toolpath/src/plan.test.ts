import { describe, expect, it } from 'vitest';
import { apply, plan, poseAt, type Holding, type Move, type PlanInput } from './index';

/** A closed block as twelve triangles facing outwards. */
function block([x0, y0, z0]: number[], [x1, y1, z1]: number[]): number[] {
  const c = (i: number) => [i & 1 ? x1! : x0!, i & 2 ? y1! : y0!, i & 4 ? z1! : z0!];
  const faces = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
  return faces.flatMap(([a, b, d, e]) => [a, b, d, a, d, e].flatMap((i) => c(i!)));
}
/** A low plate with a tower on it. */
const steps = new Float32Array([...block([0, 0, 0], [20, 16, 6]), ...block([4, 4, 6], [12, 12, 10])]);
/** A table that stands upright, tips about X and spins about its own up. */
const holding: Holding = { lies: { x: [1, 0, 0], z: [0, 1, 0] }, turning: [{ about: [1, 0, 0] }, { about: [0, 1, 0] }] };
const side = (id: string, angles: number[]) => ({ id, name: id, angles, pose: poseAt(holding, angles) });
const above = side('above', [90, 0]);
const front = side('front', [0, 0]);
const input: PlanInput = {
  triangles: steps,
  stock: { size: [24, 20, 18], centre: [1, -2], top: 38, jawTop: 25 },
  part: { shift: [0, 0], below: 1 },
  mill: { travel: { x: { min: -50, max: 50 }, y: { min: -50, max: 50 }, z: { min: -80, max: 5 } }, tableOffset: 20, maxFeed: 1500, spindle: { min: 2000, max: 10000 } },
  canCutMaterial: true,
  tools: [
    {
      tool: { number: 1, diameter: 3, cuttingLength: 12, shankDiameter: 3, stickOut: 30, offset: -70, holderRadius: 11 },
      cutting: { spindle: 9000, feed: 600, plunge: 200, depthPerPass: 1.5, sidewaysStep: 0.4, rampAngle: 8, finish: { leaveWalls: 0.2, leaveFlats: 0.15, depth: 0.5, sidewaysStep: 0.4 } },
    },
  ],
  sides: [above],
};
const change = (edit: (i: PlanInput) => void) => {
  const copy = structuredClone(input);
  edit(copy);
  return plan(copy);
};
const codes = (p: ReturnType<typeof plan>) => p.findings.map((f) => f.code);
const movesOf = (p: ReturnType<typeof plan>) => p.sides.flatMap((s) => s.path).filter((m): m is Move => m.kind !== 'stage');

describe('plan', () => {
  const made = plan(input);
  const [side] = made.sides;

  it('makes a usable path that leaves the shape of the part', () => {
    expect(made.usable).toBe(true);
    // from above, machine X and Y are the table's X and Y
    const [x, y] = input.stock.centre;
    const top = made.stock[5];
    expect(side!.heights.at(x - 2, y)).toBeCloseTo(top - 1, 2); // tower
    expect(side!.heights.at(x + 8, y)).toBeCloseTo(top - 5, 2); // plate
    expect(side!.heights.at(x + 11.5, y)).toBeCloseTo(made.part[2], 2); // beside the part
  });

  it('makes no path in a material it can’t cut safely', () => {
    const refused = change((i) => (i.canCutMaterial = false));
    expect(codes(refused)).toEqual(['material-not-ready']);
    expect([refused.usable, refused.sides]).toEqual([false, []]);
  });

  it('never enters the part, checked against the shape and not the planner', () => {
    const [x0, y0] = made.part;
    const tower = { x0: x0 + 4, x1: x0 + 12, y0: y0 + 4, y1: y0 + 12, z: made.part[5] };
    const plate = { x0, x1: x0 + 20, y0, y1: y0 + 16, z: made.part[2] + 6 };
    for (const m of movesOf(made))
      for (const b of [tower, plate]) {
        const gap = Math.hypot(Math.max(b.x0 - m.x, 0, m.x - b.x1), Math.max(b.y0 - m.y, 0, m.y - b.y1));
        if (gap < input.tools[0]!.tool.diameter / 2 - 0.01) expect(m.z).toBeGreaterThan(b.z - 0.01);
      }
  });

  it('moves fast only where no stock is left', () => {
    let last: Move | null = null;
    for (const m of movesOf(made)) {
      if (m.kind === 'rapid' && last && (m.x !== last.x || m.y !== last.y)) expect(Math.min(m.z, last.z)).toBeGreaterThan(made.stock[5]);
      last = m;
    }
  });

  it('stays above the vise', () => {
    const jaws = input.stock.jawTop - input.mill.tableOffset;
    for (const m of movesOf(made)) expect(m.z).toBeGreaterThan(jaws);
  });

  it('works on another side with what the first one left', () => {
    const both = change((i) => (i.sides = [above, front]));
    expect(both.usable).toBe(true);
    expect(codes(both)).toContain('nothing-left'); // everything here can be reached from above
  });

  it.each([
    ['part-outside-stock', (i: PlanInput) => (i.stock.size[0] = 19)],
    ['part-too-tall', (i: PlanInput) => (i.stock.size[2] = 10)],
    ['stock-below-table', (i: PlanInput) => (i.stock.top = 10)],
    ['stock-not-held', (i: PlanInput) => (i.stock.jawTop = 15)],
    ['spindle-speed', (i: PlanInput) => (i.tools[0]!.cutting.spindle = 20000)],
    ['feed-too-fast', (i: PlanInput) => (i.tools[0]!.cutting.feed = 2000)],
    ['past-travel', (i: PlanInput) => (i.stock.centre = [45, 0])],
    ['nothing-to-cut', (i: PlanInput) => (i.tools[0]!.tool.stickOut = 0.5)],
  ])('refuses a job with %s', (code, edit) => {
    const bad = change(edit);
    expect(codes(bad)).toContain(code);
    expect(bad.usable).toBe(false);
  });

  it('says when a side is reached too shallowly', () => {
    expect(codes(change((i) => (i.tools[0]!.tool.stickOut = 6)))).toContain('limited-by-stick-out');
    expect(codes(change((i) => (i.mill.travel.z.min = -56)))).toContain('limited-by-travel');
  });
});

describe('a second tool', () => {
  /** A block with a slot across it, 2 wide and 5 deep. */
  const slotted = new Float32Array([...block([0, 0, 0], [20, 16, 5]), ...block([0, 0, 5], [20, 7, 10]), ...block([0, 9, 5], [20, 16, 10])]);
  const small = { ...input.tools[0]!, tool: { ...input.tools[0]!.tool, number: 2, diameter: 1.5, cuttingLength: 8 } };
  const slot = (edit: (i: PlanInput) => void = () => {}) =>
    change((i) => {
      i.triangles = slotted;
      i.tools.push(structuredClone(small));
      edit(i);
    });
  const middle = (p: ReturnType<typeof plan>) => Math.min(...p.sides.map((s) => s.heights.at(input.stock.centre[0], input.stock.centre[1])));

  it('cuts only what the first one could not reach', () => {
    const one = change((i) => (i.triangles = slotted));
    const both = slot();
    expect(middle(one)).toBeCloseTo(one.stock[5] - 1, 2);
    expect(middle(both)).toBeCloseTo(both.stock[5] - 6, 2);
    expect(both.usable).toBe(true);
    expect(both.sides.map((s) => s.tool)).toEqual([1, 2]);
    const [x, y] = input.stock.centre;
    for (const m of both.sides[1]!.path)
      if (m.kind === 'feed' && m.z < both.part[5] - 0.01) expect([Math.abs(m.x - x) < 11.5, Math.abs(m.y - y) < 0.5]).toEqual([true, true]);
  });

  it('keeps a shank wider than the cutter out of the slot', () => {
    const wide = slot((i) => Object.assign(i.tools[1]!.tool, { cuttingLength: 3, shankDiameter: 3 }));
    expect(middle(wide)).toBeGreaterThan(wide.part[5] - 3.01);
    expect(middle(wide)).toBeLessThan(wide.part[5] - 1);
  });

  it('follows the settings of the finishing passes', () => {
    const count = (p: ReturnType<typeof plan>, wanted: string) => {
      let stage = '';
      return p.sides[0]!.path.filter((m) => (m.kind === 'stage' ? ((stage = m.stage), false) : m.kind === 'feed' && stage === wanted)).length;
    };
    const normal = change(() => {});
    const with_ = (edit: Partial<NonNullable<(typeof input)['tools'][number]['cutting']['finish']>>) => change((i) => Object.assign(i.tools[0]!.cutting.finish!, edit));
    expect(count(with_({ sidewaysStep: 0.15 }), 'flats')).toBeGreaterThan(count(normal, 'flats'));
    // on a slope, shallower passes leave smaller steps
    const slope = new Float32Array(block([0, 0, 0], [20, 16, 10])).map((v, i, all) => (i % 3 === 0 && all[i + 2]! > 5 ? 5 + v / 2 : v));
    const lengthAt = (depth: number) => count(change((i) => ((i.triangles = slope), (i.tools[0]!.cutting.finish!.depth = depth))), 'walls');
    expect(lengthAt(0.25)).toBeGreaterThan(lengthAt(1) * 1.5);
  });

  it('keeps a shank as wide as the cutter from rubbing on a tall wall', () => {
    const off = (p: ReturnType<typeof plan>) => p.findings.find((f) => f.code === 'kept-off-walls')?.values?.gap ?? 0;
    const short = change((i) => (i.tools[0]!.tool.cuttingLength = 4));
    expect(off(short)).toBeGreaterThan(0);
    expect(off(change((i) => (i.tools[0]!.tool.cuttingLength = 25)))).toBe(0);
  });

  it('is reported when it has nothing to do, or the number of another tool', () => {
    expect(codes(change((i) => i.tools.push({ ...small, tool: { ...i.tools[0]!.tool, number: 2 } })))).toContain('tool-not-needed');
    const same = slot((i) => (i.tools[1]!.tool.number = 1));
    expect(codes(same)).toContain('same-tool-number');
    expect(same.usable).toBe(false);
  });
});

it('turns each side of the part towards the tool', () => {
  const towardsTool = (tilt: number, turn: number, p: [number, number, number]) => apply(poseAt(holding, [tilt, turn]), ...p)[2];
  expect(towardsTool(90, 0, [0, 0, 1])).toBe(1);
  expect(towardsTool(0, 0, [0, -1, 0])).toBe(1);
  expect(towardsTool(0, 270, [1, 0, 0])).toBe(1);
  expect(towardsTool(0, 180, [0, 1, 0])).toBe(1);
  expect(towardsTool(0, 90, [-1, 0, 0])).toBe(1);
});
