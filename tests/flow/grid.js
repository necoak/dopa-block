'use strict';
// 実装と関係のない、規則の数え方（持ち主：qa）。`Dopa.board` も `tools/boards.mjs` も呼ばず、盤のデータ（docs/api.md 2.5節の形）から
// 企画書3・4節の文だけで組み立てる。実装の測定（node tools/boards.mjs --check、node tools/sim.mjs の I1・I2）の突き合わせに使う。
//
// - ブロックは、ほかのブロックとかべのないマスを縦横に進む。出口の前は、同じ色の出口のある辺に着いていて、幅が出口の範囲に収まるマス
// - にじ（色が 'rainbow'。docs/api.md 11.10節）は、盤の全部の出口のどれの前でも出られる
// - 出せるブロックを出して損をすることはない（消えると場所が空くだけ）。だから、下ごしらえの最少の数は
//   「出せるものを全部出す → 出ないマスへの置き直し1手 → また全部出す」の幅優先で、初めて空になる段

// 盤のデータ → 中の形。pos は各ブロックの左上のマス（y * W + x）。消えたブロックは -1
function load(data) {
  const W = data.w;
  const H = data.h;
  const exits = {};
  for (const [color, side, at, len] of data.exits) exits[color] = { side, at, len };
  const blocks = data.blocks.map(([color, x, y, w, h]) => ({ color, w, h, start: y * W + x }));
  // fronts[i][マス]：そのブロックがそこにいれば出口の前
  for (const b of blocks) {
    b.front = new Uint8Array(W * H);
    for (const e of b.color === 'rainbow' ? Object.values(exits) : [exits[b.color]]) for (let y = 0; y + b.h <= H; y += 1) {
      for (let x = 0; x + b.w <= W; x += 1) {
        const along = e.side === 'top' || e.side === 'bottom';
        const touches = e.side === 'top' ? y === 0 : e.side === 'bottom' ? y + b.h === H : e.side === 'left' ? x === 0 : x + b.w === W;
        const lo = along ? x : y;
        const size = along ? b.w : b.h;
        if (touches && lo >= e.at && lo + size <= e.at + e.len) b.front[y * W + x] = 1;
      }
    }
  }
  // かべ（docs/api.md 11.3節。T-506）：ブロックが重ならないマス。動かず、壊れない
  const walls = (data.walls || []).map(([x, y]) => y * W + x);
  return { W, H, blocks, walls };
}

const startPos = (g) => Int16Array.from(g.blocks, (b) => b.start);

function paint(g, grid, i, at, v) {
  const b = g.blocks[i];
  for (let dy = 0; dy < b.h; dy += 1) for (let dx = 0; dx < b.w; dx += 1) grid[at + dy * g.W + dx] = v;
}
function gridOf(g, pos) {
  const grid = new Uint8Array(g.W * g.H);
  for (const at of g.walls) grid[at] = 1;
  for (let i = 0; i < g.blocks.length; i += 1) if (pos[i] >= 0) paint(g, grid, i, pos[i], 1);
  return grid;
}
function free(g, grid, b, x, y) {
  if (x < 0 || y < 0 || x + b.w > g.W || y + b.h > g.H) return false;
  for (let dy = 0; dy < b.h; dy += 1) for (let dx = 0; dx < b.w; dx += 1) if (grid[(y + dy) * g.W + x + dx]) return false;
  return true;
}

// ブロック i が行けるマス（いまのマスを含む）。grid は、ブロック i を除いて塗ってあること
function spotsOf(g, grid, i, from) {
  const b = g.blocks[i];
  const seen = new Uint8Array(g.W * g.H);
  seen[from] = 1;
  const list = [from];
  for (let k = 0; k < list.length; k += 1) {
    const x = list[k] % g.W;
    const y = (list[k] - x) / g.W;
    for (const [nx, ny] of [[x, y - 1], [x + 1, y], [x, y + 1], [x - 1, y]]) {
      const at = ny * g.W + nx;
      if (!seen[at] && free(g, grid, b, nx, ny)) {
        seen[at] = 1;
        list.push(at);
      }
    }
  }
  return list;
}

// いま出せるブロックの番号と、その出口の前のマス [[i, マス]]
function openOf(g, pos) {
  const grid = gridOf(g, pos);
  const out = [];
  for (let i = 0; i < g.blocks.length; i += 1) {
    if (pos[i] < 0) continue;
    paint(g, grid, i, pos[i], 0);
    const front = spotsOf(g, grid, i, pos[i]).find((at) => g.blocks[i].front[at]);
    if (front !== undefined) out.push([i, front]);
    paint(g, grid, i, pos[i], 1);
  }
  return out;
}

// 出せるものがなくなるまで出す（pos を書き換える）。出した手を moves に足す
function outAll(g, pos, moves) {
  const grid = gridOf(g, pos);
  for (let again = true; again; ) {
    again = false;
    for (let i = 0; i < g.blocks.length; i += 1) {
      if (pos[i] < 0) continue;
      paint(g, grid, i, pos[i], 0);
      const front = spotsOf(g, grid, i, pos[i]).find((at) => g.blocks[i].front[at]);
      if (front === undefined) paint(g, grid, i, pos[i], 1);
      else {
        if (moves) moves.push([i, front % g.W, Math.floor(front / g.W)]);
        pos[i] = -1;
        again = true;
      }
    }
  }
  return pos.every((p) => p < 0);
}

// 同じ色・大きさのブロックは区別しない
function keyOf(g, pos) {
  const parts = [];
  for (let i = 0; i < pos.length; i += 1) if (pos[i] >= 0) parts.push(`${g.blocks[i].color}:${g.blocks[i].w}${g.blocks[i].h}.${pos[i]}`); // 色は全部の名前（赤と にじ は、頭文字が同じ）
  return parts.sort().join();
}

// 下ごしらえの最少の数と、その解き方 [[id, x, y], …]。max 手で解けなければ null、局面が cap を超えたら例外
function solve(g, { max = 6, cap = 4e6 } = {}) {
  const first = startPos(g);
  if (outAll(g, first)) {
    const moves = [];
    outAll(g, startPos(g), moves);
    return { setups: 0, moves };
  }
  const seen = new Set([keyOf(g, first)]);
  let layer = [{ pos: first, from: null }];
  for (let setups = 1; setups <= max && layer.length; setups += 1) {
    const next = [];
    for (const node of layer) {
      const grid = gridOf(g, node.pos);
      for (let i = 0; i < g.blocks.length; i += 1) {
        const at = node.pos[i];
        if (at < 0) continue;
        paint(g, grid, i, at, 0);
        const spots = spotsOf(g, grid, i, at);
        paint(g, grid, i, at, 1);
        for (let k = 1; k < spots.length; k += 1) {
          const to = spots[k];
          if (g.blocks[i].front[to]) continue;
          const pos = node.pos.slice();
          pos[i] = to;
          const done = outAll(g, pos);
          const step = { pos, from: node, put: [i, to] };
          if (done) return { setups, moves: replay(g, step) };
          const key = keyOf(g, pos);
          if (seen.has(key)) continue;
          seen.add(key);
          if (seen.size > cap) throw new Error(`局面が多すぎる（${cap}）`);
          next.push(step);
        }
      }
    }
    layer = next;
  }
  return null;
}

// 置き直しの並びから、出す手も入れた解き方を作り直す
function replay(g, last) {
  const puts = [];
  for (let n = last; n.from; n = n.from) puts.unshift(n.put);
  const pos = startPos(g);
  const moves = [];
  outAll(g, pos, moves);
  for (const [i, to] of puts) {
    pos[i] = to;
    moves.push([i, to % g.W, Math.floor(to / g.W)]);
    outAll(g, pos, moves);
  }
  return moves;
}

// でたらめな順に出して n 回。{ cleared, manyShare }（manyShare は、出せるブロックが many 個以上ある場面の割合）
function randomOrders(g, { n, rand, many = 3 }) {
  let cleared = 0;
  let scenes = 0;
  let rich = 0;
  for (let k = 0; k < n; k += 1) {
    const pos = startPos(g);
    for (;;) {
      const open = openOf(g, pos);
      if (!open.length) break;
      scenes += 1;
      if (open.length >= many) rich += 1;
      pos[open[Math.floor(rand() * open.length)][0]] = -1;
    }
    if (pos.every((p) => p < 0)) cleared += 1;
  }
  return { cleared, manyShare: rich / scenes };
}

module.exports = { load, startPos, keyOf, openOf, outAll, solve, randomOrders, gridOf, paint, spotsOf };
