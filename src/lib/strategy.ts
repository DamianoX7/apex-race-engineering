// Strategy scenario models. Separate models per championship: F1 and WEC rules never mix.
// Outputs are estimates from the parameters given; they are never race results.

/** Optional cliff (model 2.1): after `cliffAge` laps the lap time grows by an extra `cliffDeg` s per lap. */
export type CompoundModel = { offset: number; deg: number; cliffAge?: number | null; cliffDeg?: number | null };
/** A neutralisation the user places in the race: Safety Car or Virtual Safety Car from `lap` for `laps` laps. */
export type F1Neutral = { kind: 'SC' | 'VSC'; lap: number; laps: number };
export type F1Params = {
  laps: number; basePace: number; pitLoss: number; fuelGain: number; compounds: Record<string, CompoundModel>;
  // Model 2.0 inputs. Absent or empty = not modelled, which reproduces model 1.0 exactly.
  /** Stationary time added to every green-flag stop (s); pitLoss is the pit-lane loss. */
  stopTime?: number;
  scLapTime?: number | null; vscLapTime?: number | null;
  /** Total loss of a stop made on a neutralised lap (s), replacing pitLoss + stopTime. */
  scPitLoss?: number | null; vscPitLoss?: number | null;
  neutral?: F1Neutral[];
  /** Time lost per lap for the first `laps` laps after each stop (s/lap). */
  traffic?: { laps: number; loss: number } | null;
  /** Lap-time change for laps `from`–`to` (s/lap), e.g. a damp spell on the same tyres. */
  weather?: { from: number; to: number; delta: number } | null;
  /** Where the regulatory values come from (document, season). Shown with every result. */
  regSource?: string;
};
export type F1Stint = { compound: string; laps: number };
export type F1StintOut = { compound: string; laps: number; startLap: number; first: number; last: number; mean: number };
export type F1Result = { total: number; stops: number; lapTimes: number[]; issues: string[]; stints: F1StintOut[]; neutralLaps: number; cheapStops: number; pitLossTotal: number; trafficTotal: number };

const DRY = ['SOFT', 'MEDIUM', 'HARD'];

/**
 * Lap time = base + compound offset + degradation × tyre age − fuel gain × (lap − 1), plus traffic and weather
 * terms when given. Each stop adds pit loss + stationary time, or the neutralised-stop loss when the stop lap is
 * neutralised. Neutralised laps take the SC/VSC lap time when it is longer than the modelled lap.
 */
export function simulateF1(p: F1Params, stints: F1Stint[], applyNeutral = true): F1Result {
  const issues: string[] = [];
  const planned = stints.reduce((a, s) => a + s.laps, 0);
  if (planned !== p.laps) issues.push(`Stints cover ${planned} laps; the race is ${p.laps}.`);
  if (stints.some(s => s.laps < 1)) issues.push('Every stint needs at least one lap.');
  const used = new Set(stints.map(s => s.compound));
  const wet = [...used].some(c => !DRY.includes(c));
  // Sporting regulations: in a dry race at least two different dry compounds must be used.
  if (!wet && new Set([...used].filter(c => DRY.includes(c))).size < 2) issues.push('A dry race requires at least two different dry compounds.');
  const missing = [...used].filter(c => !p.compounds[c]);
  if (missing.length) issues.push(`No model for ${missing.join(', ')}.`);
  const neutral = applyNeutral ? (p.neutral ?? []) : [];
  const kindAt = (lap: number) => neutral.find(n => lap >= n.lap && lap < n.lap + n.laps)?.kind ?? null;
  for (const n of neutral) {
    const lt = n.kind === 'SC' ? p.scLapTime : p.vscLapTime, pl = n.kind === 'SC' ? p.scPitLoss : p.vscPitLoss;
    if (!lt || !pl) issues.push(`${n.kind} on lap ${n.lap}: enter the ${n.kind} lap time and the loss of a stop under ${n.kind}.`);
  }
  const lapTimes: number[] = [], out: F1StintOut[] = [];
  let lap = 0, neutralLaps = 0, cheapStops = 0, pitLossTotal = 0, trafficTotal = 0;
  for (const [i, s] of stints.entries()) {
    const m = p.compounds[s.compound] ?? { offset: 0, deg: 0 };
    const startLap = lap + 1, own: number[] = [];
    for (let age = 0; age < s.laps; age++) {
      lap++;
      const kind = kindAt(lap);
      let t = p.basePace + m.offset + m.deg * age - p.fuelGain * (lap - 1);
      if (m.cliffAge != null && m.cliffDeg && age > m.cliffAge) t += m.cliffDeg * (age - m.cliffAge);
      if (i > 0 && p.traffic && age < p.traffic.laps) { t += p.traffic.loss; trafficTotal += p.traffic.loss; }
      if (p.weather && lap >= p.weather.from && lap <= p.weather.to) t += p.weather.delta;
      const slow = kind === 'SC' ? p.scLapTime : kind === 'VSC' ? p.vscLapTime : null;
      if (kind) neutralLaps++;
      if (slow) t = Math.max(t, slow);
      own.push(t);
      let stop = 0;
      if (age === 0 && i > 0) {
        const cheap = kind === 'SC' ? p.scPitLoss : kind === 'VSC' ? p.vscPitLoss : null;
        if (cheap) cheapStops++;
        stop = cheap ?? p.pitLoss + (p.stopTime ?? 0);
        pitLossTotal += stop;
      }
      lapTimes.push(t + stop);
    }
    if (own.length) out.push({ compound: s.compound, laps: s.laps, startLap, first: own[0], last: own.at(-1)!, mean: own.reduce((a, b) => a + b, 0) / own.length });
  }
  return { total: lapTimes.reduce((a, b) => a + b, 0), stops: Math.max(0, stints.length - 1), lapTimes, issues, stints: out, neutralLaps, cheapStops, pitLossTotal, trafficTotal };
}

/** Stint plans with 1–3 stops and evenly split stints, as starting points; none is assumed optimal. */
export function stopTemplates(laps: number, compounds: string[]): { name: string; stints: F1Stint[] }[] {
  const dry = DRY.filter(c => compounds.includes(c));
  const cs = dry.length >= 2 ? dry : compounds;
  if (!cs.length || laps < 4) return [];
  const plan = (stops: number, seq: string[]) => {
    const n = stops + 1, base = Math.floor(laps / n);
    return Array.from({ length: n }, (_, i) => ({ compound: seq[i % seq.length], laps: i === n - 1 ? laps - base * (n - 1) : base }));
  };
  const hardest = cs[cs.length - 1], softest = cs[0], mid = cs[Math.min(1, cs.length - 1)];
  return [
    { name: 'One stop', stints: plan(1, [mid, hardest]) },
    { name: 'Two stops', stints: plan(2, [softest, mid, hardest]) },
    { name: 'Three stops', stints: plan(3, [softest, mid, softest, hardest]) },
  ];
}

/** A WEC neutralisation placed by the user: Safety Car or Full Course Yellow from `startH` hours for `minutes`. */
export type WecNeutral = { kind: 'SC' | 'FCY'; startH: number; minutes: number };
export type WecParams = {
  durationH: number; pitTime: number; driverChange: number; tyreChange: number; maxStintLaps: number;
  minDriveH: number | null; maxDriveH: number | null;
  // Model 2.0 inputs. Absent = not modelled, which reproduces model 1.0 exactly.
  cls?: 'Hypercar' | 'LMGT3';
  /** Fuel service time per lap of fuel added (s/lap); 0 = fuel service included in the stop time. */
  refuelPerLap?: number;
  /** Time lost to multiclass traffic on every green lap (s/lap). */
  trafficLoss?: number;
  neutral?: WecNeutral[];
  scLapTime?: number | null; fcyLapTime?: number | null;
  /** Time saved by a stop made while the race is neutralised (s). */
  neutralStopSaving?: number | null;
  regSource?: string;
};
export type WecDriver = { name: string; lapTime: number };
export type WecScenario = { rotation: number[]; stintLaps: number; tyreEvery: number; neutral?: boolean };
export type WecStintOut = { driver: string; laps: number; start: number; end: number; tyres: boolean };
export type WecResult = { laps: number; stops: number; stints: WecStintOut[]; drive: Record<string, number>; tyreSets: number; issues: string[]; finish: number; timeline: number[]; stopTime: number };

/**
 * Stints of `stintLaps` (capped by maxStintLaps) rotating drivers by index; each stop costs pitTime, plus fuel
 * service for the next stint, driverChange when the driver changes and tyreChange every `tyreEvery` stints.
 * Laps starting inside a neutralisation take the SC/FCY lap time when longer. The race ends with the lap in
 * progress at time expiry.
 */
export function simulateWec(p: WecParams, drivers: WecDriver[], s: WecScenario): WecResult {
  const issues: string[] = [];
  const limit = p.durationH * 3600;
  const per = Math.max(1, Math.min(s.stintLaps, p.maxStintLaps));
  if (s.stintLaps > p.maxStintLaps) issues.push(`Stint length capped at ${p.maxStintLaps} laps.`);
  if (!s.rotation.length || s.rotation.some(i => !drivers[i])) return { laps: 0, stops: 0, stints: [], drive: {}, tyreSets: 0, issues: ['Driver rotation refers to a missing driver.'], finish: 0, timeline: [], stopTime: 0 };
  const neutral = s.neutral === false ? [] : (p.neutral ?? []);
  for (const n of neutral) if (!(n.kind === 'SC' ? p.scLapTime : p.fcyLapTime)) issues.push(`${n.kind} at ${n.startH} h: enter the ${n.kind} lap time.`);
  const kindAt = (t: number) => neutral.find(n => t >= n.startH * 3600 && t < n.startH * 3600 + n.minutes * 60)?.kind ?? null;
  const stints: WecStintOut[] = [], timeline: number[] = [];
  const drive: Record<string, number> = Object.fromEntries(drivers.map(d => [d.name, 0]));
  let t = 0, laps = 0, n = 0, stopTime = 0;
  while (t < limit) {
    const d = drivers[s.rotation[n % s.rotation.length]];
    if (n > 0) {
      const prev = stints[n - 1];
      const tyres = n % Math.max(1, s.tyreEvery) === 0;
      let stop = p.pitTime + (p.refuelPerLap ?? 0) * per + (prev.driver !== d.name ? p.driverChange : 0) + (tyres ? p.tyreChange : 0);
      if (kindAt(t) && p.neutralStopSaving) stop = Math.max(0, stop - p.neutralStopSaving);
      t += stop;
      stopTime += stop;
      stints[n - 1].tyres = tyres;
    }
    const start = t;
    let k = 0;
    while (k < per && t < limit) {
      const kind = kindAt(t);
      const slow = kind === 'SC' ? p.scLapTime : kind === 'FCY' ? p.fcyLapTime : null;
      const green = d.lapTime + (kind ? 0 : (p.trafficLoss ?? 0));
      t += slow ? Math.max(green, slow) : green;
      timeline.push(t);
      k++;
    }
    laps += k;
    drive[d.name] += t - start;
    stints.push({ driver: d.name, laps: k, start, end: t, tyres: false });
    n++;
  }
  for (const d of drivers) {
    const h = drive[d.name] / 3600;
    if (p.minDriveH !== null && h < p.minDriveH) issues.push(`${d.name} drives ${h.toFixed(2)} h, under the ${p.minDriveH} h minimum.`);
    if (p.maxDriveH !== null && h > p.maxDriveH) issues.push(`${d.name} drives ${h.toFixed(2)} h, over the ${p.maxDriveH} h maximum.`);
  }
  return { laps, stops: stints.length - 1, stints, drive, tyreSets: 1 + stints.filter(x => x.tyres).length, issues, finish: t, timeline, stopTime };
}

/** Time at which a scenario completes `laps` laps, for comparing scenarios at equal distance. */
export const timeAtLap = (r: WecResult, laps: number) => (laps >= 1 && laps <= r.timeline.length ? r.timeline[laps - 1] : null);

/** One-at-a-time sensitivity ranges. They are explorations chosen by the user, not measured uncertainty. */
export type F1Ranges = { pit: number; degPct: number; traffic: number; weather: number; scShift: number };
export const F1_RANGES: F1Ranges = { pit: 2, degPct: 25, traffic: 0.5, weather: 1, scShift: 5 };
export type SensRow = { input: string; change: string; basis: 'user-defined range' | 'observed spread'; totals: (number | null)[]; fastest: number | null; rankingChanges: boolean };

const fastestOf = (totals: (number | null)[]) => totals.reduce<number | null>((b, t, i) => (t !== null && (b === null || t < totals[b]!) ? i : b), null);

/**
 * Re-runs every scenario with one input changed at a time and reports each total and whether the fastest entered
 * scenario changes. `degSpread` (25th/75th percentile of observed stint slopes per compound) adds evidence-based rows.
 */
export function f1Sensitivity(p: F1Params, scenarios: { stints: F1Stint[]; neutral?: boolean }[], r: F1Ranges, degSpread?: Record<string, [number, number]>): { base: (number | null)[]; rows: SensRow[] } {
  const run = (q: F1Params) => scenarios.map(s => { const x = simulateF1(q, s.stints, s.neutral !== false); return x.issues.length ? null : x.total; });
  const base = run(p), f0 = fastestOf(base);
  const rows: SensRow[] = [];
  const add = (input: string, change: string, q: F1Params, basis: SensRow['basis'] = 'user-defined range') => { const totals = run(q), f = fastestOf(totals); rows.push({ input, change, basis, totals, fastest: f, rankingChanges: f !== f0 }); };
  const degScale = (k: number) => Object.fromEntries(Object.entries(p.compounds).map(([c, m]) => [c, { ...m, deg: m.deg * k }]));
  add('Pit-lane loss', `−${r.pit} s`, { ...p, pitLoss: Math.max(0, p.pitLoss - r.pit) });
  add('Pit-lane loss', `+${r.pit} s`, { ...p, pitLoss: p.pitLoss + r.pit });
  add('Degradation', `−${r.degPct} %`, { ...p, compounds: degScale(1 - r.degPct / 100) });
  add('Degradation', `+${r.degPct} %`, { ...p, compounds: degScale(1 + r.degPct / 100) });
  if (degSpread && Object.keys(degSpread).length) {
    const at = (k: 0 | 1) => Object.fromEntries(Object.entries(p.compounds).map(([c, m]) => [c, degSpread[c] ? { ...m, deg: degSpread[c][k] } : m]));
    add('Degradation', '25th percentile of observed stint slopes', { ...p, compounds: at(0) }, 'observed spread');
    add('Degradation', '75th percentile of observed stint slopes', { ...p, compounds: at(1) }, 'observed spread');
  }
  const tr = p.traffic ?? { laps: 3, loss: 0 };
  add('Traffic after stops', p.traffic ? `−${r.traffic} s/lap` : `+${r.traffic} s/lap for 3 laps after each stop`, { ...p, traffic: p.traffic ? { ...tr, loss: Math.max(0, tr.loss - r.traffic) } : { laps: tr.laps, loss: r.traffic } });
  if (p.traffic) add('Traffic after stops', `+${r.traffic} s/lap`, { ...p, traffic: { ...tr, loss: tr.loss + r.traffic } });
  if (p.weather) {
    add('Weather lap-time change', `−${r.weather} s/lap`, { ...p, weather: { ...p.weather, delta: p.weather.delta - r.weather } });
    add('Weather lap-time change', `+${r.weather} s/lap`, { ...p, weather: { ...p.weather, delta: p.weather.delta + r.weather } });
  }
  if (p.neutral?.length) {
    add('Safety Car timing', `${r.scShift} laps earlier`, { ...p, neutral: p.neutral.map(n => ({ ...n, lap: Math.max(1, n.lap - r.scShift) })) });
    add('Safety Car timing', `${r.scShift} laps later`, { ...p, neutral: p.neutral.map(n => ({ ...n, lap: Math.min(p.laps, n.lap + r.scShift) })) });
  }
  return { base, rows };
}

export type WecRanges = { pit: number; lap: number; traffic: number; neutralH: number };
export const WEC_RANGES: WecRanges = { pit: 10, lap: 0.5, traffic: 0.5, neutralH: 0.5 };
export type WecSensRow = { input: string; change: string; laps: (number | null)[]; atLaps: (number | null)[]; fastest: number | null; rankingChanges: boolean };

/** WEC one-at-a-time sensitivity: laps completed and time at the common lap count, per scenario. */
export function wecSensitivity(p: WecParams, drivers: WecDriver[], scenarios: WecScenario[], r: WecRanges): { base: WecSensRow; rows: WecSensRow[] } {
  const run = (q: WecParams, ds: WecDriver[], input: string, change: string, f0?: number | null): WecSensRow => {
    const res = scenarios.map(s => simulateWec(q, ds, s));
    const common = Math.min(...res.map(x => x.laps));
    const atLaps = res.map(x => timeAtLap(x, common));
    // Fastest = most laps, then the earliest time at the common lap count.
    const f = res.reduce<number | null>((b, x, i) => (b === null || x.laps > res[b].laps || (x.laps === res[b].laps && (atLaps[i] ?? Infinity) < (atLaps[b] ?? Infinity)) ? i : b), null);
    return { input, change, laps: res.map(x => x.laps), atLaps, fastest: f, rankingChanges: f0 !== undefined && f !== f0 };
  };
  const base = run(p, drivers, 'Base', '—');
  const rows = [
    run({ ...p, pitTime: Math.max(0, p.pitTime - r.pit) }, drivers, 'Stop time', `−${r.pit} s`, base.fastest),
    run({ ...p, pitTime: p.pitTime + r.pit }, drivers, 'Stop time', `+${r.pit} s`, base.fastest),
    run(p, drivers.map(d => ({ ...d, lapTime: d.lapTime - r.lap })), 'Driver lap times', `−${r.lap} s`, base.fastest),
    run(p, drivers.map(d => ({ ...d, lapTime: d.lapTime + r.lap })), 'Driver lap times', `+${r.lap} s`, base.fastest),
    run({ ...p, trafficLoss: Math.max(0, (p.trafficLoss ?? 0) - r.traffic) }, drivers, 'Traffic loss', `−${r.traffic} s/lap`, base.fastest),
    run({ ...p, trafficLoss: (p.trafficLoss ?? 0) + r.traffic }, drivers, 'Traffic loss', `+${r.traffic} s/lap`, base.fastest),
    ...(p.neutral?.length ? [
      run({ ...p, neutral: p.neutral.map(n => ({ ...n, startH: Math.max(0, n.startH - r.neutralH) })) }, drivers, 'SC/FCY timing', `${r.neutralH} h earlier`, base.fastest),
      run({ ...p, neutral: p.neutral.map(n => ({ ...n, startH: n.startH + r.neutralH })) }, drivers, 'SC/FCY timing', `${r.neutralH} h later`, base.fastest),
    ] : []),
  ];
  return { base, rows };
}
