import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { compressToEncodedURIComponent as pack, decompressFromEncodedURIComponent as unpack } from 'lz-string';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSnapshot, useSnapshotList, useWorld } from '@/lib/data';
import { setupDims } from '@/lib/dims';
import type { Dataset, DescriptorDef, WorldTable } from '@/lib/types';
import { defaultSpec, type ChartKind, type ChartSpec } from '@/lib/spec';
import {
  evaluate,
  isEmptyFilter,
  newSelection,
  SELECTION_IDS,
  toggle,
  widen,
  type Evaluated,
  type Rule,
  type Selection,
  type SelectionId,
} from '@/lib/selection';

/** The step a pasted list of ids lives in. */
const PASTE_VIEW = 'paste';

/** A View on your own dashboard. */
export interface MyView {
  key: string;
  spec: ChartSpec;
  /** The preset it started from, for its explanations. */
  from?: string;
}

/** Everything a link restores. */
export interface ViewState {
  snapshot: string;
  path: string;
  selections: Selection[];
  /** Where new picks go. */
  active: SelectionId | null;
  /** Edited specs of preset Views, by View key. */
  specs: Record<string, ChartSpec>;
  mine: MyView[];
}

/**
 * What the Datasets section of the right panel shows: Datasets from a chart, a selection or
 * one Dataset, with what you can do with them. Transient, so links do not carry it.
 */
export interface Inspect {
  title: string;
  ids: number[];
  /** A chart's Datasets: the dropdown can pick them, as ⌘-click does. */
  pick?: { rule: Rule; view: string; viewTitle: string };
  /** The Dataset whose card is showing. */
  card?: number | null;
  /** The selection being listed. */
  selection?: SelectionId;
}

const STORAGE_KEY = 'explore-state-v2';
const UNDO_MERGE_MS = 400;
const UNDO_DEPTH = 100;

interface ExploreContext {
  state: ViewState | null;
  descriptors: DescriptorDef[];
  all: Dataset[];
  /** The world forest sample, for comparisons with world reference maps; null if the snapshot has none. */
  world: WorldTable | null;
  byId: Map<number, Dataset>;
  /** Every selection, evaluated. */
  evaluated: Evaluated[];
  /** Selections that are not paused: what every chart draws. */
  shown: Evaluated[];
  currentSnapshot: string | null;
  /** The snapshot an opened link named that this server does not have; the page shows the current one instead. */
  missingSnapshot: string | null;
  /** The address of `path` with the whole state, snapshot included even when it is the current one: links that stay put. */
  shareUrl: (path?: string) => string;
  loading: boolean;
  error: Error | null;

  /** A click in a chart: picks it for the active selection, or takes it out if it was picked. */
  pick: (view: string, source: string, rule: Rule, widen: boolean) => void;
  /** This browser's last session, when the page opened without one in its address. */
  lastSession: ViewState | null;
  addSelection: () => void;
  /** Adds a list of Dataset ids to a selection (or a new one), as one "Pasted ids" step. */
  addIds: (target: SelectionId | 'new', ids: number[]) => void;
  setActive: (id: SelectionId) => void;
  updateSelection: (id: SelectionId, fn: (s: Selection) => Selection) => void;
  removeSelection: (id: SelectionId) => void;

  specOf: (view: string, fallback: ChartSpec) => ChartSpec;
  setSpec: (view: string, spec: ChartSpec) => void;
  resetSpec: (view: string) => void;
  pin: (spec: ChartSpec, from?: string) => string;
  /** Adds a blank View; with `open`, moves to the dashboard with it open. */
  addView: (kind: ChartKind, open?: boolean) => string;
  unpin: (key: string) => void;

  inspect: Inspect | null;
  setInspect: (i: Inspect | null) => void;
  /** Show one Dataset's card in the Datasets section. */
  openCard: (id: number) => void;
  /** Step back or forward through your own changes: selections, View settings, the dashboard. */
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  restore: (s: ViewState) => void;
  setSnapshot: (id: string) => void;
}

const Ctx = createContext<ExploreContext | null>(null);

function readStored(): ViewState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ViewState) : null;
  } catch {
    return null;
  }
}

function fresh(snapshot: string, path: string): ViewState {
  return { snapshot, path, selections: [], active: null, specs: {}, mine: [] };
}

/** What the address carries: everything but the page, which is the path. */
type Carried = Omit<ViewState, 'path'>;

function isBlank(s: Carried, current: string | null | undefined): boolean {
  return s.snapshot === current && !s.selections.length && !Object.keys(s.specs).length && !s.mine.length;
}

/** The state as the `s` parameter of the address, or '' when there is nothing to carry. */
export function encodeState(s: ViewState, current: string | null | undefined): string {
  const { path: _path, ...carried } = s;
  return isBlank(carried, current) ? '' : pack(JSON.stringify(carried));
}

function decodeState(search: string): Carried | null {
  const raw = new URLSearchParams(search).get('s');
  if (!raw) return null;
  try {
    const s = JSON.parse(unpack(raw) ?? '') as Carried;
    return s && typeof s.snapshot === 'string' ? s : null;
  } catch {
    return null;
  }
}

export function ExploreProvider({ children }: { children: ReactNode }) {
  const list = useSnapshotList();
  const location = useLocation();
  const navigate = useNavigate();
  const [state, setState] = useState<ViewState | null>(null);
  const [inspect, setInspect] = useState<Inspect | null>(null);

  const [lastSession, setLastSession] = useState<ViewState | null>(null);
  const [missingSnapshot, setMissingSnapshot] = useState<string | null>(null);

  // The address is the state: start from its `s` parameter, or from nothing.
  useEffect(() => {
    if (state || !list.data) return;
    const current = list.data.current;
    if (location.pathname.startsWith('/v/')) {
      // A shared link fills the state itself; start empty meanwhile.
      if (current) setState(fresh(current, '/'));
      return;
    }
    const known = new Set(list.data.snapshots.map((s) => s.id));
    const carried = decodeState(location.search);
    if (carried && known.has(carried.snapshot)) {
      setState({ ...fresh(carried.snapshot, location.pathname), ...carried, path: location.pathname });
      return;
    }
    if (carried && current) {
      // Its snapshot is gone from this server: keep the rest of the link, on the current data.
      setMissingSnapshot(carried.snapshot);
      setState({ ...fresh(current, location.pathname), ...carried, snapshot: current, path: location.pathname });
      return;
    }
    if (current) setState(fresh(current, location.pathname));
    const stored = readStored();
    if (stored && known.has(stored.snapshot) && !isBlank(stored, current)) setLastSession(stored);
  }, [list.data, state, location.pathname, location.search]);

  // Keep the address in step, so whatever it shows can be shared as it is.
  const jump = useRef<string | null>(null);
  useEffect(() => {
    if (!state) return;
    if (jump.current) {
      // A restored state moves to its own page.
      const enc = encodeState(state, list.data?.current);
      const [pathname, hash = ''] = jump.current.split('#');
      navigate({ pathname, search: enc ? `?s=${enc}` : '', hash }, { replace: !hash });
      jump.current = null;
      return;
    }
    if (location.pathname.startsWith('/v/')) return;
    if (state.path !== location.pathname) {
      setState({ ...state, path: location.pathname });
      return;
    }
    const enc = encodeState(state, list.data?.current);
    const params = new URLSearchParams(location.search);
    if ((params.get('s') ?? '') === enc) return;
    if (enc) params.set('s', enc);
    else params.delete('s');
    const search = params.toString();
    navigate({ pathname: location.pathname, search: search ? `?${search}` : '', hash: location.hash }, { replace: true });
  }, [state, location.pathname, location.search, location.hash, list.data, navigate]);

  useEffect(() => {
    if (state && !isBlank(state, list.data?.current)) localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state, list.data]);

  const snap = useSnapshot(state?.snapshot);
  const worldQ = useWorld(state?.snapshot);
  const world = worldQ.data ?? null;
  const all = useMemo(() => {
    const ds = snap.data?.datasets ?? [];
    // Descriptor bins and reference dims depend on the snapshot: build them before anything reads a dim.
    setupDims(ds, snap.data?.descriptors ?? [], worldQ.data);
    // A new array, so everything keyed on `all` re-reads the dims once the world table arrives.
    return [...ds];
  }, [snap.data, worldQ.data]);
  const byId = useMemo(() => new Map(all.map((d) => [d.id, d])), [all]);
  const evaluated = useMemo(() => (state ? state.selections.map((s) => evaluate(s, all)) : []), [state, all]);
  const shown = useMemo(() => evaluated.filter((e) => !e.selection.paused), [evaluated]);

  // Undo history: every change you make goes through `update`. Changes close together (a
  // slider drag, typing in a filter) make one step. Moving between pages is not a change.
  const live = useRef(state);
  live.current = state;
  const past = useRef<ViewState[]>([]);
  const future = useRef<ViewState[]>([]);
  const lastChange = useRef(0);
  const update = useCallback((fn: (s: ViewState) => ViewState) => {
    const s = live.current;
    if (!s) return;
    const next = fn(s);
    if (next === s) return;
    const now = Date.now();
    if (now - lastChange.current > UNDO_MERGE_MS || !past.current.length) past.current = [...past.current, s].slice(-UNDO_DEPTH);
    lastChange.current = now;
    future.current = [];
    live.current = next;
    setState(next);
  }, []);
  const travel = useCallback((from: { current: ViewState[] }, to: { current: ViewState[] }) => {
    const s = live.current;
    const prev = from.current.at(-1);
    if (!s || !prev) return;
    from.current = from.current.slice(0, -1);
    to.current = [...to.current, s];
    lastChange.current = 0;
    // Stay on this page: undo changes what is on it, not where you are.
    const next = { ...prev, path: s.path };
    live.current = next;
    setState(next);
  }, []);

  const value: ExploreContext = {
    state,
    descriptors: snap.data?.descriptors ?? [],
    all,
    world,
    byId,
    evaluated,
    shown,
    currentSnapshot: list.data?.current ?? null,
    missingSnapshot,
    loading: list.isLoading || snap.isLoading || worldQ.isLoading || !state,
    error: (list.error as Error | null) ?? (snap.error as Error | null),

    lastSession,
    pick: (view, source, rule, widenIt) =>
      update((s) => {
        let selections = s.selections;
        let active = s.active && selections.some((x) => x.id === s.active) ? s.active : null;
        if (!active) {
          const free = SELECTION_IDS.find((id) => !selections.some((x) => x.id === id));
          if (!free) return s;
          selections = [...selections, newSelection(free)];
          active = free;
        }
        selections = selections.map((sel) => {
          if (sel.id !== active) return sel;
          const old = sel.steps.find((st) => st.view === view);
          const next = toggle(old?.rule, rule, widenIt);
          if (!next) return { ...sel, steps: sel.steps.filter((st) => st !== old) };
          if (old) return { ...sel, steps: sel.steps.map((st) => (st === old ? { ...st, rule: next, source, paused: false } : st)), paused: false };
          return { ...sel, steps: [...sel.steps, { id: `s${Date.now().toString(36)}`, rule: next, view, source }], paused: false };
        });
        // Taking out the last pick of an unfiltered selection leaves nothing to select: drop it,
        // rather than keep a selection that holds the whole Catalog.
        const emptied = selections.find((x) => x.id === active && x.steps.length === 1 && isEmptyFilter(x.steps[0].rule));
        if (emptied) {
          selections = selections.filter((x) => x !== emptied);
          return { ...s, selections, active: selections[0]?.id ?? null };
        }
        return { ...s, selections, active };
      }),
    shareUrl: (path) => {
      const { path: _p, ...carried } = state ?? fresh(list.data?.current ?? '', '/');
      return `${window.location.origin}${path ?? location.pathname}?s=${pack(JSON.stringify(carried))}`;
    },
    addSelection: () =>
      update((s) => {
        const free = SELECTION_IDS.find((id) => !s.selections.some((x) => x.id === id));
        return free ? { ...s, selections: [...s.selections, newSelection(free)], active: free } : s;
      }),
    addIds: (target, ids) =>
      update((s) => {
        if (!ids.length) return s;
        let selections = s.selections;
        let id = target === 'new' ? undefined : selections.find((x) => x.id === target)?.id;
        if (!id) {
          id = SELECTION_IDS.find((x) => !selections.some((y) => y.id === x));
          if (!id) return s;
          selections = [...selections, newSelection(id)];
        }
        const rule: Rule = { type: 'ids', ids };
        selections = selections.map((sel) => {
          if (sel.id !== id) return sel;
          // Pasting again adds to the pasted step; it never takes Datasets out, as a second ⌘-click would.
          const old = sel.steps.find((st) => st.view === PASTE_VIEW);
          if (old) return { ...sel, paused: false, steps: sel.steps.map((st) => (st === old ? { ...st, rule: widen(old.rule, rule), paused: false } : st)) };
          return { ...sel, paused: false, steps: [...sel.steps, { id: `s${Date.now().toString(36)}`, rule, view: PASTE_VIEW, source: 'Pasted ids' }] };
        });
        return { ...s, selections, active: id };
      }),
    setActive: (id) => update((s) => ({ ...s, active: id })),
    updateSelection: (id, fn) => update((s) => ({ ...s, selections: s.selections.map((x) => (x.id === id ? fn(x) : x)) })),
    removeSelection: (id) =>
      update((s) => {
        const selections = s.selections.filter((x) => x.id !== id);
        return {
          ...s,
          selections,
          active: s.active === id ? (selections[0]?.id ?? null) : s.active,
        };
      }),

    specOf: (view, fallback) => state?.specs[view] ?? state?.mine.find((m) => `m:${m.key}` === view)?.spec ?? fallback,
    setSpec: (view, spec) =>
      update((s) =>
        view.startsWith('m:')
          ? { ...s, mine: s.mine.map((m) => (`m:${m.key}` === view ? { ...m, spec } : m)) }
          : { ...s, specs: { ...s.specs, [view]: spec } },
      ),
    resetSpec: (view) =>
      update((s) => {
        const specs = { ...s.specs };
        delete specs[view];
        return { ...s, specs };
      }),
    pin: (spec, from) => {
      const key = Date.now().toString(36);
      update((s) => ({ ...s, mine: [...s.mine, { key, spec, from }] }));
      return key;
    },
    addView: (kind, open) => {
      const key = Date.now().toString(36);
      if (open) jump.current = `/dashboard#new=${key}`;
      update((s) => ({ ...s, mine: [...s.mine, { key, spec: defaultSpec(kind) }], ...(open ? { path: '/dashboard' } : {}) }));
      return key;
    },
    unpin: (key) => update((s) => ({ ...s, mine: s.mine.filter((m) => m.key !== key) })),

    inspect,
    setInspect,
    openCard: (id) => setInspect({ title: `Dataset #${id}`, ids: [id], card: id }),
    undo: () => travel(past, future),
    redo: () => travel(future, past),
    canUndo: past.current.length > 0,
    canRedo: future.current.length > 0,
    restore: (s) => {
      setLastSession(null);
      past.current = [];
      future.current = [];
      jump.current = s.path || '/';
      setState({ ...fresh(s.snapshot, s.path), ...s, path: jump.current });
    },
    setSnapshot: (id) => {
      setMissingSnapshot(null);
      update((s) => ({ ...s, snapshot: id }));
    },
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useExplore(): ExploreContext {
  const c = useContext(Ctx);
  if (!c) throw new Error('useExplore outside ExploreProvider');
  return c;
}
