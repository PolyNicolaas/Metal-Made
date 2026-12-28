import {
  CameraProblem, isBumped, isCardClear, judgeSheet, movedBetween, readCalibration, sheetPictures,
  type BlankPicture, type Calibration, type Markers, type MeasuredBlank, type Pixel, type SheetView,
} from '@metal-made/camera';
import { CameraError, type CameraConnection, type CameraFeed, type Focus, type Frame, type Storage } from '@metal-made/connections';
import type { Mill } from '@metal-made/catalog';
import type { SettledJob } from '@metal-made/job';
import { poseAt } from '@metal-made/toolpath';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import settings from '../config/camera.json';
import { cameraWorker } from './ask-worker';

const keyOf = (feed: CameraFeed) => `lens ${feed.key}`;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

export interface Shot {
  angles: number[];
  taken: (Pick<BlankPicture, 'gray' | 'card'> & { frame: Frame; markers: Markers }) | null;
  /** Top corners put in place by hand. */
  placed: Partial<Record<number, Pixel>>;
}
export type Trouble = { code: CameraProblem['code'] | CameraError['code'] | 'unplugged' | 'moved' | 'failed'; value: number };
export type Source = { width: number; height: number } & ({ kind: 'camera'; feed: CameraFeed; focus: Focus } | { kind: 'practice' });
/** `hidden` when the marker showed before but not now, `unknown` when it never did. */
export type Bumped = 'yes' | 'no' | 'hidden' | 'unknown';
type Kept = { lens: Calibration; focusDistance: number | null };

function readKept(text: string | null): Kept | null {
  try {
    const kept = JSON.parse(text ?? 'null') as Kept | null;
    const lens = readCalibration(JSON.stringify(kept?.lens ?? null));
    return lens && { lens, focusDistance: Number.isFinite(kept!.focusDistance) ? kept!.focusDistance : null };
  } catch {
    return null;
  }
}

/** `start` turns the last axis, which spins the table, so that the card faces the camera. */
const freshShots = (mill: Mill, start = 0): Shot[] =>
  (mill.cameraAngles?.blank ?? []).map((angles) => ({ angles: angles.map((v, i) => (i === angles.length - 1 ? v + start : v)), taken: null, placed: {} }));
/** How the table stands in the first picture. A mill without angles for the camera can still take pictures of a cut. */
export const firstStand = (mill: Mill) => poseAt(mill, mill.cameraAngles?.blank[0] ?? mill.sides[0]!.angles);

class CameraMoved extends Error {
  constructor(readonly pixels: number) {
    super();
  }
}
const troubleFrom = (e: unknown): Trouble => {
  if (e instanceof CameraMoved) return { code: 'moved', value: e.pixels };
  if (e instanceof CameraProblem) return { code: e.code, value: e.value };
  if (e instanceof CameraError) return { code: e.code, value: 0 };
  console.error(e);
  return { code: 'failed', value: 0 };
};

/** The camera, its lens and the pictures of the blank. `open` says whether a screen that uses it is showing. */
export function useCamera(connection: CameraConnection, storage: Storage, mill: Mill, settled: SettledJob | null, open: boolean) {
  const ask = useMemo(cameraWorker, []);
  const [source, setSource] = useState<Source | null>(null);
  const [cameras, setCameras] = useState<{ id: string; label: string }[]>([]);
  const [lens, setLens] = useState<Calibration | null>(null);
  const [lines, setLines] = useState<[number | null, number | null]>([null, null]);
  const [sheet, setSheet] = useState<Markers[]>([]);
  const [sheetView, setSheetView] = useState<{ view: SheetView; markers: Markers } | null>(null);
  const [shots, setShots] = useState<Shot[]>(() => freshShots(mill));
  const [selected, setSelected] = useState<number | null>(null);
  const [still, setStill] = useState<Frame | null>(null);
  const [result, setResult] = useState<MeasuredBlank | null>(null);
  const [practised, setPractised] = useState(false); // whether the pictures are from the pretend camera
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [busy, setBusy] = useState(false);
  const live = useRef<CameraFeed | null>(null);
  const used = useRef(''); // the camera the pictures are from
  const watching = useRef(0); // a new number ends the loop that looks for the sheet

  const forgetBlank = useCallback(() => {
    setShots(freshShots(mill));
    setSelected(null);
    setStill(null);
    setResult(null);
  }, [mill]);
  useEffect(forgetBlank, [forgetBlank]); // pictures of one mill say nothing about another
  const forgetSheet = () => {
    setSheet([]);
    setSheetView(null);
  };
  const stopWatching = () => {
    watching.current++;
    setSheetView(null);
  };
  const close = useCallback(() => {
    watching.current++;
    live.current?.close();
    live.current = null;
    setSource(null);
    setSheetView(null);
  }, []);
  useEffect(() => {
    if (!open) close(); // the camera's light goes off with its screens. The pictures stay
  }, [open, close]);
  useEffect(() => close, [close]);

  /** Shows what went wrong instead of failing silently, and keeps buttons off while it works. */
  const run = async (work: () => Promise<void>) => {
    setTrouble(null);
    setBusy(true);
    try {
      await work();
    } catch (e) {
      setTrouble(troubleFrom(e));
    } finally {
      setBusy(false);
    }
  };

  const connect = (id?: string) =>
    run(async () => {
      close();
      const feed = await connection.open(id);
      live.current = feed;
      feed.onEnd(() => {
        if (live.current !== feed) return;
        close();
        setTrouble({ code: 'unplugged', value: 0 });
      });
      if (used.current !== feed.key) forgetBlank(); // pictures from another camera don't mix
      used.current = feed.key;
      const kept = readKept(await storage.read(keyOf(feed)).catch(() => null));
      const focus = await feed.holdFocus(kept?.focusDistance ?? undefined);
      setLens(kept?.lens ?? null);
      if (practised) setLines([null, null]);
      setPractised(false);
      forgetSheet();
      setStill(null);
      setSelected(null);
      setSource({ kind: 'camera', feed, focus, width: feed.width, height: feed.height });
      setCameras(await connection.list());
    });

  const practise = () =>
    run(async () => {
      close();
      used.current = '';
      const { width, height, line } = await ask('practise', settled!.measured, firstStand(mill));
      setPractised(true);
      if (!(practised && result)) {
        // otherwise carry on where the practice was
        setLens(null);
        setLines([line, line]);
        forgetSheet();
        forgetBlank();
        setStill(await ask('practiceSheet', 0));
      }
      setSource({ kind: 'practice', width, height });
    });

  const refocus = () =>
    run(async () => {
      if (source?.kind !== 'camera') return;
      stopWatching();
      const focus = await source.feed.refocus();
      setSource({ ...source, focus });
      // another focus is another lens
      setLens(null);
      forgetSheet();
      forgetBlank();
    });

  const solve = async (pictures: Markers[]) => {
    try {
      const found = await ask('calibrate', pictures, lines as [number, number], source!.width, source!.height);
      setLens(found);
      forgetBlank();
      if (source!.kind === 'camera') {
        const kept: Kept = { lens: found, focusDistance: source!.focus.distance };
        await storage.write(keyOf(source!.feed), JSON.stringify(kept)).catch(() => {});
      }
    } finally {
      forgetSheet(); // used up, also when they were no good
    }
  };

  /** Takes a picture whenever the sheet is held still in a new way, until there are enough. */
  const watchSheet = () => {
    if (source?.kind !== 'camera') return;
    const { feed } = source;
    const own = ++watching.current;
    void run(async () => {
      const taken = [...sheet];
      let before: Markers | null = null;
      setSheetView({ view: 'not-seen', markers: {} });
      while (watching.current === own && taken.length < sheetPictures) {
        const markers: Markers = await ask('markers', await feed.grab());
        if (watching.current !== own) return;
        const view = judgeSheet(markers, before, taken, feed.width);
        setSheetView({ view, markers });
        if (view === 'good') {
          taken.push(markers);
          setSheet([...taken]);
        }
        before = markers;
        await wait(settings.sheetInterval);
      }
      if (watching.current === own) await solve(taken);
    });
  };
  const practiseSheet = () =>
    run(async () => {
      const taken: Markers[] = [];
      for (let i = 0; i < sheetPictures; i++) {
        const frame = await ask('practiceSheet', i);
        taken.push(await ask('markers', frame));
        setStill(frame);
        setSheetView({ view: 'good', markers: taken[i]! });
        setSheet([...taken]);
      }
      await solve(taken);
      setStill(await ask('practiceBlank', firstStand(mill)));
    });

  const take = async (i: number, now: Shot[]): Promise<Shot[]> => {
    const { angles } = now[i]!;
    const frame = source!.kind === 'camera' ? await source!.feed.grab() : await ask('practiceBlank', poseAt(mill, angles));
    const seen = await ask('read', frame, lens!.print);
    setStill(frame);
    setSelected(null);
    if (!isCardClear(seen.card)) throw new CameraProblem('card-unclear', i);
    const other = now.find((s, j) => j !== i && s.taken && movedBetween(s.taken.markers, seen.markers) !== null);
    const moved = other && movedBetween(other.taken!.markers, seen.markers)!;
    if (moved && isBumped(moved, frame.width)) throw new CameraMoved(moved);
    const next = now.map((s, j) => (j === i ? { angles, taken: { frame, ...seen }, placed: {} } : s));
    setShots(next);
    setSelected(i);
    setResult(null);
    return next;
  };
  const measureFrom = async (now: Shot[]) => {
    const pictures = now.flatMap(({ angles, taken, placed }): BlankPicture[] => (taken ? [{ angles, table: poseAt(mill, angles), gray: taken.gray, card: taken.card, placed }] : []));
    try {
      setResult(await ask('measure', lens!.lens, pictures, settled!.measured));
    } catch (e) {
      setResult(null);
      // the maths counts only the pictures taken, the person counts all rows
      if (e instanceof CameraProblem && e.code === 'angles-disagree') throw new CameraProblem(e.code, now.flatMap((s, i) => (s.taken ? [i] : []))[e.value]);
      throw e;
    }
  };
  /** A picture for the parts that come after the blank. In practice, `pretend` draws it. */
  const picture = async (pretend: () => Promise<Frame>) => (source!.kind === 'camera' ? source!.feed.grab() : pretend());
  /** Whether the camera has moved since the pictures of the blank, going by the marker that never moves. */
  const bumpedSince = async (frame: Frame): Promise<Bumped> => {
    const before = shots.map((s) => s.taken?.markers).find((m) => m && movedBetween(m, m) !== null);
    if (!before) return 'unknown';
    const moved = movedBetween(before, await ask('markers', frame));
    return moved === null ? 'hidden' : isBumped(moved, frame.width) ? 'yes' : 'no';
  };

  return {
    mill, ask, run, picture, bumpedSince, setStill,
    source, cameras, lens, lines, sheet, sheetView, shots, selected, still, result, practised, trouble, busy,
    connect, practise, refocus, watchSheet, practiseSheet, setLines,
    /** Whether the marker that never moves shows in a picture. */
    stillSeen: shots.some((s) => s.taken && movedBetween(s.taken.markers, s.taken.markers) !== null),
    stopSheet: stopWatching,
    calibrateAgain: () => {
      setLens(null);
      forgetSheet();
      forgetBlank();
      setTrouble(null);
    },
    takeShot: (i: number) => run(async () => void (await take(i, shots))),
    practiseShots: () =>
      run(async () => {
        let now = shots;
        for (let i = 0; i < shots.length; i++) now = await take(i, now);
        await measureFrom(now);
      }),
    measure: () => run(() => measureFrom(shots)),
    /** Changing an angle makes its picture useless only if it was typed wrong, so the picture stays. */
    setAngle: (i: number, axis: number, angle: number) => {
      setShots((now) => now.map((s, j) => (j === i ? { ...s, angles: s.angles.with(axis, angle) } : s)));
      setResult(null);
    },
    /** Turns every picture that is still to be taken along with the card. */
    startAt: (turn: number) => setShots((now) => freshShots(mill, turn).map((s, i) => (now[i]!.taken ? now[i]! : s))),
    show: (i: number) => {
      setSelected(i);
      setStill(shots[i]!.taken!.frame);
    },
    showLive: () => {
      setSelected(null);
      setStill(null);
    },
    placeCorner: (i: number, corner: number, at: Pixel, done: boolean) => {
      const next = shots.map((s, j) => (j === i ? { ...s, placed: { ...s.placed, [corner]: at } } : s));
      setShots(next);
      if (done) void run(() => measureFrom(next));
    },
    forgetBlank: useCallback(() => {
      forgetBlank();
      setTrouble(null);
    }, [forgetBlank]),
  };
}
export type CameraState = ReturnType<typeof useCamera>;
