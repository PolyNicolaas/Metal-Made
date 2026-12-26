import text from '../config/text.json';
import { workflow } from '../workflow';

const t = text.workflow;

export function Workflow({ hasMillLink }: { hasMillLink: boolean }) {
  return (
    <section>
      <h1>{t.title}</h1>
      <p className="intro">{t.intro}</p>
      <ol className="steps">
        {workflow.map(({ step, parts }) => (
          <li key={step} id={step}>
            <h2>{text.steps[step]}</h2>
            <ul>
              {parts.map(({ id, needsMill }) => {
                const off = needsMill && !hasMillLink;
                return (
                  <li key={id} className={off ? 'off' : undefined} aria-disabled={off || undefined}>
                    {t.parts[id]}
                    <small>{off ? t.needsMill : t.planned}</small>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ol>
    </section>
  );
}
