import { useMemo } from 'react';
import type { FeatureCollection } from 'geojson';
import type { Dim } from '@/lib/dims';
import { fmtCount, plural } from '@/lib/format';
import { analogues, cellLabel, cells as toCells, covered, coveredShare, GAP, memberMask, REACH_HELP, reachByte, type Neighbours, type Reach } from '@/lib/coverage';
import type { AlphaEarthType, WorldTable } from '@/lib/types';
import { cn } from '@/lib/utils';
import { choice, MOD, type ChartProps } from './common';
import { Scatter } from './scatter';
import { WorldMap } from './world-map';

const CELL_DEG = 2;
/** Forest that has an analogue: a quiet grey, so the map still shows where the world's forest is. */
const COVERED = [148, 163, 184];
const GAP_RGB = [234, 88, 12];
const mix = (t: number) => `rgb(${COVERED.map((c, i) => Math.round(c + (GAP_RGB[i] - c) * t)).join(',')})`;

interface Props extends ChartProps {
  world: WorldTable;
  nb: Neighbours;
  space: 'map' | 'alphaearth';
  reach: Reach;
  color: Dim | null;
  /** Whose gaps to draw: 'catalog' or a selection id. */
  against: string;
  onAgainst: (k: string) => void;
  height: number;
}

/**
 * World forest with no Dataset like it from space (AlphaEarth). Coverage is computed here, for
 * the Catalog and for each selection, so the chart follows the selections like any other.
 * On the map, 2° cells of world forest shade from grey (has an analogue) to orange (none);
 * in AlphaEarth space, world forest is a grey cloud with its uncovered part in orange.
 * Datasets are drawn on top and pick as on the map and the scatter. A click on a cell lists
 * the Catalog's closest Datasets to it; ⌘-click picks them.
 */
export function CoverageChart({ world, nb, space, reach, color, against, onAgainst, height, datasets, sets, onChoose, marks, focus }: Props) {
  const ae = world.alphaearth!;
  const reachDistance = ae.reach?.[reach] ?? ae.coverage_threshold;
  const maxByte = reachByte(nb, reachDistance);
  const catalogMask = useMemo(() => memberMask(nb, null), [nb]);
  const catalog = useMemo(() => covered(nb, catalogMask, maxByte), [nb, catalogMask, maxByte]);
  const bySet = useMemo(() => sets.map((s) => ({ s, cov: covered(nb, memberMask(nb, s.members), maxByte) })), [nb, sets, maxByte]);
  const current = against === 'catalog' ? null : bySet.find((x) => x.s.selection.id === against);
  const cov = current?.cov ?? catalog;
  const whose = current ? `selection ${current.s.selection.id}` : 'the Catalog';

  const share = (c: Uint8Array) => `${(coveredShare(c) * 100).toFixed(1)}%`;
  const header = (
    <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted-foreground">
      <span>
        World forest with an analogue within {reach} reach ({REACH_HELP[reach]}): Catalog <span className="font-medium text-foreground">{share(catalog)}</span>
        {bySet.map(({ s, cov: c }) => (
          <span key={s.selection.id}>
            {' '}
            · <span style={{ color: s.color }}>{s.selection.id}</span> <span className="font-medium text-foreground">{share(c)}</span>
          </span>
        ))}
        .
      </span>
      {bySet.length > 0 && (
        <div role="radiogroup" className="inline-flex rounded-md border bg-muted/40 p-0.5">
          {['catalog', ...bySet.map((x) => x.s.selection.id)].map((k) => (
            <button
              key={k}
              role="radio"
              aria-checked={against === k}
              onClick={() => onAgainst(k)}
              className={cn('rounded px-2 py-1', against === k ? 'bg-background font-medium text-foreground shadow-sm' : '')}
            >
              {k === 'catalog' ? 'Gaps of the Catalog' : `Gaps of selection ${k}`}
            </button>
          ))}
        </div>
      )}
    </div>
  );

  const grid = useMemo(() => toCells(nb, cov, CELL_DEG), [nb, cov]);
  const byKey = useMemo(() => new Map(grid.map((c) => [c.key, c])), [grid]);
  const cellData = useMemo(
    (): FeatureCollection => ({
      type: 'FeatureCollection',
      features: grid.map((c) => {
        const gap = 1 - c.covered / c.n;
        return {
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [[[c.west, c.south], [c.west + c.deg, c.south], [c.west + c.deg, c.south + c.deg], [c.west, c.south + c.deg], [c.west, c.south]]],
          },
          // Cells with few world points are less sure: drawn fainter.
          properties: { key: c.key, fill: mix(gap), o: (0.25 + 0.45 * gap) * Math.min(1, 0.4 + c.n / 10) },
        };
      }),
    }),
    [grid],
  );
  const byId = useMemo(() => new Map(datasets.map((d) => [d.id, d])), [datasets]);
  const closest = (points: number[]) => analogues(nb, points, catalogMask, maxByte);

  if (space === 'alphaearth') {
    const labels = (ae.types ?? []).flatMap((t) => (t.center ? [{ xy: t.center, text: t.label.split(' · ')[0], tip: <TypeTip t={t} /> }] : []));
    const gapXy = ae.xy.map((p, i) => (cov[i] === 0 ? p : null));
    return (
      <>
        {header}
        <Scatter
          datasets={datasets}
          sets={sets}
          onChoose={onChoose}
          marks={marks}
          focus={focus}
          x={{ id: 'alphaearth_x', label: 'AlphaEarth space, x', unit: '' }}
          y={{ id: 'alphaearth_y', label: 'AlphaEarth space, y', unit: '' }}
          color={color}
          logX={false}
          logY={false}
          diagonal={false}
          height={height}
          density={[
            { xy: ae.xy, label: `world forest (${fmtCount(world.points)} points)` },
            { xy: gapXy, label: `no analogue in ${whose}`, color: GAP },
          ]}
          labels={labels}
          footer={<>Near points look alike from space; numbers mark the centre of each AlphaEarth type (hover for what it is). {MOD}-drag to lasso Datasets; picks show on every other chart.</>}
        />
      </>
    );
  }

  return (
    <>
      {header}
      <WorldMap
        datasets={datasets}
        sets={sets}
        onChoose={onChoose}
        marks={marks}
        focus={focus}
        color={color}
        cells={{
          data: cellData,
          tip: (key) => {
            const c = byKey.get(key);
            if (!c) return null;
            const near = closest(c.points);
            return (
              <>
                <div className="font-medium">{cellLabel(c)}</div>
                <div>
                  {plural(c.n, 'world forest point')}: {Math.round((1 - c.covered / c.n) * 100)}% without an analogue in {whose}
                </div>
                <div className="text-muted-foreground">
                  {near.length
                    ? `Closest in the Catalog: ${near
                        .slice(0, 3)
                        .map((id) => `#${id}${byId.get(id)?.collection ? ` ${byId.get(id)!.collection}` : ''}`)
                        .join('; ')}${near.length > 3 ? ` and ${near.length - 3} more` : ''}`
                    : `No Dataset of the Catalog within ${reach} reach.`}
                </div>
                <div className="text-muted-foreground">{near.length ? `Click to see them; ${MOD}-click picks them.` : ''}</div>
              </>
            );
          },
          onCell: (key, e) => {
            const c = byKey.get(key);
            if (!c) return;
            const ids = closest(c.points);
            onChoose(choice({ type: 'ids', ids }, ids, `Closest Datasets to ${cellLabel(c)}`, e));
          },
          legend: (
            <span className="inline-flex flex-wrap items-center gap-2">
              <span>Cells of {CELL_DEG}° of world forest:</span>
              <span>has an analogue</span>
              <span className="inline-block h-2.5 w-32 rounded-sm" style={{ background: `linear-gradient(to right, ${mix(0)}, ${mix(1)})` }} />
              <span>none in {whose}</span>
            </span>
          ),
        }}
      />
    </>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const list = (xs: [string, number][]) => xs.filter(([, v]) => v >= 0.01).map(([k, v]) => `${k} ${pct(v)}`).join('; ');

/** What a k-means type is, read off the reference maps at its world forest points. */
function TypeTip({ t }: { t: AlphaEarthType }) {
  const m = t.medians;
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
      <div>{pct(t.world_share)} of world forest</div>
      <div>Median: {med.join(', ')}</div>
      {t.biomes.length > 0 && <div>Biomes: {list(t.biomes)}</div>}
      {t.regions.length > 0 && <div>Regions: {list(t.regions)}</div>}
      {t.countries.length > 0 && <div>Countries: {list(t.countries)}</div>}
    </>
  );
}
