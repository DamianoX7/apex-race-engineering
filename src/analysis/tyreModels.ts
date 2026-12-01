// Tyre degradation model comparison for one stint: linear, piecewise linear and exponential fits of lap time
// against tyre age, compared by AICc so that a more complex model is chosen only when the data clearly support it.
// A fitted curve describes the observed lap-time trend; it becomes a tyre estimate only after fuel correction and
// still includes traffic, track evolution and driver behaviour.

export type ModelName = 'linear' | 'piecewise' | 'exponential';
export type Fit = { model: ModelName; params: Record<string, number>; k: number; n: number; rss: number; r2: number; aicc: number | null; predict: (x: number) => number };
export type Selection = { status: 'ok' | 'insufficient'; fits: Fit[]; selected: Fit | null; reason: string; outliers: number[]; residualSd: number | null };

/** Minimum clean laps: below MIN_LAPS only a description is given; complex models need MIN_COMPLEX each. */
export const MIN_LAPS = 5, MIN_COMPLEX = 10, AICC_MARGIN = 2;

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
function finish(model: ModelName, params: Record<string, number>, k: number, x: number[], y: number[], predict: (v: number) => number): Fit {
  const n = x.length, my = sum(y) / n;
  const rss = sum(y.map((v, i) => (v - predict(x[i])) ** 2)), tss = sum(y.map(v => (v - my) ** 2));
  // k counts fitted coefficients plus the residual variance; AICc needs n > k + 1.
  const kk = k + 1;
  const aicc = n > kk + 1 && rss > 0 ? n * Math.log(rss / n) + 2 * kk + (2 * kk * (kk + 1)) / (n - kk - 1) : null;
  return { model, params, k, n, rss, r2: tss ? 1 - rss / tss : 1, aicc, predict };
}

/** Ordinary least squares y = a + b·x, with the standard error of the slope. */
export function fitLinear(x: number[], y: number[]): Fit | null {
  const n = x.length;
  if (n < 3) return null;
  const mx = sum(x) / n, my = sum(y) / n;
  const sxx = sum(x.map(v => (v - mx) ** 2)), sxy = sum(x.map((v, i) => (v - mx) * (y[i] - my)));
  if (!sxx) return null;
  const b = sxy / sxx, a = my - b * mx;
  const f = finish('linear', { intercept: a, slope: b }, 2, x, y, v => a + b * v);
  f.params.slopeSE = Math.sqrt(f.rss / (n - 2) / sxx);
  return f;
}

/** Least squares for y = Σ βⱼ·fⱼ(x) with two or three basis functions (normal equations, Gaussian elimination). */
function lsq(basis: ((v: number) => number)[], x: number[], y: number[]): number[] | null {
  const m = basis.length, A = Array.from({ length: m }, () => new Array(m + 1).fill(0));
  for (let i = 0; i < x.length; i++) {
    const f = basis.map(g => g(x[i]));
    for (let r = 0; r < m; r++) { for (let c = 0; c < m; c++) A[r][c] += f[r] * f[c]; A[r][m] += f[r] * y[i]; }
  }
  for (let c = 0; c < m; c++) {
    let p = c;
    for (let r = c + 1; r < m; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-12) return null;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < m; r++) if (r !== c) { const q = A[r][c] / A[c][c]; for (let k = c; k <= m; k++) A[r][k] -= q * A[c][k]; }
  }
  return A.map((row, i) => row[m] / row[i]);
}

/** Continuous two-segment fit y = a + s₁·x + (s₂ − s₁)·max(0, x − b); the break b is searched over interior ages. */
export function fitPiecewise(x: number[], y: number[], minSeg = 4): Fit | null {
  const xs = [...new Set(x)].sort((p, q) => p - q);
  let best: Fit | null = null;
  for (const b of xs) {
    if (x.filter(v => v <= b).length < minSeg || x.filter(v => v > b).length < minSeg) continue;
    const beta = lsq([() => 1, v => v, v => Math.max(0, v - b)], x, y);
    if (!beta) continue;
    const [a, s1, d] = beta;
    const f = finish('piecewise', { intercept: a, slope1: s1, slope2: s1 + d, break: b }, 4, x, y, v => a + s1 * v + d * Math.max(0, v - b));
    if (!best || f.rss < best.rss) best = f;
  }
  return best;
}

/** y = a + c·(e^{r·x} − 1): the rate r is searched on a grid (0.005–0.5 per lap), a and c by least squares. */
export function fitExponential(x: number[], y: number[]): Fit | null {
  let best: Fit | null = null;
  for (let r = 0.005; r <= 0.5 + 1e-9; r += 0.005) {
    const beta = lsq([() => 1, v => Math.exp(r * v) - 1], x, y);
    if (!beta) continue;
    const [a, c] = beta, rr = r;
    const f = finish('exponential', { intercept: a, scale: c, rate: rr }, 3, x, y, v => a + c * (Math.exp(rr * v) - 1));
    if (!best || f.rss < best.rss) best = f;
  }
  return best;
}

/**
 * Fits all models the sample size allows and keeps the linear model unless another one lowers AICc by at least
 * AICC_MARGIN. Outliers are residuals of the selected fit beyond 3 × 1.4826 × MAD.
 */
export function selectModel(x: number[], y: number[]): Selection {
  if (x.length < MIN_LAPS) return { status: 'insufficient', fits: [], selected: null, reason: `${x.length} clean laps; at least ${MIN_LAPS} are needed for a fit.`, outliers: [], residualSd: null };
  const lin = fitLinear(x, y);
  const fits = [lin, x.length >= MIN_COMPLEX ? fitPiecewise(x, y) : null, x.length >= MIN_COMPLEX ? fitExponential(x, y) : null].filter((f): f is Fit => !!f);
  if (!lin) return { status: 'insufficient', fits, selected: null, reason: 'Tyre age does not vary within the stint.', outliers: [], residualSd: null };
  let selected = lin, reason = x.length < MIN_COMPLEX ? `Linear: fewer than ${MIN_COMPLEX} clean laps, so more complex models are not fitted.` : 'Linear: no other model lowers AICc by 2 or more.';
  for (const f of fits) {
    if (f === lin || f.aicc === null || lin.aicc === null) continue;
    if (f.aicc <= selected.aicc! - AICC_MARGIN) { selected = f; reason = `${f.model === 'piecewise' ? 'Piecewise linear' : 'Exponential'}: AICc ${(lin.aicc - f.aicc).toFixed(1)} lower than linear.`; }
  }
  const res = x.map((v, i) => y[i] - selected.predict(v));
  const med = [...res].sort((a, b) => a - b)[Math.floor(res.length / 2)];
  const mad = [...res.map(r => Math.abs(r - med))].sort((a, b) => a - b)[Math.floor(res.length / 2)];
  const outliers = mad ? res.map((r, i) => (Math.abs(r - med) / (1.4826 * mad) > 3 ? i : -1)).filter(i => i >= 0) : [];
  return { status: 'ok', fits, selected, reason, outliers, residualSd: Math.sqrt(selected.rss / Math.max(1, x.length - selected.k)) };
}

/** Rate of lap-time change at tyre age x (s/lap) for a fit. */
export function rateAt(f: Fit, x: number): number {
  if (f.model === 'linear') return f.params.slope;
  if (f.model === 'piecewise') return x > f.params.break ? f.params.slope2 : f.params.slope1;
  return f.params.scale * f.params.rate * Math.exp(f.params.rate * x);
}
