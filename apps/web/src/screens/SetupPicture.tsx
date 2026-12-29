import { isRound, type Solid } from '@metal-made/catalog';
import type { Job, SettledJob, SetupStep } from '@metal-made/job';
import text from '../config/text.json';
import settings from '../config/viewer.json';
import type { ReadFrom, Units } from '../job/use-units';
import { Box, Disc, Drawing, EDGE, LETTER, Line, Size, Word, type Frame } from './drawing';
import { readFrom } from './setup-words';

const t = text.setup.picture;
const JAW_WALL = settings.drawing.jawWall; // of the vise's width, only for the drawing

/** Left, front, right and back of the table's top, and how thick it is. */
export function tableFrame(table: Solid): { top: Frame; thick: number; round: boolean } {
  if (table.shape === 'box') return { top: [table.min[0], table.min[1], table.max[0], table.max[1]], thick: table.max[2] - table.min[2], round: false };
  const r = table.radius;
  return { top: [-r, -r, r, r], thick: table.to - table.from, round: true };
}

interface Props {
  step: SetupStep;
  job: Job;
  settled: SettledJob;
  units: Units;
  /** Whether a tool is measured with a block, rather than by the mill. */
  touching: boolean;
}

/** Shows what to measure, drawn from the job's own numbers, so a wrong one looks wrong. */
export function SetupPicture(props: Props) {
  return (
    <div className="viewer drawing">
      {pictureOf(props)}
      <p className="note">{t.note}</p>
    </div>
  );
}

function pictureOf(props: Props) {
  const { step } = props;
  if (step.kind === 'fit' || (step.kind === 'measure-tool' && step.key === 'stickOut')) return <ToolPicture {...props} at={step.tool} />;
  if (step.kind === 'measure-tool') return !props.touching ? <ToolPicture {...props} at={step.tool} /> : <TouchPicture {...props} at={step.tool} />;
  if (step.kind === 'task') return step.task !== 'ready' && step.task !== 'clamp' ? <FromAbove {...props} /> : <FromFront {...props} />;
  return ['tableOffset', 'stockZ', 'jawTop', 'stockTop'].includes(step.key) ? <FromFront {...props} /> : <FromAbove {...props} />;
}

/** A number in the unit the person measures in, or a question mark while it is open. */
function label({ units }: Props, from: ReadFrom, value: number | null) {
  return value === null ? t.unknown : units.show(value, units.unit(from));
}

function FromAbove(props: Props) {
  const { step, job, settled } = props;
  const { measured: m, mill } = settled;
  const { top, round } = tableFrame(mill.shapes.table);
  const key = step.kind === 'measure' ? step.key : null;
  const alone = key === 'stockX' || key === 'stockY'; // the blank is still in the person's hands
  const vise: Frame = [m.viseCentreX - m.viseX / 2, m.viseCentreY - m.viseY / 2, m.viseCentreX + m.viseX / 2, m.viseCentreY + m.viseY / 2];
  const [cx, cy] = alone ? [0, 0] : [m.centreX, m.centreY];
  const blank: Frame = [cx - m.stockX / 2, cy - m.stockY / 2, cx + m.stockX / 2, cy + m.stockY / 2];
  const bare = step.kind === 'task' && step.task !== 'extras';
  const pieces = job.clamps.map(({ x, y, centreX, centreY }): Frame | null => (x === null || y === null || centreX === null || centreY === null ? null : [centreX - x / 2, centreY - y / 2, centreX + x / 2, centreY + y / 2]));
  const shown = alone ? [blank] : [top, vise, ...(bare ? [] : [blank]), ...pieces.filter((p) => p !== null)];
  const frame = [0, 1, 2, 3].map((i) => (i < 2 ? Math.min : Math.max)(...shown.map((f) => f[i]!))) as unknown as Frame;
  const say = (value: number | null) => label(props, readFrom(step), value);
  const r = job.readings;
  const Piece = settled.bar ? Disc : Box;
  return (
    <Drawing frame={frame}>
      {(size) => {
        const away = size * 0.06;
        const words = size * EDGE * 0.45;
        const across = (f: Frame, value: number | null) => (
          <Size from={[f[0], f[3]]} to={[f[2], f[3]]} shift={[0, away]} size={size}>
            {say(value)}
          </Size>
        );
        const deep = (f: Frame, value: number | null) => (
          <Size from={[f[2], f[1]]} to={[f[2], f[3]]} shift={[away, 0]} size={size}>
            {say(value)}
          </Size>
        );
        return (
          <>
            {!alone && (round ? <circle className="shape table" r={top[2]} /> : <Box of={top} kind="table" />)}
            {!alone && <Piece of={vise} kind="vise" />}
            {!bare && <Piece of={blank} kind="blank" />}
            {!alone && pieces.map((p, i) => p && <g key={i}><Box of={p} kind="vise" /><Word at={[(p[0] + p[2]) / 2, (p[1] + p[3]) / 2]}>{String(i + 1)}</Word></g>)}
            {!alone && (
              <>
                <Line from={[top[0], 0]} to={[top[2], 0]} kind="centre" />
                <Line from={[0, top[1]]} to={[0, top[3]]} kind="centre" />
              </>
            )}
            {key === 'stockX' && across(blank, job.measured.stockX)}
            {key === 'stockY' && deep(blank, job.measured.stockY)}
            {key === 'viseX' && across(vise, job.measured.viseX)}
            {key === 'viseY' && deep(vise, job.measured.viseY)}
            {key === 'viseCentreX' && (
              <>
                <Size from={[top[0], 0]} to={[vise[0], 0]} size={size}>{say(r.tableLeft)}</Size>
                <Size from={[vise[2], 0]} to={[top[2], 0]} size={size}>{say(r.tableRight)}</Size>
              </>
            )}
            {key === 'viseCentreY' && (
              <>
                <Size from={[0, top[1]]} to={[0, vise[1]]} size={size}>{say(r.tableFront)}</Size>
                <Size from={[0, vise[3]]} to={[0, top[3]]} size={size}>{say(r.tableBack)}</Size>
              </>
            )}
            {key === 'centreX' && <Size from={[vise[0], cy]} to={[blank[0], cy]} size={size}>{say(r.blankLeft)}</Size>}
            {key === 'centreY' && <Size from={[cx, vise[1]]} to={[cx, blank[1]]} size={size}>{say(r.blankFront)}</Size>}
            <Word at={[(frame[0] + frame[2]) / 2, frame[1] - words]}>{t.front}</Word>
            {!alone && <Word at={[(frame[0] + frame[2]) / 2, frame[3] + words]}>{t.back}</Word>}
            <Word at={[frame[0] - 1.7 * words, (frame[1] + frame[3]) / 2]}>{t.left}</Word>
            {!alone && key !== 'viseY' && <Word at={[frame[2] + 1.7 * words, (frame[1] + frame[3]) / 2]}>{t.right}</Word>}
          </>
        );
      }}
    </Drawing>
  );
}

function FromFront(props: Props) {
  const { step, job, settled } = props;
  const { measured: m, mill } = settled;
  const { top, thick } = tableFrame(mill.shapes.table);
  const key = step.kind === 'measure' ? step.key : null;
  const alone = key === 'stockZ';
  const bare = key === 'tableOffset' || (step.kind === 'task' && step.task === 'ready');
  const { bar } = settled;
  const under = alone ? 0 : m.stockTop - m.stockZ;
  const cx = alone ? 0 : m.centreX;
  const blank: Frame = [cx - m.stockX / 2, under, cx + m.stockX / 2, under + m.stockZ];
  const [left, right] = [m.viseCentreX - m.viseX / 2, m.viseCentreX + m.viseX / 2];
  const wall = m.viseX * JAW_WALL;
  const table: Frame = [top[0], -thick, top[2], 0];
  const centre = m.tableOffset;
  const frame: Frame = alone ? blank : [Math.min(top[0], left), bar && !bare ? Math.min(-thick, under) : -thick, Math.max(top[2], right), bare ? Math.max(centre, thick) : Math.max(blank[3], m.jawTop, centre)];
  const say = (value: number | null) => label(props, readFrom(step), value);
  return (
    <Drawing frame={frame}>
      {(size) => {
        const away = size * 0.06;
        return (
          <>
            {!alone && <Box of={table} kind="table" />}
            {!alone && !bare && bar && <Box of={[left, 0, right, m.jawTop]} kind="vise" />}
            {!alone && !bare && !bar && (
              <>
                <Box of={[left, 0, right, Math.max(0, Math.min(under, m.jawTop))]} kind="vise" />
                <Box of={[left, 0, Math.min(left + wall, blank[0]), m.jawTop]} kind="vise" />
                <Box of={[Math.max(right - wall, blank[2]), 0, right, m.jawTop]} kind="vise" />
              </>
            )}
            {!bare && <Box of={blank} kind="blank" />}
            {!alone && mill.turning.length > 0 && bare && (
              <>
                <Line from={[top[0], centre]} to={[top[2], centre]} kind="centre" />
                <Word at={[0, centre + size * LETTER]}>{t.centre}</Word>
              </>
            )}
            {!alone && <Word at={[bar && !bare ? (top[0] + blank[0]) / 2 : 0, -thick / 2]}>{t.table}</Word>}
            {key === 'tableOffset' && <Size from={[0, 0]} to={[0, centre]} size={size}>{say(job.measured.tableOffset)}</Size>}
            {key === 'stockZ' && <Size from={[blank[2], blank[1]]} to={[blank[2], blank[3]]} shift={[away, 0]} size={size}>{say(job.measured.stockZ)}</Size>}
            {key === 'jawTop' && <Size from={[right, 0]} to={[right, m.jawTop]} shift={[away, 0]} size={size}>{say(job.measured.jawTop)}</Size>}
            {key === 'stockTop' && <Size from={[right, 0]} to={[right, m.stockTop]} shift={[away, 0]} size={size}>{say(job.measured.stockTop)}</Size>}
          </>
        );
      }}
    </Drawing>
  );
}

/** A tool in its holder, with the tip at a height. */
export function ToolShape({ settled, at, tip }: { settled: SettledJob; at: number; tip: number }) {
  const { tool, holder, measured } = settled.tools[at]!;
  const [r, shank, wide] = [tool.diameter.value / 2, tool.shankDiameter.value / 2, holder.nutRadius.value];
  const nut = tip + measured.stickOut;
  const cutting = Math.min(tool.cuttingLength.value, measured.stickOut);
  return (
    <>
      <Box of={[-wide, nut, wide, nut + holder.length.value]} kind="holder" />
      <Box of={[-shank, tip + cutting, shank, nut]} kind="tool" />
      {isRound(tool) && <circle className="shape tool" cy={-(tip + r)} r={r} />}
      <Box of={[-r, isRound(tool) ? tip + r : tip, r, tip + cutting]} kind="tool" />
    </>
  );
}

function ToolPicture(props: Props & { at: number }) {
  const { step, job, settled, at } = props;
  const { holder, tool, measured } = settled.tools[at]!;
  const wide = holder.nutRadius.value;
  return (
    <Drawing frame={[-wide * 2.4, 0, wide * 2.4, measured.stickOut + holder.length.value]}>
      {(size) => (
        <>
          <ToolShape settled={settled} at={at} tip={0} />
          <Word at={[-wide - size * 0.17, measured.stickOut + holder.length.value / 2]}>{t.holder}</Word>
          <Word at={[-tool.shankDiameter.value / 2 - size * 0.13, measured.stickOut / 2]}>{t.tool}</Word>
          {step.kind === 'measure-tool' && step.key === 'stickOut' && (
            <Size from={[0, 0]} to={[0, measured.stickOut]} shift={[wide + size * 0.03, 0]} size={size}>
              {label(props, readFrom(step), job.tools[at]!.measured.stickOut)}
            </Size>
          )}
        </>
      )}
    </Drawing>
  );
}

/** The tool with its tip on a block that stands on the bare table. */
function TouchPicture(props: Props & { at: number }) {
  const { job, settled, at } = props;
  const { mill, measured, tools } = settled;
  const { top, thick } = tableFrame(mill.shapes.table);
  const { block } = job.tools[at]!.readings;
  const usual = mill.shapes.table.shape === 'cylinder' ? mill.shapes.table.radius : top[2]; // any height will do to draw it
  const height = block ?? usual;
  const { stickOut } = tools[at]!.measured;
  const half = height / 6;
  return (
    <Drawing frame={[top[0], -thick, top[2], height + stickOut + tools[at]!.holder.nutRadius.value * 2]}>
      {(size) => (
        <>
          <Box of={[top[0], -thick, top[2], 0]} kind="table" />
          <Box of={[-half, 0, half, height]} kind="block" />
          <ToolShape settled={settled} at={at} tip={height} />
          {mill.turning.length > 0 && <Line from={[top[0], measured.tableOffset]} to={[top[2], measured.tableOffset]} kind="centre" />}
          {mill.turning.length > 0 && <Word at={[-half - size * 0.03, measured.tableOffset + size * LETTER]} kind="before">{t.centre}</Word>}
          <Word at={[0, -thick / 2]}>{t.table}</Word>
          <Size from={[half, 0]} to={[half, height]} shift={[size * 0.06, 0]} size={size}>
            {`${t.block}: ${label(props, 'calipers', block)}`}
          </Size>
        </>
      )}
    </Drawing>
  );
}
