/**
 * Percentile bootstrap confidence intervals for Term Test statistics.
 *
 * Resampling is by cluster (a sentence: the same sentence measured more than once,
 * or in both its TTS and own-recording forms, is one unit of evidence), stratified
 * by dataset, so each replicate keeps every language's share of the sample. Seeded
 * with mulberry32, so a report is reproducible.
 */

export interface BootstrapOptions {
  /** Default 10,000. */
  replicates?: number;
  seed: number;
  /** Two-sided confidence level. Default 0.95. */
  level?: number;
}

/** null when the statistic is undefined on the full sample, or on every replicate. */
export interface BootstrapInterval {
  estimate: number | null;
  low: number | null;
  high: number | null;
}

export interface BootstrapPair<T> {
  a: T;
  b: T;
  cluster: string;
  stratum: string;
}

const DEFAULT_REPLICATES = 10_000;
const DEFAULT_LEVEL = 0.95;

/** mulberry32: a small seeded PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function byKey(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Linear interpolation between order statistics (numpy's default). `sorted` is non-empty. */
function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function clusterBootstrapCI<T>(
  items: T[],
  clusterOf: (t: T) => string,
  stratumOf: (t: T) => string,
  stat: (sample: T[]) => number | null,
  opts: BootstrapOptions,
): BootstrapInterval {
  const replicates = opts.replicates ?? DEFAULT_REPLICATES;
  const level = opts.level ?? DEFAULT_LEVEL;
  const estimate = stat(items);

  // Keys sorted, so the draw depends on the items, not on the order the caller listed them in.
  const strata = new Map<string, Map<string, T[]>>();
  for (const item of items) {
    const stratum = stratumOf(item);
    const cluster = clusterOf(item);
    let clusters = strata.get(stratum);
    if (!clusters) {
      clusters = new Map();
      strata.set(stratum, clusters);
    }
    const members = clusters.get(cluster);
    if (members) members.push(item);
    else clusters.set(cluster, [item]);
  }
  const groups: T[][][] = [...strata.keys()].sort(byKey).map((stratum) => {
    const clusters = strata.get(stratum)!;
    return [...clusters.keys()].sort(byKey).map((c) => clusters.get(c)!);
  });

  const rng = mulberry32(opts.seed);
  const values: number[] = [];
  for (let r = 0; r < replicates; r++) {
    const sample: T[] = [];
    for (const clusters of groups) {
      for (let k = 0; k < clusters.length; k++) {
        const drawn = clusters[Math.floor(rng() * clusters.length)];
        for (const item of drawn) sample.push(item);
      }
    }
    const value = stat(sample);
    if (value !== null && Number.isFinite(value)) values.push(value);
  }

  if (estimate === null || values.length === 0) {
    return { estimate, low: null, high: null };
  }
  values.sort((x, y) => x - y);
  const tail = (1 - level) / 2;
  return {
    estimate,
    low: quantile(values, tail),
    high: quantile(values, 1 - tail),
  };
}

/**
 * Interval for stat(a) - stat(b) over paired measurements, resampling the pairs
 * together so the two sides always see the same clips.
 */
export function pairedBootstrapDifference<T>(
  pairs: BootstrapPair<T>[],
  stat: (xs: T[]) => number | null,
  opts: BootstrapOptions,
): BootstrapInterval {
  const difference = (sample: BootstrapPair<T>[]): number | null => {
    const a = stat(sample.map((p) => p.a));
    const b = stat(sample.map((p) => p.b));
    return a === null || b === null ? null : a - b;
  };
  return clusterBootstrapCI(
    pairs,
    (p) => p.cluster,
    (p) => p.stratum,
    difference,
    opts,
  );
}
