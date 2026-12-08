// AlphaEarth coverage: which of the world's forest has a Dataset like it. Computed live from
// the snapshot's neighbour pairs (every world point and Dataset within the loosest reach), so
// it follows the selections like every other chart.

import { useQuery } from '@tanstack/react-query';
import type { AlphaEarthWorld, WorldTable } from './types';

export type Reach = 'close' | 'medium' | 'far';
export const REACHES: Reach[] = ['close', 'medium', 'far'];
export const REACH_LABEL: Record<Reach, string> = { close: 'Close', medium: 'Medium', far: 'Far' };
export const REACH_HELP: Record<Reach, string> = {
  close: 'as similar as our own Datasets usually are to their nearest neighbour',
  medium: 'roughly similar',
  far: 'loosely similar',
};

/** Colour of forest without an analogue. */
export const GAP = '#ea580c';

export interface Neighbours {
  points: number;
  lon: Float32Array;
  lat: Float32Array;
  /** Pairs of point i are offsets[i] .. offsets[i + 1], nearest first. */
  offsets: Uint32Array;
  /** Index into `ids`. */
  dataset: Uint16Array;
  /** byte / 255 × maxDistance. */
  distance: Uint8Array;
  ids: number[];
  maxDistance: number;
  /** Point has an embedding (false: no AlphaEarth value there). */
  has: Uint8Array;
}

/** The neighbour pairs of a snapshot; null when it was built without them. */
export function useNeighbours(snapshot: string | null | undefined, world: WorldTable | null) {
  const meta = world?.alphaearth?.neighbours;
  return useQuery({
    queryKey: ['neighbours', snapshot],
    enabled: !!snapshot && !!meta,
    staleTime: Infinity, // snapshots are frozen
    queryFn: async (): Promise<Neighbours> => {
      const r = await fetch(`/api/snapshots/${snapshot}/${meta!.file}`);
      if (!r.ok) throw new Error(`${meta!.file}: ${r.status}`);
      return parse(await r.arrayBuffer(), meta!.points, meta!.pairs, meta!.datasets, meta!.max_distance, world!.alphaearth!);
    },
  });
}

function parse(buf: ArrayBuffer, n: number, pairs: number, ids: number[], maxDistance: number, ae: AlphaEarthWorld): Neighbours {
  let at = 0;
  const take = <T>(make: (b: ArrayBuffer, o: number, len: number) => T, len: number, size: number): T => {
    const out = make(buf, at, len);
    at += len * size;
    return out;
  };
  const lon = take((b, o, l) => new Float32Array(b, o, l), n, 4);
  const lat = take((b, o, l) => new Float32Array(b, o, l), n, 4);
  const offsets = take((b, o, l) => new Uint32Array(b, o, l), n + 1, 4);
  const dataset = take((b, o, l) => new Uint16Array(b, o, l), pairs, 2);
  const distance = take((b, o, l) => new Uint8Array(b, o, l), pairs, 1);
  const has = new Uint8Array(n);
  for (let i = 0; i < n; i++) has[i] = ae.coverage[i] == null ? 0 : 1;
  return { points: n, lon, lat, offsets, dataset, distance, ids, maxDistance, has };
}

/** Distance limit of a reach, as the byte the pairs store. */
export function reachByte(nb: Neighbours, reachDistance: number): number {
  return Math.floor((reachDistance / nb.maxDistance) * 255 + 1e-6);
}

/** Which of the pairs' Datasets belong to a set (null: all of them). */
export function memberMask(nb: Neighbours, members: Set<number> | null): Uint8Array {
  const m = new Uint8Array(nb.ids.length);
  for (let i = 0; i < nb.ids.length; i++) m[i] = members === null || members.has(nb.ids[i]) ? 1 : 0;
  return m;
}

/** Per world point: 1 has an analogue in the set within reach, 0 has none, 2 no embedding. */
export function covered(nb: Neighbours, mask: Uint8Array, maxByte: number): Uint8Array {
  const out = new Uint8Array(nb.points);
  for (let i = 0; i < nb.points; i++) {
    if (!nb.has[i]) {
      out[i] = 2;
      continue;
    }
    for (let p = nb.offsets[i]; p < nb.offsets[i + 1]; p++) {
      if (nb.distance[p] > maxByte) break; // nearest first
      if (mask[nb.dataset[p]]) {
        out[i] = 1;
        break;
      }
    }
  }
  return out;
}

/** Share of world forest points (with an embedding) that are covered. */
export function coveredShare(cov: Uint8Array): number {
  let n = 0;
  let c = 0;
  for (const v of cov) {
    if (v === 2) continue;
    n++;
    c += v;
  }
  return n ? c / n : 0;
}

export interface Cell {
  key: string;
  west: number;
  south: number;
  deg: number;
  /** World forest points in the cell with an embedding. */
  n: number;
  /** Of them, with an analogue. */
  covered: number;
  points: number[];
}

/** World points binned into cells of `deg` degrees. */
export function cells(nb: Neighbours, cov: Uint8Array, deg: number): Cell[] {
  const out = new Map<string, Cell>();
  for (let i = 0; i < nb.points; i++) {
    if (cov[i] === 2) continue;
    const w = Math.floor(nb.lon[i] / deg) * deg;
    const s = Math.floor(nb.lat[i] / deg) * deg;
    const key = `${w},${s}`;
    let c = out.get(key);
    if (!c) out.set(key, (c = { key, west: w, south: s, deg, n: 0, covered: 0, points: [] }));
    c.n++;
    c.covered += cov[i];
    c.points.push(i);
  }
  return [...out.values()];
}

/** Datasets of the set within reach of any of the points, most often nearest first. */
export function analogues(nb: Neighbours, points: number[], mask: Uint8Array, maxByte: number): number[] {
  const score = new Map<number, number>();
  for (const i of points)
    for (let p = nb.offsets[i]; p < nb.offsets[i + 1]; p++) {
      if (nb.distance[p] > maxByte) break;
      const d = nb.dataset[p];
      if (mask[d]) score.set(d, (score.get(d) ?? 0) + 1);
    }
  return [...score.entries()].sort((a, b) => b[1] - a[1]).map(([d]) => nb.ids[d]);
}

/** "12°N–14°N, 74°W–76°W" for a cell. */
export function cellLabel(c: Cell): string {
  const ns = (v: number) => `${Math.abs(v)}°${v < 0 ? 'S' : 'N'}`;
  const ew = (v: number) => `${Math.abs(v)}°${v < 0 ? 'W' : 'E'}`;
  return `${ns(c.south)}–${ns(c.south + c.deg)}, ${ew(c.west)}–${ew(c.west + c.deg)}`;
}
