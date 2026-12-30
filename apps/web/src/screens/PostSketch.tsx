import { isRound } from '@metal-made/catalog';
import type { SettledJob } from '@metal-made/job';
import text from '../config/text.json';
import settings from '../config/viewer.json';
import { fill, showNumber } from '../ui/format';
import { Box, Size, Word } from './drawing';
import { heightOf, Sketch } from './Sketch';

const t = text.plan.guide;
const { jaws: JAWS, above: ABOVE, beside: BESIDE, holder: HOLDER, shift: SHIFT, below: BELOW } = settings.sketch.post;
const mm = (v: number) => `${showNumber(v, 1)} mm`;

/** The part on its post, with the holder that has to pass above the jaws while the tool cuts below the part. */
export function PostSketch({ settled, active }: { settled: SettledJob; active: 'width' | 'height' }) {
  const { width, height, thin, limits } = settled.post!;
  const half = settled.partSize[0] / 2;
  const blank = settled.measured.stockX / 2;
  // the holder that comes nearest to the jaws
  const { tool, holder, measured } = settled.tools.reduce((a, b) => (b.holder.nutRadius.value + b.tool.diameter.value / 2 > a.holder.nutRadius.value + a.tool.diameter.value / 2 ? b : a));
  const radius = tool.diameter.value / 2;
  const nut = holder.nutRadius.value;
  const axis = height - radius;
  const tip = width / 2;
  const back = tip + measured.stickOut;
  const cutting = Math.min(tool.cuttingLength.value, measured.stickOut);
  const x0 = -Math.max(half, blank) - BESIDE;
  const across = Math.max(back + HOLDER - x0, (height + JAWS + ABOVE) / heightOf(1), (axis + nut + JAWS) / heightOf(1));
  const [right, top] = [x0 + across, heightOf(across) - JAWS];
  const low = height < limits.height.warns;
  return (
    <Sketch from={[x0, -JAWS]} width={across} label={fill(t.post, { width: showNumber(width, 1), height: showNumber(height, 1) })}>
      <Box of={[-blank, -JAWS * 2, blank, 0]} kind="blank" />
      <Box of={[-half, 0, half, Math.max(0, height - thin)]} kind="blank" />
      <Box of={[-tip, Math.max(0, height - thin), tip, height]} kind="blank" />
      <Box of={[-half, height, half, height + settled.partSize[2]]} kind="part" />
      <Box of={[x0 - BESIDE, -JAWS * 2, -blank, 0]} kind="vise" />
      <Box of={[blank, -JAWS * 2, right + BESIDE, 0]} kind="vise" />
      <Box of={[back, axis - nut, right + BESIDE, axis + nut]} kind={low ? 'holder low' : 'holder'} />
      <Box of={[tip + cutting, axis - tool.shankDiameter.value / 2, back, axis + tool.shankDiameter.value / 2]} kind="tool" />
      {isRound(tool) && <circle className="shape tool" cx={tip + radius} cy={-axis} r={radius} />}
      <Box of={[tip + (isRound(tool) ? radius : 0), axis - radius, tip + cutting, axis + radius]} kind="tool" />
      <Word at={[0, Math.min(height + settled.partSize[2] / 2, (height + top) / 2)]}>{t.part}</Word>
      <Word at={[(back + right) / 2, axis]} kind="on-holder">
        {t.holder}
      </Word>
      <Word at={[blank + BESIDE / 2, -JAWS / 2]} kind="aside">{settled.bar ? t.collet : t.vise}</Word>
      {active === 'width' && <Size from={[-tip, height - thin]} to={[tip, height - thin]} shift={[0, -BELOW * heightOf(across)]} size={heightOf(across)}>{mm(width)}</Size>}
      {active === 'height' && <Size from={[half, 0]} to={[half, height]} shift={[across * SHIFT, 0]} size={heightOf(across)}>{mm(height)}</Size>}
    </Sketch>
  );
}
