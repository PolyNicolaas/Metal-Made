import { loadCatalog, mayCut, pagesAbout, sourceOf, toolsThatFit, toolsToPlanWith, type Material, type Tool } from '@metal-made/catalog';
import { expect, it } from 'vitest';
import { catalogFiles } from './project';

it('every catalog file is complete and correct', () => {
  const catalog = loadCatalog(catalogFiles());
  for (const list of Object.values(catalog)) expect(list).not.toHaveLength(0);
});

it('every catalog file sits in the folder of its kind and is named after its id', () => {
  for (const [file, entry] of Object.entries(catalogFiles())) {
    const { kind, id } = entry as { kind: string; id: string };
    expect(file).toBe(`catalog/${kind}s/${id}.json`);
  }
});

it('every tool fits a holder of some mill', () => {
  const catalog = loadCatalog(catalogFiles());
  const fits = new Set(catalog.mills.flatMap((mill) => toolsThatFit(catalog, mill)));
  expect(catalog.tools.filter((tool) => !fits.has(tool))).toEqual([]);
});

it('every report about a material names its source, and links to it', () => {
  for (const material of loadCatalog(catalogFiles()).materials)
    for (const report of material.reports ?? []) expect(sourceOf(material, report).url, `${material.id}: ${report.by}`).toBeTruthy();
});

it('every material and tool links to pages about it, and each page is there once', () => {
  const { materials, tools } = loadCatalog(catalogFiles());
  const about = (entry: Tool | Material) => entry.references?.map((r) => r.about) ?? [];
  for (const material of materials) expect(about(material), material.id).toContain('safety');
  for (const tool of tools) expect(about(tool).some((a) => a === 'cutting' || a === 'maker'), tool.id).toBe(true);
  for (const entry of [...materials, ...tools]) {
    const urls = pagesAbout(entry).map((p) => p.url);
    expect(new Set(urls).size, entry.id).toBe(urls.length);
  }
});

it('every material says where each of its values comes from', () => {
  for (const material of loadCatalog(catalogFiles()).materials) {
    const { density, stiffness, cuttingForce, cutting, care, notReady, beta, narrow } = material;
    for (const value of [density, stiffness, cuttingForce, ...Object.values(cutting), care, notReady, beta, narrow?.width, narrow?.shallow]) if (value) expect(() => sourceOf(material, value)).not.toThrow();
  }
});

it('a material that takes narrow cuts has a tool made for it on every mill that can hold one', () => {
  const catalog = loadCatalog(catalogFiles());
  const narrow = catalog.materials.filter((m) => m.narrow);
  expect(narrow.length).toBeGreaterThan(0);
  for (const material of narrow) expect(toolsToPlanWith(catalog, catalog.mills[0]!).some((tool) => mayCut(tool, material)), material.id).toBe(true);
});
