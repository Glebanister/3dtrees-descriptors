import { useMemo, useRef, useState } from 'react';
import { geoEqualEarth, geoGraticule10, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import land110 from 'world-atlas/land-110m.json';
import type { Dataset } from '@/lib/types';
import { fmtCount } from '@/lib/format';
import { LOCATION_LABEL, PLATFORM_COLOR, PLATFORM_LABEL, SELECTED_COLOR } from '@/lib/meaning';
import { useExplore } from '@/state/explore';
import { localPoint, selectMode, Tip, useWidth, type TipState } from './common';

const topo = land110 as unknown as Topology<{ land: GeometryCollection }>;
const land = feature(topo, topo.objects.land);
const graticule = geoGraticule10();

/**
 * Located Datasets on a world map, coloured by platform. Approximate locations are hollow.
 * Click a point for its Dataset card; drag a box to select.
 */
export function WorldMap({ datasets }: { datasets: Dataset[] }) {
  const { selected, setSelection, openCard } = useExplore();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const dragged = useRef(false);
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
        // Selected on top, then verified over approximate.
        .sort((a, b) => Number(selected.has(a.d.id)) - Number(selected.has(b.d.id))),
    [datasets, projection, selected],
  );

  const finishBox = (e: React.MouseEvent) => {
    if (!box) return;
    const [xa, xb] = [Math.min(box.x0, box.x1), Math.max(box.x0, box.x1)];
    const [ya, yb] = [Math.min(box.y0, box.y1), Math.max(box.y0, box.y1)];
    setBox(null);
    if (xb - xa < 4 && yb - ya < 4) return;
    dragged.current = true;
    const ids = points.filter(({ p }) => p[0] >= xa && p[0] <= xb && p[1] >= ya && p[1] <= yb).map(({ d }) => d.id);
    setSelection(ids, selectMode(e));
  };

  return (
    <div
      ref={ref}
      className="relative select-none"
      onMouseLeave={() => {
        setTip(null);
        setBox(null);
      }}
    >
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label="World map of Dataset locations"
          className="cursor-crosshair"
          onMouseDown={(e) => {
            const { x, y } = localPoint(e, ref.current);
            dragged.current = false;
            setBox({ x0: x, y0: y, x1: x, y1: y });
          }}
          onMouseMove={(e) => {
            if (!box) return;
            const { x, y } = localPoint(e, ref.current);
            setBox({ ...box, x1: x, y1: y });
          }}
          onMouseUp={finishBox}
        >
          <path d={path({ type: 'Sphere' }) ?? ''} className="fill-muted/40 stroke-border" />
          <path d={path(graticule) ?? ''} className="fill-none stroke-border/60" strokeWidth={0.5} />
          <path d={path(land) ?? ''} className="fill-muted stroke-muted-foreground/30" strokeWidth={0.5} />
          {points.map(({ d, p }) => {
            const sel = selected.has(d.id);
            const approx = d.location_tier !== 'crs_verified_core';
            const c = PLATFORM_COLOR[d.platform] ?? '#999';
            return (
              <circle
                key={d.id}
                cx={p[0]}
                cy={p[1]}
                r={sel ? 4.5 : 3.2}
                fill={approx ? 'transparent' : c}
                fillOpacity={selected.size && !sel ? 0.25 : 0.8}
                stroke={sel ? SELECTED_COLOR : c}
                strokeWidth={sel ? 2 : approx ? 1.3 : 0.5}
                strokeOpacity={selected.size && !sel ? 0.35 : 1}
                className="cursor-pointer"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  if (e.shiftKey || e.metaKey) setSelection([d.id], 'toggle');
                  else openCard(d.id);
                }}
                onMouseMove={(e) =>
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
                        <div className="text-muted-foreground">Click for the card, shift-click to select.</div>
                      </>
                    ),
                  })
                }
              />
            );
          })}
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
        {fmtCount(points.length)} located Datasets. Drag a box to select; filled = verified, hollow = approximate.
      </p>
    </div>
  );
}
