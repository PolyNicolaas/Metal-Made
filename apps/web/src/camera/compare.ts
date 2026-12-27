import { compareWithHand, type Comparison } from '@metal-made/camera';
import type { SettledJob } from '@metal-made/job';
import text from '../config/text.json';
import type { CameraState } from './use-camera';

/** What the camera saw against the numbers in the job as they are now. Null before it has measured. */
export const comparisonsOf = ({ result }: Pick<CameraState, 'result'>, settled: SettledJob): Comparison[] | null =>
  result?.measured ? compareWithHand(result.measured, settled.measured) : null;

const names = new Intl.ListFormat('en', { type: 'conjunction' });
export const namesOf = (list: Comparison[]) => names.format(list.map((c) => text.camera.blank.values[c.value]));
