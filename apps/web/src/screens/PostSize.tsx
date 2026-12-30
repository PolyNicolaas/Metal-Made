import { isPast, mayStop, type Job, type SettledJob } from '@metal-made/job';
import { useState } from 'react';
import text from '../config/text.json';
import { fill, showNumber } from '../ui/format';
import { Fold } from '../ui/Fold';
import { NumberField } from '../ui/NumberField';
import { RangeKey } from '../ui/RangeBar';
import { placeId } from './plan-words';
import { PostSketch } from './PostSketch';

const t = text.plan.improve;

interface Props {
  settled: SettledJob;
  post: NonNullable<SettledJob['post']>;
  own: Job['improve'];
  set: (edit: Partial<Job['improve']>) => void;
}

/** How wide and how high the post is. A round one is always as wide as fits. */
export function PostSize({ settled, post, own, set }: Props) {
  const [active, setActive] = useState<'width' | 'height'>(post.round ? 'height' : 'width');
  const { width, height } = post.limits;
  const [thin, low] = [!post.round && isPast(post.width, width), isPast(post.height, height)];
  return (
    <Fold
      title={t.postSize}
      note={fill(t.postSizeNow, { width: showNumber(post.width, 1), height: showNumber(post.height, 1) })}
      warns={thin || low || (!post.round && mayStop(post.width, width))}
      startsOpen={own.postWidth !== null || own.postHeight !== null}
    >
      <PostSketch settled={settled} active={post.round ? 'height' : active} />
      <small>{text.plan.guide.postNote}</small>
      <RangeKey />
      {!post.round && (
        <NumberField
          id={placeId('postWidth')}
          label={t.postWidth}
          value={own.postWidth}
          suggested={post.suggested}
          unit="mm"
          max={post.widest}
          range={{ now: post.width, limit: width }}
          onActive={() => setActive('width')}
          note={fill(t.postNote, { widest: showNumber(post.widest, 1) })}
          warning={thin && t.postWarning}
          trouble={{ setting: 'postWidth' }}
          onChange={(postWidth) => set({ postWidth })}
        />
      )}
      <NumberField
        id={placeId('postHeight')}
        label={t.postHeight}
        value={own.postHeight}
        suggested={post.suggestedHeight}
        unit="mm"
        min={post.leastHeight}
        range={{ now: post.height, limit: height }}
        onActive={() => setActive('height')}
        note={t.postHeightNote}
        warning={low && t.postHeightWarning}
        trouble={{ setting: 'postHeight' }}
        onChange={(postHeight) => set({ postHeight })}
      />
    </Fold>
  );
}
