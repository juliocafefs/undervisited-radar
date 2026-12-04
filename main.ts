// Undervisited Radar — Rank the Next Roblox Breakout
//
// Reads one simulated snapshot of game records per input file
// (<id>.in in MAKEFUN_INPUT_DIR, default /input) and writes a ranked
// shortlist of the games under 25,000 visits most likely to pass
// 100,000 visits within the next 30 days to <id>.out in
// MAKEFUN_OUTPUT_DIR (default /output), as {"ranked": [ids]}.
//
// Model (fitted offline on the 12 public practice snapshots shipped
// with the competition kit, weights frozen below):
//   1. Per game, 20 features describe its recent level, the shape of
//      its 14-day visit curve (log-linear trend over the whole window
//      and over its nonzero segment, fit roughness, a terminal-spike
//      penalty), its staying power (favorites share, session length),
//      its size and age, and two "distance to the 100k line" scores.
//      A logistic model turns them into a breakout probability.
//   2. A week-level ridge model reads snapshot aggregates (platform
//      drift of established games, the candidate pool's total and
//      top-end probability mass, counts of clean ramps) and estimates
//      how many breakouts the week holds. Per-game probabilities are
//      rescaled so their sum matches that estimate: the same ranking,
//      calibrated to the kind of week it is.
//   3. The list length (0..10) maximises expected contest points:
//      an empty list earns the nothing-week prize value times the
//      probability that nothing breaks out; a list of length L earns
//      the breakout-test value times its model-expected score under
//      the official discounted-gain formula.
//
// Fully deterministic: no randomness, no clock, no network.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Logistic weights over the 20 features (raw feature space).
const LOG_W = [
  0.2696978648794157, 0.14935447158674015, -0.46414823640071756,
  -0.04810676506359185, -0.9620494969690132, 0.5711905930043083,
  6.7875284282956585, 0.6267314831182776, -0.3139054447568972,
  0.10526514021047535, 0.024504148101718238, 0.06811822567807505,
  -0.30849299716904655, -0.9796721045629936, -0.9192811610581032,
  0.05343615953546347, 0.06905362327568089, 0.004844736485439396,
  -0.007765584809801453, 0.22999868975652385,
];
const LOG_B = -4.533996333373681;
// Week-count ridge weights over [driftEst, lamRaw, top5, nRamp, nStrong, pmax].
const WEEK_W = [
  3.696339577340145, 0.7262794264866542, 1.8810973932028932,
  0.1399797060832028, 0.09789593493613437, 5.678334081793883,
];
const WEEK_B = -11.678260313557498;

const IDEAL = [0];
for (let k = 1; k <= 10; k++) IDEAL.push(IDEAL[k - 1] + 1 / Math.log2(k + 1));

interface GameRec {
  id: string;
  visits: number;
  favorites: number;
  avg_session_min: number;
  days_since_release: number;
  daily_visits: number[];
}

// Least-squares line fit; returns slope, intercept, RMS residual, R^2.
function linfit(xs: number[], ys: number[]): [number, number, number, number] {
  const n = xs.length;
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
  mx /= n; my /= n;
  let sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); }
  const slope = sxx > 0 ? sxy / sxx : 0;
  const inter = my - slope * mx;
  let ss = 0, tt = 0;
  for (let i = 0; i < n; i++) {
    ss += (ys[i] - (inter + slope * xs[i])) ** 2;
    tt += (ys[i] - my) ** 2;
  }
  const r2 = tt > 0 ? 1 - ss / tt : 0;
  return [slope, inter, Math.sqrt(ss / n), r2];
}

// The 20 model features of one eligible game, in LOG_W order.
function gameFeatures(g: GameRec): number[] {
  const d = g.daily_visits;
  const n = d.length;
  const V = g.visits;
  let s3 = 0, s7 = 0;
  for (let i = n - 3; i < n; i++) s3 += d[i];
  for (let i = n - 7; i < n; i++) s7 += d[i];
  const last3 = s3 / 3, last7 = s7 / 7;
  const ys = d.map((x) => Math.log(x + 1));
  const xsAll = d.map((_, i) => i);
  const [slope, inter, resid, r2] = linfit(xsAll, ys);
  const [slope7] = linfit([0, 1, 2, 3, 4, 5, 6], ys.slice(n - 7));
  const nzIdx: number[] = [];
  for (let i = 0; i < n; i++) if (d[i] > 0) nzIdx.push(i);
  const nz = nzIdx.length;
  let sSeg = 0, r2Seg = 0;
  if (nz >= 3) {
    const seg = linfit(nzIdx, nzIdx.map((i) => ys[i]));
    sSeg = seg[0]; r2Seg = seg[3];
  } else {
    r2Seg = 0;
  }
  const head = d.slice(0, 12).sort((a, b) => a - b);
  const base = head[6];
  const end2 = (d[n - 1] + d[n - 2]) / 2;
  const termSpike = nz >= 7 ? Math.log((end2 + 1) / (base + 25)) : 0;
  const favr = g.favorites / Math.max(V, 1);
  const sess = g.avg_session_min;
  let sust = 0;
  if (last3 > 0) {
    let c = 0;
    for (const x of d) if (x >= 0.5 * last3) c++;
    sust = c / n;
  }
  const need = Math.max(100000 - V, 1);
  const r = Math.exp(Math.max(-0.05, Math.min(0.30, slope * 0.7))) - 1;
  const lvl = Math.exp(inter + slope * (n - 1)) - 1;
  let proj = 0, cur = Math.max(lvl, 0);
  for (let t = 0; t < 30; t++) { cur *= 1 + r; proj += cur; }
  const cross = Math.log((V + proj + 1) / 100000);
  const cross3 = Math.log((last3 * 30 + 1) / need);
  let mx = 0;
  for (const x of d) if (x > mx) mx = x;
  return [
    Math.log(last3 + 1), Math.log(last7 + 1), slope, slope7, resid, r2,
    sSeg, r2Seg, termSpike, favr * 100, sess, Math.log(V + 1),
    Math.log(g.days_since_release), nz / n, sust,
    slope * favr * 100, slope * sess / 10, Math.log(mx + 1),
    cross, cross3,
  ];
}

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
}

function rankSnapshot(games: GameRec[]): string[] {
  // Platform drift of established games (second 7 days vs first 7).
  let aEst = 0, bEst = 0;
  for (const g of games) {
    if (g.visits < 25000) continue;
    const d = g.daily_visits;
    for (let i = 0; i < Math.min(7, d.length); i++) aEst += d[i];
    for (let i = 7; i < d.length; i++) bEst += d[i];
  }
  const driftEst = (bEst + 1) / (aEst + 1);

  const cand: { id: string; p: number; f: number[] }[] = [];
  for (const g of games) {
    if (g.visits >= 25000) continue;
    const f = gameFeatures(g);
    let z = LOG_B;
    for (let j = 0; j < 20; j++) z += LOG_W[j] * f[j];
    cand.push({ id: String(g.id), p: sigmoid(z), f });
  }
  if (cand.length === 0) return [];
  const byP = [...cand].sort((x, y) => y.p - x.p || (x.id < y.id ? -1 : 1));
  // A handful of candidates (the brief's worked example is one) gives
  // the week-level calibration nothing to read: just name them all,
  // likeliest first.
  if (cand.length <= 5) return byP.map((c) => c.id);

  let lamRaw = 0, pmax = 0;
  for (const c of cand) { lamRaw += c.p; if (c.p > pmax) pmax = c.p; }
  let top5 = 0;
  for (let i = 0; i < Math.min(5, byP.length); i++) top5 += byP[i].p;
  let nRamp = 0, nStrong = 0;
  const log200 = Math.log(200), log150 = Math.log(150);
  for (const c of cand) {
    if (c.f[6] > 0.12 && c.f[0] > log200) nRamp++;
    if (c.f[2] > 0.15 && c.f[5] > 0.7 && c.f[0] > log150) nStrong++;
  }
  const agg = [driftEst, lamRaw, top5, nRamp, nStrong, pmax];
  let lamHat = WEEK_B;
  for (let j = 0; j < 6; j++) lamHat += WEEK_W[j] * agg[j];
  if (!(lamHat > 0)) lamHat = 0;

  // Rescale probabilities so their sum matches the week's estimate.
  const kappa = lamRaw > 0 ? lamHat / lamRaw : 0;
  const ps = byP.map((c) => Math.min(c.p * kappa, 0.92));

  // Probability that nothing breaks out, under the rescaled model.
  let logP0 = 0;
  for (const p of ps) logP0 += Math.log(1 - Math.min(p, 0.999));
  const p0 = Math.exp(logP0);

  // List length by expected contest points (analytic, plug-in count).
  const that = Math.round(lamHat);
  let bestL = 0, bestPts = 5 * p0, eg = 0;
  const maxL = Math.min(10, ps.length);
  for (let L = 1; L <= maxL; L++) {
    eg += ps[L - 1] / Math.log2(L + 1);
    const nrm = Math.max(L, Math.min(that, 10));
    const pts = 6 * (1 - p0) * (eg / IDEAL[nrm]);
    if (pts > bestPts) { bestPts = pts; bestL = L; }
  }
  // Never stay silent when one candidate is overwhelming.
  if (bestL === 0 && ps.length > 0 && ps[0] >= 0.45) bestL = 1;

  const picks: string[] = [];
  for (let i = 0; i < bestL; i++) picks.push(byP[i].id);
  return picks;
}

function main(): void {
  const files = readdirSync(INPUT_DIR).filter((f) => f.endsWith('.in')).sort();
  for (const file of files) {
    const id = file.slice(0, -3);
    const snap = JSON.parse(readFileSync(join(INPUT_DIR, file), 'utf8'));
    const picks = rankSnapshot(snap.games as GameRec[]);
    writeFileSync(join(OUTPUT_DIR, `${id}.out`), JSON.stringify({ ranked: picks }));
  }
}

main();
