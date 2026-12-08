import { useQuery } from '@tanstack/react-query';
import type { Dataset, SnapshotData, SnapshotList, WorldTable } from './types';

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json() as Promise<T>;
}

export function useSnapshotList() {
  return useQuery({ queryKey: ['snapshots'], queryFn: () => getJson<SnapshotList>('/api/snapshots') });
}

export function useSnapshot(id: string | null | undefined) {
  return useQuery({
    queryKey: ['snapshot', id],
    enabled: !!id,
    staleTime: Infinity, // snapshots are frozen
    queryFn: () => getJson<SnapshotData>(`/api/snapshots/${id}/datasets.json`),
  });
}

/** The world forest sample of a snapshot; null for snapshots built without references. */
export function useWorld(id: string | null | undefined) {
  return useQuery({
    queryKey: ['world', id],
    enabled: !!id,
    staleTime: Infinity,
    queryFn: async () => {
      const r = await fetch(`/api/snapshots/${id}/world.json`);
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`world.json: ${r.status}`);
      return (await r.json()) as WorldTable;
    },
  });
}

export async function saveView(state: unknown): Promise<string> {
  const r = await fetch('/api/views', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(state),
  });
  if (!r.ok) throw new Error(`saving the view failed (${r.status})`);
  return ((await r.json()) as { id: string }).id;
}

export function loadView<T>(id: string): Promise<T> {
  return getJson<T>(`/api/views/${id}`);
}

/** Sorted finite values of one descriptor, for percentiles. */
export function sortedValues(datasets: Dataset[], descriptor: string): number[] {
  const out: number[] = [];
  for (const d of datasets) {
    const v = d.values[descriptor];
    if (v !== null && v !== undefined && Number.isFinite(v)) out.push(v);
  }
  return out.sort((a, b) => a - b);
}

/** Share of values strictly below v, in [0, 1]. */
export function percentileOf(sorted: number[], v: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return sorted.length ? lo / sorted.length : 0;
}

export function median(sorted: number[]): number {
  if (!sorted.length) return NaN;
  const m = sorted.length >> 1;
  return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
}

export function groupBy<T, K extends string>(items: T[], key: (t: T) => K): Map<K, T[]> {
  const m = new Map<K, T[]>();
  for (const it of items) {
    const k = key(it);
    const list = m.get(k);
    if (list) list.push(it);
    else m.set(k, [it]);
  }
  return m;
}
