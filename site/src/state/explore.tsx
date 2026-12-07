import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSnapshot, useSnapshotList } from '@/lib/data';
import { setupDims } from '@/lib/dims';
import type { Dataset, DescriptorDef } from '@/lib/types';
import { defaultSpec, type ChartKind, type ChartSpec } from '@/lib/spec';
import {
  evaluate,
  newSelection,
  SELECTION_IDS,
  widen,
  type Evaluated,
  type Rule,
  type Selection,
  type SelectionId,
} from '@/lib/selection';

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
 * The dropdown over the page: Datasets from a chart, a selection or one Dataset, with
 * what you can do with them. Transient, so links do not carry it.
 */
export interface Inspect {
  /** Where it opens, in viewport pixels. */
  x: number;
  y: number;
  title: string;
  ids: number[];
  /** A chart pick: the dropdown can turn it into a selection step. */
  pick?: { rule: Rule; view: string; viewTitle: string };
  /** The Dataset whose card is showing. */
  card?: number | null;
  /** The selection being listed. */
  selection?: SelectionId;
}

/** Where a pick goes: the active selection, a given one, or a new one. */
export type PickTarget = SelectionId | 'active' | 'new';

const STORAGE_KEY = 'explore-state-v2';

interface ExploreContext {
  state: ViewState | null;
  descriptors: DescriptorDef[];
  all: Dataset[];
  byId: Map<number, Dataset>;
  /** Every selection, evaluated. */
  evaluated: Evaluated[];
  /** Selections that are not paused: what every chart draws. */
  shown: Evaluated[];
  currentSnapshot: string | null;
  loading: boolean;
  error: Error | null;

  pick: (view: string, source: string, rule: Rule, mode: 'replace' | 'widen', target?: PickTarget) => void;
  addSelection: () => void;
  setActive: (id: SelectionId) => void;
  updateSelection: (id: SelectionId, fn: (s: Selection) => Selection) => void;
  removeSelection: (id: SelectionId) => void;

  specOf: (view: string, fallback: ChartSpec) => ChartSpec;
  setSpec: (view: string, spec: ChartSpec) => void;
  resetSpec: (view: string) => void;
  pin: (spec: ChartSpec, from?: string) => string;
  addView: (kind: ChartKind) => string;
  unpin: (key: string) => void;

  inspect: Inspect | null;
  setInspect: (i: Inspect | null) => void;
  /** Open one Dataset's card at a point (or the middle of the screen). */
  openCard: (id: number, at?: { x: number; y: number }) => void;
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

export function ExploreProvider({ children }: { children: ReactNode }) {
  const list = useSnapshotList();
  const location = useLocation();
  const navigate = useNavigate();
  const [state, setState] = useState<ViewState | null>(null);
  const [inspect, setInspect] = useState<Inspect | null>(null);

  // Start from this browser's last session, or the newest snapshot.
  useEffect(() => {
    if (state || !list.data) return;
    if (location.pathname.startsWith('/v/')) {
      // A shared link fills the state itself; start empty meanwhile.
      if (list.data.current) setState(fresh(list.data.current, '/'));
      return;
    }
    const stored = readStored();
    const known = new Set(list.data.snapshots.map((s) => s.id));
    if (stored && known.has(stored.snapshot)) setState({ ...fresh(stored.snapshot, location.pathname), ...stored, path: location.pathname });
    else if (list.data.current) setState(fresh(list.data.current, location.pathname));
  }, [list.data, state, location.pathname]);

  useEffect(() => {
    setState((s) => (s && !location.pathname.startsWith('/v/') && s.path !== location.pathname ? { ...s, path: location.pathname } : s));
  }, [location.pathname]);

  useEffect(() => {
    if (state) localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  const snap = useSnapshot(state?.snapshot);
  const all = useMemo(() => {
    const ds = snap.data?.datasets ?? [];
    // Descriptor bins depend on the snapshot: build them before anything reads a dim.
    setupDims(ds, snap.data?.descriptors ?? []);
    return ds;
  }, [snap.data]);
  const byId = useMemo(() => new Map(all.map((d) => [d.id, d])), [all]);
  const evaluated = useMemo(() => (state ? state.selections.map((s) => evaluate(s, all)) : []), [state, all]);
  const shown = useMemo(() => evaluated.filter((e) => !e.selection.paused), [evaluated]);

  const update = useCallback((fn: (s: ViewState) => ViewState) => setState((s) => (s ? fn(s) : s)), []);

  const value: ExploreContext = {
    state,
    descriptors: snap.data?.descriptors ?? [],
    all,
    byId,
    evaluated,
    shown,
    currentSnapshot: list.data?.current ?? null,
    loading: list.isLoading || snap.isLoading || !state,
    error: (list.error as Error | null) ?? (snap.error as Error | null),

    pick: (view, source, rule, mode, target = 'active') =>
      update((s) => {
        let selections = s.selections;
        let active: SelectionId | null =
          target === 'new' ? null : target !== 'active' ? target : s.active && selections.some((x) => x.id === s.active) ? s.active : null;
        if (!active) {
          const free = SELECTION_IDS.find((id) => !selections.some((x) => x.id === id));
          if (!free) return s;
          selections = [...selections, newSelection(free)];
          active = free;
        }
        selections = selections.map((sel) => {
          if (sel.id !== active) return sel;
          const at = sel.steps.findIndex((st) => st.view === view);
          if (at >= 0) {
            const old = sel.steps[at];
            const next = { ...old, rule: mode === 'widen' ? widen(old.rule, rule) : rule, source, paused: false };
            return { ...sel, steps: sel.steps.map((st, i) => (i === at ? next : st)), paused: false };
          }
          const id = `s${Date.now().toString(36)}`;
          return { ...sel, steps: [...sel.steps, { id, rule, view, source }], paused: false };
        });
        return { ...s, selections, active };
      }),
    addSelection: () =>
      update((s) => {
        const free = SELECTION_IDS.find((id) => !s.selections.some((x) => x.id === id));
        return free ? { ...s, selections: [...s.selections, newSelection(free)], active: free } : s;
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
    addView: (kind) => {
      const key = Date.now().toString(36);
      update((s) => ({ ...s, mine: [...s.mine, { key, spec: defaultSpec(kind) }] }));
      return key;
    },
    unpin: (key) => update((s) => ({ ...s, mine: s.mine.filter((m) => m.key !== key) })),

    inspect,
    setInspect,
    openCard: (id, at) =>
      setInspect({ x: at?.x ?? window.innerWidth / 2 - 200, y: at?.y ?? 80, title: `Dataset #${id}`, ids: [id], card: id }),
    restore: (s) => {
      setState({ ...fresh(s.snapshot, s.path), ...s });
      navigate(s.path || '/', { replace: true });
    },
    setSnapshot: (id) => update((s) => ({ ...s, snapshot: id })),
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useExplore(): ExploreContext {
  const c = useContext(Ctx);
  if (!c) throw new Error('useExplore outside ExploreProvider');
  return c;
}
