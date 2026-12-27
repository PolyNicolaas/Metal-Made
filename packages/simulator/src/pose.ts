import type { Matrix } from '@metal-made/toolpath';

const ROUNDING = 1e-9;

/**
 * Table position to machine position. Written from the mill's manual and not shared with the planner,
 * so a mistake in one of them shows up as a difference.
 * Up from the table is machine Y, and the front of the part faces the spindle at A0 B0.
 */
export function poseOf(tilt: number, turn: number): Matrix {
  const a = (tilt * Math.PI) / 180;
  const b = (turn * Math.PI) / 180;
  const carry = (x: number, y: number, z: number) => {
    const across = Math.cos(b) * x - Math.sin(b) * y;
    const towards = -Math.sin(b) * x - Math.cos(b) * y;
    return [across, Math.cos(a) * z - Math.sin(a) * towards, Math.sin(a) * z + Math.cos(a) * towards];
  };
  const [i, j, k] = [carry(1, 0, 0), carry(0, 1, 0), carry(0, 0, 1)] as [number[], number[], number[]];
  const exact = (v: number) => (Math.abs(v - Math.round(v)) < ROUNDING ? Math.round(v) || 0 : v);
  return [0, 1, 2].flatMap((r) => [i[r]!, j[r]!, k[r]!]).map(exact) as unknown as Matrix;
}
