import { useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { Check, Link2, Moon, Sun, Trees, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { saveView, useSnapshotList } from '@/lib/data';
import { fmtCount, plural } from '@/lib/format';
import { PLATFORM_COLOR, PLATFORMS, SELECTED_COLOR } from '@/lib/meaning';
import { cn } from '@/lib/utils';
import { useExplore, type LocationScope, type MethodScope } from '@/state/explore';
import { DatasetCard } from './dataset-card';
import { SelectionList } from './selection-list';

/** `scoped`: the page's charts follow the scope bar, so it shows there. */
export const PAGES: { path: string; label: string; ready: boolean; scoped?: boolean }[] = [
  { path: '/', label: 'Home', ready: true },
  { path: '/catalog', label: 'Catalog', ready: true, scoped: true },
  { path: '/descriptors', label: 'Descriptors', ready: false },
  { path: '/clusters', label: 'Clusters', ready: false },
  { path: '/methods', label: 'Methods', ready: false },
  { path: '/gaps', label: 'Gaps', ready: false },
  { path: '/alphaearth', label: 'AlphaEarth', ready: false },
];

export function Shell() {
  const { loading, error, state, selected } = useExplore();
  const { pathname } = useLocation();
  const scoped = PAGES.find((p) => p.path === pathname)?.scoped ?? false;
  const drawer = state?.card != null || (state?.listOpen && selected.size > 0);
  return (
    <div className={cn('min-h-screen', drawer && 'pr-[400px]')}>
      <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur">
        <div className="flex h-12 items-center gap-6 px-6">
          <NavLink to="/" className="flex shrink-0 items-center gap-2 font-semibold whitespace-nowrap">
            <Trees className="size-5" /> 3Dtrees Explore
          </NavLink>
          <nav className="flex items-center gap-1 text-sm">
            {PAGES.map((p) => (
              <NavLink
                key={p.path}
                to={p.path}
                end={p.path === '/'}
                className={({ isActive }) =>
                  cn(
                    'rounded-md px-2.5 py-1.5 transition-colors',
                    isActive ? 'bg-muted font-medium' : 'text-muted-foreground hover:text-foreground',
                    !p.ready && 'opacity-60',
                  )
                }
              >
                {p.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            {!loading && !error && (
              <>
                <SnapshotChip />
                <CopyLink />
              </>
            )}
            <ThemeToggle />
          </div>
        </div>
        {!loading && !error && scoped && <ScopeBar />}
      </header>
      {!loading && !error && <SnapshotBanner />}
      <main className="px-6 py-6">
        {error ? (
          <p className="text-sm text-destructive">Could not load the data: {error.message}. Is the explore server running?</p>
        ) : loading ? (
          <p className="text-sm text-muted-foreground">Loading the snapshot…</p>
        ) : (
          <Outlet />
        )}
      </main>
      <DatasetCard />
      <SelectionList />
    </div>
  );
}

function ScopeBar() {
  const { state, all, scoped, selected, setScope, clearSelection, setListOpen } = useExplore();
  if (!state) return null;
  const { scope } = state;
  const togglePlatform = (p: string) => {
    const set = new Set(scope.platforms.length ? scope.platforms : PLATFORMS);
    if (set.has(p)) set.delete(p);
    else set.add(p);
    setScope({ platforms: set.size === PLATFORMS.length || set.size === 0 ? [] : [...set] });
  };
  const platformOn = (p: string) => !scope.platforms.length || scope.platforms.includes(p);

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-6 py-2 text-sm">
      <span className="font-medium tabular-nums">
        {fmtCount(scoped.length)} <span className="font-normal text-muted-foreground">of {fmtCount(all.length)} Datasets</span>
      </span>

      <Group label="Platform">
        {PLATFORMS.map((p) => (
          <Chip key={p} on={platformOn(p)} onClick={() => togglePlatform(p)} color={PLATFORM_COLOR[p]}>
            {p}
          </Chip>
        ))}
      </Group>

      <Group label="Location">
        <Select<LocationScope>
          value={scope.location}
          onChange={(location) => setScope({ location })}
          options={[
            { value: 'all', label: 'All, with none' },
            { value: 'located', label: 'Verified + approximate' },
            { value: 'verified', label: 'Verified only' },
          ]}
        />
      </Group>

      <Group label="Methods">
        <Select<MethodScope>
          value={scope.methods}
          onChange={(methods) => setScope({ methods })}
          options={[
            { value: 'any', label: 'Any' },
            { value: 'has_segmentanytree', label: 'Has SegmentAnyTree' },
            { value: 'has_forestmamba', label: 'Has ForestMamba' },
            { value: 'both', label: 'Both' },
            { value: 'none', label: 'None' },
          ]}
        />
      </Group>

      {selected.size > 0 && (
        <span
          className="inline-flex items-center gap-2 rounded-full border px-2.5 py-0.5"
          style={{ borderColor: SELECTED_COLOR }}
        >
          <span className="size-2 rounded-full" style={{ background: SELECTED_COLOR }} />
          {plural(selected.size, 'selected', 'selected')}
          <label className="inline-flex cursor-pointer items-center gap-1 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={scope.onlySelection}
              onChange={(e) => setScope({ onlySelection: e.target.checked })}
            />
            only these
          </label>
          <button className="link text-xs" onClick={() => setListOpen(true)}>
            list
          </button>
          <button aria-label="Clear the selection" onClick={clearSelection} className="rounded-full hover:bg-muted">
            <X className="size-3.5" />
          </button>
        </span>
      )}

    </div>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      {children}
    </span>
  );
}

function Chip({ on, onClick, color, children }: { on: boolean; onClick: () => void; color: string; children: ReactNode }) {
  return (
    <button
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition',
        on ? 'bg-background' : 'border-dashed text-muted-foreground opacity-60',
      )}
    >
      <span className="size-2 rounded-full" style={{ background: on ? color : 'transparent', border: `1px solid ${color}` }} />
      {children}
    </button>
  );
}

function Select<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      className="rounded-md border bg-background px-1.5 py-0.5 text-xs"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function SnapshotChip() {
  const { state, setSnapshot } = useExplore();
  const list = useSnapshotList();
  if (!state) return null;
  const current = list.data?.current;
  return (
    <Popover>
      <PopoverTrigger className="rounded-md border px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground">
        Data of {state.snapshot.slice(0, 10)} · <span className="font-mono">{state.snapshot.slice(11)}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 text-sm">
        <div className="mb-2 font-medium">Snapshots</div>
        <p className="mb-2 text-xs text-muted-foreground">
          A snapshot is frozen: every link names one, so a shared view always shows the same data.
        </p>
        <ul className="space-y-1">
          {list.data?.snapshots.map((s) => (
            <li key={s.id}>
              <button
                onClick={() => setSnapshot(s.id)}
                className="flex w-full items-center justify-between rounded px-2 py-1 text-left hover:bg-muted"
              >
                <span className="font-mono text-xs">
                  {s.id} {s.id === current && <span className="font-sans text-muted-foreground">(newest)</span>}
                </span>
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  {fmtCount(s.dataset_count)} Datasets
                  {s.id === state.snapshot && <Check className="size-3.5" />}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function CopyLink() {
  const { state } = useExplore();
  const [copied, setCopied] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const copy = async () => {
    if (!state) return;
    try {
      const id = await saveView(state);
      const url = `${location.origin}/v/${id}`;
      await navigator.clipboard.writeText(url).catch(() => undefined);
      setCopied(url);
      setErr(null);
      setTimeout(() => setCopied(null), 4000);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <span className="inline-flex items-center gap-2">
      {copied && <span className="font-mono text-xs text-muted-foreground">{copied.replace(/^https?:\/\//, '')}</span>}
      {err && <span className="text-xs text-destructive">{err}</span>}
      <Button size="sm" variant="outline" onClick={copy}>
        {copied ? <Check className="size-3.5" /> : <Link2 className="size-3.5" />}
        {copied ? 'Copied' : 'Copy link'}
      </Button>
    </span>
  );
}

function SnapshotBanner() {
  const { state, currentSnapshot, setSnapshot } = useExplore();
  const list = useSnapshotList();
  if (!state || !currentSnapshot || state.snapshot === currentSnapshot) return null;
  const newest = list.data?.snapshots.find((s) => s.id === currentSnapshot);
  return (
    <div className="flex items-center gap-3 border-b bg-amber-500/10 px-6 py-2 text-sm">
      This view shows the data of {state.snapshot}. Newer data exists ({newest ? fmtCount(newest.dataset_count) : '?'} Datasets,{' '}
      {currentSnapshot}).
      <Button size="sm" variant="outline" onClick={() => setSnapshot(currentSnapshot)}>
        Open this view with it
      </Button>
    </div>
  );
}

function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  return (
    <button
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
      onClick={() => {
        const next = !dark;
        document.documentElement.classList.toggle('dark', next);
        localStorage.setItem('explore-theme', next ? 'dark' : 'light');
        setDark(next);
      }}
    >
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  );
}
