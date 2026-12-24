#!/usr/bin/env node
// ドパブロック 盤の道具：盤を作り、機械で解き、条件に合うものを選んで src/engine/boards.js に書き出す。
//
//   node tools/boards.mjs --check            入っている全部の盤を条件（docs/api.md 2.5節）で確かめ、盤ごとに1行出す
//   node tools/boards.mjs --make --seed N    盤を作って選び、src/engine/boards.js に書き出す（--seed を省くと 1）
//       --workers N                          並べて回す数（省くと CPU の数）。いくつでも結果は同じ
//       --min-taps N                         ドパモードで、でたらめに押して消し切るまでのタップの平均が N 回以上の盤から選ぶ
//                                            （省くと config.boardGen.dopa.minMeanTaps。それより小さくはできない）
//       --dry                                候補の表だけを出し、書き出さない
//
// 終了コード: 0 合格・書き出した / 1 条件に合わない盤がある・候補が足りない / 2 使い方の間違い
//
// - 盤を解く計算は、ここにだけ置く（src/ に入れない。遊んでいる端末では解かない。D-011）
// - 規則は Dopa.board を呼び、ここではやり直さない
// - つれだしは「どの位置で見るか」で連れていく相手が変わるので、盤の条件は必ず { alone: true }（つれだしなし）で確かめる（D-005）
// - 同じシードなら同じファイルになる。探すのを打ち切るのは回数で決め、時間では決めない
//
// M1 は、手ざわりの試作の6面（通常は面の表の1〜3、ドパモードは3つ）だけを作る。
// 関数（solveAlone・tapsOut・findPar・findBigChain・randomTaps など）は、テストと tools/sim.mjs も使う（docs/api.md 9.5節）。

import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_FILE = join(HERE, '..', 'src', 'engine', 'boards.js');
const loadEngine = () => createRequire(import.meta.url)('../tests/helpers/engine.js').loadEngine();

// ---------------------------------------------------------------------------
// 探す手間の数（ゲームの数値ではない。盤の条件の数は config.boardGen と config.runs）
// ---------------------------------------------------------------------------
const EFFORT = {
  alone: 400, // solveAlone：1個出すまでに調べる盤の数の上限
  par: 1000, // findPar：1手ごとに残す盤の数
  parMax: 16, // findPar：手数の上限
  chain: 3000, // findBigChain：1手ごとに残す盤の数
  chainFinish: 60, // findBigChain：大連鎖のあと消し切れるかを見るとき、1手ごとに残す盤の数
  chainTries: 200, // findBigChain：消し切れるかを見る大連鎖の数の上限
  rough: { par: 60, chain: 60 }, // ふるいにかけるとき（多くの盤を速く見る）
};

const SAME = { alone: true };

// ---------------------------------------------------------------------------
// 盤を解く小道具
// ---------------------------------------------------------------------------
// 同じ形の盤を1つにまとめるための名前（同じ色・同じ大きさのブロックは入れ替わっても同じ盤）
function keyOf(board) {
  const parts = board.blocks.map((b) => b.color + b.w + b.h + '@' + (b.y * board.w + b.x));
  return parts.sort().join('|');
}

// 1手で行ける盤の全部。[{ id, to, board, chain }]
function nexts(Dopa, board, options) {
  const out = [];
  for (const b of board.blocks) {
    for (const p of Dopa.board.reach(board, b.id)) {
      if (p.steps === 0) continue;
      const r = Dopa.board.move(board, b.id, p, options);
      out.push({ id: b.id, to: { x: p.x, y: p.y }, board: r.board, chain: r.chain });
    }
  }
  return out;
}

function trail(node) {
  const moves = [];
  for (let n = node; n.from; n = n.from) moves.push({ id: n.id, to: n.to });
  return moves.reverse();
}

// くっついている同じ色のかたまりの大きさの一覧
function clumpSizes(board) {
  const rest = board.blocks.slice();
  const sizes = [];
  while (rest.length) {
    const group = [rest.pop()];
    for (let i = 0; i < group.length; i += 1) {
      const a = group[i];
      for (let j = rest.length - 1; j >= 0; j -= 1) {
        const b = rest[j];
        if (a.color !== b.color) continue;
        const gapX = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w);
        const gapY = Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h);
        if ((gapX === 0 && gapY < 0) || (gapY === 0 && gapX < 0)) group.push(...rest.splice(j, 1));
      }
    }
    sizes.push(group.length);
  }
  return sizes;
}

// 小さいほど、早く消し切れそうな盤（探す順を決めるだけで、答えの正しさには関係しない）
const nearClear = (board) => clumpSizes(board).length * 2 + board.blocks.length;
// 小さいほど、大きい連鎖が起きそうな盤
const nearChain = (board) => -clumpSizes(board).reduce((sum, n) => sum + n * n, 0);

function pickBest(nodes, score, width) {
  if (nodes.length <= width) return nodes;
  return nodes
    .map((node, i) => ({ node, i, s: score(node.board) }))
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .slice(0, width)
    .map((v) => v.node);
}

// 始めに、触らなくても出られるブロックがあるか
export function startsMoving(Dopa, board) {
  return board.blocks.some((b) => Dopa.board.exitFrom(board, b.id) !== null);
}

// つれだしなしで解けるか。1個出すまでを幅優先で探し、出たらそこから続ける
// （つれだしなしなら、何かが出て解けなくなることはないので、戻って探し直さなくてよい。企画書4節）
export function solveAlone(Dopa, board, { limit = EFFORT.alone } = {}) {
  let node = { board, from: null };
  while (node.board.blocks.length) {
    const seen = new Set([keyOf(node.board)]);
    const queue = [node];
    let found = null;
    for (let i = 0; i < queue.length && i < limit && !found; i += 1) {
      for (const n of nexts(Dopa, queue[i].board, SAME)) {
        const child = { ...n, from: queue[i] };
        if (n.chain > 0) {
          found = child;
          break;
        }
        const key = keyOf(n.board);
        if (seen.has(key)) continue;
        seen.add(key);
        queue.push(child);
      }
    }
    if (!found) return { ok: false, moves: null };
    node = found;
  }
  return { ok: true, moves: trail(node) };
}

// つれだしなしで、タップだけで消し切れるか。1つの順で消し切れれば、どの順でも消し切れる（docs/api.md 2.5節）
export function tapsOut(Dopa, board) {
  let now = board;
  while (now.blocks.length) {
    const next = now.blocks.find((b) => Dopa.board.reach(now, b.id).some((p) => p.exit));
    if (!next) return false;
    now = Dopa.board.tap(now, next.id, SAME).board;
  }
  return true;
}

// つれだしありで消し切る、いちばん少ない手数（見つけた中で）。{ par, moves } か null
export function solveShort(Dopa, board, { width = EFFORT.par, maxMoves = EFFORT.parMax } = {}) {
  if (!board.blocks.length) return { par: 0, moves: [] };
  const seen = new Set([keyOf(board)]);
  let layer = [{ board, from: null }];
  for (let depth = 1; depth <= maxMoves; depth += 1) {
    const found = [];
    for (const node of layer) {
      for (const n of nexts(Dopa, node.board)) {
        const child = { ...n, from: node };
        if (!n.board.blocks.length) return { par: depth, moves: trail(child) };
        if (depth === maxMoves) continue;
        const key = keyOf(n.board);
        if (seen.has(key)) continue;
        seen.add(key);
        found.push(child);
      }
    }
    if (!found.length) return null;
    layer = pickBest(found, nearClear, width);
  }
  return null;
}

export function findPar(Dopa, board, options) {
  const found = solveShort(Dopa, board, options);
  return found && found.par;
}

// つれだしありで maxMoves 手以内に消し切る解き方のうち、見つけた中で最大の連鎖がいちばん大きいもの。
// 途中の1手で起きる連鎖を大きい順に並べ、そのあと残りの手数で消し切れるかを見る
export function findBigChain(Dopa, board, { maxMoves, width = EFFORT.chain, finish = EFFORT.chainFinish }) {
  const seen = new Set([keyOf(board)]);
  const best = new Map(); // 大連鎖のあとの盤 → いちばんよい来かた
  let layer = [{ board, from: null }];
  for (let depth = 1; depth <= maxMoves && layer.length; depth += 1) {
    const found = [];
    for (const node of layer) {
      for (const n of nexts(Dopa, node.board)) {
        const child = { ...n, from: node, depth };
        const key = keyOf(n.board);
        if (n.chain > 0) {
          const old = best.get(key);
          if (!old || n.chain > old.chain) best.set(key, child);
        }
        if (seen.has(key) || !n.board.blocks.length) continue;
        seen.add(key);
        found.push(child);
      }
    }
    // 半分は早く消し切れそうな盤、半分は大きいかたまりのある盤を残す
    const half = Math.ceil(width / 2);
    const clear = pickBest(found, nearClear, half);
    const kept = new Set(clear);
    layer = clear.concat(pickBest(found.filter((n) => !kept.has(n)), nearChain, half));
  }
  const tries = [...best.values()].sort((a, b) => b.chain - a.chain || a.board.blocks.length - b.board.blocks.length || a.depth - b.depth);
  for (const node of tries.slice(0, EFFORT.chainTries)) {
    const rest = solveShort(Dopa, node.board, { width: finish, maxMoves: maxMoves - node.depth });
    if (!rest) continue;
    const moves = trail(node).concat(rest.moves);
    return { maxChain: maxChainOf(Dopa, board, moves), moves };
  }
  // 大連鎖が続かなかったら、いちばん短い解き方の中の最大の連鎖
  const short = solveShort(Dopa, board, { maxMoves });
  if (!short) return null;
  return { maxChain: maxChainOf(Dopa, board, short.moves), moves: short.moves };
}

// 解き方を順に指したときの、最大の連鎖（消し切れなければ null）
export function maxChainOf(Dopa, board, moves, options) {
  let now = board;
  let max = 0;
  for (const m of moves) {
    const r = Dopa.board.move(now, m.id, m.to, options);
    if (r.error) return null;
    max = Math.max(max, r.chain);
    now = r.board;
  }
  return now.blocks.length ? null : max;
}

// でたらめのタップを n 回（k 回めのシードは seed + k）。残っているブロックから同じ確率で選んで押し、出なければ選び直す
export function randomTaps(Dopa, board, { n, seed }) {
  let cleared = 0;
  let chains = 0;
  let taps = 0;
  const tapChains = [];
  for (let k = 0; k < n; k += 1) {
    const rng = Dopa.rng.create(seed + k);
    let now = board;
    let max = 0;
    let stuck = new Set(); // いまの盤で、押しても出なかったブロック
    while (now.blocks.length && stuck.size < now.blocks.length) {
      const id = rng.pick(now.blocks).id;
      if (stuck.has(id)) continue;
      const r = Dopa.board.tap(now, id);
      if (r.blocked) {
        stuck.add(id);
        continue;
      }
      now = r.board;
      stuck = new Set();
      taps += 1;
      tapChains.push(r.chain);
      max = Math.max(max, r.chain);
    }
    if (!now.blocks.length) cleared += 1;
    chains += max;
  }
  return { cleared, meanMaxChain: chains / n, meanTaps: taps / n, tapChains };
}

// 「ほとんどのタップで3個以上が出る」盤の物差し（D-016）。chain 個以上を「たくさん出た」とする。
// tapShare：でたらめに押したとき（randomTaps の tapChains）、たくさん出たタップの割合。
// openShare：始めの盤で、押すとたくさん出るブロックの割合（道がなくて出ないブロックは、出ないほうに数える）
export function steadiness(Dopa, board, tapChains, chain) {
  const many = (list) => list.filter((n) => n >= chain).length / list.length;
  return { tapShare: many(tapChains), openShare: many(board.blocks.map((b) => Dopa.board.tap(board, b.id).chain || 0)) };
}

// ---------------------------------------------------------------------------
// 盤の条件（docs/api.md 2.5節の表。数は config.boardGen と config.runs）
// ---------------------------------------------------------------------------
const ID_FORM = { normal: /^n\d{3}$/, dopa: /^d\d{3}$/ };

// 盤1つの、条件に合わないところの一覧（なければ空）。kind は 'normal' ／ 'dopa'
export function checkBoard(Dopa, kind, data) {
  const shape = [...Dopa.board.problems(data)];
  if (shape.length) return shape; // 形が崩れた盤は、解いてみない
  const out = [];
  const board = Dopa.board.fromData(data);
  const sameSize = Dopa.config.runs[kind].stages.filter((s) => s.w === data.w && s.h === data.h && s.colors === data.exits.length);
  if (!sameSize.length) out.push('この大きさと色の数の面がない');
  if (startsMoving(Dopa, board)) out.push('始めに、触らなくても出られるブロックがある');
  if (!solveAlone(Dopa, board).ok) out.push('つれだしなしで解けない（決めた回数まで探して見つからない）');
  if (kind === 'normal') {
    const par = findPar(Dopa, board);
    if (par !== data.par) out.push('par が ' + data.par + ' なのに、' + (par === null ? '解き方が見つからない' : par + '手で解ける'));
    if (sameSize.length && !sameSize.some((s) => data.par >= s.par[0] && data.par <= s.par[1])) out.push('最短手数 ' + data.par + ' の面がない');
    return out;
  }
  const { minBlocks, minMeanChain, minMeanTaps, tapRuns, tapSeed, steady } = Dopa.config.boardGen.dopa;
  if (data.par !== null) out.push('ドパモードの盤の par が null でない');
  if (data.blocks.length < minBlocks) out.push('ブロックが ' + data.blocks.length + '個（' + minBlocks + '個以上）');
  if (!tapsOut(Dopa, board)) out.push('つれだしなしのタップだけでは消し切れない');
  const taps = randomTaps(Dopa, board, { n: tapRuns, seed: tapSeed });
  if (taps.cleared < tapRuns) out.push('でたらめのタップで消し切れたのが ' + taps.cleared + '/' + tapRuns + '回');
  if (taps.meanMaxChain < minMeanChain) out.push('最大の連鎖の平均が ' + taps.meanMaxChain.toFixed(2) + '（' + minMeanChain + '以上）');
  if (taps.meanTaps < minMeanTaps) out.push('消し切るまでのタップの平均が ' + taps.meanTaps.toFixed(2) + '回（' + minMeanTaps + '回以上）');
  if (steady.boards.includes(data.id)) {
    const { tapShare, openShare } = steadiness(Dopa, board, taps.tapChains, steady.chain);
    if (tapShare < steady.minTapShare) out.push(steady.chain + '個以上出るタップの割合が ' + tapShare.toFixed(2) + '（' + steady.minTapShare + '以上）');
    if (openShare < steady.minOpenShare) out.push('始めに押すと' + steady.chain + '個以上出るブロックの割合が ' + openShare.toFixed(2) + '（' + steady.minOpenShare + '以上）');
  }
  return out;
}

// 入っている盤の全部。[{ kind, data, problems }]
export function checkAll(Dopa, boards = Dopa.boards) {
  const rows = [];
  const seen = new Set();
  for (const kind of ['normal', 'dopa']) {
    for (const data of boards[kind]) {
      const problems = checkBoard(Dopa, kind, data);
      if (!ID_FORM[kind].test(data.id)) problems.push('id の形が正しくない');
      if (seen.has(data.id)) problems.push('id が重なっている');
      seen.add(data.id);
      rows.push({ kind, data, problems });
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// 盤を作る（--make）
// ---------------------------------------------------------------------------
// M1 で作る面。fill はブロックの割合（企画書10節「企画のときの試算」の表：通常は70〜75%、ドパモードは85%）、
// tries は作ってみる盤の数、chunk は1回にまとめて回す数（結果には関係しない）、ids は選んだ盤に付ける id（この数だけ選ぶ）。
// steady の組は「ほとんどのタップで3個以上が出る」盤（D-016）で、id は config.boardGen.dopa.steady.boards。
// でたらめに作るだけではほとんど見つからないので、くっつきやすく置き（cling はその確率）、よいほうから少しずつ直す（improve）
const SETS = [
  { name: '通常1', kind: 'normal', stage: 0, fill: [0.7, 0.75], tries: 6000, chunk: 60, ids: ['n001'] },
  { name: '通常2', kind: 'normal', stage: 1, fill: [0.7, 0.75], tries: 6000, chunk: 60, ids: ['n002'] },
  { name: '通常3', kind: 'normal', stage: 2, fill: [0.7, 0.75], tries: 3000, chunk: 20, ids: ['n003'] },
  { name: 'ドパモード', kind: 'dopa', stage: 0, fill: [0.8, 0.9], tries: 600000, chunk: 5000, ids: ['d001'] },
  { name: 'ドパモード（ほとんど3個以上）', kind: 'dopa', stage: 0, fill: [0.8, 0.9], tries: 600000, chunk: 5000, steady: true, cling: 0.6 },
];
const MIN_CANDIDATES = 30; // 面ごとに、条件に合う盤がこれだけ集まってから選ぶ（T-103 の完了条件5）
const EXTRA_MOVES = 2; // 大連鎖の解き方は、最短手数＋この手数まで（同上）
const FINALISTS = 24; // ふるいのあと、手間をかけて測り直す盤の数
const IMPROVED = 120; // steady の組で、少しずつ直す盤の数
const OPEN_WEIGHT = 0.5; // steady の組のよさ ＝ 3個以上出るタップの割合 ＋ 始めに押すと3個以上出るブロックの割合 × これ
const FULL_BLOCKS = 15; // steady の組で、よさが同じならブロックが多いほうを選ぶ。この数より多くても差をつけない
const MISSES = 40; // ブロックを置く場所が続けて見つからなければ、あきらめて作り直す

// 辺でくっつく同じ色のブロックがあるか（blocks は盤のデータの形）
function hasMate(blocks, [color, x, y, w, h]) {
  return blocks.some(([c, bx, by, bw, bh]) => {
    const gapX = Math.max(x, bx) - Math.min(x + w, bx + bw);
    const gapY = Math.max(y, by) - Math.min(y + h, by + bh);
    return c === color && ((gapX === 0 && gapY < 0) || (gapY === 0 && gapX < 0));
  });
}

// 盤のデータを1つ作る（置けなければ null）。出口は、色ごとに別の辺に置く。
// cling を付けると、その確率で、くっつく相手のいる色を選ぶ（付けなければ乱数を引かない）
function makeData(Dopa, rng, { w, h, colors }, fill, cling = 0) {
  const { shapes, boardGen } = Dopa.config;
  const names = Dopa.config.colors.slice(0, colors).map((c) => c.key);
  const sides = rng.shuffle(['top', 'right', 'bottom', 'left']);
  const exits = names.map((color, i) => {
    const len = rng.between(...boardGen.exitLen);
    return [color, sides[i], rng.int((sides[i] === 'top' || sides[i] === 'bottom' ? w : h) - len + 1), len];
  });
  const fits = (exit, bw, bh) => (exit[1] === 'top' || exit[1] === 'bottom' ? bw : bh) <= exit[3];
  const [low, high] = fill.map((rate) => rate * w * h);
  const cells = new Array(w * h).fill(false);
  const blocks = [];
  let area = 0;
  for (let miss = 0; area < low; ) {
    if (miss > MISSES) return null;
    miss += 1;
    const [bw, bh] = rng.pick(shapes);
    const x = rng.int(w - bw + 1);
    const y = rng.int(h - bh + 1);
    let free = area + bw * bh <= high;
    for (let cy = y; free && cy < y + bh; cy += 1) for (let cx = x; cx < x + bw; cx += 1) if (cells[cy * w + cx]) free = false;
    let usable = free ? exits.filter((e) => fits(e, bw, bh)) : [];
    if (!usable.length) continue;
    for (let cy = y; cy < y + bh; cy += 1) for (let cx = x; cx < x + bw; cx += 1) cells[cy * w + cx] = true;
    if (cling > 0 && rng.chance(cling)) {
      const near = usable.filter((e) => hasMate(blocks, [e[0], x, y, bw, bh]));
      if (near.length) usable = near;
    }
    blocks.push([rng.pick(usable)[0], x, y, bw, bh]);
    area += bw * bh;
    miss = 0;
  }
  return { w, h, exits, blocks };
}

const stageOf = (Dopa, set) => Dopa.config.runs[set.kind].stages[set.stage];

// i 番めの盤を作り、条件に合えば候補にする。盤ごとに別のシードなので、どの順・何並列で回しても同じ
function tryOne(Dopa, set, seed, i) {
  const rng = Dopa.rng.create('boards:' + seed + ':' + set.name + ':' + i);
  const stage = stageOf(Dopa, set);
  const data = makeData(Dopa, rng, stage, set.fill, set.cling);
  if (!data) return null;
  if (set.kind === 'dopa') return measureDopa(Dopa, set, { i, data });
  if (Dopa.board.problems(data).length) return null;
  const board = Dopa.board.fromData(data);
  if (startsMoving(Dopa, board)) return null;
  if (!solveAlone(Dopa, board).ok) return null;
  return measureNormal(Dopa, set, { i, data }, EFFORT.rough);
}

// ドパモードの盤の条件（タップの平均は、あとで見る）に合えば、測った数を付けて返す
function measureDopa(Dopa, set, { i, data }) {
  const { minBlocks, tapRuns, tapSeed, minMeanChain, steady } = Dopa.config.boardGen.dopa;
  if (data.blocks.length < minBlocks || Dopa.board.problems(data).length) return null;
  const board = Dopa.board.fromData(data);
  if (startsMoving(Dopa, board) || !tapsOut(Dopa, board)) return null;
  const { cleared, meanMaxChain, meanTaps, tapChains } = randomTaps(Dopa, board, { n: tapRuns, seed: tapSeed });
  if (cleared < tapRuns || meanMaxChain < minMeanChain) return null;
  const found = { i, data, par: null, meanMaxChain, meanTaps };
  return set.steady ? { ...found, ...steadiness(Dopa, board, tapChains, steady.chain) } : found;
}

const steadyScore = (c) => c.tapShare + c.openShare * OPEN_WEIGHT;
const bySteady = (a, b) =>
  steadyScore(b) - steadyScore(a) ||
  Math.min(FULL_BLOCKS, b.data.blocks.length) - Math.min(FULL_BLOCKS, a.data.blocks.length) ||
  a.i - b.i;

// 1か所だけ変えた盤の全部：ブロックの色を変える・取る、空いたマスに 1×1 を足す
function variants({ w, h, exits, blocks }) {
  const out = [];
  const colors = exits.map((e) => e[0]);
  const free = new Set(Array.from({ length: w * h }, (_, i) => i));
  blocks.forEach(([color, x, y, bw, bh], i) => {
    for (const c of colors) if (c !== color) out.push(blocks.map((b, j) => (j === i ? [c, x, y, bw, bh] : b)));
    out.push(blocks.filter((_, j) => j !== i));
    for (let cy = y; cy < y + bh; cy += 1) for (let cx = x; cx < x + bw; cx += 1) free.delete(cy * w + cx);
  });
  for (const cell of free) for (const c of colors) out.push([...blocks, [c, cell % w, Math.floor(cell / w), 1, 1]]);
  return out.map((list) => ({ w, h, exits, blocks: list }));
}

// 1か所ずつ、いちばんよくなるように変えていく。よくなるところがなくなったら終わり（乱数は使わない）
function improve(Dopa, set, start, minTaps) {
  for (let now = start; ; ) {
    let best = now;
    for (const data of variants(now.data)) {
      const c = measureDopa(Dopa, set, { i: now.i, data });
      if (c && c.meanTaps >= minTaps && bySteady(c, best) < 0) best = c;
    }
    if (best === now) return now;
    now = best;
  }
}

// 最短手数が面の幅に入る盤なら、最短手数＋EXTRA_MOVES 手以内の大連鎖を付けて返す
function measureNormal(Dopa, set, { i, data }, effort) {
  const board = Dopa.board.fromData(data);
  const [low, high] = stageOf(Dopa, set).par;
  const par = findPar(Dopa, board, { width: effort.par });
  if (par === null || par < low || par > high) return null;
  const big = findBigChain(Dopa, board, { maxMoves: par + EXTRA_MOVES, width: effort.chain });
  return big && { i, data, par, maxChain: big.maxChain, moves: big.moves };
}

// 並べ方：通常は、最大の連鎖が大きい → 最短に近い手数で起きる → ブロックが多い。
// ドパモードは、最大の連鎖の平均が大きい → 押せる回数が多い → ブロックが多い。steady の組は steadyScore の順。最後は作った順
function rank(set) {
  if (set.steady) return bySteady;
  const over = (c) => c.moves.length - c.par;
  const more = (a, b) => b.data.blocks.length - a.data.blocks.length || a.i - b.i;
  return set.kind === 'normal'
    ? (a, b) => b.maxChain - a.maxChain || over(a) - over(b) || more(a, b)
    : (a, b) => b.meanMaxChain - a.meanMaxChain || b.meanTaps - a.meanTaps || more(a, b);
}

function runJob(Dopa, job) {
  const set = SETS[job.set];
  if (job.improve) return [improve(Dopa, set, job.improve, job.minTaps)];
  if (job.finalist) return [measureNormal(Dopa, set, job.finalist, EFFORT)].filter(Boolean);
  const out = [];
  for (let i = job.from; i < job.to; i += 1) {
    const found = tryOne(Dopa, set, job.seed, i);
    if (found) out.push(found);
  }
  return out;
}

// 仕事を workers 個に分けて回す。返す並びは仕事の順
function runJobs(jobs, workers) {
  return new Promise((resolve, reject) => {
    const results = new Array(jobs.length);
    let next = 0;
    let running = 0;
    const start = () => {
      const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { boardsWorker: true } });
      running += 1;
      let current = -1;
      const feed = () => {
        if (next >= jobs.length) return worker.postMessage(null);
        current = next;
        next += 1;
        return worker.postMessage(jobs[current]);
      };
      worker.on('message', (found) => {
        results[current] = found;
        feed();
      });
      worker.on('error', reject);
      worker.on('exit', () => {
        running -= 1;
        if (!running) resolve(results);
      });
      feed();
    };
    for (let k = 0; k < Math.min(workers, jobs.length); k += 1) start();
  });
}

async function make({ seed, workers, dry, minTaps }) {
  const Dopa = loadEngine();
  const picked = { normal: [], dopa: [] };
  let short = false;
  for (const [index, set] of SETS.entries()) {
    const jobs = [];
    for (let from = 0; from < set.tries; from += set.chunk) {
      jobs.push({ set: index, seed, from, to: Math.min(from + set.chunk, set.tries) });
    }
    let found = (await runJobs(jobs, workers)).flat().sort(rank(set));
    const count = found.length;
    const ids = set.steady ? Dopa.config.boardGen.dopa.steady.boards : set.ids;
    if (set.kind === 'dopa') {
      found = found.filter((c) => c.meanTaps >= minTaps);
      console.log('\n（ドパモードは、タップの平均が' + minTaps + '回以上の ' + found.length + '盤から選ぶ）');
    }
    if (set.steady) {
      const { minTapShare, minOpenShare } = Dopa.config.boardGen.dopa.steady;
      const starts = found.slice(0, IMPROVED).map((c) => ({ set: index, improve: c, minTaps }));
      found = (await runJobs(starts, workers)).flat().sort(rank(set)).filter((c) => c.tapShare >= minTapShare && c.openShare >= minOpenShare);
      console.log('（上から' + starts.length + '盤を少しずつ直し、3個以上出るタップの割合' + minTapShare + '以上・始めに押すと3個以上出るブロックの割合' + minOpenShare + '以上は ' + found.length + '盤）');
    }
    const big = found.filter((c) => c.maxChain >= Dopa.config.rules.bigChain).length;
    if (set.kind === 'normal') {
      // 上のほうだけ、手間をかけて測り直す（最短手数が縮むと、面の幅から外れることがある）
      const finalists = found.slice(0, FINALISTS).map((c) => ({ set: index, finalist: { i: c.i, data: c.data } }));
      found = (await runJobs(finalists, workers)).flat().sort(rank(set)).filter((c) => c.maxChain >= Dopa.config.rules.bigChain);
    }
    console.log('\n' + set.name + '：' + set.tries + '盤を作り、条件に合う候補は ' + count + '盤' +
      (set.kind === 'normal' ? '（うち最大の連鎖が' + Dopa.config.rules.bigChain + '個以上は ' + big + '盤）' : ''));
    console.log(candidateTable(set, found.slice(0, 10)));
    if (count < MIN_CANDIDATES || found.length < ids.length) {
      console.log('不合格：候補が ' + MIN_CANDIDATES + '盤に届かないか、選べる盤が足りない');
      short = true;
      continue;
    }
    for (const [i, id] of ids.entries()) {
      const c = found[i];
      const { w, h, exits, blocks } = c.data;
      picked[set.kind].push({ id, w, h, par: c.par, exits, blocks });
      console.log('選んだ盤 ' + id + (c.moves ? '：最大の連鎖 ' + c.maxChain + '個の解き方 ' + JSON.stringify(c.moves) : ''));
      console.log(drawBoard(Dopa.board.fromData(c.data)));
    }
  }
  if (short) return 1;
  if (dry) return 0;
  const higher = minTaps > Dopa.config.boardGen.dopa.minMeanTaps;
  writeFileSync(OUT_FILE, sourceOf(picked, '--make --seed ' + seed + (higher ? ' --min-taps ' + minTaps : '')));
  console.log('\n書き出した：src/engine/boards.js');
  return 0;
}

function candidateTable(set, list) {
  const own = set.steady ? ' 3個以上のタップ | 始めに3個以上 |' : '';
  const head = set.kind === 'normal' ? '| 順 | 番号 | ブロック | par | 最大の連鎖 | その手数 |' : '| 順 | 番号 | ブロック | 最大の連鎖の平均 | タップの平均 |' + own;
  const cells = (c) => {
    if (set.kind === 'normal') return [c.par, c.maxChain, c.moves.length];
    return [c.meanMaxChain, c.meanTaps, ...(set.steady ? [c.tapShare, c.openShare] : [])].map((v) => v.toFixed(2));
  };
  const rows = list.map((c, i) => '| ' + [i + 1, c.i, c.data.blocks.length, ...cells(c)].join(' | ') + ' |');
  return [head, head.replace(/[^|]+/g, ' --- ')].concat(rows).join('\n');
}

// 盤を文字で描く（色の頭文字＋id。空きは ・）
function drawBoard(board) {
  const rows = Array.from({ length: board.h }, () => new Array(board.w).fill(' ・'));
  for (const b of board.blocks) {
    for (let y = b.y; y < b.y + b.h; y += 1) for (let x = b.x; x < b.x + b.w; x += 1) rows[y][x] = b.color[0] + String(b.id).padStart(2, '0');
  }
  const exits = board.exits.map((e) => e.color + ' ' + e.side + ' ' + e.at + '〜' + (e.at + e.len - 1)).join('、');
  return '  出口：' + exits + '\n' + rows.map((r) => '  ' + r.join(' ')).join('\n');
}

function sourceOf(boards, command) {
  const row = (item) => '[' + item.map((v) => (typeof v === 'string' ? "'" + v + "'" : v)).join(', ') + ']';
  const list = (items) => items.map((v) => '          ' + row(v) + ',\n').join('');
  const one = (b) =>
    '      {\n' +
    "        id: '" + b.id + "',\n" +
    '        w: ' + b.w + ',\n        h: ' + b.h + ',\n        par: ' + b.par + ',\n' +
    '        exits: [\n' + list(b.exits) + '        ],\n' +
    '        blocks: [\n' + list(b.blocks) + '        ],\n' +
    '      },\n';
  return (
    "'use strict';\n" +
    '// 盤のデータ（docs/api.md 2.5節）。Dopa.boards。\n' +
    '// 手で書き換えない。node tools/boards.mjs ' + command + ' が書き出したもの（確かめるのは --check）。\n' +
    '// exits は [色, 辺, 始まり, 幅]、blocks は [色, x, y, w, h]（並べた順が、盤の中での id）。\n\n' +
    '(function (global) {\n' +
    '  const Dopa = (global.Dopa = global.Dopa || {});\n\n' +
    '  Dopa.boards = {\n' +
    ['normal', 'dopa'].map((kind) => '    ' + kind + ': [\n' + boards[kind].map(one).join('') + '    ],\n').join('') +
    '  };\n' +
    "})(typeof globalThis !== 'undefined' ? globalThis : this);\n"
  );
}

function check() {
  const rows = checkAll(loadEngine());
  for (const { data, problems } of rows) {
    const cells = [data.id, data.w + '×' + data.h, data.exits.length + '色', data.blocks.length + '個', 'par ' + data.par];
    console.log(cells.join('  ') + '  ' + (problems.length ? '不合格：' + problems.join('、') : '合格'));
  }
  const passed = rows.filter((r) => !r.problems.length).length;
  console.log('結果: ' + passed + '/' + rows.length + ' 合格');
  return rows.length && passed === rows.length ? 0 : 1;
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------
const USAGE = '使い方: node tools/boards.mjs --check ／ node tools/boards.mjs --make [--seed N] [--workers N] [--min-taps N] [--dry]';

function parseArgs(argv) {
  const out = { mode: null, seed: 1, workers: availableParallelism(), minTaps: null, dry: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--check' || a === '--make') {
      if (out.mode) return null;
      out.mode = a.slice(2);
    } else if (a === '--dry') out.dry = true;
    else if (a === '--seed' || a === '--workers') out[a.slice(2)] = Number(argv[(i += 1)]);
    else if (a === '--min-taps') out.minTaps = Number(argv[(i += 1)]);
    else return null;
  }
  const ok = out.mode && Number.isInteger(out.seed) && out.seed >= 0 && Number.isInteger(out.workers) && out.workers >= 1;
  return ok ? out : null;
}

if (!isMainThread && workerData && workerData.boardsWorker) {
  const Dopa = loadEngine();
  parentPort.on('message', (job) => {
    if (job === null) parentPort.close();
    else parentPort.postMessage(runJob(Dopa, job));
  });
} else if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const opts = parseArgs(process.argv.slice(2));
  const floor = loadEngine().config.boardGen.dopa.minMeanTaps;
  if (opts && opts.minTaps === null) opts.minTaps = floor;
  if (!opts || !(opts.minTaps >= floor)) {
    console.error(USAGE);
    process.exitCode = 2;
  } else {
    process.exitCode = opts.mode === 'check' ? check() : await make(opts);
  }
}
