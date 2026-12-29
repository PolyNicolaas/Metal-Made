import { loadCatalog, type Mill } from '@metal-made/catalog';
import { emptyJob, emptyTool, planInput, settle, simulatorInput, type Job } from '@metal-made/job';
import { simulate } from '@metal-made/simulator';
import { plan } from '@metal-made/toolpath';
import { expect, it } from 'vitest';
import { catalogFiles } from './project';
import { spool } from './shapes';

/** Programs written by hand, to check the simulator itself. */
const catalog = loadCatalog(catalogFiles());
const [mill] = catalog.mills as [Mill];
const job: Job = { ...emptyJob, tools: [{ ...emptyTool, toolId: 'flat-1-4in' }, { ...emptyTool, toolId: 'flat-1-8in' }] };
const settled = settle(job, spool, mill, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });
const input = simulatorInput(settled, plan(planInput(job, settled, spool)));
const [thick, thin] = input.tools as [(typeof input.tools)[number], (typeof input.tools)[number]];
const START = 'G21 G90 G94\nG53 G0 Z0.\nG0 A90. B0.\n';

it('does not hold the last cut of a thick tool against the thin one after it', () => {
  const [x0, y0, , x1, , top] = input.stock;
  const fit = (t: typeof thick) => `M5\nG53 G0 Z0.\nT${t.number} M6\nM0\nS9000 M3\nG43 H${t.number}\n`;
  // nearly as long as the thick tool is wide, so its load is not judged yet when the tool changes
  const heavy = `G0 X${x0 - 1} Y${y0 + 5}\nZ${top + 0.2}\nG1 Z${top - thick.advised.depthPerPass} F${thick.advised.feed}\nX${x0 + thick.diameter * 0.3 - 1}\n`;
  const light = `G0 X${x1 - 1} Y${y0 + 4}\nZ${top + 0.2}\nG1 Z${top - 0.1} F${thin.advised.plunge / 2}\nX${x1 - 5} F${thin.advised.feed}\n`;
  const end = 'M5\nG53 G0 Z0.\nM30\n';
  const share = (...parts: string[]) => simulate(START + parts.join('') + end, input).load.share;
  const alone = share(fit(thin), light);
  expect(alone).toBeGreaterThan(0);
  expect(share(fit(thick), heavy, fit(thin), light)).toBeCloseTo(alone, 5);
});

it('starts every file with speeds per minute, as the mill does', () => {
  const file = (code: string) => `G21 G90\n${code}\nM30\n`;
  const feedsWrong = (...files: string[]) => simulate(files, input).issues.some((i) => i.code === 'feed-too-fast');
  const move = `G94\nG0 X0. Y0.\nG53 G1 Z-10. F300`;
  const alone = simulate([file(move)], input).seconds;
  const bare = file(move.replace('G94\n', ''));
  expect(feedsWrong(file('G93'), bare)).toBe(false);
  expect(simulate([file('G93'), bare], input).seconds).toBeCloseTo(alone, 5);
});

it('stops at a line that the mill would refuse for its length', () => {
  const most = mill.controller.maxLineLength.value;
  const codes = (length: number) => simulate(`${START}(${'x'.repeat(length - 2)})\nM30\n`, input).issues.map((i) => i.code);
  expect(codes(most)).not.toContain('line-too-long');
  expect(codes(most + 1)).toContain('line-too-long');
});
