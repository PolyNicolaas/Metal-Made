import { expect, it } from 'vitest';
import { touchOf } from './around';

it('finds the highest point of a triangle under a flat tool', () => {
  const radius = 1.5;
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 200; n++) {
    const t = Array.from({ length: 9 }, () => random() * 8 - 4);
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = t as [number, number, number, number, number, number, number, number, number];
    const at = random() * 2 - 1;
    let top = -Infinity;
    for (let i = 0; i <= 150; i++)
      for (let j = 0; i + j <= 150; j++) {
        const [u, v] = [i / 150, j / 150];
        const [x, y] = [ax + (bx - ax) * u + (cx - ax) * v, ay + (by - ay) * u + (cy - ay) * v - at];
        if (x * x + y * y <= radius * radius) top = Math.max(top, az + (bz - az) * u + (cz - az) * v);
      }
    const found = touchOf(t, at, radius);
    // never lower than what the spots say, and hardly higher
    if (top > -Infinity) {
      expect(found).toBeGreaterThanOrEqual(top - 1e-9);
      expect(found - top).toBeLessThan(0.6);
    }
  }
});
