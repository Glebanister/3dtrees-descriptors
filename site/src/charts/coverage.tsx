import { useMemo } from 'react';
import type { FeatureCollection } from 'geojson';
import type { Dim } from '@/lib/dims';
import { plural } from '@/lib/format';
import { analogues, cellLabel, cells as toCells, covered, coveredShare, memberMask, REACH_HELP, reachByte, type Neighbours, type Reach } from '@/lib/coverage';
import type { WorldTable } from '@/lib/types';
import { useDark } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { useExplore } from '@/state/explore';
import { choice, MOD, type ChartProps } from './common';
import { CoverageSpace, mix } from './coverage-space';
import { WorldMap } from './world-map';

const CELL_DEG = 2;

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
 * On the map, 2° cells of world forest shade from pale (has an analogue) to dark ink (none);
 * in AlphaEarth space, world forest is a pale cloud with its uncovered part in ink. Lightness only,
 * so the dots' colours and the selection rings stay the only hues on the chart.
 * Datasets are drawn on top and pick as on the map and the scatter. A click on a cell lists
 * the Catalog's closest Datasets to it; ⌘-click picks them.
 */
export function CoverageChart({ world, nb, space, reach, color, against, onAgainst, height, datasets, sets, onChoose, onHover, marks, focus }: Props) {
  const ae = world.alphaearth!;
  const dark = useDark();
  const reachDistance = ae.reach?.[reach] ?? ae.coverage_threshold;
  const maxByte = reachByte(nb, reachDistance);
  const catalogMask = useMemo(() => memberMask(nb, null), [nb]);
  const catalog = useMemo(() => covered(nb, catalogMask, maxByte), [nb, catalogMask, maxByte]);
  const bySet = useMemo(() => sets.map((s) => ({ s, cov: covered(nb, memberMask(nb, s.members), maxByte) })), [nb, sets, maxByte]);
  const current = against === 'catalog' ? null : bySet.find((x) => x.s.selection.id === against);
  const cov = current?.cov ?? catalog;
  const whose = current ? `selection ${current.s.selection.id}` : 'the Catalog';

  // Hidden (paused) selections keep their place in the header, so the map below does not move.
  const listed = useExplore().evaluated.filter((e) => e.members.size > 0);
  const share = (c: Uint8Array) => `${(coveredShare(c) * 100).toFixed(1)}%`;
  const header = (
    <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted-foreground">
      <span>
        World forest with an analogue within {reach} reach ({REACH_HELP[reach]}): Catalog <span className="font-medium text-foreground">{share(catalog)}</span>
        {listed.map((e) => {
          const c = bySet.find((x) => x.s.selection.id === e.selection.id)?.cov;
          return (
            <span key={e.selection.id} className={cn(!c && 'opacity-45')} title={c ? undefined : `Selection ${e.selection.id} is hidden`}>
              {' '}
              · <span style={{ color: e.color }}>{e.selection.id}</span> <span className="font-medium text-foreground">{c ? share(c) : '–'}</span>
            </span>
          );
        })}
        .
      </span>
      {listed.length > 0 && (
        <div role="radiogroup" className="inline-flex rounded-md border bg-muted/40 p-0.5">
          {['catalog', ...listed.map((e) => e.selection.id)].map((k) => {
            const off = k !== 'catalog' && !bySet.some((x) => x.s.selection.id === k);
            return (
              <button
                key={k}
                role="radio"
                aria-checked={against === k}
                disabled={off}
                title={off ? `Selection ${k} is hidden` : undefined}
                onClick={() => onAgainst(k)}
                className={cn('rounded px-2 py-1', against === k && !off ? 'bg-background font-medium text-foreground shadow-sm' : '', off && 'opacity-45')}
              >
                {k === 'catalog' ? 'Gaps of the Catalog' : `Gaps of selection ${k}`}
              </button>
            );
          })}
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
          properties: { key: c.key, fill: mix(gap, dark), o: (0.3 + 0.32 * gap) * Math.min(1, 0.4 + c.n / 10) },
        };
      }),
    }),
    [grid, dark],
  );
  const byId = useMemo(() => new Map(datasets.map((d) => [d.id, d])), [datasets]);
  const closest = (points: number[]) => analogues(nb, points, catalogMask, maxByte);

  if (space === 'alphaearth')
    return (
      <>
        {header}
        <CoverageSpace world={world} nb={nb} cov={cov} catalogMask={catalogMask} maxByte={maxByte} whose={whose} color={color} height={height + 120} datasets={datasets} sets={sets} onChoose={onChoose} onHover={onHover} marks={marks} focus={focus} />
      </>
    );

  return (
    <>
      {header}
      <WorldMap
        datasets={datasets}
        sets={sets}
        onChoose={onChoose}
        onHover={onHover}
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
              <span className="inline-block h-2.5 w-32 rounded-sm" style={{ background: `linear-gradient(to right, ${mix(0, dark)}, ${mix(1, dark)})` }} />
              <span>none in {whose}</span>
            </span>
          ),
        }}
      />
    </>
  );
}

