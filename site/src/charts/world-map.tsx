import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, MapGeoJSONFeature, MapMouseEvent } from 'maplibre-gl';
import type { Feature, FeatureCollection } from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Hand, LocateFixed, Maximize, Minus, Plus, SquareDashedMousePointer } from 'lucide-react';
import type { Dataset } from '@/lib/types';
import { categories, colorOf, type Dim } from '@/lib/dims';
import { fmtCount } from '@/lib/format';
import { LOCATION_LABEL, PLATFORM_LABEL } from '@/lib/meaning';
import { isDark, useDark } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { useExplore } from '@/state/explore';
import { choice, ColorLegend, litCategories, localPoint, SelectionKey, spotlit, Tip, useWidth, type ChartProps, type Choice, type Mark, type TipState, MOD } from './common';

type Mode = 'pan' | 'select';
type Box = [number, number, number, number];

const GREY = '#9ca3af';
/** Free vector tiles (OpenStreetMap data); detail appears as you zoom in. */
const STYLE = { light: 'https://tiles.openfreemap.org/styles/positron', dark: 'https://tiles.openfreemap.org/styles/dark' };
const WORLD: [[number, number], [number, number]] = [
  [-170, -58],
  [190, 78],
];

/**
 * Polygons drawn under the Datasets (e.g. cells of world forest), each with a `key`, a `fill` colour and a
 * fill opacity `o`. Hovering one shows `tip(key)`; clicking it calls `onCell` (a click on a Dataset wins).
 */
export interface CellLayer {
  data: FeatureCollection;
  tip: (key: string) => React.ReactNode;
  onCell: (key: string, e: MouseEvent) => void;
  legend?: React.ReactNode;
}

const inBox = (d: Dataset, [w, s, e, n]: Box) => d.lon != null && d.lat != null && d.lon >= w && d.lon <= e && d.lat >= s && d.lat <= n;

/**
 * Located Datasets on a tiled world map (MapLibre), coloured by `color`; selected Datasets get a ring in
 * their selection's colour, the rest fade. Approximate locations are hollow. Scroll, pinch or use the
 * buttons to zoom, drag to pan; a click opens a Dataset's card. ⌘-drag (or select mode) picks an area,
 * ⌘-click a Dataset.
 */
export function WorldMap({ datasets, sets, onChoose, onHover, marks = [], focus, color, cells = null }: ChartProps & { color: Dim | null; cells?: CellLayer | null }) {
  const { openCard } = useExplore();
  const colorKeys = useMemo(() => (color ? categories(color, datasets) : []), [color, datasets]);
  const [ref, width] = useWidth<HTMLDivElement>();
  const mapDiv = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [tip, setTip] = useState<TipState | null>(null);
  const [mode, setMode] = useState<Mode>('pan');
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const height = Math.max(240, Math.round(width * 0.5));

  const located = useMemo(() => datasets.filter((d) => d.lon !== null && d.lat !== null), [datasets]);
  const byId = useMemo(() => new Map(located.map((d) => [d.id, d])), [located]);

  /** Dots as GeoJSON, with their look precomputed: the map only reads properties. */
  const dark = useDark();
  const page = dark ? '#0a0a0a' : '#ffffff';
  const halo = cells ? page : null;
  // A small selection: its Datasets become large solid dots with a pulsing ring (markers below).
  const spot = spotlit(sets, located);
  const dots = useMemo((): FeatureCollection => {
    const fill = (d: Dataset): string => {
      const k = color?.of(d)[0];
      return k === undefined || !color ? GREY : colorOf(color, k, colorKeys.indexOf(k));
    };
    const lit = litCategories(focus, color?.key);
    return {
      type: 'FeatureCollection',
      features: located.map((d) => {
        // A small selection wins: its Datasets are drawn as large solid dots.
        const small = sets.find((x) => spot.has(x.selection.id) && x.members.has(d.id));
        const set = small ?? sets.find((x) => x.members.has(d.id));
        const k = color?.of(d)[0];
        // A hovered legend entry: the other colours step back.
        const off = !!lit && !(k !== undefined && lit.has(k));
        const approx = d.location_tier !== 'crs_verified_core';
        const c = fill(d);
        const dim = sets.length > 0 && !set;
        return {
          type: 'Feature',
          id: d.id,
          geometry: { type: 'Point', coordinates: [d.lon!, d.lat!] },
          properties: {
            id: d.id,
            fill: c,
            fo: small ? 1 : approx ? 0 : off ? 0.08 : dim ? (spot.size ? 0.18 : 0.25) : 0.9,
            r: small ? 6.5 : set ? 4.6 : 3.6,
            // Over coverage cells, solid dots get a halo in the page colour so they stand off the shading.
            ...(small ? { fill: small.color } : {}),
            stroke: small ? page : set ? set.color : halo && !approx ? halo : c,
            sw: small ? 2 : set ? 2.2 : approx ? 1.4 : halo ? 1.2 : 0.6,
            so: off ? 0.12 : dim ? (spot.size ? 0.2 : 0.35) : 1,
            sort: off ? -1 : small ? 2 : set ? 1 : 0,
          },
        };
      }),
    };
  }, [located, sets, color, colorKeys, halo, page, spot, focus]);

  const boxes = useMemo((): FeatureCollection => {
    const features: Feature[] = [];
    marks.forEach((mk: Mark) => {
      if (mk.rule.type !== 'box') return;
      for (const [w, s, e, n] of mk.rule.boxes)
        features.push({
          type: 'Feature',
          geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
          properties: { color: mk.color, w, s, e, n },
        });
    });
    return { type: 'FeatureCollection', features };
  }, [marks]);

  // The latest props for the map's own event handlers, which are bound once.
  const live = useRef({ dots, boxes, byId, sets, marks, datasets, onChoose, openCard, mode, cells });
  live.current = { dots, boxes, byId, sets, marks, datasets, onChoose, openCard, mode, cells };

  /** Sources and layers; added again whenever the style is swapped (light/dark). */
  const addLayers = (map: maplibregl.Map) => {
    if (map.getSource('dots')) return;
    map.addSource('cells', { type: 'geojson', data: live.current.cells?.data ?? { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'cells', type: 'fill', source: 'cells', paint: { 'fill-color': ['get', 'fill'], 'fill-opacity': ['get', 'o'], 'fill-antialias': false } });
    map.addSource('boxes', { type: 'geojson', data: live.current.boxes });
    map.addSource('dots', { type: 'geojson', data: live.current.dots });
    map.addLayer({ id: 'boxes-fill', type: 'fill', source: 'boxes', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.06 } });
    map.addLayer({ id: 'boxes-line', type: 'line', source: 'boxes', paint: { 'line-color': ['get', 'color'], 'line-width': 2 } });
    // A wide, nearly invisible edge: clicking it looks at (or ⌘ takes out) the area.
    map.addLayer({ id: 'boxes-edge', type: 'line', source: 'boxes', paint: { 'line-color': '#000', 'line-opacity': 0.01, 'line-width': 12 } });
    map.addLayer({
      id: 'dots',
      type: 'circle',
      source: 'dots',
      layout: { 'circle-sort-key': ['get', 'sort'] },
      paint: {
        'circle-radius': ['get', 'r'],
        'circle-color': ['get', 'fill'],
        'circle-opacity': ['get', 'fo'],
        'circle-stroke-color': ['get', 'stroke'],
        'circle-stroke-width': ['get', 'sw'],
        'circle-stroke-opacity': ['get', 'so'],
      },
    });
  };

  // Create the map once.
  useEffect(() => {
    if (!mapDiv.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: mapDiv.current,
      style: isDark() ? STYLE.dark : STYLE.light,
      bounds: WORLD,
      renderWorldCopies: false,
      boxZoom: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      maxZoom: 16,
      attributionControl: { compact: true },
    });
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    mapRef.current = map;
    const z0 = () => map.cameraForBounds(WORLD)?.zoom ?? map.getZoom();
    map.on('style.load', () => addLayers(map));
    map.on('zoomend', () => setZoom(2 ** (map.getZoom() - z0())));

    const near = (e: MapMouseEvent, layer: string): MapGeoJSONFeature | undefined => {
      if (!map.getLayer(layer)) return undefined;
      const p = e.point;
      return map.queryRenderedFeatures([[p.x - 3, p.y - 3], [p.x + 3, p.y + 3]], { layers: [layer] }).at(-1);
    };

    map.on('mousemove', (e: MapMouseEvent) => {
      const f = near(e, 'dots');
      const edge = !f && near(e, 'boxes-edge');
      map.getCanvas().style.cursor = f || edge ? 'pointer' : live.current.mode === 'select' ? 'crosshair' : '';
      const d = f && live.current.byId.get(f.properties.id as number);
      if (!d) {
        const cell = !edge && live.current.cells && near(e, 'cells');
        if (cell) {
          map.getCanvas().style.cursor = 'pointer';
          return setTip({ ...localPoint(e.originalEvent, mapDiv.current), content: live.current.cells!.tip(cell.properties.key as string) });
        }
        return setTip(null);
      }
      setTip({
        ...localPoint(e.originalEvent, mapDiv.current),
        content: (
          <>
            <div className="font-medium">
              #{d.id} {d.collection ?? d.title}
            </div>
            <div className="text-muted-foreground">
              {PLATFORM_LABEL[d.platform] ?? d.platform} · {d.acquisition_date?.slice(0, 4) ?? 'year ?'} · {LOCATION_LABEL[d.location_tier]} location
            </div>
            {live.current.sets
              .filter((x) => x.members.has(d.id))
              .map((x) => (
                <div key={x.selection.id} style={{ color: x.color }}>
                  In selection {x.selection.id}
                </div>
              ))}
            <div className="text-muted-foreground">{`Click for the card; ${MOD}-click picks it, or takes it out.`}</div>
          </>
        ),
      });
    });
    map.on('mouseout', () => setTip(null));

    map.on('click', (e: MapMouseEvent) => {
      const ev = e.originalEvent;
      const { onChoose, openCard, datasets, marks } = live.current;
      const f = near(e, 'dots');
      if (f) {
        const id = f.properties.id as number;
        if (ev.metaKey || ev.ctrlKey) onChoose(choice({ type: 'ids', ids: [id] }, [id], `#${id}`, ev));
        else openCard(id);
        return;
      }
      const edge = near(e, 'boxes-edge');
      if (edge) {
        const { w, s, e: ea, n } = edge.properties as { w: number; s: number; e: number; n: number };
        const b: Box = [w, s, ea, n];
        onChoose(choice({ type: 'box', boxes: [b] }, datasets.filter((d) => inBox(d, b)).map((d) => d.id), 'Map area', ev));
        return;
      }
      // A ⌘-click inside a picked area takes that area out.
      const { lng, lat } = e.lngLat;
      const inPicked = marks.some((mk) => mk.rule.type === 'box' && mk.rule.boxes.some(([w, s, ea, n]) => lng >= w && lng <= ea && lat >= s && lat <= n));
      if ((ev.metaKey || ev.ctrlKey) && inPicked) return onChoose({ ...choice({ type: 'box', boxes: [[lng, lat, lng, lat]] }, [], 'Map area', ev), select: true });
      const cell = live.current.cells && near(e, 'cells');
      if (cell) live.current.cells!.onCell(cell.properties.key as string, ev);
    });

    // Drawing a box: in select mode, or with ⌘/Ctrl/Shift held. It replaces the drag-to-pan.
    map.on('mousedown', (e: MapMouseEvent) => {
      const ev = e.originalEvent;
      if (ev.button !== 0) return;
      if (!(live.current.mode === 'select' || ev.metaKey || ev.ctrlKey || ev.shiftKey)) return;
      e.preventDefault();
      const start = { x: e.point.x, y: e.point.y };
      let cur = start;
      setBox({ x0: start.x, y0: start.y, x1: start.x, y1: start.y });
      const rect = () => map.getCanvas().getBoundingClientRect();
      const move = (m: MouseEvent) => {
        const r = rect();
        cur = { x: Math.min(r.width, Math.max(0, m.clientX - r.left)), y: Math.min(r.height, Math.max(0, m.clientY - r.top)) };
        setBox({ x0: start.x, y0: start.y, x1: cur.x, y1: cur.y });
      };
      const up = (u: MouseEvent) => {
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        setBox(null);
        if (Math.abs(cur.x - start.x) < 4 && Math.abs(cur.y - start.y) < 4) return; // a click: the click handler has it
        const a = map.unproject([Math.min(start.x, cur.x), Math.max(start.y, cur.y)]);
        const c = map.unproject([Math.max(start.x, cur.x), Math.min(start.y, cur.y)]);
        const r2 = (v: number) => Math.round(v * 100) / 100;
        const b: Box = [r2(Math.max(-180, a.lng)), r2(Math.max(-90, a.lat)), r2(Math.min(180, c.lng)), r2(Math.min(90, c.lat))];
        const ids = live.current.datasets.filter((d) => inBox(d, b)).map((d) => d.id);
        live.current.onChoose({ ...choice({ type: 'box', boxes: [b] }, ids, 'Map area', u), select: true } as Choice);
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    });

    // Keep the canvas the size of its box.
    const ro = new ResizeObserver(() => map.resize());
    ro.observe(mapDiv.current);

    // Follow the site's light/dark switch.
    const mo = new MutationObserver(() => {
      const want = isDark() ? STYLE.dark : STYLE.light;
      if ((map as unknown as { _wantedStyle?: string })._wantedStyle === want) return;
      (map as unknown as { _wantedStyle?: string })._wantedStyle = want;
      map.setStyle(want);
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => {
      mo.disconnect();
      ro.disconnect();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    (mapRef.current?.getSource('dots') as GeoJSONSource | undefined)?.setData(dots);
  }, [dots]);
  useEffect(() => {
    (mapRef.current?.getSource('boxes') as GeoJSONSource | undefined)?.setData(boxes);
  }, [boxes]);
  useEffect(() => {
    (mapRef.current?.getSource('cells') as GeoJSONSource | undefined)?.setData(cells?.data ?? { type: 'FeatureCollection', features: [] });
  }, [cells?.data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const map = mapRef.current;
    if (map) map.getCanvas().style.cursor = mode === 'select' ? 'crosshair' : '';
  }, [mode]);

  /** Located Datasets of the shown selections, with the colour of the first selection holding each. */
  const members = useMemo(() => {
    const out: { d: Dataset; color: string; small: boolean }[] = [];
    for (const d of located) {
      const small = sets.find((x) => spot.has(x.selection.id) && x.members.has(d.id));
      const s = small ?? sets.find((x) => x.members.has(d.id));
      if (s) out.push({ d, color: s.color, small: !!small });
    }
    return out;
  }, [located, sets, spot]);
  // Pulsing rings for a small selection: HTML markers, so CSS animates them and they follow the map.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !spot.size) return;
    const added = members.filter((m) => m.small).map(({ d, color: c }) => {
      const el = document.createElement('div');
      el.className = 'spot-marker';
      el.style.setProperty('--r', '6.5px');
      el.style.setProperty('--c', c);
      return new maplibregl.Marker({ element: el }).setLngLat([d.lon!, d.lat!]).addTo(map);
    });
    return () => added.forEach((m) => m.remove());
  }, [members, spot]);
  const zoomToSelection = () => {
    const map = mapRef.current;
    if (!map || !members.length) return;
    const lons = members.map((m) => m.d.lon!);
    const lats = members.map((m) => m.d.lat!);
    map.fitBounds(
      [
        [Math.min(...lons), Math.min(...lats)],
        [Math.max(...lons), Math.max(...lats)],
      ],
      { padding: 48, maxZoom: 7, duration: 700 },
    );
  };

  return (
    <div ref={ref} className="relative select-none">
      <div className="relative overflow-hidden rounded-md border" style={{ height }} onMouseLeave={() => setTip(null)}>
        {/* MapLibre makes its container position: relative, so size it by height, not inset. */}
        <div ref={mapDiv} className="h-full w-full" />
        <div className="absolute top-2 left-2 z-10 flex flex-col gap-1 rounded-md border bg-background/90 p-1 shadow-sm">
          <MapButton label="Zoom in" onClick={() => mapRef.current?.zoomIn()}>
            <Plus className="size-4" />
          </MapButton>
          <MapButton label="Zoom out" onClick={() => mapRef.current?.zoomOut()}>
            <Minus className="size-4" />
          </MapButton>
          <MapButton label="Whole world" onClick={() => mapRef.current?.fitBounds(WORLD)}>
            <Maximize className="size-4" />
          </MapButton>
          {members.length > 0 && (
            <MapButton label={`Zoom to the selected Datasets (${fmtCount(members.length)})`} onClick={zoomToSelection}>
              <LocateFixed className="size-4" />
            </MapButton>
          )}
          <div className="my-0.5 border-t" />
          <MapButton label="Drag to move the map" active={mode === 'pan'} onClick={() => setMode('pan')}>
            <Hand className="size-4" />
          </MapButton>
          <MapButton label={`Drag to pick an area (or hold ${MOD})`} active={mode === 'select'} onClick={() => setMode('select')}>
            <SquareDashedMousePointer className="size-4" />
          </MapButton>
        </div>
        {box && (
          <div
            className="pointer-events-none absolute z-10 border border-dashed border-foreground bg-foreground/5"
            style={{ left: Math.min(box.x0, box.x1), top: Math.min(box.y0, box.y1), width: Math.abs(box.x1 - box.x0), height: Math.abs(box.y1 - box.y0) }}
          />
        )}
        <Tip tip={tip} />
      </div>
      {cells?.legend && <div className="mt-2 text-xs text-muted-foreground">{cells.legend}</div>}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {color && <ColorLegend color={color} keys={colorKeys} datasets={located} marks={marks} focus={focus} onChoose={onChoose} onHover={onHover} />}
          <SelectionKey swatch="ring" dots={spot} />
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block size-2.5 rounded-full border-[1.5px] border-muted-foreground" />
            Approximate location
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          {fmtCount(located.length)} located. Scroll to zoom, drag to move, {MOD}-drag to pick an area. Zoom {zoom < 10 ? zoom.toFixed(1) : Math.round(zoom)}×.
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
