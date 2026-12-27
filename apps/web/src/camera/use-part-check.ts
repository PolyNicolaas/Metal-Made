import type { PartCheck } from '@metal-made/camera';
import type { Frame } from '@metal-made/connections';
import type { SettledJob } from '@metal-made/job';
import type { Triangles } from '@metal-made/toolpath';
import { useCallback, useEffect, useState } from 'react';
import settings from '../config/camera.json';
import type { Bumped, CameraState } from './use-camera';

export interface PartShot {
  tilt: number;
  turn: number;
  taken: { frame: Frame; check: PartCheck } | null;
}
const fresh = (): PartShot[] => (settings.partAngles as [number, number][]).map(([tilt, turn]) => ({ tilt, turn, taken: null }));

/** Compares pictures of the finished part with its design, where the plan put it. */
export function usePartCheck(camera: CameraState, settled: SettledJob | null, placed: Triangles | null) {
  const [shots, setShots] = useState(fresh);
  const [selected, setSelected] = useState<number | null>(null);
  const [bumped, setBumped] = useState<Bumped>('no');
  const { result, lens, run, picture, ask, bumpedSince, setStill } = camera;
  const known = result && lens && settled && placed ? { result, lens, settled, placed } : null;
  const forget = useCallback(() => {
    setShots(fresh());
    setSelected(null);
    setBumped('no');
  }, []);
  // a comparison is only right for the design and camera place it was made with
  useEffect(forget, [placed, result, forget]);

  const take = async (i: number) => {
    const { tilt, turn } = shots[i]!;
    const { stockX, stockY, centreX, centreY, stockTop, jawTop, tableOffset } = known!.settled.measured;
    const frame = await picture(() => ask('practicePart', known!.placed, tilt, turn));
    setStill(frame);
    setSelected(null);
    const moved = await bumpedSince(frame);
    setBumped(moved);
    if (moved === 'yes' || moved === 'hidden') return; // the comparison could be wrong
    const blank = known!.result.measured?.block ?? { sizeX: stockX, sizeY: stockY, centreX, centreY, top: stockTop - tableOffset, twist: 0 };
    const check = await ask('compare', known!.lens.lens, known!.result.camera, tilt, turn, known!.placed, frame, blank, jawTop - tableOffset);
    setShots((now) => now.map((s, j) => (j === i ? { tilt, turn, taken: { frame, check } } : s)));
    setSelected(i);
  };
  return {
    ready: known !== null,
    shots, selected, bumped,
    take: (i: number) => run(() => take(i)),
    takeAll: () =>
      run(async () => {
        for (let i = 0; i < shots.length; i++) await take(i);
      }),
    setAngle: (i: number, angle: Partial<Pick<PartShot, 'tilt' | 'turn'>>) => {
      setShots((now) => now.map((s, j) => (j === i ? { ...s, ...angle, taken: null } : s)));
      if (selected === i) setSelected(null);
    },
    show: (i: number) => {
      setSelected(i);
      setStill(shots[i]!.taken!.frame);
    },
    deselect: () => setSelected(null),
  };
}
export type PartCheckState = ReturnType<typeof usePartCheck>;
