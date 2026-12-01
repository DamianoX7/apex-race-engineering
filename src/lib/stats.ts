// Statistics used across the engineering tools. Methods are documented on the About page.

export const finite = (xs: (number | null | undefined)[]) => xs.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));

export function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Sample standard deviation (n - 1). */
export function sd(xs: number[]): number | null {
  if (xs.length < 2) return null;
  const m = mean(xs)!;
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

/** Median absolute deviation, unscaled. */
export function mad(xs: number[]): number | null {
  const m = median(xs);
  return m === null ? null : median(xs.map(x => Math.abs(x - m)));
}

/** Least-squares line y = a + b·x. */
export function linearFit(xs: number[], ys: number[]): { slope: number; intercept: number; r2: number } | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  const mx = mean(xs.slice(0, n))!, my = mean(ys.slice(0, n))!;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  if (!sxx) return null;
  const slope = sxy / sxx;
  return { slope, intercept: my - slope * mx, r2: syy ? (sxy * sxy) / (sxx * syy) : 1 };
}

/**
 * Outliers by the modified z-score: |x - median| / (1.4826·MAD) > k (default 3).
 * 1.4826 scales MAD to a standard deviation for normally distributed data.
 */
export function outliers(xs: number[], k = 3): boolean[] {
  const m = median(xs), d = mad(xs);
  if (m === null || d === null || d === 0) return xs.map(() => false);
  return xs.map(x => Math.abs(x - m) / (1.4826 * d) > k);
}

/** Start index and SD of the window of `size` consecutive values with the lowest SD. */
export function steadiestWindow(xs: number[], size: number): { start: number; sd: number } | null {
  let best: { start: number; sd: number } | null = null;
  for (let i = 0; i + size <= xs.length; i++) {
    const s = sd(xs.slice(i, i + size));
    if (s !== null && (!best || s < best.sd)) best = { start: i, sd: s };
  }
  return best;
}

export function histogram(xs: number[], bin: number): { from: number; to: number; count: number }[] {
  if (!xs.length) return [];
  const lo = Math.floor(Math.min(...xs) / bin) * bin, hi = Math.max(...xs);
  const bins: { from: number; to: number; count: number }[] = [];
  for (let f = lo; f <= hi; f += bin) bins.push({ from: f, to: f + bin, count: 0 });
  for (const x of xs) bins[Math.min(bins.length - 1, Math.floor((x - lo) / bin))].count++;
  return bins;
}
