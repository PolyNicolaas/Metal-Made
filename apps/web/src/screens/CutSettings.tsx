import { sourceOf, type Unit } from '@metal-made/catalog';
import { finishingValues, mayStop, sourceOfCutting, type CuttingValue, type Job, type JobTool, type SettledJob } from '@metal-made/job';
import { useState } from 'react';
import settings from '../config/job.json';
import text from '../config/text.json';
import { fill, showNumber } from '../ui/format';
import { Fold } from '../ui/Fold';
import { NumberField } from '../ui/NumberField';
import { RangeKey } from '../ui/RangeBar';
import { FinishSketch, RoughSketch } from './CutSketch';
import { cutPictures } from './CutPictures';
import { placeId } from './plan-words';
import { SketchKey } from './Sketch';

const t = text.plan;
const FIELDS: Record<CuttingValue, { unit: Unit; percent?: true; max?: number }> = {
  spindle: { unit: 'rpm' },
  feed: { unit: 'mm/min' },
  plunge: { unit: 'mm/min' },
  depthPerPass: { unit: 'mm' },
  sidewaysStep: { unit: 'ratio', percent: true, max: 100 },
  rampAngle: { unit: 'deg', max: settings.steepestRamp },
  leaveWalls: { unit: 'mm' },
  leaveFlats: { unit: 'mm' },
  finishDepth: { unit: 'mm' },
  finishStep: { unit: 'ratio', percent: true, max: 100 },
};
/** How the values are grouped on the screen. Each group is folded, with its main values in sight. The speeds have no drawing yet. */
const GROUPS: { id: keyof typeof t.groups; values: CuttingValue[] }[] = [
  { id: 'rough', values: ['depthPerPass', 'sidewaysStep', 'leaveWalls', 'leaveFlats'] },
  { id: 'finish', values: ['finishDepth', 'finishStep'] },
  { id: 'speeds', values: ['spindle', 'feed', 'plunge', 'rampAngle'] },
];
/** Narrow cuts go straight to a flat face, so nothing is left there for a finishing pass. */
const NOT_NARROW: CuttingValue[] = ['leaveFlats', 'finishStep'];
/** The main values as they are now, for the line under the name of a group. A share of the tool says little by itself, so it is given in mm. */
const nowOf = ({ cutting, tool }: SettledJob['tools'][number]) =>
  Object.fromEntries(Object.entries(FIELDS).map(([key, { percent, unit }]) => [key, showNumber(cutting[key as CuttingValue] * (percent ? tool.diameter.value : 1), percent || unit === 'mm' ? 2 : 0)]));

interface Props {
  job: Job;
  settled: SettledJob;
  /** The place of the tool in the job. */
  at: number;
  change: (edit: Partial<JobTool['cutting']>) => void;
}

/** How much one tool cuts at a time, and how fast. */
export function CutSettings({ job, settled, at, change }: Props) {
  const own = job.tools[at]!.cutting;
  const tool = settled.tools[at]!;
  const { material } = settled;
  return GROUPS.map(({ id, values }) => {
    const used = values.filter((key) => (job.finish || !finishingValues.includes(key)) && !(material.narrow && NOT_NARROW.includes(key)));
    return (
      used.length > 0 && (
        <Fold
          key={id}
          title={t.groups[id]}
          note={fill(id === 'finish' && material.narrow ? t.groupsNow.finishNarrow : t.groupsNow[id], nowOf(tool))}
          warns={used.some((key) => tool.past.includes(key) || mayStop(tool.cutting[key], tool.limits[key])) || (id === 'speeds' && tool.rubs)}
          startsOpen={used.some((key) => own[key] !== null)}
        >
          <Group {...{ id, used, own, tool, material, at, change }} />
        </Fold>
      )
    );
  });
}

interface GroupProps extends Pick<Props, 'at' | 'change'> {
  id: (typeof GROUPS)[number]['id'];
  used: CuttingValue[];
  own: JobTool['cutting'];
  tool: SettledJob['tools'][number];
  material: SettledJob['material'];
}

function Group({ id, used, own, tool, material, at, change }: GroupProps) {
  const [picked, setPicked] = useState<CuttingValue | null>(null);
  const active = picked && used.includes(picked) ? picked : used[0]!;
  const { cutting, suggested, past, limits, rubs } = tool;
  const drawn = id !== 'speeds';
  const leaves = used.includes('leaveWalls') || used.includes('finishStep');
  const drawing = cutPictures[active];
  const Picture = id === 'rough' ? RoughSketch : FinishSketch;
  return (
    <>
      {drawn && (
        <>
          {drawing ? <drawing.Picture tool={tool} /> : <Picture tool={tool} active={active} used={used} />}
          {drawing && <p className="says">{drawing.says(tool)}</p>}
          <SketchKey>
            {[...(id === 'rough' || leaves ? [['next', t.guide.key.next] as [string, string]] : []), ...(leaves ? [['left', t.guide.key.left] as [string, string]] : []), ...(id === 'finish' ? [['steps', t.guide.key.steps] as [string, string]] : [])]}
          </SketchKey>
          <small>{t.guide.note}</small>
          <RangeKey />
        </>
      )}
      {used.map((key) => {
        const { unit, percent, max } = FIELDS[key];
        const from = sourceOfCutting(material, key);
        const source = from && sourceOf(material, from);
        return (
          <NumberField
            id={placeId(key, at + 1)}
            key={`${key} ${material.id} ${tool.tool.id}`}
            label={t.values[key] + (percent ? ` ${t.ofTool}` : '')}
            value={own[key] === null ? null : cutting[key]}
            suggested={suggested.cutting[key]}
            unit={unit}
            scale={percent ? 100 : 1}
            {...(max !== undefined && { max })}
            {...(drawn && { range: { now: cutting[key], limit: limits[key] }, onActive: () => setPicked(key) })}
            note={
              <>
                {t.suggestedFrom[source?.basis ?? 'guess']} {key in t.notes && t.notes[key as keyof typeof t.notes]}
              </>
            }
            warning={past.includes(key) ? t.cautions[key] : key === 'feed' && rubs && t.rubs}
            trouble={{ setting: key, source }}
            onChange={(value) => change({ [key]: value })}
          />
        );
      })}
    </>
  );
}
