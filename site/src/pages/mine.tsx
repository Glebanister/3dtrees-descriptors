import { Link } from 'react-router-dom';
import { Pin } from 'lucide-react';
import { View } from '@/components/view';
import { presetOf } from '@/lib/registry';
import { useExplore } from '@/state/explore';

/** Your own dashboard: pinned Views. It lives in this browser and in the links you copy. */
export function MinePage() {
  const { state, unpin, setMine } = useExplore();
  const mine = state?.mine ?? [];
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold">My dashboard</h1>
        <p className="text-sm text-muted-foreground">
          Views you pinned, with their own settings. It is kept in this browser; <strong>Copy link</strong> shares it with the
          selections, so whoever opens the link gets the same dashboard.
        </p>
      </header>
      {!mine.length ? (
        <div className="rounded-xl border border-dashed p-8 text-sm text-muted-foreground">
          Nothing pinned yet. Press <Pin className="inline size-3.5" /> on any View to put a copy here, then change its settings
          freely. Start from a <Link to="/" className="link">question</Link>.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 2xl:grid-cols-2">
          {mine.map((m) => {
            const p = m.from ? presetOf(m.from) : undefined;
            return (
              <div key={m.key} className="space-y-1">
                <input
                  aria-label="Title"
                  value={m.title}
                  onChange={(e) => setMine(m.key, { title: e.target.value })}
                  className="w-full rounded border-transparent bg-transparent px-1 text-xs text-muted-foreground hover:border-border focus:border-border"
                  title="Rename this View"
                />
                <View viewKey={`m:${m.key}`} title={m.title} howToRead={p?.howToRead} example={p?.example} from={m.from} onRemove={() => unpin(m.key)} />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
