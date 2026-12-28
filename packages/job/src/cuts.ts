import { z } from 'zod';
import { cutting, emptyTool, type Job } from './job';
import type { SettledJob } from './settle';

const toolUsed = z.strictObject({ id: z.string(), name: z.string(), cutting: cutting.required() });
/** What the person says about a real cut, with the settings it was made with. */
const cutRecord = z.strictObject({
  /** Milliseconds since 1970. Tells one record from another. */
  at: z.number(),
  millId: z.string(),
  materialId: z.string(),
  part: z.string(),
  finish: z.boolean(),
  tools: z.array(toolUsed).min(1),
  went: z.enum(['well', 'mixed', 'badly']),
  note: z.string(),
});
export type CutRecord = z.infer<typeof cutRecord>;
export type Went = CutRecord['went'];

/** What was kept. One record that can't be read doesn't take the others with it. */
export function readCuts(text: string | null): CutRecord[] {
  try {
    const kept: unknown = JSON.parse(text ?? '[]');
    return Array.isArray(kept) ? kept.flatMap((k) => cutRecord.safeParse(k).data ?? []) : [];
  } catch {
    return [];
  }
}

export const recordCut = ({ mill, material, tools, finish }: SettledJob, about: Pick<CutRecord, 'at' | 'part' | 'went' | 'note'>): CutRecord => ({
  ...about,
  millId: mill.id,
  materialId: material.id,
  finish,
  tools: tools.map(({ tool, cutting }) => ({ id: tool.id, name: tool.name, cutting })),
});

/** The same job with the material, tools and settings of an earlier cut. A tool that stays keeps its measurements. */
export const likeCut = (job: Job, cut: CutRecord): Job => ({
  ...job,
  materialId: cut.materialId,
  finish: cut.finish,
  tools: cut.tools.map(({ id, cutting }, i) => {
    const own = job.tools[i];
    return { ...(own?.toolId === id ? own : emptyTool), toolId: id, cutting };
  }),
});

/** The same job in another material. The changed cutting values belonged to the old one. */
export const inMaterial = (job: Job, materialId: string): Job =>
  materialId === job.materialId ? job : { ...job, materialId, tools: job.tools.map((own) => ({ ...own, cutting: emptyTool.cutting })) };
