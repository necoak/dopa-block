'use strict';
// にじ（docs/api.md 11.10節、docs/backlog.md T-513）のテスト。規則・形の確かめ・エンジン・保存・自動プレイ・盤の道具。
// クリア不能の判定は judge.test.js と long.js。規則は、テストの中で作った盤で見る（tests/helpers/rainbow.js）。

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { loadEngine, loadPoolEngine } = require('../helpers/engine.js');
const { data, freeze, plain, randomAction, randomData } = require('../helpers/boards.js');
const { solidData, placeAt } = require('../helpers/walls.js');
const { RAINBOW, isRainbow, paintData, paint, recolor, wildStart } = require('../helpers/rainbow.js');
const { clearable } = require('../helpers/brute.js');

const Dopa = loadPoolEngine();
const B = Dopa.board;
const tool = import('../../tools/boards.mjs');
const NONE = { hammer: 0, bomb: 0, rocket: 0 };
const ORDER = ['top', 'right', 'bottom', 'left'];

const mk = (w, h, exits, blocks, walls) => freeze(plain(B.fromData(data(w, h, exits, blocks, walls))));
const fronts = (board, id) => plain(B.reach(board, id)).filter((p) => p.exit).map((p) => [p.x, p.y]);

const rng = Dopa.rng.create('rainbow.test');
// アイテムなしで解ける、にじ1〜3個の盤。半分は、かべもある
const solid = tool.then(({ findSetups }) => {
  const make = (kind, max) => (_, i) => {
    const source = i % 2 ? solidData(Dopa, findSetups, rng, Dopa.boards[kind], { max }).data : plain(rng.pick(Dopa.boards[kind]));
    const made = paintData(rng, source, 1 + rng.int(3));
    const board = freeze(plain(B.fromData(made)));
    const found = findSetups(Dopa, board, { max: source.setups }); // 出口が増えるだけなので、もとの盤より多くは要らない
    return { data: { ...made, setups: found.setups, par: kind === 'dopa' ? null : made.blocks.length + found.setups }, board, ...found };
  };
  return { normal: Array.from({ length: 14 }, make('normal', 4)), dopa: Array.from({ length: 10 }, make('dopa', 0)) };
});

// ---- 動き（11.10節の表） ----

// 4辺に1つずつ出口があり、上と右が右上の角で、下と左が左下の角で接している
const FOUR = [['red', 'top', 3, 2], ['blue', 'right', 0, 3], ['yellow', 'bottom', 0, 2], ['green', 'left', 4, 2]];

test('にじは、どの色の出口の前でも出られる。幅が収まることと、辺に着いていることは、ほかの色と同じ。出口の色のブロックが残っているかは関係しない', () => {
  const at = (w, h) => fronts(mk(5, 6, FOUR, [[RAINBOW, 2, 2, w, h]]), 0).map(String).sort();
  assert.deepEqual(at(1, 1), ['0,4', '0,5', '1,5', '3,0', '4,0', '4,1', '4,2']);
  assert.deepEqual(at(2, 1), ['0,4', '0,5', '3,0', '3,1', '3,2']);
  assert.deepEqual(at(1, 3), ['0,3', '1,3', '3,0', '4,0'], '左の出口（高さ2）には収まらない');
  assert.deepEqual(at(3, 1), ['0,4', '0,5', '2,0', '2,1', '2,2'], '上と下の出口（幅2）には収まらない');
  // 出切ったところと、出た出口の色
  const one = mk(5, 6, FOUR, [[RAINBOW, 2, 2, 1, 1]]);
  assert.equal(B.exitFrom(one, 0), null);
  assert.deepEqual(plain(B.exitFrom(one, 0, { x: 3, y: 0 })), { side: 'top', out: { x: 3, y: -1 }, exit: 'red' });
  assert.deepEqual(plain(B.exitFrom(one, 0, { x: 4, y: 2 })), { side: 'right', out: { x: 5, y: 2 }, exit: 'blue' });
  assert.deepEqual(plain(B.move(one, 0, { x: 1, y: 5 })), {
    board: { w: 5, h: 6, exits: plain(one.exits), blocks: [] },
    steps: [
      { type: 'blockMoved', id: 0, path: [{ x: 2, y: 2 }, { x: 2, y: 3 }, { x: 2, y: 4 }, { x: 2, y: 5 }, { x: 1, y: 5 }], by: 'drag' },
      { type: 'blockOut', id: 0, color: RAINBOW, x: 1, y: 5, w: 1, h: 1, side: 'bottom', out: { x: 1, y: 6 }, exit: 'yellow', last: true },
    ],
    out: true,
  });
  // 出口の前でないところには、置ける
  assert.deepEqual(plain(B.move(one, 0, { x: 2, y: 0 })).board.blocks, [{ id: 0, color: RAINBOW, x: 2, y: 0, w: 1, h: 1 }]);
});

test('角のにじ：side のとおりの出口から出る。省くと 上 → 右 → 下 → 左。その辺の出口の前でない side は unreachable', () => {
  const sides = { top: { side: 'top', out: { x: 4, y: -1 }, exit: 'red' }, right: { side: 'right', out: { x: 5, y: 0 }, exit: 'blue' }, bottom: { side: 'bottom', out: { x: 0, y: 6 }, exit: 'yellow' }, left: { side: 'left', out: { x: -1, y: 5 }, exit: 'green' } };
  // [角のマス, 前にある出口（並びの順）]。始めからそこにいても、引いて来ても同じ
  for (const [to, near] of [[{ x: 4, y: 0 }, ['top', 'right']], [{ x: 0, y: 5 }, ['bottom', 'left']]]) {
    for (const [x, y] of [[to.x, to.y], [2, 2]]) {
      // 出口のデータの並びにはよらない
      for (const exits of [FOUR, [...FOUR].reverse()]) {
        const board = mk(5, 6, exits, [[RAINBOW, x, y, 1, 1]]);
        for (const side of [undefined, null, ...ORDER]) {
          const want = side ? near.includes(side) && sides[side] : sides[near[0]];
          assert.deepEqual(plain(B.exitFrom(board, 0, to, side)), want || null);
          const r = plain(B.move(board, 0, to, side));
          if (!want) assert.deepEqual(r, { error: 'unreachable' }, side);
          else assert.deepEqual([r.out, r.steps[1].side, r.steps[1].out, r.steps[1].exit, r.board.blocks], [true, want.side, want.out, want.exit, []]);
        }
      }
    }
  }
  // 出口の前でないところへ、side を付けて引いた・行けないところ・知らないブロック
  const one = mk(5, 6, FOUR, [[RAINBOW, 2, 2, 1, 1]]);
  assert.deepEqual(plain(B.move(one, 0, { x: 2, y: 3 }, 'top')), { error: 'unreachable' });
  assert.deepEqual(plain(B.move(one, 0, { x: 9, y: 3 }, 'top')), { error: 'unreachable' });
  assert.deepEqual(plain(B.move(one, 5, { x: 4, y: 0 }, 'top')), { error: 'unknownBlock' });
});

test('side は、にじでなくても渡してよい：自分の出口の辺なら、省いたときと同じ。角でも、ほかの色の出口からは出ない。exit は付かない', () => {
  const board = mk(5, 6, FOUR, [['blue', 2, 0, 1, 1], ['red', 1, 1, 1, 1]]);
  const to = { x: 4, y: 0 };
  assert.deepEqual(plain(B.exitFrom(board, 0, to)), { side: 'right', out: { x: 5, y: 0 } });
  assert.deepEqual(plain(B.exitFrom(board, 0, to, 'right')), plain(B.exitFrom(board, 0, to)));
  assert.deepEqual(plain(B.move(board, 0, to, 'right')), plain(B.move(board, 0, to)));
  assert.ok(!('exit' in B.move(board, 0, to).steps[1]));
  assert.equal(B.exitFrom(board, 0, to, 'top'), null);
  assert.deepEqual(plain(B.move(board, 0, to, 'top')), { error: 'unreachable' });
});

test('タップ：にじは、いちばん近い出口へ走る（出口の色はどれでもよい）。同じ近さなら 上 → 右 → 下 → 左。角でも同じ', () => {
  const tapOf = (x, y, w = 5, exits = FOUR) => {
    const r = plain(B.tap(mk(w, 6, exits, [[RAINBOW, x, y, 1, 1]]), 0));
    const { exit, x: tx, y: ty } = r.steps[1];
    return [exit, tx, ty, r.steps[0].path.length - 1, r.steps[0].by];
  };
  assert.deepEqual(tapOf(2, 1), ['red', 3, 0, 2, 'tap'], '上も右も2歩');
  assert.deepEqual(tapOf(2, 2), ['blue', 4, 2, 2, 'tap']);
  assert.deepEqual(tapOf(1, 3), ['yellow', 1, 5, 2, 'tap'], '下も左も2歩');
  assert.deepEqual(tapOf(1, 4), ['yellow', 1, 5, 1, 'tap'], '下も左も1歩');
  assert.deepEqual(tapOf(4, 0), ['red', 4, 0, 0, 'tap'], '始めから角');
  assert.deepEqual(tapOf(0, 5), ['yellow', 0, 5, 0, 'tap']);
  // 上の段のまん中から、どちらも2歩。道だけなら右へ行くほうを先に見つけるが、上の出口（左の端）から出る
  assert.deepEqual(tapOf(3, 0, 6, [['blue', 'right', 0, 2], ['red', 'top', 0, 2]]), ['red', 1, 0, 2, 'tap']);
});

test('じゃまなブロック：全部の出口への道のうち、重なるブロックがいちばん少ない1本。にじは、ほかのブロックの道もふさぎ、アイテムで壊れる', () => {
  const exits = [['red', 'top', 0, 2], ['blue', 'right', 4, 2]];
  // 上へは2個、右へは1個
  const blocks = [[RAINBOW, 0, 5, 1, 1], ['red', 0, 3, 3, 1], ['red', 3, 3, 1, 1], ['red', 4, 3, 1, 1], ['blue', 0, 1, 3, 1], ['blue', 3, 0, 1, 2], ['red', 4, 0, 1, 2], ['blue', 1, 4, 1, 2]];
  const board = mk(5, 6, exits, blocks);
  assert.deepEqual(plain(B.tap(board, 0)), { blocked: true, blockers: [7] });
  assert.deepEqual(plain(B.tap(recolor(board, 0, 'red'), 0)), { blocked: true, blockers: [1, 4] });
  // にじが、赤の道をふさぐ
  const shut = mk(3, 4, [['red', 'top', 0, 2]], [['red', 0, 3, 1, 1], [RAINBOW, 0, 1, 3, 1]]);
  assert.deepEqual(plain(B.tap(shut, 0)), { blocked: true, blockers: [1] });
  for (const [item, at] of [['hammer', { x: 2, y: 1 }], ['bomb', { x: 1, y: 0 }], ['rocket', { x: 0, y: 1, dir: 'row' }]]) {
    assert.deepEqual(plain(B.useItem(shut, item, at)).steps, [{ type: 'blockBroken', id: 1, color: RAINBOW, x: 0, y: 1, w: 3, h: 1, last: false }], item);
  }
});

test('でたらめな盤2,400（半分は、かべもある）：にじは「どの出口の色にもなれるブロック」。出口の前・side・タップの歩数と行き先・じゃまなブロックの数が、色を替えたものと合う', () => {
  const seen = { corner: 0, tie: 0, out: 0, blocked: 0, none: 0, shapes: new Set() };
  for (let i = 0; i < 2400; i += 1) {
    const board = plain(paint(rng, plain(wildStart(Dopa, rng, i % 2 === 0)), 1));
    const block = board.blocks.find(isRainbow);
    const { id } = block;
    const as = board.exits.map((exit) => ({ exit, board: recolor(board, id, exit.color) }));
    seen.shapes.add(block.w + '×' + block.h);
    const lists = as.map((one) => plain(B.reach(one.board, id)));
    const list = plain(B.reach(board, id));
    assert.deepEqual(list, lists[0].map((p, k) => ({ ...p, exit: lists.some((l) => l[k].exit) })), JSON.stringify(board));
    for (const p of list) {
      const at = { x: p.x, y: p.y };
      const bySide = {};
      for (const one of as) {
        const found = plain(B.exitFrom(one.board, id, at));
        if (found) bySide[found.side] = { ...found, exit: one.exit.color };
      }
      const near = ORDER.filter((side) => bySide[side]);
      assert.equal(p.exit, near.length > 0);
      if (near.length > 1) seen.corner += 1;
      assert.deepEqual(plain(B.exitFrom(board, id, at)), bySide[near[0]] || null);
      if (!p.exit) continue;
      for (const side of ORDER) assert.deepEqual(plain(B.exitFrom(board, id, at, side)), bySide[side] || null);
      for (const side of near) {
        const r = plain(B.move(board, id, at, side));
        assert.deepEqual([r.out, r.steps[1].side, r.steps[1].exit, r.board.blocks.length], [true, side, bySide[side].exit, board.blocks.length - 1]);
      }
    }
    // タップ：いちばん近い出口の色に替えたときと、道まで同じ
    const tap = plain(B.tap(board, id));
    const taps = as.map((one) => ({ exit: one.exit, r: plain(B.tap(one.board, id)) }));
    const outs = taps.filter(({ r }) => r.out).sort((a, b) => a.r.steps[0].path.length - b.r.steps[0].path.length || ORDER.indexOf(a.exit.side) - ORDER.indexOf(b.exit.side));
    if (outs.length) {
      const [{ exit, r }] = outs;
      const { last, ...left } = r.steps[1];
      assert.deepEqual(tap.steps, [r.steps[0], { ...left, color: RAINBOW, exit: exit.color, last }]);
      if (outs.length > 1 && outs[1].r.steps[0].path.length === r.steps[0].path.length) seen.tie += 1;
      seen.out += 1;
    } else {
      const counts = taps.map(({ r }) => r.blockers.length).filter((n) => n > 0);
      assert.equal(tap.blocked, true);
      assert.equal(tap.blockers.length, counts.length ? Math.min(...counts) : 0);
      seen[counts.length ? 'blocked' : 'none'] += 1;
    }
  }
  assert.ok(seen.corner >= 40 && seen.tie >= 40 && seen.out >= 800 && seen.blocked >= 300 && seen.none >= 10 && seen.shapes.size === 6, JSON.stringify({ ...seen, shapes: [...seen.shapes] }));
});

// ---- 盤のデータ ----

test('problems：にじの出口と、どの出口にも収まらないにじを言う。どの色も、にじでないブロックが1個以上いる', () => {
  const exits = [['red', 'top', 0, 2], ['blue', 'left', 0, 2]];
  const why = (blocks, list = exits) => plain(B.problems(data(5, 6, list, blocks)));
  const base = [['red', 0, 5, 1, 1], ['blue', 4, 5, 1, 1]];
  assert.deepEqual(why([...base, [RAINBOW, 2, 2, 3, 1]]), [], '横に長くても、左の出口に収まる');
  assert.deepEqual(why([...base, [RAINBOW, 2, 2, 2, 2]]), []);
  const top = [['red', 'top', 0, 2]];
  assert.deepEqual(why([base[0], [RAINBOW, 2, 2, 3, 1]], top), ['ブロック1：どの出口にも収まらない大きさ']);
  assert.deepEqual(why([base[0], [RAINBOW, 2, 2, 1, 3]], top), []);
  assert.deepEqual(why([base[0], [RAINBOW, 4, 5, 1, 1]]), ['blue のブロックがない'], 'にじは、青の1個に数えない');
  assert.ok(why([...base, [RAINBOW, 2, 2, 1, 1]], [...exits, [RAINBOW, 'right', 0, 2]]).some((p) => /^出口2：.*rainbow/.test(p)));
  assert.deepEqual(why([[RAINBOW, 2, 2, 1, 1]], []), ['ブロック0：rainbow の出口がない']);
  // 反転と色の入れ替えで、にじは、にじのまま
  const b = plain(B.fromData(data(5, 6, exits, [...base, [RAINBOW, 1, 2, 3, 1]]), { flip: true, colors: { red: 'blue', blue: 'red' } }));
  assert.deepEqual(b.blocks[2], { id: 2, color: RAINBOW, x: 1, y: 2, w: 3, h: 1 });
});

test('島1・島2の盤と材料の300盤には、にじがない（にじの島の盤の数は boards.test.js）。config の色は4つのままで、にじは別にある', () => {
  for (const Game of [Dopa, loadEngine()]) {
    const early = Game.boards.islands.slice(0, 2).flatMap((island) => [...island.normal, ...island.dopa]);
    const boards = [...Game.boards.normal, ...Game.boards.dopa].filter((d) => Game === Dopa || early.includes(d.id));
    assert.equal(boards.length, Game === Dopa ? 300 : 40);
    for (const d of boards) assert.ok(!d.blocks.some(([color]) => color === RAINBOW), d.id);
    assert.equal(Game.config.colors.length, 4);
    assert.deepEqual(plain(Game.config.rainbow), { key: RAINBOW, label: 'にじ', mark: '∩' });
  }
});

// ---- エンジン・保存・自動プレイ ----

test('エンジン：手を進めても、もどしても、書いて読み直しても、にじは色を失わない。blockOut の exit は、にじのときだけ、出た出口の色', async () => {
  const boards = await solid;
  const seen = {};
  for (const mode of ['normal', 'dopa']) {
    const Game = loadEngine();
    boards[mode].slice(0, 10).forEach((made, i) => placeAt(Game, mode, i + 1, made.data));
    const { create, apply, view } = Game.engine;
    for (let seed = 1; seed <= 8; seed += 1) {
      const random = Game.rng.create('rainbow ' + mode + seed);
      let state = create({ seed, mode, from: { stage: seed, items: { hammer: 2, bomb: 1, rocket: 1 } } });
      for (let k = 0; k < 150 && state.phase !== 'result'; k += 1) {
        const first = boards[mode][state.stage - 1].board;
        for (const board of [state.board, ...state.history.map((h) => h.board), view(state).board]) {
          for (const b of board.blocks) {
            assert.equal(b.color, first.blocks[b.id].color);
            if (b.mark) assert.equal(b.mark === '∩', isRainbow(b));
          }
        }
        const text = Game.save.serialize({ ...Game.save.empty(), runs: { normal: null, dopa: null, [mode]: state } });
        const back = Game.save.parse(text).data.runs[mode];
        assert.deepEqual(plain(back), plain(state));
        const action = randomAction(Game, random, state);
        if (action.type === 'giveUp' && state.phase === 'play') continue;
        // 角では、押した辺を渡す
        if (action.type === 'move' && random.chance(0.5)) {
          const side = random.pick(ORDER);
          if (Game.board.exitFrom(state.board, action.id, action.to, side)) action.side = side;
        }
        const r = apply(freeze(state), action);
        assert.deepEqual(plain(apply(back, action)), plain(r));
        for (const e of r.events) {
          seen[e.type] = (seen[e.type] || 0) + 1;
          if (e.type !== 'blockOut') continue;
          assert.equal('exit' in e, e.color === RAINBOW);
          if (!e.exit) continue;
          seen.rainbow = (seen.rainbow || 0) + 1;
          assert.ok(first.exits.some((v) => v.color === e.exit && v.side === e.side && (/top|bottom/.test(v.side) ? e.x >= v.at && e.x + e.w <= v.at + v.len : e.y >= v.at && e.y + e.h <= v.at + v.len)));
          if (action.side) assert.equal(e.side, action.side);
        }
        state = r.state;
      }
    }
  }
  for (const type of ['blockMoved', 'blockOut', 'blockBroken', 'undone', 'tapBlocked', 'rainbow']) assert.ok(seen[type] > 3, type + JSON.stringify(seen));
});

test('エンジン：move の side が規則に届く。違う辺は断られ、何も変わらない。にじの点・れんぞく・かけらは、ほかの色と同じ', () => {
  const Game = loadEngine();
  placeAt(Game, 'normal', 1, { w: 5, h: 6, setups: 0, par: 5, exits: FOUR, blocks: [[RAINBOW, 4, 0, 1, 1], ['red', 3, 1, 1, 2], ['blue', 2, 3, 2, 1], ['yellow', 1, 2, 1, 1], ['green', 2, 5, 1, 1]] });
  const { create, apply } = Game.engine;
  const state = freeze(plain(create({ seed: 1, mode: 'normal' })));
  const go = (side) => apply(state, { type: 'move', id: 0, to: { x: 4, y: 0 }, ...(side && { side }) });
  const outOf = (r) => plain(r.events).find((e) => e.type === 'blockOut');
  assert.deepEqual([go().events, go('top').events].map((e) => plain(e)[1].exit), ['red', 'red']);
  assert.deepEqual(outOf(go('right')), { type: 'blockOut', id: 0, color: RAINBOW, x: 4, y: 0, w: 1, h: 1, side: 'right', out: { x: 5, y: 0 }, exit: 'blue', last: false, n: 1, big: false, combo: 1, points: 10 });
  assert.deepEqual(plain(go('right').state), plain(go('top').state), 'どの出口から出ても、残りは同じ');
  assert.equal(go('right').state.shards.stage, 1);
  const no = go('left');
  assert.deepEqual([plain(no.events), no.state], [[{ type: 'rejected', reason: 'unreachable' }], state]);
});

test('保存：にじをほかの色に変えた回・ほかの色をにじに変えた回は捨てる。にじのない盤の回には、にじの文字が出てこない', async () => {
  const { normal } = await solid;
  const Game = loadEngine();
  placeAt(Game, 'normal', 1, normal[0].data);
  const run = plain(Game.engine.create({ seed: 1, mode: 'normal' }));
  const read = (board) => Game.save.parse(JSON.stringify({ ...plain(Game.save.empty()), runs: { normal: { ...run, board }, dopa: null } })).data.runs.normal;
  assert.ok(read(run.board));
  const rainbow = run.board.blocks.find(isRainbow);
  const other = run.board.blocks.find((b) => !isRainbow(b));
  assert.equal(read(recolor(run.board, rainbow.id, 'red')), null);
  assert.equal(read(recolor(run.board, other.id, RAINBOW)), null);
  const usual = loadEngine();
  for (const mode of ['normal', 'dopa']) for (const island of [1, 2]) assert.ok(!JSON.stringify(usual.engine.create({ seed: 1, mode, island })).includes(RAINBOW));
});

test('自動プレイ：にじのある盤も消し切る。置き直しは、最少より少なくならない', async () => {
  const { normal, dopa } = await solid;
  let cleared = 0;
  for (const made of [...normal, ...dopa]) {
    for (const player of ['greedy', 'ahead', 'random']) {
      const r = Dopa.sim.playBoard({ board: made.board, player, seed: 1 });
      if (r.cleared) cleared += 1;
      if (made.setups === 0) assert.equal(r.cleared, true);
      if (r.cleared) assert.ok(r.setups >= made.setups, `${player} ${r.setups} ${made.setups}`);
    }
  }
  assert.ok(cleared >= 60, `消し切った ${cleared}/72`);
  const Game = loadEngine();
  dopa.forEach((made, i) => placeAt(Game, 'dopa', i + 1, made.data));
  for (const player of ['greedy', 'random']) assert.equal(Game.sim.many({ n: 1, mode: 'dopa', player })[0].cleared, true, 'でたらめのタップだけでも消し切れる');
});

// ---- 盤の道具（tools/boards.mjs） ----

test('道具：にじのある盤を解いた手は、規則どおりに指せて消し切れる（openBlocks・findSetups・findFrontSetups・randomOrders）', async () => {
  const { openBlocks, replay, findFrontSetups, randomOrders } = await tool;
  const { normal, dopa } = await solid;
  let [front, open] = [0, 0];
  for (const { board, setups, moves } of [...normal, ...dopa]) {
    const list = openBlocks(Dopa, board);
    assert.deepEqual(list, board.blocks.filter((b) => fronts(board, b.id).length).map((b) => b.id));
    open += list.filter((id) => isRainbow(board.blocks[id])).length;
    assert.deepEqual([replay(Dopa, board, moves).blocks.length, moves.length], [0, board.blocks.length + setups]);
    const first = findFrontSetups(Dopa, board, setups);
    if (!first) continue;
    front += 1;
    assert.deepEqual([replay(Dopa, board, first.moves).blocks.length, first.moves.length], [0, moves.length]);
  }
  assert.ok(front >= 10 && open >= 5, `${front} ${open}`);
  for (const { board } of dopa) assert.equal(randomOrders(Dopa, board, { n: 5, seed: 1 }).cleared, 5);
});

test('道具：下ごしらえの最少の数が、規則だけの総当たりと同じ（にじのある小さい盤）', async () => {
  const { findSetups } = await tool;
  const seen = {};
  for (let i = 0; i < 300; i += 1) {
    const small = plain(paint(rng, plain(B.fromData(randomData(Dopa, rng, { w: 3 + rng.int(2), h: 4, colors: 2, fill: 0.95 }))), 1 + rng.int(2)));
    const found = findSetups(Dopa, small, { max: 2 });
    const most = small.blocks.length + (found ? found.setups : 2);
    const answer = found ? [clearable(Dopa, small, most, NONE, 3000), clearable(Dopa, small, most - 1, NONE, 3000)] : [clearable(Dopa, small, most, NONE, 3000)];
    if (answer.includes(null)) continue;
    assert.deepEqual(answer, found ? [true, false] : [false], JSON.stringify(small));
    const name = found ? found.setups : 'なし';
    seen[name] = (seen[name] || 0) + 1;
  }
  assert.ok(seen[0] > 5 && seen[1] > 5 && seen['なし'] > 5, JSON.stringify(seen));
});

test('道具：にじは1行の中で n と書き、読み直すと同じ盤になる（赤の r とまざらない）', async () => {
  const { packBoard, useBoards } = await tool;
  const { normal, dopa } = await solid;
  const pool = { normal: normal.map((m, i) => ({ ...plain(m.data), id: 'n' + (900 + i) })), dopa: dopa.map((m, i) => ({ ...plain(m.data), id: 'd' + (900 + i) })) };
  const { source, boards } = useBoards(pool, [{ normal: pool.normal.map((b) => b.id), dopa: pool.dopa.map((b) => b.id) }]);
  const sandbox = { Dopa: { config: Dopa.config } };
  vm.runInNewContext(source, sandbox);
  assert.deepEqual(plain(sandbox.Dopa.boards), plain(boards));
  assert.deepEqual(plain(sandbox.Dopa.boards.normal), pool.normal);
  assert.ok(pool.normal.every((b) => b.blocks.some(([color]) => color === RAINBOW)));
  const one = { id: 'n999', w: 5, h: 6, setups: 0, exits: [['red', 'top', 0, 2]], blocks: [['red', 0, 5, 1, 1], [RAINBOW, 2, 3, 2, 1]] };
  assert.equal(packBoard(one), 'n999 560 rt02 r0511n2321');
});

test('道具：lookOf は、にじを、どの出口の色とも別のものとして書く。反転と色の入れ替えで、同じ盤のまま', async () => {
  const { lookOf, checkBoard } = await tool;
  const asData = (b) => ({ w: b.w, h: b.h, exits: b.exits.map((e) => [e.color, e.side, e.at, e.len]), blocks: b.blocks.map((v) => [v.color, v.x, v.y, v.w, v.h]), walls: (b.walls || []).map(({ x, y }) => [x, y]) });
  const looks = new Set();
  let count = 0;
  for (const { data: d } of Object.values(await solid).flat()) {
    const twin = asData(plain(B.fromData(d, { flip: true, colors: { red: 'blue', blue: 'red' } })));
    assert.equal(lookOf(twin), lookOf(d));
    const at = d.blocks.findIndex(([color]) => color === RAINBOW);
    for (const color of [RAINBOW, ...d.exits.map(([c]) => c)]) {
      looks.add(lookOf({ ...d, blocks: d.blocks.map((b, i) => (i === at ? [color, ...b.slice(1)] : b)) }));
      count += 1;
    }
    assert.ok(!lookOf(d).includes('undefined'));
  }
  assert.equal(looks.size, count, 'にじを、どの色に替えても、別の盤');
  // にじは、盤の色の数に数えない
  const [{ data: d }] = (await solid).normal;
  const stage = { w: d.w, h: d.h, colors: d.exits.length, setups: [0, 5], walls: [0, 9] };
  assert.deepEqual(checkBoard(Dopa, 'normal', d, [stage]).filter((p) => /色の数/.test(p)), []);
});
