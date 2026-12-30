import { isRound } from '@metal-made/catalog';
import { inFromEdge, touchOff, type SettledJob, type TouchKey } from '@metal-made/job';
import text from '../config/text.json';
import settings from '../config/viewer.json';
import type { Units } from '../job/use-units';
import { Drawing, Word, type Pair } from './drawing';
import type { MillStep } from './mill-steps';
import { around, bodiesOf, nameOfTable, outline, seen, Shape, StandingTool, type Body, type View } from './Scene';
import { Arrow } from './solid';

const t = text.setup.picture;
const S = settings.scene;

interface Props {
  step: MillStep;
  settled: SettledJob;
  units: Units;
}

/** Shows which face to touch and from where, drawn from the job's own numbers. The face is orange. */
export function TouchPicture({ step, settled }: Props) {
  return (
    <div className="viewer drawing scene">
      <Touching settled={settled} face={step.kind === 'touch' ? step.key : null} />
      <p className="note">{t.note}</p>
    </div>
  );
}

/** A thin layer of the blank at the face that is touched. */
function faceOf({ from, to, round }: Body, face: TouchKey): Body | null {
  const [a, b] = [[...from], [...to]] as [[number, number, number], [number, number, number]];
  if (face === 'top' || face === 'level') a[2] = to[2] - S.skin;
  else if (round) return null;
  else if (face === 'left') b[0] = from[0] + S.skin;
  else if (face === 'right') a[0] = to[0] - S.skin;
  else if (face === 'front') b[1] = from[1] + S.skin;
  else a[1] = to[1] - S.skin;
  return { from: a, to: b, round };
}

/** The clamped blank with the tool at the face it touches. */
function Touching({ settled, face }: { settled: SettledJob; face: TouchKey | null }) {
  const { tool } = touchOff(settled);
  const { measured: m, bar } = settled;
  const { table, vise, blank, floor } = bodiesOf(settled);
  // between front and back, a side view shows where the tool is
  const side = face === 'front' || face === 'back' || face === 'level' ? 'right' : 'front';
  const view: View = { side, straight: !!bar || (face !== null && face !== 'top') };
  const [r, wide] = [tool.tool.diameter.value / 2, tool.holder.nutRadius.value];
  const reach = tool.measured.stickOut + tool.holder.length.value * S.nut;

  const lying = face === 'level';
  const beside = { left: [blank.from[0] - r, m.centreY], right: [blank.to[0] + r, m.centreY], front: [m.centreX, blank.from[1] - r], back: [m.centreX, blank.to[1] + r] } as const;
  const [x, y] = face === null || face === 'top' ? [m.centreX, m.centreY] : lying ? [m.centreX, blank.from[1] + inFromEdge] : beside[face];
  const flat = face === null || face === 'top' || lying;
  const spot = seen(view, [x, y, flat ? m.stockTop : m.stockTop - inFromEdge]);
  const tip: Pair = lying ? [spot[0], spot[1] + r] : spot;
  const ends: Pair[] = lying ? [[tip[0] - reach, tip[1] + wide]] : [[tip[0] - wide, tip[1] + reach], [tip[0] + wide, tip[1] + reach]];

  const skin = face && faceOf(blank, face);
  const frame = around([...[table, ...vise, blank].flatMap((b) => outline(b, view)), ...ends]);
  const near = side === 'front' ? ([m.viseCentreX, vise[0]!.from[1]] as const) : ([vise[0]!.to[0], m.viseCentreY] as const);
  const front = side === 'front' ? ([m.centreX, blank.from[1]] as const) : ([blank.to[0], m.centreY] as const);
  // it comes from above, or from beyond the side that it touches
  const from = face === 'left' || face === 'front' ? -1 : 1;
  return (
    <Drawing frame={frame} letter={S.letter}>
      {(size) => {
        const words = size * S.letter;
        const above = lying ? tip[0] - inFromEdge / 2 : tip[0] + wide + S.head;
        return (
          <>
            <Shape of={table} view={view} kind="steel" />
            {vise.slice(0, 2).map((v, i) => <Shape key={i} of={v} view={view} kind="held" />)}
            <Shape of={blank} view={view} kind="stock" />
            {skin && <Shape of={skin} view={view} kind="taken" />}
            {vise[2] && <Shape of={vise[2]} view={view} kind="held" />}
            <g transform={lying ? `rotate(-90 ${tip[0]} ${-tip[1]})` : undefined}>
              <StandingTool of={tool} at={tip} round={isRound(tool.tool)} />
            </g>
            {flat && face && <Arrow from={[above, tip[1] + r + S.arrow + (lying ? r : 0)]} to={[above, tip[1] + (lying ? 2 * r : 0)]} size={S.head} />}
            {!flat && <Arrow from={[tip[0] + from * (r + S.arrow), tip[1] + S.head]} to={[tip[0] + from * (r + 1), tip[1] + S.head]} size={S.head} />}

            <Word at={nameOfTable(table, view)}>{t.table}</Word>
            {!bar && <Word at={seen(view, [...near, (side === 'front' ? floor : m.jawTop) / 2])}>{t.vise}</Word>}
            <Word at={seen(view, [...front, (m.jawTop + m.stockTop) / 2])}>{bar ? t.bar : t.blank}</Word>
            {!lying && <Word at={[tip[0] - wide - words * 0.4, tip[1] + tool.measured.stickOut * 0.7]} kind="before">{t.tool}</Word>}
            {lying && <Word at={[tip[0] - tool.measured.stickOut / 2, tip[1] - r - words]}>{t.tool}</Word>}
            {view.straight && face && (
              <>
                <Word at={[Math.min(...outline(table, view).map(([a]) => a)) - words * 0.4, 0]} kind="before">{side === 'front' ? t.left : t.front}</Word>
                <Word at={[frame[2] + words * 0.4, 0]} kind="aside">{side === 'front' ? t.right : t.back}</Word>
              </>
            )}
            <Word at={[(frame[0] + frame[2]) / 2, frame[1] - words]} kind="quiet">{t.seen[side]}</Word>
          </>
        );
      }}
    </Drawing>
  );
}
