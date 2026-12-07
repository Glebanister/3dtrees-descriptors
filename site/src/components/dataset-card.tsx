import { useMemo } from 'react';
import { ExternalLink, MapPin, TriangleAlert, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { percentileOf, sortedValues } from '@/lib/data';
import { fmtValue } from '@/lib/format';
import { LOCATION_HELP, LOCATION_LABEL, METHOD_LABEL, PLATFORM_COLOR, PLATFORM_LABEL } from '@/lib/meaning';
import type { Dataset, DescriptorDef } from '@/lib/types';
import { useExplore } from '@/state/explore';
import { datasetWarnings } from '@/lib/quality';
import { datasetUrl } from '@/lib/links';


/** The card for one Dataset: who, what, its values against the snapshot, warnings, neighbours. */
export function DatasetCard() {
  const { state, byId, all, descriptors, openCard, openList, openPeek, evaluated, pick } = useExplore();
  const d = state?.card != null ? byId.get(state.card) : undefined;

  const sorted = useMemo(() => new Map(descriptors.map((x) => [x.id, sortedValues(all, x.id)])), [all, descriptors]);
  const neighbours = useMemo(() => (d ? nearest(d, all, descriptors, sorted, 5) : []), [d, all, descriptors, sorted]);

  if (!state || state.card == null) return null;
  if (!d) {
    return (
      <Drawer onClose={() => openCard(null)}>
        <p className="text-sm text-muted-foreground">Dataset #{state.card} is not in this snapshot.</p>
      </Drawer>
    );
  }

  const categories = [...new Set(descriptors.map((x) => x.category))];
  const warnings = datasetWarnings(d);
  const memberOf = evaluated.filter((e) => e.members.has(d.id));
  const active = evaluated.find((e) => e.selection.id === state.active);

  return (
    <Drawer onClose={() => openCard(null)}>
      {state.list && (
        <button className="link text-xs" onClick={() => openList(state.list)}>
          ← Back to the Datasets of selection {state.list}
        </button>
      )}
      {state.peek && (
        <button className="link text-xs" onClick={() => openPeek(state.peek!)}>
          ← Back to {state.peek.title}
        </button>
      )}
      <div className="space-y-1">
        <div className="text-xs text-muted-foreground">Dataset #{d.id}</div>
        <h2 className="text-lg font-semibold leading-snug">{d.collection ?? d.title ?? 'Untitled'}</h2>
        {d.collection && d.title && <div className="truncate text-xs text-muted-foreground">{d.title}</div>}
      </div>

      <div className="flex flex-wrap gap-1.5">
        <Badge style={{ background: PLATFORM_COLOR[d.platform], color: 'white' }}>{PLATFORM_LABEL[d.platform] ?? d.platform}</Badge>
        <Badge variant="outline">{d.acquisition_date ?? 'date unknown'}</Badge>
        <Badge variant="outline" title={LOCATION_HELP[d.location_tier]}>
          <MapPin className="size-3" /> {LOCATION_LABEL[d.location_tier]}
        </Badge>
        {d.methods.map((m) => (
          <Badge key={m} variant="secondary">
            {METHOD_LABEL[m] ?? m}
          </Badge>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm">
          <a href={datasetUrl(d.id)} target="_blank" rel="noreferrer">
            Open in the 3dtrees.earth viewer <ExternalLink className="size-3.5" />
          </a>
        </Button>
        <Button
          size="sm"
          variant="outline"
          title="Adds a hand-picked step to the active selection (or starts one)"
          onClick={() => pick('card', 'Hand-picked', { type: 'ids', ids: [d.id] }, 'widen')}
          style={active ? { borderColor: active.color, color: active.color } : undefined}
        >
          Pick for selection {active?.selection.id ?? 'new'}
        </Button>
      </div>
      {memberOf.length > 0 && (
        <p className="flex flex-wrap gap-x-3 text-xs">
          {memberOf.map((e) => (
            <span key={e.selection.id} style={{ color: e.color }} className="inline-flex items-center gap-1">
              <span className="size-2 rounded-full" style={{ background: e.color }} /> In selection {e.selection.id}
              {e.selection.paused && ' (paused)'}
            </span>
          ))}
        </p>
      )}

      {warnings.length > 0 && (
        <ul className="space-y-1 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs">
          {warnings.map((w) => (
            <li key={w} className="flex gap-1.5">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
              {w}
            </li>
          ))}
        </ul>
      )}

      {categories.map((cat) => (
        <details key={cat} open className="group">
          <summary className="cursor-pointer text-sm font-medium">{cat}</summary>
          <dl className="mt-1.5 space-y-1.5">
            {descriptors
              .filter((x) => x.category === cat)
              .map((x) => {
                const v = d.values[x.id];
                const s = sorted.get(x.id) ?? [];
                const p = v != null ? percentileOf(s, v) : null;
                return (
                  <div key={x.id} className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 text-sm">
                    <dt className="truncate text-muted-foreground" title={x.id}>
                      {x.label}
                    </dt>
                    <dd className="text-right tabular-nums">{v != null ? fmtValue(v, x.unit) : <NotApplicable reason={d.status[x.id]} />}</dd>
                    {p !== null && (
                      <div className="col-span-2 flex items-center gap-2">
                        <div className="h-1 flex-1 rounded bg-muted">
                          <div className="h-1 rounded bg-chart-3" style={{ width: `${Math.max(2, p * 100)}%` }} />
                        </div>
                        <span className="w-36 text-right text-[11px] text-muted-foreground">
                          higher than {Math.round(p * 100)}% of {s.length}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
          </dl>
        </details>
      ))}

      <details className="text-sm">
        <summary className="cursor-pointer font-medium">Record</summary>
        <dl className="mt-1.5 space-y-1 text-xs">
          <Row k="Authors" v={d.authors} />
          <Row k="License" v={d.license} />
          <Row k="Sensor" v={d.sensor} />
          <Row k="Scan pattern" v={d.scan_pattern} />
          <Row k="Coordinate accuracy" v={d.coordinate_accuracy} />
          <Row k="Audit grade" v={d.audit_grade} />
          <Row k="Tags" v={d.tags.join(', ') || null} />
          <Row k="Preprocessing" v={d.preprocessing.join(', ') || null} />
          <Row k="Package" v={d.package} />
        </dl>
        {d.description && <p className="mt-2 text-xs text-muted-foreground">{d.description}</p>}
      </details>

      {neighbours.length > 0 && (
        <div className="text-sm">
          <div className="font-medium">Most similar Datasets</div>
          <p className="text-xs text-muted-foreground">By platform, density, area and height range.</p>
          <ul className="mt-1.5 space-y-0.5">
            {neighbours.map((n) => (
              <li key={n.id}>
                <button className="link text-left text-xs" onClick={() => openCard(n.id)}>
                  #{n.id} {n.collection ?? n.title}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Drawer>
  );
}

function NotApplicable({ reason }: { reason?: string }) {
  return (
    <span className="text-xs text-muted-foreground" title={reason}>
      {reason?.startsWith('not_applicable') ? 'not applicable' : 'missing'}
    </span>
  );
}

function Row({ k, v }: { k: string; v: string | null | undefined }) {
  if (!v) return null;
  return (
    <div className="grid grid-cols-[8rem_1fr] gap-2">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="break-words">{v}</dd>
    </div>
  );
}

function Drawer({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <aside
      aria-label="Dataset card"
      className="sticky top-12 h-[calc(100vh-3rem)] w-[360px] shrink-0 space-y-4 overflow-y-auto border-l bg-background p-5"
    >
      <button aria-label="Close the card" onClick={onClose} className="absolute top-4 right-4 rounded p-1 hover:bg-muted">
        <X className="size-4" />
      </button>
      {children}
    </aside>
  );
}

/** Nearest Datasets on the same platform, by standardized log values of non-Method descriptors. */
function nearest(d: Dataset, all: Dataset[], descriptors: DescriptorDef[], sorted: Map<string, number[]>, k: number) {
  const keys = descriptors.filter((x) => x.basis !== 'method' && x.id !== 'acquisition_year' && !x.id.includes('occlusion')).map((x) => x.id);
  const t = (id: string, v: number) => {
    const skewed = descriptors.find((x) => x.id === id)?.skewed;
    return skewed ? Math.log10(Math.max(v, 1e-9)) : v;
  };
  const spread = new Map(
    keys.map((id) => {
      const s = (sorted.get(id) ?? []).map((v) => t(id, v));
      const q = (f: number) => s[Math.floor(f * (s.length - 1))] ?? 0;
      return [id, q(0.75) - q(0.25) || 1];
    }),
  );
  const dist = (o: Dataset) => {
    let sum = 0;
    let n = 0;
    for (const id of keys) {
      const a = d.values[id];
      const b = o.values[id];
      if (a == null || b == null) continue;
      sum += ((t(id, a) - t(id, b)) / spread.get(id)!) ** 2;
      n++;
    }
    return n ? Math.sqrt(sum / n) : Infinity;
  };
  return all
    .filter((o) => o.id !== d.id && o.platform === d.platform)
    .map((o) => ({ o, s: dist(o) }))
    .sort((a, b) => a.s - b.s)
    .slice(0, k)
    .map((x) => x.o);
}
