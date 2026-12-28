import { failureFrom, inWords, type Doing, type Failure } from './failure';

/** What a worker says besides its answers: what it starts on, which it says before anything else, and why it gave up. */
export type Report = { doing: Doing } | { failure: Failure };

interface Listeners<Answer> {
  onAnswer: (answer: Answer) => void;
  onDoing?: (doing: Doing) => void;
  onFailure: (failure: Failure) => void;
}

/** Hands work to a new worker and tells why when it doesn't get done. Returns what stops it. */
export function runWorker<Answer extends object>(create: () => Worker, request: unknown, first: Doing, { onAnswer, onDoing, onFailure }: Listeners<Answer>): () => void {
  let worker: Worker | undefined;
  let during = first;
  let started = false;
  const fail = (failure: Failure) => {
    console.error(failure);
    worker?.terminate();
    onFailure(failure);
  };
  try {
    worker = create();
    worker.onmessage = ({ data }: MessageEvent<Answer | Report>) => {
      started = true;
      if ('failure' in data) return fail(data.failure);
      if (!('doing' in data)) return onAnswer(data);
      during = data.doing;
      onDoing?.(during);
    };
    worker.onmessageerror = () => fail({ kind: 'other', during, detail: 'The answer could not be read' });
    worker.onerror = (e) => {
      // a file that doesn't load says nothing, while a fault in the code always has a message
      if (started || e.message) fail(failureFrom(e.message || 'No reason given', during));
      else fail({ kind: navigator.onLine ? 'load' : 'offline', during, detail: 'The worker file did not load' });
    };
    worker.postMessage(request);
  } catch (error) {
    // after the caller has what stops it
    queueMicrotask(() => fail(failureFrom(error, during)));
  }
  return () => worker?.terminate();
}

/** The worker's side: does the work, and reports a fault in it instead of only stopping. */
export function answerWith<Request>(first: Doing, work: (request: Request, starts: (doing: Doing) => void) => void): void {
  self.onmessage = ({ data }: MessageEvent<Request>) => {
    let during = first;
    const starts = (doing: Doing) => {
      during = doing;
      self.postMessage({ doing } satisfies Report);
    };
    starts(first);
    try {
      work(data, starts);
    } catch (error) {
      console.error(error);
      const failure = failureFrom(error, during);
      const at = error instanceof Error ? error.stack?.split('\n').find((line) => /:\d+:\d+/.test(line))?.trim() : undefined;
      self.postMessage({ failure: { ...failure, detail: at ? `${inWords(error)} (${at})` : failure.detail } } satisfies Report);
    }
  };
}
