import type { SettledJob } from '@metal-made/job';
import { showNumber } from '../ui/format';

const say = (values: Record<string, number>, guessed: (key: string) => boolean = () => false) =>
  Object.entries(values).map(([key, v]) => `${key} ${showNumber(v, 3)}${guessed(key) ? ' (guess)' : ''}`).join(', ');

/** A job in plain text, without the design, for whoever looks into a problem with it. */
export function jobDetails(settled: SettledJob, messages: string[], { build, browser }: { build: string; browser: string }): string {
  const { mill, material, tools, sides, post, bar, steps, angled, around, under, finish, partSize, measured, guesses } = settled;
  const on = { finish, angled: angled !== null, around: around !== null, under: under?.found === true };
  return [
    ...messages.map((m) => `- ${m}`),
    '',
    `Mill: ${mill.id}`,
    `Material: ${material.id}`,
    `Held in: ${bar?.fixture.id ?? 'vise'}`,
    ...tools.flatMap(({ tool, holder, number, measured, cutting }) => [`T${number}: ${tool.id} in ${holder.id}, ${say(measured)}`, `  ${say(cutting)}`]),
    `Part: ${partSize.map((v) => showNumber(v, 2)).join(' x ')} mm`,
    `Measured: ${say(measured, (key) => (guesses as string[]).includes(key))}`,
    `Sides: ${sides.filter((s) => !s.between).map((s) => s.id).join(', ')}`,
    `Post: ${post ? `${showNumber(post.width, 2)} wide, ${showNumber(post.height, 2)} high` : 'no'}. Small steps: ${steps ? `${showNumber(steps.angle, 1)} degrees` : 'no'}. ${Object.entries(on).map(([k, v]) => `${k}: ${v ? 'yes' : 'no'}`).join('. ')}`,
    `App: ${build}`,
    `Browser: ${browser}`,
  ].join('\n');
}
