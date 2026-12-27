import type { Catalog } from '@metal-made/catalog';
import type { Connections } from '@metal-made/connections';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CameraView } from './camera/CameraView';
import { PartLegend, PartOverlay } from './camera/PartOverlay';
import { useCamera } from './camera/use-camera';
import { useCutPictures } from './camera/use-cut-pictures';
import { usePartCheck } from './camera/use-part-check';
import app from './config/app.json';
import text from './config/text.json';
import { useJob } from './job/use-job';
import { useChangeTested } from './job/use-change-tested';
import { useMill } from './job/use-mill';
import { usePlan } from './job/use-plan';
import { usePlayback } from './job/use-playback';
import { usePart } from './part/use-part';
import { CameraScreen } from './screens/CameraScreen';
import { MakeScreen } from './screens/MakeScreen';
import { PartScreen } from './screens/PartScreen';
import { PicturesScreen } from './screens/PicturesScreen';
import { PlanScreen } from './screens/PlanScreen';
import { SetupScreen } from './screens/SetupScreen';
import { SimulateScreen } from './screens/SimulateScreen';
import { StepScreen } from './screens/StepScreen';
import { Workshop } from './screens/Workshop';
import { usePlace } from './use-place';
import type { Shown } from './viewer/scene';
import { Viewer } from './viewer/Viewer';
import { workflow } from './workflow';

const MILL_KEY = 'mill';
const WORKSHOP = 'workshop';
const CAMERA = 'camera';
const PICTURES = 'pictures';
const PARENT: Record<string, string> = { [CAMERA]: 'setup', [PICTURES]: 'make' };
const steps = workflow.map((w) => w.step);
const places = [...steps, CAMERA, PICTURES, WORKSHOP] as const;

type Props = { catalog: Catalog } & Pick<Connections, 'storage' | 'mill' | 'camera' | 'pictures'>;

export function App({ catalog, storage, mill: millLinks, camera: cameras, pictures }: Props) {
  const place = usePlace(places, 'part');
  const opened = useRef(() => {});
  const part = usePart(useCallback(() => opened.current(), []));
  const [millId, setMillId] = useState<string | null>(null);
  useEffect(() => {
    // a browser that blocks storage still gets a working page
    storage.read(MILL_KEY).then(setMillId, () => {});
  }, [storage]);
  const mill = catalog.mills.find((m) => m.id === millId) ?? catalog.mills[0]!;

  const job = useJob(storage, catalog, mill, part.part);
  const millLink = useMemo(() => (millLinks && mill.controller.link ? millLinks(mill.id) : null), [millLinks, mill]);
  const millState = useMill(millLink, place === 'make');
  const change = useChangeTested(storage, mill);
  const camera = useCamera(cameras, storage, job.settled, place === CAMERA || place === PICTURES);
  opened.current = () => {
    job.newPart();
    camera.forgetBlank();
  };
  const partName = part.fileName?.replace(/\.[^.]*$/, '') ?? '';
  const plan = usePlan(job, partName, place !== 'part' && place !== WORKSHOP && place !== CAMERA);
  const cutPictures = useCutPictures(camera, pictures);
  const partCheck = usePartCheck(camera, job.settled, plan.busy ? null : (plan.answer?.plan.placed ?? null));
  const playback = usePlayback(plan.simulated, place === 'simulate');
  const shown = useMemo<Shown | null>(() => {
    if (place !== 'part' && plan.answer) return { bodies: [plan.answer.plan.placed], plan: plan.answer.plan };
    return part.part && { bodies: part.part.bodies.map((b) => b.triangles) };
  }, [place === 'part', plan.answer, part.part]);

  const link = (id: string, name: string) => (
    <a href={`#${id}`} aria-current={place === id ? 'page' : PARENT[place] === id ? 'true' : undefined}>
      {name}
    </a>
  );
  return (
    <div className="app">
      <header>
        <strong>{app.name}</strong>
        <nav aria-label={text.stepsLabel}>
          <ol>
            {steps.map((id) => (
              <li key={id}>{link(id, text.steps[id])}</li>
            ))}
          </ol>
        </nav>
        {link(WORKSHOP, text.workshop.title)}
      </header>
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
      ) : (
        <main className="job">
          <Viewer shown={shown} job={place === 'simulate' ? plan.simulated : null} time={playback.time} onFile={part.openFile} />
          <section className="panel">
            {place === 'part' ? (
              <PartScreen state={part} mill={mill} />
            ) : !job.settled ? (
              <>
                <h1>{text.steps[place]}</h1>
                <p>
                  <a href="#part">{text.openFirst}</a>
                </p>
              </>
            ) : place === 'plan' ? (
              <PlanScreen state={job} settled={job.settled} catalog={catalog} plan={plan} />
            ) : place === 'setup' ? (
              <SetupScreen state={job} settled={job.settled} catalog={catalog} camera={camera} />
            ) : place === 'simulate' ? (
              <SimulateScreen plan={plan} playback={playback} />
            ) : (
              <MakeScreen plan={plan} settled={job.settled} partName={partName} change={change} mill={millState} />
            )}
            <StepScreen step={place} hasMillLink={millLink !== null} />
          </section>
        </main>
      )}
    </div>
  );
}
