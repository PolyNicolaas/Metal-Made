/** A closed round shape about Z, from its outline as [radius, height], from the bottom up. */
export function turnedShape(outline: [number, number][], sides = 64): Float32Array {
  const at = ([r, z]: [number, number], i: number) => [r * Math.cos((2 * Math.PI * i) / sides), r * Math.sin((2 * Math.PI * i) / sides), z];
  const loop: [number, number][] = [[0, outline[0]![1]], ...outline, [0, outline.at(-1)![1]]];
  const out: number[] = [];
  for (let i = 0; i < sides; i++)
    for (let k = 0; k + 1 < loop.length; k++) {
      const [a, b] = [loop[k]!, loop[k + 1]!];
      if (a[0]) out.push(...at(a, i), ...at(a, i + 1), ...at(b, i));
      if (b[0]) out.push(...at(a, i + 1), ...at(b, i + 1), ...at(b, i));
    }
  return new Float32Array(out);
}
/** A spool: a round waist that can't be reached from above. */
export const spool = turnedShape([[7, 0], [7, 3], [4, 6], [4, 9], [7, 12], [7, 14]]);

/** A finger ring that lies flat, 18.2 mm wide inside. Its band is 2 mm thick, bulges outside, and is a little wider at both ends of the hole. */
export const ring = ((sides = 96) => {
  const profile: [number, number][] = [[9.4, 0], [10.4, 0], [10.9, 1.5], [11.1, 3], [10.9, 4.5], [10.4, 6], [9.4, 6], [9.17, 4.5], [9.1, 3], [9.17, 1.5]];
  const at = ([r, z]: [number, number], i: number) => [r * Math.cos((2 * Math.PI * i) / sides), r * Math.sin((2 * Math.PI * i) / sides), z];
  return new Float32Array(Array.from({ length: sides }, (_, i) => profile.flatMap((a, k) => {
    const b = profile[(k + 1) % profile.length]!;
    return [...at(a, i), ...at(a, i + 1), ...at(b, i), ...at(a, i + 1), ...at(b, i + 1), ...at(b, i)];
  })).flat());
})();

/** A block whose top slopes towards the front, with a square pocket that goes straight into the slope. */
export function slopedPocket({ size = [26, 22, 20], angle = 35, pocket = 7, depth = 6 } = {}): Float32Array {
  type P = [number, number, number];
  const [w, d, h] = size as P;
  const slant = Math.tan((angle * Math.PI) / 180);
  const top = (x: number, y: number): P => [x, y, h - (d - y) * slant];
  const [s, c] = [Math.sin((angle * Math.PI) / 180), Math.cos((angle * Math.PI) / 180)];
  const corners: P[] = [top(0, 0), top(w, 0), top(w, d), top(0, d)];
  const half = pocket / 2;
  const inner = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]) => top(w / 2 + a * half, d / 2 + b * half * c));
  const bottom = inner.map(([x, y, z]): P => [x, y + s * depth, z - c * depth]);
  const floor: P[] = [[0, 0, 0], [w, 0, 0], [w, d, 0], [0, d, 0]];
  const out: number[] = [];
  const face = (p: P, q: P, r: P, t: P) => out.push(...p, ...q, ...r, ...p, ...r, ...t);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    face(corners[i]!, corners[j]!, inner[j]!, inner[i]!);
    face(inner[i]!, inner[j]!, bottom[j]!, bottom[i]!);
    face(floor[i]!, floor[j]!, corners[j]!, corners[i]!);
  }
  face(bottom[0]!, bottom[1]!, bottom[2]!, bottom[3]!);
  face(floor[3]!, floor[2]!, floor[1]!, floor[0]!);
  return new Float32Array(out);
}
