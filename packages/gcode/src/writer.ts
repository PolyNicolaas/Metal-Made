import type { Side } from '@metal-made/toolpath';
import rules from './rules.json';
import type { GcodeJob, GcodeTool } from './types';
import words from './words.json';

const CUT_OFF = '...';
const COMMENT_DECIMALS = 3;
/** Controllers read plain text only, and brackets or percent signs would end a comment or the program. */
const plain = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/[()%;{}]/g, '');
export const fill = (template: string, values: Record<string, string | number>) => template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]));
export const short = (v: number) => String(+v.toFixed(COMMENT_DECIMALS));

/** Always with a decimal point, because some controllers read a bare whole number as thousandths. */
export function decimal(value: number, decimals: number): string {
  const fixed = value.toFixed(Math.max(1, decimals));
  return +fixed === 0 ? '0.' : fixed.replace(/0+$/, '');
}

/** What every program for this mill has in common. The mill's catalog file says how each step is written. */
export function startProgram({ mill, practice }: GcodeJob) {
  const { program, toolChange, maxLineLength } = mill.controller;
  const number = (v: number) => decimal(v, program.decimals);
  const out: string[] = [];
  const add = (lines: string[], values: Record<string, string | number> = {}) => out.push(...lines.map((l) => fill(l, values)));
  /** Words for the person, cut off where the controller would refuse the line. The name of a part can be that long. */
  const say = (template: string, place: string, words: string) => {
    const room = maxLineLength.value - fill(template, { [place]: '' }).length;
    const own = plain(words);
    out.push(fill(template, { [place]: own.length > room ? own.slice(0, room - CUT_OFF.length) + CUT_OFF : own }));
  };
  const comment = (text: string, values: Record<string, string | number> = {}) => say(program.comment, 'comment', fill(text, values));
  const message = (text: string, values: Record<string, string | number>) => say(program.message, 'message', fill(text, values));
  const { x, y, z } = mill.safePosition;
  const pullBack = () => {
    add(program.spindleOff);
    add(program.retract, { safeX: number(x.value), safeY: number(y.value), safeZ: number(z.value) });
  };
  return {
    out,
    number,
    comment,
    message,
    pullBack,
    pause: () => add(program.stop),
    /** Does nothing in a program that never cuts. */
    spindleOn: (spindle: number) => practice || add(program.spindleOn, { spindle: Math.round(spindle) }),
    useOffsets: (tool: GcodeTool) => add(program.useOffsets, { tool: tool.number }),
    /** Call it pulled back, with the table turned and the offsets of the tool in use. */
    checkPosition(tool: GcodeTool, { angles }: Side) {
      if (!program.checkPosition.length) return;
      message(words.checkPosition, { number: tool.number });
      const turned = Object.fromEntries(mill.turning.map(({ letter }, i) => [letter, number(angles[i]!)]));
      add(program.checkPosition, {
        slack: rules.positionSlack,
        X: number(x.value - mill.centre.x.value),
        Y: number(y.value - mill.centre.y.value),
        Z: number(z.value - tool.offset),
        ...turned,
      });
    },
    begin() {
      add(program.modes);
      pullBack();
    },
    /** Call it pulled back. The program stops by itself, because not every mill waits at a tool change. */
    load(tool: GcodeTool) {
      message(words.fit, toolWords(tool));
      add(program.loadTool, { tool: tool.number });
      add([toolChange.stopCode]);
    },
    turnTable: ({ angles }: Side) => add(program.turnTable, Object.fromEntries(mill.turning.map(({ letter }, i) => [letter, number(angles[i]!)]))),
    /** Lets the cuts turn the table until it is called again to end it. */
    turnWhileCutting: (on: boolean) => add(program.turnWhileCutting![on ? 'start' : 'end']),
    /** What the person must set on the mill, and where the program measures from. */
    zero() {
      const { x, y } = mill.centre;
      const middle = mill.turning.length ? words.zero.turning : words.zero.still;
      comment(x.value || y.value ? words.zero.offset : words.zero.none, { middle, x: number(x.value), y: number(y.value) });
    },
    finish() {
      pullBack();
      add(program.end);
      return out.join('\n') + '\n';
    },
    open: () => add(program.start),
  };
}

export type Writer = ReturnType<typeof startProgram>;
/** What the words about a tool can name. */
export const toolWords = ({ number, name, stickOut }: GcodeTool) => ({ number, tool: name, stickOut: short(stickOut) });
