import text from '../config/text.json';

/** Shown in place of a step that has no part to work on. */
export function OpenFirst({ busy }: { busy: boolean }) {
  return busy ? (
    <p role="status">{text.part.busy}</p>
  ) : (
    <p>
      <a className="button" href="#part">
        {text.openFirst}
      </a>
    </p>
  );
}
