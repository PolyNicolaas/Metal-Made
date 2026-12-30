import { isRound } from '@metal-made/catalog';
import type { CuttingValue, SettledTool } from '@metal-made/job';
import type { ReactNode } from 'react';
import text from '../config/text.json';
import settings from '../config/viewer.json';
import { fill, showNumber } from '../ui/format';
import { Line, Size, Word } from './drawing';
import { heightOf, Sketch } from './Sketch';
import { Arrow, behind, Block, EndMill } from './solid';

const t = text.plan.pictures;
const S = settings.sketch.stock;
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
function OnStock({ tool: { tool, cutting }, says, deep: far, children }: Props & { says: string; deep: number; children: (place: Place) => ReactNode }) {
  const wide = tool.diameter.value;
  const depth = cutting.depthPerPass;
  // as large as it can be, unless the layer is thicker than that leaves room for
  const width = Math.max(S.wide * wide, (depth * S.thickest) / heightOf(1));
  const height = heightOf(width);
  const place: Place = { height, right: width * S.block, cut: width * S.cut, low: -height * S.below, deep: wide * far };
  const { cut, right, low, deep } = place;
  const [middle, tip] = behind([cut + wide / 2, -depth], deep / 2);
  const bottom = low - height * S.under;
  const arrow = (height + bottom) * S.arrow;
  return (
    <Sketch from={[-width * S.before, bottom]} width={width} label={says}>
      <Block of={[0, low, right, -depth]} deep={deep} kind="stock" />
      {children(place)}
      <EndMill at={[middle, tip]} radius={wide / 2} round={isRound(tool)} cutting={tool.cuttingLength.value} length={height * 2} />
      <Arrow from={[middle - wide * 0.7, arrow]} to={[middle - wide * 1.45, arrow]} size={height * 0.07} />
      <Word at={[right / 2, low + (height * S.name) / 2]}>{t.block}</Word>
      <Word at={[middle + wide * 0.62, arrow]} kind="aside">
        {t.tool}
      </Word>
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

/** The row that comes next, beside those that are done. */
function SidewaysPicture({ tool }: Props) {
  const { sidewaysStep: share, depthPerPass: depth } = tool.cutting;
  const step = share * tool.tool.diameter.value;
  const amounts = { share: showNumber(share * PERCENT, 0), amount: showNumber(step, 2) };
  return (
    <OnStock tool={tool} deep={S.rowDeep} says={fill(t.sidewaysStep.label, amounts)}>
      {({ height, right, cut, deep }) => (
        <>
          {Array.from({ length: Math.min(S.layers, Math.ceil((right - cut) / step) - 1) }, (_, i) => cut + (i + 1) * step).map((x) => (
            <Line key={x} from={[x, -depth]} to={behind([x, -depth], deep)} kind="row" />
          ))}
          <Block of={[0, -depth, cut - step, 0]} deep={deep} kind="stock" />
          <Block of={[cut - step, -depth, cut, 0]} deep={deep} kind="taken" />
          <Size from={[cut - step, -depth]} to={[cut, -depth]} shift={[0, -height * S.under * 4]} size={height}>
            {fill(t.share, amounts)}
          </Size>
        </>
      )}
    </OnStock>
  );
}

/** One picture for each setting, with only what that setting changes in it. */
export const cutPictures: Partial<Record<CuttingValue, { Picture: (props: Props) => ReactNode; says: string }>> = {
  depthPerPass: { Picture: DepthPicture, says: t.depthPerPass.says },
  sidewaysStep: { Picture: SidewaysPicture, says: t.sidewaysStep.says },
};
