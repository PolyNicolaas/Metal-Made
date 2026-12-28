import { advise, type AdviceInput } from '@metal-made/advice';

self.onmessage = ({ data }: MessageEvent<AdviceInput>) => self.postMessage(advise(data));
