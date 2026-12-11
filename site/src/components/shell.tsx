import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { Check, ChevronDown, ClipboardPaste, ChevronRight, ChevronsLeft, ChevronsRight, Eye, EyeOff, House, Keyboard, LayoutDashboard, List, Moon, Plus, Redo2, Share2, Sun, Trees, Undo2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useSnapshotList } from '@/lib/data';
import { fmtCount } from '@/lib/format';
import { PLATFORM_COLOR, PLATFORMS } from '@/lib/meaning';
import { KIND_LABEL, KINDS, PRESETS, sameSpec } from '@/lib/spec';
import { KIND_ICON } from '@/pages/mine';
import {
  describe,
  isEmptyFilter,
  parseIds,
  SELECTION_COLOR,
  SELECTION_IDS,
  type SelectionId,
  type Evaluated,
  type LocationFilter,
  type MethodFilter,
  type Rule,
} from '@/lib/selection';
import { cn, copyText } from '@/lib/utils';
import { useExplore } from '@/state/explore';
import { DatasetsPane } from './inspector';
import { MOD } from '@/charts/common';

/** A key press meant for a text field, not for the page. */
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export function Shell() {
  const { loading, error, inspect, undo, redo } = useExplore();
  const [left, setLeft] = useState(true);
  const [right, setRight] = useState(true);
  // Datasets stays folded until there is something to show; a click that shows something opens it.
  const [datasetsOpen, setDatasetsOpen] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  useEffect(() => {
    if (!inspect) return;
    setRight(true);
    setDatasetsOpen(true);
  }, [inspect]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && (k === 'z' || (k === 'y' && e.ctrlKey))) {
        if (typing(e.target)) return;
        e.preventDefault();
        if (k === 'y' || e.shiftKey) redo();
        else undo();
      } else if (e.key === 'Escape' && !e.defaultPrevented) setDatasetsOpen(false);
      else if (e.key === '?' && !typing(e.target)) setKeysOpen((o) => !o);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [undo, redo]);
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
                <UndoRedo />
                <SnapshotChip />
                <ShareLink />
              </>
            )}
            <KeysHelp open={keysOpen} onOpenChange={setKeysOpen} />
            <ThemeToggle />
            <button
              aria-label={right ? 'Hide the right panel' : 'Show the right panel'}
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
        {left && (
          <Rail side="left" storageKey="explore-rail-left" initial={240} min={180} max={480}>
            <TopicsRail />
          </Rail>
        )}
        <main className="@container min-w-0 flex-1 px-6 py-6">
          {error ? (
            <p className="text-sm text-destructive">Could not load the data: {error.message}. Is the explore server running?</p>
          ) : loading ? (
            <p className="text-sm text-muted-foreground">Loading the snapshot…</p>
          ) : (
            <Outlet />
          )}
        </main>
        {right && !loading && !error && (
          <Rail side="right" storageKey="explore-rail-right" initial={360} min={280} max={720}>
            <RightPanel datasetsOpen={datasetsOpen} setDatasetsOpen={setDatasetsOpen} />
          </Rail>
        )}
      </div>
    </div>
  );
}

// ---- rails: drag the inner edge to resize ----

/**
 * A side rail whose width you set by dragging its inner edge (or with the arrow keys on it).
 * Double-click the edge to reset. The width is a layout preference of this browser, so it is
 * kept in localStorage rather than in links.
 */
function Rail({ side, storageKey, initial, min, max, children }: { side: 'left' | 'right'; storageKey: string; initial: number; min: number; max: number; children: ReactNode }) {
  const clamp = (w: number) => Math.round(Math.max(min, Math.min(max, w)));
  const [width, setWidth] = useState(() => {
    const saved = Number(localStorage.getItem(storageKey));
    return saved ? clamp(saved) : initial;
  });
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; w: number } | null>(null);
  useEffect(() => {
    localStorage.setItem(storageKey, String(width));
  }, [storageKey, width]);
  // Dragging right widens the left rail and narrows the right one.
  const dir = side === 'left' ? 1 : -1;
  return (
    <div className="sticky top-12 h-[calc(100vh-3rem)] shrink-0" style={{ width }}>
      {children}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={side === 'left' ? 'Resize the examples' : 'Resize the right panel'}
        aria-valuenow={width}
        aria-valuemin={min}
        aria-valuemax={max}
        tabIndex={0}
        title="Drag to resize; double-click to reset"
        className={cn(
          'absolute inset-y-0 z-10 w-1.5 cursor-col-resize transition-colors hover:bg-ring/40 focus-visible:bg-ring/60 focus-visible:outline-none',
          side === 'left' ? '-right-[3px]' : '-left-[3px]',
          dragging && 'bg-ring/60',
        )}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, w: width };
          setDragging(true);
          document.body.style.cursor = 'col-resize';
        }}
        onPointerMove={(e) => drag.current && setWidth(clamp(drag.current.w + dir * (e.clientX - drag.current.x)))}
        onPointerUp={() => {
          drag.current = null;
          setDragging(false);
          document.body.style.cursor = '';
        }}
        onDoubleClick={() => setWidth(initial)}
        onKeyDown={(e) => {
          const by = e.shiftKey ? 40 : 10;
          if (e.key === 'ArrowLeft') setWidth((w) => clamp(w - dir * by));
          else if (e.key === 'ArrowRight') setWidth((w) => clamp(w + dir * by));
          else return;
          e.preventDefault();
        }}
      />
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
    <nav aria-label="Examples" className="h-full space-y-5 overflow-y-auto border-r px-3 py-4">
      <div className="space-y-0.5">
        <NavLink to="/" end className={railLink}>
          <House className="size-4" /> Home
        </NavLink>
        <NavLink to="/dashboard" className={railLink}>
          <LayoutDashboard className="size-4" /> Dashboard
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
                    {state?.specs[`p:${p.id}`] && !sameSpec(state.specs[`p:${p.id}`], p.spec) && <span className="ml-auto size-1.5 shrink-0 rounded-full bg-amber-500" title="You changed this example" />}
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

// ---- right: stacked sections, as in an IDE side bar ----

/** A setting of this browser's layout, kept in localStorage like the rail widths. */
function useStored<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw == null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  useEffect(() => localStorage.setItem(key, JSON.stringify(v)), [key, v]);
  return [v, setV];
}

/**
 * Selections on top, Datasets below. Each folds at its header; when both are open, the line
 * between them drags to share the height (double-click resets it).
 */
function RightPanel({ datasetsOpen, setDatasetsOpen }: { datasetsOpen: boolean; setDatasetsOpen: (open: boolean) => void }) {
  const { evaluated, inspect } = useExplore();
  const [selectionsOpen, setSelectionsOpen] = useStored('explore-panel-selections-open', true);
  // The share of the height Datasets takes when both sections are open.
  const [split, setSplit] = useStored('explore-panel-split', 0.5);
  const box = useRef<HTMLElement>(null);
  const [dragging, setDragging] = useState(false);
  const clamp = (f: number) => Math.max(0.15, Math.min(0.85, f));
  const both = selectionsOpen && datasetsOpen;
  return (
    <aside ref={box} aria-label="Selections and Datasets" className="flex h-full flex-col border-l bg-muted/20">
      <SectionHeader title="Selections" open={selectionsOpen} onToggle={() => setSelectionsOpen(!selectionsOpen)} note={evaluated.length ? evaluated.map((e) => e.selection.id).join(' ') : undefined} />
      {selectionsOpen && (
        <div className="min-h-0 overflow-y-auto" style={{ flex: both ? `1 1 ${(1 - split) * 100}%` : '1 1 0' }}>
          <SelectionsBody />
        </div>
      )}
      {both && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize Selections and Datasets"
          tabIndex={0}
          title="Drag to resize; double-click to reset"
          className={cn('relative z-10 -my-[3px] h-1.5 shrink-0 cursor-row-resize transition-colors hover:bg-ring/40 focus-visible:bg-ring/60 focus-visible:outline-none', dragging && 'bg-ring/60')}
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragging(true);
            document.body.style.cursor = 'row-resize';
          }}
          onPointerMove={(e) => {
            const r = box.current?.getBoundingClientRect();
            if (dragging && r) setSplit(clamp((r.bottom - e.clientY) / r.height));
          }}
          onPointerUp={() => {
            setDragging(false);
            document.body.style.cursor = '';
          }}
          onDoubleClick={() => setSplit(0.5)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') setSplit(clamp(split + 0.05));
            else if (e.key === 'ArrowDown') setSplit(clamp(split - 0.05));
            else return;
            e.preventDefault();
          }}
        />
      )}
      {!selectionsOpen && !datasetsOpen && <div className="flex-1" />}
      <SectionHeader
        title="Datasets"
        open={datasetsOpen}
        onToggle={() => setDatasetsOpen(!datasetsOpen)}
        note={inspect ? fmtCount(inspect.ids.length) : undefined}
        className={cn(selectionsOpen && 'border-t')}
      />
      {datasetsOpen && (
        <div className="min-h-0 bg-background" style={{ flex: both ? `1 1 ${split * 100}%` : '1 1 0' }}>
          <DatasetsPane />
        </div>
      )}
    </aside>
  );
}

function SectionHeader({ title, open, onToggle, note, className }: { title: string; open: boolean; onToggle: () => void; note?: string; className?: string }) {
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <button
      onClick={onToggle}
      aria-expanded={open}
      className={cn('flex h-8 w-full shrink-0 items-center gap-1 px-2 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase hover:bg-muted hover:text-foreground', className)}
    >
      <Chevron className="size-3.5" />
      {title}
      {note && <span className="ml-auto font-normal tracking-normal normal-case tabular-nums">{note}</span>}
    </button>
  );
}

function SelectionsBody() {
  const { evaluated, addSelection, all } = useExplore();
  const free = SELECTION_IDS.length - evaluated.length;
  return (
    <div className="space-y-3 px-3 pb-3">
      <div className="px-1 text-xs text-muted-foreground">{fmtCount(all.length)} Datasets in the Catalog</div>
      {!evaluated.length && (
        <p className="px-1 text-xs leading-relaxed text-muted-foreground">
          Click anything on a chart to see its Datasets below. {MOD}-click picks it for selection A, {MOD}-click again takes it out.
          Picks in one chart add up (OR); picks in different charts narrow the selection (AND). Picks get a ring in the
          selection's colour.
        </p>
      )}
      {evaluated.map((e) => (
        <SelectionCard key={e.selection.id} ev={e} />
      ))}
      <div className="flex gap-2">
        {free > 0 && (
          <button
            onClick={addSelection}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-dashed py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Plus className="size-4" /> New selection {SELECTION_IDS.find((id) => !evaluated.some((e) => e.selection.id === id))}
          </button>
        )}
        <PasteIds />
      </div>
    </div>
  );
}

/** Paste a list of Dataset ids (any format) into a selection. */
function PasteIds() {
  const { state, evaluated, byId, addIds } = useExplore();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const taken = evaluated.map((e) => e.selection.id);
  const free = SELECTION_IDS.find((id) => !taken.includes(id));
  const [target, setTarget] = useState<SelectionId | 'new'>('new');
  const ids = parseIds(text);
  const missing = ids.filter((id) => !byId.has(id));
  const found = ids.length - missing.length;
  const into = target === 'new' ? free : target;

  const onOpen = (o: boolean) => {
    setOpen(o);
    if (o) setTarget(state?.active && taken.includes(state.active) ? state.active : free ? 'new' : taken[0]);
  };
  const add = () => {
    addIds(target, ids.filter((id) => byId.has(id)));
    setText('');
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={onOpen}>
      <PopoverTrigger asChild>
        <button
          title="Add Datasets by id"
          className={cn(
            'flex items-center justify-center gap-1.5 rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground',
            !free && 'flex-1',
          )}
        >
          <ClipboardPaste className="size-4" /> Paste ids
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-2 text-sm">
        <div className="font-medium">Add Datasets by id</div>
        <textarea
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && found && into && add()}
          placeholder={'123, 456, 789\nor one per line, a spreadsheet column, or 3dtrees.earth links'}
          className="h-28 w-full resize-y rounded-md border bg-background p-2 font-mono text-xs outline-none focus:ring-1 focus:ring-ring"
        />
        {ids.length > 0 && (
          <div className="text-xs text-muted-foreground">
            {fmtCount(found)} of {fmtCount(ids.length)} ids found in this snapshot
            {missing.length > 0 && (
              <div className="mt-0.5 break-words text-amber-700 dark:text-amber-400" title={missing.map((i) => `#${i}`).join(', ')}>
                Not found: {missing.slice(0, 12).map((i) => `#${i}`).join(', ')}
                {missing.length > 12 && ` and ${missing.length - 12} more`}
              </div>
            )}
          </div>
        )}
        <div className="flex items-center gap-1.5 text-xs">
          <span className="text-muted-foreground">Into</span>
          {taken.map((id) => (
            <TargetChip key={id} id={id} on={target === id} onClick={() => setTarget(id)} />
          ))}
          {free && <TargetChip id={free} label={`new ${free}`} on={target === 'new'} onClick={() => setTarget('new')} />}
          <Button size="sm" className="ml-auto" disabled={!found || !into} onClick={add}>
            Add {found ? fmtCount(found) : ''}
          </Button>
        </div>
        {target !== 'new' &&
          evaluated.find((e) => e.selection.id === target)?.selection.steps.some((st) => !st.paused && st.view !== 'paste' && !isEmptyFilter(st.rule)) && (
          <p className="text-[11px] leading-snug text-muted-foreground">Its other steps still apply: only pasted Datasets that pass them stay in {target}.</p>
        )}
      </PopoverContent>
    </Popover>
  );
}

function TargetChip({ id, label, on, onClick }: { id: SelectionId; label?: string; on: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={cn('rounded border px-1.5 py-0.5 font-medium', on ? 'text-white' : 'text-muted-foreground hover:text-foreground')}
      style={on ? { background: SELECTION_COLOR[id], borderColor: SELECTION_COLOR[id] } : undefined}
    >
      {label ?? id}
    </button>
  );
}

function SelectionCard({ ev }: { ev: Evaluated }) {
  const { state, descriptors, setActive, updateSelection, removeSelection, setInspect, all } = useExplore();
  const sel = ev.selection;
  const active = state?.active === sel.id;
  // An unused filter step stays folded once the selection has picks.
  const [filterOpen, setFilterOpen] = useState(false);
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
          <div className="text-[11px] text-muted-foreground">{active ? `Active: ${MOD}-clicks pick for it` : 'Click to make active'}</div>
        </div>
        <RailIcon label="List its Datasets" onClick={() => setInspect({ title: `Selection ${sel.id}`, ids: [...ev.members], selection: sel.id })}>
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
                  {st.rule.type === 'filter' && isEmptyFilter(st.rule) && sel.steps.length > 1 && !filterOpen ? (
                    <div className="flex items-center gap-2 leading-snug whitespace-nowrap">
                      All Datasets
                      <button title="Filter by platform, location or Methods" onClick={(e) => (e.stopPropagation(), setFilterOpen(true))} className="text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                        Add filter
                      </button>
                    </div>
                  ) : st.rule.type === 'filter' ? (
                    <FilterEditor rule={st.rule} alone={sel.steps.length === 1} onChange={(rule) => setStep(st.id, { rule })} />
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

function FilterEditor({ rule, alone, onChange }: { rule: Extract<Rule, { type: 'filter' }>; alone: boolean; onChange: (r: Rule) => void }) {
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
          <option value="has_raycloudtools">Has RayCloudTools</option>
          <option value="both">Both Methods</option>
          <option value="none">No Method output</option>
        </select>
      </div>
      {alone && isEmptyFilter(rule) && <div className="text-[10px] text-muted-foreground">Nothing yet: {MOD}-click a chart, or set a filter above.</div>}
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

/** Copies the address with the whole state and its snapshot, so the link keeps showing this data. */
function ShareLink() {
  const { shareUrl } = useExplore();
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="outline"
      title="Copy a link to this page as you see it: selections, settings and dashboard"
      onClick={() => {
        copyText(shareUrl());
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      {copied ? <Check className="size-3.5" /> : <Share2 className="size-3.5" />}
      {copied ? 'Link copied' : 'Share'}
    </Button>
  );
}

/**
 * A link always opens the snapshot it names. When a newer one exists, or the named one is gone
 * from this server, say so in one line.
 */
function SnapshotBanner() {
  const { state, currentSnapshot, missingSnapshot, setSnapshot } = useExplore();
  const list = useSnapshotList();
  if (!state || !currentSnapshot) return null;
  if (missingSnapshot)
    return (
      <div role="status" className="flex items-center gap-3 border-b bg-amber-500/10 px-6 py-1.5 text-xs">
        This link names snapshot <span className="font-mono">{missingSnapshot}</span>, which this server no longer has. Showing the current snapshot,{' '}
        <span className="font-mono">{currentSnapshot}</span>, instead.
      </div>
    );
  if (state.snapshot === currentSnapshot) return null;
  const at = (id: string) => list.data?.snapshots.find((s) => s.id === id);
  const shown = at(state.snapshot);
  const newest = at(currentSnapshot);
  if (shown && newest && newest.created_at <= shown.created_at) return null; // an older snapshot is current; nothing newer to offer
  return (
    <div role="status" className="flex items-center gap-3 border-b bg-amber-500/10 px-6 py-1.5 text-xs">
      <span>
        Showing snapshot <span className="font-mono">{state.snapshot}</span>, as the link says. A newer snapshot exists:{' '}
        <span className="font-mono">{currentSnapshot}</span>, {newest ? fmtCount(newest.dataset_count) : '?'} Datasets.
      </span>
      <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => setSnapshot(currentSnapshot)}>
        Open with the newer data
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

// ---- header: undo and shortcuts ----

function UndoRedo() {
  const { undo, redo, canUndo, canRedo } = useExplore();
  const btn = 'rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent';
  return (
    <div className="flex items-center">
      <button aria-label="Undo" title={`Undo (${MOD}Z)`} disabled={!canUndo} onClick={undo} className={btn}>
        <Undo2 className="size-4" />
      </button>
      <button aria-label="Redo" title={`Redo (${MOD === '⌘' ? '⇧⌘Z' : 'Ctrl+Y'})`} disabled={!canRedo} onClick={redo} className={btn}>
        <Redo2 className="size-4" />
      </button>
    </div>
  );
}

const KEYS: [string, string][] = [
  [`${MOD}-click`, 'Pick for the active selection; again takes it out'],
  [`${MOD}Z`, 'Undo a change to selections, Views or the dashboard'],
  [MOD === '⌘' ? '⇧⌘Z' : 'Ctrl+Y', 'Redo'],
  ['Esc', 'Fold the Datasets section'],
  ['?', 'Show these shortcuts'],
];

function KeysHelp({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
          <Keyboard className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-3">
        <div className="mb-2 text-sm font-semibold">Keyboard shortcuts</div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
          {KEYS.map(([k, what]) => (
            <div key={k} className="contents">
              <dt>
                <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[11px]">{k}</kbd>
              </dt>
              <dd className="text-muted-foreground">{what}</dd>
            </div>
          ))}
        </dl>
      </PopoverContent>
    </Popover>
  );
}
