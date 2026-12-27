import app from '../config/app.json';
import text from '../config/text.json';
import { workflow } from '../workflow';

interface Props {
  /** Step the person is in. Null outside the job. */
  step: string | null;
  /** Whether that step itself is open, rather than a screen inside it. */
  exact: boolean;
  workshop: { id: string; open: boolean };
}

export function Header({ step, exact, workshop }: Props) {
  return (
    <header>
      <strong>{app.name}</strong>
      <a className="aside" href={`#${workshop.id}`} aria-current={workshop.open ? 'page' : undefined}>
        {text.workshop.title}
      </a>
      <nav aria-label={text.stepsLabel}>
        <ol>
          {workflow.map(({ step: id }) => (
            <li key={id}>
              <a href={`#${id}`} aria-current={step !== id ? undefined : exact ? 'page' : 'true'}>
                {text.steps[id]}
              </a>
            </li>
          ))}
        </ol>
      </nav>
    </header>
  );
}
