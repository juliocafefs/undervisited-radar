// Undervisited Radar — peramal breakout untuk game kecil.
//
// Idenya sederhana: dari potret 14 hari kunjungan harian, nilai tiap
// game yang masih di bawah 25.000 kunjungan dengan model logistik
// yang sudah dilatih di luar program ini (bobotnya tertanam di bawah),
// lalu sesuaikan panjang daftar jawaban dengan perkiraan jumlah
// breakout minggu itu. Program ini murni deterministik: tidak ada
// acak, jam, atau jaringan — hanya aritmetika dari berkas masukan.

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

// Bobot model logistik per-game (20 fitur) dan biasnya.
const LOG_W: number[] = [
  0.2696978648794157, 0.14935447158674015, -0.46414823640071756,
  -0.04810676506359185, -0.9620494969690132, 0.5711905930043083,
  6.7875284282956585, 0.6267314831182776, -0.3139054447568972,
  0.10526514021047535, 0.024504148101718238, 0.06811822567807505,
  -0.30849299716904655, -0.9796721045629936, -0.9192811610581032,
  0.05343615953546347, 0.06905362327568089, 0.004844736485439396,
  -0.007765584809801453, 0.22999868975652385,
];
const LOG_B = -4.533996333373681;

// Bobot model level-minggu: [drift, lamRaw, top5, nRamp, nStrong, pmax].
const WEEK_W: number[] = [
  3.696339577340145, 0.7262794264866542, 1.8810973932028932,
  0.1399797060832028, 0.09789593493613437, 5.678334081793883,
];
const WEEK_B = -11.678260313557498;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

// Regresi kuadrat terkecil y ~ slope*x + intercept.
// Mengembalikan [slope, intercept, RMS residual, R^2].
// Kasus degenerate ditangani eksplisit: varians x nol -> slope 0,
// varians y nol -> R^2 didefinisikan 0.
function linfit(xs: number[], ys: number[]): [number, number, number, number] {
  const n = xs.length;
  if (n === 0) return [0, 0, 0, 0];
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += xs[i];
    my += ys[i];
  }
  mx /= n;
  my /= n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  const slope = sxx === 0 ? 0 : sxy / sxx;
  const intercept = my - slope * mx;
  let ssRes = 0;
  for (let i = 0; i < n; i++) {
    const r = ys[i] - (slope * xs[i] + intercept);
    ssRes += r * r;
  }
  const rms = Math.sqrt(ssRes / n);
  const r2 = syy === 0 ? 0 : 1 - ssRes / syy;
  return [slope, intercept, rms, r2];
}

function meanOf(values: number[]): number {
  if (values.length === 0) return 0;
  let s = 0;
  for (const v of values) s += v;
  return s / values.length;
}

// ---- Penilaian per game -------------------------------------------------

interface Game {
  id: string;
  visits: number;
  favorites: number;
  avg_session_min: number;
  days_since_release: number;
  daily_visits: number[];
}

interface Scored {
  id: string;
  p: number;
  slope: number;
  r2: number;
  slopeSeg: number;
  last3: number;
}

// Hitung fitur-fitur satu game dan peluang breakout-nya.
// Semua transformasi mengikuti definisi model persis: bekerja di
// skala log untuk kunjungan harian, dengan beberapa potongan fit
// (penuh, 7 hari terakhir, dan hanya hari-hari nonzero).
function scoreGame(g: Game): Scored {
  const d = g.daily_visits;
  const n = d.length;
  const V = g.visits;

  const ys: number[] = new Array(n);
  for (let i = 0; i < n; i++) ys[i] = Math.log(d[i] + 1);

  const xsAll: number[] = new Array(n);
  for (let i = 0; i < n; i++) xsAll[i] = i;
  const full = linfit(xsAll, ys);
  const slope = full[0];
  const inter = full[1];
  const resid = full[2];
  const r2 = full[3];

  // Kemiringan jendela terakhir (maksimal 7 titik), sumbu x dimulai 0.
  const w = Math.min(7, n);
  const xs7: number[] = [];
  const ys7: number[] = [];
  for (let i = 0; i < w; i++) {
    xs7.push(i);
    ys7.push(ys[n - w + i]);
  }
  const slope7 = linfit(xs7, ys7)[0];

  // Fit khusus hari-hari dengan kunjungan > 0.
  const nzIdx: number[] = [];
  for (let i = 0; i < n; i++) if (d[i] > 0) nzIdx.push(i);
  const nz = nzIdx.length;
  let slopeSeg = 0;
  let r2Seg = 0;
  if (nz >= 3) {
    // Sumbu x tetap indeks hari aslinya, bukan urutan titik nonzero,
    // supaya kemiringan segmen sebanding dengan kemiringan penuh.
    const ysSeg = nzIdx.map((i) => ys[i]);
    const seg = linfit(nzIdx, ysSeg);
    slopeSeg = seg[0];
    r2Seg = seg[3];
  }

  const last3 = meanOf(d.slice(Math.max(0, n - 3)));
  const last7 = meanOf(d.slice(Math.max(0, n - 7)));

  // Lonjakan terminal: bandingkan 2 hari terakhir dengan basis yang
  // diambil dari kuantil tengah 12 hari pertama.
  let termSpike = 0;
  if (nz >= 7) {
    const head = d.slice(0, Math.min(12, n)).slice().sort((a, b) => a - b);
    if (head.length > 6) {
      const base = head[6];
      const end2 = meanOf(d.slice(Math.max(0, n - 2)));
      termSpike = Math.log((end2 + 1) / (base + 25));
    }
  }

  const favr = g.favorites / Math.max(V, 1);

  // Keberlanjutan: seberapa sering kunjungan harian mencapai
  // setidaknya separuh level 3 hari terakhir.
  let sust = 0;
  if (last3 > 0) {
    let hit = 0;
    for (let i = 0; i < n; i++) if (d[i] >= 0.5 * last3) hit++;
    sust = n === 0 ? 0 : hit / n;
  }

  // Proyeksi 30 hari: ekstrapolasi level dari fit log, tumbuh dengan
  // laju yang diredam dan dibatasi, lalu lihat apakah totalnya
  // mendekati ambang 100 ribu.
  const rate = Math.exp(clamp(slope * 0.7, -0.05, 0.3)) - 1;
  const lvl = Math.exp(inter + slope * (n - 1)) - 1;
  let cur = Math.max(lvl, 0);
  let proj = 0;
  for (let s = 0; s < 30; s++) {
    cur *= 1 + rate;
    proj += cur;
  }
  const cross = Math.log((V + proj + 1) / 100000);
  const cross3 = Math.log((last3 * 30 + 1) / Math.max(100000 - V, 1));

  let maxD = 0;
  for (let i = 0; i < n; i++) if (d[i] > maxD) maxD = d[i];

  const feats: number[] = [
    Math.log(last3 + 1),
    Math.log(last7 + 1),
    slope,
    slope7,
    resid,
    r2,
    slopeSeg,
    r2Seg,
    termSpike,
    favr * 100,
    g.avg_session_min,
    Math.log(V + 1),
    Math.log(g.days_since_release),
    n === 0 ? 0 : nz / n,
    sust,
    slope * favr * 100,
    (slope * g.avg_session_min) / 10,
    Math.log(maxD + 1),
    cross,
    cross3,
  ];

  let z = LOG_B;
  for (let j = 0; j < feats.length; j++) z += LOG_W[j] * feats[j];
  z = clamp(z, -30, 30);
  const p = 1 / (1 + Math.exp(-z));

  return { id: g.id, p, slope, r2, slopeSeg, last3 };
}

// ---- Level minggu dan pemilihan panjang daftar --------------------------

// Urutkan kandidat dan putuskan berapa banyak yang dikeluarkan.
// Minggu yang terlihat "hidup" (drift platform naik, banyak kandidat
// kuat) layak daftar lebih panjang; minggu sepi lebih baik diam,
// karena daftar kosong bernilai penuh saat tidak ada breakout.
function rankSnapshot(games: Game[]): string[] {
  // Drift platform dari game mapan: total 7 hari kedua vs 7 hari pertama.
  let aEst = 0;
  let bEst = 0;
  for (const g of games) {
    if (g.visits >= 25000) {
      const d = g.daily_visits;
      for (let i = 0; i < d.length; i++) {
        if (i < 7) aEst += d[i];
        else bEst += d[i];
      }
    }
  }
  const driftEst = (bEst + 1) / (aEst + 1);

  const cand: Scored[] = [];
  for (const g of games) {
    if (g.visits < 25000) cand.push(scoreGame(g));
  }
  cand.sort((a, b) => {
    if (b.p !== a.p) return b.p - a.p;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  // Sedikit kandidat: tidak ada yang perlu dikalibrasi, keluarkan semua.
  if (cand.length <= 5) return cand.map((c) => c.id);

  let lamRaw = 0;
  for (const c of cand) lamRaw += c.p;
  const pmax = cand.length > 0 ? cand[0].p : 0;
  let top5 = 0;
  for (let i = 0; i < Math.min(5, cand.length); i++) top5 += cand[i].p;

  const log200 = Math.log(200);
  const log150 = Math.log(150);
  let nRamp = 0;
  let nStrong = 0;
  for (const c of cand) {
    const logLast3 = Math.log(c.last3 + 1);
    if (c.slopeSeg > 0.12 && logLast3 > log200) nRamp++;
    if (c.slope > 0.15 && c.r2 > 0.7 && logLast3 > log150) nStrong++;
  }

  const weekFeats = [driftEst, lamRaw, top5, nRamp, nStrong, pmax];
  let lamHat = WEEK_B;
  for (let j = 0; j < weekFeats.length; j++) lamHat += WEEK_W[j] * weekFeats[j];
  if (!(lamHat > 0)) lamHat = 0;

  // Skalakan peluang per-game agar totalnya sesuai perkiraan minggu.
  const kappa = lamRaw === 0 ? 0 : lamHat / lamRaw;
  const ps: number[] = cand.map((c) => Math.min(c.p * kappa, 0.92));

  let p0 = 1;
  for (const v of ps) p0 *= 1 - Math.min(v, 0.999);

  // Kurva ideal DCG untuk normalisasi pada berbagai panjang.
  const IDEAL: number[] = [0];
  for (let k = 1; k <= 10; k++) {
    IDEAL.push(IDEAL[k - 1] + 1 / Math.log2(k + 1));
  }

  const maxL = Math.min(10, cand.length);
  let bestL = 0;
  let bestVal = 5 * p0;
  for (let L = 1; L <= maxL; L++) {
    let eg = 0;
    for (let i = 1; i <= L; i++) eg += ps[i - 1] / Math.log2(i + 1);
    const nrm = Math.max(L, Math.min(Math.round(lamHat), 10));
    const denom = IDEAL[nrm];
    const val = denom === 0 ? 0 : 6 * (1 - p0) * (eg / denom);
    if (val > bestVal) {
      bestVal = val;
      bestL = L;
    }
  }
  // Pengaman: satu kandidat yang sangat meyakinkan tetap disebut.
  if (bestL === 0 && ps.length > 0 && ps[0] >= 0.45) bestL = 1;

  return cand.slice(0, bestL).map((c) => c.id);
}

// ---- Program utama -------------------------------------------------------

function main(): void {
  const inDir = process.env.MAKEFUN_INPUT_DIR ?? "/input";
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  mkdirSync(outDir, { recursive: true });
  const names = readdirSync(inDir)
    .filter((name) => name.endsWith(".in"))
    .sort();
  for (const name of names) {
    const raw = readFileSync(join(inDir, name), "utf-8");
    const data = JSON.parse(raw) as { games: Game[] };
    const ranked = rankSnapshot(data.games ?? []);
    const outName = name.slice(0, name.length - ".in".length) + ".out";
    writeFileSync(join(outDir, outName), JSON.stringify({ ranked }));
  }
}

main();
