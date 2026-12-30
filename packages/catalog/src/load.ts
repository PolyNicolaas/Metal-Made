import { entrySchema, type CatalogEntry, type Fixture, type Holder, type Material, type Mill, type Reference, type Source, type Tool } from './schema';

export interface Catalog {
  mills: Mill[];
  holders: Holder[];
  fixtures: Fixture[];
  tools: Tool[];
  materials: Material[];
}

/** Lists every problem found, so a broken catalog can be fixed in one go. */
export class CatalogError extends Error {
  constructor(readonly problems: string[]) {
    super(`The catalog has ${problems.length} problem${problems.length === 1 ? '' : 's'}:\n${problems.join('\n')}`);
    this.name = 'CatalogError';
  }
}

/** Every "from" key used anywhere in an entry. */
function sourceKeys(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(sourceKeys);
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, v]) => (key === 'from' && typeof v === 'string' ? [v] : sourceKeys(v)));
}

/** Turns parsed JSON files, keyed by file name, into a checked catalog. */
export function loadCatalog(files: Record<string, unknown>): Catalog {
  const problems: string[] = [];
  const entries: { file: string; entry: CatalogEntry }[] = [];

  for (const [file, data] of Object.entries(files)) {
    const result = entrySchema.safeParse(data);
    if (!result.success) {
      problems.push(...result.error.issues.map((i) => `${file}: ${i.path.join('.') || 'file'}: ${i.message}`));
      continue;
    }
    const entry = result.data;
    const used = new Set(sourceKeys(entry));
    for (const key of used) if (!Object.hasOwn(entry.sources, key)) problems.push(`${file}: source "${key}" is not listed under sources`);
    for (const key of Object.keys(entry.sources)) if (!used.has(key)) problems.push(`${file}: source "${key}" is never used`);
    const twin = entries.find((e) => e.entry.kind === entry.kind && e.entry.id === entry.id);
    if (twin) problems.push(`${file}: ${entry.kind} "${entry.id}" is already in ${twin.file}`);
    entries.push({ file, entry });
  }

  const pick = <K extends CatalogEntry['kind']>(kind: K) =>
    entries
      .map((e) => e.entry)
      .filter((e): e is Extract<CatalogEntry, { kind: K }> => e.kind === kind)
      .sort((a, b) => a.name.localeCompare(b.name));
  const catalog: Catalog = { mills: pick('mill'), holders: pick('holder'), fixtures: pick('fixture'), tools: pick('tool'), materials: pick('material') };

  for (const { file, entry } of entries) {
    if (entry.kind === 'mill')
      for (const holder of entry.holders)
        if (!catalog.holders.some((h) => h.id === holder)) problems.push(`${file}: holder "${holder}" does not exist`);
    if (entry.kind === 'mill')
      for (const fixture of entry.fixtures)
        if (!catalog.fixtures.some((f) => f.id === fixture)) problems.push(`${file}: fixture "${fixture}" does not exist`);
    if (entry.kind === 'tool')
      for (const family of entry.cuts?.families ?? [])
        if (!catalog.materials.some((m) => m.family === family)) problems.push(`${file}: no material belongs to family "${family}"`);
  }

  if (problems.length) throw new CatalogError(problems);
  return catalog;
}

/** The source behind one value of an entry. */
export function sourceOf(entry: CatalogEntry, value: { from: string }): Source {
  const source = entry.sources[value.from];
  if (!source) throw new Error(`${entry.id} has no source "${value.from}"`);
  return source;
}

/** Every page to read about a tool or material, each once: its references, then the sources of its values. What others report is left out, because each report has its own link. */
export function pagesAbout(entry: Tool | Material): { about: Reference['about'] | 'source'; title: string; url: string }[] {
  const reported = new Set(entry.kind === 'material' ? entry.reports?.map((r) => r.from) : []);
  const sources = Object.entries(entry.sources).flatMap(([key, { title, url }]) => (url && !reported.has(key) ? [{ about: 'source' as const, title, url }] : []));
  const all = [...(entry.references ?? []), ...sources];
  return all.filter((p, i) => all.findIndex((o) => o.url === p.url) === i);
}
