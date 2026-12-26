import { loadCatalog } from '@metal-made/catalog';

// every file in the catalog folder is picked up, so adding one needs no change here
const files = import.meta.glob<unknown>('../../../catalog/**/*.json', { eager: true, import: 'default' });

export const readCatalog = () => loadCatalog(files);
