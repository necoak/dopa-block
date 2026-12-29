'use strict';
// かべ（docs/api.md 11.2・11.3節、docs/backlog.md T-506）のテスト。規則・形の確かめ・エンジン・保存・自動プレイ・盤の道具。
// クリア不能の判定は judge.test.js と long.js。盤はテストの中で作る（tests/helpers/walls.js）。入っているかべの盤（島2・3）は boards.test.js、材料は pool-made.test.js・pool-wall.test.js。

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { loadEngine, loadPoolEngine } = require('../helpers/engine.js');
const { data, freeze, plain, randomAction, randomData } = require('../helpers/boards.js');
const { solidData, placeAt, wildBoard } = require('../helpers/walls.js');
const { clearable } = require('../helpers/brute.js');

const Dopa = loadPoolEngine();
const B = Dopa.board;
const tool = import('../../tools/boards.mjs');
const NONE = { hammer: 0, bomb: 0, rocket: 0 };

const mk = (w, h, exits, blocks, walls) => freeze(plain(B.fromData(data(w, h, exits, blocks, walls))));
const spots = (board, id) => plain(B.reach(board, id)).map((p) => [p.x, p.y]);
const RED_TOP = ['red', 'top', 0, 2];
const row = (n, y, but = []) => Array.from({ length: n }, (_, x) => [x, y]).filter(([x]) => !but.includes(x));

const rng = Dopa.rng.create('walls.test');
const WILD = Array.from({ length: 120 }, () => freeze(plain(wildBoard(Dopa, rng)))); // 解けるとは限らない盤
// アイテムなしで解ける盤。normal は材料の通常の盤から、dopa はドパモードの盤（下ごしらえ0）から
const solid = tool.then(({ findSetups }) => ({
  normal: Array.from({ length: 12 }, () => solidData(Dopa, findSetups, rng, Dopa.boards.normal)),
  dopa: Array.from({ length: 10 }, () => solidData(Dopa, findSetups, rng, Dopa.boards.dopa, { max: 0 })),
}));

// ---- 動き（3.1節の表と11.3節） ----

test('かべのマスは通れない。またげない。大きいブロックは、体が入るすき間だけを通れる', () => {
  // 上の2段に縦のかべ。右の列へは、下を回る
  const around = mk(3, 3, [['red', 'right', 0, 2]], [['red', 0, 0, 1, 1]], [[1, 0], [1, 1]]);
  assert.deepEqual(plain(B.reach(around, 0)).map((p) => [p.x, p.y, p.steps, p.exit]), [
    [0, 0, 0, false], [0, 1, 1, false], [0, 2, 2, false], [1, 2, 3, false], [2, 2, 4, false], [2, 1, 5, true], [2, 0, 6, true],
  ]);
  assert.deepEqual(plain(B.path(around, 0, { x: 2, y: 2 })), [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2]].map(([x, y]) => ({ x, y })));
  // 横いっぱいのかべ（しきり）：向こうへは行けない
  const cut = mk(3, 4, [RED_TOP], [['red', 0, 3, 1, 1]], row(3, 1));
  assert.deepEqual(spots(cut, 0), [[0, 3], [0, 2], [1, 3], [1, 2], [2, 3], [2, 2]]);
  for (const to of [{ x: 0, y: 1 }, { x: 0, y: 0 }]) {
    assert.equal(B.path(cut, 0, to), null);
    assert.deepEqual(plain(B.move(cut, 0, to)), { error: 'unreachable' });
  }
  assert.equal(B.path(cut, 0, { x: 0, y: 2 }, { x: 1, y: 1 }), null, '始めがかべの上');
  const big = mk(4, 3, [['red', 'right', 0, 2]], [['red', 0, 0, 2, 2]], [[2, 2]]);
  assert.deepEqual(spots(big, 0), [[0, 0], [1, 0], [0, 1], [2, 0]]);
});

test('出るときも、かべを通れない：出口の前まで道がなければ出ない。あれば、よけて走って出る（引く・タップ・ドパモードのタップ）', () => {
  // 赤は出口の真下の列にいるが、あいだにかべがある
  const cut = mk(3, 4, [RED_TOP], [['red', 0, 3, 1, 1]], row(3, 1));
  assert.deepEqual(plain(B.tap(cut, 0)), { blocked: true, blockers: [] }, 'かべのせいで道がなければ、空の配列（例外にしない）');
  assert.equal(B.exitFrom(cut, 0), null);
  // 右の端だけあいている
  const open = mk(3, 4, [RED_TOP], [['red', 0, 3, 1, 1]], row(3, 1, [2]));
  const r = plain(B.tap(open, 0));
  assert.deepEqual(r.steps[0].path, [[0, 3], [0, 2], [1, 2], [2, 2], [2, 1], [2, 0], [1, 0]].map(([x, y]) => ({ x, y })));
  assert.deepEqual([r.out, r.steps[1].type, r.steps[1].out, r.board.walls], [true, 'blockOut', { x: 1, y: -1 }, plain(open.walls)]);
  assert.deepEqual(plain(B.move(open, 0, { x: 1, y: 0 })).steps[0].path, r.steps[0].path);
  // かべのマスを from・at に渡しても、いられない
  assert.equal(B.exitFrom(mk(3, 4, [['red', 'left', 2, 2]], [['red', 2, 3, 1, 1]], [[0, 1]]), 0, { x: 0, y: 1 }), null);
});

test('かべは、だれも動かせない 1×1 のブロックと同じに道をふさぐ（でたらめな盤120で、行き先・道順・出口の前・引く・タップがみな同じ）', () => {
  let outs = 0;
  for (const board of WILD) {
    const { walls, ...rest } = plain(board);
    const stones = walls.map(({ x, y }, i) => ({ id: 100 + i, color: 'stone', x, y, w: 1, h: 1 }));
    const same = freeze({ ...rest, blocks: rest.blocks.concat(stones) });
    const steps = (r) => (r.steps || []).map(({ last, ...step }) => step); // last だけは、残りの数がちがう
    for (const { id } of rest.blocks) {
      const list = plain(B.reach(board, id));
      assert.deepEqual(list, plain(B.reach(same, id)));
      for (const to of list) {
        assert.deepEqual(plain(B.path(board, id, to)), plain(B.path(same, id, to)));
        assert.deepEqual(plain(B.exitFrom(board, id, to)), plain(B.exitFrom(same, id, to)));
        assert.deepEqual(steps(plain(B.move(board, id, to))), steps(plain(B.move(same, id, to))));
      }
      const [a, b] = [plain(B.tap(board, id)), plain(B.tap(same, id))];
      assert.deepEqual([a.out, steps(a)], [b.out, steps(b)]);
      if (a.out) outs += 1;
    }
  }
  assert.ok(outs > 100, `出た ${outs}`);
});

test('アイテム：かべは壊れず、範囲を止めない（向こうのブロックも壊れる）。かべを選んでもよい。壊れるものがなければ noTarget', () => {
  const b = mk(5, 6, [RED_TOP, ['blue', 'left', 3, 3]], [['red', 0, 2, 1, 1], ['red', 4, 2, 1, 1], ['blue', 2, 4, 1, 1]], [[1, 2], [2, 3], [3, 2]]);
  assert.deepEqual(plain(B.useItem(b, 'hammer', { x: 1, y: 2 })), { error: 'noTarget' });
  assert.deepEqual(plain(B.targets(b, 'hammer', { x: 1, y: 2 })), []);
  assert.deepEqual(plain(B.area(b, 'bomb', { x: 2, y: 3 })), { x: 1, y: 2, w: 3, h: 3 });
  assert.deepEqual(plain(B.area(b, 'rocket', { x: 2, y: 2, dir: 'row' })), { x: 0, y: 2, w: 5, h: 1 });
  const hits = [['bomb', { x: 2, y: 3 }, [2]], ['rocket', { x: 1, y: 2, dir: 'row' }, [0, 1]], ['rocket', { x: 2, y: 3, dir: 'col' }, [2]], ['hammer', { x: 4, y: 2 }, [1]]];
  for (const [item, at, ids] of hits) {
    const r = plain(B.useItem(b, item, at));
    assert.deepEqual(r.steps.map((s) => s.id), ids, item);
    assert.deepEqual(r.board.walls, plain(b.walls));
  }
  assert.deepEqual(plain(B.useItem(mk(5, 6, [RED_TOP], [['red', 0, 5, 1, 1]], [[3, 1], [3, 2]]), 'bomb', { x: 3, y: 1 })), { error: 'noTarget' }, 'かべだけの範囲');
});

test('じゃまなブロック：かべを通る道は数えない。かべがなければ選ぶ道でも、別の道を選ぶ', () => {
  const exits = [['red', 'top', 0, 2], ['green', 'right', 0, 2]];
  const blocks = [['red', 0, 4, 1, 1], ['green', 0, 2, 1, 1], ['green', 3, 2, 1, 1], ['green', 4, 2, 1, 1]];
  // 横の段。左の1つか、まん中か、右
  assert.deepEqual(plain(B.tap(mk(5, 6, exits, blocks), 0)).blocked, undefined, 'かべがなければ、まん中が空いている');
  assert.deepEqual(plain(B.tap(mk(5, 6, exits, blocks, [[1, 2], [2, 2]]), 0)), { blocked: true, blockers: [1] });
  // 左の下を、かべでふさぐ。右の2つのうち、近いほう
  assert.deepEqual(plain(B.tap(mk(5, 6, exits, blocks, [[1, 2], [2, 2], [0, 3]]), 0)), { blocked: true, blockers: [2] });
  assert.deepEqual(plain(B.tap(mk(5, 6, exits, blocks, [[1, 2], [2, 2], [0, 3], [1, 3], [2, 3], [3, 3], [4, 3]]), 0)), { blocked: true, blockers: [] });
});

test('じゃまなブロック：全部どけると出る。解ける盤なら、必ず1つ以上ある。空なのは、ほかのブロックが1つもなくても出られないときだけ', async () => {
  const boards = Object.values(await solid).flat().map((s) => s.board);
  const seen = { some: 0, none: 0 };
  for (const board of [...boards, ...WILD]) {
    for (const block of board.blocks) {
      const r = plain(B.tap(board, block.id));
      if (!r.blocked) continue;
      const gone = (ids) => ({ ...board, blocks: board.blocks.filter((b) => !ids.includes(b.id)) });
      if (r.blockers.length) assert.ok(B.tap(gone(r.blockers), block.id).out);
      else assert.ok(B.tap({ ...board, blocks: [block] }, block.id).blocked && !boards.includes(board));
      seen[r.blockers.length ? 'some' : 'none'] += 1;
    }
  }
  assert.ok(seen.some > 200 && seen.none > 20, JSON.stringify(seen));
});

// ---- 盤のデータ ----

test('fromData：かべは { x, y } で、データと同じ順。反転は x だけを裏返し、並べ直さない。かべがなければ、空の配列でも項目を付けない', () => {
  const exits = [RED_TOP];
  const blocks = [['red', 0, 5, 1, 1]];
  const walls = [[3, 1], [1, 2], [4, 2]];
  assert.deepEqual(plain(B.fromData(data(5, 6, exits, blocks, walls))).walls, [{ x: 3, y: 1 }, { x: 1, y: 2 }, { x: 4, y: 2 }]);
  assert.deepEqual(plain(B.fromData(data(5, 6, exits, blocks, walls), { flip: true })).walls, [{ x: 1, y: 1 }, { x: 3, y: 2 }, { x: 0, y: 2 }]);
  for (const none of [undefined, []]) {
    const board = B.fromData(data(5, 6, exits, blocks, none));
    assert.deepEqual(Object.keys(board), ['w', 'h', 'exits', 'blocks']);
    assert.deepEqual(plain(B.problems(data(5, 6, exits, blocks, none))), []);
  }
  // view の盤（空の配列が付いている）を渡しても、付けて返さない
  const given = { ...plain(B.fromData(data(5, 6, exits, blocks))), walls: [] };
  assert.deepEqual(Object.keys(B.move(given, 0, { x: 3, y: 3 }).board), ['w', 'h', 'exits', 'blocks']);
});

test('problems：かべの形・はみ出し・同じマス・ブロックとの重なり・出口に接するマスを、それぞれ言う', () => {
  const exits = [['red', 'top', 1, 2], ['blue', 'left', 0, 3], ['yellow', 'right', 3, 3], ['green', 'bottom', 0, 2]];
  const blocks = [['red', 1, 1, 2, 1], ['blue', 2, 2, 1, 3], ['yellow', 3, 5, 1, 1], ['green', 1, 4, 1, 1]];
  const why = (walls) => plain(B.problems(data(5, 6, exits, blocks, walls)));
  // 出口のとなりの列・同じ列の1つ内側・反対の辺は、置ける
  assert.deepEqual(why([[3, 0], [0, 3], [1, 3], [4, 2], [2, 5]]), []);
  const shape = /かべ0：\[x, y\] の整数の形でない/;
  for (const bad of [5, null, [1], [1, 2, 3], ['1', '2'], [1.5, 3], { x: 0, y: 3 }]) assert.ok(why([bad]).length === 1 && shape.test(why([bad])[0]), JSON.stringify(bad));
  for (const walls of [null, 5, 'x', { x: 0, y: 3 }]) assert.deepEqual(plain(B.problems({ ...data(5, 6, exits, blocks), walls })), ['かべ（walls）が一覧でない']);
  for (const at of [[-1, 3], [5, 3], [0, -1], [0, 6]]) assert.deepEqual(why([at]), ['かべ0：盤からはみ出している']);
  assert.deepEqual(why([[0, 3], [3, 0], [0, 3]]), ['かべ2：同じマスに2つある']);
  assert.deepEqual(why([[0, 3], [2, 3]]), ['かべ1：ブロック1 と重なっている']);
  const fronts = { red: [[1, 0], [2, 0]], blue: [[0, 0], [0, 1], [0, 2]], yellow: [[4, 3], [4, 4], [4, 5]], green: [[0, 5], [1, 5]] };
  for (const [color, cells] of Object.entries(fronts)) for (const at of cells) assert.deepEqual(why([at]), [`かべ0：${color} の出口に接している`]);
});

// ---- かべが落ちない ----

test('エンジン：手を進めても、もどしても、書いて読み直しても、state.board・控え・view のかべは始めのまま。ブロックは、かべに重ならない', async () => {
  const boards = await solid;
  const seen = {};
  for (const mode of ['normal', 'dopa']) {
    const Game = loadEngine();
    boards[mode].slice(0, 10).forEach((made, i) => placeAt(Game, mode, i + 1, made.data));
    const { create, apply, view } = Game.engine;
    for (let seed = 1; seed <= 6; seed += 1) {
      const random = Game.rng.create('walls ' + mode + seed);
      let state = create({ seed, mode, from: { stage: seed, items: { hammer: 2, bomb: 1, rocket: 1 } } });
      for (let k = 0; k < 150 && state.phase !== 'result'; k += 1) {
        const want = plain(boards[mode][state.stage - 1].board.walls);
        const kept = [state.board, ...state.history.map((h) => h.board), view(state).board];
        for (const board of kept) assert.deepEqual(plain(board.walls), want);
        const solidCells = want.map(({ x, y }) => x + ',' + y);
        for (const b of state.board.blocks) for (let y = b.y; y < b.y + b.h; y += 1) for (let x = b.x; x < b.x + b.w; x += 1) assert.ok(!solidCells.includes(x + ',' + y));
        // 書いて読むと、同じ回が続く
        const text = Game.save.serialize({ ...Game.save.empty(), runs: { normal: null, dopa: null, [mode]: state } });
        const back = Game.save.parse(text).data.runs[mode];
        assert.deepEqual(plain(back), plain(state));
        const action = randomAction(Game, random, state);
        if (action.type === 'giveUp' && state.phase === 'play') continue;
        const r = apply(freeze(state), action);
        assert.deepEqual(plain(apply(back, action)), plain(r));
        for (const e of r.events) seen[e.type] = (seen[e.type] || 0) + 1;
        state = r.state;
      }
    }
  }
  for (const type of ['blockMoved', 'blockOut', 'blockBroken', 'undone', 'tapBlocked']) assert.ok(seen[type] > 3, type + JSON.stringify(seen));
});

test('かべのない盤：state・保存に walls は出てこない。view だけが、いつも空の配列', () => {
  const Game = loadEngine();
  for (const mode of ['normal', 'dopa']) {
    for (let stage = 1; stage <= 10; stage += 1) {
      const state = Game.engine.create({ seed: 1, mode, from: { stage } });
      assert.deepEqual(Object.keys(state.board), ['w', 'h', 'exits', 'blocks']);
      const { state: after } = Game.engine.apply(state, randomAction(Game, Game.rng.create(stage), state));
      assert.ok(!JSON.stringify([state, after]).includes('wall'));
      assert.deepEqual(plain(Game.engine.view(after).board.walls), []);
    }
  }
});

test('保存：かべがない・多い・ずれている・並びがちがう・ブロックがかべに重なる回だけを捨てる（控えの盤も）。もう片方の回・★・かけらは残る', async () => {
  const { normal, dopa } = await solid;
  const Game = loadEngine();
  const made = normal.find((m) => m.data.walls.length >= 2);
  placeAt(Game, 'normal', 1, made.data);
  placeAt(Game, 'dopa', 1, dopa[0].data);
  const { create, apply } = Game.engine;
  const first = create({ seed: 3, mode: 'normal' });
  const { id, to } = made.moves[0];
  const run = plain(apply(first, { type: 'move', id, to }).state);
  assert.equal(run.history.length, 1);
  const other = plain(create({ seed: 4, mode: 'dopa' }));
  const base = plain(Game.save.empty());
  base.progress.shards = 77;
  base.progress.stars.normal[0][0] = 3;
  const read = (normalRun) => plain(Game.save.parse(JSON.stringify({ ...base, runs: { normal: normalRun, dopa: other } })));
  assert.deepEqual(read(run).data.runs, { normal: run, dopa: other });
  const { walls, ...bare } = run.board;
  const [wall, ...less] = walls;
  const free = { x: wall.x, y: wall.y === 0 ? 1 : wall.y - 1 };
  const shifted = run.board.blocks.map((b, i) => (i ? b : { ...b, x: Math.min(wall.x, bare.w - b.w), y: Math.min(wall.y, bare.h - b.h) }));
  const alone = [shifted[0]]; // ほかのブロックとは重ならない
  const bad = {
    'かべがない': bare,
    '空の配列': { ...bare, walls: [] },
    '1つ少ない': { ...bare, walls: less },
    '1つ多い': { ...bare, walls: [...walls, free] },
    '1つずれている': { ...bare, walls: [free, ...less] },
    '並びがちがう': { ...bare, walls: [...less, wall] },
    '形がちがう': { ...bare, walls: walls.map(({ x, y }) => [x, y]) },
    '一覧でない': { ...bare, walls: 5 },
    'ブロックがかべに重なる': { ...run.board, blocks: alone },
  };
  for (const [name, board] of Object.entries(bad)) {
    for (const [where, broken] of [['いまの盤', { ...run, board }], ['控え', { ...run, history: [{ ...run.history[0], board }] }]]) {
      const { data: got, broken: lost } = read(broken);
      assert.deepEqual([got.runs, got.progress, lost], [{ normal: null, dopa: other }, base.progress, false], `${where}：${name}`);
    }
  }
  // かべのない盤の回に、かべが付いていても捨てる
  const Plain = loadEngine();
  const old = plain(Plain.engine.create({ seed: 1, mode: 'normal' }));
  const reread = (board) => Plain.save.parse(JSON.stringify({ ...base, runs: { normal: { ...old, board }, dopa: null } })).data.runs.normal;
  assert.ok(reread(old.board));
  for (const extra of [[], [{ x: 1, y: 0 }]]) assert.equal(reread({ ...old.board, walls: extra }), null);
});

test('自動プレイ：かべのある盤も消し切る。置き直しは、かべのある盤での最少より少なくならない', async () => {
  const { normal, dopa } = await solid;
  let cleared = 0;
  for (const made of [...normal, ...dopa]) {
    for (const player of ['greedy', 'ahead', 'random']) {
      const r = Dopa.sim.playBoard({ board: made.board, player, seed: 1 });
      if (r.cleared) cleared += 1; // 目先の1手では、置き直しの上限（60）まで行くこともある
      if (made.setups === 0) assert.equal(r.cleared, true);
      if (r.cleared) assert.ok(r.setups >= made.setups, `${player} ${r.setups} ${made.setups}`);
    }
  }
  assert.ok(cleared >= 50, `消し切った ${cleared}/66`);
  // かべの向こうの赤は、いつまでも出られない
  const cut = mk(3, 4, [RED_TOP], [['red', 0, 3, 1, 1], ['red', 1, 0, 1, 1]], row(3, 1));
  assert.equal(Dopa.sim.playBoard({ board: cut, player: 'ahead', seed: 1 }).cleared, false);
  const Game = loadEngine();
  dopa.forEach((made, i) => placeAt(Game, 'dopa', i + 1, made.data));
  for (const player of ['greedy', 'random']) assert.equal(Game.sim.many({ n: 1, mode: 'dopa', player })[0].cleared, true, 'でたらめのタップだけでも消し切れる');
});

// ---- 盤の道具（tools/boards.mjs） ----

test('道具：かべのある盤を解いた手は、規則どおりに指せて消し切れる。でたらめな順に出しても、かべを通らない', async () => {
  const { openBlocks, replay, findFrontSetups, randomOrders } = await tool;
  const { normal, dopa } = await solid;
  let fronts = 0;
  for (const { board, setups, moves } of [...normal, ...dopa]) {
    const rule = board.blocks.filter((b) => B.reach(board, b.id).some((p) => p.exit)).map((b) => b.id);
    assert.deepEqual(openBlocks(Dopa, board), rule);
    const end = replay(Dopa, board, moves);
    assert.deepEqual([end.blocks.length, moves.length, plain(end.walls)], [0, board.blocks.length + setups, plain(board.walls)]);
    const front = findFrontSetups(Dopa, board, setups);
    if (!front) continue;
    fronts += 1;
    assert.equal(replay(Dopa, board, front.moves).blocks.length, 0);
    assert.equal(front.moves.length, moves.length);
  }
  assert.ok(fronts >= 10);
  for (const { board } of dopa) assert.equal(randomOrders(Dopa, board, { n: 5, seed: 1 }).cleared, 5);
});

test('道具：下ごしらえの最少の数が、規則だけの総当たりと同じ（かべのある小さい盤）', async () => {
  const { findSetups } = await tool;
  const seen = {};
  for (let i = 0; i < 300; i += 1) {
    const made = randomData(Dopa, rng, { w: 3 + rng.int(2), h: 4, colors: 2, fill: 0.85 });
    // 出口に接しないマスの1〜2個をかべにして、そこにいたブロックを除く
    const cells = rng.shuffle(Array.from({ length: made.w * made.h }, (_, at) => [at % made.w, Math.floor(at / made.w)]));
    const usable = cells.filter((at) => !B.problems({ ...made, blocks: [], walls: [at] }).some((why) => /接している/.test(why)));
    const walls = usable.slice(0, 1 + rng.int(2));
    const blocks = made.blocks.filter(([, x, y, w, h]) => !walls.some(([wx, wy]) => wx >= x && wx < x + w && wy >= y && wy < y + h));
    if (!blocks.length) continue;
    const small = B.fromData({ ...made, blocks, walls });
    const found = findSetups(Dopa, small, { max: 2 });
    const most = small.blocks.length + (found ? found.setups : 2);
    // その手数でちょうど消し切れて、1手少なければ消し切れない。見つからなければ、2手までの下ごしらえでは消し切れない
    const answer = found ? [clearable(Dopa, small, most, NONE, 3000), clearable(Dopa, small, most - 1, NONE, 3000)] : [clearable(Dopa, small, most, NONE, 3000)];
    const name = found ? found.setups : 'なし';
    if (answer.includes(null)) continue;
    assert.deepEqual(answer, found ? [true, false] : [false], JSON.stringify(small));
    seen[name] = (seen[name] || 0) + 1;
  }
  assert.ok(seen[0] > 5 && seen[1] > 5 && seen['なし'] > 5, JSON.stringify(seen));
});

test('道具：かべは1行の5つめの組に書き、読み直すと同じ盤になる。かべのない盤の行は変わらない', async () => {
  const { packBoard, useBoards } = await tool;
  const { normal, dopa } = await solid;
  const pool = { normal: normal.map((m, i) => ({ ...plain(m.data), id: 'n' + (900 + i) })), dopa: dopa.map((m, i) => ({ ...plain(m.data), id: 'd' + (900 + i), par: null })) };
  const { source, boards } = useBoards(pool, [{ normal: pool.normal.map((b) => b.id), dopa: pool.dopa.map((b) => b.id) }]);
  const sandbox = { Dopa: { config: Dopa.config } };
  vm.runInNewContext(source, sandbox);
  assert.deepEqual(plain(sandbox.Dopa.boards), plain(boards));
  assert.deepEqual(plain(sandbox.Dopa.boards.normal), pool.normal);
  const one = { id: 'n999', w: 5, h: 6, setups: 0, exits: [RED_TOP], blocks: [['red', 0, 5, 1, 1]] };
  assert.equal(packBoard({ ...one, walls: [[3, 1], [0, 4]] }), 'n999 560 rt02 r0511 3104');
  for (const walls of [undefined, []]) assert.equal(packBoard({ ...one, walls }), 'n999 560 rt02 r0511');
});

test('道具：lookOf はかべまで見る（反転と、かべの並びのちがいは同じ盤）。checkBoard はかべの数を、面の幅とくらべる', async () => {
  const { lookOf, checkBoard } = await tool;
  const [made] = (await solid).normal;
  const flipped = (d) => {
    const b = plain(B.fromData(d, { flip: true }));
    return { ...plain(d), exits: b.exits.map((e) => [e.color, e.side, e.at, e.len]), blocks: b.blocks.map((v) => [v.color, v.x, v.y, v.w, v.h]), walls: b.walls.map(({ x, y }) => [x, y]) };
  };
  const { walls, ...bare } = plain(made.data);
  assert.equal(lookOf(flipped(made.data)), lookOf(made.data));
  assert.equal(lookOf({ ...bare, walls: [...walls].reverse() }), lookOf(made.data));
  assert.notEqual(lookOf(bare), lookOf(made.data));
  assert.notEqual(lookOf({ ...bare, walls: walls.slice(1).concat([[bare.w, 0]]) }), lookOf(made.data));

  const stage = { w: bare.w, h: bare.h, colors: bare.exits.length, setups: [0, 5] };
  const n = walls.length;
  const why = (range, d = made.data) => checkBoard(Dopa, 'normal', d, [range ? { ...stage, walls: range } : stage]).filter((p) => /かべ/.test(p));
  assert.deepEqual([why([n, n]), why([0, n]), why([n, n + 3])], [[], [], []]);
  for (const range of [[n + 1, n + 3], [0, n - 1], null]) assert.deepEqual(why(range), [`かべ ${n}個の面がない`]);
  assert.deepEqual(why(null, { ...bare }), []);
  // 解けない盤は、かべのせいでも不合格。出口をかべで囲う
  const shut = data(5, 6, [RED_TOP], [['red', 0, 5, 1, 1], ['red', 1, 0, 1, 1]], [[0, 1], [1, 1], [2, 0]]);
  assert.deepEqual(plain(B.problems(shut)), []);
  assert.ok(checkBoard(Dopa, 'normal', { ...shut, setups: 0, par: 2 }, [{ w: 5, h: 6, colors: 1, setups: [0, 0], walls: [1, 5] }]).some((p) => /では解けない/.test(p)));
});

test('詰まない：でたらめに動かしたあとも、かべのある盤は必ず解ける（多い回数は long.js）', async () => {
  const { findSetups } = await tool;
  for (const { board: first } of Object.values(await solid).flat()) {
    let board = first;
    for (let i = 0; i < 6 && board.blocks.length > 1; i += 1) {
      const { id } = rng.pick(board.blocks);
      board = B.move(board, id, rng.pick(B.reach(board, id))).board || board;
    }
    assert.ok(findSetups(Dopa, board, { max: 40 }), JSON.stringify(board));
  }
});
