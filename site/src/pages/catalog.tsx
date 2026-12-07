import { useEffect, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { ChartFrame, Legend, Segmented } from '@/components/chart-frame';
import { Histogram, histValues, valueDomain } from '@/charts/histogram';
import { Matrix } from '@/charts/matrix';
import { StackedBars, type BarRow } from '@/charts/stacked-bars';
import { WorldMap } from '@/charts/world-map';
import { groupBy } from '@/lib/data';
import { fmtCount, fmtValue, pct, plural } from '@/lib/format';
import {
  LOCATION_HELP,
  LOCATION_LABEL,
  METHOD_COMBO_COLOR,
  METHOD_COMBO_LABEL,
  methodCombo,
  PLATFORM_COLOR,
  PLATFORM_LABEL,
  PLATFORMS,
  SELECTED_COLOR,
} from '@/lib/meaning';
import { findOutliers, OUTLIER_Z, SKEWED_OVERRIDE } from '@/lib/quality';
import type { Dataset } from '@/lib/types';
import { useExplore } from '@/state/explore';

const PAGE = 'catalog';

const SECTIONS = [
  { id: 'composition', label: 'Composition' },
  { id: 'where', label: 'Where' },
  { id: 'sampling', label: 'Density and area' },
  { id: 'campaigns', label: 'Campaigns' },
  { id: 'completeness', label: 'Completeness' },
  { id: 'quality', label: 'Quality' },
];

const QUESTIONS = [
  'Which platform dominates, and does that change if you count area instead of Datasets?',
  'Select the ULS Datasets: where in the world are they?',
  'Which campaigns would dominate a training set picked at random?',
  'Do the Datasets without Method outputs share a platform or a year?',
];

const DIST_OPTIONS = [
  { value: 'point_density_m2', label: 'Density' },
  { value: 'bbox_area_ha', label: 'Area' },
  { value: 'point_count', label: 'Points' },
  { value: 'height_range_m', label: 'Height range' },
] as const;

const platformLegend = PLATFORMS.map((p) => ({ label: PLATFORM_LABEL[p], color: PLATFORM_COLOR[p] }));
const area = (d: Dataset) => d.values.bbox_area_ha ?? 0;
const year = (d: Dataset) => d.values.acquisition_year ?? null;

export function CatalogPage() {
  const { scoped, descriptors, pageControl, setPageControl, openCard } = useExplore();
  const { hash } = useLocation();

  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth' });
  }, [hash]);

  const measureBy = pageControl<'count' | 'area'>(PAGE, 'measure', 'count');
  const distVar = pageControl<string>(PAGE, 'dist', 'point_density_m2');
  const distDesc = descriptors.find((d) => d.id === distVar);
  const distValue = useMemo(() => (d: Dataset) => d.values[distVar], [distVar]);
  const log = (distDesc?.skewed ?? false) || SKEWED_OVERRIDE.has(distVar);
  const measure = measureBy === 'area' ? area : () => 1;
  const unit = measureBy === 'area' ? 'ha' : 'Datasets';

  const byPlatform = useMemo(() => groupBy(scoped, (d) => d.platform), [scoped]);
  const located = scoped.filter((d) => d.lon !== null && d.lat !== null).length;
  const noYear = scoped.filter((d) => year(d) === null).length;
  const noArea = scoped.filter((d) => !d.values.bbox_area_ha).length;
  const audited = scoped.filter((d) => d.audit_grade).length;
  const checked = scoped.filter((d) => (byPlatform.get(d.platform)?.length ?? 0) >= 20).length;

  const methodRows: BarRow[] = PLATFORMS.filter((p) => byPlatform.has(p)).map((p) => {
    const g = groupBy(byPlatform.get(p) ?? [], (d) => methodCombo(d.methods));
    return {
      key: p,
      label: PLATFORM_LABEL[p],
      segments: (['both', 'segmentanytree', 'forestmamba', 'none'] as const).map((k) => ({
        key: k,
        label: METHOD_COMBO_LABEL[k],
        color: METHOD_COMBO_COLOR[k],
        datasets: g.get(k) ?? [],
      })),
    };
  });

  const auditRows: BarRow[] = PLATFORMS.filter((p) => byPlatform.has(p)).map((p) => {
    const g = groupBy(byPlatform.get(p) ?? [], (d) => d.audit_grade ?? 'none');
    return {
      key: p,
      label: PLATFORM_LABEL[p],
      segments: [
        { key: 'A', label: 'Audit grade A', color: '#009E73', datasets: g.get('A') ?? [] },
        { key: 'C', label: 'Audit grade C', color: '#E69F00', datasets: g.get('C') ?? [] },
        { key: 'none', label: 'Not audited', color: '#cbd5e1', datasets: g.get('none') ?? [] },
      ],
    };
  });

  const campaigns = useMemo(() => {
    const g = groupBy(
      scoped.filter((d) => d.collection),
      (d) => d.collection!,
    );
    return [...g.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [scoped]);
  const noCollection = scoped.filter((d) => !d.collection).length;
  const top10 = campaigns.slice(0, 10).reduce((a, [, ds]) => a + ds.length, 0);
  const top15 = campaigns.slice(0, 15).reduce((a, [, ds]) => a + ds.length, 0);
  const campaignRows: BarRow[] = campaigns.slice(0, 15).map(([name, ds]) => {
    const g = groupBy(ds, (d) => d.platform);
    return {
      key: name,
      label: name.length > 46 ? `${name.slice(0, 45)}…` : name,
      title: name,
      segments: PLATFORMS.map((p) => ({ key: p, label: p, color: PLATFORM_COLOR[p], datasets: g.get(p) ?? [] })),
    };
  });

  const tagRows: BarRow[] = useMemo(() => {
    const tags = ['noisy', 'low_point_density', 'man_made_structures', 'single_trees', 'forest_edge', 'row_wise_plantation'];
    return tags.map((t) => {
      const ds = scoped.filter((d) => d.tags.includes(t));
      const g = groupBy(ds, (d) => d.platform);
      return {
        key: t,
        label: t.replaceAll('_', ' '),
        segments: PLATFORMS.map((p) => ({ key: p, label: p, color: PLATFORM_COLOR[p], datasets: g.get(p) ?? [] })),
      };
    });
  }, [scoped]);

  const outliers = useMemo(
    () => findOutliers(scoped, descriptors),
    [scoped, descriptors],
  );

  const distDomain = useMemo(() => valueDomain(scoped, distValue, log), [scoped, distValue, log]);
  const distMissing = scoped.length - histValues(scoped, distValue, log).length;

  if (!scoped.length) {
    return <p className="text-sm text-muted-foreground">No Datasets in this scope. Widen the scope above.</p>;
  }

  return (
    <div className="mx-auto grid max-w-7xl grid-cols-[200px_1fr] gap-8">
      <aside className="sticky top-32 h-fit space-y-6 text-sm">
        <nav className="space-y-1">
          {SECTIONS.map((s) => (
            <a key={s.id} href={`#${s.id}`} className="block text-muted-foreground hover:text-foreground">
              {s.label}
            </a>
          ))}
        </nav>
        <div>
          <div className="mb-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">Questions to try</div>
          <ul className="space-y-2 text-xs">
            {QUESTIONS.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        </div>
      </aside>

      <div className="min-w-0 space-y-6">
        <header>
          <h1 className="text-xl font-semibold">What do we have?</h1>
          <p className="text-sm text-muted-foreground">
            Composition, completeness and quality of {plural(scoped.length, 'Dataset')} in scope. Click any bar or cell to select
            its Datasets; the selection shows in orange on every chart.
          </p>
        </header>

        <ChartFrame
          id="composition"
          title="Which platforms, and how well located?"
          howToRead="Each cell counts Datasets of one platform with one kind of location. Darker = more."
          example={
            <>
              <p>
                Read the TLS row: if “Verified” says 700 and “Approximate” 380, most TLS Datasets can be placed on a map
                reliably, but a third may be kilometres off.
              </p>
              <p className="mt-2">
                Switch to <strong>area</strong> to weigh each Dataset by its bounding-box area: drone (ULS) scans usually cover
                far more ground per Dataset than TLS.
              </p>
            </>
          }
          controls={
            <Segmented
              label="Measure"
              value={measureBy}
              onChange={(v) => setPageControl(PAGE, 'measure', v)}
              options={[
                { value: 'count', label: 'Datasets' },
                { value: 'area', label: 'Area (ha)' },
              ]}
            />
          }
          coverage={
            measureBy === 'area'
              ? { shown: scoped.length - noArea, total: scoped.length, missing: [['without a bounding-box area (count as 0 ha)', noArea]] }
              : { shown: scoped.length, total: scoped.length }
          }
        >
          <Matrix
            datasets={scoped}
            rows={PLATFORMS.filter((p) => byPlatform.has(p)).map((p) => ({ key: p, label: PLATFORM_LABEL[p] }))}
            cols={(['crs_verified_core', 'location_only', 'no_location'] as const).map((k) => ({
              key: k,
              label: LOCATION_LABEL[k],
              help: LOCATION_HELP[k],
            }))}
            row={(d) => d.platform}
            col={(d) => d.location_tier}
            measure={measure}
            unit={unit}
          />
        </ChartFrame>

        <ChartFrame
          title="When were they scanned?"
          howToRead="Datasets per acquisition year, stacked by platform."
          example={<p>A tall ULS block in recent years and none before means drone data is new to the Catalog: older forests are seen only from the ground.</p>}
          coverage={{ shown: scoped.length - noYear, total: scoped.length, missing: [['without an acquisition date', noYear]] }}
        >
          <Legend items={platformLegend} />
          <Histogram
            datasets={scoped}
            value={year}
            group={(d) => d.platform}
            colors={PLATFORM_COLOR}
            groupLabels={PLATFORM_LABEL}
            domain={yearDomain(scoped)}
            bins={Math.max(1, yearDomain(scoped)[1] - yearDomain(scoped)[0])}
            height={170}
          />
        </ChartFrame>

        <ChartFrame
          id="where"
          title="Where are they?"
          howToRead="One point per located Dataset, coloured by platform. Hollow points have approximate locations."
          example={
            <p>
              A dense cluster in Central Europe with few points in the tropics says the Catalog mostly describes temperate
              forest. Drag a box around a region to select it, then see its platforms and years in the other charts.
            </p>
          }
          coverage={{ shown: located, total: scoped.length, missing: [['without a location (local coordinates)', scoped.length - located]] }}
        >
          <Legend items={[...platformLegend.filter((l) => l.label !== PLATFORM_LABEL.unknown), { label: 'Approximate', color: '#888', hollow: true }, { label: 'Selected', color: SELECTED_COLOR }]} />
          <WorldMap datasets={scoped} />
        </ChartFrame>

        <ChartFrame
          id="sampling"
          title="How densely and how widely was each platform scanned?"
          howToRead="One histogram per platform, on one shared axis; skewed values use a log axis."
          example={
            <p>
              On the density view, if TLS peaks near 10,000 pts/m² and ULS near 300, a model trained on TLS sees about 30×
              more detail per square metre than it will on drone data. Density and area come from the COPC bounding box, so
              they are rough: a round plot in a square box looks sparser than it is.
            </p>
          }
          controls={
            <Segmented
              label="Descriptor"
              value={distVar}
              onChange={(v) => setPageControl(PAGE, 'dist', v)}
              options={DIST_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
            />
          }
          coverage={{ shown: scoped.length - distMissing, total: scoped.length, missing: missingReasons(scoped, distVar, log) }}
        >
          <div className="grid grid-cols-2 gap-x-6 gap-y-4">
            {PLATFORMS.filter((p) => byPlatform.has(p)).map((p) => {
              const ds = byPlatform.get(p)!;
              const vals = histValues(ds, distValue, log)
                .map((d) => d.values[distVar]!)
                .sort((a, b) => a - b);
              return (
                <div key={p}>
                  <div className="mb-1 flex items-baseline justify-between text-xs">
                    <span className="font-medium" style={{ color: PLATFORM_COLOR[p] }}>
                      {PLATFORM_LABEL[p]}
                    </span>
                    <span className="text-muted-foreground">
                      median {fmtValue(vals[vals.length >> 1], distDesc?.unit)} · n={fmtCount(vals.length)}
                    </span>
                  </div>
                  <Histogram
                    datasets={ds}
                    value={distValue}
                    unit={distDesc?.unit}
                    log={log}
                    domain={distDomain}
                    colors={{ '': PLATFORM_COLOR[p] }}
                    bins={28}
                    height={110}
                  />
                </div>
              );
            })}
          </div>
        </ChartFrame>

        <ChartFrame
          id="campaigns"
          title="Which campaigns dominate?"
          howToRead="The 15 largest collections by Dataset count, coloured by platform."
          example={
            <p>
              If one collection holds 200 Datasets, those Datasets are not independent: same site, sensor and team. Counting
              them as 200 forests overstates how varied the Catalog is. Here the 10 largest collections hold{' '}
              {pct(top10, scoped.length)} of the Datasets in scope.
            </p>
          }
          coverage={{
            shown: top15,
            total: scoped.length,
            missing: [['in no collection', noCollection]],
            note:
              campaigns.length > 15
                ? `${plural(campaigns.length - 15, 'smaller collection')} (${fmtCount(scoped.length - noCollection - top15)} Datasets) not drawn.`
                : undefined,
          }}
        >
          <p className="mb-2 text-sm">
            The 10 largest collections hold <strong>{pct(top10, scoped.length)}</strong> of the Datasets in scope;{' '}
            {pct(noCollection, scoped.length)} belong to no collection.
          </p>
          <StackedBars rows={campaignRows} labelWidth={330} />
        </ChartFrame>

        <ChartFrame
          id="completeness"
          title="Which Datasets have Method outputs?"
          howToRead="Per platform: Datasets with both Methods, one of them, or none. Bars are shares of the platform."
          coverage={{ shown: scoped.length, total: scoped.length }}
          example={
            <p>
              Only Datasets with both Methods can be compared tree by tree on the Methods page. If MLS has almost none, any
              claim about how the Methods differ says nothing about mobile scans.
            </p>
          }
        >
          <Legend items={(['both', 'segmentanytree', 'forestmamba', 'none'] as const).map((k) => ({ label: METHOD_COMBO_LABEL[k], color: METHOD_COMBO_COLOR[k] }))} />
          <div className="mt-2">
            <StackedBars rows={methodRows} normalize />
          </div>
        </ChartFrame>

        <ChartFrame
          title="Which Datasets were audited?"
          howToRead="Per platform: the audit grade, as shares of the platform."
          coverage={{ shown: scoped.length, total: scoped.length }}
          example={<p>Grades come from the 3Dtrees audit of each Dataset. If a platform is mostly “not audited”, its tags and occlusion values below are thin evidence. “Not audited” is not a judgement.</p>}
        >
          <Legend items={[{ label: 'Grade A', color: '#009E73' }, { label: 'Grade C', color: '#E69F00' }, { label: 'Not audited', color: '#cbd5e1' }]} />
          <div className="mt-2">
            <StackedBars rows={auditRows} normalize />
          </div>
        </ChartFrame>

        <ChartFrame
          id="quality"
          title="What did the audit flag?"
          howToRead="Datasets per audit tag, coloured by platform. Only audited Datasets can carry tags."
          coverage={{ shown: audited, total: scoped.length, missing: [['not audited, so without tags', scoped.length - audited]] }}
          example={<p>“Noisy” Datasets have stray points in the air or below ground; they inflate height range and can mislead tree descriptors.</p>}
        >
          <StackedBars rows={tagRows} labelWidth={170} />
        </ChartFrame>

        <ChartFrame
          title="Which Datasets have outlier values?"
          howToRead={`Values far from their platform's typical range (more than ${OUTLIER_Z} robust deviations). Click a row for the card.`}
          example={
            <p>
              A Dataset with a height range of thousands of metres is not a giant forest: it has points far from the rest, often a
              wrong height datum or a stray echo. The “typical” column is the middle range of the same platform.
            </p>
          }
          coverage={{
            shown: checked,
            total: scoped.length,
            missing: [['on a platform with under 20 Datasets in scope, too few to judge', scoped.length - checked]],
            note: outliers.length > 40 ? `The table lists the 40 strongest of ${fmtCount(outliers.length)} outlier values.` : undefined,
          }}
        >
          {outliers.length === 0 ? (
            <p className="text-sm text-muted-foreground">No outliers in this scope.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-1 font-medium">Dataset</th>
                  <th className="font-medium">Platform</th>
                  <th className="font-medium">Descriptor</th>
                  <th className="text-right font-medium">Value</th>
                  <th className="text-right font-medium">Typical for the platform</th>
                </tr>
              </thead>
              <tbody>
                {outliers.slice(0, 40).map((o) => {
                  const desc = descriptors.find((x) => x.id === o.descriptor);
                  return (
                    <tr
                      key={`${o.dataset.id}-${o.descriptor}`}
                      onClick={() => openCard(o.dataset.id)}
                      className="cursor-pointer border-t hover:bg-muted/50"
                    >
                      <td className="max-w-80 truncate py-1.5">
                        #{o.dataset.id} {o.dataset.collection ?? o.dataset.title}
                      </td>
                      <td>{o.dataset.platform}</td>
                      <td>{desc?.label ?? o.descriptor}</td>
                      <td className="text-right tabular-nums">
                        {fmtValue(o.value, desc?.unit)} <span className="text-xs text-muted-foreground">{o.z > 0 ? 'high' : 'low'}</span>
                      </td>
                      <td className="text-right text-muted-foreground tabular-nums">
                        {fmtValue(o.typicalLow)} – {fmtValue(o.typicalHigh, desc?.unit)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </ChartFrame>
      </div>
    </div>
  );
}

function yearDomain(ds: Dataset[]): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const d of ds) {
    const y = year(d);
    if (y === null) continue;
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  }
  return Number.isFinite(lo) ? [lo, hi + 1] : [2015, 2026];
}

/** Why Datasets lack a usable value for one descriptor, from the snapshot's status notes. */
function missingReasons(ds: Dataset[], descriptor: string, log: boolean): [string, number][] {
  const counts = new Map<string, number>();
  for (const d of ds) {
    const v = d.values[descriptor];
    let reason: string | null = null;
    if (v == null) reason = d.status[descriptor]?.replace(/^not_applicable: /, '') ?? 'not computed';
    else if (log && v <= 0) reason = 'zero, which a log axis cannot show';
    if (reason) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}
