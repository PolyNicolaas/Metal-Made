import { isRound } from '@metal-made/catalog';
import type { SettledTool } from '@metal-made/job';
import text from '../config/text.json';
import settings from '../config/viewer.json';
import { fill, showNumber } from '../ui/format';
import { Line, Size, Word } from './drawing';
import { heightOf, Sketch } from './Sketch';
import { Arrow, behind, Block, EndMill } from './solid';

const t = text.plan.pictures;
const D = settings.sketch.depth;

/** A block that the tool takes a layer off, with the layers that follow below it. */
export function DepthPicture({ tool: { tool, cutting } }: { tool: SettledTool }) {
  const wide = tool.diameter.value;
  const depth = cutting.depthPerPass;
  // as large as it can be, unless the layer is thicker than that leaves room for
  const width = Math.max(D.wide * wide, (depth * D.thickest) / heightOf(1));
  const height = heightOf(width);
  const deep = wide * D.deep;
  const [left, right, cut] = [0, width * D.block, width * D.cut];
  const low = -height * D.below;
  const x0 = -width * D.before;
  const [middle, tip] = behind([cut + wide / 2, -depth], deep / 2);
  const amount = `${showNumber(depth, 2)} mm`;
  const layers = Array.from({ length: Math.min(D.layers, Math.max(0, Math.floor((-low - height * D.name) / depth - 1))) }, (_, i) => -(i + 2) * depth);
  const top = height + low - height * D.under;
  return (
    <Sketch from={[x0, low - height * D.under]} width={width} label={`${fill(t.depth.label, { amount })} ${t.depth.says}`}>
      <Block of={[left, low, right, -depth]} deep={deep} kind="stock" />
      {layers.map((y) => (
        <Line key={y} from={[left, y]} to={[right, y]} kind="layer" />
      ))}
      <Block of={[left, -depth, cut, 0]} deep={deep} kind="taken" />
      <EndMill at={[middle, tip]} radius={wide / 2} round={isRound(tool)} cutting={tool.cuttingLength.value} length={height * 2} />
      <Arrow from={[middle - wide * 0.7, top * D.arrow]} to={[middle - wide * 1.45, top * D.arrow]} size={height * 0.07} />
      <Size from={[left, -depth]} to={[left, 0]} shift={[-width * D.beside, 0]} size={height} before>
        {amount}
      </Size>
      <Word at={[(left + right) / 2, low + (height * D.name) / 2]}>{t.block}</Word>
      <Word at={[middle + wide * 0.62, top * D.arrow]} kind="aside">
        {t.tool}
      </Word>
    </Sketch>
  );
}
