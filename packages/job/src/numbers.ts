export const clamp = (v: number, { min, max }: { min: number; max: number }) => Math.min(max, Math.max(min, v));
export const roundTo = (v: number, step: number) => Number(Math.max(step, Math.round(v / step) * step).toFixed(6));
export const roundUpTo = (v: number, step: number) => Number((Math.ceil(v / step - 1e-6) * step).toFixed(6));
