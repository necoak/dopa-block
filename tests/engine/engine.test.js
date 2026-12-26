'use strict';
// 進行の層 Dopa.engine（docs/api.md 3.2節〜7節、企画書3・5・6・7節、docs/backlog.md T-202・T-207）のテスト。
// 盤の上の規則そのものは board.test.js が見る。ここは、面・れんぞく・手数・取り消し・アイテムの残り・
// 連発・評価・スコア・かけら・やり直し・局面・イベントの並び・view。期待値は企画書の表から写し、config からは読まない
// （手数の倍率と、評価の区切り・かけらの倍率は、企画書から読む。tests/helpers/design.js）。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadEngine, ENGINE_DIR } = require('../helpers/engine.js');
const { RATE, GRADES, startMovesOf } = require('../helpers/design.js');
const { freeze, plain, randomAction: randomActionOf } = require('../helpers/boards.js');

const Dopa = loadEngine();
const E = Dopa.engine;
const tool = import('../../tools/boards.mjs');

const types = (events) => Array.from(events, (e) => e.type);
const start = (options) => freeze(E.create(options));
// 盤を名前で決めて始める（反転も色の入れ替えもしない。始めの3面だけ）
const BOARDS = { normal: ['n004', 'n005', 'n006'], dopa: ['d006', 'd007', 'd008'] };
const fixed = (mode, from) => start({ mode, from: { boards: BOARDS[mode], ...from } });
// state の一部だけを入れ替える（評価の境目の数やシードを直に決めるため）
const patch = (state, changes) => freeze({ ...plain(state), ...changes });

// 渡した state を凍らせて呼ぶ（書き換えたら、その場で例外になる）
function step(state, action) {
  const r = E.apply(freeze(state), action);
  assert.deepEqual(plain(JSON.parse(JSON.stringify(r))), plain(r), 'JSON にできる素の値だけ');
  return r;
}

function rejected(state, action, reason) {
  const r = step(state, action);
  assert.equal(r.state, state, `${JSON.stringify(action)}：state は変わらない`);
  assert.deepEqual(plain(r.events), [{ type: 'rejected', reason }], JSON.stringify(action));
}

const randomAction = (rng, state) => randomActionOf(Dopa, rng, state);

// 操作を順に渡す。{ state, events }（events は全部をつないだもの）
function play(state, actions) {
  const events = [];
  let now = state;
  for (const action of actions) {
    const r = step(now, action);
    events.push(...plain(r.events));
    now = r.state;
  }
  return { state: now, events };
}

// 通常の面を、道具が見つけた解き方（始めに下ごしらえを済ませるもの）で消し切る
async function solveStage(state) {
  const { findSetups, findFrontSetups } = await tool;
  const { board } = E.view(state);
  const { setups } = findSetups(Dopa, board, { max: 5 });
  const { moves } = findFrontSetups(Dopa, board, setups) || findSetups(Dopa, board, { max: setups });
  return { ...play(state, moves.map((m) => ({ type: 'move', id: m.id, to: m.to }))), setups, count: moves.length };
}

// 出せるブロックを1つ出す操作 ／ 出口の前でないマスに置く操作（なければ undefined）
function findMove(state, exit) {
  const { board } = E.view(state);
  for (const { id } of board.blocks) {
    const p = plain(Dopa.board.reach(board, id)).find((v) => v.exit === exit && (exit || v.steps > 0));
    if (p) return { type: 'move', id, to: { x: p.x, y: p.y } };
  }
  return undefined;
}
// 出せるものを n 個出す
function outTimes(state, n) {
  let now = { state, events: [] };
  for (let i = 0; i < n; i += 1) now = step(now.state, findMove(now.state, true));
  return now;
}

// ハンマーで、残りが n 個になるまで壊す
function smash(state, n) {
  let now = state;
  while (E.view(now).blocksLeft > n) {
    const [b] = E.view(now).board.blocks;
    now = step(now, { type: 'item', item: 'hammer', x: b.x, y: b.y }).state;
  }
  return now;
}
// view.moves のあるべき形。余裕（残りの手数 − 残りのブロック）と警告の色は、企画書6節「手数の警告」から
// （余裕5以下で1、2以下で2。消し切ったあとと、手数を数えないモードは0）。need は「ここまで！」のときだけ入る
function movesOf({ phase, blocksLeft, moves }, used, left, start) {
  const spare = left === null ? null : left - blocksLeft;
  const quiet = left === null || phase === 'clear' || phase === 'result';
  const level = quiet ? 0 : (spare <= 5) + (spare <= 2);
  return { used, left, start, spare, level, need: phase === 'over' ? moves.need : null };
}
const cellsOf = (list) => list.reduce((sum, b) => sum + b.w * b.h, 0);
const parOf = (id) => Dopa.boards.normal.find((d) => d.id === id).par;

// 企画書5節の決まりを、割り算をしないで写したもの。面を消し切ったときの評価の key
const KEYS = ['best', 'great', 'close', 'good', 'plain'];
const [, GREAT, , GOOD] = GRADES;
const timesOf = (key) => GRADES[KEYS.indexOf(key)].multiplier;
function gradeOf(mode, { best, outs, left, par, usedItem, saved }) {
  const o = outs || 1;
  if (mode === 'dopa') return best === outs && outs ? 'best' : best * 100 >= GREAT.dopa * o ? 'great' : best * 100 >= GOOD.dopa * o ? 'good' : 'plain';
  const spare = startMovesOf(par) - par;
  const [kept, room] = spare > 0 ? [Math.min(left, spare), spare] : [1, 1];
  const atLeast = (percent) => 100 * (best * room + kept * o) >= percent * 2 * o * room; // 2つの割合の平均が percent% 以上
  if (outs && best === outs && kept === room && !usedItem) return 'best';
  if (atLeast(GREAT.normal)) return 'great';
  if (left <= 1 || saved) return 'close';
  return atLeast(GOOD.normal) ? 'good' : 'plain';
}

// ---- create ----

// 見えている盤が、データのどれか（反転と色の入れ替えを戻して探す）。{ id, flip, colors }（colors はもとの色 → 見えている色）
function identify(mode, board) {
  const shape = (exits, blocks) => JSON.stringify([
    exits.map((e) => [e.side, e.at, e.len]),
    blocks.map((b) => [exits.findIndex((e) => e.color === b.color), b.x, b.y, b.w, b.h]),
  ]);
  const swap = { top: 'top', bottom: 'bottom', left: 'right', right: 'left' };
  const { exits, blocks } = plain(board);
  const mirror = [
    exits.map((e) => ({ ...e, side: swap[e.side], at: e.side === 'top' || e.side === 'bottom' ? board.w - e.at - e.len : e.at })),
    blocks.map((b) => ({ ...b, x: board.w - b.x - b.w })),
  ];
  const [straight, flipped] = [shape(exits, blocks), shape(...mirror)];
  for (const data of Dopa.boards[mode]) {
    if (data.w !== board.w || data.h !== board.h || data.blocks.length !== blocks.length) continue;
    const own = shape(
      data.exits.map(([color, side, at, len]) => ({ color, side, at, len })),
      data.blocks.map(([color, x, y, w, h]) => ({ color, x, y, w, h })),
    );
    const colors = () => Object.fromEntries(data.exits.map(([color], i) => [color, exits[i].color]));
    if (own === straight) return { data, flip: false, colors: colors() };
    if (own === flipped) return { data, flip: true, colors: colors() };
  }
  return assert.fail('データにない盤');
}

// 企画書6節の表 [横, 縦, 色の数, 下ごしらえの最少, 最多]
const STAGES = {
  normal: [[5, 6, 3, 1, 1], [5, 6, 4, 2, 2], [6, 7, 3, 3, 3], [6, 7, 4, 4, 4], [5, 6, 3, 0, 0], [6, 7, 4, 3, 3], [6, 7, 4, 4, 4], [6, 8, 4, 4, 5]],
  dopa: Array.from({ length: 5 }, () => [5, 6, 3, 0, 0]),
};

test(`create：面の順に、表の条件に合う盤を選ぶ。同じ盤は2度出ず、反転と色の入れ替えがある。手数は、どの面もその盤の最短手数の${RATE.text}倍`, () => {
  for (const mode of ['normal', 'dopa']) {
    const seen = { ids: new Set(), flip: 0, green: 0, total: 0 };
    for (let seed = 1; seed <= 60; seed += 1) {
      const ids = new Set();
      STAGES[mode].forEach(([w, h, colors, min, max], i) => {
        const v = E.view(start({ seed, mode, from: { stage: i + 1 } }));
        assert.deepEqual([v.phase, v.mode, v.stage, v.stages], ['play', mode, i + 1, STAGES[mode].length]);
        const { data, flip, colors: map } = identify(mode, v.board);
        assert.deepEqual([data.w, data.h, data.exits.length], [w, h, colors]);
        assert.ok(data.setups >= min && data.setups <= max, data.id);
        assert.equal(new Set(Object.values(map)).size, colors, '色が混ざらない');
        ids.add(data.id);
        const moves = mode === 'normal' ? startMovesOf(data.blocks.length + data.setups) : null;
        assert.deepEqual(plain(v.moves), movesOf(v, 0, moves, moves));
        seen.ids.add(data.id);
        seen.total += 1;
        if (flip) seen.flip += 1;
        if (colors === 3 && Object.values(map).includes('green')) seen.green += 1;
      });
      assert.equal(ids.size, STAGES[mode].length, `${mode} ${seed}：同じ盤が2度出た`);
      const v = E.view(start({ seed, mode }));
      assert.deepEqual(plain(v.items).map((i) => [i.key, i.left]), [
        ['hammer', mode === 'normal' ? 1 : null], ['bomb', mode === 'normal' ? 0 : null], ['rocket', mode === 'normal' ? 0 : null],
      ]);
    }
    assert.ok(seen.ids.size > 60 && seen.flip > seen.total * 0.35 && seen.flip < seen.total * 0.65 && seen.green > 20, JSON.stringify([seen.ids.size, seen]));
  }
});

test('create：同じシードなら同じ回、ちがうシードならちがう回。知らない mode は通常', () => {
  for (const mode of ['normal', 'dopa']) {
    assert.deepEqual(plain(start({ seed: 'abc', mode })), plain(start({ seed: 'abc', mode })));
    assert.notDeepEqual(plain(E.view(start({ seed: 1, mode })).board), plain(E.view(start({ seed: 2, mode })).board));
  }
  for (const options of [undefined, {}, { mode: 'constructor' }, { mode: 'hard' }]) assert.equal(E.create(options).mode, 'normal');
});

test('create：乱数を引く順（盤 → 反転 → 色）が変わっていない。変わると、画面の見本が全部変わる', () => {
  const got = [1, 2, 3].map((stage) => identify('normal', E.view(start({ seed: 3, from: { stage } })).board));
  assert.deepEqual(got.map(({ data, flip, colors }) => [data.id, flip, colors]), [
    ['n024', false, { red: 'yellow', blue: 'green', yellow: 'red' }],
    ['n042', false, { red: 'yellow', blue: 'blue', yellow: 'green', green: 'red' }],
    ['n058', false, { red: 'red', blue: 'green', yellow: 'blue' }],
  ]);
});

test('create の from：面・その面の残りの手数・アイテムの数を直に決める（書かなかったアイテムは0）。範囲の外の面は端に寄せる', () => {
  const v = E.view(start({ mode: 'normal', from: { stage: 3, movesLeft: 7, items: { hammer: 99 } } }));
  assert.deepEqual([v.stage, v.board.w, v.board.h, v.moves.left], [3, 6, 7, 7]);
  assert.deepEqual(plain(v.items).map((i) => [i.key, i.left]), [['hammer', 99], ['bomb', 0], ['rocket', 0]]);
  assert.deepEqual([0, 9, 'x'].map((stage) => E.view(start({ from: { stage } })).stage), [1, 8, 1]);
  assert.deepEqual(plain(E.view(start({ from: { stage: 2 } })).items).map((i) => i.left), [1, 0, 0], 'items を省けば決まりの始めの数');
  const usual = E.view(start({})).moves.left;
  for (const movesLeft of [undefined, 0, -1, 2.5, '9']) assert.equal(E.view(start({ from: { movesLeft } })).moves.left, usual, String(movesLeft));
  const short = E.view(start({ from: { movesLeft: 2 } }));
  assert.deepEqual(plain(short.moves), movesOf(short, 0, 2, usual), 'start は決まりの数のまま');
  assert.equal(E.view(start({ mode: 'dopa', from: { movesLeft: 7 } })).moves.left, null);
});

test('create の from.boards：名前を書いた面はデータのまま出る。ほかの面はふつうに選び、名前を書いた盤とは重ならない', () => {
  const boardAt = (seed, stage, boards) => E.view(start({ seed, from: { stage, boards } })).board;
  for (let seed = 1; seed <= 60; seed += 1) {
    const third = identify('normal', boardAt(seed, 3, [null, null, 'n006']));
    assert.deepEqual([third.data.id, third.flip, third.colors], ['n006', false, { red: 'red', blue: 'blue', yellow: 'yellow' }]);
    // 1面めで n004 が選ばれるはずのシードでも、2度は出ない
    const ids = STAGES.normal.map((_, i) => identify('normal', boardAt(seed, i + 1, [null, null, null, null, 'n004'])).data.id);
    assert.equal(new Set(ids).size, 8);
    assert.equal(ids[4], 'n004');
    // 乱数を引く回数は同じなので、ほかの面の盤も、そのあとの乱数も変わらない（取り合いがなければ）
    assert.equal(E.create({ seed, from: { boards: ['n004', 'n005'] } }).rng, E.create({ seed }).rng);
    assert.deepEqual(plain(boardAt(seed, 8, ['n004', 'n005'])), plain(boardAt(seed, 8)));
  }
  // 手数は、名前を書いた盤の最短手数で数える
  BOARDS.normal.forEach((id, i) => assert.equal(E.view(fixed('normal', { stage: i + 1 })).moves.left, startMovesOf(parOf(id))));
});

test('H-013：from.boards に知らない id やほかのモードの盤を書いたら例外にする（null と足りない分は、ふつうに選ぶ）', () => {
  assert.throws(() => E.create({ from: { boards: ['n004', 'n999'] } }), /n999/);
  assert.throws(() => E.create({ from: { boards: [null, null, 'd006'] } }), /d006/);
  assert.throws(() => E.create({ mode: 'dopa', from: { boards: ['n004'] } }), /n004/);
  for (const boards of [undefined, null, [], [null], [undefined, 'n007']]) assert.equal(E.create({ from: { boards } }).phase, 'play');
});

test('create の startItems：できた模型で選べるものだけ。選べないものと数のちがうものは、決まりのハンマー1つ', () => {
  const items = (startItems, shards, more) => {
    const progress = { shards, records: { clears: 0, bestStage: 0, bestStreak: 0 } };
    return Array.from(E.view(start({ startItems, progress, ...more })).items, (i) => i.left);
  };
  const hammer = [1, 0, 0]; // ハンマー・バクダン・ロケットの数
  // きょうりゅう（300＋600）でバクダン、おしろ（＋1000＋1500）でロケット、ロボット（＋2200＋3000）で2つ
  assert.deepEqual(items(['bomb'], 899), hammer);
  assert.deepEqual(items(['bomb'], 900), [0, 1, 0]);
  assert.deepEqual(items(['rocket'], 3399), hammer);
  assert.deepEqual(items(['rocket'], 3400), [0, 0, 1]);
  assert.deepEqual(items(['bomb', 'rocket'], 8599), hammer);
  assert.deepEqual(items(['bomb', 'rocket'], 8600), [0, 1, 1]);
  assert.deepEqual(items(['bomb', 'bomb'], 8600), [0, 2, 0]);
  for (const ng of [undefined, null, [], 'bomb', ['bomb'], ['bomb', 'bomb', 'bomb'], ['bomb', 'sword']]) assert.deepEqual(items(ng, 8600), hammer, String(ng));
  assert.deepEqual(Array.from(E.view(start({ startItems: ['bomb'] })).items, (i) => i.left), hammer, 'progress がなければ、選べるのはハンマーだけ');
  assert.deepEqual(items(['bomb'], 900, { from: { items: { rocket: 2 } } }), [0, 0, 2], '見本の items が先');
  assert.deepEqual(items(['bomb'], 900, { mode: 'dopa' }), [null, null, null]);
  // 乱数と盤は変わらない
  assert.equal(E.create({ seed: 5, startItems: ['bomb'], progress: { shards: 900 } }).rng, E.create({ seed: 5 }).rng);
});

// ---- 通しで遊ぶ ----

test('通常：解き方どおりに指すと、8面を消し切って result（cleared: true）に着く。面ごとの決まりの手数で足りる', async () => {
  let s = start({ seed: 1, mode: 'normal' });
  const want = { used: 0, best: 0, shards: 0, score: 0, grades: [], items: 1 };
  for (let stage = 1; stage <= 8; stage += 1) {
    const before = E.view(s);
    const par = identify('normal', before.board).data.par;
    const first = startMovesOf(par);
    assert.deepEqual(plain(before.moves), movesOf(before, want.used, first, first), '前の面の残りは続かない');
    const solved = await solveStage(s);
    s = solved.state;
    const v = plain(E.view(s));
    assert.ok(!types(solved.events).includes('movesLow'), '上手な手順では、手数の警告は1度も出ない');
    const out = solved.events.filter((e) => e.type === 'blockOut');
    const outs = out.map((e) => e.n);
    const combos = out.map((e) => e.combo);
    const best = Math.max(...combos);
    want.used += solved.count;
    want.best = Math.max(want.best, ...outs);
    const left = first - solved.count;
    const cells = cellsOf(before.board.blocks);
    const points = { combo: combos.reduce((sum, n) => sum + 10 * n, 0), moves: 200 * left };
    const grade = gradeOf('normal', { best, outs: out.length, left, par });
    const item = v.clear.item;
    assert.equal(item !== null, grade === 'best' && want.items < 3);
    if (item) want.items += 1;
    want.shards += cells * timesOf(grade);
    want.score += points.combo + points.moves;
    want.grades.push(grade);
    assert.deepEqual([v.phase, v.stage, v.blocksLeft, v.moves], ['clear', stage, 0, movesOf(v, want.used, left, first)]);
    assert.deepEqual(v.streak, { now: outs.at(-1), best: want.best });
    assert.deepEqual(v.combo, { now: combos.at(-1), best, outs: out.length });
    assert.deepEqual(solved.events.at(-2), { type: 'stageCleared', stage, bestStreak: want.best, shards: cells });
    assert.deepEqual(v.clear, {
      stage, bestStreak: want.best, grade, label: GRADES[KEYS.indexOf(grade)].label, combo: best, outs: out.length, comboShare: best / out.length,
      movesLeft: left, movesStart: first, movesShare: left / (first - par), points, score: points.combo + points.moves, item,
      shards: cells, multiplier: timesOf(grade), gained: cells * timesOf(grade),
    });
    assert.deepEqual(solved.events.at(-1), { type: 'stageRated', ...v.clear });
    assert.deepEqual([v.shards, v.score, v.result], [{ stage: cells, run: want.shards }, { stage: v.clear.score, run: want.score }, null]);
    assert.equal(v.items.reduce((sum, i) => sum + i.left, 0), want.items);
    const r = step(s, { type: 'next' });
    s = r.state;
    const after = plain(E.view(s));
    if (stage < 8) {
      assert.deepEqual(plain(r.events), [{ type: 'stageStarted', stage: stage + 1, stages: 8, moves: after.moves.start }]);
      assert.deepEqual([after.phase, after.stage, after.clear], ['play', stage + 1, null]);
      assert.deepEqual([after.streak, after.combo], [{ now: outs.at(-1), best: want.best }, { now: 0, best: 0, outs: 0 }], 'れんぞくは面をまたいで続き、連発は0から');
      assert.deepEqual([after.shards, after.score], [{ stage: 0, run: want.shards }, { stage: 0, run: want.score }]);
    } else {
      assert.deepEqual(plain(r.events), [{ type: 'runEnded', cleared: true, stage: 8, shards: want.shards, score: want.score, reason: 'allClear' }]);
    }
  }
  const v = E.view(s);
  assert.equal(v.phase, 'result');
  assert.deepEqual(plain(v.result), {
    cleared: true, reason: 'allClear', stage: 8, stages: 8, blocksLeft: 0, bestStreak: want.best, movesUsed: want.used, shards: want.shards,
    score: want.score, grades: want.grades,
  });
  assert.ok(want.grades.includes('best'), '下ごしらえを先に済ませて出し切れば「さいこー！」');
  assert.equal(v.clear, null);
  assert.deepEqual(plain(E.actions(s)), []);
});

test('ドパモード：でたらめのタップだけで、5面を消し切って result に着く。タップではブロックが壊れず、手数も数えない', () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const rng = Dopa.rng.create('engine-dopa:' + seed);
    let s = start({ seed, mode: 'dopa' });
    const seen = new Set();
    let total = 0;
    let score = 0;
    for (let guard = 0; E.view(s).phase !== 'result'; guard += 1) {
      assert.ok(guard < 5000, '終わらない');
      const v = E.view(s);
      const r = step(s, v.phase === 'clear' ? { type: 'next' } : { type: 'tap', id: rng.pick(v.board.blocks).id });
      types(r.events).forEach((t) => seen.add(t));
      total += r.events.filter((e) => e.type === 'blockOut').length;
      for (const e of r.events.filter((k) => k.type === 'stageRated')) {
        assert.deepEqual([e.grade, e.combo, e.comboShare, e.movesLeft, e.movesStart, e.movesShare, e.item], ['best', e.outs, 1, null, null, null, null]);
        assert.deepEqual([e.points.combo, e.points.moves], [5 * e.outs * (e.outs + 1), 0]);
        score += e.score;
      }
      s = r.state;
    }
    const { result, moves, streak } = E.view(s);
    assert.deepEqual([streak.now, streak.best, result.bestStreak], [total, total, total], 'タップだけなら、一度も途切れない');
    assert.deepEqual([result.cleared, result.stage, result.blocksLeft, moves.used, moves.left, result.score], [true, 5, 0, 0, null, score]);
    assert.deepEqual(plain(result.grades), Array(5).fill('best'));
    for (const t of ['blockBroken', 'rejected', 'streakBroken', 'movesChanged', 'stuck']) assert.ok(!seen.has(t), t);
  }
});

test('同じシードと同じ操作の並びなら同じ結果。途中で JSON にして読み戻しても同じ', () => {
  for (const mode of ['normal', 'dopa']) {
    const rng = Dopa.rng.create('engine-same:' + mode);
    let a = start({ seed: 9, mode });
    let b = start({ seed: 9, mode });
    const seen = new Set();
    for (let i = 0; i < 400 && E.actions(a).length; i += 1) {
      let action = randomAction(rng, a);
      // でたらめだけでは続けて出ないので、半分は出せるものを出す。すぐにはやめない
      if (E.view(a).phase === 'play' && rng.chance(0.5)) action = findMove(a, true) || action;
      if (action.type === 'giveUp' && i < 300) continue;
      const [ra, rb] = [step(a, action), step(JSON.parse(JSON.stringify(b)), action)];
      assert.deepEqual(plain(ra), plain(rb));
      types(ra.events).forEach((t) => seen.add(t));
      [a, b] = [ra.state, rb.state];
    }
    const want = ['blockMoved', 'blockOut', 'blockBroken', 'itemUsed', 'streakBroken', 'stageCleared', 'stageRated'];
    for (const t of mode === 'normal' ? [...want, 'undone', 'movesChanged'] : want) assert.ok(seen.has(t), `${mode} ${t}`);
  }
});

test('でたらめに遊んでも、変わるのは1個だけで、れんぞく・連発・手数・評価・スコア・かけら・アイテムの記録が、企画書の決まりどおりに自分で数えた数と合う', () => {
  const seen = {};
  const count = (key) => {
    seen[key] = (seen[key] || 0) + 1;
  };
  for (const mode of ['normal', 'dopa']) {
    for (let seed = 1; seed <= (mode === 'normal' ? 140 : 60); seed += 1) {
      const rng = Dopa.rng.create('engine-count:' + mode + seed);
      // 半分は、残り少ない手数で始める（止まるところを見る）。61からは、アイテムなし（もう届かないところを見る）
      const from = seed > 100 ? { stage: 3, movesLeft: 6 + (seed % 8), items: { hammer: 1, bomb: 1, rocket: 0 } } : seed > 60 ? { movesLeft: 16, items: {} } : seed % 2 ? { movesLeft: 9, items: { hammer: 1, bomb: 1, rocket: 1 } } : undefined;
      let s = start({ seed, mode, from });
      const first = plain(E.view(s));
      const fresh = { combo: { now: 0, best: 0, outs: 0 }, points: 0, cells: 0, usedItem: false, saved: false };
      let want = { ...fresh, left: first.moves.left, used: 0, now: 0, best: 0, run: 0, score: 0, grades: [], items: first.items.map((i) => i.left) };
      const parNow = () => identify(mode, E.view(s).board).data.par;
      let par = parNow();
      let back = null; // もどすと帰る場面 { want, view, back, item }。back は、そのとき帰れた場面。アイテムのあとは、over になったときだけ
      for (let i = 0; i < 200 && E.actions(s).length; i += 1) {
        let go = randomAction(rng, s);
        // でたらめだけでは続けて出ないので、6割は出せるものを出す。やめるのは、たまに
        if (E.view(s).phase === 'play' && rng.chance(0.6)) go = findMove(s, true) || go;
        // 101からは、アイテムを早めに使い、「ここまで！」になったら、だいたいもどす
        const item = seed > 100 && E.actions(s).find((a) => a.type === 'item' && a.item !== 'rocket');
        if (item && rng.chance(0.25)) go = { ...plain(item), x: rng.int(E.view(s).board.w), y: rng.int(E.view(s).board.h) };
        if (seed > 100 && E.view(s).phase === 'over' && E.view(s).canUndo && rng.chance(0.8)) go = { type: 'undo' };
        if (mode === 'dopa' && go.type === 'move' && rng.chance(0.5)) go = { type: 'tap', id: go.id };
        if (go.type === 'giveUp' && (seed % 3 || E.view(s).phase === 'play') && rng.chance(0.9)) continue;
        const before = plain(E.view(s));
        const r = step(s, go);
        const events = plain(r.events);
        const v = plain(E.view(r.state));
        const list = types(events);
        s = r.state;
        if (list[0] === 'rejected' || list[0] === 'tapBlocked') {
          assert.deepEqual([list.length, v], [1, before]);
          continue;
        }
        count(go.type);
        const old = structuredClone(want);
        const index = first.items.findIndex((k) => k.key === go.item);
        const outs = events.filter((e) => e.type === 'blockOut');
        const gone = events.filter((e) => e.type === 'blockOut' || e.type === 'blockBroken');
        const changes = []; // 出るはずの movesChanged [delta, reason]
        if (go.type === 'move' || go.type === 'tap') {
          assert.deepEqual(v.board.blocks.filter((b) => b.id !== go.id), before.board.blocks.filter((b) => b.id !== go.id));
          if (go.type === 'move') want.used += 1;
          if (go.type === 'move') changes.push([-1, 'move']);
          if (outs.length) {
            want.now += 1;
            const now = want.combo.now + 1;
            want.combo = { now, best: Math.max(want.combo.best, now), outs: want.combo.outs + 1 };
            want.points += 10 * now;
            assert.deepEqual([outs.length, outs[0].id, outs[0].n, outs[0].big], [1, go.id, want.now, want.now % 5 === 0]);
            assert.deepEqual([outs[0].combo, outs[0].points], [now, 10 * now]);
          } else {
            assert.deepEqual(events.filter((e) => e.type === 'streakBroken'), want.now >= 2 ? [{ type: 'streakBroken', count: want.now }] : []);
            if (want.now >= 2) count('broken');
            want.now = 0;
            want.combo.now = 0;
          }
          want.best = Math.max(want.best, want.now);
          back = { want: old, view: before, back: null };
        }
        if (go.type === 'item') {
          assert.equal(outs.length, 0, 'アイテムのあとに、ほかのブロックは出ない');
          assert.deepEqual(v.board.blocks, before.board.blocks.filter((b) => !gone.some((g) => g.id === b.id)));
          if (mode === 'normal') want.items[index] -= 1;
          if (before.phase === 'stuck') changes.push([3, 'item']);
          want.usedItem = true;
          want.saved = want.saved || before.phase === 'stuck';
          back = v.phase === 'over' ? { want: old, view: before, back, item: true } : null;
        }
        want.cells += cellsOf(gone);
        if (go.type === 'undo') {
          assert.equal(before.canUndo, true);
          assert.equal(list[0], 'undone');
          assert.deepEqual({ ...v, canUndo: null }, { ...back.view, canUndo: null }, '1手前の画面と全部同じ');
          const delta = back.want.left - want.left;
          assert.equal(delta, !back.item ? 1 : back.view.phase === 'stuck' ? -3 : 0);
          if (back.item) count('undoItem' + delta);
          want = back.want;
          changes.push([delta, 'undo']);
          back = back.back;
        }
        if (go.type === 'next' && v.phase === 'play') {
          par = parNow();
          want = { ...want, ...structuredClone(fresh), left: mode === 'normal' ? startMovesOf(par) : null };
          assert.deepEqual(events, [{ type: 'stageStarted', stage: v.stage, stages: v.stages, moves: want.left }]);
        }
        if (go.type === 'giveUp') {
          want.run += want.cells;
          want.score += want.points;
        }
        if (mode === 'dopa') assert.ok(!list.some((type) => ['movesChanged', 'stuck', 'hopeless', 'movesLow'].includes(type)));
        else {
          if (go.type !== 'undo') want.left += changes.reduce((sum, [delta]) => sum + delta, 0);
          const got = events.filter((e) => e.type === 'movesChanged');
          assert.deepEqual(got.map((e) => [e.delta, e.reason]), changes);
          if (got.length) assert.equal(got.at(-1).left, want.left);
          changes.forEach(([, reason]) => count(reason));
        }
        if (gone.length) {
          assert.equal(v.blocksLeft, before.blocksLeft - gone.length);
          assert.equal(v.blocksLeft === 0, v.phase === 'clear');
        }
        const rated = events.find((e) => e.type === 'stageRated');
        assert.equal(Boolean(rated), v.phase === 'clear');
        let stageScore = want.points;
        if (rated) {
          back = null;
          assert.equal(list.at(-2), 'stageCleared');
          const { usedItem, saved, left } = want;
          const grade = gradeOf(mode, { ...want.combo, left, par, usedItem, saved });
          stageScore += mode === 'normal' ? 200 * left : 0;
          assert.deepEqual([rated.grade, rated.score, rated.gained], [grade, stageScore, want.cells * timesOf(grade)]);
          assert.equal(rated.item !== null, mode === 'normal' && grade === 'best' && want.items.reduce((a, b) => a + b, 0) < 3);
          want.run += rated.gained;
          want.score += stageScore;
          want.grades.push(grade);
          if (rated.item) want.items[first.items.findIndex((k) => k.key === rated.item)] += 1;
          count('rated');
        }
        // 手数が0なら、stuck（まだ届くかもしれない）か over（もう消し切れない）。over は手数が残っていてもある
        if (mode === 'normal' && v.blocksLeft > 0 && want.left === 0 && v.phase !== 'result') assert.ok(['stuck', 'over'].includes(v.phase));
        else assert.notEqual(v.phase, 'stuck');
        for (const [phase, type] of [['stuck', 'stuck'], ['over', 'hopeless']]) {
          // アイテムをもどして stuck に帰ったときは、stuck の知らせは出さない（undone と movesChanged だけ）
          assert.equal(v.phase === phase && go.type !== 'undo', list.at(-1) === type, phase);
          if (v.phase === phase) count(phase);
        }
        if (v.phase === 'over') assert.ok(v.moves.need > want.left && v.moves.need >= v.blocksLeft && events.at(-1).need === v.moves.need);
        assert.ok(v.items.every((k) => !k.helps || (v.phase === 'stuck' && k.usable)));
        // 手数の警告は、出さずに置いて、まだ play で、余裕が5以下のときだけ（D-050）
        const low = go.type === 'move' && !outs.length && v.phase === 'play' && v.moves.level > 0;
        const { spare, level } = v.moves;
        assert.deepEqual(events.filter((e) => e.type === 'movesLow'), low ? [{ type: 'movesLow', left: want.left, blocksLeft: v.blocksLeft, spare, level }] : []);
        if (low) count('low' + level);
        if (v.phase === 'result') {
          assert.deepEqual([v.result.shards, events.at(-1).shards, v.result.reason], [want.run, want.run, events.at(-1).reason]);
          assert.deepEqual([v.result.score, events.at(-1).score, v.result.grades], [want.score, want.score, want.grades]);
          count(v.result.reason);
        }
        assert.deepEqual(v.moves, movesOf(v, want.used, want.left, mode === 'normal' ? startMovesOf(par) : null));
        assert.deepEqual([v.streak, v.combo], [{ now: want.now, best: want.best }, want.combo]);
        assert.equal(v.score.run, want.score);
        if (v.phase !== 'result') assert.equal(v.score.stage, stageScore);
        assert.deepEqual(v.shards, { stage: want.cells, run: want.run });
        assert.deepEqual(v.items.map((k) => k.left), want.items);
        assert.equal(v.canUndo, mode === 'normal' && back !== null && v.phase !== 'result');
      }
    }
  }
  for (const [key, least] of Object.entries({ move: 2000, tap: 300, item: 100, undo: 100, undoItem0: 5, 'undoItem-3': 3, next: 100, broken: 100, rated: 100, stuck: 20, over: 20, low1: 20, low2: 20, noMoves: 3, hopeless: 5, giveUp: 5 })) {
    assert.ok(seen[key] >= least, `${key}：${JSON.stringify(seen)}`);
  }
});

// ---- れんぞく（docs/api.md 3.2節の表） ----

test('れんぞく：引いて出してもタップで出しても、1個ごとに n が1ずつ増え、5・10で big', () => {
  let s = fixed('dopa');
  for (let n = 1; n <= 11; n += 1) {
    const go = findMove(s, true);
    const r = step(s, n % 2 ? go : { type: 'tap', id: go.id });
    assert.deepEqual(types(r.events), ['blockMoved', 'blockOut']);
    assert.deepEqual([r.events[0].by, r.events[1].id, r.events[1].n, r.events[1].big], [n % 2 ? 'drag' : 'tap', go.id, n, n === 5 || n === 10]);
    s = r.state;
    assert.deepEqual([r.events[1].combo, r.events[1].points], [n, 10 * n]);
    assert.deepEqual(plain(E.view(s).streak), { now: n, best: n });
  }
});

test('れんぞく：出さずに置くと0に戻る。streakBroken は、戻る前が2以上のときだけ、blockMoved のあとに出る。best は残る', () => {
  for (const count of [0, 1, 2, 3]) {
    const before = outTimes(fixed('normal'), count).state;
    const r = step(before, findMove(before, false));
    assert.deepEqual(types(r.events), [...(count >= 2 ? ['blockMoved', 'streakBroken'] : ['blockMoved']), 'movesChanged'], `${count}`);
    if (count >= 2) assert.deepEqual(plain(r.events[1]), { type: 'streakBroken', count });
    assert.deepEqual(plain([E.view(r.state).streak, E.view(r.state).combo]), [{ now: 0, best: count }, { now: 0, best: count, outs: count }]);
    const again = outTimes(r.state, 1);
    assert.equal(again.events[1].n, 1, 'また1から数える');
    const best = Math.max(1, count);
    assert.deepEqual(plain([E.view(again.state).streak, E.view(again.state).combo]), [{ now: 1, best }, { now: 1, best, outs: count + 1 }]);
  }
});

test('れんぞくと連発：アイテム・出られないタップ・断られた操作では変わらない。次の面では、れんぞくは続き、連発は0から', () => {
  let s = outTimes(fixed('dopa'), 3).state;
  const same = (r, why, combo = { now: 3, best: 3, outs: 3 }) => {
    assert.deepEqual(plain([E.view(r.state).streak, E.view(r.state).combo]), [{ now: 3, best: 3 }, combo], why);
    return r;
  };
  const { board } = E.view(s);
  const stuck = board.blocks.find((b) => Dopa.board.tap(board, b.id).blocked);
  assert.deepEqual(types(same(step(s, { type: 'tap', id: stuck.id }), 'tapBlocked').events), ['tapBlocked']);
  assert.deepEqual(types(same(step(s, { type: 'move', id: stuck.id, to: { x: -1, y: 0 } }), 'rejected').events), ['rejected']);
  assert.deepEqual(types(same(step(s, { type: 'move', id: stuck.id, to: { x: stuck.x, y: stuck.y } }), 'samePlace').events), ['rejected']);
  while (E.view(s).phase === 'play') {
    const [b] = E.view(s).board.blocks;
    s = same(step(s, { type: 'item', item: 'bomb', x: b.x, y: b.y }), 'アイテム').state;
  }
  assert.deepEqual([E.view(s).clear.bestStreak, E.view(s).clear.combo, E.view(s).clear.outs], [3, 3, 3]);
  s = same(step(s, { type: 'next' }), '次の面', { now: 0, best: 0, outs: 0 }).state;
  const next = E.view(outTimes(s, 1).state);
  assert.deepEqual(plain([next.streak, next.combo]), [{ now: 4, best: 4 }, { now: 1, best: 1, outs: 1 }]);
  const cut = E.view(outTimes(step(s, findMove(s, false)).state, 1).state);
  assert.deepEqual(plain([cut.streak, cut.combo]), [{ now: 1, best: 3 }, { now: 1, best: 1, outs: 1 }]);
});

// ---- 出せない操作 ----

test('断る：局面とモードに合わない操作は phase。知らない操作や中身のない操作でも例外にしない', () => {
  const normal = fixed('normal');
  const dopa = fixed('dopa');
  for (const action of [undefined, null, {}, 'move', { type: 'next' }, { type: 'constructor' }]) {
    rejected(normal, action, 'phase');
    rejected(dopa, action, 'phase');
  }
  for (const { id } of E.view(normal).board.blocks) rejected(normal, { type: 'tap', id }, 'phase');
  rejected(dopa, { type: 'undo' }, 'phase');
  rejected(normal, { type: 'undo' }, 'noUndo');

  let s = smash(start({ mode: 'normal', from: { stage: 8, items: { hammer: 99 } } }), 0);
  assert.equal(E.view(s).phase, 'clear');
  assert.deepEqual(plain(E.actions(s)), [{ type: 'next' }]);
  assert.ok(E.view(s).items.every((i) => !i.usable));
  rejected(s, { type: 'move', id: 0, to: { x: 0, y: 0 } }, 'phase');
  rejected(s, { type: 'item', item: 'hammer', x: 0, y: 0 }, 'phase');
  for (const type of ['undo', 'giveUp']) rejected(s, { type }, 'phase');
  s = step(s, { type: 'next' }).state;
  assert.equal(E.view(s).result.movesUsed, 0, 'アイテムは手数に入らない');
  for (const type of ['next', 'undo', 'giveUp', 'move', 'item']) rejected(s, { type }, 'phase');
});

test('断る：いないブロック・始めのマス・行けないマス。手数は増えない', () => {
  const s = start({ mode: 'normal' });
  const [b] = E.view(s).board.blocks;
  rejected(s, { type: 'move', id: 99, to: { x: 0, y: 0 } }, 'unknownBlock');
  rejected(s, { type: 'move', id: b.id, to: { x: b.x, y: b.y } }, 'samePlace');
  rejected(s, { type: 'move', id: b.id, to: { x: -1, y: 0 } }, 'unreachable');
  rejected(s, { type: 'move', id: b.id }, 'unreachable');
  rejected(start({ mode: 'dopa' }), { type: 'tap', id: 99 }, 'unknownBlock');
  assert.equal(E.view(s).moves.used, 0);
});

// ---- 引く・タップ ----

test('引いて置けば blockMoved だけ、出口の前なら blockMoved → blockOut。どちらも1手と数える', () => {
  const s = start({ mode: 'normal' });
  const { board } = E.view(s);
  const seen = { put: 0, out: 0 };
  for (const b of board.blocks) {
    for (const p of Dopa.board.reach(board, b.id).filter((q) => q.exit || q.steps > 0)) {
      const r = step(s, { type: 'move', id: b.id, to: { x: p.x, y: p.y } });
      assert.equal(r.events[0].by, 'drag');
      assert.equal(E.view(r.state).moves.used, 1);
      assert.deepEqual(types(r.events), p.exit ? ['blockMoved', 'blockOut', 'movesChanged'] : ['blockMoved', 'movesChanged']);
      assert.deepEqual(plain(r.events.at(-1)), { type: 'movesChanged', left: E.view(s).moves.left - 1, delta: -1, reason: 'move' });
      seen[p.exit ? 'out' : 'put'] += 1;
    }
  }
  assert.ok(seen.put > 0 && seen.out > 0);
});

test('ドパモード：道のないタップは tapBlocked で state は同じもの。道があれば、押した1個だけの blockMoved → blockOut', () => {
  const s = fixed('dopa');
  const { board } = E.view(s);
  const seen = { blocked: 0, out: 0 };
  for (const b of board.blocks) {
    const r = step(s, { type: 'tap', id: b.id });
    if (r.events[0].type === 'tapBlocked') {
      seen.blocked += 1;
      assert.equal(r.state, s);
      assert.deepEqual(plain(r.events), [{ type: 'tapBlocked', id: b.id, blockers: plain(Dopa.board.tap(board, b.id).blockers) }]);
      assert.ok(r.events[0].blockers.length > 0);
      continue;
    }
    seen.out += 1;
    assert.deepEqual(Array.from(r.events, (e) => [e.type, e.id]), [['blockMoved', b.id], ['blockOut', b.id]]);
    assert.equal(r.events[0].by, 'tap');
  }
  assert.ok(seen.blocked > 0 && seen.out > 0, JSON.stringify(seen));
});

test('ドパモード：引くこともできる（1手と数える）', () => {
  const s = start({ mode: 'dopa' });
  const r = step(s, findMove(s, true));
  assert.equal(r.events[0].by, 'drag');
  assert.deepEqual(plain(E.view(r.state).moves), { used: 1, left: null, start: null, spare: null, level: 0, need: null });
  assert.deepEqual([types(r.events), E.view(r.state).canUndo], [['blockMoved', 'blockOut'], false]);
});

// ---- アイテム ----

test('通常のアイテム：始めはハンマー1つ。使うと減り、0なら noItem。手数は減らない', () => {
  let s = start({ mode: 'normal' });
  const left = E.view(s).moves.left;
  assert.deepEqual(plain(E.actions(s)), [{ type: 'move' }, { type: 'item', item: 'hammer' }, { type: 'giveUp' }]);
  const b = E.view(s).board.blocks[0];
  const r = step(s, { type: 'item', item: 'hammer', x: b.x, y: b.y });
  assert.deepEqual(plain(r.events[0]), { type: 'itemUsed', item: 'hammer', x: b.x, y: b.y, dir: null, left: 0 });
  assert.deepEqual([types(r.events), r.events[1].id], [['itemUsed', 'blockBroken'], b.id]);
  s = r.state;
  assert.deepEqual(plain(E.view(s).moves), movesOf(E.view(s), 0, left, left));
  assert.deepEqual(plain(E.view(s).items[0]), { key: 'hammer', label: 'ハンマー', left: 0, infinite: false, usable: false, addMoves: 0, helps: false });
  assert.deepEqual(plain(E.actions(s)), [{ type: 'move' }, { type: 'giveUp' }]);
  const c = E.view(s).board.blocks[0];
  rejected(s, { type: 'item', item: 'hammer', x: c.x, y: c.y }, 'noItem');
});

test('ロケット：dir の向きの1列にかかるブロックを全部壊す。itemUsed に dir が入る。向きの間違いは noTarget で減らない', () => {
  for (const mode of ['normal', 'dopa']) {
    const s = fixed(mode, { items: { rocket: 2 } });
    const { blocks } = E.view(s).board;
    for (const dir of ['row', 'col']) {
      for (const [x, y] of [[0, 0], [2, 3], [4, 5]]) {
        const want = plain(blocks).filter((b) => (dir === 'row' ? b.y <= y && y < b.y + b.h : b.x <= x && x < b.x + b.w)).map((b) => b.id);
        const r = step(s, { type: 'item', item: 'rocket', x, y, dir });
        assert.deepEqual(plain(r.events[0]), { type: 'itemUsed', item: 'rocket', x, y, dir, left: mode === 'normal' ? 1 : null });
        assert.deepEqual(Array.from(r.events).slice(1).map((e) => [e.type, e.id]), want.map((id) => ['blockBroken', id]));
        assert.deepEqual(plain(E.view(r.state).board.blocks), plain(blocks).filter((b) => !want.includes(b.id)));
      }
    }
    for (const dir of [undefined, null, 'up', 'constructor']) rejected(s, { type: 'item', item: 'rocket', x: 2, y: 2, dir }, 'noTarget');
  }
});

test('壊れるブロックがなければ noTarget で、アイテムは減らない。知らないアイテムと、持っていないアイテムは noItem', () => {
  for (const mode of ['normal', 'dopa']) {
    const s = fixed(mode, { items: { hammer: 1, bomb: 1 } });
    const { board } = E.view(s);
    const inside = (b, x, y) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
    const cells = Array.from({ length: board.w * board.h }, (_, i) => [i % board.w, Math.floor(i / board.w)]);
    const [x, y] = cells.find(([cx, cy]) => !board.blocks.some((b) => inside(b, cx, cy)));
    rejected(s, { type: 'item', item: 'hammer', x, y }, 'noTarget');
    rejected(s, { type: 'item', item: 'bomb', x: 99, y: 0 }, 'noTarget');
    rejected(s, { type: 'item', item: 'bomb' }, 'noTarget');
    for (const item of ['laser', 'constructor', undefined]) rejected(s, { type: 'item', item, x: 0, y: 0, dir: 'row' }, 'noItem');
  }
  rejected(fixed('normal'), { type: 'item', item: 'rocket', x: 0, y: 0, dir: 'row' }, 'noItem');
});

test('ドパモードのアイテム：何回使っても減らない（left: null、infinite: true）', () => {
  let s = start({ mode: 'dopa' });
  let count = 0;
  while (E.view(s).phase === 'play') {
    const [b] = E.view(s).board.blocks;
    const r = step(s, { type: 'item', item: 'hammer', x: b.x, y: b.y });
    assert.deepEqual([r.events[0].type, r.events[0].left], ['itemUsed', null]);
    s = r.state;
    count += 1;
    const phase = E.view(s).phase;
    for (const i of E.view(s).items) assert.deepEqual([i.left, i.infinite, i.usable], [null, true, phase === 'play']);
  }
  assert.ok(count > 3, `${count}回`);
  assert.equal(E.view(s).moves.used, 0);
});

test('イベントの並び（docs/api.md 6節の例）：itemUsed → blockBroken …。面が終わったら最後に stageCleared → stageRated', () => {
  for (let seed = 1; seed <= 30; seed += 1) {
    const rng = Dopa.rng.create('engine-order:' + seed);
    let s = start({ mode: 'dopa' });
    while (E.view(s).phase === 'play') {
      const { state, events } = step(s, { type: 'item', item: rng.pick(['hammer', 'bomb', 'rocket']), dir: rng.pick(['row', 'col']), x: rng.int(5), y: rng.int(6) });
      const cleared = E.view(state).phase === 'clear';
      assert.match(types(events).join(' '), cleared ? /^itemUsed( blockBroken)+ stageCleared stageRated$/ : /^(rejected|itemUsed( blockBroken)+)$/);
      assert.deepEqual(plain(events).filter((e) => e.last), cleared ? [plain(events.at(-3))] : []);
      s = state;
    }
  }
  // 最後の1個が出たとき
  let s = start({ mode: 'dopa' });
  s = outTimes(s, E.view(s).blocksLeft - 1).state;
  const [b] = E.view(s).board.blocks;
  const r = step(s, { type: 'tap', id: b.id });
  assert.deepEqual(types(r.events), ['blockMoved', 'blockOut', 'stageCleared', 'stageRated']);
  assert.equal(r.events[1].last, true);
});

// ---- 持ち手数（企画書6節、docs/api.md 4節） ----

test('手数：1手で1減るだけ。れんぞくが5の倍数でも戻らない', () => {
  let s = fixed('normal', { movesLeft: 50 });
  let left = 50;
  let big = 0;
  while (findMove(s, true) && E.view(s).blocksLeft > 1) {
    const r = step(s, findMove(s, true));
    left -= 1;
    assert.deepEqual(plain(r.events).filter((e) => e.type === 'movesChanged'), [{ type: 'movesChanged', left, delta: -1, reason: 'move' }]);
    assert.equal(E.view(r.state).moves.left, left);
    if (r.events[1].big) big += 1;
    s = r.state;
  }
  assert.ok(big > 0);
  // 残り1手で5個めを出しても、止まる（アイテムはハンマー1つ。もう届かないので over）
  const last = patch(outTimes(fixed('normal', { stage: 2, boards: [null, 'n007'] }), 4).state, { movesLeft: 1 });
  const r = step(last, findMove(last, true));
  assert.deepEqual([r.events[1].n, E.view(r.state).phase, E.view(r.state).moves.left], [5, 'over', 0]);
});

test('手数は面ごと：何手残しても、次の面は決まりの手数から。最後の1手で消し切ったら clear。from.movesLeft は始めの面だけ', async () => {
  const [first, second] = BOARDS.normal;
  for (const rest of [0, 1, 5]) {
    const { state, events } = await solveStage(fixed('normal', { movesLeft: parOf(first) + rest }));
    assert.deepEqual([E.view(state).phase, E.view(state).moves.left], ['clear', rest]);
    assert.ok(!types(events).includes('stuck'));
    const r = step(state, { type: 'next' });
    const moves = startMovesOf(parOf(second));
    assert.deepEqual(plain(r.events), [{ type: 'stageStarted', stage: 2, stages: 8, moves }]);
    assert.deepEqual(plain(E.view(r.state).moves), movesOf(E.view(r.state), parOf(first), moves, moves));
  }
});

// 残り n 個の、解き方どおりに出していける場面（n006 を下ごしらえまで済ませて、出していく）。手数と持っているものを直に決める
async function lastBlocks(n, movesLeft, items) {
  const { findFrontSetups } = await tool;
  const s = fixed('normal', { stage: 3 });
  const { moves } = findFrontSetups(Dopa, E.view(s).board, 3);
  const { state } = play(s, moves.slice(0, moves.length - n).map((m) => ({ type: 'move', id: m.id, to: m.to })));
  return { state: patch(state, { movesLeft, items: { hammer: 0, bomb: 0, rocket: 0, ...items } }), rest: moves.slice(-n).map((m) => ({ type: 'move', id: m.id, to: m.to })) };
}

test('手数が0で残りがあれば必ず止まる：届くかもしれなければ stuck で、helps は届くものだけ。どれを使っても届かなければ over', async () => {
  const look = (r) => {
    const v = plain(E.view(r.state));
    assert.deepEqual([v.moves.left, v.canUndo, v.result, v.items.map((i) => i.addMoves)], [0, true, null, v.phase === 'stuck' ? [3, 3, 3] : [0, 0, 0]]);
    rejected(r.state, { type: 'next' }, 'phase');
    rejected(r.state, { type: 'move', id: v.board.blocks[0].id, to: { x: 0, y: 0 } }, 'phase');
    return [v.phase, v.items.filter((i) => i.usable).map((i) => i.key), v.items.filter((i) => i.helps).map((i) => i.key)];
  };
  // 5個のうち1個を出して、残り4個で手数が0
  for (const [items, keys, helps] of [[{ hammer: 1 }, ['hammer'], ['hammer']], [{ hammer: 2, rocket: 1 }, ['hammer', 'rocket'], ['hammer', 'rocket']]]) {
    const { state, rest } = await lastBlocks(5, 1, items);
    const r = step(state, rest[0]);
    assert.deepEqual(plain(r.events).slice(2), [{ type: 'movesChanged', left: 0, delta: -1, reason: 'move' }, { type: 'stuck', items: keys, helps }]);
    assert.deepEqual(look(r), ['stuck', keys, helps]);
    assert.deepEqual(plain(E.actions(r.state)), [...keys.map((item) => ({ type: 'item', item })), { type: 'undo' }, { type: 'giveUp' }]);
  }
  // アイテムがなければ、いつも over。あっても、残り5個以上ならハンマー1つでは届かない（1個壊して、3手で3個まで）
  for (const [n, items, keys] of [[5, {}, []], [2, {}, []], [6, { hammer: 1 }, ['hammer']]]) {
    const { state, rest } = await lastBlocks(n, 1, items);
    const r = step(state, rest[0]);
    const event = { type: 'hopeless', left: 0, blocksLeft: n - 1, items: keys, canUndo: true, need: n - 1 };
    assert.deepEqual(plain(r.events).slice(2), [{ type: 'movesChanged', left: 0, delta: -1, reason: 'move' }, event]);
    assert.deepEqual(look(r), ['over', [], []]);
    assert.equal(E.view(r.state).moves.need, n - 1);
    assert.deepEqual(plain(E.actions(r.state)), [{ type: 'undo' }, { type: 'giveUp' }]);
    if (keys.length) rejected(r.state, { type: 'item', item: 'hammer', x: 0, y: 0 }, 'phase');
  }
  // 消し切った手は、いつも clear（アイテムがなくても、手数が0でも）
  const { state, rest } = await lastBlocks(1, 1, {});
  assert.equal(E.view(step(state, rest[0]).state).phase, 'clear');
});

test('over：move でなったら、何度でも1手もどして遊べる（盤も数も1手前と同じ）。手数が残っていても終わる', async () => {
  // n006（16個・下ごしらえ3）の始めで、残り20手・アイテムなし。置き直しを1つむだにすると、19手では……まだ届く。2つめで18手になり、もう届かない
  let before = fixed('normal', { stage: 3, movesLeft: 20, items: {} });
  const id = 6;
  const { x, y } = E.view(before).board.blocks.find((b) => b.id === id);
  const go = { type: 'move', id, to: plain(Dopa.board.reach(E.view(before).board, id)).filter((p) => p.steps && !p.exit).map((p) => ({ x: p.x, y: p.y }))[0] };
  before = step(before, go).state;
  assert.deepEqual([E.view(before).phase, E.view(before).moves.left], ['play', 19]);
  const home = { type: 'move', id, to: { x, y } };
  const look = (state) => {
    const { canUndo, ...rest } = plain(E.view(state));
    return rest;
  };
  let now = before;
  for (let i = 0; i < 4; i += 1) {
    const r = step(now, home);
    assert.deepEqual(plain(r.events).slice(1), [
      { type: 'movesChanged', left: 18, delta: -1, reason: 'move' },
      { type: 'hopeless', left: 18, blocksLeft: 16, items: [], canUndo: true, need: 19 },
    ]);
    const v = plain(E.view(r.state));
    assert.deepEqual([v.phase, v.canUndo, v.moves.need], ['over', true, 19]);
    const back = step(r.state, { type: 'undo' });
    assert.deepEqual(plain(back.events), [{ type: 'undone' }, { type: 'movesChanged', left: 19, delta: 1, reason: 'undo' }]);
    assert.deepEqual(look(back.state), look(before));
    now = back.state;
  }
  assert.ok(step(now, findMove(now, true)).state.phase === 'play', '続けて遊べる');
  // おわる：途中で終わった回と同じに、かけら（等倍）とスコア（連発の点だけ）が入る
  const over = step(step(fixed('normal', { stage: 3, movesLeft: 2, items: { rocket: 1 } }), findMove(fixed('normal', { stage: 3 }), true)).state, { type: 'giveUp' });
  const v = plain(E.view(over.state));
  assert.deepEqual(plain(over.events), [{ type: 'runEnded', cleared: false, stage: 3, shards: v.shards.stage, score: 10, reason: 'hopeless' }]);
  assert.deepEqual([v.result.reason, v.result.cleared, v.moves.need, v.moves.level], ['hopeless', false, null, 0]);
  assert.ok(v.shards.stage > 0);
});

// アイテムのねらい先を、当たる数の少ない順に
function aimsOf(board, item, dir) {
  const aims = [];
  for (let y = 0; y < board.h; y += 1) for (let x = 0; x < board.w; x += 1) aims.push({ x, y, n: Dopa.board.targets(board, item, { x, y, dir }).length });
  return aims.filter((a) => a.n).sort((a, b) => a.n - b.n);
}

test('over：アイテムでなったら、使う前にもどせる（アイテムも返り、state が使う前と全部同じ）。何度でもでき、別のアイテムも選べて、その前の1手もまたもどせる（D-053）', async () => {
  // play から：残り12個・手数2で1個出して、残り11個・手数1。0手になってから両方をうまく使えば届くが、いま使うと、どちらでも届かない
  const { state, rest } = await lastBlocks(12, 2, { hammer: 1, bomb: 1 });
  const before = step(state, rest[0]).state;
  assert.deepEqual([E.view(before).phase, E.view(before).canUndo], ['play', true]);
  let now = before;
  for (const item of ['bomb', 'hammer', 'bomb']) {
    const { x, y } = aimsOf(E.view(now).board, item)[0];
    const r = step(now, { type: 'item', item, x, y });
    const v = plain(E.view(r.state));
    assert.match(types(r.events).join(' '), /^itemUsed( blockBroken)+ hopeless$/);
    assert.deepEqual([v.phase, v.canUndo, v.moves.left, r.events.at(-1).canUndo], ['over', true, 1, true]);
    assert.deepEqual([r.state.items[item], r.events.at(-1).items.length], [0, 1]);
    assert.deepEqual(plain(E.actions(r.state)), [{ type: 'undo' }, { type: 'giveUp' }]);
    rejected(r.state, { type: 'item', item: 'bomb', x, y }, 'phase');
    const back = step(r.state, { type: 'undo' });
    assert.deepEqual(plain(back.events), [{ type: 'undone' }, { type: 'movesChanged', left: 1, delta: 0, reason: 'undo' }]);
    assert.deepEqual(plain(back.state), plain(before));
    assert.equal(E.view(step(r.state, { type: 'giveUp' }).state).result.reason, 'hopeless');
    now = back.state;
  }
  // 使う前にもどせた1手も、またもどせる。続けて遊べる
  const first = step(now, { type: 'undo' });
  assert.deepEqual(plain(first.state), { ...plain(state), history: [] });
  rejected(first.state, { type: 'undo' }, 'noUndo');
  assert.equal(E.view(step(now, rest[1]).state).phase, 'stuck');
  // 1手も指さずに使ったときは、アイテムだけがもどる
  const only = step(step(patch(before, { history: [] }), { type: 'item', item: 'bomb', ...aimsOf(E.view(before).board, 'bomb')[0] }).state, { type: 'undo' }).state;
  assert.deepEqual([only.items.bomb, only.phase], [1, 'play']);
  rejected(only, { type: 'undo' }, 'noUndo');
});

test('over：stuck で使ってなったら、stuck にもどる（増えた3手・使った印・助かった印も、もとのまま）。そこから、届くアイテムも、その前の1手をもどすのも選べる', async () => {
  for (const n of [9, 10, 11]) {
    const { state, rest } = await lastBlocks(n + 1, 1, { hammer: 1, bomb: 1 });
    const s = step(state, rest[0]).state;
    assert.deepEqual([s.phase, s.usedItem, s.saved], ['stuck', false, false]);
    const tries = ['bomb', 'hammer'].flatMap((item) => aimsOf(E.view(s).board, item).map(({ x, y }) => ({ type: 'item', item, x, y })));
    const [miss, bomb, hammer] = [['over', 'bomb'], ['play', 'bomb'], ['play', 'hammer']].map(([phase, item]) => tries.find((go) => go.item === item && step(s, go).state.phase === phase));
    const over = step(s, miss).state;
    assert.deepEqual([over.movesLeft, over.usedItem, over.saved, E.view(over).canUndo], [3, true, true, true]);
    const back = step(over, { type: 'undo' });
    assert.deepEqual(plain(back.events), [{ type: 'undone' }, { type: 'movesChanged', left: 0, delta: -3, reason: 'undo' }]);
    assert.deepEqual(plain(back.state), plain(s));
    assert.deepEqual(plain(E.view(back.state)), plain(E.view(s)));
    assert.deepEqual(plain(step(back.state, { type: 'undo' }).state), { ...plain(state), history: [] }, '止まる前の1手ももどせる');
    for (const hit of [bomb, hammer]) {
      const saved = step(back.state, hit).state;
      assert.deepEqual([saved.phase, saved.movesLeft, saved.saved], ['play', 3, true]);
      rejected(saved, { type: 'undo' }, 'noUndo');
    }
  }
});

test('手数の警告：出さずに置いて余裕が5以下になるたびに出る（6→5 で出て、7→6 では出ない。3→2 から強い）。出した手・アイテム・もどすでは出ない', () => {
  const s0 = fixed('normal', { stage: 3 });
  const n = E.view(s0).blocksLeft;
  for (let spare = 8; spare >= 1; spare -= 1) {
    const s = patch(s0, { movesLeft: n + spare });
    const v = plain(E.view(s));
    assert.deepEqual([v.moves.spare, v.moves.level], [spare, spare <= 2 ? 2 : spare <= 5 ? 1 : 0]);
    const put = step(s, findMove(s, false));
    const after = spare - 1;
    const want = after <= 5 ? [{ type: 'movesLow', left: n + after, blocksLeft: n, spare: after, level: after <= 2 ? 2 : 1 }] : [];
    assert.deepEqual(plain(put.events).slice(2), want, `余裕 ${spare} → ${after}`);
    const back = step(put.state, { type: 'undo' });
    assert.ok(!types(back.events).includes('movesLow'));
    // 出した手では、余裕は変わらず、残りがいくつでも出ない
    const out = step(s, findMove(s, true));
    assert.deepEqual([types(out.events), E.view(out.state).moves.spare, E.view(out.state).moves.level], [['blockMoved', 'blockOut', 'movesChanged'], spare, v.moves.level]);
    const [b] = v.board.blocks;
    assert.ok(!types(step(s, { type: 'item', item: 'hammer', x: b.x, y: b.y }).events).includes('movesLow'));
  }
});

test('stuck のアイテム：3手増えて play に戻る。noTarget では何も変わらない。play で使ったときは増えない', async () => {
  const { state: s0, rest } = await lastBlocks(5, 1, { hammer: 1, bomb: 1, rocket: 1 });
  const s = step(s0, rest[0]).state;
  rejected(s, { type: 'item', item: 'bomb', x: 99, y: 0 }, 'noTarget');
  rejected(s, { type: 'item', item: 'rocket', x: 0, y: 0 }, 'noTarget');
  const { x, y } = E.view(s).board.blocks[0]; // どれを使っても、4個のうち1個以上が壊れて、3手で届くかもしれない
  for (const item of ['hammer', 'bomb', 'rocket']) {
    const r = step(s, { type: 'item', item, x, y, dir: 'row' });
    assert.match(types(r.events).join(' '), /^itemUsed( blockBroken)+ movesChanged$/);
    assert.deepEqual(plain(r.events.at(-1)), { type: 'movesChanged', left: 3, delta: 3, reason: 'item' });
    assert.deepEqual([E.view(r.state).phase, E.view(r.state).moves.left, E.view(r.state).canUndo], ['play', 3, false]);
    assert.ok(E.view(r.state).items.every((i) => i.addMoves === 0));
    rejected(r.state, { type: 'undo' }, 'noUndo');
  }
});

test('stuck のアイテムで消し切ったときも3手増え、そのあとに面の終わりへ進む', () => {
  // 残り1個にして、置き直して0手にする
  const s0 = smash(fixed('normal', { movesLeft: 1, items: { hammer: 99 } }), 1);
  const s = step(s0, findMove(s0, false)).state;
  assert.equal(E.view(s).phase, 'stuck');
  const [b] = E.view(s).board.blocks;
  const r = step(s, { type: 'item', item: 'hammer', x: b.x, y: b.y });
  assert.deepEqual(types(r.events), ['itemUsed', 'blockBroken', 'movesChanged', 'stageCleared', 'stageRated']);
  assert.deepEqual([E.view(r.state).phase, E.view(r.state).moves.left, E.view(r.state).clear.points.moves], ['clear', 3, 600], '増えた3手も、残った手数に数える');
  assert.deepEqual(types(step(r.state, { type: 'next' }).events), ['stageStarted']);
});

test('おわる：play からは giveUp、stuck からは noMoves、over からは hopeless。両方のモードで result に着く', async () => {
  for (const mode of ['normal', 'dopa']) {
    const s = outTimes(fixed(mode, { stage: 2 }), 2).state;
    const v = plain(E.view(s));
    const r = step(s, { type: 'giveUp' });
    assert.deepEqual(plain(r.events), [{ type: 'runEnded', cleared: false, stage: 2, shards: v.shards.stage, score: 30, reason: 'giveUp' }], '途中で終わった面は、連発の点（10＋20）だけ');
    assert.ok(v.shards.stage >= 2);
    assert.deepEqual(plain(E.view(r.state).result), {
      cleared: false, reason: 'giveUp', stage: 2, stages: mode === 'normal' ? 8 : 5, blocksLeft: v.blocksLeft, bestStreak: 2,
      movesUsed: 2, shards: v.shards.stage, score: 30, grades: [],
    });
    assert.deepEqual([E.view(r.state).canUndo, plain(E.actions(r.state))], [false, []]);
  }
  const { state, rest } = await lastBlocks(5, 1, { hammer: 1 });
  const r = step(step(state, rest[0]).state, { type: 'giveUp' });
  assert.deepEqual([r.events[0].reason, r.events[0].cleared, E.view(r.state).result.reason], ['noMoves', false, 'noMoves']);
});

// ---- 取り消し（企画書6節、docs/api.md 5節） ----

test('もどす：盤・手数・つかった手数・かけら・れんぞく・連発・スコアが、1手前と全部同じ。続けて2回は noUndo', () => {
  const look = (state) => {
    const { canUndo, ...rest } = plain(E.view(state));
    return rest;
  };
  const cases = [
    ['置く', 0, false], ['出す', 0, true], ['れんぞくを切る', 3, false], ['続けて出す', 2, true], ['5の倍数', 4, true],
  ];
  for (const [why, outs, exit] of cases) {
    const before = outTimes(fixed('normal', { boards: ['n007'], movesLeft: 20 }), outs).state;
    const after = step(before, findMove(before, exit)).state;
    assert.equal(E.view(after).canUndo, true);
    const r = step(after, { type: 'undo' });
    assert.deepEqual(look(r.state), look(before), why);
    const { left } = E.view(before).moves;
    assert.deepEqual(plain(r.events), [{ type: 'undone' }, { type: 'movesChanged', left, delta: 1, reason: 'undo' }], why);
    assert.equal(E.view(r.state).canUndo, false);
    rejected(r.state, { type: 'undo' }, 'noUndo');
    assert.equal(E.view(step(r.state, findMove(r.state, exit)).state).canUndo, true, '次の手を指せば、また使える');
  }
});

test('もどす：0手になった最後の1手も戻せる。（over にならなかった）アイテムのあと・次の面・ドパモードでは使えない', async () => {
  const s = fixed('normal', { movesLeft: 1 });
  const back = step(step(s, findMove(s, true)).state, { type: 'undo' }).state;
  assert.deepEqual([E.view(back).phase, E.view(back).moves.left, E.view(back).moves.used], ['play', 1, 0]);

  const moved = step(fixed('normal'), findMove(fixed('normal'), true)).state;
  const [b] = E.view(moved).board.blocks;
  rejected(step(moved, { type: 'item', item: 'hammer', x: b.x, y: b.y }).state, { type: 'undo' }, 'noUndo');

  const cleared = (await solveStage(fixed('normal'))).state;
  rejected(cleared, { type: 'undo' }, 'phase');
  rejected(step(cleared, { type: 'next' }).state, { type: 'undo' }, 'noUndo');
  rejected(step(fixed('dopa'), findMove(fixed('dopa'), true)).state, { type: 'undo' }, 'phase');
});

// ---- 評価とスコア（企画書5節、docs/api.md 3.2節） ----

// 残り1個の面を、そこまでの数を決めて、最後の1個を出して消し切る。
// best・outs・left は、消し切ったあとの連発・出した数・残った手数。盤は n006（最短19手）
const PAR = parOf('n006');
const SPARE = startMovesOf(PAR) - PAR; // これだけ残せば、手数の割合が100%
const READY = {};
for (const mode of ['normal', 'dopa']) READY[mode] = plain(smash(fixed(mode, { stage: 3, items: { hammer: 99 } }), 1));
function finishStage(mode, { best, outs, left, usedItem = false, saved = false, items = { hammer: 1 }, rng = 1 }) {
  const state = {
    ...READY[mode], rng, usedItem, saved, movesLeft: mode === 'normal' ? left + 1 : null,
    combo: { now: best - 1, best: best - 1, outs: outs - 1 }, items: { hammer: 0, bomb: 0, rocket: 0, ...items },
  };
  const r = E.apply(state, findMove(state, true));
  const { type, ...rated } = plain(r.events.at(-1));
  assert.equal(type, 'stageRated');
  assert.deepEqual(plain(E.view(r.state).clear), rated);
  assert.deepEqual([rated.combo, rated.outs, rated.movesLeft], [best, outs, mode === 'normal' ? left : null]);
  return { ...rated, state: r.state };
}

test('評価（通常）：区切りちょうどで上がり、1つ外では上がらない', () => {
  const at = (best, outs, left, more) => finishStage('normal', { best, outs, left, ...more }).grade;
  // さいこー！：どちらも100%
  assert.equal(at(10, 10, SPARE), 'best');
  assert.equal(at(10, 10, SPARE + 5), 'best', '手数の割合は100%まで');
  assert.equal(at(10, 10, SPARE - 1), 'great');
  assert.equal(at(9999, 10000, SPARE), 'great');
  // すごーい！：手数は100%にして、連発の割合だけで平均をちょうどにする
  const top = (2 * GREAT.normal - 100) * 100;
  assert.equal(at(top, 10000, SPARE), 'great');
  assert.equal(at(top - 1, 10000, SPARE), 'good');
  // いいね！：残りが left 手のとき、平均をちょうどにする連発（連発の割合 ＝ 区切り×2 − left/SPARE）。倍率が変わっても、ちょうどのまま
  const outs = 100 * SPARE * 100;
  const mid = (left) => (2 * GOOD.normal * SPARE - 100 * left) * 100;
  for (const left of [2, 3]) {
    assert.equal(at(mid(left), outs, left), 'good', `残り${left}手`);
    assert.equal(at(mid(left) - 1, outs, left), 'plain', `残り${left}手`);
  }
  // ギリギリ！：残り0・1だけ。割合が高ければ、すごーい！が先
  assert.deepEqual([0, 1, 2].map((left) => at(mid(2) - 1, outs, left)), ['close', 'close', 'plain']);
  assert.deepEqual([0, 1, 2].map((left) => at(10, 10, left)), ['close', 'close', 'good']);
  // 手数が0で止まってからアイテムで助かった面も、ギリギリ！（すごーい！が先なのは同じ）
  assert.equal(at(mid(3) - 1, outs, 3, { usedItem: true, saved: true }), 'close');
  assert.equal(at(mid(3) - 1, outs, 3, { usedItem: true }), 'plain');
  assert.equal(at(10, 10, SPARE, { usedItem: true, saved: true }), 'great');
});

test('評価（通常）：割合がどちらも100%でも、アイテムを使った面は「さいこー！」にならず、アイテムももらえない', async () => {
  // n006 の解き方の、最後の1個だけを壊す
  let s = fixed('normal', { stage: 3, movesLeft: PAR - 1 + SPARE });
  const { findFrontSetups } = await tool;
  const { moves } = findFrontSetups(Dopa, E.view(s).board, 3);
  s = play(s, moves.slice(0, -1).map((m) => ({ type: 'move', id: m.id, to: m.to }))).state;
  const [b] = E.view(s).board.blocks;
  s = step(s, { type: 'item', item: 'hammer', x: b.x, y: b.y }).state;
  const { grade, comboShare, movesShare, item } = E.view(s).clear;
  assert.deepEqual([grade, comboShare, movesShare, item], ['great', 1, 1, null]);
  // 次の面では、また「さいこー！」になれる
  assert.equal(step(s, { type: 'next' }).state.usedItem, false);
});

test('評価：止まってからアイテムで助かり、続きを指して消し切った面は「ギリギリ！」（実際に指して確かめる）', async () => {
  // n006 の解き方の途中（残り4個）で手数をなくす。そこまでの連発は、途切れたことにしておく
  let s = fixed('normal', { stage: 3 });
  const { findFrontSetups } = await tool;
  const { moves } = findFrontSetups(Dopa, E.view(s).board, 3);
  s = play(s, moves.slice(0, -4).map((m) => ({ type: 'move', id: m.id, to: m.to }))).state;
  s = patch(s, { movesLeft: 1, combo: { now: 1, best: 4, outs: 12 } });
  s = step(s, { type: 'move', id: moves.at(-4).id, to: moves.at(-4).to }).state;
  assert.equal(E.view(s).phase, 'stuck');
  const last = E.view(s).board.blocks.find((b) => b.id === moves.at(-1).id);
  s = step(s, { type: 'item', item: 'hammer', x: last.x, y: last.y }).state;
  s = play(s, moves.slice(-3, -1).map((m) => ({ type: 'move', id: m.id, to: m.to }))).state;
  const v = E.view(s);
  assert.deepEqual([v.phase, v.clear.movesLeft, v.clear.grade, v.clear.combo, v.clear.outs], ['clear', 1, 'close', 4, 15]);
  // 3手増えて、残りが2手あっても同じ
  assert.equal(finishStage('normal', { best: 4, outs: 15, left: 2, usedItem: true, saved: true }).grade, 'close');
});

test('評価（ドパモード）：連発の割合だけで決まる。「ギリギリ！」はなく、アイテムももらえない', () => {
  const at = (best, outs, more) => finishStage('dopa', { best, outs, left: 0, ...more });
  assert.deepEqual([at(10, 10), at(10, 10, { usedItem: true }), at(9999, 10000)].map((r) => r.grade), ['best', 'best', 'great'], 'アイテムを使っても変わらない');
  const [top, mid] = [GREAT.dopa * 100, GOOD.dopa * 100];
  assert.deepEqual([top, top - 1, mid, mid - 1].map((best) => at(best, 10000).grade), ['great', 'good', 'good', 'plain']);
  const { item, movesShare, movesLeft, points } = at(10, 10);
  assert.deepEqual([item, movesShare, movesLeft, points.moves], [null, null, null, 0]);
});

test('評価：全部アイテムで壊した面は、連発の割合が0', () => {
  for (const [mode, grade] of [['normal', gradeOf('normal', { best: 0, outs: 0, left: 99, par: PAR, usedItem: true })], ['dopa', 'plain']]) {
    const { clear } = E.view(smash(fixed(mode, { stage: 3, items: { hammer: 99 } }), 0));
    assert.deepEqual([clear.comboShare, clear.combo, clear.outs, clear.points.combo, clear.grade], [0, 0, 0, 0, grade], mode);
  }
});

test('評価：始めの手数と最短手数が同じ盤なら、手数の割合は100%', async () => {
  const other = loadEngine();
  other.config.runs.normal.movesRate = 1;
  const { findSetups, findFrontSetups } = await tool;
  let s = other.engine.create({ from: { boards: ['n004'] } });
  const { board, moves } = other.engine.view(s);
  assert.deepEqual([moves.start, moves.left], [parOf('n004'), parOf('n004')]);
  for (const { id, to } of findFrontSetups(other, board, findSetups(other, board, { max: 5 }).setups).moves) s = other.engine.apply(s, { type: 'move', id, to }).state;
  const { clear } = other.engine.view(s);
  assert.deepEqual([clear.movesLeft, clear.movesShare, clear.grade], [0, 1, 'best']);
});

test('スコア：n006 を解き方どおりに指すと、連発の点は 10×(1＋…＋16)＝1,360、手数の点は残り1手につき200', async () => {
  for (const left of [SPARE, 8, 0]) {
    const { state, events } = await solveStage(fixed('normal', { stage: 3, movesLeft: PAR + left }));
    const { clear, score } = plain(E.view(state));
    assert.deepEqual([clear.points, clear.score, score], [{ combo: 1360, moves: 200 * left }, 1360 + 200 * left, { stage: 1360 + 200 * left, run: 1360 + 200 * left }]);
    assert.equal(events.filter((e) => e.type === 'blockOut').reduce((sum, e) => sum + e.points, 0), 1360);
  }
});

test('「さいこー！」のアイテム：3種が同じ確率（2万回で±1ポイント）。種類を1回だけ引く。3つ持っていたら、もらえず引かない', () => {
  const kinds = { hammer: 0, bomb: 0, rocket: 0 };
  const best = { best: 16, outs: 16, left: SPARE };
  let rng = 12345;
  const nextOf = (seed) => {
    const r = Dopa.rng.create(seed);
    r.next();
    return r.save();
  };
  for (let i = 0; i < 20000; i += 1) {
    const { item, state } = finishStage('normal', { ...best, rng, items: { hammer: 1, bomb: 1 } });
    kinds[item] += 1;
    const held = { hammer: 1, bomb: 1, rocket: 0 };
    held[item] += 1;
    assert.deepEqual(plain(state.items), held);
    assert.equal(state.rng, nextOf(rng));
    rng = state.rng;
  }
  for (const [key, n] of Object.entries(kinds)) assert.ok(Math.abs(n / 200 - 100 / 3) <= 1, `${key}：${n / 200}%`);
  const full = finishStage('normal', { ...best, items: { hammer: 2, rocket: 1 } });
  assert.deepEqual([full.grade, full.item, full.state.rng, plain(full.state.items)], ['best', null, 1, { hammer: 2, bomb: 0, rocket: 1 }]);
  // ほかの評価と、ドパモードでは引かない
  for (const r of [finishStage('normal', { ...best, left: SPARE - 1 }), finishStage('dopa', best)]) assert.deepEqual([r.item, r.state.rng], [null, 1]);
});

// ---- 面を選んでやり直す（企画書6節、D-043） ----

// ドパモードを、着いた面の途中まで進めて、おわるか最後まで
function dopaRun(state, lastStage) {
  let s = state;
  const events = [];
  const go = (action) => {
    const r = step(s, action);
    events.push(...plain(r.events));
    s = r.state;
  };
  for (;;) {
    const v = E.view(s);
    if (v.phase === 'result') return { state: plain(s), events, view: plain(v) };
    if (v.phase === 'clear') go({ type: 'next' });
    else if (v.stage > lastStage) go({ type: 'giveUp' });
    else go({ type: 'tap', id: findMove(s, true).id });
  }
}

test('replay：選んだ面の始めに戻る。盤は同じ、前の面の評価とスコアだけが残り、れんぞく・かけらは0から', () => {
  const first = dopaRun(start({ seed: 7, mode: 'dopa' }), 5);
  const old = first.events.filter((e) => e.type === 'stageRated');
  const sum = (list, key) => list.reduce((total, e) => total + e[key], 0);
  assert.equal(first.view.result.score, sum(old, 'score'));
  for (let stage = 1; stage <= 5; stage += 1) {
    const frozen = freeze(plain(first.state));
    const r = E.replay(frozen, stage);
    assert.deepEqual(plain(JSON.parse(JSON.stringify(r))), plain(r));
    assert.deepEqual(plain(r.events), [{ type: 'stageStarted', stage, stages: 5, moves: null }]);
    const v = plain(E.view(r.state));
    const kept = old.slice(0, stage - 1);
    assert.deepEqual(v.board, plain(E.view(start({ seed: 7, mode: 'dopa', from: { stage } })).board), '同じ id・反転・色');
    assert.deepEqual([v.phase, v.stage, v.streak, v.combo], ['play', stage, { now: 0, best: 0 }, { now: 0, best: 0, outs: 0 }]);
    assert.deepEqual([v.score, v.shards, v.moves], [{ stage: 0, run: sum(kept, 'score') }, { stage: 0, run: 0 }, movesOf(v, 0, null, null)]);
    // JSON にして戻しても続きが同じ。結果は、残した面＋新しい面。かけらは新しい分だけ
    const again = dopaRun(freeze(r.state), 5);
    assert.deepEqual(dopaRun(freeze(JSON.parse(JSON.stringify(r.state))), 5), again);
    const fresh = again.events.filter((e) => e.type === 'stageRated');
    assert.equal(fresh.length, 6 - stage);
    assert.deepEqual([again.view.result.score, again.view.result.shards], [sum(kept, 'score') + sum(fresh, 'score'), sum(fresh, 'gained')]);
    assert.deepEqual(again.view.result.grades, [...kept, ...fresh].map((e) => e.grade));
    assert.deepEqual([again.events.at(-1).score, again.events.at(-1).shards], [again.view.result.score, again.view.result.shards]);
  }
});

test('replay：途中でおわった回は、着いた面まで。何回でもでき、保存して読み直しても続けられる', () => {
  let s = dopaRun(start({ seed: 3, mode: 'dopa' }), 2).state; // 3面めの始めで、おわる
  assert.deepEqual([E.view(s).result.stage, E.view(s).result.grades.length], [3, 2]);
  const no = (state, stage) => {
    const r = E.replay(state, stage);
    assert.equal(r.state, state);
    assert.deepEqual(plain(r.events), [{ type: 'rejected', reason: 'phase' }], String(stage));
  };
  for (const stage of [0, 4, 5, 6, -1, 1.5, '1', null, undefined]) no(s, stage);
  for (const stage of [3, 2, 3]) {
    const back = E.replay(s, stage).state;
    const saved = Dopa.save.parse(Dopa.save.serialize({ ...Dopa.save.empty(), run: back })).data.run;
    assert.deepEqual(plain(saved), plain(back));
    s = dopaRun(outTimes(freeze(saved), 2).state, 2).state;
    // 2面めからやり直したときも、3面めの始めでおわるので、3面めは入らない
    assert.deepEqual([E.view(s).result.stage, E.view(s).result.grades.length], [3, 2]);
  }
  // 途中でおわった面の分は、連発の点とかけらの等倍だけ
  const part = outTimes(E.replay(s, 3).state, 3).state;
  const { shards, score } = E.view(part);
  const { result } = E.view(step(part, { type: 'giveUp' }).state);
  assert.deepEqual([result.score, result.shards], [score.run + 60, shards.stage]);
  // 遊んでいる途中・面の終わり・通常では、断る
  no(part, 1);
  no(smash(part, 0), 1);
  const normal = fixed('normal');
  no(normal, 1);
  no(step(normal, { type: 'giveUp' }).state, 1);
});

// ---- かけら（企画書7節） ----

test('かけら：出ても壊しても、消したマスの数だけ増える。途中で終わった面は等倍で、前の面の倍率つきの分に足す', () => {
  // 1面めは半分を出して、残りを壊す
  let s = fixed('normal', { items: { hammer: 99 } });
  const total = cellsOf(E.view(s).board.blocks);
  s = outTimes(s, 3).state;
  assert.equal(E.view(s).shards.stage, total - cellsOf(E.view(s).board.blocks));
  s = smash(s, 0);
  const { clear, shards } = plain(E.view(s));
  assert.equal(clear.shards, total);
  assert.deepEqual([shards, clear.gained], [{ stage: total, run: total * timesOf(clear.grade) }, total * timesOf(clear.grade)]);
  s = step(s, { type: 'next' }).state;
  const second = cellsOf(E.view(s).board.blocks);
  s = smash(outTimes(s, 1).state, 4);
  const part = second - cellsOf(E.view(s).board.blocks);
  assert.deepEqual(plain(E.view(s).shards), { stage: part, run: shards.run });
  const r = step(s, { type: 'giveUp' });
  assert.deepEqual([r.events[0].shards, E.view(r.state).result.shards], [shards.run + part, shards.run + part]);
});

// ---- view ----

test('view：7節の形。色の印が付き、Dopa.board にそのまま渡せる', () => {
  const v = plain(E.view(start({ seed: 1, mode: 'normal' })));
  assert.deepEqual(Object.keys(v).sort(), [
    'blocksLeft', 'board', 'canUndo', 'clear', 'combo', 'items', 'mode', 'modeLabel', 'moves',
    'phase', 'result', 'score', 'shards', 'stage', 'stages', 'streak', 'version',
  ]);
  assert.equal(v.version, Dopa.config.version);
  assert.equal(v.modeLabel, '通常');
  assert.equal(v.blocksLeft, v.board.blocks.length);
  assert.deepEqual([v.moves, v.canUndo, v.streak, v.combo, v.score, v.shards, v.clear, v.result], [
    movesOf(v, 0, v.moves.start, v.moves.start), false, { now: 0, best: 0 }, { now: 0, best: 0, outs: 0 }, { stage: 0, run: 0 }, { stage: 0, run: 0 }, null, null,
  ]);
  assert.deepEqual(v.items, [
    { key: 'hammer', label: 'ハンマー', left: 1, infinite: false, usable: true, addMoves: 0, helps: false },
    { key: 'bomb', label: 'バクダン', left: 0, infinite: false, usable: false, addMoves: 0, helps: false },
    { key: 'rocket', label: 'ロケット', left: 0, infinite: false, usable: false, addMoves: 0, helps: false },
  ]);
  const marks = { red: '●', blue: '▲', yellow: '★', green: '◆' };
  for (const piece of [...v.board.exits, ...v.board.blocks]) assert.equal(piece.mark, marks[piece.color]);
  assert.deepEqual(Object.keys(v.board.exits[0]).sort(), ['at', 'color', 'len', 'mark', 'side']);
  assert.deepEqual(Object.keys(v.board.blocks[0]).sort(), ['color', 'h', 'id', 'mark', 'w', 'x', 'y']);
  assert.ok(Dopa.board.reach(v.board, 0).length > 0);
});

test('view：ドパモードの言葉は、ひらがなとカタカナだけ', () => {
  const v = E.view(start({ mode: 'dopa' }));
  for (const text of [v.modeLabel, ...v.items.map((i) => i.label)]) assert.match(text, /^[ぁ-ゖァ-ヺー]+$/, text);
});

test('order.json にあるファイルと、src/engine/ にあるファイルが同じ。見本のスロットが残っていない', () => {
  const order = JSON.parse(fs.readFileSync(path.join(ENGINE_DIR, 'order.json'), 'utf8'));
  assert.deepEqual([...order].sort(), fs.readdirSync(ENGINE_DIR).filter((n) => n.endsWith('.js')).sort());
  assert.equal(Dopa.slot, undefined);
});
