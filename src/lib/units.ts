// Unit-of-measure engine. Conversions form a graph; item-specific edges (density, coverage)
// are layered on top of universal edges. Path search is BFS, so chains like
// cuyd -> ton -> bag work when each edge is known.
export type ConversionEdge = { fromUnit: string; toUnit: string; factor: number; itemId?: string | null };

export type ConvertResult =
  | { ok: true; value: number; path: string[] }
  | { ok: false; reason: string };

export function buildGraph(edges: ConversionEdge[], itemId?: string | null) {
  const g = new Map<string, { to: string; f: number }[]>();
  const add = (a: string, b: string, f: number) => {
    if (!g.has(a)) g.set(a, []);
    g.get(a)!.push({ to: b, f });
  };
  for (const e of edges) {
    if (e.itemId && e.itemId !== itemId) continue; // other items' conversions don't apply
    if (!(e.factor > 0)) continue;
    add(e.fromUnit, e.toUnit, e.factor);
    add(e.toUnit, e.fromUnit, 1 / e.factor);
  }
  return g;
}

export function convert(value: number, from: string, to: string, edges: ConversionEdge[], itemId?: string | null): ConvertResult {
  if (from === to) return { ok: true, value, path: [from] };
  const g = buildGraph(edges, itemId);
  const prev = new Map<string, { from: string; f: number }>();
  const q = [from];
  const seen = new Set([from]);
  while (q.length) {
    const u = q.shift()!;
    if (u === to) break;
    for (const { to: v, f } of g.get(u) ?? []) {
      if (seen.has(v)) continue;
      seen.add(v); prev.set(v, { from: u, f }); q.push(v);
    }
  }
  if (!seen.has(to)) return { ok: false, reason: `No conversion from ${from} to ${to}` };
  const path = [to];
  let factor = 1;
  let cur = to;
  while (cur !== from) {
    const p = prev.get(cur)!;
    factor *= p.f; cur = p.from; path.unshift(cur);
  }
  return { ok: true, value: value * factor, path };
}

/** Round a quantity up to a whole multiple of the purchase increment (e.g. whole bags, half-ton loads). */
export function roundUpToIncrement(qty: number, increment: number): number {
  if (!(increment > 0)) return qty;
  // guard against float noise (e.g. 3.0000000001 bags)
  const n = Math.ceil(qty / increment - 1e-9);
  return Math.max(0, n) * increment;
}

export const UNIVERSAL_UNITS: { code: string; name: string; dimension: string }[] = [
  { code: "ea", name: "each", dimension: "COUNT" },
  { code: "lf", name: "linear foot", dimension: "LENGTH" },
  { code: "ft", name: "foot", dimension: "LENGTH" },
  { code: "in", name: "inch", dimension: "LENGTH" },
  { code: "sqft", name: "square foot", dimension: "AREA" },
  { code: "sqyd", name: "square yard", dimension: "AREA" },
  { code: "cuft", name: "cubic foot", dimension: "VOLUME" },
  { code: "cuyd", name: "cubic yard", dimension: "VOLUME" },
  { code: "gal", name: "gallon", dimension: "VOLUME" },
  { code: "lb", name: "pound", dimension: "WEIGHT" },
  { code: "ton", name: "short ton", dimension: "WEIGHT" },
  { code: "hr", name: "hour", dimension: "TIME" },
  { code: "day", name: "day", dimension: "TIME" },
  { code: "bag", name: "bag", dimension: "PACKAGE" },
  { code: "pallet", name: "pallet", dimension: "PACKAGE" },
  { code: "roll", name: "roll", dimension: "PACKAGE" },
  { code: "piece", name: "piece", dimension: "COUNT" },
  { code: "load", name: "truck load", dimension: "PACKAGE" },
  { code: "ls", name: "lump sum", dimension: "COUNT" },
];

export const UNIVERSAL_CONVERSIONS: ConversionEdge[] = [
  { fromUnit: "ft", toUnit: "in", factor: 12 },
  { fromUnit: "lf", toUnit: "ft", factor: 1 },
  { fromUnit: "sqyd", toUnit: "sqft", factor: 9 },
  { fromUnit: "cuyd", toUnit: "cuft", factor: 27 },
  { fromUnit: "ton", toUnit: "lb", factor: 2000 },
  { fromUnit: "day", toUnit: "hr", factor: 8 },
];
