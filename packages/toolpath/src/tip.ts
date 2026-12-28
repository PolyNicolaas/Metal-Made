/** How far the edge of a tool with a round end lies above its tip, this far from its middle. A flat end lies level with it. */
export function riseOf(radius: number, away: number, round = false): number {
  return round ? radius - Math.sqrt(Math.max(0, radius * radius - away * away)) : 0;
}
