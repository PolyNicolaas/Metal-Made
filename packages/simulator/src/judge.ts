import { move, partTops, postSolid, type Triangles } from '@metal-made/toolpath';
import { bend } from './bend';
import type { Blank } from './blank';
import { compare } from './compare';
import type { Flex } from './flex';
import type { Log } from './log';
import { FACET_SLACK } from './mover';
import { turnedOver } from './over';
import type { Comparison, SimulatorInput, Weakest } from './types';
import rules from './rules.json';

const MAX_GOUGE = rules.judge.maxGouge;
const MAX_LEFT = rules.judge.maxLeft;
const MAX_THICK = rules.judge.maxThick; // share of the surface
const FAR_BENT = rules.judge.farBent; // times the most it may bend. The estimate is rough, so a little more only warns

/** Reports every side from which the program cut into the part or the post. */
function findGouges({ part, post, mill }: SimulatorInput, { views, barrels }: Blank, log: Log): void {
  const report = (deepIn: (solid: Triangles) => number, detail: string) => {
    const deep = deepIn(part);
    if (deep > MAX_GOUGE) log.report('problem', 'cuts-into-part', { value: deep, detail });
    const intoPost = post ? deepIn(postSolid(post)) : 0;
    if (intoPost > MAX_GOUGE) log.report('problem', 'cuts-into-post', { value: intoPost, detail });
  };
  for (const { cut, pose, slack, id } of views)
    if (cut) report((solid) => partTops(move(solid, pose), slack).reduce((worst, z, i) => Math.max(worst, z - slack.h[i]!), 0), id);
  for (const barrel of barrels) report((solid) => barrel.gouge(solid, FACET_SLACK), mill.turning[barrel.axis]!.letter);
}

/** Looks at what the finished program left of the blank. */
export function judge(input: SimulatorInput, blank: Blank, flex: Flex, cell: number, log: Log): { comparison: Comparison; bend: number } {
  const { part, stock, bar, post, before, goesOn, mostBend, checksThin = true } = input;
  findGouges(input, blank, log);
  const { barrels } = blank;
  const own = blank.views.filter((v) => v.cut);
  const left = { views: [...own, ...(before ? turnedOver(before, stock) : [])], barrels };
  const comparison = compare(part, stock, left, cell, post, bar);
  // a program that only tests the mill leaves the blank as it was
  if (!goesOn && (own.length || barrels.length)) {
    if (comparison.most > MAX_LEFT) log.report('warning', 'unfinished', { value: comparison.most });
    if (comparison.thick > MAX_THICK) log.report('warning', 'not-to-size', { value: Math.round(comparison.thick * 100), detail: String(comparison.tooThick) });
  }
  const bent = bend(input, left, cell);
  const level = (moved: number) => (moved > mostBend * FAR_BENT ? 'problem' : 'warning');
  if (bent === Infinity || (!goesOn && flex.isLoose())) log.report('problem', 'cut-loose');
  const during = (code: 'bends' | 'part-bends', { bend, line, time, at, thick, above }: Weakest) => {
    if (bend > mostBend) log.report(level(bend), code, { value: bend, line, thin: { at, thick, above } }, time);
  };
  // what is under the part is weakest at the end, unless a later cut left less to push on
  if (flex.under && flex.under.bend > bent) during('bends', flex.under);
  else if (bent !== Infinity && bent > mostBend) log.report(level(bent), 'bends', { value: bent });
  if (checksThin && flex.part) during('part-bends', flex.part);
  return { comparison, bend: bent };
}
