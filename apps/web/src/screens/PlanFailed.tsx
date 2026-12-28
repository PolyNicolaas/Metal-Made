import type { SettledJob } from '@metal-made/job';
import text from '../config/text.json';
import { needsReload, type Failure } from '../job/failure';
import { fill } from '../ui/format';
import { CopyDetails } from './CopyDetails';
import { failureWords } from './plan-words';

const t = text.plan.failure;

/** Says why the app itself got stuck, and what helps. */
export function PlanFailed({ failure, settled, retry }: { failure: Failure; settled: SettledJob; retry: () => void }) {
  const { why, fix } = failureWords(failure, settled);
  const reload = needsReload(failure);
  return (
    <div role="status">
      <p>
        <strong className="bad">{why}</strong> {fix}
      </p>
      <button type="button" className="main" onClick={reload ? () => location.reload() : retry}>
        {reload ? t.reload : t.retry}
      </button>
      {!reload && (
        <>
          <p className="soft">{fill(t.reported, { detail: failure.detail })}</p>
          <CopyDetails settled={settled} messages={[why, fill(t.reported, { detail: failure.detail })]} />
        </>
      )}
    </div>
  );
}
