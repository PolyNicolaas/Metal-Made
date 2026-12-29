import type { Catalog } from '@metal-made/catalog';
import { facing, lay, measurementsFor, pointedTo, setupSteps } from '@metal-made/job';
import { move } from '@metal-made/toolpath';
import type { Connections } from '@metal-made/connections';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CameraView } from './camera/CameraView';
import { PartLegend, PartOverlay } from './camera/PartOverlay';
import { useCamera } from './camera/use-camera';
import { useCutPictures } from './camera/use-cut-pictures';
import { usePartCheck } from './camera/use-part-check';
import app from './config/app.json';
import preferred from './config/job.json';
import text from './config/text.json';
import { useAdvice } from './job/use-advice';
import { useCuts } from './job/use-cuts';
import { useComparison } from './job/use-comparison';
import { useJob } from './job/use-job';
import { useMilled } from './job/use-milled';
import { useGuided } from './job/use-guided';
import { useUnits } from './job/use-units';
import { useChangeTested } from './job/use-change-tested';
import { usePlan } from './job/use-plan';
import { usePlayback } from './job/use-playback';
import { usePart } from './part/use-part';
import { CameraScreen } from './screens/CameraScreen';
import { Materials } from './screens/Materials';
import type { Way } from './screens/Lie';
import { MakeScreen } from './screens/MakeScreen';
import { millSteps } from './screens/mill-steps';
import { MillStepScreen } from './screens/MillStepScreen';
import { PartScreen } from './screens/PartScreen';
import { PicturesScreen } from './screens/PicturesScreen';
import { PlanScreen } from './screens/PlanScreen';
import { SetupScreen } from './screens/SetupScreen';
import { SetupStepScreen } from './screens/SetupStepScreen';
import { SimulateScreen } from './screens/SimulateScreen';
import { StepScreen } from './screens/StepScreen';
import { Workshop } from './screens/Workshop';
import { fill } from './ui/format';
import { Header } from './ui/Header';
import { OpenFirst } from './ui/OpenFirst';
import { useCatchDrops } from './use-catch-drops';
import { usePlace } from './use-place';
import type { Shown } from './viewer/scene';
import { Viewer } from './viewer/Viewer';
import { workflow } from './workflow';

const MILL_KEY = 'mill';
const WORKSHOP = 'workshop';
const CAMERA = 'camera';
const PICTURES = 'pictures';
const MATERIALS = 'materials';
/** Screens that belong to a step. */
const PARENT: Partial<Record<string, string>> = { [CAMERA]: 'setup', [PICTURES]: 'make' };
const steps = workflow.map((w) => w.step);
const places = [...steps, CAMERA, PICTURES, WORKSHOP, MATERIALS] as const;

type Props = { catalog: Catalog } & Connections;

export function App({ catalog, storage, part: keptPart, mill: millLink, camera: cameras, pictures }: Props) {
  const [place, spot] = usePlace(places, 'part');
  useCatchDrops();
  const opened = useRef(() => {});
  const part = usePart(keptPart, useCallback(() => opened.current(), []));
  const [millId, setMillId] = useState<string | null>(null);
  useEffect(() => {
    // a browser that blocks storage still gets a working page
    storage.read(MILL_KEY).then(setMillId, () => {});
  }, [storage]);
  const mill = catalog.mills.find((m) => m.id === millId) ?? catalog.mills.find((m) => m.id === preferred.mill) ?? catalog.mills[0]!;

  const job = useJob(storage, catalog, mill, part.part);
  const change = useChangeTested(storage, mill);
  const cuts = useCuts(storage);
  const milled = useMilled(storage);
  const units = useUnits(storage, mill);
  const guided = useGuided(storage);
  const camera = useCamera(cameras, storage, mill, job.settled, place === CAMERA || place === PICTURES);
  const [pointing, setPointing] = useState<Way | null>(null);
  // a face can only be picked where the 3D view shows the part alone
  useEffect(() => setPointing(null), [place, part.part]);
  opened.current = () => {
    job.newPart();
    camera.forgetBlank();
  };
  const partName = part.fileName?.replace(/\.[^.]*$/, '') ?? '';
  const planned = place !== 'part' && place !== WORKSHOP && place !== MATERIALS && place !== CAMERA;
  const setup = (place === 'setup' || place === 'make') && job.settled ? setupSteps(job.job, measurementsFor(mill, job.job)) : null;
  const setupStep = place === 'setup' ? setup?.find((s) => s.id === spot) : undefined;
  // while the blank is being touched, every number would start a new plan
  const touching = place === 'make' && spot !== null && (spot.startsWith('touch') || spot === 'correct');
  // a toolpath for every number on the way would only keep a phone busy
  const planning = usePlan(job, partName, planned && !setupStep && !touching && !job.job.asAdvised);
  const advice = useAdvice(job, catalog, place === 'part' || place === 'plan' || (planned && job.job.asAdvised));
  // without the advice a new part has no plan, so what stops the one stops the other
  const plan = job.job.asAdvised && advice.failed ? { ...planning, busy: false, failed: advice.failed, retry: advice.retry } : planning;
  const atMill = place === 'make' && job.settled ? millSteps(job.job, job.settled, plan, milled) : [];
  const millStep = atMill.find((s) => s.id === spot);
  const comparison = useComparison(job);
  const cutPictures = useCutPictures(camera, pictures);
  const partCheck = usePartCheck(camera, mill, job.settled, plan.busy ? null : (plan.answer?.plan.placed ?? null));
  // with two programs, the one that Simulate shows
  const [first, setFirst] = useState(true);
  const under = plan.answer?.under ? first : false;
  const running = under ? (plan.simulated?.under ?? null) : plan.simulated;
  const playback = usePlayback(running, place === 'simulate');
  const shown = useMemo<Shown | null>(() => {
    if (place !== 'part' && plan.answer) {
      const { plan: made } = plan.answer;
      const found = place === 'plan' && !plan.busy && job.job.improve.details ? advice.advice : null;
      return { bodies: [made.placed], plan: made, ...(found && { marks: { spots: found.details, shift: [0, 1, 2].map((k) => made.part[k]! - found.corner[k]!) } }) };
    }
    return part.part && { bodies: part.part.bodies.map((b) => move(b.triangles, job.job.turned)), of: part.part, floor: true };
  }, [place === 'part', place === 'plan', plan.answer, plan.busy, part.part, advice.advice, job.job.improve.details, job.job.turned]);
  const point = (body: Float32Array, triangle: number) => {
    const look = facing(body, triangle);
    if (!look || !pointing) return;
    job.change((j) => lay(j, pointedTo(j.turned, look, [0, 0, pointing === 'up' ? 1 : -1])));
    setPointing(null);
  };

  const next = steps[steps.findIndex((id) => id === place) + 1];
  return (
    <div className="app">
      <Header step={place === WORKSHOP || place === MATERIALS ? null : (PARENT[place] ?? place)} exact={!(place in PARENT)} workshop={{ id: WORKSHOP, open: place === WORKSHOP || place === MATERIALS }} />
      {place === WORKSHOP ? (
        <main className="page">
          <Workshop
            catalog={catalog}
            mill={mill}
            changeTested={change.tested}
            onMill={(id) => {
              setMillId(id);
              storage.write(MILL_KEY, id).catch(() => {});
            }}
          />
          <p>
            <a href={app.repository}>{text.source}</a> · <a href={app.licences}>{text.licences}</a>
          </p>
        </main>
      ) : place === MATERIALS ? (
        <main className="page">
          <Materials catalog={catalog} mill={mill} state={job} cuts={cuts} />
        </main>
      ) : place === CAMERA ? (
        <main className="job">
          <CameraView state={camera} settled={job.settled} />
          <section className="panel">
            <CameraScreen state={camera} settled={job.settled} />
          </section>
        </main>
      ) : place === PICTURES ? (
        <main className="job">
          <CameraView state={camera} settled={job.settled} legend={<PartLegend state={partCheck} />}>
            <PartOverlay state={partCheck} />
          </CameraView>
          <section className="panel">
            <PicturesScreen camera={camera} cut={cutPictures} part={partCheck} settled={job.settled} />
          </section>
        </main>
      ) : setup && setupStep && job.settled ? (
        <SetupStepScreen key={setupStep.id} step={setupStep} steps={setup} state={job} settled={job.settled} catalog={catalog} units={units} guided={guided.on} />
      ) : millStep && job.settled ? (
        <MillStepScreen key={millStep.id} step={millStep} steps={atMill} state={job} units={units} plan={plan} settled={job.settled} partName={partName} change={change} milled={milled} />
      ) : (
        <main className="job">
          <Viewer shown={shown} job={place === 'simulate' ? running : null} time={playback.time} withPath={place === 'plan'} onFinish={() => playback.seek(playback.end)} onFile={part.openFile} pick={place === 'part' && pointing ? { way: text.plan.faces[pointing].toLowerCase(), onPick: point } : null} />
          <section className="panel">
            {place === 'part' ? (
              <PartScreen state={part} mill={mill} job={job} advice={advice} picking={{ way: pointing, choose: setPointing }} />
            ) : !job.settled ? (
              <>
                <h1>{text.steps[place]}</h1>
                <OpenFirst busy={part.busy} />
              </>
            ) : place === 'plan' ? (
              <PlanScreen state={job} settled={job.settled} catalog={catalog} plan={plan} advice={advice} />
            ) : place === 'setup' ? (
              <SetupScreen steps={setup ?? []} state={job} settled={job.settled} catalog={catalog} guided={guided} camera={camera} plan={plan} units={units} />
            ) : place === 'simulate' ? (
              <SimulateScreen plan={plan} under={under} onUnder={setFirst} playback={playback} settled={job.settled} comparison={comparison} />
            ) : (
              <MakeScreen steps={atMill} mounted={setup?.every((s) => s.done) ?? false} milled={milled} plan={plan} settled={job.settled} partName={partName} change={change} cuts={cuts} />
            )}
            {next && part.part && (
              <p className="next">
                <a className={place === 'setup' && setup?.some((s) => !s.done) ? 'button' : 'main button'} href={`#${next}`}>
                  {fill(text.next, { step: text.steps[next] })}
                </a>
              </p>
            )}
            <StepScreen step={place} hasMillLink={millLink !== null} />
          </section>
        </main>
      )}
    </div>
  );
}
