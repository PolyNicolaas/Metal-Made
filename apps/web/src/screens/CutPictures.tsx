import { isRound } from '@metal-made/catalog';
import type { CuttingValue, SettledTool } from '@metal-made/job';
import type { ReactNode } from 'react';
import text from '../config/text.json';
import settings from '../config/viewer.json';
import { fill, showNumber } from '../ui/format';
import { Line, Size, Word, type Pair } from './drawing';
import { heightOf, Sketch } from './Sketch';
import { Arrow, behind, Block, EndMill, Front, Under } from './solid';
import { heightAfter, lookAt } from './swept';

const t = text.plan.pictures;
const S = settings.sketch.stock;
const { wall: W, flat: F, slope: P, samples: SAMPLES, most: MOST, hair: HAIR } = settings.sketch;
const PERCENT = 100;

interface Props {
  tool: SettledTool;
}
/** Where things are in the drawing, in millimetres. The top of the block is at zero. */
interface Place {
  height: number;
  /** The right side of the block, and where the cut has come. Its left side is at zero. */
  right: number;
  cut: number;
  /** The bottom of the block, and how far it goes back. */
  low: number;
  deep: number;
}

/** A tool that has cut the right part of a block down by one pass. */
function OnStock({ tool: { tool, cutting }, says, deep: far, sized, face = false, children }: Props & { says: string; deep: number; /** Shows how wide the tool is. */ sized?: boolean; /** Whether it finishes a flat face of the part, rather than cutting the block down. */ face?: boolean; children: (place: Place) => ReactNode }) {
  const wide = tool.diameter.value;
  const depth = face ? cutting.leaveFlats : cutting.depthPerPass;
  // as large as it can be, unless the layer is thicker than that leaves room for
  const width = Math.max((face ? settings.sketch.finishWide : S.wide) * wide, (depth * S.thickest) / heightOf(1));
  const height = heightOf(width);
  const place: Place = { height, right: width * S.block, cut: width * S.cut, low: -height * S.below, deep: wide * far };
  const { cut, right, low, deep } = place;
  const [middle, tip] = behind([cut + wide / 2, -depth], deep / 2);
  const bottom = low - height * S.under;
  const arrow = (height + bottom) * S.arrow;
  const [across, tick] = [arrow - height * S.lineBelow, height * S.tick];
  return (
    <Sketch from={[-width * (sized ? S.beforeRows : S.before), bottom]} width={width} label={says}>
      <Block of={[0, low, right, -depth]} deep={deep} kind={face ? 'made' : 'stock'} />
      {children(place)}
      <EndMill at={[middle, tip]} radius={wide / 2} round={isRound(tool)} cutting={tool.cuttingLength.value} length={height * 2} />
      <Arrow from={[middle - wide * 0.7, arrow]} to={[middle - wide * 1.45, arrow]} size={height * 0.07} />
      <Word at={[right / 2, low + (height * S.name) / 2]}>{face ? t.part : t.block}</Word>
      <Word at={[middle + wide * 0.62, arrow]} kind="aside">
        {t.tool}
      </Word>
      {sized && (
        <>
          <Line from={[middle - wide / 2, across]} to={[middle + wide / 2, across]} kind="width" />
          {[-1, 1].map((side) => (
            <Line key={side} from={[middle + (side * wide) / 2, across - tick]} to={[middle + (side * wide) / 2, across + tick]} kind="width" />
          ))}
          <Word at={[middle + wide * 0.62, across]} kind="aside">
            {`${showNumber(wide, 3)} mm`}
          </Word>
        </>
      )}
    </Sketch>
  );
}

/** The layer that this pass takes off, with the layers that follow below it. */
function DepthPicture({ tool }: Props) {
  const depth = tool.cutting.depthPerPass;
  const amount = `${showNumber(depth, 2)} mm`;
  return (
    <OnStock tool={tool} deep={S.deep} says={fill(t.depthPerPass.label, { amount })}>
      {({ height, right, cut, low, deep }) => {
        const layers = Math.min(S.layers, Math.max(0, Math.floor((-low - height * S.name) / depth - 1)));
        return (
          <>
            {Array.from({ length: layers }, (_, i) => -(i + 2) * depth).map((y) => (
              <Line key={y} from={[0, y]} to={[right, y]} kind="layer" />
            ))}
            <Block of={[0, -depth, cut, 0]} deep={deep} kind="taken" />
            <Size from={[0, -depth]} to={[0, 0]} shift={[-height * S.beside, 0]} size={height} before>
              {amount}
            </Size>
          </>
        );
      }}
    </OnStock>
  );
}

type Row = 'sidewaysStep' | 'finishStep';
const rowOf = ({ tool, cutting }: SettledTool, of: Row) => ({ share: showNumber(cutting[of] * PERCENT, 1), wide: showNumber(tool.diameter.value, 3), amount: showNumber(cutting[of] * tool.diameter.value, 2) });

/** The row that comes next, beside those that are done. */
function RowPicture({ tool, of }: Props & { of: Row }) {
  const face = of === 'finishStep';
  const depth = face ? tool.cutting.leaveFlats : tool.cutting.depthPerPass;
  const step = tool.cutting[of] * tool.tool.diameter.value;
  const amounts = rowOf(tool, of);
  return (
    <OnStock tool={tool} deep={S.rowDeep} sized face={face} says={fill(t[of].label, amounts)}>
      {({ height, right, cut, deep }) => (
        <>
          {Array.from({ length: Math.min(S.rows, Math.ceil((right - cut) / step) - 1) }, (_, i) => cut + (i + 1) * step).map((x) => (
            <Line key={x} from={[x, -depth]} to={behind([x, -depth], deep)} kind="row" />
          ))}
          <Block of={[0, -depth, cut - step, 0]} deep={deep} kind="stock" />
          <Block of={[cut - step, -depth, cut, 0]} deep={deep} kind="taken" />
          <Size from={[cut - step, -depth]} to={[cut, -depth]} shift={[0, -height * S.under * 4]} size={height}>
            {`${amounts.amount} mm`}
          </Size>
        </>
      )}
    </OnStock>
  );
}

/** A wall of the part with the skin that stays on it, and the tool beside it. Nearer than the others, because a skin is thin. */
function WallsPicture({ tool: { tool, cutting } }: Props) {
  const wide = tool.diameter.value;
  const skin = cutting.leaveWalls;
  const width = Math.max(W.wide * wide, skin * W.thickest + wide / (W.block - W.part / W.wide));
  const height = heightOf(width);
  const [left, right, high, low] = [-W.part * wide, -W.part * wide + W.block * width, W.high * height, -W.below * height];
  const deep = wide * W.deep;
  const [middle, tip] = behind([skin + wide / 2, 0], deep / 2);
  const amount = showNumber(skin, 2);
  return (
    <Sketch from={[left - W.before * width, low - W.under * height]} width={width} label={fill(t.leaveWalls.label, { amount })}>
      <Block of={[left, low, right, 0]} deep={deep} kind="made" />
      <Block of={[left, 0, 0, high]} deep={deep} kind="made" />
      <Front of={[[left, low], [left, high], [0, high], [0, 0], [right, 0], [right, low]]} kind="made" />
      <Block of={[0, 0, skin, high]} deep={deep} kind="taken" />
      <EndMill at={[middle, tip]} radius={wide / 2} round={isRound(tool)} cutting={tool.cuttingLength.value} length={height * 2} />
      <Size from={[0, 0]} to={[skin, 0]} shift={[0, -W.sizeBelow * height]} size={height}>
        {`${amount} mm`}
      </Size>
      <Word at={[left / 2, high / 2]}>{t.part}</Word>
      {[t.tool, t.close].map((words, i) => (
        <Word key={words} at={[middle + wide * 0.55, height * (W.names - i * W.line)]} kind="aside">
          {words}
        </Word>
      ))}
    </Sketch>
  );
}

/** A level face of the part, with the skin that stays on it. */
function FlatsPicture({ tool: { tool, cutting } }: Props) {
  const wide = tool.diameter.value;
  const skin = cutting.leaveFlats;
  const width = Math.max(F.wide * wide, (skin * F.thickest) / heightOf(1));
  const height = heightOf(width);
  const [right, low, deep] = [F.block * width, -F.below * height, wide * F.deep];
  const [middle, tip] = behind([F.tool * width, skin], deep / 2);
  const amount = showNumber(skin, 2);
  return (
    <Sketch from={[-F.before * width, low - F.under * height]} width={width} label={fill(t.leaveFlats.label, { amount })}>
      <Block of={[0, low, right, 0]} deep={deep} kind="made" />
      <Block of={[0, 0, right, skin]} deep={deep} kind="taken" />
      <EndMill at={[middle, tip]} radius={wide / 2} round={isRound(tool)} cutting={tool.cuttingLength.value} length={height * 2} />
      <Size from={[0, 0]} to={[0, skin]} shift={[-F.beside * height, 0]} size={height} before>
        {`${amount} mm`}
      </Size>
      <Word at={[right / 2, low + F.name * height]}>{t.part}</Word>
      {[t.tool, t.close].map((words, i) => (
        <Word key={words} at={[middle + wide * 0.55, height * (F.names - i * F.line)]} kind="aside">
          {words}
        </Word>
      ))}
    </Sketch>
  );
}

/** A slope of the part, with the stairs that level passes leave on it. */
function StairsPicture({ tool: { tool, cutting } }: Props) {
  const wide = tool.diameter.value;
  const depth = cutting.finishDepth;
  const end = { radius: wide / 2, round: isRound(tool) };
  const width = Math.max(P.wide * wide, (P.steps * depth) / P.high / heightOf(1));
  const height = heightOf(width);
  const [high, low, deep] = [P.high * height, -P.below * height, wide * P.deep];
  const angle = (P.angle * Math.PI) / 180;
  const foot = high / Math.tan(angle);
  // the slope runs from the edge of the level top, at `edge`, down to zero
  const [left, edge, right] = [-foot - P.plateau * width, -foot, P.block * width - foot - P.plateau * width];
  const design = (x: number) => Math.min(high, Math.max(0, -x * Math.tan(angle)));
  const slope = (y: number) => -y / Math.tan(angle);
  // a round end touches the slope beside its middle, a flat one with its lowest corner
  const passes = Array.from({ length: Math.min(MOST, Math.ceil(high / depth)) }, (_, i) => {
    const tip = i * depth;
    return { tip, middle: end.round ? slope(tip + end.radius) + end.radius / Math.sin(angle) : slope(tip) + end.radius };
  });
  const after = heightAfter(passes, end);
  const xs = lookAt(edge, end.round ? passes[0]!.middle : 0, end.round ? [] : passes.map(({ tip }) => slope(tip)), SAMPLES, HAIR * width);
  const stairs = xs.map((x): Pair => [x, Math.max(design(x), Math.min(high, after(x)))]);
  const step = Math.max(0, Math.round(high / 2 / depth) - 1) * depth;
  const [middle, tip] = behind([end.round ? end.radius * Math.tan(angle / 2) : end.radius, 0], deep / 2);
  const amount = showNumber(depth, 2);
  return (
    <Sketch from={[left - P.before * width, low - P.under * height]} width={width} label={fill(t.finishDepth.label, { amount })}>
      <Under top={[[left, high], [edge, high], [0, 0], [right, 0], [right, low]]} base={[[left, low]]} deep={deep} kind="made" />
      <Under top={stairs} base={[[0, 0]]} deep={deep} kind="taken" steepness={Math.tan(angle)} />
      <EndMill at={[middle, tip]} radius={end.radius} round={end.round} cutting={tool.cuttingLength.value} length={height * 2} />
      <Size from={[slope(step), step]} to={[slope(step), step + depth]} shift={[-P.beside * width, 0]} size={height} before>
        {`${amount} mm`}
      </Size>
      <Word at={[(left + right) / 2, low / 2]}>{t.part}</Word>
    </Sketch>
  );
}

/** One picture for each setting, with only what that setting changes in it. */
export const cutPictures: Record<Exclude<CuttingValue, 'spindle' | 'feed' | 'plunge' | 'rampAngle'>, { Picture: (props: Props) => ReactNode; says: (tool: SettledTool) => string }> = {
  depthPerPass: { Picture: DepthPicture, says: () => t.depthPerPass.says },
  sidewaysStep: { Picture: (props) => <RowPicture {...props} of="sidewaysStep" />, says: (tool) => fill(t.sidewaysStep.says, rowOf(tool, 'sidewaysStep')) },
  leaveWalls: { Picture: WallsPicture, says: () => t.leaveWalls.says },
  leaveFlats: { Picture: FlatsPicture, says: () => t.leaveFlats.says },
  finishDepth: { Picture: StairsPicture, says: () => t.finishDepth.says },
  finishStep: { Picture: (props) => <RowPicture {...props} of="finishStep" />, says: (tool) => fill(t.finishStep.says, rowOf(tool, 'finishStep')) },
};
