'use strict';
// かべのある盤の確かめの本体（持ち主：qa。T-506。docs/api.md 11.3節、D-081）。walls.test.js（少ない回数）と walls.long.js（多い回数）が使う。
//
// 答えは、実装と別の組み立て（./grid.js の規則と、ここの総当たり）で出す。Dopa.judge も tests/helpers/ の総当たりも使わない。
// 総当たりは「下ごしらえ」「出して損はない」を使わず、規則の手を全部ためす。枝を切るのは次の1つだけ：
// 残りのブロックの数 ＞ 手数 ＋ アイテムの数 ×（足される3手 ＋ 1回で壊せる最大の数）
// 盤はここで作る（しきり・ばらばらのかべ・材料の盤の大きさ）。同じ色の大きさ違いと、同じ種類の2個以上が、かべの両側に出る。

const assert = require('node:assert/strict');
const G = require('./grid.js');
const { playOut, T, Dopa } = require('./over.js');

const B = Dopa.board;
const J = Dopa.judge;

const BONUS = 3; // 企画書6節：手数が0のときに使ったアイテムは、手数を3つ足す
const KINDS = ['hammer', 'bomb', 'rocket'];
const NONE = { hammer: 0, bomb: 0, rocket: 0 };
const KITS = [{}, {}, { hammer: 1 }, { bomb: 1 }, { rocket: 1 }, { hammer: 2 }, { bomb: 2 }, { rocket: 2 }, { hammer: 1, bomb: 1 }, { hammer: 1, rocket: 1 }, { bomb: 1, rocket: 1 }];
const COLORS = () => Array.from(Dopa.config.colors, (c) => c.key);
const SHAPES = () => Array.from(Dopa.config.shapes, (s) => [s[0], s[1]]);

// ---------------------------------------------------------------------------
// 盤を作る（データの形）
// ---------------------------------------------------------------------------
const cellsOf = ([, x, y, w, h]) => {
  const out = [];
  for (let dy = 0; dy < h; dy += 1) for (let dx = 0; dx < w; dx += 1) out.push(`${x + dx},${y + dy}`);
  return out;
};
const exitCells = ({ w, h, exits }) =>
  new Set(exits.flatMap(([, side, at, len]) => Array.from({ length: len }, (_, i) => (side === 'top' ? `${at + i},0` : side === 'bottom' ? `${at + i},${h - 1}` : side === 'left' ? `0,${at + i}` : `${w - 1},${at + i}`))));
const inOrder = (walls) => walls.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
const fits = (exit, bw, bh) => (exit[1] === 'top' || exit[1] === 'bottom' ? bw : bh) <= exit[3];

// 出口を n 色ぶん（同じ辺で重ならない）
function drawExits(rng, w, h, n) {
  const exits = [];
  const colors = rng.shuffle(COLORS()).slice(0, n);
  for (const color of colors) {
    for (let t = 0; t < 20; t += 1) {
      const side = rng.pick(['top', 'right', 'bottom', 'left']);
      const size = side === 'top' || side === 'bottom' ? w : h;
      const len = 2 + rng.int(2);
      const at = rng.int(size - len + 1);
      if (exits.some((e) => e[1] === side && at < e[2] + e[3] && e[2] < at + len)) continue;
      exits.push([color, side, at, len]);
      break;
    }
  }
  return exits;
}

// しきり（横か縦の1列。ときどき1マスあける）に、ばらばらのかべを足す。出口に接するマスには置かない（そこは通り道になる）
function drawWalls(rng, data) {
  const no = exitCells(data);
  const set = new Set();
  if (rng.int(4)) {
    const vertical = rng.int(2) === 0;
    const k = 1 + rng.int((vertical ? data.w : data.h) - 2);
    const line = Array.from({ length: vertical ? data.h : data.w }, (_, i) => (vertical ? [k, i] : [i, k]));
    const gap = rng.int(4) === 0 ? rng.int(line.length) : -1;
    line.forEach(([x, y], i) => i !== gap && !no.has(`${x},${y}`) && set.add(`${x},${y}`));
  }
  for (let i = set.size ? rng.int(3) : 1 + rng.int(9); i > 0; i -= 1) {
    const at = `${rng.int(data.w)},${rng.int(data.h)}`;
    if (!no.has(at)) set.add(at);
  }
  return inOrder([...set].map((s) => s.split(',').map(Number)));
}

// 空いているマスに、ブロックを count 個まで置く。種類を少なく（2〜5）して、同じ色の大きさ違いと、同じ種類の2個以上が出るようにする
function drawBlocks(rng, data, count) {
  const kinds = [];
  for (let i = 0; i < 40 && kinds.length < 2 + rng.int(4); i += 1) {
    const exit = rng.pick(data.exits);
    const [bw, bh] = rng.pick(SHAPES());
    if (fits(exit, bw, bh)) kinds.push([exit[0], bw, bh]);
  }
  if (!kinds.length) return [];
  const taken = new Set(data.walls.map((v) => v.join(',')));
  const blocks = [];
  for (let t = 0; t < count * 30 && blocks.length < count; t += 1) {
    const [color, bw, bh] = rng.pick(kinds);
    if (bw > data.w || bh > data.h) continue;
    const block = [color, rng.int(data.w - bw + 1), rng.int(data.h - bh + 1), bw, bh];
    const cells = cellsOf(block);
    if (cells.some((c) => taken.has(c))) continue;
    cells.forEach((c) => taken.add(c));
    blocks.push(block);
  }
  return blocks;
}

const trim = (data) => ({ ...data, exits: data.exits.filter((e) => data.blocks.some((b) => b[0] === e[0])) });

// でたらめな盤（大きさは 4×5 から、判定が調べられる最大の 7×8 まで）
function wildData(rng, count) {
  for (;;) {
    const w = 4 + rng.int(4);
    const h = 5 + rng.int(4);
    const data = { w, h, exits: drawExits(rng, w, h, 1 + rng.int(3)) };
    data.walls = drawWalls(rng, data);
    data.blocks = drawBlocks(rng, data, count);
    if (data.blocks.length && data.walls.length) return trim(data);
  }
}

// 材料の盤（5×6 から 6×8 まで、そのままの大きさ）：ブロックを count 個だけ残し、空いたマスにかべ
function poolData(rng, count) {
  for (;;) {
    const source = rng.pick(Dopa.boards.normal);
    const data = { w: source.w, h: source.h, exits: Array.from(source.exits, (e) => Array.from(e)) };
    data.blocks = rng.shuffle(Array.from(source.blocks, (b) => Array.from(b))).slice(0, count);
    const taken = new Set(data.blocks.flatMap(cellsOf));
    const walls = drawWalls(rng, data).filter((v) => !taken.has(v.join(',')));
    if (walls.length && data.blocks.length) return trim({ ...data, walls });
  }
}

// ---------------------------------------------------------------------------
// 総当たり
// ---------------------------------------------------------------------------
// ブロックを items（[[i]] の集まり）で壊せる組の全部。中心は盤のどのマスでも（かべのマスでも）
function hitsOf(g, pos, item) {
  const out = new Map();
  for (const dir of item === 'rocket' ? ['row', 'col'] : [null]) {
    for (let cy = 0; cy < g.H; cy += 1) {
      for (let cx = 0; cx < g.W; cx += 1) {
        const inside = (x, y) => (item === 'hammer' ? x === cx && y === cy : item === 'bomb' ? Math.abs(x - cx) <= 1 && Math.abs(y - cy) <= 1 : dir === 'row' ? y === cy : x === cx);
        const ids = [];
        g.blocks.forEach((b, i) => {
          if (pos[i] < 0) return;
          const bx = pos[i] % g.W;
          const by = (pos[i] - bx) / g.W;
          for (let y = by; y < by + b.h; y += 1) {
            for (let x = bx; x < bx + b.w; x += 1) {
              if (!inside(x, y)) continue;
              ids.push(i);
              return;
            }
          }
        });
        if (ids.length && !out.has(ids.join())) out.set(ids.join(), { ids, action: { type: 'item', item, x: cx, y: cy, dir } });
      }
    }
  }
  return [...out.values()].sort((a, b) => b.ids.length - a.ids.length);
}

// 届くなら手順（配列）、どう指しても届かないなら false、調べた局面が limit を超えたら null
function search(data, moves, items, limit = 20000, pos = null) {
  const g = G.load(data);
  const cover = { hammer: 1, bomb: 9, rocket: Math.max(g.W, g.H) };
  const failed = new Set();
  const CUT = {};
  let nodes = 0;
  const go = (now, m, held) => {
    let count = 0;
    for (let i = 0; i < now.length; i += 1) if (now[i] >= 0) count += 1;
    if (!count) return [];
    let most = m;
    for (const k of KINDS) most += held[k] * (BONUS + cover[k]);
    if (count > most) return false;
    const parts = [];
    for (let i = 0; i < now.length; i += 1) if (now[i] >= 0) parts.push(`${g.blocks[i].color[0]}${g.blocks[i].w}${g.blocks[i].h}.${now[i]}`);
    const key = `${parts.sort().join()}/${m}/${held.hammer}${held.bomb}${held.rocket}`;
    if (failed.has(key)) return false;
    nodes += 1;
    if (nodes > limit) throw CUT;
    const puts = [];
    if (m > 0) {
      const grid = G.gridOf(g, now);
      for (let i = 0; i < now.length; i += 1) {
        if (now[i] < 0) continue;
        G.paint(g, grid, i, now[i], 0);
        const spots = G.spotsOf(g, grid, i, now[i]);
        G.paint(g, grid, i, now[i], 1);
        const front = spots.find((at) => g.blocks[i].front[at]);
        if (front !== undefined) {
          const next = now.slice();
          next[i] = -1;
          const rest = go(next, m - 1, held);
          if (rest) return [{ type: 'move', id: i, to: { x: front % g.W, y: Math.floor(front / g.W) } }, ...rest];
        }
        for (let k = 1; k < spots.length; k += 1) if (!g.blocks[i].front[spots[k]]) puts.push([i, spots[k]]);
      }
    }
    for (const item of KINDS) {
      if (!held[item]) continue;
      const after = { ...held, [item]: held[item] - 1 };
      for (const { ids, action } of hitsOf(g, now, item)) {
        const next = now.slice();
        for (const i of ids) next[i] = -1;
        const rest = go(next, m === 0 ? BONUS : m, after);
        if (rest) return [action, ...rest];
      }
    }
    for (const [i, to] of puts) {
      const next = now.slice();
      next[i] = to;
      const rest = go(next, m - 1, held);
      if (rest) return [{ type: 'move', id: i, to: { x: to % g.W, y: Math.floor(to / g.W) } }, ...rest];
    }
    failed.add(key);
    return false;
  };
  try {
    return go(pos || G.startPos(g), moves, { ...NONE, ...items });
  } catch (error) {
    if (error === CUT) return null;
    throw error;
  }
}

// 規則どおりに n 回でたらめに置いて・出して、途中の盤のデータにする
function scramble(rng, data, n) {
  const g = G.load(data);
  const pos = G.startPos(g);
  for (let k = 0; k < n; k += 1) {
    const alive = [...pos.keys()].filter((i) => pos[i] >= 0);
    if (alive.length < 2) break;
    const i = rng.pick(alive);
    const grid = G.gridOf(g, pos);
    G.paint(g, grid, i, pos[i], 0);
    const spots = G.spotsOf(g, grid, i, pos[i]);
    const to = rng.pick(spots);
    pos[i] = g.blocks[i].front[to] ? -1 : to;
  }
  const blocks = data.blocks.flatMap((b, i) => (pos[i] < 0 ? [] : [[b[0], pos[i] % g.W, Math.floor(pos[i] / g.W), b[3], b[4]]]));
  return trim({ ...data, blocks });
}

// かべでないマスが、2つ以上に分かれているか（ブロックは見ない）
function isSplit(data) {
  const bare = G.load({ ...data, blocks: [[data.exits[0][0], 0, 0, 1, 1]] });
  const grid = G.gridOf(bare, Int16Array.from([-1]));
  const seen = new Set();
  let parts = 0;
  for (let at = 0; at < data.w * data.h; at += 1) {
    if (grid[at] || seen.has(at)) continue;
    parts += 1;
    G.spotsOf(bare, grid, 0, at).forEach((to) => seen.add(to));
  }
  return parts > 1;
}

// 同じ色・同じ大きさの2個が、かべだけでも互いの場所へ行けないか
function hasFarTwins(data) {
  const g = G.load(data);
  const walls = G.gridOf(g, Int16Array.from(g.blocks, () => -1));
  return g.blocks.some((a, i) =>
    g.blocks.some((b, j) => j > i && a.color === b.color && a.w === b.w && a.h === b.h && !G.spotsOf(g, walls, i, a.start).includes(b.start)),
  );
}

// ---------------------------------------------------------------------------
// 場面を作って、判定とくらべる
// ---------------------------------------------------------------------------
const helpsBySearch = (data, items, limit) => {
  // 手数0：そのアイテムをはじめに使って届くもの
  const g = G.load(data);
  return KINDS.filter((item) => {
    if (!items[item]) return false;
    return hitsOf(g, G.startPos(g), item).some(({ ids }) => {
      const pos = G.startPos(g);
      for (const i of ids) pos[i] = -1;
      return Boolean(search(data, BONUS, { ...items, [item]: items[item] - 1 }, limit, pos));
    });
  });
};

// 同じ色で大きさのちがう2個が、かべで分かれた別の側にいるか
function hasFarSizes(data) {
  const bare = G.load({ ...data, blocks: [[data.exits[0][0], 0, 0, 1, 1]] });
  const grid = G.gridOf(bare, Int16Array.from([-1]));
  return data.blocks.some((a) =>
    data.blocks.some((b) => a !== b && a[0] === b[0] && (a[3] !== b[3] || a[4] !== b[4]) && !G.spotsOf(bare, grid, 0, a[2] * data.w + a[1]).includes(b[2] * data.w + b[1])),
  );
}

// want 場面を作る。答えは、まちがい（wrong）の一覧と、数（tally）。splitOnly は、空きマスが2つ以上に分かれた場面だけ
function scenes(want, seed, { limit = 8000, play = true, times = null, splitOnly = false } = {}) {
  const rng = Dopa.rng.create(seed);
  const tally = {};
  const wrong = [];
  const add = (k) => (tally[k] = (tally[k] || 0) + 1);
  for (let made = 0; made < want; ) {
    const items = { ...NONE, ...rng.pick(KITS) };
    const moves = rng.int(4);
    const far = moves + items.hammer * 4 + items.bomb * 7 + items.rocket * 5;
    const count = Math.max(1, Math.min(14, far - 2 + rng.int(5)));
    const source = rng.int(3) ? 'wild' : 'pool';
    let data = source === 'wild' ? wildData(rng, count) : poolData(rng, count);
    data = scramble(rng, data, rng.int(5));
    if (!data.blocks.length || (splitOnly && !isSplit(data))) continue;
    made += 1;
    assert.deepEqual(Array.from(B.problems(data)), [], `作った盤の形：${JSON.stringify(data)}`);
    const board = B.fromData(data);
    const label = () => JSON.stringify({ seed, at: made, moves, items, data });

    const line = search(data, moves, items, limit);
    let at = process.hrtime.bigint();
    const got = J.canClear(board, moves, items);
    if (times) times.push(Number(process.hrtime.bigint() - at) / 1e6);

    const split = isSplit(data);
    const twins = hasFarTwins(data);
    add('場面');
    add(`盤:${source}`);
    if (data.w >= 6 && data.h >= 7) add('大きい盤（6×7 以上）');
    if (split) add('分かれた');
    if (twins) add('届かない所に同じ種類の2個');
    const sizes = split && hasFarSizes(data);
    if (sizes) add('両側に同じ色の大きさ違い');
    if (KINDS.some((k) => items[k])) add('アイテムあり');
    if (line === null) add('総当たり打ち切り');
    else if (line) {
      add('届く');
      if (split) add('分かれた・届く');
      if (twins) add('届かない所に同じ種類の2個・届く');
      if (data.w >= 6 && data.h >= 7) add('大きい盤・届く');
      if (sizes) add('両側に同じ色の大きさ違い・届く');
      if (got === false) wrong.push(`届くのに false ${label()} 手順 ${JSON.stringify(line)}`);
    } else {
      add('届かない');
      if (got === false) add('届かない→false');
      const held = KINDS.reduce((sum, k) => sum + items[k], 0);
      add(`届かない・アイテム${held}`);
      if (got === false) add(`届かない・アイテム${held}→false`);
      if (got === true) wrong.push(`届かないのに true ${label()}`);
      if (split) {
        add('分かれた・届かない');
        if (got === false) add('分かれた・届かない→false');
        if (KINDS.some((k) => items[k])) {
          add('分かれた・アイテムあり・届かない');
          if (got === false) add('分かれた・アイテムあり・届かない→false');
        }
      }
    }
    // アイテムなしで確かに要る手数は、本当の最少を超えない
    if (made % 4 === 0) {
      const g = G.load(data);
      let best = null;
      try {
        best = G.solve(g, { max: 3, cap: 20000 });
      } catch (error) {
        best = null;
      }
      if (best) {
        add('need を照らした');
        if (J.need(board) > data.blocks.length + best.setups) wrong.push(`need が多すぎる ${J.need(board)} > ${data.blocks.length + best.setups} ${label()}`);
      }
    }
    // 手数0：届くアイテムは勧める。false なら何も勧めない
    if (moves === 0 && KINDS.some((k) => items[k])) {
      const helps = Array.from(J.helps(board, items));
      if (got === false && helps.length) wrong.push(`false なのに勧める ${label()}`);
      if (got !== false && !helps.length) wrong.push(`false でないのに勧めない ${label()}`);
      if (line && made % 3 === 0) {
        for (const item of helpsBySearch(data, items, 3000)) if (!helps.includes(item)) wrong.push(`${item} で届くのに勧めない ${label()}`);
        add('手数0の勧めを照らした');
      }
    }
    // 届く手順は、エンジンで指せて、途中で終わらせない
    if (play && line && line.length) {
      let state = T.stateOf(board, moves, items, Dopa.boards.normal[0].id);
      if (moves === 0) state = { ...state, phase: 'stuck' };
      const rescued = playOut(state, line, label());
      add('エンジンで指した');
      if (rescued) add('手数が増える手順');
    }
  }
  return { tally, wrong };
}

module.exports = { Dopa, T, G, NONE, KINDS, wildData, poolData, search, scramble, scenes, hitsOf, isSplit, hasFarTwins, exitCells };
