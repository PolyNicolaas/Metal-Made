import { lay, turnedBy } from '@metal-made/job';
import { SAME, type Matrix, type Point } from '@metal-made/toolpath';
import { useState } from 'react';
import settings from '../config/job.json';
import text from '../config/text.json';
import type { JobState } from '../job/use-job';
import { Fold } from '../ui/Fold';
import { NumberField } from '../ui/NumberField';
import { placeId } from './plan-words';

const t = text.plan;
export type Way = 'up' | 'down';
const WAYS: Way[] = ['up', 'down'];
/** What each button turns the part about, seen from the front of the mill, and which way round. */
const TURNS: Record<keyof typeof t.turn, { about: Point; way: 1 | -1 }> = {
  forward: { about: [1, 0, 0], way: 1 },
  back: { about: [1, 0, 0], way: -1 },
  left: { about: [0, 1, 0], way: -1 },
  right: { about: [0, 1, 0], way: 1 },
  counterclockwise: { about: [0, 0, 1], way: 1 },
  clockwise: { about: [0, 0, 1], way: -1 },
};
/** Whether the part lies the way it was drawn. */
export const isAsDrawn = (turned: Matrix) => turned.every((v, i) => v === SAME[i]);

interface Props {
  state: JobState;
  /** Lets the person point at a face in the 3D view. */
  picking: { way: Way | null; choose: (way: Way | null) => void };
}

/** Turns the part to any angle. The blank, the post, the path and the simulation follow from how it lies. */
export function Lie({ state: { job, change }, picking }: Props) {
  const [step, setStep] = useState<number | null>(null);
  return (
    <>
      <div className="segments" role="group" aria-label={t.faces.label}>
        <span>{t.faces.label}</span>
        {WAYS.map((way) => (
          <button key={way} type="button" aria-pressed={picking.way === way} onClick={() => picking.choose(picking.way === way ? null : way)}>
            {t.faces[way]}
          </button>
        ))}
        {!isAsDrawn(job.turned) && (
          <button type="button" onClick={() => change((j) => lay(j, SAME))}>
            {t.asDrawn}
          </button>
        )}
      </div>
      <p role="status" className="soft">
        {picking.way && t.faces.pick}
      </p>
      <Fold title={t.turnByHand}>
        <div className="buttons pairs" id={placeId('lie')} tabIndex={-1}>
          {Object.entries(TURNS).map(([id, { about, way }]) => (
            <button key={id} type="button" onClick={() => change((j) => lay(j, turnedBy(j.turned, about, way * (step ?? settings.turn.suggested))))}>
              {t.turn[id as keyof typeof t.turn]}
            </button>
          ))}
        </div>
        <NumberField label={t.turnBy} value={step} suggested={settings.turn.suggested} unit="deg" min={settings.turn.min} max={settings.turn.max} onChange={setStep} />
      </Fold>
      <small>{t.lieNote}</small>
    </>
  );
}
