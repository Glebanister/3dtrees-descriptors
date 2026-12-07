import { Link, useParams } from 'react-router-dom';
import { View } from '@/components/view';
import { presetOf } from '@/lib/registry';
import { useExplore } from '@/state/explore';
import { NotFoundPage } from './coming';

/** One View, large, with its settings open. */
export function FullViewPage() {
  const { key = '' } = useParams();
  const { state, unpin } = useExplore();
  const mine = key.startsWith('m:') ? state?.mine.find((m) => `m:${m.key}` === key) : undefined;
  const p = key.startsWith('p:') ? presetOf(key.slice(2)) : mine?.from ? presetOf(mine.from) : undefined;
  if (!mine && !(key.startsWith('p:') && p)) return <NotFoundPage />;
  return (
    <div className="mx-auto max-w-7xl space-y-3">
      <div className="text-xs text-muted-foreground">
        <Link to={mine ? '/mine' : '/'} className="hover:text-foreground">
          {mine ? 'My dashboard' : 'Home'}
        </Link>{' '}
        / Full view
      </div>
      <View
        full
        viewKey={key}
        title={mine?.title ?? p!.title}
        howToRead={p?.howToRead}
        example={p?.example}
        preset={mine ? undefined : p!.spec}
        from={mine?.from ?? p?.id}
        onRemove={mine ? () => unpin(mine.key) : undefined}
      />
    </div>
  );
}
