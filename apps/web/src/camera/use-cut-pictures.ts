import type { CutPicture, PictureStore } from '@metal-made/connections';
import { useCallback, useEffect, useRef, useState } from 'react';
import settings from '../config/camera.json';
import { fromJpeg, toJpeg } from './jpeg';
import type { CameraState } from './use-camera';

const { cut } = settings;

/** Takes and keeps pictures while the mill cuts. */
export function useCutPictures(camera: CameraState, store: PictureStore) {
  const [pictures, setPictures] = useState<CutPicture[]>([]);
  const [every, setEvery] = useState(cut.first);
  const [running, setRunning] = useState(false);
  const [kept, setKept] = useState(true); // whether the browser agrees to keep them
  useEffect(() => {
    store.list().then(
      (before) => setPictures((now) => [...before, ...now]),
      () => setKept(false),
    );
  }, [store]);

  const latest = useRef(camera);
  latest.current = camera;
  const count = useRef(0);
  count.current = pictures.length;
  const take = useCallback(
    async (reason: CutPicture['reason']) => {
      const { source, picture, ask, bumpedSince } = latest.current;
      if (!source) return;
      const frame = await picture(() => ask('practiceBlank', ...(settings.angles[0] as [number, number])));
      const bumped = await bumpedSince(frame);
      const made: CutPicture = { takenAt: frame.takenAt, reason, jpeg: await toJpeg(frame, cut.quality), bumped: bumped === 'yes' ? true : bumped === 'no' ? false : null };
      setPictures((now) => [...now, made].slice(-cut.keep));
      if (source.kind === 'practice') return; // practice is not worth keeping
      try {
        await store.add(made);
        const all = count.current >= cut.keep ? await store.list() : [];
        for (const old of all.slice(0, -cut.keep)) await store.remove(old.takenAt);
      } catch {
        setKept(false);
      }
    },
    [store],
  );

  const on = running && camera.source !== null;
  useEffect(() => {
    if (camera.source === null) setRunning(false);
  }, [camera.source]);
  useEffect(() => {
    if (!on) return;
    const failed = (e: unknown) => console.error(e); // one missed picture must not end the record
    const timer = setInterval(() => take('timed').catch(failed), every * 1000);
    // a computer that falls asleep takes no pictures
    const awake = navigator.wakeLock?.request('screen').catch(() => null);
    return () => {
      clearInterval(timer);
      void awake?.then((lock) => lock?.release());
    };
  }, [on, every, take]);

  return {
    pictures, every, setEvery, running: on, kept,
    start: () =>
      camera.run(async () => {
        await take('start');
        setRunning(true);
      }),
    stop: () => {
      setRunning(false);
      void camera.run(() => take('end'));
    },
    takeNow: () => camera.run(() => take('by-hand')),
    show: (p: CutPicture) => camera.run(async () => camera.setStill(await fromJpeg(p.jpeg, p.takenAt))),
    clear: () => {
      setPictures([]);
      store.clear().catch(() => setKept(false));
    },
  };
}
export type CutPictures = ReturnType<typeof useCutPictures>;
