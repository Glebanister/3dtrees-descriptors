const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const grouped = new Intl.NumberFormat('en');

export function fmtCount(n: number): string {
  return grouped.format(n);
}

export function fmtCompact(n: number): string {
  return compact.format(n);
}

/** A descriptor value with sensible precision for its size. */
export function fmtValue(v: number | null | undefined, unit = ''): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '–';
  const a = Math.abs(v);
  let s: string;
  if (unit === '' && Number.isInteger(v) && a >= 1000 && a < 3000) s = String(v); // years
  else if (a >= 10000) s = compact.format(v);
  else if (a >= 100) s = grouped.format(Math.round(v));
  else if (a >= 10) s = v.toFixed(1);
  else if (a >= 0.1 || a === 0) s = v.toFixed(2);
  else s = v.toPrecision(2);
  return unit ? `${s} ${unit}` : s;
}

export function pct(part: number, whole: number): string {
  if (!whole) return '–';
  const p = (100 * part) / whole;
  return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`;
}

export function plural(n: number, noun: string, nouns = `${noun}s`): string {
  return `${fmtCount(n)} ${n === 1 ? noun : nouns}`;
}

/** A label inside a sentence: first letter lowercased, except Method names (proper nouns here) and words like AlphaEarth or UMAP. */
export function lowerFirst(s: string): string {
  return s.startsWith('Method') || /^\S+[A-Z]/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1);
}
