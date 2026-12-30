import { isRound } from '@metal-made/catalog';
import type { SettledJob } from '@metal-made/job';
import text from '../config/text.json';
import settings from '../config/viewer.json';
import { fill, showNumber } from '../ui/format';
import { Size, Word } from './drawing';
import { heightOf, Sketch } from './Sketch';
import { Arrow, behind, Block, LyingTool } from './solid';

const t = text.plan.pictures;
const P = settings.sketch.post;

/** The part on its post in the vise, all as simple blocks. For the width it shows the push of the tool, for the height the holder that has to pass. */
export function PostPicture({ settled, of }: { settled: SettledJob; of: 'postWidth' | 'postHeight' }) {
  const { width, height, thin, limits } = settled.post!;
  const forHeight = of === 'postHeight';
  const half = settled.partSize[0] / 2;
  const blank = settled.measured.stockX / 2;
  // the holder that comes nearest to the jaws
  const { tool, holder, measured } = settled.tools.reduce((a, b) => (b.holder.nutRadius.value + b.tool.diameter.value / 2 > a.holder.nutRadius.value + a.tool.diameter.value / 2 ? b : a));
  const radius = tool.diameter.value / 2;
  const nut = holder.nutRadius.value;
  // the blocks go back only a little further than the post, so that the part doesn't hide it
  const deep = { vise: width + P.around + P.vise, part: width + P.around, post: width };
  const back = (of: keyof typeof deep) => (deep.vise - deep[of]) / 2;
  const [tipX, axis] = behind([width / 2, height - radius], deep.vise / 2);

  const x0 = -Math.max(half, blank) - (forHeight ? P.beside : P.jawWide);
  const reach = forHeight ? tipX + measured.stickOut + P.holder : blank + P.right + behind([0, 0], deep.vise)[0];
  const above = Math.min(settled.partSize[2], P.above);
  const across = Math.max(reach - x0, (P.jaws + height + above + behind([0, 0], deep.vise)[1] + P.vise) / heightOf(1), forHeight ? (axis + nut + P.jaws) / heightOf(1) : 0);
  const [size, right] = [heightOf(across), x0 + across];
  const foot = Math.max(0, height - thin);
  const amount = showNumber(forHeight ? height : width, 1);
  const [front] = [behind([0, 0], back('part'))];
  const [postLeft, postLow] = behind([-width / 2, foot], back('post'));
  return (
    <Sketch from={[x0, -P.jaws]} width={across} label={fill(t[of].label, { amount })}>
      <Block of={[x0 - P.jawWide, -P.jaws * 2, -blank, 0]} deep={deep.vise} kind="held" />
      <Block of={[-blank, -P.jaws * 2, blank, 0]} deep={deep.vise} kind="stock" />
      <Block of={[blank, -P.jaws * 2, forHeight ? right + P.jawWide : blank + P.jawWide, 0]} deep={deep.vise} kind="held" />
      {foot > 0 && <Block of={[-half, 0, half, foot]} deep={deep.part} back={back('part')} kind={forHeight ? 'taken' : 'stock'} />}
      {thin > 0 && <Block of={[-width / 2, foot, width / 2, height]} deep={deep.post} back={back('post')} kind="taken" />}
      {forHeight && <LyingTool at={[tipX, axis]} radius={radius} round={isRound(tool)} cutting={tool.cuttingLength.value} stickOut={measured.stickOut} nut={nut} holder={across} low={height < limits.height.warns} />}
      <Block of={[-half, height, half, height + settled.partSize[2]]} deep={deep.part} back={back('part')} kind="made" />
      <Word at={[front[0], front[1] + height + above / 2]}>{t.part}</Word>
      {forHeight ? (
        <>
          <Size from={[-half + front[0], front[1]]} to={[-half + front[0], front[1] + height]} shift={[-P.shift * across, 0]} size={size} before>
            {`${amount} mm`}
          </Size>
          <Word at={[(tipX + measured.stickOut + right) / 2, axis]} kind="on-holder">
            {t.holder}
          </Word>
          <Word at={[(x0 - blank) / 2, -P.jaws / 2]}>{settled.bar ? t.collet : t.vise}</Word>
        </>
      ) : (
        <>
          <Size from={[postLeft, postLow]} to={[postLeft + width, postLow]} shift={[0, -size * settings.sketch.wall.sizeBelow]} size={size}>
            {`${amount} mm`}
          </Size>
          <Arrow from={[half + front[0] + behind([0, 0], deep.part)[0] + P.push, front[1] + height + above / 2]} to={[half + front[0] + behind([0, 0], deep.part)[0] + 1, front[1] + height + above / 2]} size={size * 0.08} />
          <Word at={[half + front[0] + behind([0, 0], deep.part)[0] + P.push / 2 + 1, front[1] + height + above / 2 + size * 0.1]}>{t.push}</Word>
          <Word at={[blank + P.jawWide / 2, -P.jaws / 2]}>{settled.bar ? '' : t.vise}</Word>
        </>
      )}
    </Sketch>
  );
}
