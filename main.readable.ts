// Nonogram solver: exact-DP line solving + loopy belief propagation with
// decimation (batch fixing of the most certain cells, with backtracking)
// + exact DFS finisher for small residuals. Work is budgeted by line solves,
// never by the clock, so two runs on one set are byte-identical.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// ---- state for one puzzle ----
let W, H, RC, CC; // width, height, row clues, col clues
let G; // Int8Array grid, 0 unknown, 1 filled, 2 empty
let work = 0; // line solves spent on this puzzle
let nodes = 0;
const BUD_PER_PUZZLE = 400000;
let BUD = 0; // work budget for this puzzle
let OB = false; // budget exhausted flag
let PR = 0; // prior log-odds from density
const R = new Float64Array(70 * 70); // row-factor -> cell log-odds messages
const C = new Float64Array(70 * 70); // col-factor -> cell log-odds messages

// ---- exact line solver (scratch reused) ----
const FW = new Uint8Array(71 * 71);
const BW = new Uint8Array(71 * 72);
const PF = new Int32Array(71);
const PE = new Int32Array(71);
const CE = new Uint8Array(70);
const FM = new Int32Array(71);

// Solve one line exactly: `ln` cells (0/1/2) against `cl` block lengths.
// Writes every cell all consistent placements agree on into `out`.
// Returns 1 ok, 0 contradiction, 2 budget out.
function solveLine(ln, n, cl, out) {
  const k = cl.length;
  if (++work > BUD) { OB = true; return 2; }
  let pf = 0, pe = 0;
  PF[0] = 0; PE[0] = 0;
  for (let i = 0; i < n; i++) { if (ln[i] === 1) pf++; else if (ln[i] === 2) pe++; PF[i + 1] = pf; PE[i + 1] = pe; }
  const w1 = n + 1, w2 = n + 2;
  for (let i = 0; i <= n; i++) FW[i] = PF[i] === 0 ? 1 : 0;
  for (let j = 1; j <= k; j++) FW[j * w1] = 0;
  for (let j = 0; j < k; j++) BW[j * w2 + n] = 0;
  for (let j = 1; j <= k; j++) {
    const len = cl[j - 1], base = j * w1, prev = (j - 1) * w1;
    for (let i = 1; i <= n; i++) {
      let ok = FW[base + i - 1] && ln[i - 1] !== 1 ? 1 : 0;
      const s2 = i - len;
      if (!ok && s2 >= 0 && PE[i] - PE[s2] === 0) {
        ok = j === 1 ? FW[s2] : (s2 >= 1 && ln[s2 - 1] !== 1 && FW[prev + s2 - 1] ? 1 : 0);
      }
      FW[base + i] = ok;
    }
  }
  if (!FW[k * w1 + n]) return 0;
  for (let i = 0; i <= n; i++) BW[k * w2 + i] = PF[n] - PF[i] === 0 ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = cl[j], base = j * w2, nxt = (j + 1) * w2;
    for (let i = n - 1; i >= 0; i--) {
      let ok = ln[i] !== 1 && BW[base + i + 1] ? 1 : 0;
      const e = i + len;
      if (!ok && e <= n && PE[e] - PE[i] === 0) {
        ok = j === k - 1 ? BW[k * w2 + e] : (e < n && ln[e] !== 1 && BW[nxt + e + 1] ? 1 : 0);
      }
      BW[base + i] = ok;
    }
  }
  for (let c = 0; c < n; c++) {
    CE[c] = 0;
    if (ln[c] === 1) continue;
    for (let j = 0; j <= k; j++) {
      if (FW[j * w1 + c] && BW[j * w2 + c + 1]) { CE[c] = 1; break; }
    }
  }
  FM.fill(0, 0, n + 1);
  for (let j = 0; j < k; j++) {
    const len = cl[j], base = j * w1, nxt = (j + 1) * w2;
    for (let s2 = 0; s2 + len <= n; s2++) {
      if (PE[s2 + len] - PE[s2] !== 0) continue;
      const left = j === 0 ? FW[s2] : (s2 >= 1 && ln[s2 - 1] !== 1 && FW[base + s2 - 1] ? 1 : 0);
      if (!left) continue;
      const e = s2 + len;
      const right = j === k - 1 ? BW[k * w2 + e] : (e < n && ln[e] !== 1 && BW[nxt + e + 1] ? 1 : 0);
      if (!right) continue;
      FM[s2]++; FM[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < n; c++) {
    run += FM[c];
    const f = run > 0, e = CE[c] === 1;
    if (!f && !e) return 0;
    out[c] = f && e ? 0 : f ? 1 : 2;
  }
  return 1;
}

const rowBuf = new Int8Array(70);
const rowOut = new Int8Array(70);
const colBuf = new Int8Array(70);

// Line solving to a fixed point on grid `g`, from the dirty lines given
// (all of them when null). Fully determined lines are verified, so a hidden
// contradiction in one is caught. Returns 'solved'|'stuck'|'bad'|'out'.
function propagate(g, rD, cD) {
  const rd = rD ?? new Uint8Array(H).fill(1);
  const cd = cD ?? new Uint8Array(W).fill(1);
  for (let more = true; more;) {
    more = false;
    for (let d = 0; d < 2; d++) {
      const n = d ? H : W, m = d ? W : H, st = d ? W : 1;
      const dirty = d ? cd : rd, od = d ? rd : cd, cl = d ? CC : RC;
      for (let li = 0; li < m; li++) {
        if (!dirty[li]) continue;
        dirty[li] = 0;
        const base = d ? li : li * W;
        for (let i = 0; i < n; i++) rowBuf[i] = g[base + i * st];
        const r = solveLine(rowBuf, n, cl[li], rowOut);
        if (r === 2) return 'out';
        if (r === 0) return 'bad';
        for (let i = 0; i < n; i++) {
          if (rowOut[i] !== rowBuf[i]) { g[base + i * st] = rowOut[i]; od[i] = 1; more = true; }
        }
      }
    }
  }
  for (let i = 0; i < g.length; i++) if (!g[i]) return 'stuck';
  return 'solved';
}

// ---- belief propagation (scratch reused) ----
const BA = new Float64Array(70); // aF
const BB = new Float64Array(70); // aE
const BC = new Int32Array(71); // cF
const BD = new Int32Array(71); // cE
const BP = new Float64Array(71); // pF (finite parts)
const BQ = new Float64Array(71); // pE
const BF = new Float64Array(71 * 71); // log forward DP
const BG = new Float64Array(71 * 72); // log backward DP
const BL = new Float64Array(70); // incoming log-odds
const BM = new Float64Array(70); // outgoing messages

const lse = (a, b) => {
  if (a === -Infinity) return b;
  if (b === -Infinity) return a;
  const m = a > b ? a : b;
  return m + Math.log(Math.exp(a - m) + Math.exp(b - m));
};
const clamp = (v) => v > 12 ? 12 : v < -12 ? -12 : v;

// One line's factor -> cell messages, given incoming log-odds `lam`.
// Writes clamped messages into `msg`. Returns false when infeasible.
function lineMsg(cells, clue, lam, msg) {
  const n = cells.length, k = clue.length;
  BC[0] = 0; BD[0] = 0;
  for (let i = 0; i < n; i++) {
    const c = cells[i];
    if (c === 1) { BA[i] = 0; BB[i] = -Infinity; BC[i + 1] = BC[i] + 1; BD[i + 1] = BD[i]; }
    else if (c === 2) { BA[i] = -Infinity; BB[i] = 0; BC[i + 1] = BC[i]; BD[i + 1] = BD[i] + 1; }
    else {
      const l = clamp(lam[i]);
      BA[i] = -Math.log1p(Math.exp(-l)); BB[i] = -Math.log1p(Math.exp(l));
      BC[i + 1] = BC[i]; BD[i + 1] = BD[i];
    }
  }
  const noE = (a, b) => BD[b] - BD[a] === 0;
  BP[0] = 0; BQ[0] = 0;
  for (let i = 0; i < n; i++) { BP[i + 1] = BP[i] + (BA[i] === -Infinity ? 0 : BA[i]); BQ[i + 1] = BQ[i] + BB[i]; }
  const w1 = n + 1, w2 = n + 2;
  for (let i = 0; i <= (k + 1) * w1; i++) BF[i] = -Infinity;
  for (let i = 0; i <= n; i++) BF[i] = BQ[i];
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    for (let i = 1; i <= n; i++) {
      let v = BB[i - 1] === -Infinity ? -Infinity : BF[j * w1 + i - 1] + BB[i - 1];
      const s = i - len;
      if (s >= 0 && noE(s, i)) {
        const left = j === 1 ? BF[s] : (s >= 1 && BB[s - 1] > -Infinity ? BF[(j - 1) * w1 + s - 1] + BB[s - 1] : -Infinity);
        if (left > -Infinity) v = lse(v, left + (BP[i] - BP[s]));
      }
      BF[j * w1 + i] = v;
    }
  }
  const Z = BF[k * w1 + n];
  if (Z === -Infinity) return false;
  for (let i = 0; i <= (k + 1) * w2; i++) BG[i] = -Infinity;
  let acc = 0;
  for (let i = n; i >= 0; i--) { BG[k * w2 + i] = acc; if (i > 0) acc += BB[i - 1]; }
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    for (let i = n - 1; i >= 0; i--) {
      let v = BB[i] === -Infinity ? -Infinity : BG[j * w2 + i + 1] + BB[i];
      const e = i + len;
      if (e <= n && noE(i, e)) {
        const right = j === k - 1 ? BG[k * w2 + e] : (e < n && BB[e] > -Infinity ? BG[(j + 1) * w2 + e + 1] + BB[e] : -Infinity);
        if (right > -Infinity) v = lse(v, (BP[e] - BP[i]) + right);
      }
      BG[j * w2 + i] = v;
    }
  }
  for (let c = 0; c < n; c++) {
    if (cells[c] !== 0) { msg[c] = 0; continue; }
    let mF = -Infinity;
    for (let j = 0; j < k; j++) {
      const len = clue[j];
      for (let s = 0; s + len <= n; s++) {
        if (s > c || c >= s + len) continue;
        if (!noE(s, s + len)) continue;
        const left = j === 0 ? BF[s] : (s >= 1 && BB[s - 1] > -Infinity ? BF[j * w1 + s - 1] + BB[s - 1] : -Infinity);
        if (left === -Infinity) continue;
        const e = s + len;
        const right = j === k - 1 ? BG[k * w2 + e] : (e < n && BB[e] > -Infinity ? BG[(j + 1) * w2 + e + 1] + BB[e] : -Infinity);
        if (right === -Infinity) continue;
        mF = lse(mF, left + (BP[e] - BP[s]) + right);
      }
    }
    let mE = -Infinity;
    for (let j = 0; j <= k; j++) {
      const a = BF[j * w1 + c], b = BG[j * w2 + c + 1];
      if (a > -Infinity && b > -Infinity) mE = lse(mE, a + BB[c] + b);
    }
    msg[c] = clamp((mF - Z) - (mE - Z) - clamp(lam[c]));
  }
  return true;
}

// Run loopy BP for up to maxIt iterations (damped, warm-started from R/C).
// Returns false when a line turns infeasible.
function bpRun(maxIt) {
  for (let it = 0; it < maxIt; it++) {
    let maxCh = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) { rowBuf[x] = G[y * W + x]; BL[x] = PR + C[y * W + x]; }
      if (!lineMsg(rowBuf.subarray(0, W), RC[y], BL.subarray(0, W), BM.subarray(0, W))) return false;
      for (let x = 0; x < W; x++) {
        const o = R[y * W + x], v = o + (BM[x] - o) * 0.5;
        if (Math.abs(v - o) > maxCh) maxCh = Math.abs(v - o);
        R[y * W + x] = v;
      }
    }
    for (let x = 0; x < W; x++) {
      for (let y = 0; y < H; y++) { colBuf[y] = G[y * W + x]; BL[y] = PR + R[y * W + x]; }
      if (!lineMsg(colBuf.subarray(0, H), CC[x], BL.subarray(0, H), BM.subarray(0, H))) return false;
      for (let y = 0; y < H; y++) {
        const o = C[y * W + x], v = o + (BM[y] - o) * 0.5;
        if (Math.abs(v - o) > maxCh) maxCh = Math.abs(v - o);
        C[y * W + x] = v;
      }
    }
    if (maxCh < 0.02) break;
  }
  return true;
}

// ---- single-cell BP-guided DFS with probing (v11) ----
function trial2(cell, v) {
  const g = G.slice();
  g[cell] = v;
  const rd = new Uint8Array(H), cd = new Uint8Array(W);
  rd[(cell / W) | 0] = 1; cd[cell % W] = 1;
  return { g, st: propagate(g, rd, cd) };
}

function dfs2(d) {
  nodes++;
  if (OB) return false;
  let unk = 0;
  for (let i = 0; i < G.length; i++) if (!G[i]) { unk = 1; break; }
  const st = unk ? 'stuck' : 'solved';
  if (st === 'solved') return true;
  if (st === 'bad' || st === 'out') return false;
  if (d >= 1 && d <= 3) bpRun(8);
  let cell = -1, best = -1, pref = 1;
  for (let i = 0; i < G.length; i++) {
    if (G[i] !== 0) continue;
    const b = PR + R[i] + C[i];
    const ab = Math.abs(b);
    if (ab > best) { best = ab; cell = i; pref = b > 0 ? 1 : 2; }
  }
  const a = trial2(cell, pref);
  const b = trial2(cell, 3 - pref);
  if (a.st === 'bad' && b.st === 'bad') return false;
  if (a.st === 'out' || b.st === 'out') return false;
  if (a.st === 'solved') { G.set(a.g); return true; }
  if (b.st === 'solved') { G.set(b.g); return true; }
  if (a.st === 'bad') { G.set(b.g); return dfs2(d + 1); }
  if (b.st === 'bad') { G.set(a.g); return dfs2(d + 1); }
  for (const t of [a, b]) {
    const save = G.slice();
    G.set(t.g);
    if (dfs2(d + 1)) return true;
    G.set(save);
    if (OB) return false;
  }
  return false;
}

function solvePuzzle(width, height, rows, cols) {
  W = width; H = height; RC = rows; CC = cols;
  G = new Int8Array(W * H);
  work = 0; OB = false; nodes = 0;
  BUD = BUD_PER_PUZZLE;
  R.fill(0); C.fill(0);
  let tot = 0;
  for (const r of rows) for (const b of r) tot += b;
  const d = tot / (W * H);
  PR = Math.log(d / (1 - d));

  BUD = BUD_PER_PUZZLE;
  if (propagate(G, null, null) !== 'solved') { if (W * H > 900) bpRun(40); dfs2(0); }
  const lines = [];
  for (let y = 0; y < H; y++) {
    let s = '';
    for (let x = 0; x < W; x++) s += G[y * W + x] === 1 ? '#' : '.';
    lines.push(s);
  }
  return { text: lines.join('\n') + '\n' };
}

for (const id of readdirSync(I).sort()) {
  const ls = readFileSync(I + '/' + id + '/puzzle.txt', 'utf8').trim().split('\n');
  const [w, h] = ls[0].split(' ').map(Number);
  const rows = [], cols = [];
  for (let y = 0; y < h; y++) rows.push(ls[1 + y] === '0' ? [] : ls[1 + y].split(' ').map(Number));
  for (let x = 0; x < w; x++) cols.push(ls[1 + h + x] === '0' ? [] : ls[1 + h + x].split(' ').map(Number));
  const r = solvePuzzle(w, h, rows, cols);
  mkdirSync(O + '/' + id, { recursive: true });
  writeFileSync(O + '/' + id + '/solution.txt', r.text);
}
