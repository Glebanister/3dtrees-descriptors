import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Shuffle } from 'lucide-react';
import { useSnapshotList } from '@/lib/data';
import { fmtCompact, fmtCount, pct } from '@/lib/format';
import { methodCombo } from '@/lib/meaning';
import { findOutliers } from '@/lib/quality';
import { TOPICS } from '@/lib/registry';
import { useExplore } from '@/state/explore';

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
  const located = all.filter((d) => d.lon != null).length;
  const dens = all
    .filter((d) => d.platform === 'TLS' && d.values.point_density_m2)
    .map((d) => d.values.point_density_m2!)
    .sort((x, y) => x - y);
  const densU = all
    .filter((d) => d.platform === 'ULS' && d.values.point_density_m2)
    .map((d) => d.values.point_density_m2!)
    .sort((x, y) => x - y);
  const ratio = dens.length && densU.length ? dens[dens.length >> 1] / densU[densU.length >> 1] : null;

  /** A headline number per question: what you would learn first. */
  const HEADLINE: Record<string, string> = {
    platforms: `${pct(stats.tls, all.length)} TLS`,
    campaigns: `10 campaigns hold ${pct(top10, all.length)}`,
    where: `${fmtCount(located)} located Datasets`,
    density: ratio ? `TLS ${Math.round(ratio)}× denser than ULS` : 'Density by platform',
    methods: `${fmtCount(stats.both)} with both Methods`,
    flags: `${fmtCount(stats.flagged.size)} Datasets with outlier values`,
  };
  const questions = TOPICS.flatMap((t) => t.questions.map((q) => ({ topic: t, q })));
  const hot = questions.filter(({ q }) => q.hot);
  const coming = TOPICS.filter((t) => t.coming);

  const surprise = () => {
    const pool = stats.outliers.length && Math.random() < 0.6 ? stats.outliers.map((o) => o.dataset) : all;
    const d = pool[Math.floor(Math.random() * pool.length)];
    if (stats.flagged.has(d.id)) navigate('/q/flags');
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
        {hot.map(({ topic, q }) => (
          <Link
            key={q.id}
            to={`/q/${q.id}`}
            className="flex flex-col gap-1.5 rounded-xl border bg-card p-5 transition hover:border-foreground/30 hover:shadow-sm"
          >
            <div className="text-xs text-muted-foreground">{topic.label}</div>
            <div className="text-sm font-medium">{q.title}</div>
            <div className="text-2xl font-semibold tabular-nums">{HEADLINE[q.id]}</div>
            <div className="text-sm text-muted-foreground">{q.intro}</div>
            <div className="mt-auto pt-2 text-sm">
              <span className="inline-flex items-center gap-1 font-medium">
                Open <ArrowRight className="size-3.5" />
              </span>
            </div>
          </Link>
        ))}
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
            <li>Pick one question (here or on the left) and write down a guess first, e.g. “most ULS data is from Europe”.</li>
            <li>
              Click a bar, cell, range or map area to start <strong>selection A</strong>; clicks in other charts narrow it. Start
              B and C on the right to compare groups: every chart shows all three in their colours.
            </li>
            <li>
              Dig deeper: open a View full size, change its settings, pin it to <Link to="/mine" className="link">My dashboard</Link>,
              or download it as a marimo notebook.
            </li>
            <li>
              When you find something, press <strong>Copy link</strong> and share it with one sentence. The link opens the same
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
            First snapshot: metadata and the COPC header only (platform, location, year, Methods, point count, bounding box).
            Canopy, terrain, tree and quality descriptors arrive with the extractor package.
          </p>
          <h3 className="pt-1 font-medium">Changes</h3>
          <p className="text-muted-foreground">No earlier snapshot to compare with yet.</p>
          <h3 className="pt-1 font-medium">Coming</h3>
          <ul className="space-y-1 text-muted-foreground">
            {coming.map((t) => (
              <li key={t.id}>
                <span className="text-foreground">{t.label}:</span> {t.coming}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">All {questions.length} questions are in the left rail, by topic.</p>
        </div>
      </section>
    </div>
  );
}
