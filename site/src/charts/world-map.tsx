import { useEffect, useMemo, useRef, useState } from 'react';
import { geoEqualEarth, geoGraticule10, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import land110 from 'world-atlas/land-110m.json';
import { Hand, Maximize, Minus, Plus, SquareDashedMousePointer } from 'lucide-react';
import type { Dataset } from '@/lib/types';
import { categories, colorOf, labelOf, type Dim } from '@/lib/dims';
import { fmtCount } from '@/lib/format';
import { LOCATION_LABEL, PLATFORM_LABEL } from '@/lib/meaning';
import { cn } from '@/lib/utils';
import { useExplore } from '@/state/explore';
import { choice, localPoint, Tip, useWidth, type ChartProps, type TipState, MOD } from './common';

const topo = land110 as unknown as Topology<{ land: GeometryCollection }>;
const land = feature(topo, topo.objects.land);
const graticule = geoGraticule10();
const MIN_K = 1;
const MAX_K = 40;

type Mode = 'pan' | 'select';
interface View {
  k: number;
  x: number;
  y: number;
}

const GREY = '#9ca3af';

/**
 * Located Datasets on a world map, coloured by `color`; selected Datasets get a ring in
 * their selection's colour, the rest fade. Approximate locations are hollow. Scroll or use the buttons to
 * zoom, drag to pan; a click opens a Dataset's card. ⌘-drag (or select mode) picks an area, ⌘-click a Dataset.
 */
export function WorldMap({ datasets, sets, onChoose, marks = [], color }: ChartProps & { color: Dim }) {
  const { openCard } = useExplore();
  const colorKeys = useMemo(() => categories(color, datasets), [color, datasets]);
  const fill = (d: Dataset): string => {
    const k = color.of(d)[0];
    return k === undefined ? GREY : colorOf(color, k, colorKeys.indexOf(k));
  };
  const inSet = (d: Dataset) => sets.some((x) => x.members.has(d.id));
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const [mode, setMode] = useState<Mode>('pan');
  const [view, setView] = useState<View>({ k: 1, x: 0, y: 0 });
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const pan = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const height = Math.round(width * 0.5);

  const projection = useMemo(
    () => geoEqualEarth().fitExtent([[4, 4], [Math.max(10, width - 4), Math.max(10, height - 4)]], { type: 'Sphere' }),
    [width, height],
  );
  const path = useMemo(() => geoPath(projection), [projection]);
  const points = useMemo(
    () =>
      datasets
        .filter((d) => d.lon !== null && d.lat !== null)
        .map((d) => ({ d, p: projection([d.lon!, d.lat!]) }))
        .filter((x): x is { d: Dataset; p: [number, number] } => !!x.p)
        .sort((a, b) => Number(inSet(a.d)) - Number(inSet(b.d))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [datasets, projection, sets],
  );

  /** Keep the map covering the frame. */
  const clamp = (v: View): View => {
    const k = Math.min(MAX_K, Math.max(MIN_K, v.k));
    return { k, x: Math.min(0, Math.max(width - width * k, v.x)), y: Math.min(0, Math.max(height - height * k, v.y)) };
  };
  const zoomAt = (factor: number, cx = width / 2, cy = height / 2) =>
    setView((v) => {
      const k = Math.min(MAX_K, Math.max(MIN_K, v.k * factor));
      const f = k / v.k;
      return clamp({ k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f });
    });

  // A native, non-passive wheel listener, so zooming does not also scroll the page.
  const svgRef = useRef<SVGSVGElement>(null);
  const zoomRef = useRef(zoomAt);
  zoomRef.current = zoomAt;
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomRef.current(e.deltaY < 0 ? 1.25 : 0.8, e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [width]);

  const finishBox = (e: React.MouseEvent) => {
    if (!box) return;
    const [xa, xb] = [Math.min(box.x0, box.x1), Math.max(box.x0, box.x1)];
    const [ya, yb] = [Math.min(box.y0, box.y1), Math.max(box.y0, box.y1)];
    setBox(null);
    if (xb - xa < 4 && yb - ya < 4) {
      // A ⌘-click, not a drag: inside a picked area it takes that area out.
      const ll = projection.invert?.([(box.x1 - view.x) / view.k, (box.y1 - view.y) / view.k]);
      if (!ll || !(e.metaKey || e.ctrlKey)) return;
      const [lon, lat] = ll;
      const inPicked = marks.some((mk) => mk.rule.type === 'box' && mk.rule.boxes.some(([w, so, ea, n]) => lon >= w && lon <= ea && lat >= so && lat <= n));
      if (inPicked) onChoose({ ...choice({ type: 'box', boxes: [[lon, lat, lon, lat]] }, [], 'Map area', e), select: true });
      return;
    }
    // The box in lon/lat: sample its edge back through the projection.
    const lons: number[] = [];
    const lats: number[] = [];
    for (let i = 0; i <= 8; i++) {
      for (const [sx, sy] of [
        [xa + ((xb - xa) * i) / 8, ya],
        [xa + ((xb - xa) * i) / 8, yb],
        [xa, ya + ((yb - ya) * i) / 8],
        [xb, ya + ((yb - ya) * i) / 8],
      ]) {
        const ll = projection.invert?.([(sx - view.x) / view.k, (sy - view.y) / view.k]);
        if (ll && Number.isFinite(ll[0]) && Number.isFinite(ll[1])) {
          lons.push(ll[0]);
          lats.push(ll[1]);
        }
      }
    }
    if (!lons.length) return;
    const r1 = (v: number) => Math.round(v * 100) / 100;
    const b: [number, number, number, number] = [r1(Math.min(...lons)), r1(Math.min(...lats)), r1(Math.max(...lons)), r1(Math.max(...lats))];
    const ids = datasets.filter((d) => d.lon != null && d.lat != null && d.lon >= b[0] && d.lon <= b[2] && d.lat >= b[1] && d.lat <= b[3]).map((d) => d.id);
    // Drawing a box is itself a pick.
    onChoose({ ...choice({ type: 'box', boxes: [b] }, ids, 'Map area', e), select: true });
  };

  const r = (base: number) => base / Math.sqrt(view.k);

  return (
    <div
      ref={ref}
      className="relative select-none"
      onMouseLeave={() => {
        setTip(null);
        setBox(null);
        pan.current = null;
      }}
    >
      <div className="absolute top-2 left-2 z-10 flex flex-col gap-1 rounded-md border bg-background/90 p-1 shadow-sm">
        <MapButton label="Zoom in" onClick={() => zoomAt(2)}>
          <Plus className="size-4" />
        </MapButton>
        <MapButton label="Zoom out" onClick={() => zoomAt(0.5)}>
          <Minus className="size-4" />
        </MapButton>
        <MapButton label="Whole world" onClick={() => setView({ k: 1, x: 0, y: 0 })}>
          <Maximize className="size-4" />
        </MapButton>
        <div className="my-0.5 border-t" />
        <MapButton label="Drag to move the map" active={mode === 'pan'} onClick={() => setMode('pan')}>
          <Hand className="size-4" />
        </MapButton>
        <MapButton label={`Drag to pick an area (or hold ${MOD})`} active={mode === 'select'} onClick={() => setMode('select')}>
          <SquareDashedMousePointer className="size-4" />
        </MapButton>
      </div>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label="World map of Dataset locations"
          className={cn('rounded-md', mode === 'select' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing')}
          ref={svgRef}
          onMouseDown={(e) => {
            const { x, y } = localPoint(e, ref.current);
            if (mode === 'select' || e.shiftKey || e.metaKey || e.ctrlKey) setBox({ x0: x, y0: y, x1: x, y1: y });
            else pan.current = { x, y, vx: view.x, vy: view.y };
          }}
          onMouseMove={(e) => {
            const { x, y } = localPoint(e, ref.current);
            if (box) setBox({ ...box, x1: x, y1: y });
            else if (pan.current) {
              const p = pan.current;
              setView((v) => clamp({ ...v, x: p.vx + x - p.x, y: p.vy + y - p.y }));
            }
          }}
          onMouseUp={(e) => {
            pan.current = null;
            finishBox(e);
          }}
        >
          <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
            <path d={path({ type: 'Sphere' }) ?? ''} className="fill-muted/40 stroke-border" vectorEffect="non-scaling-stroke" />
            <path d={path(graticule) ?? ''} className="fill-none stroke-border/60" strokeWidth={0.5} vectorEffect="non-scaling-stroke" />
            <path d={path(land) ?? ''} className="fill-muted stroke-muted-foreground/30" strokeWidth={0.5} vectorEffect="non-scaling-stroke" />
            {points.map(({ d, p }) => {
              const set = sets.find((x) => x.members.has(d.id));
              const approx = d.location_tier !== 'crs_verified_core';
              const c = fill(d);
              const dim = sets.length > 0 && !set;
              return (
                <circle
                  key={d.id}
                  cx={p[0]}
                  cy={p[1]}
                  r={r(set ? 4.2 : 3.2)}
                  fill={approx ? 'transparent' : c}
                  fillOpacity={dim ? 0.25 : 0.9}
                  stroke={set ? set.color : c}
                  strokeWidth={set ? 2.2 : approx ? 1.3 : 0.5}
                  strokeOpacity={dim ? 0.35 : 1}
                  vectorEffect="non-scaling-stroke"
                  className="cursor-pointer"
                  onMouseDown={(e) => ((mode === 'pan' && !e.shiftKey) || e.metaKey || e.ctrlKey) && e.stopPropagation()}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey) onChoose(choice({ type: 'ids', ids: [d.id] }, [d.id], `#${d.id}`, e));
                    else openCard(d.id, { x: e.clientX + 8, y: e.clientY + 8 });
                  }}
                  onMouseMove={(e) =>
                    !box &&
                    setTip({
                      ...localPoint(e, ref.current),
                      content: (
                        <>
                          <div className="font-medium">
                            #{d.id} {d.collection ?? d.title}
                          </div>
                          <div className="text-muted-foreground">
                            {PLATFORM_LABEL[d.platform] ?? d.platform} · {d.acquisition_date?.slice(0, 4) ?? 'year ?'} ·{' '}
                            {LOCATION_LABEL[d.location_tier]} location
                          </div>
                          {sets
                            .filter((x) => x.members.has(d.id))
                            .map((x) => (
                              <div key={x.selection.id} style={{ color: x.color }}>
                                In selection {x.selection.id}
                              </div>
                            ))}
                          <div className="text-muted-foreground">{`Click for the card; ${MOD}-click picks it, or takes it out.`}</div>
                        </>
                      ),
                    })
                  }
                />
              );
            })}
            {marks.flatMap((mk, mi) =>
              mk.rule.type === 'box'
                ? mk.rule.boxes.map(([w, so, e, n], bi) => {
                    // The lon/lat box, traced along its edges through the projection.
                    const ring: [number, number][] = [];
                    for (let i = 0; i <= 16; i++) ring.push([w + ((e - w) * i) / 16, n]);
                    for (let i = 0; i <= 16; i++) ring.push([e, n - ((n - so) * i) / 16]);
                    for (let i = 0; i <= 16; i++) ring.push([e - ((e - w) * i) / 16, so]);
                    for (let i = 0; i <= 16; i++) ring.push([w, so + ((n - so) * i) / 16]);
                    const pts = ring.map((p) => projection(p)).filter((p): p is [number, number] => !!p);
                    return (
                      <g key={`${mi}-${bi}`}>
                        <polygon
                          points={pts.map((p) => p.join(',')).join(' ')}
                          fill={mk.color}
                          fillOpacity={0.06}
                          stroke={mk.color}
                          strokeWidth={2}
                          vectorEffect="non-scaling-stroke"
                          pointerEvents="none"
                        />
                        {/* A wide invisible edge: clicking it takes the area out of the pick. */}
                        <polygon
                          points={pts.map((p) => p.join(',')).join(' ')}
                          fill="none"
                          stroke="transparent"
                          strokeWidth={12}
                          vectorEffect="non-scaling-stroke"
                          pointerEvents="stroke"
                          className="cursor-pointer"
                          onMouseDown={(ev) => ev.stopPropagation()}
                          onClick={(ev) => onChoose(choice({ type: 'box', boxes: [[w, so, e, n]] }, datasets.filter((d) => d.lon != null && d.lat != null && d.lon >= w && d.lon <= e && d.lat >= so && d.lat <= n).map((d) => d.id), 'Map area', ev))}
                        >
                          <title>{`Click the edge to see this area's Datasets; ${MOD}-click to take it out`}</title>
                        </polygon>
                      </g>
                    );
                  })
                : [],
            )}
          </g>
          {box && (
            <rect
              x={Math.min(box.x0, box.x1)}
              y={Math.min(box.y0, box.y1)}
              width={Math.abs(box.x1 - box.x0)}
              height={Math.abs(box.y1 - box.y0)}
              fill="var(--foreground)"
              fillOpacity={0.06}
              stroke="var(--foreground)"
              strokeDasharray="4 3"
            />
          )}
        </svg>
      )}
      <Tip tip={tip} />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {colorKeys.map((k, i) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <span className="inline-block size-2.5 rounded-full" style={{ background: colorOf(color, k, i) }} />
              {labelOf(color, k)}
            </span>
          ))}
          {sets.map((x) => (
            <span key={x.selection.id} className="inline-flex items-center gap-1.5">
              <span className="inline-block size-3 rounded-full border-[2.5px]" style={{ borderColor: x.color }} />
              Selection {x.selection.id}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block size-2.5 rounded-full border-[1.5px] border-muted-foreground" />
            Approximate location
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          {fmtCount(points.length)} located. Scroll to zoom, drag to move, {MOD}-drag to pick an area. Zoom {view.k.toFixed(1)}×.
        </p>
      </div>
    </div>
  );
}

function MapButton({ label, onClick, active, children }: { label: string; onClick: () => void; active?: boolean; children: React.ReactNode }) {
  return (
    <button
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn('rounded p-1 hover:bg-muted', active && 'bg-muted text-foreground', !active && 'text-muted-foreground')}
    >
      {children}
    </button>
  );
}
