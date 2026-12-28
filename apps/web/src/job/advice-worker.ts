import { advise, type Advice, type AdviceInput } from '@metal-made/advice';
import { answerWith } from './run-worker';

export interface AdviceAnswer {
  advice: Advice;
}

answerWith<AdviceInput>({ doing: 'advice' }, (input) => self.postMessage({ advice: advise(input) } satisfies AdviceAnswer));
