import text from '../config/text.json';
import { workflow, type StepId, type WorkflowPart } from '../workflow';

const t = text.workflow;

/** The parts of a step that can't be used yet, by what they wait for. */
export function StepScreen({ step, hasMillLink }: { step: StepId; hasMillLink: boolean }) {
  const parts = workflow.find((w) => w.step === step)!.parts.filter((p) => !p.built);
  const isOff = ({ needsMill }: WorkflowPart) => needsMill === true && !hasMillLink;
  const list = (title: string, own: WorkflowPart[]) =>
    own.length > 0 && (
      <section className="later">
        <h3>{title}</h3>
        <ul>
          {own.map(({ id }) => (
            <li key={id} aria-disabled="true">
              {t.parts[id]}
            </li>
          ))}
        </ul>
      </section>
    );
  return (
    <>
      {list(t.needsMill, parts.filter(isOff))}
      {list(t.planned, parts.filter((p) => !isOff(p)))}
    </>
  );
}
