import { useState, type ReactNode } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { Check, ChevronsLeft, ChevronsRight, Eye, EyeOff, House, LayoutDashboard, Link2, List, Moon, Plus, Sun, Trees, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { saveView, useSnapshotList } from '@/lib/data';
import { fmtCount } from '@/lib/format';
import { PLATFORM_COLOR, PLATFORMS } from '@/lib/meaning';
import { KIND_LABEL, KINDS, PRESETS } from '@/lib/spec';
import { KIND_ICON } from '@/pages/mine';
import {
  describe,
  isEmptyFilter,
  SELECTION_IDS,
  type Evaluated,
  type LocationFilter,
  type MethodFilter,
  type Rule,
} from '@/lib/selection';
import { cn } from '@/lib/utils';
import { useExplore } from '@/state/explore';
import { Inspector } from './inspector';

export function Shell() {
  const { loading, error } = useExplore();
  const [left, setLeft] = useState(true);
  const [right, setRight] = useState(true);
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur">
        <div className="flex h-12 items-center gap-4 px-4">
          <button
            aria-label={left ? 'Hide topics' : 'Show topics'}
            onClick={() => setLeft(!left)}
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {left ? <ChevronsLeft className="size-4" /> : <ChevronsRight className="size-4" />}
          </button>
          <NavLink to="/" className="flex shrink-0 items-center gap-2 font-semibold whitespace-nowrap">
            <Trees className="size-5" /> 3Dtrees Explore
          </NavLink>
          <div className="ml-auto flex items-center gap-3">
            {!loading && !error && (
              <>
                <SnapshotChip />
                <CopyLink />
              </>
            )}
            <ThemeToggle />
            <button
              aria-label={right ? 'Hide selections' : 'Show selections'}
              onClick={() => setRight(!right)}
              className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              {right ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
            </button>
          </div>
        </div>
      </header>
      {!loading && !error && <SnapshotBanner />}
      <div className="flex">
        {left && <TopicsRail />}
        <main className="@container min-w-0 flex-1 px-6 py-6">
          {error ? (
            <p className="text-sm text-destructive">Could not load the data: {error.message}. Is the explore server running?</p>
          ) : loading ? (
            <p className="text-sm text-muted-foreground">Loading the snapshot…</p>
          ) : (
            <Outlet />
          )}
        </main>
        {right && !loading && !error && <SelectionsRail />}
      </div>
      {!loading && !error && <Inspector />}
    </div>
  );
}

// ---- left: examples ----

const railLink = ({ isActive }: { isActive: boolean }) =>
  cn(
    'flex items-center gap-2 rounded-md px-2 py-1 text-sm transition-colors',
    isActive ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
  );

function TopicsRail() {
  const { state } = useExplore();
  return (
    <nav aria-label="Examples" className="sticky top-12 h-[calc(100vh-3rem)] w-60 shrink-0 space-y-5 overflow-y-auto border-r px-3 py-4">
      <div className="space-y-0.5">
        <NavLink to="/" end className={railLink}>
          <House className="size-4" /> Home
        </NavLink>
        <NavLink to="/mine" className={railLink}>
          <LayoutDashboard className="size-4" /> My dashboard
          {!!state?.mine.length && <span className="ml-auto text-xs tabular-nums">{state.mine.length}</span>}
        </NavLink>
      </div>
      <div>
        <div className="px-2 text-sm font-semibold">Examples</div>
        <p className="px-2 pb-2 text-xs leading-snug text-muted-foreground">Starting points: open one and change anything.</p>
        <div className="space-y-3">
          {KINDS.map((k) => {
            const Icon = KIND_ICON[k];
            return (
              <div key={k}>
                <div className="mb-0.5 flex items-center gap-1.5 px-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                  <Icon className="size-3.5" /> {KIND_LABEL[k]}
                </div>
                {PRESETS.filter((p) => p.spec.kind === k).map((p) => (
                  <NavLink key={p.id} to={`/view/${encodeURIComponent(`p:${p.id}`)}`} className={railLink}>
                    <span className="truncate pl-5">{p.short}</span>
                    {state?.specs[`p:${p.id}`] && <span className="ml-auto size-1.5 shrink-0 rounded-full bg-amber-500" title="You changed this example" />}
                  </NavLink>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </nav>
  );
}

// ---- right: selections ----

function SelectionsRail() {
  const { evaluated, addSelection, all } = useExplore();
  const free = SELECTION_IDS.length - evaluated.length;
  return (
    <aside aria-label="Selections" className="sticky top-12 h-[calc(100vh-3rem)] w-[360px] shrink-0 space-y-3 overflow-y-auto border-l bg-muted/20 p-3">
      <div className="flex items-baseline justify-between px-1">
        <h2 className="text-sm font-semibold">Selections</h2>
        <span className="text-xs text-muted-foreground">{fmtCount(all.length)} Datasets in the Catalog</span>
      </div>
      {!evaluated.length && (
        <p className="px-1 text-xs leading-relaxed text-muted-foreground">
          Click a bar, cell or range on any chart to start selection A. Each further click in another chart narrows it (AND);
          shift-click in the same chart widens that step (OR). Every chart shows each selection in its colour.
        </p>
      )}
      {evaluated.map((e) => (
        <SelectionCard key={e.selection.id} ev={e} />
      ))}
      {free > 0 && (
        <button
          onClick={addSelection}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Plus className="size-4" /> New selection {SELECTION_IDS.find((id) => !evaluated.some((e) => e.selection.id === id))}
        </button>
      )}
    </aside>
  );
}

function SelectionCard({ ev }: { ev: Evaluated }) {
  const { state, descriptors, setActive, updateSelection, removeSelection, setInspect, all } = useExplore();
  const sel = ev.selection;
  const active = state?.active === sel.id;
  const setStep = (stepId: string, patch: Partial<{ paused: boolean; rule: Rule }>) =>
    updateSelection(sel.id, (s) => ({ ...s, steps: s.steps.map((st) => (st.id === stepId ? { ...st, ...patch } : st)) }));
  const removeStep = (stepId: string) => updateSelection(sel.id, (s) => ({ ...s, steps: s.steps.filter((st) => st.id !== stepId) }));

  return (
    <div
      onClick={() => !active && setActive(sel.id)}
      className={cn('rounded-lg border bg-background transition', active ? 'shadow-sm' : 'cursor-pointer opacity-80 hover:opacity-100', sel.paused && 'opacity-50')}
      style={{ borderColor: active ? ev.color : undefined, borderWidth: active ? 2 : 1 }}
    >
      <div className="flex items-center gap-2 px-3 py-2">
        <span className="flex size-6 items-center justify-center rounded text-sm font-semibold text-white" style={{ background: ev.color }}>
          {sel.id}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium tabular-nums">
            {fmtCount(ev.members.size)} <span className="font-normal text-muted-foreground">Datasets</span>
          </div>
          <div className="text-[11px] text-muted-foreground">{active ? 'Active: new picks go here' : 'Click to make active'}</div>
        </div>
        <RailIcon
          label="List its Datasets"
          onClick={(e) => {
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            setInspect({ x: r.left - 400, y: r.bottom + 4, title: `Selection ${sel.id}`, ids: [...ev.members], selection: sel.id });
          }}
        >
          <List className="size-4" />
        </RailIcon>
        <RailIcon label={sel.paused ? 'Show on charts' : 'Pause: hide from charts'} onClick={() => updateSelection(sel.id, (s) => ({ ...s, paused: !s.paused }))}>
          {sel.paused ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </RailIcon>
        <RailIcon label="Remove the selection" onClick={() => removeSelection(sel.id)}>
          <X className="size-4" />
        </RailIcon>
      </div>
      <ol className="space-y-px border-t px-2 py-1.5">
        {sel.steps.map((st, i) => {
          const before = i === 0 ? all.length : ev.funnel[i - 1];
          return (
            <li key={st.id} className={cn('rounded-md px-1.5 py-1 text-xs', st.paused && 'opacity-50')}>
              <div className="flex items-start gap-1.5">
                <span className="mt-0.5 w-7 shrink-0 text-[10px] text-muted-foreground uppercase">{i === 0 ? 'from' : 'and'}</span>
                <div className="min-w-0 flex-1">
                  {st.rule.type === 'filter' ? (
                    <FilterEditor rule={st.rule} onChange={(rule) => setStep(st.id, { rule })} />
                  ) : (
                    <>
                      <div className={cn('leading-snug', st.paused && 'line-through')}>{describe(st.rule, descriptors)}</div>
                      {st.source && <div className="truncate text-[10px] text-muted-foreground">in “{st.source}”</div>}
                    </>
                  )}
                </div>
                <span className="shrink-0 text-muted-foreground tabular-nums" title={`${fmtCount(before)} before this step`}>
                  {fmtCount(ev.funnel[i])}
                </span>
                {i > 0 && (
                  <>
                    <RailIcon small label={st.paused ? 'Resume this step' : 'Pause this step'} onClick={() => setStep(st.id, { paused: !st.paused })}>
                      {st.paused ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                    </RailIcon>
                    <RailIcon small label="Remove this step" onClick={() => removeStep(st.id)}>
                      <X className="size-3.5" />
                    </RailIcon>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function RailIcon({ label, onClick, children, small }: { label: string; onClick: (e: React.MouseEvent) => void; children: ReactNode; small?: boolean }) {
  return (
    <button
      title={label}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick(e);
      }}
      className={cn('shrink-0 rounded text-muted-foreground hover:bg-muted hover:text-foreground', small ? 'p-0.5' : 'p-1')}
    >
      {children}
    </button>
  );
}

function FilterEditor({ rule, onChange }: { rule: Extract<Rule, { type: 'filter' }>; onChange: (r: Rule) => void }) {
  const toggle = (p: string) => {
    const set = new Set(rule.platforms);
    if (set.has(p)) set.delete(p);
    else set.add(p);
    onChange({ ...rule, platforms: [...set] });
  };
  return (
    <div className="space-y-1" onClick={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap gap-1">
        {PLATFORMS.map((p) => {
          const on = rule.platforms.includes(p);
          return (
            <button
              key={p}
              aria-pressed={on}
              onClick={() => toggle(p)}
              className={cn('inline-flex items-center gap-1 rounded-full border px-1.5 py-px text-[11px]', on ? 'bg-muted font-medium' : 'text-muted-foreground')}
            >
              <span className="size-1.5 rounded-full" style={{ background: PLATFORM_COLOR[p] }} />
              {p}
            </button>
          );
        })}
      </div>
      <div className="flex gap-1">
        <select
          aria-label="Location"
          value={rule.location}
          onChange={(e) => onChange({ ...rule, location: e.target.value as LocationFilter })}
          className="min-w-0 flex-1 rounded border bg-background px-1 py-px text-[11px]"
        >
          <option value="all">Any location</option>
          <option value="located">Located</option>
          <option value="verified">Verified location</option>
        </select>
        <select
          aria-label="Method outputs"
          value={rule.methods}
          onChange={(e) => onChange({ ...rule, methods: e.target.value as MethodFilter })}
          className="min-w-0 flex-1 rounded border bg-background px-1 py-px text-[11px]"
        >
          <option value="any">Any Methods</option>
          <option value="has_segmentanytree">Has SegmentAnyTree</option>
          <option value="has_forestmamba">Has ForestMamba</option>
          <option value="both">Both Methods</option>
          <option value="none">No Method output</option>
        </select>
      </div>
      {isEmptyFilter(rule) && <div className="text-[10px] text-muted-foreground">All Datasets; narrow with the filters above.</div>}
    </div>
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
