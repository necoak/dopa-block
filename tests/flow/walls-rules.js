'use strict';
// かべの規則・詰みがないこと・通しの確かめの本体（持ち主：qa。T-506。docs/api.md 11.3節）。
// walls.test.js（少ない回数）と walls.long.js（多い回数）が使う。期待は 11.3節の文から、答えは ./grid.js で数える。

const assert = require('node:assert/strict');
const { loadPoolEngine } = require('../helpers/engine.js');
const G = require('./grid.js');
const W = require('./walls.js');

const KINDS = ['hammer', 'bomb', 'rocket'];
const plain = (v) => structuredClone(v);

// でたらめなかべの盤（途中まで動かしたもの）
function drawScene(rng, count) {
  for (;;) {
    const data = W.scramble(rng, rng.int(3) ? W.wildData(rng, count) : W.poolData(rng, count), rng.int(5));
    if (data.blocks.length) return data;
  }
}

// ---------------------------------------------------------------------------
// 規則の層：reach・path・move・tap（じゃまなブロック）・アイテム
// ---------------------------------------------------------------------------
// ブロック i の行けるマス → 歩数（grid.js の塗り方と、上右下左の1歩）
function distances(g, pos, i) {
  const grid = G.gridOf(g, pos);
  G.paint(g, grid, i, pos[i], 0);
  const b = g.blocks[i];
  const free = (x, y) => {
    if (x < 0 || y < 0 || x + b.w > g.W || y + b.h > g.H) return false;
    for (let dy = 0; dy < b.h; dy += 1) for (let dx = 0; dx < b.w; dx += 1) if (grid[(y + dy) * g.W + x + dx]) return false;
    return true;
  };
  const dist = new Map([[pos[i], 0]]);
  for (const queue = [pos[i]]; queue.length; ) {
    const at = queue.shift();
    const x = at % g.W;
    const y = (at - x) / g.W;
    for (const [nx, ny] of [[x, y - 1], [x + 1, y], [x, y + 1], [x - 1, y]]) {
      const to = ny * g.W + nx;
      if (dist.has(to) || !free(nx, ny)) continue;
      dist.set(to, dist.get(at) + 1);
      queue.push(to);
    }
  }
  return { dist, free };
}

// 取り除くと block i が出口の前へ行けるようになるブロックの、いちばん少ない数。かべだけでも行けなければ null
function leastBlockers(g, pos, i) {
  const others = [...pos.keys()].filter((k) => k !== i && pos[k] >= 0);
  const opens = (gone) => {
    const now = pos.slice();
    for (const k of gone) now[k] = -1;
    const grid = G.gridOf(g, now);
    G.paint(g, grid, i, now[i], 0);
    return G.spotsOf(g, grid, i, now[i]).some((at) => g.blocks[i].front[at]);
  };
  if (!opens(others)) return null;
  const pick = (k, from, chosen) => {
    if (!k) return opens(chosen);
    for (let n = from; n <= others.length - k; n += 1) if (pick(k - 1, n + 1, [...chosen, others[n]])) return true;
    return false;
  };
  for (let k = 0; ; k += 1) if (pick(k, 0, [])) return k;
}

function checkRules(Dopa, data, tally = {}) {
  const B = Dopa.board;
  const add = (k, n = 1) => (tally[k] = (tally[k] || 0) + n);
  const board = B.fromData(data);
  const walls = data.walls.map(([x, y]) => ({ x, y }));
  const solid = new Set(data.walls.map(([x, y]) => y * data.w + x));
  const g = G.load(data);
  const pos = G.startPos(g);
  const label = () => JSON.stringify(data);
  assert.deepEqual(plain(board.walls), walls, `読んだ盤のかべ ${label()}`);
  const keeps = (after, what) => assert.deepEqual(plain(after.walls), walls, `${what}でかべが落ちた ${label()}`);
  for (const block of board.blocks) {
    const i = block.id;
    const { dist, free } = distances(g, pos, i);
    const spots = Array.from(B.reach(board, i));
    assert.deepEqual(
      spots.map((p) => `${p.y * data.w + p.x}:${p.steps}:${p.exit}`).sort(),
      [...dist].map(([at, n]) => `${at}:${n}:${Boolean(g.blocks[i].front[at])}`).sort(),
      `ブロック${i} の行ける所 ${label()}`,
    );
    for (let at = 0; at < data.w * data.h; at += 1) {
      const to = { x: at % data.w, y: Math.floor(at / data.w) };
      const way = B.path(board, i, to);
      if (!dist.has(at)) {
        assert.equal(way, null, `行けないはずの所へ道がある ${label()}`);
        assert.equal(B.move(board, i, to).error, 'unreachable', `行けないはずの所へ動く ${label()}`);
        add('行けないマス');
        continue;
      }
      assert.equal(way.length, dist.get(at) + 1, `道の長さ ${label()}`);
      for (let n = 0; n < way.length; n += 1) {
        assert.ok(free(way[n].x, way[n].y), `道が、かべかブロックに重なる ${label()}`);
        if (n) assert.equal(Math.abs(way[n].x - way[n - 1].x) + Math.abs(way[n].y - way[n - 1].y), 1, `道が飛んでいる ${label()}`);
      }
      const moved = B.move(board, i, to);
      if (moved.board) keeps(moved.board, 'move ');
    }
    const tapped = B.tap(board, i);
    const open = [...dist.keys()].some((at) => g.blocks[i].front[at]);
    if (open) {
      assert.ok(tapped.out, `出られるのにタップで出ない ${label()}`);
      keeps(tapped.board, 'tap ');
      const way = tapped.steps[0].path;
      for (const p of way) assert.ok(free(p.x, p.y), `タップの道が、かべかブロックに重なる ${label()}`);
    } else {
      assert.ok(tapped.blocked, `出られないのに ${JSON.stringify(tapped)} ${label()}`);
      const least = leastBlockers(g, pos, i);
      const blockers = Array.from(tapped.blockers);
      assert.equal(blockers.length, least || 0, `じゃまなブロックの数（かべを通る道は数えない） ${blockers} ${label()}`);
      if (least) {
        const now = pos.slice();
        for (const id of blockers) now[id] = -1;
        const { dist: after } = distances(g, now, i);
        assert.ok([...after.keys()].some((at) => g.blocks[i].front[at]), `じゃまなブロックを除いても出られない ${blockers} ${label()}`);
        add('じゃまなブロックあり');
      } else add('かべで道がない');
    }
    add('ブロック');
  }
  // アイテムは、かべで止まらない。かべのマスを選んでもよい
  for (const item of KINDS) {
    const got = new Map();
    for (const { ids, action } of W.hitsOf(g, pos, item)) got.set(ids.join(), action);
    for (let y = 0; y < data.h; y += 1) {
      for (let x = 0; x < data.w; x += 1) {
        for (const dir of item === 'rocket' ? ['row', 'col'] : [undefined]) {
          const ids = Array.from(B.targets(board, item, { x, y, dir }));
          const want = data.blocks.flatMap(([, bx, by, bw, bh], id) => {
            const x0 = item === 'hammer' ? x : item === 'bomb' ? x - 1 : dir === 'row' ? 0 : x;
            const x1 = item === 'hammer' ? x : item === 'bomb' ? x + 1 : dir === 'row' ? data.w - 1 : x;
            const y0 = item === 'hammer' ? y : item === 'bomb' ? y - 1 : dir === 'col' ? 0 : y;
            const y1 = item === 'hammer' ? y : item === 'bomb' ? y + 1 : dir === 'col' ? data.h - 1 : y;
            return bx <= x1 && bx + bw - 1 >= x0 && by <= y1 && by + bh - 1 >= y0 ? [id] : [];
          });
          assert.deepEqual(ids, want, `${item} の当たる範囲 ${x},${y},${dir} ${label()}`);
          const used = B.useItem(board, item, { x, y, dir });
          if (!ids.length) {
            assert.equal(used.error, 'noTarget', `壊れるものがないのに ${label()}`);
            if (solid.has(y * data.w + x)) add(`かべを選んで noTarget:${item}`);
          } else {
            keeps(used.board, 'アイテム');
            if (solid.has(y * data.w + x)) add(`かべを選んで壊れる:${item}`);
          }
        }
      }
    }
  }
  return tally;
}

function rulesRun(n, seed) {
  const Dopa = W.Dopa;
  const rng = Dopa.rng.create(seed);
  const tally = {};
  for (let k = 0; k < n; k += 1) checkRules(Dopa, drawScene(rng, 2 + rng.int(9)), tally);
  return tally;
}

// ---------------------------------------------------------------------------
// 詰まない：アイテムなしで解けるかべの盤は、でたらめに動かしたあとも解ける
// ---------------------------------------------------------------------------
function solveOrNull(data, max) {
  try {
    return { found: G.solve(G.load(data), { max, cap: 60000 }) };
  } catch (error) {
    return null; // 打ち切り
  }
}

// アイテムなしで解けるかべの盤。split は、空きマスが2つ以上に分かれた盤だけ
function solidData(rng, count, { split = false } = {}) {
  for (;;) {
    const data = split || rng.int(2) ? W.wildData(rng, count) : W.poolData(rng, count);
    if (split && !W.isSplit(data)) continue;
    const solved = solveOrNull(data, 3);
    if (solved && solved.found) return { data, setups: solved.found.setups };
  }
}

function stuckFree(boards, scenesPer, seed) {
  const rng = W.Dopa.rng.create(seed);
  const tally = { 盤: 0, 場面: 0, 打ち切り: 0, 分かれた盤: 0 };
  for (let n = 0; n < boards; n += 1) {
    const { data } = solidData(rng, 4 + rng.int(9), { split: n % 2 === 0 });
    tally.盤 += 1;
    if (W.isSplit(data)) tally.分かれた盤 += 1;
    for (let k = 0; k < scenesPer; k += 1) {
      const moved = W.scramble(rng, data, 1 + rng.int(12));
      const solved = solveOrNull(moved, 8);
      if (!solved) tally.打ち切り += 1;
      else {
        assert.ok(solved.found, `動かしたあと解けない ${JSON.stringify({ data, moved })}`);
        tally.場面 += 1;
      }
    }
  }
  return tally;
}

// ---------------------------------------------------------------------------
// 通し：島1の10面を、かべの盤にして遊ぶ（このためのエンジンを別に読む）
// ---------------------------------------------------------------------------
// locked：アイテムなしでは解けない盤（出口へ行けないブロックがある）も使う
function walled(seed, { locked = false } = {}) {
  const Dopa = loadPoolEngine();
  const rng = Dopa.rng.create(seed);
  const solidOf = new Map();
  for (const mode of ['normal', 'dopa']) {
    Dopa.boards.islands[0][mode] = Array.from({ length: 10 }, (_, i) => {
      let data;
      let setups;
      for (;;) {
        if (locked && mode === 'normal') {
          data = rng.int(2) ? W.wildData(rng, 3 + rng.int(6)) : W.poolData(rng, 3 + rng.int(6));
          const solved = solveOrNull(data, 3);
          if (!solved || solved.found) continue;
          setups = 2; // 手数に少し余りをつけて、手数0で止まってからアイテムを使う場面も出す
        } else {
          ({ data, setups } = solidData(rng, 3 + rng.int(9)));
          // ドパモードは、出せるものを出すだけで消し切れる盤
          if (mode === 'dopa' && setups !== 0) continue;
        }
        break;
      }
      const id = `${mode[0]}${900 + i}`;
      Dopa.boards[mode].push({ ...data, id, setups, par: mode === 'dopa' ? null : data.blocks.length + setups });
      solidOf.set(id, data);
      return id;
    });
  }
  return { Dopa, solidOf };
}

// runs 回遊ぶ。1手ごとに：かべが動かない・重ならない・view と保存に残る・読み直しても同じ回が続く。必ず結果に着く
function playWalled(seed, runs, { locked = false, mode = 'normal' } = {}) {
  const { Dopa, solidOf } = walled(seed, { locked });
  const E = Dopa.engine;
  const S = Dopa.save;
  const { game, anyAction, follower } = require('./game.js')(Dopa, { lineEvery: 1, needEvery: 4 });
  const rng = Dopa.rng.create(`${seed} play`);
  const tally = {};
  for (let n = 0; n < runs; n += 1) {
    const g = game(E.create({ seed: n, mode }), `walls ${mode} #${n}`, tally);
    const next = !locked && n % 2 ? follower(rng, 25, [60, 0, 25, 15, 0]) : null;
    for (let i = 0; g.view.phase !== 'result'; i += 1) {
      assert.ok(i < 1500, `walls ${mode} #${n}：終わらない（残り ${g.view.blocksLeft}・手数 ${g.view.moves.left}）`);
      const v = g.view;
      let action;
      if (next) action = next(g);
      else if (v.phase === 'over') action = { type: v.canUndo && rng.int(3) === 0 && i < 300 ? 'undo' : 'giveUp' };
      else if (v.phase === 'stuck') {
        const held = v.items.filter((item) => item.left > 0);
        action = held.length
          ? { type: 'item', item: rng.pick(held).key, x: rng.int(v.board.w), y: rng.int(v.board.h), dir: rng.pick(['row', 'col']) }
          : { type: 'giveUp' };
      } else action = anyAction(rng, v, mode === 'dopa' ? [25, 60, 10, 0, 0] : [65, 0, 20, i < 300 ? 8 : 0, 0]);
      g.act(action);
      const data = solidOf.get(g.state.boards[g.state.stage - 1].id);
      const walls = data.walls.map(([x, y]) => ({ x, y }));
      assert.deepEqual(plain(g.view.board.walls), walls, `view のかべ #${n}`);
      assert.deepEqual(plain(g.state.board.walls), walls, `state のかべ #${n}`);
      for (const b of g.state.board.blocks) {
        for (const { x, y } of walls) assert.ok(!(x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h), `ブロックがかべに重なる #${n}`);
      }
      for (const h of g.state.history) assert.deepEqual(plain(h.board.walls), walls, `控えのかべ #${n}`);
      if (g.view.phase !== 'result' && rng.int(6) === 0) {
        const read = S.parse(S.serialize({ ...S.empty(), runs: { normal: null, dopa: null, [mode]: g.state }, mode }));
        assert.ok(!read.broken && read.data.runs[mode], `かべの回が保存で落ちる（${g.view.phase}） #${n}`);
        g.reload(read.data.runs[mode]);
        tally.reload = (tally.reload || 0) + 1;
      }
    }
    tally[`end:${g.view.result.reason}`] = (tally[`end:${g.view.result.reason}`] || 0) + 1;
  }
  return tally;
}

module.exports = { checkRules, rulesRun, stuckFree, playWalled, walled, solidData };
