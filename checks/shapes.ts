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
