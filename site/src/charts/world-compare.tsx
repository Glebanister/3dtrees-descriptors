import { useState } from 'react';
import { labelOf, type Dim } from '@/lib/dims';
import { pct } from '@/lib/format';
import { fmtRatio, type Shares } from '@/lib/world';
import { choice, localPoint, PICK_HINT, Tip, useWidth, type ChartProps, type TipState } from './common';

interface Props extends ChartProps {
  dim: Dim;
  /** Bins drawn, in order. */
  keys: string[];
  world: Shares;
  catalog: Shares;
  /** Each shown selection's shares, by selection id. */
  setShares: Record<string, Shares>;
}

const BASE = 'var(--base-mark)';
/** Ratios past this many doublings either way are drawn at the edge. */
const MIN_SPAN = 2;
const MAX_SPAN = 5;

/** log2 of ours / world; ±Infinity when one side is empty, null when both are. */
function logRatio(ours: number, world: number): number | null {
  if (!world && !ours) return null;
  if (!world) return Infinity;
  if (!ours) return -Infinity;
  return Math.log2(ours / world);
}

function tickLabel(t: number): string {
  if (t === 0) return 'same';
  return t > 0 ? `×${2 ** t}` : `1/${2 ** -t}`;
}

/**
 * One row per bin: a bar from the "as common as in the world" line, left when the bin is
 * rarer in the Catalog than in the world's forest, right when it is more common. Each
 * selection is a dot on the same scale.
 */
export function WorldCompare({ datasets, sets, onChoose, marks = [], focus, dim, keys, world, catalog, setShares }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);

  const finite = keys.flatMap((k) => {
    const w = world.get(k) ?? 0;
    return [catalog.get(k) ?? 0, ...Object.values(setShares).map((s) => s.get(k) ?? 0)].map((v) => logRatio(v, w)).filter((r): r is number => r != null && Number.isFinite(r));
  });
  const span = Math.min(MAX_SPAN, Math.max(MIN_SPAN, Math.ceil(Math.max(0, ...finite.map(Math.abs)))));
  const ticks = Array.from({ length: 2 * span + 1 }, (_, i) => i - span);

  const labelWidth = Math.min(300, Math.max(110, ...keys.map((k) => labelOf(dim, k).length * 6.2)));
  const textW = 90;
  const barArea = Math.max(0, width - labelWidth - textW - 8);
  const pad = 10;
  const x = (r: number) => labelWidth + pad + ((Math.max(-span, Math.min(span, r)) + span) / (2 * span)) * (barArea - 2 * pad);
  const x0 = x(0);
  const rowH = 22;
  const top = 34;

  return (
    <div ref={ref} className="relative" onMouseLeave={() => setTip(null)}>
      {sets.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-4 rounded-sm" style={{ background: BASE }} /> Catalog
          </span>
          {sets.map((s) => (
            <span key={s.selection.id} className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: s.color }} /> Selection {s.selection.id}
            </span>
          ))}
        </div>
      )}
      {width > 0 && (
        <svg width={width} height={top + keys.length * rowH + 4} role="img" aria-label="How much more or less common each bin is in the Catalog than in the world's forest">
          <text x={x0 - 8} y={10} textAnchor="end" className="fill-foreground text-xs">
            ← rarer than in the world
          </text>
          <text x={x0 + 8} y={10} className="fill-foreground text-xs">
            more common →
          </text>
          <text x={width - textW + 8} y={top - 10} fontSize={10} className="fill-muted-foreground">
            ratio · world
            <title>Catalog share ÷ world share, and the bin's share of the world's forest</title>
          </text>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={top - 6} y2={top + keys.length * rowH} className={t === 0 ? 'stroke-foreground' : 'stroke-border'} strokeWidth={t === 0 ? 1.5 : 1} />
              <text x={x(t)} y={top - 10} textAnchor="middle" className={`text-[10px] tabular-nums ${t === 0 ? 'fill-foreground' : 'fill-muted-foreground'}`}>
                {tickLabel(t)}
              </text>
            </g>
          ))}
          {keys.map((k, i) => {
            const w = world.get(k) ?? 0;
            const c = catalog.get(k) ?? 0;
            const r = logRatio(c, w);
            const label = labelOf(dim, k);
            const items = datasets.filter((d) => dim.of(d).includes(k));
            const picked = marks.filter((mk) => mk.rule.type === 'cats' && mk.rule.dim === dim.key && mk.rule.values.includes(k));
            const focused = focus?.type === 'cats' && focus.dim === dim.key && focus.values.includes(k);
            const pick = (e: React.MouseEvent) => onChoose(choice({ type: 'cats', dim: dim.key, values: [k] }, items.map((d) => d.id), label, e));
            const xr = r == null ? x0 : x(r);
            const under = r != null && r < -1;
            const cy = rowH / 2;
            return (
              <g
                key={k}
                transform={`translate(0, ${top + i * rowH})`}
                className="cursor-pointer"
                onClick={pick}
                onMouseMove={(e) =>
                  setTip({
                    ...localPoint(e, ref.current),
                    content: (
                      <>
                        <div className="font-medium">{label}</div>
                        <div>
                          {pct(w, 1)} of the world’s forest, {pct(c, 1)} of the Catalog ({items.length} Datasets)
                        </div>
                        <div>
                          {!c ? 'Not in the Catalog at all' : !w ? 'Not in the world sample' : c >= w ? `${fmtRatio(c, w)} as common as in the world` : `${fmtRatio(c, w)}: rarer than in the world`}
                        </div>
                        {sets.map((s) => {
                          const v = setShares[s.selection.id]?.get(k) ?? 0;
                          return (
                            <div key={s.selection.id} style={{ color: s.color }}>
                              Selection {s.selection.id}: {pct(v, 1)} of its Datasets ({fmtRatio(v, w)})
                            </div>
                          );
                        })}
                        <div className="text-muted-foreground">{PICK_HINT}</div>
                      </>
                    ),
                  })
                }
              >
                <rect x={0} y={0} width={width} height={rowH - 1} fill="transparent" className={focused ? 'fill-muted' : 'hover:fill-muted/60'} />
                <text x={labelWidth - 8} y={cy} dy="0.35em" textAnchor="end" className="fill-foreground text-xs">
                  {label.length > 46 ? `${label.slice(0, 45)}…` : label}
                  <title>{label}</title>
                </text>
                {r != null && (
                  <rect
                    x={Math.min(x0, xr)}
                    y={cy - 5}
                    width={Math.max(1.5, Math.abs(xr - x0))}
                    height={10}
                    rx={1}
                    fill={BASE}
                    opacity={sets.length ? 0.45 : 0.85}
                  />
                )}
                {r === -Infinity && (
                  <text x={xr - 4} y={cy} dy="0.35em" textAnchor="end" fontSize={10} className="fill-foreground font-medium">
                    none
                  </text>
                )}
                {sets.map((s) => {
                  if (!s.members.size) return null;
                  const rs = logRatio(setShares[s.selection.id]?.get(k) ?? 0, w);
                  return rs == null ? null : <circle key={s.selection.id} cx={x(rs)} cy={cy} r={4.5} fill={s.color} className="stroke-background" strokeWidth={1.5} />;
                })}
                {picked.map((mk, j) => (
                  <rect key={mk.selection} x={labelWidth + 2 + j * 3} y={1 + j * 2} width={barArea - 4 - j * 6} height={rowH - 3 - j * 4} rx={3} fill="none" stroke={mk.color} strokeWidth={2} pointerEvents="none" />
                ))}
                <text x={width - textW + 8} y={cy} dy="0.35em" className="fill-muted-foreground text-xs tabular-nums">
                  <tspan className={under ? 'fill-foreground font-medium' : 'fill-foreground'}>{fmtRatio(c, w)}</tspan>
                  <tspan dx={6} fontSize={10}>
                    {pct(w, 1)}
                    <title>{pct(w, 1)} of the world’s forest</title>
                  </tspan>
                </text>
              </g>
            );
          })}
        </svg>
      )}
      <Tip tip={tip} />
    </div>
  );
}
