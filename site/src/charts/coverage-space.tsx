import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize, Minus, Plus } from 'lucide-react';
import { categories, colorOf, getDim, labelOf, REF, type Dim } from '@/lib/dims';
import { matches } from '@/lib/selection';
import { fmtCount, plural } from '@/lib/format';
import { analogues, type Neighbours } from '@/lib/coverage';
import type { AlphaEarthType, Dataset, WorldTable } from '@/lib/types';
import { useDark } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { useExplore } from '@/state/explore';
import { choice, ColorLegend, isSelect, litCategories, litOpacity, localPoint, MOD, Pulse, SelectionKey, spotlit, Tip, useWidth, type ChartProps, type Mark, type TipState } from './common';

/**
 * Pale (has an analogue) to dark ink (none), the same scale as the map's cells. Lightness only, no hue:
 * dots, their colours and the selection rings keep every hue to themselves. Flipped in dark mode.
 */
const RAMP = { light: [[203, 213, 225], [30, 41, 59]], dark: [[71, 85, 105], [241, 245, 249]] } as const;
const mixRgb = (t: number, dark: boolean) => {
  const [a, b] = RAMP[dark ? 'dark' : 'light'];
  return a.map((c, i) => Math.round(c + (b[i] - c) * t));
};
export const mix = (t: number, dark: boolean) => `rgb(${mixRgb(t, dark).join(',')})`;
/** mix() in 1% steps, for the canvas. */
const MIX = { light: Array.from({ length: 101 }, (_, i) => mix(i / 100, false)), dark: Array.from({ length: 101 }, (_, i) => mix(i / 100, true)) };

/** Screen size of a density bin; zooming in makes each bin hold less of the space, so detail appears. */
const BIN = 6;
const PANEL = 280;
const PAD = 8;
/** The dim that holds each Dataset's AlphaEarth type. */
const TYPE_DIM = `${REF}alphaearth_type`;

interface View {
  cx: number;
  cy: number;
  /** Data units per pixel. */
  u: number;
}
type Box = readonly [number, number, number, number];

interface Props extends ChartProps {
  world: WorldTable;
  nb: Neighbours;
  /** Per world point: 1 has an analogue, 0 none, 2 no embedding. */
  cov: Uint8Array;
  catalogMask: Uint8Array;
  maxByte: number;
  whose: string;
  color: Dim | null;
  height: number;
}

interface TypeStat {
  i: number;
  t: AlphaEarthType;
  n: number;
  gap: number;
  box: Box | null;
  /** Datasets of the Catalog of this type. */
  datasets: number;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
/** "03 · Boreal, N Asia · −2 °C · …" → number and name. */
const parts = (label: string) => {
  const [num, name] = label.split(' · ');
  return { num, name: name ?? label };
};
/** A CSS colour the canvas understands: `var(--x)` is read off the element. */
const resolve = (c: string, el: Element) => {
  const m = /^var\((--[\w-]+)\)$/.exec(c);
  return m ? getComputedStyle(el).getPropertyValue(m[1]).trim() || '#64748b' : c;
};
/** Ring colour of a type when it is picked. */
const typeMark = (marks: Mark[], label: string) => marks.find((m) => m.rule.type === 'cats' && m.rule.dim === TYPE_DIM && m.rule.values.includes(label))?.color;

/**
 * World forest in AlphaEarth space (a 2D UMAP of the embeddings), zoomable. Each small bin is shaded
 * like the map's cells: its colour is the share of its forest without an analogue (pale → dark),
 * its strength how much world forest it holds. Datasets are dots on top. Beside it, the AlphaEarth
 * types ranked by how much of them lacks an analogue; hovering one lights it up, clicking zooms to it,
 * ⌘-clicking picks its Datasets. Bins and dots are drawn on canvas so panning stays smooth.
 */
export function CoverageSpace({ world, nb, cov, catalogMask, maxByte, whose, color, height, datasets, sets, onChoose, onHover, marks = [], focus }: Props) {
  const ae = world.alphaearth!;
  const dark = useDark();
  const [ref, width] = useWidth<HTMLDivElement>();
  const side = width >= 760;
  const cw = side ? width - PANEL - 16 : width;
  const W = Math.max(0, cw - 2 * PAD);
  const H = height - 2 * PAD;
  const N = world.points;

  const binCanvas = useRef<HTMLCanvasElement>(null);
  const dotCanvas = useRef<HTMLCanvasElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [tip, setTip] = useState<TipState | null>(null);
  const [hoverType, setHoverType] = useState<number | null>(null);
  const [hoverDot, setHoverDot] = useState<number | null>(null);
  const [lasso, setLassoState] = useState<[number, number][] | null>(null);
  const lassoRef = useRef<[number, number][] | null>(null);
  const setLasso = (l: [number, number][] | null) => {
    lassoRef.current = l;
    setLassoState(l);
  };
  // A drag (pan or lasso) ends with a click: swallow it.
  const dragged = useRef(false);

  // --- World points as flat arrays, once.
  const types = useMemo(() => ae.types ?? [], [ae]);
  const { px, py, typeOf } = useMemo(() => {
    const px = new Float32Array(N);
    const py = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const p = ae.xy[i];
      px[i] = p ? p[0] : NaN;
      py[i] = p ? p[1] : NaN;
    }
    const typeOf = new Int16Array(N).fill(-1);
    const v = world.variables.find((x) => x.id === 'alphaearth_type');
    const codes = world.codes.alphaearth_type;
    if (v && codes) {
      const byLabel = new Map(types.map((t, i) => [t.label, i]));
      const map = v.order.map((l) => byLabel.get(l) ?? -1);
      for (let i = 0; i < N; i++) typeOf[i] = codes[i] >= 0 ? map[codes[i]] : -1;
    }
    return { px, py, typeOf };
  }, [ae, world, types, N]);
  const countryOf = useMemo(() => {
    const v = world.variables.find((x) => x.id === 'country');
    return { order: v?.order ?? [], codes: world.codes.country ?? [] };
  }, [world]);

  /** Per type: world points, of them without an analogue, and where in the space it mostly lies. */
  const typeStats = useMemo((): Omit<TypeStat, 'datasets'>[] => {
    const n = new Array(types.length).fill(0);
    const gap = new Array(types.length).fill(0);
    const xs: number[][] = types.map(() => []);
    const ys: number[][] = types.map(() => []);
    for (let i = 0; i < N; i++) {
      const t = typeOf[i];
      if (t < 0 || Number.isNaN(px[i]) || cov[i] === 2) continue;
      n[t]++;
      if (cov[i] === 0) gap[t]++;
      xs[t].push(px[i]);
      ys[t].push(py[i]);
    }
    const q = (a: number[], f: number) => a[Math.min(a.length - 1, Math.floor(a.length * f))];
    return types.map((t, i) => {
      const sx = xs[i].sort((a, b) => a - b);
      const sy = ys[i].sort((a, b) => a - b);
      return { i, t, n: n[i], gap: n[i] ? gap[i] / n[i] : 0, box: sx.length ? ([q(sx, 0.03), q(sy, 0.03), q(sx, 0.97), q(sy, 0.97)] as const) : null };
    });
  }, [types, typeOf, px, py, cov, N]);
  const typeCount = useMemo(() => {
    const dim = getDim(TYPE_DIM);
    const m = new Map<string, number>();
    for (const d of datasets) for (const k of dim.of(d)) m.set(k, (m.get(k) ?? 0) + 1);
    return m;
  }, [datasets]);
  const stats = useMemo(() => typeStats.map((s) => ({ ...s, datasets: typeCount.get(s.t.label) ?? 0 })), [typeStats, typeCount]);
  const ranked = useMemo(() => [...stats].filter((s) => s.n > 0).sort((a, b) => b.gap * b.t.world_share - a.gap * a.t.world_share), [stats]);

  // --- Extent and view.
  const pts = useMemo(() => datasets.filter((d) => d.values.alphaearth_x != null && d.values.alphaearth_y != null), [datasets]);
  const extent = useMemo((): Box => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x: number, y: number) => {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    };
    for (let i = 0; i < N; i++) if (!Number.isNaN(px[i])) add(px[i], py[i]);
    for (const d of pts) add(d.values.alphaearth_x!, d.values.alphaearth_y!);
    return [x0, y0, x1, y1];
  }, [px, py, N, pts]);
  const fit = (box: Box, pad = 1.04): View => ({
    cx: (box[0] + box[2]) / 2,
    cy: (box[1] + box[3]) / 2,
    u: Math.max((box[2] - box[0]) / Math.max(1, W), (box[3] - box[1]) / Math.max(1, H)) * pad,
  });
  const [view, setViewNow] = useState<View | null>(null);
  // Pans and wheel zooms come faster than frames: keep the last one and apply it once per frame.
  const pending = useRef<View | null>(null);
  const frame = useRef(0);
  const setView = (nv: View | null, now = false) => {
    if (now || nv === null) {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      pending.current = null;
      return setViewNow(nv);
    }
    pending.current = nv;
    if (!frame.current)
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        const p = pending.current;
        pending.current = null;
        setViewNow(p);
      });
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const home = useMemo(() => fit(extent), [extent, W, H]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = view ?? home;
  const zoom = home.u / v.u;
  const sx = (x: number) => PAD + W / 2 + (x - v.cx) / v.u;
  const sy = (y: number) => PAD + H / 2 - (y - v.cy) / v.u;
  /** Zoom by f around a screen point, from the latest view (pending or shown). */
  const zoomAt = (x: number, y: number, f: number, now = false) => {
    const b = pending.current ?? view ?? home;
    const dx = b.cx + (x - PAD - W / 2) * b.u;
    const dy = b.cy - (y - PAD - H / 2) * b.u;
    const u = Math.min(home.u * 1.5, Math.max(home.u / 200, b.u / f));
    setView({ u, cx: dx - (x - PAD - W / 2) * u, cy: dy + (y - PAD - H / 2) * u }, now);
  };
  const live = useRef({ zoomAt });
  live.current = { zoomAt };

  // --- Bins of the current view: which bin each world point falls in, and per bin its counts.
  const nx = Math.max(1, Math.ceil(W / BIN));
  const ny = Math.max(1, Math.ceil(H / BIN));
  const bins = useMemo(() => {
    const of = new Int32Array(N);
    const n = new Uint32Array(nx * ny);
    const gap = new Uint32Array(nx * ny);
    const ox = W / 2 - v.cx / v.u;
    const oy = H / 2 + v.cy / v.u;
    const k = 1 / v.u;
    let max = 1;
    for (let i = 0; i < N; i++) {
      const x = px[i];
      if (x !== x || cov[i] === 2) {
        of[i] = -1;
        continue;
      }
      const bx = Math.floor((x * k + ox) / BIN);
      const by = Math.floor((oy - py[i] * k) / BIN);
      if (bx < 0 || by < 0 || bx >= nx || by >= ny) {
        of[i] = -1;
        continue;
      }
      const b = by * nx + bx;
      of[i] = b;
      if (++n[b] > max) max = n[b];
      if (cov[i] === 0) gap[b]++;
    }
    return { of, n, gap, max };
  }, [v.cx, v.cy, v.u, W, H, nx, ny, px, py, cov, N]);
  const lit = useMemo(() => {
    if (hoverType === null) return null;
    const out = new Uint32Array(nx * ny);
    for (let i = 0; i < N; i++) if (bins.of[i] >= 0 && typeOf[i] === hoverType) out[bins.of[i]]++;
    return out;
  }, [bins, hoverType, typeOf, nx, ny, N]);

  const sizeCanvas = (cv: HTMLCanvasElement) => {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(cw * dpr);
    const h = Math.round(height * dpr);
    if (cv.width !== w) cv.width = w;
    if (cv.height !== h) cv.height = h;
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cw, height);
    return g;
  };

  useEffect(() => {
    const cv = binCanvas.current;
    if (!cv || W <= 0) return;
    const g = sizeCanvas(cv);
    const ramp = MIX[dark ? 'dark' : 'light'];
    const { n, gap, max } = bins;
    for (let b = 0; b < n.length; b++) {
      if (!n[b]) continue;
      g.globalAlpha = lit ? (lit[b] ? 0.35 + 0.65 * Math.sqrt(lit[b] / n[b]) : 0.06) : 0.18 + 0.82 * Math.sqrt(n[b] / max);
      g.fillStyle = ramp[Math.round((gap[b] / n[b]) * 100)];
      g.fillRect(PAD + (b % nx) * BIN, PAD + Math.floor(b / nx) * BIN, BIN - 0.5, BIN - 0.5);
    }
    g.globalAlpha = 1;
  }, [bins, lit, cw, height, W, nx, dark]); // eslint-disable-line react-hooks/exhaustive-deps

  // Wheel zoom; React's wheel listener is passive, so bind it natively.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      live.current.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0018));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [width]);

  // --- Datasets, drawn on their own canvas.
  const colorKeys = useMemo(() => (color ? categories(color, pts) : []), [color, pts]);
  // A small selection: bigger solid dots, each with a pulsing ring drawn in the SVG on top.
  const spot = spotlit(sets, pts);
  const dotStyle = useMemo(() => {
    const lit = litCategories(focus, color?.key);
    const picked = new Map<number, string>();
    for (const mk of marks) for (const d of pts) if (!picked.has(d.id) && matches(mk.rule, d)) picked.set(d.id, mk.color);
    const out = pts.map((d) => {
      const small = sets.find((s) => spot.has(s.selection.id) && s.members.has(d.id));
      const own = small ?? sets.find((s) => s.members.has(d.id));
      const k = color?.of(d)[0];
      const fill = own ? own.color : !color ? 'var(--base-mark)' : k === undefined ? '#cbd5e1' : colorOf(color, k, colorKeys.indexOf(k));
      const faded = sets.length > 0 && !own;
      const alpha = small ? 1 : litOpacity(lit, k, faded ? (spot.size ? 0.2 : 0.3) : 0.95);
      return { d, fill, own: !!own, faded: lit ? !(k !== undefined && lit.has(k)) : faded, alpha, ring: picked.get(d.id), pulse: small?.color };
    });
    // Faded first, then the rest, then selection members on top.
    const rank = (s: (typeof out)[number]) => (s.faded ? 0 : 1) + (s.own ? 1 : 0) + (s.pulse ? 1 : 0);
    return out.sort((a, b) => rank(a) - rank(b));
  }, [pts, sets, marks, color, colorKeys, focus, spot]);
  const r0 = Math.min(5, 2.8 * Math.max(1, Math.sqrt(zoom) * 0.7));
  const dotXY = useMemo(() => dotStyle.map(({ d }) => [sx(d.values.alphaearth_x!), sy(d.values.alphaearth_y!)] as const), [dotStyle, v.cx, v.cy, v.u, W, H]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const cv = dotCanvas.current;
    if (!cv || W <= 0) return;
    const g = sizeCanvas(cv);
    const bg = resolve('var(--background)', cv);
    const base = resolve('var(--base-mark)', cv);
    g.lineWidth = 0.8;
    g.strokeStyle = bg;
    for (let i = 0; i < dotStyle.length; i++) {
      const [x, y] = dotXY[i];
      if (x < -10 || y < -10 || x > cw + 10 || y > height + 10) continue;
      const s = dotStyle[i];
      const r = (s.pulse ? Math.max(6, r0 * 1.3) : s.own ? r0 * 1.3 : r0) + (i === hoverDot ? 1.5 : 0);
      g.globalAlpha = s.alpha;
      g.fillStyle = s.fill === 'var(--base-mark)' ? base : s.fill;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
      if (s.pulse) g.lineWidth = 1.5;
      g.stroke();
      if (s.pulse) g.lineWidth = 0.8;
      if (s.ring) {
        g.globalAlpha = 1;
        g.strokeStyle = s.ring;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(x, y, r + 3, 0, Math.PI * 2);
        g.stroke();
        g.strokeStyle = bg;
        g.lineWidth = 0.8;
      }
    }
    g.globalAlpha = 1;
  }, [dotXY, dotStyle, hoverDot, r0, cw, height, W, dark]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The Dataset dot under a screen point, if any (the topmost one). */
  const dotAt = (x: number, y: number): number | null => {
    const lim = (r0 + 2) ** 2;
    for (let i = dotXY.length - 1; i >= 0; i--) if ((dotXY[i][0] - x) ** 2 + (dotXY[i][1] - y) ** 2 <= lim) return i;
    return null;
  };
  const byId = useMemo(() => new Map(datasets.map((d) => [d.id, d])), [datasets]);

  // --- Type labels: biggest types first, skipping any that would overlap one already placed.
  const placed = useMemo(() => {
    const out: { s: TypeStat; x: number; y: number }[] = [];
    for (const s of [...stats].sort((a, b) => b.t.world_share - a.t.world_share)) {
      if (!s.t.center) continue;
      const x = sx(s.t.center[0]);
      const y = sy(s.t.center[1]);
      if (x < PAD || x > PAD + W || y < PAD || y > PAD + H) continue;
      if (s.i !== hoverType && out.some((o) => Math.abs(o.x - x) < 20 && Math.abs(o.y - y) < 14)) continue;
      out.push({ s, x, y });
    }
    return out;
  }, [stats, v.cx, v.cy, v.u, W, H, hoverType]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Plain click on a type zooms to it; ⌘-click picks (or unpicks) its Datasets. */
  const onTypeRef = useRef<(s: TypeStat, e: React.MouseEvent) => void>(() => {});
  onTypeRef.current = (s, e) => {
    if (isSelect(e)) {
      const dim = getDim(TYPE_DIM);
      const ids = datasets.filter((d) => dim.of(d).includes(s.t.label)).map((d) => d.id);
      const { num, name } = parts(s.t.label);
      onChoose(choice({ type: 'cats', dim: TYPE_DIM, values: [s.t.label] }, ids, `AlphaEarth type ${num} ${name}`, e));
    } else if (s.box) setView(fit(s.box, 1.25), true);
  };
  // Stable, so the memoised panel does not re-render on every pan.
  const onType = useMemo(() => (s: TypeStat, e: React.MouseEvent) => onTypeRef.current(s, e), []);

  // --- Pointer: drag pans, ⌘-drag lassos, hover reads the dot or the bin.
  const drag = useRef<{ x: number; y: number; v: View } | null>(null);
  const local = (e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const binPoints = (x: number, y: number): number[] => {
    const bx = Math.floor((x - PAD) / BIN);
    const by = Math.floor((y - PAD) / BIN);
    if (bx < 0 || by < 0 || bx >= nx || by >= ny) return [];
    const want = by * nx + bx;
    if (!bins.n[want]) return [];
    const out: number[] = [];
    for (let i = 0; i < N; i++) if (bins.of[i] === want) out.push(i);
    return out;
  };
  const top = (p: number[], key: (i: number) => string | null, k = 3) => {
    const m = new Map<string, number>();
    for (const i of p) {
      const s = key(i);
      if (s) m.set(s, (m.get(s) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map(([s, c]) => `${s} ${pct(c / p.length)}`);
  };
  const binTip = (p: number[]) => {
    const gaps = p.filter((i) => cov[i] === 0).length;
    const near = analogues(nb, p, catalogMask, maxByte);
    return (
      <>
        <div className="font-medium">
          {plural(p.length, 'world forest point')}: {pct(gaps / p.length)} without an analogue in {whose}
        </div>
        <div>Types: {top(p, (i) => (typeOf[i] >= 0 ? parts(types[typeOf[i]].label).num : null)).join('; ')}</div>
        <div>Where: {top(p, (i) => (countryOf.codes[i] >= 0 ? countryOf.order[countryOf.codes[i]] : null)).join('; ')}</div>
        <div className="text-muted-foreground">
          {near.length
            ? `Closest in the Catalog: ${near
                .slice(0, 3)
                .map((id) => `#${id}${byId.get(id)?.collection ? ` ${byId.get(id)!.collection}` : ''}`)
                .join('; ')}${near.length > 3 ? ` and ${near.length - 3} more` : ''}. Click to see them; ${MOD}-click picks them.`
            : 'No Dataset of the Catalog within reach.'}
        </div>
      </>
    );
  };
  const anySelection = useExplore().evaluated.some((e) => e.members.size > 0);
  const dotTip = (d: Dataset) => {
    const own = sets.filter((s) => s.members.has(d.id));
    const t = getDim(TYPE_DIM).of(d)[0];
    return (
      <>
        <div className="font-medium">
          #{d.id} {d.collection ?? d.title}
        </div>
        {color && <div>{labelOf(color, color.of(d)[0] ?? '–')}</div>}
        {t && <div>AlphaEarth type {t}</div>}
        {own.map((s) => (
          <div key={s.selection.id} style={{ color: s.color }}>
            In selection {s.selection.id}
          </div>
        ))}
        <div className="text-muted-foreground">Click to see it; {MOD}-click to pick it; {MOD}-drag to lasso many.</div>
      </>
    );
  };

  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || (e.target as Element).tagName !== 'svg') return;
    dragged.current = false;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // No live pointer to capture.
    }
    const p = local(e);
    if (isSelect(e)) setLasso([[p.x, p.y]]);
    else drag.current = { ...p, v };
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const p = local(e);
    const l = lassoRef.current;
    if (l) {
      const [lx, ly] = l[l.length - 1];
      if (Math.hypot(p.x - lx, p.y - ly) >= 3) setLasso([...l, [p.x, p.y]]);
      return;
    }
    const d = drag.current;
    if (d) {
      if (!dragged.current && Math.hypot(p.x - d.x, p.y - d.y) < 3) return;
      if (!dragged.current) {
        setTip(null);
        setHoverDot(null);
      }
      dragged.current = true;
      setView({ ...d.v, cx: d.v.cx - (p.x - d.x) * d.v.u, cy: d.v.cy + (p.y - d.y) * d.v.u });
      return;
    }
    if ((e.target as Element).tagName !== 'svg') return; // a type label has its own tip
    const di = dotAt(p.x, p.y);
    setHoverDot(di);
    if (di !== null) return setTip({ ...localPoint(e, ref.current), content: dotTip(dotStyle[di].d) });
    const bp = binPoints(p.x, p.y);
    setTip(bp.length ? { ...localPoint(e, ref.current), content: binTip(bp) } : null);
  };
  const onUp = (e: React.PointerEvent<SVGSVGElement>) => {
    drag.current = null;
    const l = lassoRef.current;
    if (!l) return;
    setLasso(null);
    const xs = l.map((q) => q[0]);
    const ys = l.map((q) => q[1]);
    if (Math.max(...xs) - Math.min(...xs) < 4 && Math.max(...ys) - Math.min(...ys) < 4) return;
    dragged.current = true;
    const ids = dotStyle.filter((_, i) => inside(dotXY[i][0], dotXY[i][1], l)).map((s) => s.d.id);
    if (ids.length) onChoose({ ...choice({ type: 'ids', ids }, ids, plural(ids.length, 'Dataset'), e), select: true });
  };
  const onClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (dragged.current || (e.target as Element).tagName !== 'svg') return;
    const p = local(e);
    const di = dotAt(p.x, p.y);
    if (di !== null) {
      const d = dotStyle[di].d;
      return onChoose(choice({ type: 'ids', ids: [d.id] }, [d.id], d.title ?? `Dataset ${d.id}`, e));
    }
    const bp = binPoints(p.x, p.y);
    if (!bp.length) return;
    const ids = analogues(nb, bp, catalogMask, maxByte);
    onChoose(choice({ type: 'ids', ids }, ids, 'Closest Datasets to this patch of AlphaEarth space', e));
  };

  return (
    <div ref={ref} className="relative select-none" onMouseLeave={() => setTip(null)}>
      {(color || anySelection) && (
        <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {color && <ColorLegend color={color} keys={colorKeys} datasets={pts} marks={marks} focus={focus} onChoose={onChoose} onHover={onHover} />}
          <SelectionKey dots={spot} />
        </div>
      )}
      <div className={cn('flex gap-4', !side && 'flex-col')}>
        <div className="relative shrink-0 overflow-hidden rounded-md border" style={{ width: cw, height }}>
          <canvas ref={binCanvas} className="pointer-events-none absolute inset-0" style={{ width: cw, height }} />
          <canvas ref={dotCanvas} className="pointer-events-none absolute inset-0" style={{ width: cw, height }} />
          {width > 0 && (
            <svg
              ref={svgRef}
              width={cw}
              height={height}
              role="img"
              aria-label="World forest and Datasets in AlphaEarth space"
              className={cn('absolute inset-0 touch-none', lasso ? 'cursor-crosshair' : hoverDot !== null ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing')}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={() => {
                drag.current = null;
                setLasso(null);
              }}
              onPointerLeave={() => setHoverDot(null)}
              onClick={onClick}
              onDoubleClick={(e) => {
                if ((e.target as Element).tagName !== 'svg') return;
                const p = local(e);
                zoomAt(p.x, p.y, e.shiftKey ? 0.5 : 2, true);
              }}
            >
              {placed.map(({ s, x, y }) => {
                const ring = typeMark(marks, s.t.label);
                return (
                  <text
                    key={s.i}
                    x={x}
                    y={y}
                    dy="0.35em"
                    textAnchor="middle"
                    className={cn('cursor-pointer font-semibold', s.i === hoverType || ring ? 'text-[13px]' : 'text-[10px]', !ring && 'fill-foreground')}
                    fill={ring}
                    style={{ paintOrder: 'stroke', stroke: 'var(--background)', strokeWidth: 3 }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseEnter={() => setHoverType(s.i)}
                    onMouseMove={(e) => setTip({ ...localPoint(e, ref.current), content: <TypeTip t={s.t} gap={s.gap} whose={whose} datasets={s.datasets} /> })}
                    onMouseLeave={() => {
                      setHoverType(null);
                      setTip(null);
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onType(s, e);
                    }}
                  >
                    {parts(s.t.label).num}
                  </text>
                );
              })}
              {spot.size > 0 &&
                dotStyle.map((st, i) =>
                  st.pulse && dotXY[i][0] >= 0 && dotXY[i][1] >= 0 && dotXY[i][0] <= cw && dotXY[i][1] <= height ? (
                    <Pulse key={st.d.id} cx={dotXY[i][0]} cy={dotXY[i][1]} r={Math.max(6, r0 * 1.3)} color={st.pulse} />
                  ) : null,
                )}
              {lasso && lasso.length > 1 && (
                <polygon points={lasso.map((p) => p.join(',')).join(' ')} fill="currentColor" fillOpacity={0.06} stroke="currentColor" strokeDasharray="3 2" className="text-foreground" pointerEvents="none" />
              )}
            </svg>
          )}
          <div className="absolute top-2 left-2 z-10 flex flex-col gap-1 rounded-md border bg-background/90 p-1 shadow-sm">
            <ZoomButton label="Zoom in" onClick={() => zoomAt(PAD + W / 2, PAD + H / 2, 2, true)}>
              <Plus className="size-4" />
            </ZoomButton>
            <ZoomButton label="Zoom out" onClick={() => zoomAt(PAD + W / 2, PAD + H / 2, 0.5, true)}>
              <Minus className="size-4" />
            </ZoomButton>
            <ZoomButton label="Whole space" onClick={() => setView(null)}>
              <Maximize className="size-4" />
            </ZoomButton>
          </div>
          <div className="pointer-events-none absolute right-2 bottom-1.5 text-[10px] text-muted-foreground tabular-nums">Zoom {zoom < 10 ? zoom.toFixed(1) : Math.round(zoom)}×</div>
        </div>
        <TypePanel ranked={ranked} whose={whose} height={side ? height : 260} hover={hoverType} marks={marks} dark={dark} onHover={setHoverType} onType={onType} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-2">
          <span>World forest ({fmtCount(N)} points):</span>
          <span>has an analogue</span>
          <span className="inline-block h-2.5 w-28 rounded-sm" style={{ background: `linear-gradient(to right, ${mix(0, dark)}, ${mix(1, dark)})` }} />
          <span>none in {whose}</span>
          <span>· fainter = less forest</span>
        </span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Near points look alike from space; the axes have no units. Scroll or double-click to zoom, drag to move. Hover a patch for its types and countries, click it for the closest Datasets. Numbers are AlphaEarth types: click to zoom, {MOD}-click to pick their Datasets. {MOD}-drag to lasso Datasets.
      </p>
      <Tip tip={tip} />
    </div>
  );
}

const TypePanel = memo(function TypePanel({
  ranked,
  whose,
  height,
  hover,
  marks,
  dark,
  onHover,
  onType,
}: {
  ranked: TypeStat[];
  whose: string;
  height: number;
  hover: number | null;
  marks: Mark[];
  dark: boolean;
  onHover: (i: number | null) => void;
  onType: (s: TypeStat, e: React.MouseEvent) => void;
}) {
  const maxShare = Math.max(...ranked.map((s) => s.t.world_share), 0.001);
  return (
    <div className="flex min-w-0 flex-1 flex-col" style={{ height }}>
      <div className="mb-1 text-xs font-medium">AlphaEarth types, most uncovered forest first</div>
      <div className="mb-1.5 text-[11px] text-muted-foreground">
        Bar: share of world forest; its solid part has no analogue in {whose}. Hover to light it up, click to zoom, {MOD}-click to pick its Datasets.
      </div>
      <ul className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto pr-1" onMouseLeave={() => onHover(null)}>
        {ranked.map((s) => {
          const { num, name } = parts(s.t.label);
          const w = (s.t.world_share / maxShare) * 100;
          const ring = typeMark(marks, s.t.label);
          return (
            <li key={s.i} className="p-0.5">
              <button
                type="button"
                className={cn('w-full rounded px-1.5 py-1 text-left text-[11px] hover:bg-muted', hover === s.i && 'bg-muted')}
                style={ring ? { boxShadow: `0 0 0 2px ${ring}` } : undefined}
                onMouseEnter={() => onHover(s.i)}
                onClick={(e) => onType(s, e)}
                title={s.t.label}
              >
                <div className="flex items-baseline gap-1.5">
                  <span className="w-5 shrink-0 font-semibold tabular-nums">{num}</span>
                  <span className="truncate">{name}</span>
                  <span className="ml-auto shrink-0 tabular-nums text-muted-foreground" title="Datasets of this type · share of its forest without an analogue">
                    {s.datasets} DS · {pct(s.gap)} gap
                  </span>
                </div>
                <div className="mt-0.5 pl-6.5">
                  <div className="h-1.5 rounded-sm" style={{ width: `${w}%`, background: `linear-gradient(to right, ${mix(1, dark)} ${s.gap * 100}%, ${mix(0, dark)} ${s.gap * 100}%)` }} />
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
});

/** What a k-means type is, read off the reference maps at its world forest points. */
export function TypeTip({ t, gap, whose, datasets }: { t: AlphaEarthType; gap?: number; whose?: string; datasets?: number }) {
  const m = t.medians;
  const list = (xs: [string, number][]) => xs.filter(([, v]) => v >= 0.01).map(([k, v]) => `${k} ${pct(v)}`).join('; ');
  const med = [
    m.temp_mean_c != null && `${m.temp_mean_c.toFixed(1)} °C`,
    m.precip_mm != null && `${Math.round(m.precip_mm)} mm/yr`,
    m.canopy_height != null && `canopy ${Math.round(m.canopy_height)} m`,
    m.tree_cover != null && `tree cover ${Math.round(m.tree_cover)}%`,
    m.elevation_m != null && `${Math.round(m.elevation_m)} m a.s.l.`,
  ].filter(Boolean);
  return (
    <>
      <div className="font-medium">AlphaEarth type {t.label}</div>
      <div>
        {pct(t.world_share)} of world forest{gap != null && whose ? `; ${pct(gap)} of it without an analogue in ${whose}` : ''}
      </div>
      {datasets != null && <div>{datasets ? plural(datasets, 'Dataset') : 'No Dataset'} of the Catalog of this type</div>}
      <div>Median: {med.join(', ')}</div>
      {t.biomes.length > 0 && <div>Biomes: {list(t.biomes)}</div>}
      {t.regions.length > 0 && <div>Regions: {list(t.regions)}</div>}
      {t.countries.length > 0 && <div>Countries: {list(t.countries)}</div>}
      <div className="text-muted-foreground">Click to zoom to it; {MOD}-click to pick its Datasets.</div>
    </>
  );
}

function ZoomButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button aria-label={label} title={label} onClick={onClick} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
      {children}
    </button>
  );
}

/** Is (x, y) inside the polygon? Even-odd ray casting. */
function inside(x: number, y: number, poly: [number, number][]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
