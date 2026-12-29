import { setDone, setFitted, type SetupStep } from '@metal-made/job';
import text from '../config/text.json';
import type { ReadFrom } from '../job/use-units';
import { Brief, HowLink, StepFields, UnitChoice, useToolWay, type StepProps } from './SetupFields';
import { isMeasure, nameOf } from './setup-words';

const t = text.setup;
type Common = Omit<StepProps, 'step'>;

/** Everything on one page, for someone who knows the way. */
export function SetupNumbers({ groups, titleOf, ...props }: Common & { groups: SetupStep[][]; titleOf: (group: SetupStep[]) => string }) {
  const from: ReadFrom[] = props.settled.mill.guide.tableOffset ? ['calipers', 'paper', 'screen'] : ['calipers', 'screen'];
  return (
    <Brief value={true}>
      <section>
        <h2>{t.unitsTitle}</h2>
        {from.map((f) => (
          <div key={f} className="unit">
            <span>{t.unitNames[f]}</span>
            <UnitChoice units={props.units} from={f} />
          </div>
        ))}
      </section>
      {groups.map((group) => (
        <section key={group[0]!.id} className="stepper">
          <h2>{titleOf(group)}</h2>
          {group.map((step) => (
            <Item key={step.id} {...props} step={step} />
          ))}
        </section>
      ))}
    </Brief>
  );
}

function Item(props: StepProps) {
  const { step, state, settled } = props;
  const [way, setWay] = useToolWay(step, state, settled);
  const tick = (done: boolean) => state.change((j) => (step.kind === 'task' ? setDone(j, step.task, done) : step.kind === 'fit' ? setFitted(j, step.tool, done) : j));
  // these have several fields, or none, so they need their name above them
  const named = !isMeasure(step) || ['viseCentreX', 'viseCentreY', 'centreX', 'centreY'].includes(step.id) || (step.kind === 'measure-tool' && step.key === 'offset');
  return (
    <div className="item">
      {named && (
        <p className="at">
          {isMeasure(step) ? (
            <strong>{nameOf(step, settled)}</strong>
          ) : (
            <label className="check">
              <input type="checkbox" checked={step.done} onChange={(e) => tick(e.target.checked)} />
              {nameOf(step, settled)}
            </label>
          )}
          <HowLink step={step} settled={settled} />
        </p>
      )}
      <StepFields {...props} way={way} onWay={setWay} />
    </div>
  );
}
