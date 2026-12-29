import { useState, type ReactNode } from 'react';

interface Props {
  title: string;
  /** What is inside at a glance, so nobody has to open it to know. */
  note?: ReactNode;
  /** Something inside needs a look. */
  warns?: boolean;
  /** Only counts when it first appears. After that the person decides. */
  startsOpen?: boolean;
  children: ReactNode;
}

/** Settings that most people can leave alone. */
export function Fold({ title, note, warns, startsOpen = false, children }: Props) {
  const [open] = useState(startsOpen);
  return (
    <details open={open}>
      <summary>
        {title}
        {note && <small className={warns ? 'note warn' : 'note'}>{note}</small>}
      </summary>
      {children}
    </details>
  );
}
