import text from '../config/text.json';
import { workflow, type StepId } from '../workflow';

const t = text.workflow;

/** The parts of a step, with why each one cannot be used yet. */
export function StepScreen({ step, hasMillLink }: { step: StepId; hasMillLink: boolean }) {
  const parts = workflow.find((w) => w.step === step)!.parts.filter((p) => !p.built || (p.needsMill && !hasMillLink));
  if (!parts.length) return null;
  return (
    <ul className="parts">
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
  );
}
