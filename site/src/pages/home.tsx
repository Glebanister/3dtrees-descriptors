import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Shuffle } from 'lucide-react';
import { useSnapshotList } from '@/lib/data';
import { fmtCompact, fmtCount } from '@/lib/format';
import { getDim } from '@/lib/dims';
import type { Dataset } from '@/lib/types';
import { METHODS } from '@/lib/meaning';
import { findOutliers } from '@/lib/quality';
import { AGREEMENT, KIND_LABEL, PRESETS } from '@/lib/spec';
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
    const both = all.filter((d) => METHODS.filter((m) => d.methods.includes(m)).length >= 2).length;
    const noLoc = all.filter((d) => d.location_tier === 'no_location').length;
    const approx = all.filter((d) => d.location_tier === 'location_only').length;
    const { outliers } = findOutliers(all, descriptors);
    const flagged = new Set(outliers.map((o) => o.dataset.id));
    return { points, tls, both, noLoc, approx, outliers, flagged };
  }, [all, descriptors]);

  /** A share with one decimal when small, so 1.4% does not read as 1%. */
  const share = (x: number) => (x > 0 && x < 0.1 ? `${(100 * x).toFixed(1)}%` : `${Math.round(100 * x)}%`);
  const med = (xs: number[]) => {
    const v = [...xs].sort((x, y) => x - y);
    return v.length ? v[v.length >> 1] : NaN;
  };

  const facts = useMemo(() => {
    // Independence: Collections are campaigns; Datasets without one count as their own.
    const byColl = new Map<string, number>();
    for (const d of all) {
      const k = d.collection ?? `#${d.id}`;
      byColl.set(k, (byColl.get(k) ?? 0) + 1);
    }
    const sizes = [...byColl.values()].sort((x, y) => y - x);
    const n = all.length || 1;
    const named = [...byColl.keys()].filter((k) => !k.startsWith('#')).length;
    const effective = 1 / sizes.reduce((acc, c) => acc + (c / n) ** 2, 0);
    const top10 = sizes.slice(0, 10).reduce((x, y) => x + y, 0) / n;

    // Location check: how much of it is one Collection.
    const suspect = all.filter((d) => d.reference?.location_check === 'suspect');
    const flagsBy = new Map<string, Dataset[]>();
    for (const d of suspect) if (d.collection) flagsBy.set(d.collection, [...(flagsBy.get(d.collection) ?? []), d]);
    const worst = [...flagsBy].sort((x, y) => y[1].length - x[1].length)[0];
    const failRate = (tier: string, skip?: string) => {
      const ds = all.filter((d) => d.location_tier === tier && d.reference?.location_check && d.collection !== skip);
      return ds.length ? ds.filter((d) => d.reference?.location_check === 'suspect').length / ds.length : NaN;
    };
    const flags = worst && {
      share: worst[1].length / suspect.length,
      lidar: med(worst[1].map((d) => d.values.lidar_canopy_height_p95).filter((v): v is number => v != null)),
      map: med(worst[1].map((d) => d.values.map_canopy_height_p95).filter((v): v is number => v != null)),
      approx: failRate('location_only', worst[0]),
      verified: failRate('crs_verified_core', worst[0]),
    };

    // Method agreement: share of its variance between Collections (those with 5+ Datasets) and between platforms.
    const withF1 = all.filter((d) => d.values[AGREEMENT] != null && d.collection);
    const counts = new Map<string, number>();
    for (const d of withF1) counts.set(d.collection!, (counts.get(d.collection!) ?? 0) + 1);
    const big = withF1.filter((d) => counts.get(d.collection!)! >= 5);
    const explained = (key: (d: Dataset) => string) => {
      const groups = new Map<string, number[]>();
      for (const d of big) groups.set(key(d), [...(groups.get(key(d)) ?? []), d.values[AGREEMENT]!]);
      const mean = big.reduce((acc, d) => acc + d.values[AGREEMENT]!, 0) / (big.length || 1);
      let tot = 0;
      let within = 0;
      for (const vs of groups.values()) {
        const m = vs.reduce((x, y) => x + y, 0) / vs.length;
        for (const v of vs) {
          tot += (v - mean) ** 2;
          within += (v - m) ** 2;
        }
      }
      return tot ? 1 - within / tot : NaN;
    };
    const agreement = big.length > 50 && { collection: explained((d) => d.collection!), platform: explained((d) => d.platform) };

    // The canopy height map against LiDAR, where the location checks out.
    const ok = all.filter((d) => d.reference?.location_check === 'ok');
    const gap = (lo: number, hi: number) =>
      med(
        ok
          .filter((d) => d.values.lidar_canopy_height_p95! >= lo && d.values.lidar_canopy_height_p95! < hi && d.values.map_canopy_height_p95 != null)
          .map((d) => d.values.map_canopy_height_p95! - d.values.lidar_canopy_height_p95!),
      );
    const eth = { short: gap(0, 20), tall: gap(40, Infinity) };

    // RayCloudTools against SegmentAnyTree, per platform.
    const rct = Object.fromEntries(
      ['TLS', 'ULS', 'MLS'].map((p) => [
        p,
        med(all.filter((d) => d.platform === p).map((d) => d.values['tree_match_f1[segmentanytree-raycloudtools]']).filter((v): v is number => v != null)),
      ]),
    );

    // Repeat scans at the same place.
    const rv = getDim('revisit');
    const repeat = { years: 0, platforms: 0 };
    for (const d of all) {
      const c = rv.of(d)[0];
      if (c === 'years' || c === 'both') repeat.years++;
      if (c === 'platforms' || c === 'both') repeat.platforms++;
    }
    return { named, effective, top10, flags, agreement, eth, rct, repeat };
  }, [all]);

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
  const m = (v: number) => `${v > 0 ? '+' : '−'}${Math.abs(Math.round(v))} m`;
  const { flags, agreement, eth, rct, repeat } = facts;

  /** A headline per featured example: what you would learn first. Computed from the data, so it follows the snapshot. */
  const HEADLINE: Record<string, string> = {
    'coverage-map':
      covered != null
        ? `Only ${share(covered)} of the world’s forest looks like any Dataset of ours from space`
        : 'Coverage from space',
    'world-alphaearth-type': missingTypes
      ? `2 of ${missingTypes.of} forest types hold ${share(missingTypes.topOurs)} of our Datasets but ${share(missingTypes.topWorld)} of the world’s forest; ${missingTypes.n} types (${share(missingTypes.world)}) have none`
      : 'Forest types from space',
    campaigns: `${fmtCount(all.length)} Datasets from ${fmtCount(facts.named)} Collections weigh like ${Math.round(facts.effective)} equal ones; the 10 largest hold ${share(facts.top10)}`,
    'location-check-campaigns': flags
      ? `One Collection makes ${share(flags.share)} of the height flags: LiDAR canopy ${Math.round(flags.lidar)} m where the map says ${Math.round(flags.map)} m. Without it, approximate locations fail ${share(flags.approx)}, verified ${share(flags.verified)}`
      : 'Location check per Collection',
    'agreement-campaigns': agreement
      ? `The Collection explains ${share(agreement.collection)} of the spread in Method agreement; the platform ${share(agreement.platform)}`
      : 'Method agreement per Collection',
    'canopy-agreement':
      Number.isFinite(eth.short) && Number.isFinite(eth.tall)
        ? `The world canopy map flattens forests: ${m(eth.short)} on forest under 20 m, ${m(eth.tall)} on forest over 40 m`
        : 'Canopy height: LiDAR vs map',
    'rct-agreement': Number.isFinite(rct.TLS)
      ? `RayCloudTools finds SegmentAnyTree’s trees on TLS (F1 ${rct.TLS.toFixed(2)}), barely on drone (${rct.ULS.toFixed(2)}) or mobile scans (${rct.MLS.toFixed(2)})`
      : 'RayCloudTools vs the learned Methods',
    revisits: `${fmtCount(repeat.years)} Datasets have a scan of the same spot from another year, ${fmtCount(repeat.platforms)} from another platform: time series and paired scans nobody has used yet`,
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
