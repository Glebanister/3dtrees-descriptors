import { useEffect, useMemo, useRef, useState } from 'react';
import { geoEqualEarth, geoGraticule10, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import land110 from 'world-atlas/land-110m.json';
import { Hand, Maximize, Minus, Plus, SquareDashedMousePointer } from 'lucide-react';
import type { Dataset } from '@/lib/types';
import { fmtCount } from '@/lib/format';
import { LOCATION_LABEL, PLATFORM_COLOR, PLATFORM_LABEL, SELECTED_COLOR } from '@/lib/meaning';
import { cn } from '@/lib/utils';
import { useExplore } from '@/state/explore';
import { localPoint, Tip, useWidth, type TipState } from './common';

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

/**
 * Located Datasets on a world map, coloured by platform; approximate locations are hollow.
 * Scroll or use the buttons to zoom, drag to pan; in select mode (or with shift) drag a box to select.
 */
export function WorldMap({ datasets }: { datasets: Dataset[] }) {
  const { selected, selectBlock, setSelection, openCard } = useExplore();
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
        .sort((a, b) => Number(selected.has(a.d.id)) - Number(selected.has(b.d.id))),
    [datasets, projection, selected],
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

  const toScreen = (p: [number, number]) => [p[0] * view.k + view.x, p[1] * view.k + view.y];

  const finishBox = (e: React.MouseEvent) => {
    if (!box) return;
    const [xa, xb] = [Math.min(box.x0, box.x1), Math.max(box.x0, box.x1)];
    const [ya, yb] = [Math.min(box.y0, box.y1), Math.max(box.y0, box.y1)];
    setBox(null);
    if (xb - xa < 4 && yb - ya < 4) return;
    const ids = points
      .filter(({ p }) => {
        const [sx, sy] = toScreen(p);
        return sx >= xa && sx <= xb && sy >= ya && sy <= yb;
      })
      .map(({ d }) => d.id);
    if (ids.length) selectBlock(ids, e.metaKey || e.ctrlKey ? 'add' : 'replace');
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
        <MapButton label="Drag to select an area (or hold shift)" active={mode === 'select'} onClick={() => setMode('select')}>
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
            if (mode === 'select' || e.shiftKey) setBox({ x0: x, y0: y, x1: x, y1: y });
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
              const sel = selected.has(d.id);
              const approx = d.location_tier !== 'crs_verified_core';
              const c = PLATFORM_COLOR[d.platform] ?? '#999';
              return (
                <circle
                  key={d.id}
                  cx={p[0]}
                  cy={p[1]}
                  r={r(sel ? 4.5 : 3.2)}
                  fill={approx ? 'transparent' : c}
                  fillOpacity={selected.size && !sel ? 0.25 : 0.8}
                  stroke={sel ? SELECTED_COLOR : c}
                  strokeWidth={sel ? 2 : approx ? 1.3 : 0.5}
                  strokeOpacity={selected.size && !sel ? 0.35 : 1}
                  vectorEffect="non-scaling-stroke"
                  className="cursor-pointer"
                  onMouseDown={(e) => mode === 'pan' && !e.shiftKey && e.stopPropagation()}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey) setSelection([d.id], 'toggle');
                    else openCard(d.id);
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
                          <div className="text-muted-foreground">Click for the card, cmd-click to add to the selection.</div>
                        </>
                      ),
                    })
                  }
                />
              );
            })}
          </g>
          {box && (
            <rect
              x={Math.min(box.x0, box.x1)}
              y={Math.min(box.y0, box.y1)}
              width={Math.abs(box.x1 - box.x0)}
              height={Math.abs(box.y1 - box.y0)}
              fill={SELECTED_COLOR}
              fillOpacity={0.08}
              stroke={SELECTED_COLOR}
              strokeDasharray="4 3"
            />
          )}
        </svg>
      )}
      <Tip tip={tip} />
      <p className="mt-1 text-xs text-muted-foreground">
        {fmtCount(points.length)} located Datasets. Scroll to zoom, drag to move; shift-drag or the box tool selects an area.
        Zoom {view.k.toFixed(1)}×.
      </p>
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
