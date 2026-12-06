// Rubik's Cube solver — Herbert Kociemba's two-phase algorithm, written from
// scratch in this build session (no copied solver code). Node 22, no
// dependencies, no network, no clock reads anywhere: every budget is a node
// counter, so two runs on the same input write byte-identical output.
//
// The cube model (faces, corner/edge numbering, the six quarter-turns, the
// facelet layout) is the competition's published definition, the same one the
// checker replays; the search, coordinates, move tables and pruning tables
// below are this file's own implementation of the two-phase algorithm.
//
// Input:  /input/<id>/cube.txt (54-letter facelet string, Kociemba order
//         U,R,F,D,L,B) for ids i001..i010.
// Output: /output/<id>/solution.txt, space-separated moves in the half-turn
//         metric (U, U2 and U' each count as one move).
// Local run: MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// ---------------------------------------------------------------------------
// Cube model (published definition)
// ---------------------------------------------------------------------------
// Faces U,R,F,D,L,B. Corners URF,UFL,ULB,UBR,DFR,DLF,DBL,DRB (0..7).
// Edges UR,UF,UL,UB,DR,DF,DL,DB,FR,FL,BL,BR (0..11).
// A move is face*3+power: power 0 = quarter turn, 1 = half turn, 2 = inverse.
export const MOVE_NAMES = [
  'U', 'U2', "U'", 'R', 'R2', "R'", 'F', 'F2', "F'",
  'D', 'D2', "D'", 'L', 'L2', "L'", 'B', 'B2', "B'",
];
// The six quarter-turns: for each face, the corner/edge permutation and the
// orientation change it applies (cp/co/ep/eo).
const BASIC_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const BASIC_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0], // U
  [2, 0, 0, 1, 1, 0, 0, 2], // R
  [1, 2, 0, 0, 2, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 1, 2, 0, 0, 2, 1, 0], // L
  [0, 0, 1, 2, 0, 0, 2, 1], // B
];
const BASIC_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const BASIC_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // U
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // R
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // L
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1], // B
];

// Facelet layout: facelet f(face, n) = 9 * faceIndex + n - 1.
const fl = (face, n) => 9 * 'URFDLB'.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [fl('U', 9), fl('R', 1), fl('F', 3)], // URF
  [fl('U', 7), fl('F', 1), fl('L', 3)], // UFL
  [fl('U', 1), fl('L', 1), fl('B', 3)], // ULB
  [fl('U', 3), fl('B', 1), fl('R', 3)], // UBR
  [fl('D', 3), fl('F', 9), fl('R', 7)], // DFR
  [fl('D', 1), fl('L', 9), fl('F', 7)], // DLF
  [fl('D', 7), fl('B', 9), fl('L', 7)], // DBL
  [fl('D', 9), fl('R', 9), fl('B', 7)], // DRB
];
const EDGE_FACELET = [
  [fl('U', 6), fl('R', 2)], // UR
  [fl('U', 8), fl('F', 2)], // UF
  [fl('U', 4), fl('L', 2)], // UL
  [fl('U', 2), fl('B', 2)], // UB
  [fl('D', 6), fl('R', 8)], // DR
  [fl('D', 2), fl('F', 8)], // DF
  [fl('D', 4), fl('L', 8)], // DL
  [fl('D', 8), fl('B', 8)], // DB
  [fl('F', 6), fl('R', 4)], // FR
  [fl('F', 4), fl('L', 6)], // FL
  [fl('B', 6), fl('L', 4)], // BL
  [fl('B', 4), fl('R', 6)], // BR
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// A cube in cubie form: { cp, co, ep, eo }.
export function solvedCube() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

// Applies move m (face*3+power) to cubie state c, returning a new state.
// Follows the published multiply: new[to] = old[move[to]].
export function applyMove(c, m) {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  let { cp, co, ep, eo } = c;
  const bcp = BASIC_CP[face];
  const bco = BASIC_CO[face];
  const bep = BASIC_EP[face];
  const beo = BASIC_EO[face];
  for (let t = 0; t < times; t++) {
    const ncp = new Array(8);
    const nco = new Array(8);
    const nep = new Array(12);
    const neo = new Array(12);
    for (let i = 0; i < 8; i++) {
      ncp[i] = cp[bcp[i]];
      nco[i] = (co[bcp[i]] + bco[i]) % 3;
    }
    for (let i = 0; i < 12; i++) {
      nep[i] = ep[bep[i]];
      neo[i] = (eo[bep[i]] + beo[i]) % 2;
    }
    cp = ncp;
    co = nco;
    ep = nep;
    eo = neo;
  }
  return { cp, co, ep, eo };
}

export function applyMoves(c, moves) {
  let out = c;
  for (const m of moves) out = applyMove(out, m);
  return out;
}

export function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// Parses a 54-letter facelet string into cubie form, or null when it names
// no cube. Corner orientation is read off the U/D-coloured facelet.
export function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== 'URFDLB'[i]) return null;
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  const seenC = new Set();
  const seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex(
      (cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2,
    );
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    cp[i] = j;
    co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    ep[i] = j;
    eo[i] = o;
  }
  return { cp, co, ep, eo };
}

// ---------------------------------------------------------------------------
// Coordinates
// ---------------------------------------------------------------------------
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040];
// Binomial coefficients C[n][k] for n <= 12.
const CNK = [];
for (let n = 0; n <= 12; n++) {
  CNK[n] = new Array(13).fill(0);
  CNK[n][0] = 1;
  for (let k = 1; k <= n; k++) CNK[n][k] = CNK[n - 1][k - 1] + CNK[n - 1][k];
}

// Lehmer code of a permutation of 0..n-1.
export function permIndex(p, n) {
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    idx += c * FACT[n - 1 - i];
  }
  return idx;
}

export function permFromIndex(idx, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const p = new Array(n);
  for (let i = 0; i < n; i++) {
    const d = (idx / FACT[n - 1 - i]) | 0;
    idx -= d * FACT[n - 1 - i];
    p[i] = avail.splice(d, 1)[0];
  }
  return p;
}

// Twist: base-3 number of co[0..6] (co[7] is forced). 0..2186.
export function encodeTwist(co) {
  let idx = 0;
  for (let i = 0; i < 7; i++) idx = idx * 3 + co[i];
  return idx;
}
export function decodeTwist(idx) {
  const co = new Array(8);
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = idx % 3;
    sum += co[i];
    idx = (idx / 3) | 0;
  }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}

// Flip: bits of eo[0..10] (eo[11] is forced by parity). 0..2047.
export function encodeFlip(eo) {
  let idx = 0;
  for (let i = 0; i < 11; i++) idx |= eo[i] << i;
  return idx;
}
export function decodeFlip(idx) {
  const eo = new Array(12);
  let sum = 0;
  for (let i = 0; i < 11; i++) {
    eo[i] = (idx >> i) & 1;
    sum += eo[i];
  }
  eo[11] = sum % 2;
  return eo;
}

// Slice: which 4 of the 12 edge positions hold the E-slice edges (8..11),
// ranked as a combination — with the positions counted from the far end, so
// the solved cube (slice edges at positions 8,9,10,11) is coordinate 0,
// the goal of phase 1. 0..494.
export function encodeSlice(ep) {
  const p = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) p.push(i);
  const q = [11 - p[3], 11 - p[2], 11 - p[1], 11 - p[0]];
  return CNK[q[0]][1] + CNK[q[1]][2] + CNK[q[2]][3] + CNK[q[3]][4];
}
export function decodeSlice(idx) {
  const q = [0, 0, 0, 0];
  let rem = idx;
  for (let k = 4; k >= 1; k--) {
    let n = k - 1;
    while (CNK[n + 1][k] <= rem) n++;
    q[k - 1] = n;
    rem -= CNK[n][k];
  }
  return [11 - q[3], 11 - q[2], 11 - q[1], 11 - q[0]];
}

// Corner permutation (phase 2): Lehmer code of cp. 0..40319.
export const encodeCP = (cp) => permIndex(cp, 8);
// U/D edge permutation (phase 2): Lehmer code of ep[0..7]. 0..40319.
export function encodeEPUD(ep) {
  return permIndex(ep.slice(0, 8), 8);
}
// E-slice permutation (phase 2): order of the slice edges in positions 8..11.
// 0..23.
export function encodeSlicePerm(ep) {
  const r = [ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8];
  return permIndex(r, 4);
}

// ---------------------------------------------------------------------------
// Tables (built once at startup, deterministically, from the model above)
// ---------------------------------------------------------------------------
// Phase-1 move tables: [coord * 18 + move]. Phase-2 move tables use only the
// 10 moves of G1 = <U,D,R2,L2,F2,B2>: [coord * 10 + g1index].
export const G1 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U,U2,U',D,D2,D',R2,L2,F2,B2
let TM; // twistMove  [2187*18]
let FM; // flipMove   [2048*18]
let SM; // sliceMove  [495*18]
let CPM; // cpMove    [40320*10]
let EPM; // epMove    [40320*10]
let SPM; // slicePermMove [24*10]
let TS; // twistSlicePrun [2187*495]
let FS; // flipSlicePrun  [2048*495]
let TF; // twistFlipPrun  [2187*2048]: the third phase-1 projection. The
// phase-1 distance is at least the max of the three pairwise projections,
// and the twist-flip one is the tightest on many states, so it prunes the
// phase-1 tree hard — it is what makes the depth-13 enumeration affordable.
let CS; // cpSlicePrun    [40320*24]
let ES; // epSlicePrun    [40320*24]

function buildMoveTables() {
  TM = new Uint16Array(2187 * 18);
  FM = new Uint16Array(2048 * 18);
  SM = new Uint16Array(495 * 18);
  CPM = new Uint16Array(40320 * 10);
  EPM = new Uint16Array(40320 * 10);
  SPM = new Uint16Array(24 * 10);
  const ident = solvedCube();
  for (let t = 0; t < 2187; t++) {
    const c = { ...ident, co: decodeTwist(t) };
    for (let m = 0; m < 18; m++) TM[t * 18 + m] = encodeTwist(applyMove(c, m).co);
  }
  for (let f = 0; f < 2048; f++) {
    const c = { ...ident, eo: decodeFlip(f) };
    for (let m = 0; m < 18; m++) FM[f * 18 + m] = encodeFlip(applyMove(c, m).eo);
  }
  for (let s = 0; s < 495; s++) {
    const pos = decodeSlice(s);
    const placed = new Set(pos);
    // The 4 slice edges (8..11) sit at `pos`; the other 8 edges (0..7) fill
    // the remaining positions in order, so ep stays a permutation.
    const ep = new Array(12);
    let k = 0;
    for (let i = 0; i < 12; i++) if (!placed.has(i)) ep[i] = k++;
    k = 8;
    for (const p of pos) ep[p] = k++;
    const c = { ...ident, ep };
    for (let m = 0; m < 18; m++) SM[s * 18 + m] = encodeSlice(applyMove(c, m).ep);
  }
  for (let cp = 0; cp < 40320; cp++) {
    const c = { ...ident, cp: permFromIndex(cp, 8) };
    for (let g = 0; g < 10; g++) CPM[cp * 10 + g] = encodeCP(applyMove(c, G1[g]).cp);
  }
  for (let e = 0; e < 40320; e++) {
    const ep = permFromIndex(e, 8).concat([8, 9, 10, 11]);
    const c = { ...ident, ep };
    for (let g = 0; g < 10; g++) EPM[e * 10 + g] = encodeEPUD(applyMove(c, G1[g]).ep);
  }
  for (let s = 0; s < 24; s++) {
    const r = permFromIndex(s, 4);
    const ep = [0, 1, 2, 3, 4, 5, 6, 7, 8 + r[0], 8 + r[1], 8 + r[2], 8 + r[3]];
    const c = { ...ident, ep };
    for (let g = 0; g < 10; g++) SPM[s * 10 + g] = encodeSlicePerm(applyMove(c, G1[g]).ep);
  }
}

// Breadth-first distances from the goal coordinate in a two-coordinate
// projection. dist[a*n2+b] = fewest moves to reach (0,0).
function bfsPrune(n1, n2, move1, move2, nMoves) {
  const total = n1 * n2;
  const dist = new Uint8Array(total).fill(255);
  const q = new Int32Array(total);
  let qh = 0;
  let qt = 0;
  dist[0] = 0;
  q[qt++] = 0;
  while (qh < qt) {
    const s = q[qh++];
    const d = dist[s];
    const a = (s / n2) | 0;
    const b = s % n2;
    const base1 = a * nMoves;
    const base2 = b * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const ns = move1[base1 + m] * n2 + move2[base2 + m];
      if (dist[ns] === 255) {
        dist[ns] = d + 1;
        q[qt++] = ns;
      }
    }
  }
  // Any coordinate pair the BFS never reached cannot occur on a real cube;
  // give it 0 so the heuristic stays admissible if it ever shows up.
  for (let i = 0; i < total; i++) if (dist[i] === 255) dist[i] = 0;
  return dist;
}

export function initTables() {
  buildMoveTables();
  TS = bfsPrune(2187, 495, TM, SM, 18);
  FS = bfsPrune(2048, 495, FM, SM, 18);
  TF = bfsPrune(2187, 2048, TM, FM, 18);
  CS = bfsPrune(40320, 24, CPM, SPM, 10);
  ES = bfsPrune(40320, 24, EPM, SPM, 10);
}

export function tableStats() {
  const max = (a) => {
    let m = 0;
    for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i];
    return m;
  };
  return {
    twistSliceMax: max(TS),
    flipSliceMax: max(FS),
    cpSliceMax: max(CS),
    epSliceMax: max(ES),
  };
}

// Test hooks: expose the tables so a test can check them against the kit's
// cube definition (not used by the solver itself).
export function getTables() {
  return { TM, FM, SM, CPM, EPM, SPM, TS, FS, CS, ES };
}

// ---------------------------------------------------------------------------
// Search: IDA* phase 1 into G1, IDA* phase 2 inside G1, length optimisation
// ---------------------------------------------------------------------------
// Budgets are node counts only — never the clock — so the search is a pure
// function of the input cube and the budget constants below.
const ABORT = Symbol('abort'); // global node budget exhausted
const ATTEMPT_CUT = Symbol('attempt-cut'); // one phase-2 attempt over its cap
const TOTAL_NODE_BUDGET = 300000000; // whole set (10 cubes); tune by measurement
const ATTEMPT_NODES = 200000; // cap on a single phase-2 attempt: a phase-2
// search that needs more than this is almost certainly a failing branch;
// cut it and try the next phase-1 solution instead. (A successful attempt
// has its heuristic close to the cap, so it finishes in far fewer nodes.)

let nodes = 0; // nodes spent so far in this run (all cubes)
let p1nodes = 0; // nodes spent in phase-1 search (diagnostics / tuning)
let p2nodes = 0; // nodes spent in phase-2 search (diagnostics / tuning)
export function debugNodes() {
  return { nodes, p1nodes, p2nodes };
}
let nodeLimit = 0; // per-cube node limit
let attemptLimit = Infinity; // per-attempt node limit (phase 2 only)
let bestTotal = 25; // length of the best full solution found for this cube
let bestMoves = null; // best full solution found for the current cube
let startCube = null; // the cube being solved
let tw0 = 0;
let fl0 = 0;
let sl0 = 0;
const moves1 = []; // phase-1 moves of the attempt in progress
const moves2 = []; // phase-2 moves of the attempt in progress

// Phase-2 IDA* from (cp, ep, sp) with an exact depth limit. Returns true
// when the cube is solved at exactly maxDepth (moves land in moves2).
function dfs2(cp, ep, sp, depth, maxDepth, prevFace) {
  ++nodes;
  ++p2nodes;
  if (nodes > nodeLimit) throw ABORT;
  if (nodes > attemptLimit) throw ATTEMPT_CUT;
  const h = Math.max(CS[cp * 24 + sp], ES[ep * 24 + sp]);
  if (depth + h > maxDepth) return false;
  if (h === 0) return depth === maxDepth;
  if (depth >= maxDepth) return false;
  for (let g = 0; g < 10; g++) {
    const m = G1[g];
    const f = (m / 3) | 0;
    if (f === prevFace) continue;
    if (prevFace >= 0 && (f ^ 3) === prevFace && f < prevFace) continue;
    moves2.push(m);
    if (dfs2(CPM[cp * 10 + g], EPM[ep * 10 + g], SPM[sp * 10 + g], depth + 1, maxDepth, f)) {
      return true;
    }
    moves2.pop();
  }
  return false;
}

// Try to finish a phase-1 solution (moves1, length d1) inside G1. Only a
// phase-2 depth strictly below bestTotal - d1 can improve the best, so the
// search runs from the heuristic bound up to that cap and keeps the first
// (shortest) completion it finds.
function tryPhase2(d1) {
  const c = applyMoves(startCube, moves1);
  const cp = encodeCP(c.cp);
  const ep = encodeEPUD(c.ep);
  const sp = encodeSlicePerm(c.ep);
  const h2 = Math.max(CS[cp * 24 + sp], ES[ep * 24 + sp]);
  if (d1 + h2 >= bestTotal) return;
  const cap = bestTotal - 1 - d1;
  attemptLimit = nodes + ATTEMPT_NODES;
  try {
    for (let L2 = h2; L2 <= cap; L2++) {
      moves2.length = 0;
      if (dfs2(cp, ep, sp, 0, L2, -1)) {
        bestTotal = d1 + L2;
        bestMoves = moves1.concat(moves2);
        return;
      }
    }
  } catch (e) {
    if (e === ATTEMPT_CUT) return;
    throw e;
  } finally {
    attemptLimit = Infinity;
  }
}

// Phase-1 IDA*: enumerate every route to G1 (twist/flip/slice all zero) at
// exactly maxDepth, offering each one to phase 2. The search never stops
// at the first solution: it keeps enumerating while budget lasts, because
// a later phase-1 solution may complete much shorter.
function dfs1(tw, fl, sl, depth, maxDepth, prevFace) {
  ++nodes;
  ++p1nodes;
  if (nodes > nodeLimit) throw ABORT;
  const h = Math.max(TS[tw * 495 + sl], FS[fl * 495 + sl], TF[tw * 2048 + fl]);
  if (depth + h > maxDepth) return;
  if (h === 0) {
    if (depth === maxDepth) tryPhase2(depth);
    return;
  }
  if (depth >= maxDepth) return;
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === prevFace) continue;
    if (prevFace >= 0 && (f ^ 3) === prevFace && f < prevFace) continue;
    moves1.push(m);
    dfs1(TM[tw * 18 + m], FM[fl * 18 + m], SM[sl * 18 + m], depth + 1, maxDepth, f);
    moves1.pop();
  }
}

// One cube, one node budget: enumerate phase-1 solutions in order of
// increasing depth and keep the shortest complete solution found. The
// phase-1 depth is capped at 13 — 12 is the diameter of the distance to
// G1, so a 13-move phase 1 is never needed to reach G1, but it can pay
// off: a 13-move phase 1 with a 6-move phase 2 beats every 12+8. The
// depth-13 tree is far too big to enumerate fully (about 14x the depth-12
// tree), so each cube's share of the node budget caps it part-way: the
// cheap depths 7..12 are covered completely first, then depth 13 runs
// until the share runs out — any improving leaf found on the way is kept.
// Also capped at bestTotal - 1, since a longer phase 1 cannot beat the
// best total.
//
// The first call accepts anything up to 24 moves, then only shorter.
export function solveCube(cube, cubeLimit) {
  startCube = cube;
  tw0 = encodeTwist(cube.co);
  fl0 = encodeFlip(cube.eo);
  sl0 = encodeSlice(cube.ep);
  nodeLimit = cubeLimit;
  bestMoves = null;
  bestTotal = 25;
  try {
    const h1 = Math.max(TS[tw0 * 495 + sl0], FS[fl0 * 495 + sl0], TF[tw0 * 2048 + fl0]);
    for (let L = h1; L <= Math.min(13, bestTotal - 1); L++) {
      moves1.length = 0;
      dfs1(tw0, fl0, sl0, 0, L, -1);
    }
  } catch (e) {
    if (e !== ABORT) throw e;
  }
  return bestMoves;
}

// ---------------------------------------------------------------------------
// Driver
// ---------------------------------------------------------------------------
function main() {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  initTables();
  const ids = readdirSync(I).sort();
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const cube = fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
    if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
    // Equal shares of the budget still left, so unused budget rolls forward.
    const share = Math.floor((TOTAL_NODE_BUDGET - nodes) / (ids.length - i));
    const moves = solveCube(cube, nodes + Math.max(share, 1000));
    mkdirSync(join(O, id), { recursive: true });
    if (moves && isSolved(applyMoves(cube, moves))) {
      writeFileSync(join(O, id, 'solution.txt'), moves.map((m) => MOVE_NAMES[m]).join(' ') + '\n');
    } else {
      // Should never happen: an answered cube at 0 points beats a crash.
      writeFileSync(join(O, id, 'solution.txt'), '\n');
    }
  }
}

// Run main() only when this file is the program being executed (not when a
// test imports it to check the model against the kit's cube definition).
if (
  process.argv[1] &&
  (process.argv[1].endsWith('/main.ts') || process.argv[1].endsWith('\\main.ts'))
) {
  main();
}
