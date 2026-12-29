import { useCallback, useEffect, useState } from 'react';
import settings from '../config/simulate.json';
import type { SimulatedProgram } from './plan-worker';

/** Where the simulated job is, in seconds, and what moves it along. */
export function usePlayback(job: SimulatedProgram | null, visible: boolean) {
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(settings.speed);
  const end = job?.result.seconds ?? 0;

  useEffect(() => {
    setTime(0);
    setPlaying(false);
  }, [job]);
  useEffect(() => {
    if (!playing || !visible) return;
    let last = performance.now();
    let request = requestAnimationFrame(function next(now) {
      const passed = ((now - last) / 1000) * speed;
      last = now;
      setTime((t) => Math.min(end, t + passed));
      request = requestAnimationFrame(next);
    });
    return () => cancelAnimationFrame(request);
  }, [playing, visible, speed, end]);
  useEffect(() => {
    if (playing && time >= end) setPlaying(false);
  }, [playing, time, end]);

  const seek = useCallback((to: number) => {
    setPlaying(false);
    setTime(to);
  }, []);
  const toggle = () => {
    if (!playing && time >= end) setTime(0);
    setPlaying(!playing);
  };
  return { time, end, playing, speed, setSpeed, seek, toggle };
}
export type Playback = ReturnType<typeof usePlayback>;
