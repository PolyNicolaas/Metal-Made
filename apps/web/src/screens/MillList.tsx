import text from '../config/text.json';
import type { MillStep } from './mill-steps';

const t = text.mill;

/** The guide at a glance: what comes when, what is done, and where to go on. */
export function MillList({ steps, mounted }: { steps: MillStep[]; mounted: boolean }) {
  const open = steps.find((s) => !s.done);
  const started = steps.some((s) => s.done);
  const groups = [...new Set(steps.map((s) => s.group))];
  return (
    <section>
      <h2>{t.title}</h2>
      <p>{t.intro}</p>
      {open && (
        <p>
          <a className="main button" href={mounted ? `#make/${open.id}` : '#setup'}>
            {started ? text.setup.continue : text.setup.start}
          </a>
        </p>
      )}
      <ul className="todo">
        <li>
          <a href="#setup" className={mounted ? 'done' : undefined}>
            <span>{t.steps.setup}</span>
            <span>{mounted ? text.setup.state.done : text.setup.state.open}</span>
          </a>
        </li>
      </ul>
      {groups.map((group) => (
        <div key={group}>
          <h3>{t.groups[group]}</h3>
          <ul className="todo">
            {steps.filter((s) => s.group === group).map((s) => (
              <li key={s.id}>
                <a href={`#make/${s.id}`} className={s.done ? 'done' : undefined}>
                  <span>{s.name}</span>
                  <span>{s.done ? text.setup.state.done : text.setup.state.open}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
