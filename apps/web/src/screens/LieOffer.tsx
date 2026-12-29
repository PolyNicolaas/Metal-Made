import type { Advice } from '@metal-made/advice';
import { layAdvised } from '@metal-made/job';
import settings from '../config/job.json';
import text from '../config/text.json';
import type { JobState } from '../job/use-job';
import { fill, showNumber } from '../ui/format';

const t = text.plan.lieOffer;
const LEAST_LEFT = settings.lieOffer.leastLeft; // mm³, as small as the advice can tell
const LEAST_SHARE = settings.lieOffer.leastShare; // of the surface
const PERCENT = 100;

type Offer = NonNullable<Advice['lie']>;
/** What gets better, the safest first, and then what it asks for. */
export function reasonsFor({ left, leftNow, stepped, steppedNow, bend, bendNow, intoPart, intoPartNow, fitsNow }: Offer): string[] {
  const share = (v: number) => showNumber(v * PERCENT, 0);
  const volume = (v: number) => showNumber(v, 0);
  return [
    !fitsNow && t.fits,
    bendNow === Infinity ? t.holds : bendNow > 1 && bend < bendNow && t.steadier,
    leftNow - left > LEAST_LEFT && fill(left < LEAST_LEFT ? t.leftNone : t.left, { left: volume(left), now: volume(leftNow) }),
    steppedNow - stepped > LEAST_SHARE && fill(stepped < LEAST_SHARE ? t.steppedNone : t.stepped, { share: share(stepped), now: share(steppedNow) }),
    intoPartNow > 0 && !intoPart && t.noByHand,
    intoPart > 0 && fill(t.byHand, { height: showNumber(intoPart, 1) }),
  ].filter((words) => typeof words === 'string');
}

/** Offers a better way to lay the part. It only turns when the person says so. */
export function LieOffer({ lie, change }: { lie: Offer; change: JobState['change'] }) {
  return (
    <div className="offer">
      <p>{t.title}</p>
      <ul>
        {reasonsFor(lie).map((words) => (
          <li key={words}>{words}</li>
        ))}
      </ul>
      <button type="button" onClick={() => change((j) => layAdvised(j, lie))}>
        {t.use}
      </button>
      <small>{t.note}</small>
    </div>
  );
}
