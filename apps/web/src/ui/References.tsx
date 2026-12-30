import { pagesAbout, type Material, type Tool } from '@metal-made/catalog';
import text from '../config/text.json';
import { Cited } from './Cited';

const t = text.references;

/** Pages to read more about a tool or material. */
export function References({ entry }: { entry: Tool | Material }) {
  const pages = pagesAbout(entry);
  if (!pages.length) return null;
  return (
    <>
      <h3>{t.title}</h3>
      <p className="soft">{t.note}</p>
      <ul className="references">
        {pages.map(({ about, title, url }) => (
          <li key={url}>
            <small>{t.about[about]}</small>
            <Cited title={title} url={url} />
          </li>
        ))}
      </ul>
    </>
  );
}
