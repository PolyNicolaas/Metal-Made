import { isRound } from '@metal-made/catalog';
import type { CuttingValue, SettledTool } from '@metal-made/job';
import type { ReactNode } from 'react';
import text from '../config/text.json';
import settings from '../config/viewer.json';
import { fill, showNumber } from '../ui/format';
import { Box, Size, Word, type Pair } from './drawing';
import { heightOf, Shape, Sketch } from './Sketch';
import { between, heightAfter, lookAt, type Pass } from './swept';

const t = text.plan.guide;
const { samples: SAMPLES, most: MOST, hair: HAIR, rough: ROUGH, finish: FINISH } = settings.sketch;
const PERCENT = 100;
/** Above the last pass that is worked out, the material just goes on. */
const upTo = (most: number, h: (x: number) => number) => (x: number) => Math.min(h(x), most);
const mm = (v: number) => showNumber(v, 2);
const ofTool = (share: number, amount: number) => fill(t.ofTool, { share: showNumber(share * PERCENT, 0), amount: mm(amount) });

interface Props {
  tool: SettledTool;
  /** The setting that gets its size in the drawing. */
  active: CuttingValue;
  /** The settings that count for this material and job. */
  used: CuttingValue[];
}

/** Passes beside each other, from the first middle to the right. */
const row = (first: number, step: number, tip: number, until: number): Pass[] => Array.from({ length: Math.min(MOST, 1 + Math.max(0, Math.ceil((until - first) / step))) }, (_, k) => ({ middle: first + k * step, tip }));

/** The tool with its left side at `left`, and its tip at a height. It goes on past the top of the drawing. */
function Tool({ left, tip, top, radius, round, name }: { left: number; tip: number; top: number; radius: number; round: boolean; name: Pair }) {
  const low = round ? tip + radius : tip;
  return (
    <>
      {round && <circle className="shape tool" cx={left + radius} cy={-low} r={radius} />}
      <Box of={[left, low, left + 2 * radius, Math.max(low, top) + radius]} kind="tool" />
      <Word at={name} kind="on-tool">
        {t.tool}
      </Word>
    </>
  );
}

/** A rough pass beside a wall and above a floor of the part, with what it cuts next and what it leaves. */
export function RoughSketch({ tool: { tool, cutting }, active, used }: Props) {
  const diameter = tool.diameter.value;
  const end = { radius: diameter / 2, round: isRound(tool) };
  const walls = used.includes('leaveWalls') ? cutting.leaveWalls : 0;
  const flats = used.includes('leaveFlats') ? cutting.leaveFlats : 0;
  const depth = cutting.depthPerPass;
  const step = cutting.sidewaysStep * diameter;
  const x0 = -ROUGH.part * diameter;
  // as large as it can be, unless a value asks for more room
  const width = Math.max(ROUGH.wide * diameter, walls + step + diameter - x0, ((depth + flats) * 2) / (1 - ROUGH.floor - ROUGH.walls));
  const height = heightOf(width);
  const [y0, right, top] = [-ROUGH.floor * height, x0 + width, height * (1 - ROUGH.floor)];

  const nearest = walls + end.radius;
  const layers: Pass[] = Array.from({ length: Math.min(MOST, Math.ceil(top / depth)) }, (_, i) => row(nearest, end.radius, flats + (i + 1) * depth, right)).flat();
  const done = [...layers, ...row(nearest + step, step, flats, right)];
  const [now, next] = [heightAfter(done, end), heightAfter([...done, { middle: nearest, tip: flats }], end)];
  const xs = lookAt(0, right, [walls, walls + step], SAMPLES, HAIR * width);
  const size = height;
  const beside = -ROUGH.beside * diameter;
  const above = flats + depth;
  const sizes: Partial<Record<CuttingValue, ReactNode>> = {
    depthPerPass: <Size from={[walls, flats]} to={[walls, above]} shift={[beside - walls, 0]} size={size} before>{`${mm(depth)} mm`}</Size>,
    sidewaysStep: <Size from={[walls, above]} to={[walls + step, above]} shift={[0, ROUGH.above * height]} size={size}>{ofTool(cutting.sidewaysStep, step)}</Size>,
    leaveWalls: <Size from={[0, above]} to={[walls, above]} shift={[0, ROUGH.walls * (top - above)]} size={size}>{`${mm(walls)} mm`}</Size>,
    leaveFlats: <Size from={[walls, 0]} to={[walls, flats]} shift={[beside - walls, 0]} size={size} before>{`${mm(flats)} mm`}</Size>,
  };
  return (
    <Sketch from={[x0, y0]} width={width} label={fill(t.rough, { sideways: mm(step), depth: mm(depth), walls: mm(walls), flats: mm(flats) })}>
      <Shape points={between(xs, upTo(top + height, next), () => 0)} kind="left" />
      <Shape points={between(xs, upTo(top + height, now), upTo(top + height, next))} kind="next" />
      <Shape points={[[x0 - width, y0 - height], [x0 - width, top + height], [0, top + height], [0, 0], [right + width, 0], [right + width, y0 - height]]} kind="part" />
      <Tool left={walls + step} tip={flats} top={top} {...end} name={[walls + step + end.radius, (above + top) / 2]} />
      <Word at={[(walls + right) / 2, y0 / 2]}>{t.part}</Word>
      {sizes[active]}
    </Sketch>
  );
}

/** The end of the tool on a flat face, beside a slope that its passes left steps on. */
export function FinishSketch({ tool: { tool, cutting }, active, used }: Props) {
  const diameter = tool.diameter.value;
  const end = { radius: diameter / 2, round: isRound(tool) };
  const flat = used.includes('finishStep');
  const flats = flat ? cutting.leaveFlats : 0;
  const step = flat ? cutting.finishStep * diameter : 0;
  const depth = cutting.finishDepth;
  const gap = FINISH.gap * diameter;
  const x0 = -FINISH.part * diameter;
  const width = Math.max(FINISH.wide * diameter, gap + step + end.radius - x0, (FINISH.steps * depth) / heightOf(1));
  const height = heightOf(width);
  const [y0, right, top] = [-FINISH.floor * height, x0 + width, height * (1 - FINISH.floor)];

  const angle = (FINISH.slope * Math.PI) / 180;
  const slope = (y: number) => -y / Math.tan(angle);
  const design = (x: number) => Math.max(0, -x * Math.tan(angle));
  // a round end touches the slope beside its middle, a flat one with its lowest corner
  const onSlope = Array.from({ length: Math.ceil(top / depth) + 2 }, (_, i): Pass => {
    const tip = (i + 1) * depth;
    return { tip, middle: end.round ? slope(tip + end.radius) + end.radius / Math.sin(angle) : slope(tip) + end.radius };
  });
  const xs = lookAt(x0, 0, end.round ? [] : onSlope.map(({ tip }) => slope(tip)), SAMPLES, HAIR * width);

  const first = gap + step + end.radius;
  const done = flat ? row(first, step, 0, right) : [];
  const floor = lookAt(0, right, [gap, gap + step], SAMPLES, HAIR * width);
  const [now, next] = [upTo(flats, heightAfter(done, end)), upTo(flats, heightAfter([...done, { middle: first - step, tip: 0 }], end))];
  const mid = Math.max(1, Math.round(top / 2 / depth)) * depth;
  const label = [fill(t.finish, { depth: mm(depth) }), flat && fill(t.finishFlat, { sideways: mm(step) })].filter(Boolean).join(' ');
  return (
    <Sketch from={[x0, y0]} width={width} label={label}>
      <Shape points={between(xs, upTo(top + height, heightAfter(onSlope, end)), design)} kind="steps" />
      {flat && <Shape points={between(floor, next, () => 0)} kind="left" />}
      {flat && <Shape points={between(floor, now, next)} kind="next" />}
      <Shape points={[[x0 - width, y0 - height], [x0 - width, design(x0 - width)], [0, 0], [right + width, 0], [right + width, y0 - height]]} kind="part" />
      <Tool left={gap + step} tip={0} top={top} {...end} name={[(gap + step + Math.min(right, gap + step + diameter)) / 2, top / 2]} />
      <Word at={[(x0 + right) / 2, y0 / 2]}>{t.part}</Word>
      {active === 'finishDepth' && <Size from={[slope(mid), mid]} to={[slope(mid), mid + depth]} shift={[FINISH.beside * diameter, 0]} size={height}>{`${mm(depth)} mm`}</Size>}
      {active === 'finishStep' && flat && <Size from={[gap, flats]} to={[gap + step, flats]} shift={[0, ROUGH.above * height]} size={height}>{ofTool(cutting.finishStep, step)}</Size>}
    </Sketch>
  );
}
