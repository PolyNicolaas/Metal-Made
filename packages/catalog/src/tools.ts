import type { Catalog } from './load';
import type { Fixture, Holder, Material, Mill, Tool } from './schema';

const SLACK = 1e-6;

const smallest = (size: number, { sizes, closes }: { sizes: number[]; closes: number }) => {
  const fits = sizes.filter((s) => size <= s + SLACK && size >= s - closes - SLACK);
  return fits.length ? Math.min(...fits) : null;
};

/** The smallest collet sold for a fixture that takes a bar this thick, or null when none of them does. */
export const colletForBar = (diameter: number, { collets }: Fixture) => smallest(diameter, { sizes: collets.sizes, closes: collets.closes.value });

/** The smallest collet of a holder that takes this tool. Undefined if the holder doesn't say what it takes, null if nothing fits. */
export function colletFor(tool: Tool, { collets }: Holder): number | null | undefined {
  if (!collets) return undefined;
  return smallest(tool.shankDiameter.value, collets);
}

/** The tools that one of the mill's holders can hold. */
export function toolsThatFit({ tools, holders }: Catalog, mill: Mill): Tool[] {
  const own = holders.filter((h) => mill.holders.includes(h.id));
  return tools.filter((tool) => own.some((h) => colletFor(tool, h) !== null));
}

/** Why the app can't plan with a tool yet: a thin neck that the planner and the simulator don't know. */
export const notPlannedFor = ({ reach }: Tool): 'neck' | null => (reach ? 'neck' : null);

/** Whether the end of a tool is half a ball. */
export const isRound = ({ shape }: Pick<Tool, 'shape'>) => shape === 'ball-end-mill';

/** The tools that a job on this mill can use. Flat ends come first, because they suit most parts. */
export const toolsToPlanWith = (catalog: Catalog, mill: Mill) =>
  toolsThatFit(catalog, mill)
    .filter((tool) => notPlannedFor(tool) === null)
    .sort((a, b) => Number(isRound(a)) - Number(isRound(b)));

/** Whether a job may use a tool in this material. A material that takes narrow cuts also needs a tool that is known to be made for it, and those cuts are only planned for a flat end. */
export const mayCut = ({ shape, cuts }: Tool, material: Material) => !material.narrow || (!isRound({ shape }) && cuts?.families.includes(material.family) === true);
/** Whether a tool is made for something else than this material. */
export const madeForOther = ({ cuts }: Tool, material: Material) => cuts !== undefined && !cuts.families.includes(material.family);
