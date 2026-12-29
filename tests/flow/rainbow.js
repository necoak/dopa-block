'use strict';
// にじのある盤の確かめの本体（持ち主：qa。T-513。docs/api.md 11.10節、D-086）。rainbow.test.js が使う。
//
// 答えは実装と別の組み立て（./grid.js の規則と、./walls.js の総当たり search）で出す。Dopa.judge も tests/helpers/ の
// 総当たり・場面も使わない。盤は ./walls.js の作り方（しきり・ばらばらのかべ・材料の盤）から作り、ブロックをにじに塗る。
// かべのない盤も混ぜる。にじは、始めの盤の条件（どの色も、にじでないものが1個はいる）をこえて塗る
// （途中の盤では、その色のブロックがなくなっても出口は残り、にじは使える）。

const assert = require('node:assert/strict');
const G = require('./grid.js');
const W = require('./walls.js');
const { playOut, T } = require('./over.js');
const { loadPoolEngine } = require('../helpers/engine.js');

const { Dopa, NONE, KINDS } = W;
const B = Dopa.board;
const J = Dopa.judge;
const SIDES = ['top', 'right', 'bottom', 'left'];
const BONUS = 3;
const KITS = [{}, {}, {}, { hammer: 1 }, { bomb: 1 }, { rocket: 1 }, { hammer: 2 }, { bomb: 2 }, { rocket: 2 }, { hammer: 1, bomb: 1 }, { hammer: 1, rocket: 1 }, { bomb: 1, rocket: 1 }];
const plain = (v) => structuredClone(v);
const isRainbow = (b) => b[0] === 'rainbow';

// ブロック（データの形）を1〜3個、にじに塗る。4回に1回は、同じ色・大きさのものをまとめて（にじの2個が、かべの両側に出やすい）
function paint(rng, data) {
  const blocks = data.blocks.map((b) => [...b]);
  let targets;
  if (rng.int(4) === 0) {
    const [color, , , w, h] = rng.pick(blocks);
    targets = blocks.filter((b) => b[0] === color && b[3] === w && b[4] === h);
  } else targets = rng.shuffle(blocks);
  for (const b of targets.slice(0, 1 + rng.int(3))) b[0] = 'rainbow';
  return { ...data, blocks };
}

function drawData(rng, count) {
  const data = rng.int(3) ? W.wildData(rng, count) : W.poolData(rng, count);
  return rng.int(3) ? data : { ...data, walls: [] };
}

const hasSameSize = (data, color) => data.blocks.some((a) => isRainbow(a) && data.blocks.some((b) => b[0] === color && a[3] === b[3] && a[4] === b[4]));

// 手数0：そのアイテムをはじめに使って届くもの
function helpsBySearch(data, items, limit) {
  const g = G.load(data);
  return KINDS.filter((item) => {
    if (!items[item]) return false;
    return W.hitsOf(g, G.startPos(g), item).some(({ ids }) => {
      const pos = G.startPos(g);
      for (const i of ids) pos[i] = -1;
      return Boolean(W.search(data, BONUS, { ...items, [item]: items[item] - 1 }, limit, pos));
    });
  });
}

// want 場面を作って、判定とくらべる。wrong は、まちがいの一覧
function scenes(want, seed, { limit = 4000, play = true } = {}) {
  const rng = Dopa.rng.create(seed);
  const tally = {};
  const wrong = [];
  const add = (k) => (tally[k] = (tally[k] || 0) + 1);
  for (let made = 0; made < want; ) {
    const items = { ...NONE, ...rng.pick(KITS) };
    const moves = rng.int(4);
    const far = moves + items.hammer * 4 + items.bomb * 7 + items.rocket * 5;
    const count = Math.max(1, Math.min(14, far - 2 + rng.int(5)));
    let data = W.scramble(rng, drawData(rng, count), rng.int(5));
    if (!data.blocks.length) continue;
    data = paint(rng, data);
    made += 1;
    const board = B.fromData(data);
    const label = () => JSON.stringify({ seed, at: made, moves, items, data });
    const line = W.search(data, moves, items, limit);
    const got = J.canClear(board, moves, items);

    add('場面');
    add(data.walls.length ? 'かべあり' : 'かべなし');
    if (data.walls.length && W.isSplit(data)) add('分かれた');
    for (const b of data.blocks) if (isRainbow(b)) add(`にじ${b[3]}×${b[4]}`);
    const red = hasSameSize(data, 'red');
    if (red) add('同じ大きさの にじと赤');
    if (line === null) add('総当たり打ち切り');
    else if (line) {
      add('届く');
      if (red) add('同じ大きさの にじと赤・届く');
      if (got === false) wrong.push(`届くのに false ${label()} 手順 ${JSON.stringify(line)}`);
    } else {
      add('届かない');
      if (got === false) add('届かない→false');
      if (got === true) wrong.push(`届かないのに true ${label()}`);
    }
    if (moves === 0 && KINDS.some((k) => items[k])) {
      const helps = Array.from(J.helps(board, items));
      if (got === false && helps.length) wrong.push(`false なのに勧める ${label()}`);
      if (got !== false && !helps.length) wrong.push(`false でないのに勧めない ${label()}`);
      if (line && made % 3 === 0) {
        for (const item of helpsBySearch(data, items, 2000)) if (!helps.includes(item)) wrong.push(`${item} で届くのに勧めない ${label()}`);
        add('手数0の勧めを照らした');
      }
    }
    if (play && line && line.length) {
      let state = T.stateOf(board, moves, items, Dopa.boards.normal[0].id);
      if (moves === 0) state = { ...state, phase: 'stuck' };
      playOut(state, line, label());
      add('エンジンで指した');
    }
  }
  return { tally, wrong };
}

// 材料の盤の全色をにじに塗る形（over.js の「ちょうどの手数」に渡す）
function paintedPool(n, seed) {
  const rng = Dopa.rng.create(seed);
  return rng
    .shuffle(Array.from(Dopa.boards.normal))
    .slice(0, n)
    .map((d) => paint(rng, plain(d)));
}

// ---------------------------------------------------------------------------
// 規則：角・side・タップ・じゃまなブロック（11.10節の表を、盤のデータから数え直す）
// ---------------------------------------------------------------------------
// その位置で、前にある出口（上 → 右 → 下 → 左の順）
function doorsAt(data, [color, , , bw, bh], x, y) {
  const list = [];
  for (const side of SIDES) {
    for (const [c, s, at, len] of data.exits) {
      if (s !== side || (color !== 'rainbow' && c !== color)) continue;
      const along = side === 'top' || side === 'bottom';
      const touches = side === 'top' ? y === 0 : side === 'bottom' ? y + bh === data.h : side === 'left' ? x === 0 : x + bw === data.w;
      if (touches && (along ? x : y) >= at && (along ? x + bw : y + bh) <= at + len) list.push({ side, color: c });
    }
  }
  return list;
}
const outAt = (data, [, , , bw, bh], side, x, y) => (side === 'top' ? { x, y: -bh } : side === 'bottom' ? { x, y: data.h } : side === 'left' ? { x: -bw, y } : { x: data.w, y });

// そのブロックが (x, y) に置けるか（盤の中で、かべにもほかのブロックにも重ならない）
function placeable(data, id, x, y) {
  const [, , , bw, bh] = data.blocks[id];
  if (x + bw > data.w || y + bh > data.h) return false;
  const hit = (ax, ay, aw, ah) => x < ax + aw && ax < x + bw && y < ay + ah && ay < y + bh;
  return !data.walls.some(([wx, wy]) => hit(wx, wy, 1, 1)) && !data.blocks.some(([, ax, ay, aw, ah], i) => i !== id && hit(ax, ay, aw, ah));
}

// 行けるマス → 歩数
function distances(data, id) {
  const g = G.load(data);
  const pos = G.startPos(g);
  const grid = G.gridOf(g, pos);
  G.paint(g, grid, id, pos[id], 0);
  const [, , , bw, bh] = data.blocks[id];
  const free = (x, y) => {
    if (x < 0 || y < 0 || x + bw > data.w || y + bh > data.h) return false;
    for (let dy = 0; dy < bh; dy += 1) for (let dx = 0; dx < bw; dx += 1) if (grid[(y + dy) * data.w + x + dx]) return false;
    return true;
  };
  const dist = new Map([[pos[id], 0]]);
  for (const queue = [pos[id]]; queue.length; ) {
    const at = queue.shift();
    const x = at % data.w;
    const y = (at - x) / data.w;
    for (const [nx, ny] of [[x, y - 1], [x + 1, y], [x, y + 1], [x - 1, y]]) {
      const to = ny * data.w + nx;
      if (dist.has(to) || !free(nx, ny)) continue;
      dist.set(to, dist.get(at) + 1);
      queue.push(to);
    }
  }
  return dist;
}

// 取り除くと出口の前へ行けるようになるブロックの、いちばん少ない数（かべだけでも行けなければ0）
function leastBlockers(data, id) {
  const g = G.load(data);
  const others = data.blocks.map((b, i) => i).filter((i) => i !== id);
  const opens = (gone) => {
    const pos = G.startPos(g);
    for (const i of gone) pos[i] = -1;
    const grid = G.gridOf(g, pos);
    G.paint(g, grid, id, pos[id], 0);
    return G.spotsOf(g, grid, id, pos[id]).some((at) => g.blocks[id].front[at]);
  };
  if (!opens(others)) return 0;
  const pick = (k, from, chosen) => {
    if (!k) return opens(chosen);
    for (let n = from; n <= others.length - k; n += 1) if (pick(k - 1, n + 1, [...chosen, others[n]])) return true;
    return false;
  };
  for (let k = 0; ; k += 1) if (pick(k, 0, [])) return k;
}

function checkRules(data, tally) {
  const add = (k) => (tally[k] = (tally[k] || 0) + 1);
  const board = B.fromData(data);
  const label = () => JSON.stringify(data);
  data.blocks.forEach((block, id) => {
    const rainbow = isRainbow(block);
    const dist = distances(data, id);
    const spots = Array.from(B.reach(board, id));
    assert.deepEqual(
      spots.map((p) => `${p.y * data.w + p.x}:${p.steps}:${p.exit}`).sort(),
      [...dist].map(([at, n]) => `${at}:${n}:${doorsAt(data, block, at % data.w, Math.floor(at / data.w)).length > 0}`).sort(),
      `ブロック${id} の行ける所と出口の前 ${label()}`,
    );
    for (let at = 0; at < data.w * data.h; at += 1) {
      const to = { x: at % data.w, y: Math.floor(at / data.w) };
      const doors = dist.has(at) ? doorsAt(data, block, to.x, to.y) : [];
      if (doors.length > 1) add('角');
      // exitFrom は、行けるかは見ない（置けるマスかと、出口の前かだけ）
      const stand = placeable(data, id, to.x, to.y) ? doorsAt(data, block, to.x, to.y) : [];
      for (const side of [undefined, ...SIDES]) {
        const of = (list) => {
          const door = side ? list.find((d) => d.side === side) : list[0];
          return door ? { side: door.side, out: outAt(data, block, door.side, to.x, to.y), ...(rainbow && { exit: door.color }) } : null;
        };
        const got = B.exitFrom(board, id, to, side);
        assert.deepEqual(got && plain(got), of(stand), `exitFrom ${id} ${at} ${side} ${label()}`);
        const want = of(doors);
        const moved = B.move(board, id, to, side);
        if (want) {
          const out = plain(moved.steps[1]);
          assert.equal(moved.out, true, label());
          assert.deepEqual([out.type, out.color, out.side, out.out, out.exit, 'exit' in out], ['blockOut', block[0], want.side, want.out, want.exit, rainbow], `move ${id} ${at} ${side} ${label()}`);
          assert.equal(moved.board.blocks.length, data.blocks.length - 1);
        } else if (side || !dist.has(at)) assert.equal(moved.error, 'unreachable', `move ${id} ${at} ${side} ${label()}`);
        else if (dist.get(at) === 0) assert.equal(moved.error, 'samePlace', label());
        else assert.equal(moved.out, false, label());
      }
    }
    const tapped = B.tap(board, id);
    const open = [...dist].map(([at, n]) => ({ at, n, doors: doorsAt(data, block, at % data.w, Math.floor(at / data.w)) })).filter((c) => c.doors.length);
    if (open.length) {
      const nearest = Math.min(...open.map((c) => c.n));
      const near = open.filter((c) => c.n === nearest);
      const best = Math.min(...near.map((c) => SIDES.indexOf(c.doors[0].side)));
      const goals = near.filter((c) => SIDES.indexOf(c.doors[0].side) === best);
      const [moved, out] = plain(tapped.steps);
      const end = moved.path[moved.path.length - 1];
      assert.equal(moved.path.length - 1, nearest, `タップの歩数 ${id} ${label()}`);
      assert.equal(out.side, SIDES[best], `タップの出る辺 ${id} ${label()}`);
      assert.ok(goals.some((c) => c.at === end.y * data.w + end.x), `タップの行き先 ${id} ${label()}`);
      assert.equal(out.exit, rainbow ? goals[0].doors[0].color : undefined, label());
      if (new Set(near.map((c) => c.doors[0].side)).size > 1) add('同じ近さで辺がちがう');
      add('タップで出る');
    } else {
      assert.equal(tapped.blocked, true, label());
      const least = leastBlockers(data, id);
      assert.equal(tapped.blockers.length, least, `じゃまなブロックの数 ${id} ${Array.from(tapped.blockers)} ${label()}`);
      add(least ? 'じゃまあり' : '道がない');
    }
    if (rainbow) add('にじ');
  });
}

// 4辺の出口を角に寄せた盤を作る（角が出やすいように）
function cornerData(rng) {
  const w = 4 + rng.int(3);
  const h = 5 + rng.int(3);
  const len = () => 2 + rng.int(2);
  for (;;) {
    const colors = rng.shuffle(['red', 'blue', 'yellow', 'green']);
    const [a, b, c, d] = [len(), len(), len(), len()];
    const exits = [
      [colors[0], 'top', rng.int(2) ? 0 : w - a, a],
      [colors[1], 'right', rng.int(2) ? 0 : h - b, b],
      [colors[2], 'bottom', rng.int(2) ? 0 : w - c, c],
      [colors[3], 'left', rng.int(2) ? 0 : h - d, d],
    ].filter(() => rng.int(5));
    if (!exits.length) continue;
    const taken = new Set();
    const blocks = [];
    for (let t = 0; t < 60 && blocks.length < 2 + rng.int(6); t += 1) {
      const [bw, bh] = rng.pick(Array.from(Dopa.config.shapes, (s) => [s[0], s[1]]));
      const [x, y] = [rng.int(w - bw + 1), rng.int(h - bh + 1)];
      const cells = [];
      for (let dy = 0; dy < bh; dy += 1) for (let dx = 0; dx < bw; dx += 1) cells.push(`${x + dx},${y + dy}`);
      if (cells.some((s) => taken.has(s))) continue;
      cells.forEach((s) => taken.add(s));
      blocks.push([rng.int(2) ? 'rainbow' : rng.pick(exits)[0], x, y, bw, bh]);
    }
    if (blocks.length) return { w, h, exits, blocks, walls: [] };
  }
}

function rulesRun(n, seed) {
  const rng = Dopa.rng.create(seed);
  const tally = {};
  for (let k = 0; k < n; k += 1) checkRules(k % 2 ? cornerData(rng) : paint(rng, drawData(rng, 2 + rng.int(8))), tally);
  return tally;
}

// ---------------------------------------------------------------------------
// 出せるものは先に出してよい（11.10節）。総当たり search で届く場面の、出せるブロックを1個ずつ出しても届く
// ---------------------------------------------------------------------------
function outFirst(want, seed) {
  const rng = Dopa.rng.create(seed);
  const tally = { にじを先に出した: 0, ほかを先に出した: 0, 置き直しが要る場面: 0, 打ち切り: 0 };
  while (tally.にじを先に出した + tally.ほかを先に出した < want) {
    const data = paint(rng, drawData(rng, 3 + rng.int(9)));
    let moves = data.blocks.length;
    let line = W.search(data, moves, {}, 3000);
    while (line === false && moves < data.blocks.length + 2) line = W.search(data, (moves += 1), {}, 3000);
    if (!Array.isArray(line)) continue;
    const g = G.load(data);
    for (const [id] of G.openOf(g, G.startPos(g))) {
      const pos = G.startPos(g);
      pos[id] = -1;
      const rest = W.search(data, moves - 1, {}, 6000, pos);
      if (rest === null) {
        tally.打ち切り += 1;
        continue;
      }
      assert.ok(Array.isArray(rest), `ブロック${id} を先に出すと届かない ${JSON.stringify({ moves, data })}`);
      tally[isRainbow(data.blocks[id]) ? 'にじを先に出した' : 'ほかを先に出した'] += 1;
      if (moves > data.blocks.length) tally.置き直しが要る場面 += 1;
    }
  }
  return tally;
}

// ---------------------------------------------------------------------------
// 通し：島1の10面を、にじ（とかべ）の盤にして遊ぶ
// ---------------------------------------------------------------------------
// 1手ごとに：ブロックの色は始めの盤のまま（view・state・控え）。ときどき保存して読み直す。必ず結果に着く
function playRainbow(seed, runs, { mode = 'normal' } = {}) {
  const Game = loadPoolEngine();
  const rng = Game.rng.create(seed);
  const colorsOf = new Map();
  Game.boards.islands[0][mode] = Array.from({ length: 10 }, (_, i) => {
    let data;
    let found = null;
    while (!found || (mode === 'dopa' && found.setups !== 0)) {
      data = paint(rng, drawData(rng, 3 + rng.int(8)));
      try {
        found = G.solve(G.load(data), { max: 3, cap: 40000 });
      } catch (error) {
        found = null; // 打ち切り
      }
    }
    const id = `${mode[0]}${900 + i}`;
    const { walls, ...rest } = data;
    Game.boards[mode].push({ ...rest, ...(walls.length && { walls }), id, setups: found.setups, par: mode === 'dopa' ? null : data.blocks.length + found.setups });
    colorsOf.set(id, data.blocks.map((b) => b[0]));
    return id;
  });
  const { game, anyAction, follower } = require('./game.js')(Game, { lineEvery: 1, needEvery: 4 });
  const play = Game.rng.create(`${seed} play`);
  const tally = {};
  const add = (k) => (tally[k] = (tally[k] || 0) + 1);
  for (let n = 0; n < runs; n += 1) {
    const g = game(Game.engine.create({ seed: n, mode }), `rainbow ${mode} #${n}`, tally);
    const next = n % 2 ? follower(play, 25, [60, 0, 25, 15, 0]) : null;
    for (let i = 0; g.view.phase !== 'result'; i += 1) {
      assert.ok(i < 1500, `rainbow ${mode} #${n}：終わらない`);
      const v = g.view;
      let action;
      if (next) action = next(g);
      else if (v.phase === 'over') action = { type: v.canUndo && play.int(3) === 0 && i < 300 ? 'undo' : 'giveUp' };
      else if (v.phase === 'stuck') {
        const held = v.items.filter((item) => item.left > 0);
        action = held.length
          ? { type: 'item', item: play.pick(held).key, x: play.int(v.board.w), y: play.int(v.board.h), dir: play.pick(['row', 'col']) }
          : { type: 'giveUp' };
      } else action = anyAction(play, v, mode === 'dopa' ? [25, 60, 10, 0, 0] : [65, 0, 20, i < 300 ? 8 : 0, 0]);
      g.act(action);
      const colors = colorsOf.get(g.state.boards[g.state.stage - 1].id);
      for (const board of [g.state.board, g.view.board, ...g.state.history.map((h) => h.board)]) {
        for (const b of board.blocks) assert.equal(b.color, colors[b.id], `色が変わった #${n}`);
      }
      if (g.view.board.blocks.some((b) => b.color === 'rainbow' && b.mark === '∩')) add('にじが盤にある手');
      else assert.ok(!g.view.board.blocks.some((b) => b.color === 'rainbow'), 'にじの印');
      if (g.view.phase !== 'result' && play.int(6) === 0) {
        const S = Game.save;
        const read = S.parse(S.serialize({ ...S.empty(), runs: { normal: null, dopa: null, [mode]: g.state }, mode }));
        assert.ok(!read.broken && read.data.runs[mode], `にじの回が保存で落ちる（${g.view.phase}） #${n}`);
        assert.deepEqual(plain(read.data.runs[mode]), plain(g.state));
        g.reload(read.data.runs[mode]);
        add('reload');
      }
    }
    add(`end:${g.view.result.reason}`);
  }
  return tally;
}

module.exports = { Dopa, paint, drawData, cornerData, scenes, paintedPool, checkRules, rulesRun, helpsBySearch, outFirst, playRainbow };
