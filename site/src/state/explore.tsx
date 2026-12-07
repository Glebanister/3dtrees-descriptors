import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSnapshot, useSnapshotList } from '@/lib/data';
import type { Dataset, DescriptorDef } from '@/lib/types';
import { methodCombo } from '@/lib/meaning';

export type LocationScope = 'all' | 'located' | 'verified';
export type MethodScope = 'any' | 'has_segmentanytree' | 'has_forestmamba' | 'both' | 'none';

export interface Scope {
  /** Empty: every platform. */
  platforms: string[];
  location: LocationScope;
  methods: MethodScope;
  /** Keep only the selected Datasets in every chart. */
  onlySelection: boolean;
}

/** Everything a link restores. */
export interface ViewState {
  snapshot: string;
  path: string;
  scope: Scope;
  selection: number[];
  /** Controls of each page, keyed by page. */
  page: Record<string, Record<string, unknown>>;
  card: number | null;
  /** The list of selected Datasets is open. */
  listOpen?: boolean;
}

export const DEFAULT_SCOPE: Scope = { platforms: [], location: 'all', methods: 'any', onlySelection: false };

const STORAGE_KEY = 'explore-state-v1';

interface ExploreContext {
  state: ViewState | null;
  descriptors: DescriptorDef[];
  all: Dataset[];
  /** Datasets inside the scope. */
  scoped: Dataset[];
  byId: Map<number, Dataset>;
  selected: Set<number>;
  currentSnapshot: string | null;
  loading: boolean;
  error: Error | null;
  setScope: (patch: Partial<Scope>) => void;
  setSelection: (ids: number[], mode?: 'replace' | 'add' | 'toggle') => void;
  /** Select a block of a chart and open the list of its Datasets. */
  selectBlock: (ids: number[], mode?: 'replace' | 'add') => void;
  setListOpen: (open: boolean) => void;
  clearSelection: () => void;
  openCard: (id: number | null) => void;
  setPageControl: (page: string, key: string, value: unknown) => void;
  pageControl: <T>(page: string, key: string, fallback: T) => T;
  /** Replace the whole state (opening a shared link). */
  restore: (s: ViewState) => void;
  setSnapshot: (id: string) => void;
}

const Ctx = createContext<ExploreContext | null>(null);

export function inScope(d: Dataset, scope: Scope, selected: Set<number>): boolean {
  if (scope.platforms.length && !scope.platforms.includes(d.platform)) return false;
  if (scope.location === 'verified' && d.location_tier !== 'crs_verified_core') return false;
  if (scope.location === 'located' && d.location_tier === 'no_location') return false;
  const combo = methodCombo(d.methods);
  if (scope.methods === 'both' && combo !== 'both') return false;
  if (scope.methods === 'none' && combo !== 'none') return false;
  if (scope.methods === 'has_segmentanytree' && !d.methods.includes('segmentanytree')) return false;
  if (scope.methods === 'has_forestmamba' && !d.methods.includes('forestmamba')) return false;
  if (scope.onlySelection && selected.size && !selected.has(d.id)) return false;
  return true;
}

function readStored(): ViewState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ViewState) : null;
  } catch {
    return null;
  }
}

export function ExploreProvider({ children }: { children: ReactNode }) {
  const list = useSnapshotList();
  const location = useLocation();
  const navigate = useNavigate();
  const [state, setState] = useState<ViewState | null>(null);

  // Start from the last session in this browser, or the current snapshot.
  useEffect(() => {
    if (state || !list.data) return;
    const stored = readStored();
    const known = new Set(list.data.snapshots.map((s) => s.id));
    const snapshot = stored && known.has(stored.snapshot) ? stored.snapshot : list.data.current;
    if (!snapshot) return;
    setState({
      snapshot,
      path: location.pathname,
      scope: { ...DEFAULT_SCOPE, ...(stored?.scope ?? {}) },
      selection: stored?.snapshot === snapshot ? (stored.selection ?? []) : [],
      page: stored?.page ?? {},
      card: null,
    });
  }, [list.data, state, location.pathname]);

  // Keep the page path in the state, so a copied link opens the same page.
  useEffect(() => {
    setState((s) => (s && !location.pathname.startsWith('/v/') && s.path !== location.pathname ? { ...s, path: location.pathname } : s));
  }, [location.pathname]);

  useEffect(() => {
    if (state) localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  const snap = useSnapshot(state?.snapshot);
  const all = useMemo(() => snap.data?.datasets ?? [], [snap.data]);
  const byId = useMemo(() => new Map(all.map((d) => [d.id, d])), [all]);
  const selected = useMemo(() => new Set(state?.selection ?? []), [state?.selection]);
  const scoped = useMemo(
    () => (state ? all.filter((d) => inScope(d, state.scope, selected)) : []),
    [all, state, selected],
  );

  const update = useCallback((fn: (s: ViewState) => ViewState) => setState((s) => (s ? fn(s) : s)), []);

  const value: ExploreContext = {
    state,
    descriptors: snap.data?.descriptors ?? [],
    all,
    scoped,
    byId,
    selected,
    currentSnapshot: list.data?.current ?? null,
    loading: list.isLoading || snap.isLoading || !state,
    error: (list.error as Error | null) ?? (snap.error as Error | null),
    setScope: (patch) => update((s) => ({ ...s, scope: { ...s.scope, ...patch } })),
    setSelection: (ids, mode = 'replace') =>
      update((s) => {
        if (mode === 'replace') return { ...s, selection: ids };
        const next = new Set(s.selection);
        if (mode === 'add') ids.forEach((i) => next.add(i));
        else ids.forEach((i) => (next.has(i) ? next.delete(i) : next.add(i)));
        return { ...s, selection: [...next] };
      }),
    selectBlock: (ids, mode = 'replace') =>
      update((s) => {
        const selection = mode === 'add' ? [...new Set([...s.selection, ...ids])] : ids;
        return { ...s, selection, listOpen: true, card: null };
      }),
    setListOpen: (open) => update((s) => ({ ...s, listOpen: open })),
    clearSelection: () =>
      update((s) => ({ ...s, selection: [], listOpen: false, scope: { ...s.scope, onlySelection: false } })),
    openCard: (id) => update((s) => ({ ...s, card: id })),
    setPageControl: (page, key, v) =>
      update((s) => ({ ...s, page: { ...s.page, [page]: { ...(s.page[page] ?? {}), [key]: v } } })),
    pageControl: <T,>(page: string, key: string, fallback: T) =>
      ((state?.page[page]?.[key] as T | undefined) ?? fallback),
    restore: (s) => {
      setState({ ...s, scope: { ...DEFAULT_SCOPE, ...s.scope } });
      navigate(s.path || '/', { replace: true });
    },
    setSnapshot: (id) => update((s) => ({ ...s, snapshot: id, card: null })),
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useExplore(): ExploreContext {
  const c = useContext(Ctx);
  if (!c) throw new Error('useExplore outside ExploreProvider');
  return c;
}
