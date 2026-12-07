import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Shuffle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSnapshotList } from '@/lib/data';
import { fmtCompact, fmtCount, pct } from '@/lib/format';
import { methodCombo } from '@/lib/meaning';
import { findOutliers } from '@/lib/quality';
import { useExplore } from '@/state/explore';
import { PAGES } from '@/components/shell';

export function HomePage() {
  const { all, descriptors, state, openCard } = useExplore();
  const navigate = useNavigate();
  const list = useSnapshotList();
  const info = list.data?.snapshots.find((s) => s.id === state?.snapshot);

  const stats = useMemo(() => {
    const points = all.reduce((a, d) => a + (d.values.point_count ?? 0), 0);
    const tls = all.filter((d) => d.platform === 'TLS').length;
    const both = all.filter((d) => methodCombo(d.methods) === 'both').length;
    const noLoc = all.filter((d) => d.location_tier === 'no_location').length;
    const approx = all.filter((d) => d.location_tier === 'location_only').length;
    const outliers = findOutliers(all, descriptors);
    const flagged = new Set(outliers.map((o) => o.dataset.id));
    return { points, tls, both, noLoc, approx, outliers, flagged };
  }, [all, descriptors]);

  const ready = (path: string) => PAGES.find((p) => p.path === path)?.ready ?? false;

  const questions = [
    {
      q: 'What do we have?',
      headline: `${pct(stats.tls, all.length)} TLS`,
      detail: 'Platforms, locations, years, density and area, campaigns.',
      to: '/catalog',
    },
    {
      q: 'Where are we missing forests?',
      headline: `${fmtCount(stats.noLoc + stats.approx)} without a verified location`,
      detail: 'Our share of each kind of forest against the world’s.',
      to: '/gaps',
    },
    {
      q: 'How do the Methods differ?',
      headline: `${fmtCount(stats.both)} Datasets with both Methods`,
      detail: 'SegmentAnyTree and ForestMamba on the same points.',
      to: '/methods',
    },
    {
      q: 'Which descriptors are worth shipping?',
      headline: `${descriptors.length} descriptors so far`,
      detail: 'Coverage, failures, spread and redundancy per descriptor.',
      to: '/descriptors',
    },
    {
      q: 'How good is the data?',
      headline: `${fmtCount(stats.flagged.size)} Datasets with outlier values`,
      detail: 'Location quality, odd density or height, audit tags.',
      to: '/catalog#quality',
    },
  ];

  const surprise = () => {
    const pool = stats.outliers.length && Math.random() < 0.6 ? stats.outliers.map((o) => o.dataset) : all;
    const d = pool[Math.floor(Math.random() * pool.length)];
    navigate('/catalog');
    openCard(d.id);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-10">
      <section className="space-y-2">
        <h1 className="text-2xl font-semibold">What does the 3Dtrees Catalog hold, and what is it missing?</h1>
        <p className="text-muted-foreground">
          {fmtCount(all.length)} public, single-file Datasets with {fmtCompact(stats.points)} points. This is the part of the
          Catalog on geos, not all of it: private, multi-file and newer Datasets are missing.
        </p>
      </section>

      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {questions.map((c) => {
          const live = ready(c.to.split('#')[0]);
          const body = (
            <>
              <div className="text-sm font-medium text-muted-foreground">{c.q}</div>
              <div className="text-2xl font-semibold tabular-nums">{c.headline}</div>
              <div className="text-sm text-muted-foreground">{c.detail}</div>
              <div className="mt-auto pt-2 text-sm">
                {live ? (
                  <span className="inline-flex items-center gap-1 font-medium">
                    Open <ArrowRight className="size-3.5" />
                  </span>
                ) : (
                  <span className="text-muted-foreground">Page coming in a later stage</span>
                )}
              </div>
            </>
          );
          return live ? (
            <Link key={c.q} to={c.to} className="flex flex-col gap-1.5 rounded-xl border bg-card p-5 transition hover:border-foreground/30 hover:shadow-sm">
              {body}
            </Link>
          ) : (
            <div key={c.q} className="flex flex-col gap-1.5 rounded-xl border border-dashed bg-card/50 p-5">
              {body}
            </div>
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
      </section>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border bg-card p-5">
          <h2 className="mb-2 font-semibold">How to run a research session</h2>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm">
            <li>Pick one question above and open its page.</li>
            <li>Before you look, write down a guess, e.g. “most ULS data is from Europe”.</li>
            <li>Explore for 30 minutes: narrow the scope, select, open Dataset cards.</li>
            <li>
              When you find something, press <strong>Copy link</strong> and share the link with one sentence. The link opens the
              same view, selection and data for everyone.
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
            First snapshot: metadata and the COPC header only (platform, location, year, Methods, point count, bounding box).
            Canopy, terrain, tree and quality descriptors arrive with the extractor package.
          </p>
          <h3 className="pt-1 font-medium">Changes</h3>
          <p className="text-muted-foreground">No earlier snapshot to compare with yet.</p>
          <h3 className="pt-1 font-medium">Dig deeper in marimo</h3>
          <p className="text-muted-foreground">The marimo kit comes later (3DT-3427).</p>
          <Button variant="outline" size="sm" asChild>
            <Link to="/catalog">Start with the Catalog</Link>
          </Button>
        </div>
      </section>
    </div>
  );
}
