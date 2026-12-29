import { inFromEdge, touchOff, type SettledJob } from '@metal-made/job';
import text from '../config/text.json';
import settings from '../config/viewer.json';
import type { Units } from '../job/use-units';
import { Box, Disc, Drawing, LETTER, Line, Word, type Frame, type Pair } from './drawing';
import type { MillStep } from './mill-steps';
import { tableFrame, ToolShape } from './SetupPicture';

const t = text.setup.picture;
const ARROW = settings.drawing.arrow; // of the picture's size
const HEAD = settings.drawing.arrowHead;

interface Props {
  step: MillStep;
  settled: SettledJob;
  units: Units;
}

/** Shows which face to touch and from where, drawn from the job's own numbers. */
export function TouchPicture({ step, settled }: Props) {
  const face = step.kind === 'touch' ? step.key : 'top';
  return (
    <div className="viewer drawing">
      {face === 'top' ? <OnTop settled={settled} touching={step.kind === 'touch'} /> : face === 'level' ? <OnEdge settled={settled} /> : <Beside settled={settled} face={face} />}
      <p className="note">{t.note}</p>
    </div>
  );
}

/** Points from where the tool comes to the face it touches. */
function Arrow({ to: [x, y], along: [dx, dy], size }: { to: Pair; along: Pair; size: number }) {
  const from: Pair = [x - dx * size * ARROW, y - dy * size * ARROW];
  const h = size * HEAD;
  const back: Pair = [x - dx * h, y - dy * h];
  return (
    <g>
      <Line from={from} to={[x, y]} kind="size" />
      <Line from={[back[0] - dy * h, back[1] - dx * h]} to={[x, y]} kind="size" />
      <Line from={[back[0] + dy * h, back[1] + dx * h]} to={[x, y]} kind="size" />
    </g>
  );
}

/** The tool stands on the blank, seen from the front. */
function OnTop({ settled, touching }: { settled: SettledJob; touching: boolean }) {
  const { tool } = touchOff(settled);
  const { measured: m, mill, bar } = settled;
  const { top, thick } = tableFrame(mill.shapes.table);
  const under = m.stockTop - m.stockZ;
  const blank: Frame = [m.centreX - m.stockX / 2, under, m.centreX + m.stockX / 2, m.stockTop];
  const vise: Frame = [m.viseCentreX - m.viseX / 2, 0, m.viseCentreX + m.viseX / 2, m.jawTop];
  return (
    <Drawing frame={[top[0], Math.min(-thick, bar ? under : 0), top[2], m.stockTop + tool.measured.stickOut * 1.4]}>
      {(size) => (
        <>
          <Box of={[top[0], -thick, top[2], 0]} kind="table" />
          <Box of={vise} kind="vise" />
          <Box of={blank} kind="blank" />
          <g transform={`translate(${m.centreX} 0)`}>
            <ToolShape settled={settled} at={settled.tools.indexOf(tool)} tip={m.stockTop} />
          </g>
          {touching && <Arrow to={[m.centreX + tool.tool.diameter.value + size * HEAD, m.stockTop]} along={[0, -1]} size={size} />}
          <Word at={[m.centreX, (m.jawTop + m.stockTop) / 2]}>{t.blank}</Word>
          <Word at={[0, -thick / 2]}>{t.table}</Word>
        </>
      )}
    </Drawing>
  );
}

/** The tool stands beside the blank, seen from above. */
function Beside({ settled, face }: { settled: SettledJob; face: 'left' | 'right' | 'front' | 'back' }) {
  const { tool } = touchOff(settled);
  const { measured: m, bar } = settled;
  const r = tool.tool.diameter.value / 2;
  const [dx, dy] = ({ left: [-1, 0], right: [1, 0], front: [0, -1], back: [0, 1] } as const)[face];
  const at: Pair = [m.centreX + dx * (m.stockX / 2 + r), m.centreY + dy * (m.stockY / 2 + r)];
  const blank: Frame = [m.centreX - m.stockX / 2, m.centreY - m.stockY / 2, m.centreX + m.stockX / 2, m.centreY + m.stockY / 2];
  const vise: Frame = [m.viseCentreX - m.viseX / 2, m.viseCentreY - m.viseY / 2, m.viseCentreX + m.viseX / 2, m.viseCentreY + m.viseY / 2];
  const Piece = bar ? Disc : Box;
  const wide = Math.max(m.stockX, m.stockY) * 0.4 + 2 * r;
  const frame = blank.map((v, i) => (i < 2 ? Math.min(v - wide, vise[i]!) : Math.max(v + wide, vise[i]!))) as unknown as Frame;
  return (
    <Drawing frame={frame}>
      {(size) => (
        <>
          <Piece of={vise} kind="vise" />
          <Piece of={blank} kind="blank" />
          <Disc of={[at[0] - r, at[1] - r, at[0] + r, at[1] + r]} kind="tool" />
          <Arrow to={[at[0] + dx * r, at[1] + dy * r]} along={[-dx || 0, -dy || 0]} size={size} />
          <Word at={[m.centreX, m.centreY]}>{t.blank}</Word>
          <Word at={[(frame[0] + frame[2]) / 2, frame[1] - size * LETTER]}>{t.front}</Word>
          <Word at={[(frame[0] + frame[2]) / 2, frame[3] + size * LETTER]}>{t.back}</Word>
          <Word at={[frame[0] - size * LETTER * 1.5, (frame[1] + frame[3]) / 2]}>{t.left}</Word>
          <Word at={[frame[2] + size * LETTER * 1.5, (frame[1] + frame[3]) / 2]}>{t.right}</Word>
        </>
      )}
    </Drawing>
  );
}

/** The table on edge and the tool flat over the top of the blank, seen from the left. */
function OnEdge({ settled }: { settled: SettledJob }) {
  const { tool } = touchOff(settled);
  const { measured: m, mill, bar } = settled;
  const { top, thick } = tableFrame(mill.shapes.table);
  const [r, wide] = [tool.tool.diameter.value / 2, tool.holder.nutRadius.value];
  const front = m.centreY - m.stockY / 2;
  const tip = front + inFromEdge;
  const nut = tip - tool.measured.stickOut;
  const middle = m.stockTop + r;
  const under = m.stockTop - m.stockZ;
  return (
    <Drawing frame={[Math.min(top[1], nut - wide * 2), Math.min(-thick, bar ? under : 0), top[3], m.stockTop + wide * 2]}>
      {(size) => (
        <>
          <Box of={[top[1], -thick, top[3], 0]} kind="table" />
          <Box of={[m.viseCentreY - m.viseY / 2, 0, m.viseCentreY + m.viseY / 2, m.jawTop]} kind="vise" />
          <Box of={[front, under, front + m.stockY, m.stockTop]} kind="blank" />
          <Box of={[nut, middle - r, tip, middle + r]} kind="tool" />
          <Box of={[nut - wide * 2, middle - wide, nut, middle + wide]} kind="holder" />
          <Arrow to={[tip - inFromEdge / 2, middle + r]} along={[0, -1]} size={size} />
          <Word at={[m.centreY, (m.jawTop + m.stockTop) / 2]}>{t.blank}</Word>
          <Word at={[0, -thick / 2]}>{t.table}</Word>
          <Word at={[nut - wide, middle + wide + size * LETTER]}>{t.holder}</Word>
        </>
      )}
    </Drawing>
  );
}
