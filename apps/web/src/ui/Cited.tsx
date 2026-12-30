/** The title of a source, with a link when it has a page. That opens beside the app, so the part stays open. */
export const Cited = ({ title, url }: { title: string; url?: string | undefined }) =>
  url ? (
    <a href={url} target="_blank" rel="noreferrer">
      {title}
    </a>
  ) : (
    title
  );
