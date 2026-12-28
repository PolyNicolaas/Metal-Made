import { blockByHand, directionsSeen, lowestSeen, outlineSeen, topCornersSeen, type Markers, type Pixel } from '@metal-made/camera';
import type { Frame } from '@metal-made/connections';
import type { SettledJob } from '@metal-made/job';
import { poseAt } from '@metal-made/toolpath';
import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import settings from '../config/camera.json';
import text from '../config/text.json';
import { fill } from '../ui/format';
import type { CameraState } from './use-camera';

const t = text.camera;
const points = (line: Pixel[]) => line.map((p) => p.join()).join(' ');
const ARROWS: Record<string, Pixel> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function Lines({ lines, kind }: { lines: Pixel[][]; kind: string }) {
  return lines.map((l, i) => (
    <g key={i}>
      <polyline className="under" points={points(l)} />
      <polyline className={kind} points={points(l)} />
    </g>
  ));
}
const outlines = (markers: Markers) => Object.values(markers).map((corners): Pixel[] => [...corners, corners[0]!]);

/** The camera's picture, live or taken, with what the app found drawn over it. Children are drawn instead of the blank. */
export function CameraView({ state, settled, legend, children }: { state: CameraState; settled: SettledJob | null; legend?: ReactNode; children?: ReactNode }) {
  const { source, still, sheetView, shots, selected, lens, result, busy, placeCorner } = state;
  const canvas = useRef<HTMLCanvasElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const feed = source?.kind === 'camera' ? source.feed : null;
  useEffect(() => {
    const draw = ({ width, height, data }: Frame) => {
      const c = canvas.current!;
      if (c.width !== width || c.height !== height) Object.assign(c, { width, height });
      c.getContext('2d')!.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
    };
    if (still) return draw(still);
    return feed?.watch(draw);
  }, [still, feed]);

  const real = still ?? source;
  if (!real) return <div className="viewer camera"><p>{t.empty}</p></div>;

  const shot = selected === null || children !== undefined ? null : shots[selected]!;
  const seen = shot && result && lens && settled ? { l: lens.lens, camera: result.camera, table: poseAt(settled.mill, shot.angles) } : null;
  const hand = settled && blockByHand(settled.measured);
  const low = settled ? lowestSeen(settled.measured) : 0;
  const measured = result?.measured?.block;
  const block = measured ?? hand;
  const corners = seen && block ? topCornersSeen(seen.l, seen.camera, seen.table, block).map((c, i) => shot!.placed[i] ?? c) : [];
  const directions = seen && measured && directionsSeen(seen.l, seen.camera, seen.table, measured, settings.arrowBeyond);

  const at = (e: PointerEvent): Pixel => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return [p.x, p.y];
  };
  const unit = real.width / 960; // line widths look the same at every picture size
  return (
    <div className="viewer camera">
      <canvas ref={canvas} role="img" aria-label={t.view} />
      <svg ref={svg} viewBox={`0 0 ${real.width} ${real.height}`} style={{ '--unit': unit } as CSSProperties}>
        {children}
        {sheetView && <Lines lines={outlines(sheetView.markers)} kind="marker" />}
        {shot && !seen && <Lines lines={outlines(shot.taken?.markers ?? {})} kind="marker" />}
        {seen && hand && <Lines lines={outlineSeen(seen.l, seen.camera, seen.table, hand, low)} kind="hand" />}
        {seen && measured && <Lines lines={outlineSeen(seen.l, seen.camera, seen.table, measured, low)} kind="seen" />}
        {directions &&
          (['x', 'y'] as const).map((axis) => (
            <g key={axis}>
              <Lines lines={[directions[axis]]} kind="axis" />
              {directions[axis][1] && (
                <text x={directions[axis][1][0] + 5 * unit} y={directions[axis][1][1]}>
                  {axis.toUpperCase()}+
                </text>
              )}
            </g>
          ))}
        {corners.map(
          (c, i) =>
            c && (
              <circle
                key={i}
                className={shot!.placed[i] ? 'placed' : undefined}
                cx={c[0]}
                cy={c[1]}
                r={9 * unit}
                tabIndex={0}
                role="button"
                aria-label={fill(t.blank.corner, { n: String(i + 1) })}
                onPointerDown={(e) => !busy && e.currentTarget.setPointerCapture(e.pointerId)}
                onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && placeCorner(selected!, i, at(e), false)}
                onPointerUp={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && shot!.placed[i] && placeCorner(selected!, i, at(e), true)}
                onKeyDown={(e: KeyboardEvent) => {
                  const by = ARROWS[e.key];
                  if (!by || busy) return;
                  e.preventDefault();
                  placeCorner(selected!, i, [c[0] + by[0] * settings.arrowKeyStep * unit, c[1] + by[1] * settings.arrowKeyStep * unit], false);
                }}
              />
            ),
        )}
      </svg>
      {legend}
      {seen && (
        <ul className="legend">
          <li className="hand">{t.blank.legend.hand}</li>
          {measured && <li className="seen">{t.blank.legend.camera}</li>}
        </ul>
      )}
    </div>
  );
}
