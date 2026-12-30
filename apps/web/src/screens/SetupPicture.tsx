import { isRound } from '@metal-made/catalog';
import { clampReading, type Job, type SettledJob, type SetupStep } from '@metal-made/job';
import text from '../config/text.json';
import settings from '../config/viewer.json';
import type { ReadFrom, Units } from '../job/use-units';
import { Drawing, Line, Word, type Pair } from './drawing';
import { around, bodiesOf, line, middleOf, nameOfTable, outline, seen, Shape, Mark, Span, StandingTool, tableOf, underNut, type Body, type Spot, type View } from './Scene';
import { fill } from '../ui/format';
import { readFrom } from './setup-words';
import { Arrow } from './solid';

const t = text.setup.picture;
const S = settings.scene;
const CORNER: View = { side: 'front' };
const STRAIGHT: View = { side: 'front', straight: true };

interface Props {
  step: SetupStep;
  job: Job;
  settled: SettledJob;
  units: Units;
  /** Whether a tool is measured with a block, rather than by the mill. */
  touching: boolean;
}

/** Shows what to measure, drawn from the job's own numbers, so a wrong one looks wrong. Orange is what the step is about. */
export function SetupPicture(props: Props) {
  const { step } = props;
  const from = step.kind === 'measure' && (step.key === 'centreX' ? 'front' : step.key === 'centreY' ? 'right' : null);
  return (
    <div className="viewer drawing scene">
      {pictureOf(props)}
      {!(step.kind === 'measure' && step.key === 'tableOffset') && <p className="note">{from ? `${t.seen[from]}. ${t.note}` : t.note}</p>}
    </div>
  );
}

function pictureOf(props: Props) {
  const { step } = props;
  if (step.kind === 'fit') return <ToolPicture {...props} at={step.tool} />;
  if (step.kind === 'measure-tool') return step.key === 'offset' && props.touching ? <OnBlock {...props} at={step.tool} /> : <ToolPicture {...props} at={step.tool} />;
  if (step.kind === 'measure' && ['stockX', 'stockY', 'stockZ'].includes(step.key)) return <BlankPicture {...props} />;
  if (step.kind === 'measure' && step.key === 'tableOffset') return <GuidePicture {...props} />;
  if (step.kind === 'task' && step.task === 'ready') return <TablePicture {...props} />;
  if (step.kind === 'task' && step.task === 'extras' && props.job.clamps.length) return <PiecePicture {...props} />;
  return <OnTable {...props} />;
}

/** What is measured, and once there is a number, that number in the unit the person measures in. */
function label({ units }: Props, name: keyof typeof t.sizes, from: ReadFrom, value: number | null) {
  return value === null ? t.sizes[name] : units.show(value, units.unit(from));
}

/** The blank as it lies in front of the person. */
function BlankPicture(props: Props) {
  const { step, job, settled } = props;
  const { measured: m, bar } = settled;
  const key = step.kind === 'measure' ? step.key : null;
  const blank: Body = { from: [0, 0, 0], to: [m.stockX, m.stockY, m.stockZ], round: !!bar };
  const view = bar ? STRAIGHT : CORNER;
  const at = (x: number, y: number, z: number) => seen(view, [x, y, z]);
  const say = (name: keyof typeof t.sizes, value: number | null) => label(props, name, readFrom(step), value);
  const middle = m.stockY / 2; // of a bar
  return (
    <Drawing frame={around(outline(blank, view))} letter={S.letter}>
      {(size) => (
          <>
            <Shape of={blank} view={view} kind="taken" />
            <Word at={at(m.stockX / 2, 0, m.stockZ / 2)} kind="on-orange">
              {bar ? t.bar : t.blank}
            </Word>
            {key === 'stockX' && !bar && (
              <Span from={at(0, 0, 0)} to={at(m.stockX, 0, 0)} held={{ tool: 'calipers', to: [0, -1] }} marks="AB" size={size} words="below">
                {say('stockX', job.measured.stockX)}
              </Span>
            )}
            {key === 'stockX' && bar && (
              <Span from={at(0, middle, m.stockZ)} to={at(m.stockX, middle, m.stockZ)} held={{ tool: 'calipers', to: [0, 1] }} marks="AB" size={size} words="above">
                {say('diameter', job.measured.stockX)}
              </Span>
            )}
            {key === 'stockY' && (
              <Span from={at(m.stockX, 0, 0)} to={at(m.stockX, m.stockY, 0)} held={{ tool: 'calipers', to: [0.6, -0.8] }} marks="AB" size={size} words="right">
                {say('stockY', job.measured.stockY)}
              </Span>
            )}
            {key === 'stockZ' && (
              <Span from={at(0, bar ? middle : 0, 0)} to={at(0, bar ? middle : 0, m.stockZ)} held={{ tool: 'calipers', to: [-1, 0] }} marks="AB" size={size} words="left">
                {say(bar ? 'length' : 'stockZ', job.measured.stockZ)}
              </Span>
            )}
          </>
      )}
    </Drawing>
  );
}

/** The bare table. */
function TablePicture({ settled }: Props) {
  const table = tableOf(settled);
  return (
    <Drawing frame={around(outline(table, STRAIGHT))} letter={S.letter}>
      {() => (
        <>
          <Shape of={table} view={STRAIGHT} kind="steel" />
          <Word at={nameOfTable(table, STRAIGHT)}>{t.table}</Word>
          <Word at={seen(STRAIGHT, [0, 0, 0])}>{t.empty}</Word>
        </>
      )}
    </Drawing>
  );
}

/** The page of the mill's guide that the number is copied from. */
function GuidePicture(props: Props) {
  const { step, job, settled } = props;
  const [wide, high] = S.page as [number, number];
  const printed = settled.mill.guide.tableOffset?.printed;
  if (!printed) return null;
  const value = job.measured.tableOffset;
  const row = high * 0.5;
  const cell = { x: wide * 0.7, wide: wide * 0.24, high: high * 0.17 };
  return (
    <Drawing frame={[0, 0, wide, high]} letter={S.letter}>
      {(size) => (
        <>
          <rect className="paper" x={0} y={-high} width={wide} height={high} />
          <Word at={[wide * 0.06, high * 0.8]} kind="on-paper aside strong">{printed.heading}</Word>
          <Word at={[wide * 0.06, row]} kind="on-paper aside small">{printed.name}</Word>
          <rect className="paper this" x={cell.x} y={-row - cell.high / 2} width={cell.wide} height={cell.high} />
          <Word at={[cell.x + cell.wide / 2, row]} kind="on-paper">{value === null ? printed.looks : props.units.show(value, props.units.unit(readFrom(step)))}</Word>
          <Arrow from={[cell.x + cell.wide / 2, high * 0.12]} to={[cell.x + cell.wide / 2, row - cell.high / 2 - 1]} size={S.head} />
          <Word at={[cell.x + cell.wide / 2 - size * 0.06, high * 0.17]} kind="on-paper before strong">{t.copy}</Word>
          <Word at={[wide / 2, -size * S.letter]} kind="quiet">{t.inGuide}</Word>
        </>
      )}
    </Drawing>
  );
}

/** The table with the vise and the blank on it, or with a collet and a bar. */
function OnTable(props: Props) {
  const { step, job, settled } = props;
  const { measured: m, bar } = settled;
  const key = step.kind === 'measure' ? step.key : null;
  const task = step.kind === 'task' ? step.task : null;
  // the gaps between front and back can only be seen from the side
  const side = key === 'viseCentreY' || key === 'centreY' ? 'right' : 'front';
  const placing = key !== null && key.toLowerCase().includes('centre');
  const view: View = { side, straight: placing || task === 'level' || !!bar };
  const at = (...spot: Spot) => seen(view, spot);
  const say = (name: keyof typeof t.sizes, value: number | null) => label(props, name, readFrom(step), value);

  const lift = task === 'mount' ? S.lift : 0;
  const bare = task === 'mount' || task === 'level';
  const { table, vise, blank, floor } = bodiesOf(settled, lift);
  const [[vx0, vy0], [vx1, vy1]] = [vise[0]!.from, vise[0]!.to];
  const [[bx0, by0], [bx1]] = [blank.from, blank.to];
  const pieces = job.clamps.flatMap(({ x, y, top, centreX, centreY }): Body[] => (x === null || y === null || top === null || centreX === null || centreY === null ? [] : [{ from: [centreX - x / 2, centreY - y / 2, 0], to: [centreX + x / 2, centreY + y / 2, top], round: false }]));
  const [long, thick] = S.handle as [number, number];
  const handle: Body[] = task === 'extras' && !pieces.length ? [{ from: [vx1, m.viseCentreY - thick / 2, m.jawTop / 2], to: [vx1 + long, m.viseCentreY + thick / 2, m.jawTop / 2 + thick], round: false }] : [];

  const about = key ? (key.startsWith('stock') ? 'blank' : ['viseX', 'viseY', 'jawTop'].includes(key) ? 'vise' : null) : task === 'clamp' ? 'blank' : task === 'mount' ? 'vise' : null;
  const [r, front] = [table.to[0], table.from[1]];
  const far = (p: Body) => (side === 'front' ? (p.from[1] + p.to[1]) / 2 > m.viseCentreY : (p.from[0] + p.to[0]) / 2 < m.viseCentreX);
  const seenPieces = (behindVise: boolean) => pieces.filter((p) => far(p) === behindVise).map((p, i) => <Shape key={i} of={p} view={view} kind="taken" />);

  /** An orange strip over the bare table, from its edge to the vise, with its size. */
  const gap = (a: Spot, b: Spot, value: number | null) => {
    const along = side === 'front' ? [0, S.strip] : [S.strip, 0];
    const corners = [[a, -1], [b, -1], [b, 1], [a, 1]] as const;
    return { strip: corners.map(([p, s]) => at(p[0] + s * along[0]!, p[1] + s * along[1]!, 0)), from: at(...a), to: at(...b), value };
  };
  const { tableLeft, tableRight, tableFront, tableBack, blankLeft, blankFront } = job.readings;
  const gaps =
    key === 'viseCentreX' ? [gap([table.from[0], 0, 0], [vx0, 0, 0], tableLeft), gap([vx1, 0, 0], [r, 0, 0], tableRight)]
    : key === 'viseCentreY' ? [gap([0, front, 0], [0, vy0, 0], tableFront), gap([0, vy1, 0], [0, table.to[1], 0], tableBack)]
    : [];
  // from the edge of the vise to the blank, above the jaw that is in between
  const inside = key === 'centreX' ? { a: at(vx0, by0, m.jawTop), b: at(bx0, by0, m.jawTop), value: blankLeft } : key === 'centreY' ? { a: at(bx1, vy0, m.jawTop), b: at(bx1, by0, m.jawTop), value: blankFront } : null;

  // a gap this small is drawn from close by
  const [before, beside, below, above] = S.closeUp as [number, number, number, number];
  const frame = inside ? ([inside.a[0] - before, inside.a[1] - below, inside.b[0] + beside, inside.a[1] + above] as const) : around([...outline(table, view), ...vise.flatMap((v) => outline(v, view)), ...(bare ? [] : outline(blank, view)), ...[...pieces, ...handle].flatMap((p) => outline(p, view))]);
  // where a height starts and ends: at the front corner, or beside the middle of something round
  const jaws = at(vx0, bar ? m.viseCentreY : vy0, m.jawTop);
  const [low, high] = [at(vx0, bar ? m.viseCentreY : vy0, 0), at(bx0, bar ? m.centreY : by0, m.stockTop)];
  const edge = Math.min(low[0], high[0]);
  const viseEnds = [at(vx0, vy0, 0)[0], at(vx1, vy1, 0)[0]];
  const flat = (x: number, z: number): Pair => (side === 'front' ? at(x, vy0, z) : at(vx1, x, z));
  return (
    <Drawing frame={frame} letter={S.letter}>
      {(size) => {
        const away = size * S.beside;
        const words = size * S.letter;
        return (
          <>
            <Shape of={table} view={view} kind="steel" />
            {gaps.map(({ strip }, i) => (
              <polygon key={i} className="strip" points={line(strip)} />
            ))}
            {seenPieces(true)}
            {vise.slice(0, 2).map((v, i) => <Shape key={i} of={v} view={view} kind={about === 'vise' ? 'taken' : 'held'} />)}
            {!bare && <Shape of={blank} view={view} kind={about === 'blank' ? 'taken' : 'stock'} />}
            {vise[2] && <Shape of={vise[2]} view={view} kind={about === 'vise' ? 'taken' : 'held'} />}
            {[...handle.map((p, i) => <Shape key={i} of={p} view={view} kind="taken" />), ...seenPieces(false)]}

            {key !== 'viseX' && <Word at={nameOfTable(table, view)}>{t.table}</Word>}
            {bar ? <Word at={underNut(settled, view, words, lift)}>{t.collet}</Word> : <Word at={flat(side === 'front' ? m.viseCentreX : m.viseCentreY, (side === 'front' && !inside ? floor : inside ? floor * 1.4 : m.jawTop) / 2 + lift)} kind={about === 'vise' ? 'on-orange' : 'on-steel'}>{t.vise}</Word>}
            {!bare && <Word at={side === 'front' ? at(m.centreX, by0, (m.jawTop + m.stockTop) / 2) : at(bx1, m.centreY, (m.jawTop + m.stockTop) / 2)} kind={about === 'blank' ? 'on-orange' : 'on-stock'}>{bar ? t.bar : t.blank}</Word>}

            {key === 'viseX' && <Span from={at(vx0, vy0, 0)} to={at(vx1, vy0, 0)} held={{ tool: 'calipers', to: [0, -1] }} marks="AB" size={size} words="below">{say('viseX', job.measured.viseX)}</Span>}
            {key === 'viseY' && <Span from={at(vx1, vy0, 0)} to={at(vx1, vy1, 0)} held={{ tool: 'calipers', to: [0.77, -0.64] }} marks="AB" size={size} words="right">{say('viseY', job.measured.viseY)}</Span>}
            {key === 'jawTop' && <Span from={low} to={jaws} held={{ tool: 'ruler', to: [-1, 0], beyond: 'to' }} marks="AB" size={size} words="left">{say('jawTop', job.measured.jawTop)}</Span>}
            {key === 'stockTop' && (
              <>
                <polygon className="straight" points={line([[edge - away * 1.2, high[1]], [high[0] + away * 2, high[1]], [high[0] + away * 2, high[1] + 2], [edge - away * 1.2, high[1] + 2]])} />
                <Span from={[edge - away * 0.4, low[1]]} to={[edge - away * 0.4, high[1]]} held={{ tool: 'ruler', to: [-1, 0], beyond: 'to' }} marks="AB" size={size} words="left">{say('stockTop', job.measured.stockTop)}</Span>
              </>
            )}
            {gaps.map(({ from, to, value }, i) => (
              <Span key={i} from={from} to={to} held={{ tool: 'ruler', to: [0, -1], beyond: i ? 'to' : 'from' }} marks={i ? 'CD' : 'AB'} size={size} words="below">{say('gap', value)}</Span>
            ))}
            {inside && (
              <>
                <polygon className="strip" points={line([inside.a, inside.b, [inside.b[0], inside.b[1] + S.band], [inside.a[0], inside.a[1] + S.band]])} />
                <Span from={[inside.a[0], inside.a[1] + S.band]} to={[inside.b[0], inside.b[1] + S.band]} marks="AB" size={size} words="left">{say('gap', inside.value)}</Span>
              </>
            )}

            {task === 'mount' && viseEnds.map((x, i) => <Arrow key={i} from={[x + (i * 2 - 1) * S.head, S.lift + S.arrow]} to={[x + (i * 2 - 1) * S.head, S.lift]} size={S.head} />)}
            {task === 'clamp' && !bar && (
              <>
                <Arrow from={at(vx0 - S.arrow, vy0, m.jawTop / 2)} to={at(vx0 - 1, vy0, m.jawTop / 2)} size={S.head} />
                <Arrow from={middleOf(at(vx1 + S.arrow, vy0, m.jawTop / 2), at(vx1 + S.arrow, vy1, m.jawTop / 2))} to={middleOf(at(vx1 + 1, vy0, m.jawTop / 2), at(vx1 + 1, vy1, m.jawTop / 2))} size={S.head} />
              </>
            )}
            {handle[0] && <Word at={[at(...handle[0].to)[0] + words * 0.5, at(...handle[0].to)[1]]} kind="aside">{t.outside}</Word>}
            {task === 'level' && (
              <>
                <Word at={[frame[0] - words * 0.4, -words * 0.2]} kind="before">{t.left}</Word>
                <Word at={[frame[2] + words * 0.4, 0]} kind="aside">{t.right}</Word>
              </>
            )}
            {task === 'level' && <Word at={[(frame[0] + frame[2]) / 2, frame[3] + words]}>{t.back}</Word>}
            {!inside && <Word at={[(frame[0] + frame[2]) / 2, frame[1] - words]} kind={task === 'level' ? 'where' : 'quiet'}>{task === 'level' ? t.toolSide : t.seen[side]}</Word>}
          </>
        );
      }}
    </Drawing>
  );
}

/** A piece outside the vise from above, with the numbers of what to measure. One that isn't measured yet is drawn somewhere. */
function PiecePicture({ job, settled }: Props) {
  const { measured: m, mill } = settled;
  const { table, vise, blank } = bodiesOf(settled, 0);
  const { clamps } = job;
  const open = clamps.findIndex((c) => [c.x, c.y, c.top, c.centreX, c.centreY].includes(null));
  const n = open < 0 ? clamps.length - 1 : open;
  const read = (key: 'x' | 'y' | 'left' | 'front') => clampReading(clamps[n]!, mill, key);
  const [edge, front] = [table.from[0], table.from[1]];
  const [long, thick] = S.piece as [number, number];
  const [x, y] = [read('x') ?? long, read('y') ?? thick];
  const left = edge + (read('left') ?? vise[0]!.to[0] - edge);
  const near = front + (read('front') ?? m.viseCentreY - y / 2 - front);
  const [right, back] = [left + x, near + y];
  const box = ({ from: [x0, y0], to: [x1, y1] }: Body, kind: string) => <rect className={kind} x={x0} y={-y1} width={x1 - x0} height={y1 - y0} />;
  const middle = near + y / 2;
  return (
    <Drawing frame={[Math.min(edge, left), Math.min(front, near), Math.max(table.to[0], right), Math.max(table.to[1], back)]} letter={S.letter}>
      {(size) => {
        const words = size * S.letter;
        const sides = near - words * 0.8;
        return (
          <>
            {table.round ? <circle className="top steel" cx={0} cy={0} r={table.to[0]} /> : box(table, 'top steel')}
            {vise[0]!.round ? <circle className="top held" cx={m.viseCentreX} cy={-m.viseCentreY} r={m.viseX / 2} /> : box(vise[0]!, 'top held')}
            {blank.round ? <circle className="top stock" cx={m.centreX} cy={-m.centreY} r={m.stockX / 2} /> : box(blank, 'top stock')}
            {box({ from: [left, near, 0], to: [right, back, 0], round: false }, 'top taken')}
            <Line from={[edge, 0]} to={[edge, sides]} kind="guide" />
            <Line from={[left, near]} to={[left, sides]} kind="guide" />
            <Line from={[edge, sides]} to={[left, sides]} kind="size" />
            <Mark at={[(edge + left) / 2, sides]} size={size}>4</Mark>
            <Line from={[0, front]} to={[right, front]} kind="guide" />
            <Line from={[(left + right) / 2, front]} to={[(left + right) / 2, near]} kind="size" />
            <Mark at={[(left + right) / 2, (front + near) / 2 - words * 0.4]} size={size}>5</Mark>
            <Line from={[left, back + words * 0.7]} to={[right, back + words * 0.7]} kind="size" />
            <Mark at={[(left + right) / 2, back + words * 0.7]} size={size}>1</Mark>
            <Line from={[right + words * 0.7, near]} to={[right + words * 0.7, back]} kind="size" />
            <Mark at={[right + words * 0.7, middle]} size={size}>2</Mark>
            <Mark at={[(left + right) / 2, middle]} size={size}>3</Mark>
            <Word at={[m.viseCentreX, m.viseCentreY]} kind="on-stock">{settled.bar ? t.bar : t.blank}</Word>
            <Word at={[edge - words * 0.3, front + words]} kind="quiet before">{fill(text.setup.extras.name, { n: String(n + 1) })}</Word>
            <Word at={[0, front - words]} kind="quiet">{t.above}</Word>
          </>
        );
      }}
    </Drawing>
  );
}

/** The row of a tool on the mill's own screen, with the number to copy. */
function ScreenRow({ at: [x, y], size, number, value }: { at: Pair; size: number; number: number; value: string | null }) {
  const [wide, high] = [size * 0.95, size * 0.17];
  const middle = -y + high / 2;
  return (
    <>
      <Word at={[x, y + high * 1.7]} kind="aside quiet">{t.screen}</Word>
      <rect className="paper" x={x} y={-y - high} width={wide} height={high * 2} />
      <Word at={[x + size * 0.04, y + high / 2]} kind="aside on-paper">{t.toolOffsets}</Word>
      <Word at={[x + size * 0.04, -middle]} kind="aside on-paper">{fill(t.row, { n: String(number) })}</Word>
      <rect className="paper this" x={x + wide * 0.4} y={middle - high * 0.42} width={wide * 0.56} height={high * 0.84} />
      <Word at={[x + wide * 0.68, -middle]} kind="on-paper">{value ?? t.shown}</Word>
      <Arrow from={[x + wide * 0.68, y - high * 2.6]} to={[x + wide * 0.68, y - high * 1.05]} size={size * 0.06} />
      <Word at={[x + wide * 0.6, y - high * 2.2]} kind="before strong">{t.copy}</Word>
    </>
  );
}

/** A tool in its holder: put in, measured from the nut, or touched by the mill's probe. */
function ToolPicture(props: Props & { at: number }) {
  const { step, job, settled, at } = props;
  const tool = settled.tools[at]!;
  const { holder, measured } = tool;
  const wide = holder.nutRadius.value;
  const long = holder.length.value;
  const probing = step.kind === 'measure-tool' && step.key === 'offset';
  const low = probing ? -S.lift : 0;
  const nut = measured.stickOut;
  return (
    <Drawing frame={[-wide * 2.4, low, wide * (probing ? 8 : 2.4), nut + long * S.holderShown]} letter={S.letter}>
      {(size) => {
        const left = -wide - size * S.letter * 0.5;
        return (
          <>
            <StandingTool of={tool} at={[0, 0]} round={isRound(tool.tool)} />
            <Word at={[left, nut + (long * (S.holderShown + S.nut)) / 2]} kind="before">{t.holder}</Word>
            <Word at={[left, nut + (long * S.nut) / 2]} kind="before">{t.nut}</Word>
            <Word at={[left, nut / 2]} kind="before">{t.tool}</Word>
            {step.kind === 'fit' && <Arrow from={[wide, 0]} to={[wide, nut * 0.8]} size={S.head} />}
            {probing && <Shape of={{ from: [-wide / 2, -wide / 2, low], to: [wide / 2, wide / 2, -2], round: true }} view={CORNER} kind="taken" />}
            {probing && <Word at={[left, low / 2]} kind="before">{t.probe}</Word>}
            {probing && <ScreenRow at={[wide * 2, nut + long * 0.2]} size={size} number={tool.number} value={job.tools[at]!.measured.offset === null ? null : props.units.show(job.tools[at]!.measured.offset!, props.units.unit('screen'))} />}
            {step.kind === 'measure-tool' && step.key === 'stickOut' && (
              <Span from={[tool.tool.diameter.value, nut]} to={[tool.tool.diameter.value, 0]} held={{ tool: 'calipers', to: [1, 0] }} marks="AB" size={size} words="right">
                {label(props, 'stickOut', readFrom(step), job.tools[at]!.measured.stickOut)}
              </Span>
            )}
          </>
        );
      }}
    </Drawing>
  );
}

/** The tool with its tip on a block that stands on the bare table. */
function OnBlock(props: Props & { at: number }) {
  const { job, settled, at } = props;
  const table = tableOf(settled);
  const { block } = job.tools[at]!.readings;
  const height = block ?? table.to[0]; // any height will do to draw it
  const half = height / 6;
  const tool = settled.tools[at]!;
  const top = height + tool.measured.stickOut + tool.holder.length.value * S.nut;
  const body: Body = { from: [-half, -half, 0], to: [half, half, height], round: false };
  return (
    <Drawing frame={around([...outline(table, CORNER), [0, top]])} letter={S.letter}>
      {(size) => (
        <>
          <Shape of={table} view={CORNER} kind="steel" />
          <Shape of={body} view={CORNER} kind="taken" />
          <StandingTool of={tool} at={[0, height]} round={isRound(tool.tool)} />
          <Word at={nameOfTable(table, CORNER)}>{t.table}</Word>
          <Word at={[half + size * 0.05, height * 0.8]} kind="aside">{t.block}</Word>
          <Word at={[tool.tool.diameter.value + size * 0.02, height + tool.measured.stickOut / 2]} kind="aside">{t.tool}</Word>
          <Span from={seen(CORNER, [-half, -half, 0])} to={seen(CORNER, [-half, -half, height])} held={{ tool: 'calipers', to: [-1, 0] }} marks="AB" size={size} words="left">
            {label(props, 'block', 'calipers', block)}
          </Span>
        </>
      )}
    </Drawing>
  );
}
