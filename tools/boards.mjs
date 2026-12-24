#!/usr/bin/env node
// ドパブロック 盤の道具：盤を作り、機械で解き、条件に合うものを選んで src/engine/boards.js に書き出す。
//
//   node tools/boards.mjs --check            入っている全部の盤を条件（docs/api.md 2.5節）で確かめ、盤ごとに1行出す
//                                            （通常の盤は、いちばん少ない手数の解き方 [[id, x, y], …] も1行）
//   node tools/boards.mjs --make --seed N    盤を作って選び、src/engine/boards.js に書き出す（--seed を省くと 1）
//       --workers N                          並べて回す数（省くと CPU の数）。いくつでも結果は同じ
//       --only 名前,…                        その面だけを作って候補の表を出す（通常1 など、SETS の name）。書き出さない
//       --dry                                候補の表だけを出し、書き出さない
//
// 終了コード: 0 合格・書き出した / 1 条件に合わない盤がある・候補が足りない / 2 使い方の間違い
//
// - 盤を解く計算は、ここにだけ置く（src/ に入れない。遊んでいる端末では解かない）
// - 規則は Dopa.board を呼び、ここではやり直さない
// - 同じシードなら同じファイルになる。探すのを打ち切るのは回数で決め、時間では決めない
//
// 下ごしらえ ＝ 出さずに置き直す手（企画書4節「盤の用意」）。いま出せるブロックを出して損をすることはない
// （消えると場所が空くだけ）ので、出せるものは、いつでも先に全部出してよい。
//
// M1 は、手ざわりの試作の6面（通常は面の表の1〜3、ドパモードは3つ）だけを作る。
// export の関数は、テストと tools/sim.mjs も使う（docs/api.md 9.5節）。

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
const LIMIT = 200000; // 下ごしらえを探すとき、調べる盤の数の上限（超えたら、数を答えずに null）
const ROUGH = 4000; // 作った盤をふるいにかけるときの上限（多くの盤を速く見る）

// ---------------------------------------------------------------------------
// 盤を解く小道具
// ---------------------------------------------------------------------------
// 同じ形の盤を1つにまとめるための名前（同じ色・同じ大きさのブロックは入れ替わっても同じ盤）
function keyOf(board) {
  return board.blocks.map((b) => b.color + b.w + b.h + '@' + (b.y * board.w + b.x)).sort().join('|');
}

const cell = (p) => ({ x: p.x, y: p.y });
// 出口の前まで行けるなら、そのいちばん近いマス
const frontOf = (Dopa, board, id) => Dopa.board.reach(board, id).find((p) => p.exit);

// いま出せるブロック
export function openBlocks(Dopa, board) {
  return board.blocks.filter((b) => frontOf(Dopa, board, b.id)).map((b) => b.id);
}

// 出せるものがなくなるまで出す。{ board, moves }
function outAll(Dopa, board) {
  const moves = [];
  let now = board;
  for (let before = null; before !== now; ) {
    before = now;
    for (const { id } of before.blocks) {
      const to = frontOf(Dopa, now, id);
      if (!to) continue;
      now = Dopa.board.move(now, id, to).board;
      moves.push({ id, to: cell(to) });
    }
  }
  return { board: now, moves };
}

// 下ごしらえなしで消し切れるか。1つの順で消し切れれば、どの順でも消し切れる
export function clearsAll(Dopa, board) {
  return !outAll(Dopa, board).board.blocks.length;
}

// 下ごしらえの1手の全部（出口の前でないマスに置き直す）。[{ board, move }]
function setupMoves(Dopa, board) {
  const out = [];
  for (const { id } of board.blocks) {
    for (const p of Dopa.board.reach(board, id)) {
      if (p.steps === 0 || p.exit) continue;
      out.push({ board: Dopa.board.move(board, id, p).board, move: { id, to: cell(p) } });
    }
  }
  return out;
}

function trail(node) {
  const parts = [];
  for (let n = node; n; n = n.from) parts.push(n.moves);
  return parts.reverse().flat();
}

// 下ごしらえの最少の数と、その解き方。{ setups, moves } か null（max 手以内にない、limit で打ち切った）。
// 「出せるものを全部出す → 置き直し1手ずつの幅優先」（docs/api.md 2.5節）
export function findSetups(Dopa, board, { max, limit = LIMIT }) {
  const start = { ...outAll(Dopa, board), from: null };
  if (!start.board.blocks.length) return { setups: 0, moves: start.moves };
  const seen = new Set([keyOf(start.board)]);
  let layer = [start];
  for (let setups = 1; setups <= max && layer.length; setups += 1) {
    const found = [];
    for (const from of layer) {
      for (const { board: placed, move } of setupMoves(Dopa, from.board)) {
        const key = keyOf(placed);
        if (seen.has(key)) continue;
        if (seen.size >= limit) return null;
        seen.add(key);
        const rest = outAll(Dopa, placed);
        const node = { board: rest.board, moves: [move, ...rest.moves], from };
        if (!rest.board.blocks.length) return { setups, moves: trail(node) };
        if (setups === max) continue;
        if (rest.moves.length) {
          const after = keyOf(rest.board);
          if (seen.has(after)) continue;
          seen.add(after);
        }
        found.push(node);
      }
    }
    layer = found;
  }
  return null;
}

// 始めに setups 手だけ続けて置き直せば、残りを途切れずに全部出せる解き方。{ moves } か null
export function findFrontSetups(Dopa, board, setups, { limit = LIMIT } = {}) {
  const seen = new Set([keyOf(board)]);
  let layer = [{ board, moves: [], from: null }];
  for (let k = 1; k <= setups; k += 1) {
    const found = [];
    for (const from of layer) {
      for (const { board: placed, move } of setupMoves(Dopa, from.board)) {
        const key = keyOf(placed);
        if (seen.has(key)) continue;
        if (seen.size >= limit) return null;
        seen.add(key);
        const node = { board: placed, moves: [move], from };
        if (k < setups) found.push(node);
        else if (clearsAll(Dopa, placed)) return { moves: trail(node).concat(outAll(Dopa, placed).moves) };
      }
    }
    layer = found;
  }
  return setups === 0 && clearsAll(Dopa, board) ? { moves: outAll(Dopa, board).moves } : null;
}

// でたらめな順に出して n 回（k 回めのシードは seed + k）。1個出す直前ごとに、1つの場面と数える
export function randomOrders(Dopa, board, { n, seed }) {
  const { manyOpen } = Dopa.config.boardGen.dopa;
  const first = openBlocks(Dopa, board);
  const counts = []; // 場面ごとの、出せるブロックの数
  let cleared = 0;
  for (let k = 0; k < n; k += 1) {
    const rng = Dopa.rng.create(seed + k);
    let now = board;
    let open = first;
    while (open.length) {
      counts.push(open.length);
      now = Dopa.board.tap(now, rng.pick(open)).board;
      // 1度出せるようになったブロックは、ほかが消えても出せるまま。だから、まだのものだけを見直す
      const known = open;
      open = now.blocks.filter((b) => known.includes(b.id) || frontOf(Dopa, now, b.id)).map((b) => b.id);
    }
    if (!now.blocks.length) cleared += 1;
  }
  const many = counts.filter((c) => c >= manyOpen).length;
  return { cleared, manyShare: many / (counts.length || 1), meanOpen: Dopa.util.average(counts) };
}

// ---------------------------------------------------------------------------
// 盤の条件（docs/api.md 2.5節の表。数は config.boardGen と config.runs）
// ---------------------------------------------------------------------------
const ID_FORM = { normal: /^n\d{3}$/, dopa: /^d\d{3}$/ };

const ordersOf = (Dopa, board) => {
  const { orderRuns: n, orderSeed: seed } = Dopa.config.boardGen.dopa;
  return randomOrders(Dopa, board, { n, seed });
};

// 1×1 のブロックの割合
const tinyShare = (data) => data.blocks.filter((b) => b[3] * b[4] === 1).length / data.blocks.length;

// 盤1つの、条件に合わないところの一覧（なければ空）。kind は 'normal' ／ 'dopa'
export function checkBoard(Dopa, kind, data) {
  const shape = [...Dopa.board.problems(data)];
  if (shape.length) return shape; // 形が崩れた盤は、解いてみない
  const out = [];
  const board = Dopa.board.fromData(data);
  const { boardGen, runs } = Dopa.config;
  const sameSize = runs[kind].stages.filter((s) => s.w === data.w && s.h === data.h && s.colors === data.exits.length);
  if (!sameSize.length) out.push('この大きさと色の数の面がない');
  else if (!sameSize.some((s) => data.setups >= s.setups[0] && data.setups <= s.setups[1])) out.push('下ごしらえ ' + data.setups + '手の面がない');
  if (tinyShare(data) > boardGen.maxTinyShare) out.push('1×1 のブロックの割合が ' + tinyShare(data).toFixed(2) + '（' + boardGen.maxTinyShare + '以下）');
  const open = openBlocks(Dopa, board).length;
  if (open < boardGen[kind].minOpen) out.push('始めに出せるブロックが ' + open + '個（' + boardGen[kind].minOpen + '個以上）');
  const found = findSetups(Dopa, board, { max: Number.isInteger(data.setups) ? data.setups : 0 });
  if (!found) out.push('下ごしらえ ' + data.setups + '手では解けない（決めた数まで探して見つからない）');
  else if (found.setups !== data.setups) out.push('setups が ' + data.setups + ' なのに、下ごしらえ ' + found.setups + '手で解ける');
  const par = kind === 'normal' ? data.blocks.length + data.setups : null;
  if (data.par !== par) out.push('par が ' + data.par + '（正しくは ' + par + '）');
  if (kind === 'normal') return out;

  const { minBlocks, orderRuns, manyOpen, minManyShare } = boardGen.dopa;
  if (data.blocks.length < minBlocks) out.push('ブロックが ' + data.blocks.length + '個（' + minBlocks + '個以上）');
  const { cleared, manyShare } = ordersOf(Dopa, board);
  if (cleared < orderRuns) out.push('でたらめな順で消し切れたのが ' + cleared + '/' + orderRuns + '回');
  if (manyShare < minManyShare) out.push('出せるブロックが' + manyOpen + '個以上ある場面の割合が ' + manyShare.toFixed(2) + '（' + minManyShare + '以上）');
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
// M1 で作る面。fill はブロックの割合、tries は作ってみる盤の数、chunk は1回にまとめて回す数（結果には関係しない）、
// ids は選んだ盤に付ける id（この数だけ選ぶ。1度使った id を別の盤に使い回さない）
const SETS = [
  { name: '通常1', kind: 'normal', stage: 0, fill: [0.75, 0.9], tries: 200000, chunk: 2000, ids: ['n004'] },
  { name: '通常2', kind: 'normal', stage: 1, fill: [0.75, 0.9], tries: 160000, chunk: 2000, ids: ['n005'] },
  { name: '通常3', kind: 'normal', stage: 2, fill: [0.7, 0.85], tries: 40000, chunk: 400, ids: ['n006'] },
  { name: 'ドパモード', kind: 'dopa', stage: 0, fill: [0.75, 0.9], tries: 600000, chunk: 5000, ids: ['d006', 'd007', 'd008'] },
];
const MIN_CANDIDATES = 30; // 面ごとに、条件に合う盤がこれだけ集まってから選ぶ（T-109 の完了条件9）
const FINALISTS = 2000; // 通常で、始めに下ごしらえを済ませる解き方を探す盤の数（ブロックの多い順）
const MIN_FLOW = 0.75; // 通常で、下ごしらえのあと、出せるブロックが3個以上ある場面の割合の下限（スイスイ出せる盤から選ぶ）
const IMPROVED = 28; // ドパモードで、少しずつ直す盤の数（よい順）
const MISSES = 40; // ブロックを置く場所が続けて見つからなければ、あきらめて作り直す

// 盤のデータを1つ作る（置けなければ null）。出口は、色ごとに別の辺に置く
function makeData(Dopa, rng, { w, h, colors }, fill) {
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
    const usable = free ? exits.filter((e) => fits(e, bw, bh)) : [];
    if (!usable.length) continue;
    for (let cy = y; cy < y + bh; cy += 1) for (let cx = x; cx < x + bw; cx += 1) cells[cy * w + cx] = true;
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
  const data = makeData(Dopa, rng, stageOf(Dopa, set), set.fill);
  return data && measure(Dopa, set, { i, data });
}

// 条件に合えば、測った数を付けて返す
function measure(Dopa, set, { i, data }) {
  const stage = stageOf(Dopa, set);
  const rule = Dopa.config.boardGen[set.kind];
  if (tinyShare(data) > Dopa.config.boardGen.maxTinyShare) return null;
  if (data.blocks.length < (rule.minBlocks || 0) || Dopa.board.problems(data).length) return null;
  const board = Dopa.board.fromData(data);
  const open = openBlocks(Dopa, board).length;
  if (open < rule.minOpen) return null;
  const found = findSetups(Dopa, board, { max: stage.setups[1], limit: ROUGH });
  if (!found || found.setups < stage.setups[0]) return null;
  const { cleared, manyShare, meanOpen } = ordersOf(Dopa, board);
  if (set.kind === 'dopa' && (cleared < rule.orderRuns || manyShare < rule.minManyShare)) return null;
  return { i, data, setups: found.setups, open, manyShare, meanOpen };
}

// 通常の候補に、始めに下ごしらえを済ませる解き方を付ける（なければ null）。
// manyShare・meanOpen は、下ごしらえを済ませたところから、でたらめな順に出したときの数に置き換える
function withFront(Dopa, c) {
  const board = Dopa.board.fromData(c.data);
  const front = findFrontSetups(Dopa, board, c.setups);
  if (!front) return null;
  const ready = front.moves.slice(0, c.setups).reduce((now, m) => Dopa.board.move(now, m.id, m.to).board, board);
  const { manyShare, meanOpen } = ordersOf(Dopa, ready);
  return manyShare < MIN_FLOW ? null : { ...c, moves: front.moves, manyShare, meanOpen };
}

// 並べ方（T-109 の完了条件9）。ドパモードは、出せるブロックが3個以上ある場面の割合 → 出せるブロックの数の平均 → ブロックの数。
// 通常は、ブロックの数 → 下ごしらえのあとの割合 → その平均。最後は作った順
const more = (a, b) => b.data.blocks.length - a.data.blocks.length;
const flows = (a, b) => b.manyShare - a.manyShare || b.meanOpen - a.meanOpen;
const RANK = {
  normal: (a, b) => more(a, b) || flows(a, b) || a.i - b.i,
  dopa: (a, b) => flows(a, b) || more(a, b) || a.i - b.i,
};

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
  for (const at of free) for (const c of colors) out.push([...blocks, [c, at % w, Math.floor(at / w), 1, 1]]);
  return out.map((list) => ({ w, h, exits, blocks: list }));
}

// 1か所ずつ、いちばんよくなるように変えていく。よくなるところがなくなったら終わり（乱数は使わない）
function improve(Dopa, set, start) {
  for (let now = start; ; ) {
    let best = now;
    for (const data of variants(now.data)) {
      const c = measure(Dopa, set, { i: now.i, data });
      if (c && RANK[set.kind](c, best) < 0) best = c;
    }
    if (best === now) return now;
    now = best;
  }
}

function runJob(Dopa, job) {
  if (job.improve) return [improve(Dopa, SETS[job.set], job.improve)];
  if (job.finalist) return [withFront(Dopa, job.finalist)].filter(Boolean);
  const out = [];
  for (let i = job.from; i < job.to; i += 1) {
    const found = tryOne(Dopa, SETS[job.set], job.seed, i);
    if (found) out.push(found);
  }
  return out;
}

// 仕事を workers 個に分けて回す。返す並びは仕事の順
function runJobs(jobs, workers) {
  return new Promise((done, fail) => {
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
      worker.on('error', fail);
      worker.on('exit', () => {
        running -= 1;
        if (!running) done(results);
      });
      feed();
    };
    for (let k = 0; k < Math.min(workers, jobs.length); k += 1) start();
  });
}

async function make({ seed, workers, dry, only }) {
  const Dopa = loadEngine();
  const picked = { normal: [], dopa: [] };
  let short = false;
  for (const [index, set] of SETS.entries()) {
    if (only && !only.includes(set.name)) continue;
    const jobs = [];
    for (let from = 0; from < set.tries; from += set.chunk) {
      jobs.push({ set: index, seed, from, to: Math.min(from + set.chunk, set.tries) });
    }
    let found = (await runJobs(jobs, workers)).flat().sort(RANK[set.kind]);
    const count = found.length;
    console.log('\n' + set.name + '：' + set.tries + '盤を作り、条件に合う候補は ' + count + '盤');
    if (set.kind === 'normal') {
      const finalists = found.slice(0, FINALISTS).map((finalist) => ({ finalist }));
      found = (await runJobs(finalists, workers)).flat().sort(RANK.normal);
      console.log('（ブロックの多い ' + finalists.length + '盤のうち、始めに下ごしらえを済ませれば、スイスイ出し切れるのは ' + found.length + '盤）');
    }
    if (set.kind === 'dopa') {
      console.log(candidateTable(found.slice(0, 10)));
      const starts = found.slice(0, IMPROVED).map((c) => ({ set: index, improve: c }));
      found = (await runJobs(starts, workers)).flat().sort(RANK.dopa);
    }
    console.log(candidateTable(found.slice(0, 10)));
    if (count < MIN_CANDIDATES || found.length < set.ids.length) {
      console.log('不合格：候補が ' + MIN_CANDIDATES + '盤に届かないか、選べる盤が足りない');
      short = true;
      continue;
    }
    for (const [i, id] of set.ids.entries()) {
      const { data, setups } = found[i];
      const { w, h, exits, blocks } = data;
      const par = set.kind === 'normal' ? blocks.length + setups : null;
      picked[set.kind].push({ id, w, h, setups, par, exits, blocks });
      console.log('選んだ盤 ' + id + '\n' + drawBoard(Dopa.board.fromData(data)));
    }
  }
  if (short) return 1;
  if (dry || only) return 0;
  writeFileSync(OUT_FILE, sourceOf(picked, '--make --seed ' + seed));
  console.log('\n書き出した：src/engine/boards.js');
  return 0;
}

// 割合と平均は、通常では下ごしらえを済ませたあとの数
function candidateTable(list) {
  const head = '| 順 | 番号 | ブロック | 下ごしらえ | 始めに出せる | 3個以上の割合 | 出せる数の平均 |';
  const rows = list.map((c, i) => {
    const cells = [i + 1, c.i, c.data.blocks.length, c.setups, c.open, c.manyShare.toFixed(3), c.meanOpen.toFixed(2)];
    return '| ' + cells.join(' | ') + ' |';
  });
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
    '        w: ' + b.w + ',\n        h: ' + b.h + ',\n        setups: ' + b.setups + ',\n        par: ' + b.par + ',\n' +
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

// いちばん少ない手数の解き方。できれば、下ごしらえを先に済ませるもの
function solutionOf(Dopa, data) {
  const board = Dopa.board.fromData(data);
  return (findFrontSetups(Dopa, board, data.setups) || findSetups(Dopa, board, { max: data.setups })).moves;
}

function check() {
  const Dopa = loadEngine();
  const rows = checkAll(Dopa);
  for (const { kind, data, problems } of rows) {
    const cells = [data.id, data.w + '×' + data.h, data.exits.length + '色', data.blocks.length + '個', '下ごしらえ ' + data.setups, 'par ' + data.par];
    if (!problems.length) {
      const board = Dopa.board.fromData(data);
      cells.push('始めに出せる ' + openBlocks(Dopa, board).length + '個');
      if (kind === 'dopa') {
        const { manyShare, meanOpen } = ordersOf(Dopa, board);
        cells.push('3個以上 ' + (manyShare * 100).toFixed(1) + '%', '平均 ' + meanOpen.toFixed(2) + '個');
      }
    }
    console.log(cells.join('  ') + '  ' + (problems.length ? '不合格：' + problems.join('、') : '合格'));
    if (kind === 'normal' && !problems.length) console.log('  解き方 ' + JSON.stringify(solutionOf(Dopa, data).map((m) => [m.id, m.to.x, m.to.y])));
  }
  const passed = rows.filter((r) => !r.problems.length).length;
  console.log('結果: ' + passed + '/' + rows.length + ' 合格');
  return rows.length && passed === rows.length ? 0 : 1;
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------
const USAGE = '使い方: node tools/boards.mjs --check ／ node tools/boards.mjs --make [--seed N] [--workers N] [--only 名前,…] [--dry]';

function parseArgs(argv) {
  const out = { mode: null, seed: 1, workers: availableParallelism(), only: null, dry: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--check' || a === '--make') {
      if (out.mode) return null;
      out.mode = a.slice(2);
    } else if (a === '--dry') out.dry = true;
    else if (a === '--seed' || a === '--workers') out[a.slice(2)] = Number(argv[(i += 1)]);
    else if (a === '--only') out.only = String(argv[(i += 1)]).split(',');
    else return null;
  }
  if (out.only && !out.only.every((name) => SETS.some((s) => s.name === name))) return null;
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
  if (!opts) {
    console.error(USAGE);
    process.exitCode = 2;
  } else {
    process.exitCode = opts.mode === 'check' ? check() : await make(opts);
  }
}
