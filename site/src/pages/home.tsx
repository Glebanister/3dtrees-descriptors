import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Shuffle } from 'lucide-react';
import { useSnapshotList } from '@/lib/data';
import { fmtCompact, fmtCount, pct } from '@/lib/format';
import { methodCombo } from '@/lib/meaning';
import { findOutliers } from '@/lib/quality';
import { KIND_LABEL, PRESETS } from '@/lib/spec';
import { AddView, KIND_ICON } from './mine';
import { useExplore } from '@/state/explore';
import { ourShares, worldShares } from '@/lib/world';
import { MOD } from '@/charts/common';
import { usePageTitle } from '@/lib/utils';

export function HomePage() {
  const { all, descriptors, world, state, openCard, lastSession, restore } = useExplore();
  const navigate = useNavigate();
  const list = useSnapshotList();
  usePageTitle(undefined);
  const info = list.data?.snapshots.find((s) => s.id === state?.snapshot);

  const stats = useMemo(() => {
    const points = all.reduce((a, d) => a + (d.values.point_count ?? 0), 0);
    const tls = all.filter((d) => d.platform === 'TLS').length;
    const both = all.filter((d) => methodCombo(d.methods) === 'both').length;
    const noLoc = all.filter((d) => d.location_tier === 'no_location').length;
    const approx = all.filter((d) => d.location_tier === 'location_only').length;
    const { outliers } = findOutliers(all, descriptors);
    const flagged = new Set(outliers.map((o) => o.dataset.id));
    return { points, tls, both, noLoc, approx, outliers, flagged };
  }, [all, descriptors]);

  const groupsBy = (key: (d: (typeof all)[number]) => string | null) => {
    const m = new Map<string, number>();
    for (const d of all) {
      const k = key(d);
      if (k) m.set(k, (m.get(k) ?? 0) + 1);
    }
    return [...m.values()].sort((x, y) => y - x);
  };
  const top10 = groupsBy((d) => d.collection)
    .slice(0, 10)
    .reduce((x, y) => x + y, 0);
  const dens = all
    .filter((d) => d.platform === 'TLS' && d.values.point_density_m2)
    .map((d) => d.values.point_density_m2!)
    .sort((x, y) => x - y);
  const densU = all
    .filter((d) => d.platform === 'ULS' && d.values.point_density_m2)
    .map((d) => d.values.point_density_m2!)
    .sort((x, y) => x - y);
  const ratio = dens.length && densU.length ? dens[dens.length >> 1] / densU[densU.length >> 1] : null;

  /** A share with one decimal when small, so 1.4% does not read as 1%. */
  const share = (x: number) => (x > 0 && x < 0.1 ? `${(100 * x).toFixed(1)}%` : `${Math.round(100 * x)}%`);
  /** The bin (or bin pair) with the largest world share minus ours. */
  const worldGap = (vars: string[]) => {
    if (!world) return null;
    const w = worldShares(world, vars);
    const { shares } = ourShares(all, vars, () => 1);
    let best: [string, number, number] | null = null;
    for (const [k, ws] of w) {
      const os = shares.get(k) ?? 0;
      if (!best || ws - os > best[1] - best[2]) best = [k, ws, os];
    }
    return (
      best && {
        bin: best[0].replace(/ \| /g, ', '),
        world: share(best[1]),
        ours: share(best[2]),
      }
    );
  };
  /** The bin with the largest share of ours minus the world's: what we over-sample. */
  const worldOver = (vars: string[]) => {
    if (!world) return null;
    const w = worldShares(world, vars);
    const { shares } = ourShares(all, vars, () => 1);
    let best: [string, number, number] | null = null;
    for (const [k, os] of shares) {
      const ws = w.get(k) ?? 0;
      if (!best || os - ws > best[2] - best[1]) best = [k, ws, os];
    }
    return best && { bin: best[0], world: share(best[1]), ours: share(best[2]) };
  };
  const gapLine = (vars: string[], fallback: string) => {
    const g = worldGap(vars);
    return g ? `${g.bin}: ${g.world} of the world’s forest, ${g.ours} of ours` : fallback;
  };
  const suspect = all.filter((d) => d.reference?.location_check === 'suspect').length;
  const checked = all.filter((d) => d.reference?.location_check).length;
  const f1 = all
    .map((d) => d.values['agreement_with_others[segmentanytree]'])
    .filter((v): v is number => v != null)
    .sort((x, y) => x - y);

  /** AlphaEarth forest types with world forest but no Dataset of ours. */
  const missingTypes = (() => {
    if (!world?.codes.alphaearth_type) return null;
    const w = worldShares(world, ['alphaearth_type']);
    const { shares } = ourShares(all, ['alphaearth_type'], () => 1);
    const none = [...w].filter(([k]) => !shares.get(k));
    // The two types we scan most: how much of ours, how much of the world.
    const top = [...shares].sort((a, b) => b[1] - a[1]).slice(0, 2);
    return {
      n: none.length,
      of: w.size,
      world: none.reduce((a, [, x]) => a + x, 0),
      topOurs: top.reduce((a, [, x]) => a + x, 0),
      topWorld: top.reduce((a, [k]) => a + (w.get(k) ?? 0), 0),
    };
  })();
  const covered = world?.alphaearth?.world_covered_share;

  /** A headline per featured example: what you would learn first. Computed from the data, so it follows the snapshot. */
  const HEADLINE: Record<string, string> = {
    'coverage-map':
      covered != null
        ? `Only ${share(covered)} of the world’s forest looks like any Dataset of ours from space`
        : 'Coverage from space',
    'world-alphaearth-type': missingTypes
      ? `2 of ${missingTypes.of} forest types hold ${share(missingTypes.topOurs)} of our Datasets but ${share(missingTypes.topWorld)} of the world’s forest; ${missingTypes.n} types (${share(missingTypes.world)}) have none`
      : 'Forest types from space',
    'world-region': (() => {
      const o = worldOver(['region']);
      const g = worldGap(['region']);
      return o && g
        ? `${o.bin}: ${o.ours} of ours, ${o.world} of the world’s forest. ${g.bin}: ${g.ours} vs ${g.world}`
        : 'Regions vs world forest';
    })(),
    'world-biome': gapLine(['biome'], 'Biomes vs world forest'),
    'world-climate': gapLine(['temp_mean_c'], 'Climate vs world forest').replace(/^([^:]+):/, '$1 °C:'),
    'gaps-biome-height': gapLine(['biome', 'canopy_height'], 'Largest gaps').replace(/, ([^,]+): /, ', $1 m tall: '),
    'location-check': checked
      ? `${fmtCount(suspect)} Datasets (${pct(suspect, checked)}) disagree with the canopy height map at their location`
      : 'LiDAR vs map',
    'method-agreement': f1.length
      ? `Median F1 ${f1[f1.length >> 1].toFixed(2)}; ${pct(f1.filter((v) => v < 0.5).length, f1.length)} below 0.5`
      : 'Method agreement',
    density: ratio ? `TLS ${Math.round(ratio)}× denser than ULS` : 'Density by platform',
    campaigns: `10 campaigns hold ${pct(top10, all.length)}`,
  };
  const hot = PRESETS.filter((p) => p.hot).sort((a, b) => a.hot! - b.hot!);
  const coming = [
    ['Clusters', 'Kinds of Datasets from clustering runs.'],
    ['Descriptors', 'Coverage, spread and redundancy per descriptor; the MVP shortlist.'],
  ];

  const surprise = () => {
    const pool = stats.outliers.length && Math.random() < 0.6 ? stats.outliers.map((o) => o.dataset) : all;
    const d = pool[Math.floor(Math.random() * pool.length)];
    if (stats.flagged.has(d.id)) navigate(`/view/${encodeURIComponent('p:outliers')}`);
    openCard(d.id);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-10">
      {lastSession && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/40 px-4 py-2 text-sm">
          <span>
            Your last session here had{' '}
            {[
              lastSession.selections.length &&
                `${lastSession.selections.length} selection${lastSession.selections.length > 1 ? 's' : ''}`,
              lastSession.mine.length && `${lastSession.mine.length} dashboard View${lastSession.mine.length > 1 ? 's' : ''}`,
              Object.keys(lastSession.specs).length && 'changed examples',
            ]
              .filter(Boolean)
              .join(', ') || 'other data'}
            .
          </span>
          <button
            onClick={() => restore(lastSession)}
            className="rounded-md border bg-background px-2 py-1 text-xs font-medium hover:bg-muted"
          >
            Continue where you left off
          </button>
        </div>
      )}
      <section className="space-y-2">
        <h1 className="text-2xl font-semibold">What does the 3Dtrees Catalog hold, and what is it missing?</h1>
        <p className="text-muted-foreground">
          {fmtCount(all.length)} public, single-file Datasets with {fmtCompact(stats.points)} points. This is the part of the
          Catalog on geos, not all of it: private, multi-file and newer Datasets are missing.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Main findings</h2>
        <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2 @5xl:grid-cols-3">
          {hot.map((p, i) => {
            const Icon = KIND_ICON[p.spec.kind];
            return (
              <Link
                key={p.id}
                to={`/view/${encodeURIComponent(`p:${p.id}`)}`}
                className="flex flex-col gap-1.5 rounded-xl border bg-card p-5 transition hover:border-foreground/30 hover:shadow-sm"
              >
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="font-semibold text-foreground tabular-nums">{i + 1}</span>
                  <Icon className="ml-1 size-3.5" /> {KIND_LABEL[p.spec.kind]}
                </div>
                <div className="text-sm font-medium">{p.title}</div>
                <div className="text-lg font-semibold leading-snug tabular-nums">{HEADLINE[p.id]}</div>
                <div className="text-sm text-muted-foreground">{p.howToRead}</div>
                <div className="mt-auto pt-2 text-sm">
                  <span className="inline-flex items-center gap-1 font-medium">
                    Open and play <ArrowRight className="size-3.5" />
                  </span>
                </div>
              </Link>
            );
          })}
          <button
            onClick={surprise}
            className="flex flex-col items-start gap-1.5 rounded-xl border bg-card p-5 text-left transition hover:border-foreground/30 hover:shadow-sm"
          >
            <div className="text-sm font-medium text-muted-foreground">Not sure where to start?</div>
            <div className="inline-flex items-center gap-2 text-2xl font-semibold">
              <Shuffle className="size-5" /> Surprise me
            </div>
            <div className="text-sm text-muted-foreground">Opens an odd or a random Dataset.</div>
          </button>
        </div>
      </section>

      <AddView />

      <section className="grid grid-cols-1 gap-6 @4xl:grid-cols-2">
        <div className="rounded-xl border bg-card p-5">
          <h2 className="mb-2 font-semibold">How to run a research session</h2>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm">
            <li>Pick an example (here or on the left) and write down a guess first, e.g. “most ULS data is from Europe”.</li>
            <li>
              Click a bar, cell, range or map area to see its Datasets. {MOD}
              -click it to pick it for <strong>selection A</strong>; {MOD}
              -clicks in other charts narrow it. Start B and C on the right to compare groups: every chart shows all three in
              their colours.
            </li>
            <li>
              Change any setting, add Views to{' '}
              <Link to="/dashboard" className="link">
                the dashboard
              </Link>{' '}
              or build new ones there, and continue in a marimo notebook when the site runs out.
            </li>
            <li>
              When you find something, press <strong>Share</strong> and send the link with one sentence. The link opens the same
              page, selections, dashboard and data for everyone.
            </li>
          </ol>
        </div>
        <div className="space-y-3 rounded-xl border bg-card p-5 text-sm">
          <h2 className="font-semibold">This data</h2>
          <p>
            Snapshot <span className="font-mono">{state?.snapshot}</span>, built{' '}
            {info?.created_at ? new Date(info.created_at).toLocaleString() : '–'} ({info?.builder}).
          </p>
          <p className="text-muted-foreground">
            Metadata and the COPC header (platform, location, year, Methods), descriptors computed on geos (footprint, density,
            canopy, terrain, data holes, trees and Method agreement), world reference maps at each location (biome, climate,
            canopy height, elevation) and AlphaEarth satellite embeddings (how the forest looks from space), compared with a
            sample of 100,000 points of the world’s forest.
          </p>
          <h3 className="pt-1 font-medium">Coming</h3>
          <ul className="space-y-1 text-muted-foreground">
            {coming.map(([label, text]) => (
              <li key={label}>
                <span className="text-foreground">{label}:</span> {text}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
