'use strict';
// 進行の層 Dopa.engine（docs/api.md 3.2節〜7節、企画書3・5・6・7節、docs/backlog.md T-202）のテスト。
// 盤の上の規則そのものは board.test.js が見る。ここは、面・れんぞく・手数・取り消し・アイテムの残り・
// ドパリール・かけら・局面・イベントの並び・view。期待値は企画書の表から写し、config からは読まない。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadEngine, ENGINE_DIR } = require('../helpers/engine.js');
const { RATE, startMovesOf } = require('../helpers/design.js');
const { freeze, plain, randomAction: randomActionOf } = require('../helpers/boards.js');

const Dopa = loadEngine();
const E = Dopa.engine;
const tool = import('../../tools/boards.mjs');

const types = (events) => Array.from(events, (e) => e.type);
const start = (options) => freeze(E.create(options));
// 盤を名前で決めて始める（反転も色の入れ替えもしない。始めの3面だけ）
const BOARDS = { normal: ['n004', 'n005', 'n006'], dopa: ['d006', 'd007', 'd008'] };
const fixed = (mode, from) => start({ mode, from: { boards: BOARDS[mode], ...from } });
// state の一部だけを入れ替える（リールの段やシードを直に決めるため）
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
const cellsOf = (list) => list.reduce((sum, b) => sum + b.w * b.h, 0);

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

test(`create：面の順に、表の条件に合う盤を選ぶ。同じ盤は2度出ず、反転と色の入れ替えがある。持ち手数は最短手数の合計の${RATE.text}倍`, () => {
  for (const mode of ['normal', 'dopa']) {
    const seen = { ids: new Set(), flip: 0, green: 0, total: 0 };
    for (let seed = 1; seed <= 60; seed += 1) {
      const ids = new Set();
      let par = 0;
      STAGES[mode].forEach(([w, h, colors, min, max], i) => {
        const v = E.view(start({ seed, mode, from: { stage: i + 1 } }));
        assert.deepEqual([v.phase, v.mode, v.stage, v.stages], ['play', mode, i + 1, STAGES[mode].length]);
        const { data, flip, colors: map } = identify(mode, v.board);
        assert.deepEqual([data.w, data.h, data.exits.length], [w, h, colors]);
        assert.ok(data.setups >= min && data.setups <= max, data.id);
        assert.equal(new Set(Object.values(map)).size, colors, '色が混ざらない');
        ids.add(data.id);
        par += data.blocks.length + data.setups;
        seen.ids.add(data.id);
        seen.total += 1;
        if (flip) seen.flip += 1;
        if (colors === 3 && Object.values(map).includes('green')) seen.green += 1;
      });
      assert.equal(ids.size, STAGES[mode].length, `${mode} ${seed}：同じ盤が2度出た`);
      const v = E.view(start({ seed, mode }));
      assert.equal(v.moves.left, mode === 'normal' ? startMovesOf(par) : null);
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

test('create の from：面・持ち手数・アイテムの数を直に決める（書かなかったアイテムは0）。範囲の外の面は端に寄せる', () => {
  const v = E.view(start({ mode: 'normal', from: { stage: 3, movesLeft: 7, items: { hammer: 99 } } }));
  assert.deepEqual([v.stage, v.board.w, v.board.h, v.moves.left], [3, 6, 7, 7]);
  assert.deepEqual(plain(v.items).map((i) => [i.key, i.left]), [['hammer', 99], ['bomb', 0], ['rocket', 0]]);
  assert.deepEqual([0, 9, 'x'].map((stage) => E.view(start({ from: { stage } })).stage), [1, 8, 1]);
  assert.deepEqual(plain(E.view(start({ from: { stage: 2 } })).items).map((i) => i.left), [1, 0, 0], 'items を省けば決まりの始めの数');
  const usual = E.view(start({})).moves.left;
  assert.ok(usual > 100);
  for (const movesLeft of [undefined, 0, -1, 2.5, '9']) assert.equal(E.view(start({ from: { stage: 4, movesLeft } })).moves.left, usual, String(movesLeft));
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
    // 乱数を引く回数は同じなので、ほかの面の盤も、リールに渡る乱数も変わらない（取り合いがなければ）
    assert.equal(E.create({ seed, from: { boards: ['n004', 'n005'] } }).rng, E.create({ seed }).rng);
    assert.deepEqual(plain(boardAt(seed, 8, ['n004', 'n005'])), plain(boardAt(seed, 8)));
  }
  // 持ち手数は、名前を書いた盤の最短手数で数える（1・2・3面めだけがちがう）
  const parOf = (id) => Dopa.boards.normal.find((d) => d.id === id).par;
  const rest = STAGES.normal.slice(3).reduce((sum, _, i) => sum + identify('normal', boardAt(1, i + 4, BOARDS.normal)).data.par, 0);
  assert.equal(E.view(fixed('normal')).moves.left, startMovesOf(BOARDS.normal.reduce((sum, id) => sum + parOf(id), 0) + rest));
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

test('通常：解き方どおりに指すと、8面を消し切って result（cleared: true）に着く。決まりの持ち手数で足りる', async () => {
  let s = start({ seed: 1, mode: 'normal' });
  const want = { used: 0, best: 0, shards: 0, left: E.view(s).moves.left };
  for (let stage = 1; stage <= 8; stage += 1) {
    const before = E.view(s);
    const solved = await solveStage(s);
    s = solved.state;
    const v = plain(E.view(s));
    const outs = solved.events.filter((e) => e.type === 'blockOut').map((e) => e.n);
    want.used += solved.count;
    want.left += outs.filter((n) => n % 5 === 0).length - solved.count;
    want.best = Math.max(want.best, ...outs);
    const cells = cellsOf(before.board.blocks);
    const reel = solved.events.at(-1);
    assert.deepEqual([v.phase, v.stage, v.blocksLeft, v.moves], ['clear', stage, 0, { used: want.used, left: want.left }]);
    assert.deepEqual(v.streak, { now: outs.at(-1), best: want.best, stage: Math.max(...outs) });
    assert.deepEqual(solved.events.at(-2), { type: 'stageCleared', stage, bestStreak: want.best, stageStreak: Math.max(...outs), shards: cells });
    assert.deepEqual([reel.type, reel.shards], ['reelSpun', cells * reel.multiplier]);
    want.shards += reel.shards;
    const { type, ...shown } = reel;
    assert.deepEqual(v.clear, { stage, bestStreak: want.best, stageStreak: Math.max(...outs), shards: cells, reel: shown });
    assert.deepEqual([v.shards, v.result], [{ stage: cells, run: want.shards }, null]);
    const r = step(s, { type: 'next' });
    s = r.state;
    if (stage < 8) {
      assert.deepEqual(plain(r.events), [{ type: 'stageStarted', stage: stage + 1, stages: 8 }]);
      assert.deepEqual([E.view(s).phase, E.view(s).stage, E.view(s).clear], ['play', stage + 1, null]);
      assert.deepEqual(plain(E.view(s).streak), { now: outs.at(-1), best: want.best, stage: 0 }, 'れんぞくは面をまたいで続き、面の最高は0から');
      assert.deepEqual(plain(E.view(s).shards), { stage: 0, run: want.shards });
    } else {
      assert.deepEqual(plain(r.events), [{ type: 'runEnded', cleared: true, stage: 8, shards: want.shards, reason: 'allClear' }]);
    }
  }
  const v = E.view(s);
  assert.equal(v.phase, 'result');
  assert.deepEqual(plain(v.result), {
    cleared: true, reason: 'allClear', stage: 8, stages: 8, blocksLeft: 0, bestStreak: want.best, movesUsed: want.used, shards: want.shards,
  });
  assert.equal(v.clear, null);
  assert.deepEqual(plain(E.actions(s)), []);
});

test('ドパモード：でたらめのタップだけで、5面を消し切って result に着く。タップではブロックが壊れず、手数も数えない', () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const rng = Dopa.rng.create('engine-dopa:' + seed);
    let s = start({ seed, mode: 'dopa' });
    const seen = new Set();
    let total = 0;
    for (let guard = 0; E.view(s).phase !== 'result'; guard += 1) {
      assert.ok(guard < 5000, '終わらない');
      const v = E.view(s);
      const r = step(s, v.phase === 'clear' ? { type: 'next' } : { type: 'tap', id: rng.pick(v.board.blocks).id });
      types(r.events).forEach((t) => seen.add(t));
      total += r.events.filter((e) => e.type === 'blockOut').length;
      s = r.state;
    }
    const { result, moves, streak } = E.view(s);
    assert.deepEqual([streak.now, streak.best, result.bestStreak], [total, total, total], 'タップだけなら、一度も途切れない');
    assert.deepEqual([result.cleared, result.stage, result.blocksLeft, moves.used, moves.left], [true, 5, 0, 0, null]);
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
    const want = ['blockMoved', 'blockOut', 'blockBroken', 'itemUsed', 'streakBroken', 'stageCleared', 'reelSpun'];
    for (const t of mode === 'normal' ? [...want, 'undone', 'movesChanged'] : want) assert.ok(seen.has(t), `${mode} ${t}`);
  }
});

test('でたらめに遊んでも、変わるのは1個だけで、れんぞく・手数・かけら・アイテムの記録が、企画書の決まりどおりに自分で数えた数と合う', () => {
  const seen = {};
  const count = (key) => {
    seen[key] = (seen[key] || 0) + 1;
  };
  for (const mode of ['normal', 'dopa']) {
    for (let seed = 1; seed <= 60; seed += 1) {
      const rng = Dopa.rng.create('engine-count:' + mode + seed);
      // 半分は、残り少ない手数で始める（止まるところと、3手の下限を見る）
      let s = start({ seed, mode, from: seed % 2 ? { movesLeft: 12, items: { hammer: 1, bomb: 1, rocket: 1 } } : undefined });
      const first = plain(E.view(s));
      let want = { left: first.moves.left, used: 0, now: 0, best: 0, stage: 0, cells: 0, run: 0, items: first.items.map((i) => i.left) };
      let back = null; // 1手前の { want, board }
      for (let i = 0; i < 200 && E.actions(s).length; i += 1) {
        let go = randomAction(rng, s);
        // でたらめだけでは続けて出ないので、6割は出せるものを出す。やめるのは、たまに
        if (E.view(s).phase === 'play' && rng.chance(0.6)) go = findMove(s, true) || go;
        if (mode === 'dopa' && go.type === 'move' && rng.chance(0.5)) go = { type: 'tap', id: go.id };
        if (go.type === 'giveUp' && rng.chance(0.9)) continue;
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
            assert.deepEqual([outs.length, outs[0].id, outs[0].n, outs[0].big], [1, go.id, want.now, want.now % 5 === 0]);
            if (want.now % 5 === 0) changes.push([1, 'streak']);
          } else {
            assert.deepEqual(events.filter((e) => e.type === 'streakBroken'), want.now >= 2 ? [{ type: 'streakBroken', count: want.now }] : []);
            if (want.now >= 2) count('broken');
            want.now = 0;
          }
          want.best = Math.max(want.best, want.now);
          want.stage = Math.max(want.stage, want.now);
          back = { want: old, board: before.board };
        }
        if (go.type === 'item') {
          assert.equal(outs.length, 0, 'アイテムのあとに、ほかのブロックは出ない');
          assert.deepEqual(v.board.blocks, before.board.blocks.filter((b) => !gone.some((g) => g.id === b.id)));
          if (mode === 'normal') want.items[index] -= 1;
          if (before.phase === 'stuck') changes.push([3, 'item']);
          back = null;
        }
        want.cells += cellsOf(gone);
        if (go.type === 'undo') {
          assert.equal(before.canUndo, true);
          assert.equal(list[0], 'undone');
          assert.deepEqual(v.board, back.board);
          want = back.want;
          if (want.left !== old.left) changes.push([want.left - old.left, 'undo']);
          back = null;
        }
        if (go.type === 'next' && v.phase === 'play') {
          want.stage = 0;
          want.cells = 0;
          if (mode === 'normal' && want.left < 3) changes.push([3 - want.left, 'refill']);
        }
        if (go.type === 'giveUp') want.run += want.cells;
        if (mode === 'dopa') assert.ok(!list.includes('movesChanged') && !list.includes('stuck'));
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
        const reel = events.find((e) => e.type === 'reelSpun');
        assert.equal(Boolean(reel), v.phase === 'clear');
        if (reel) {
          back = null;
          assert.equal(list.at(-2), 'stageCleared');
          assert.equal(reel.shards, want.cells * reel.multiplier);
          want.run += reel.shards;
          if (reel.item) want.items[first.items.findIndex((k) => k.key === reel.item)] += 1;
        }
        assert.equal(v.phase === 'stuck', mode === 'normal' && v.blocksLeft > 0 && want.left === 0 && v.phase !== 'result');
        if (v.phase === 'stuck') count('stuck');
        if (v.phase === 'result') {
          assert.deepEqual([v.result.shards, events.at(-1).shards, v.result.reason], [want.run, want.run, events.at(-1).reason]);
          count(v.result.reason);
        }
        assert.deepEqual(v.moves, { used: want.used, left: want.left });
        assert.deepEqual(v.streak, { now: want.now, best: want.best, stage: want.stage });
        assert.deepEqual(v.shards, { stage: want.cells, run: want.run });
        assert.deepEqual(v.items.map((k) => k.left), want.items);
        assert.equal(v.canUndo, mode === 'normal' && back !== null && v.phase !== 'result');
      }
    }
  }
  for (const [key, least] of Object.entries({ move: 2000, tap: 300, item: 100, undo: 100, next: 100, broken: 100, streak: 100, stuck: 20, refill: 3, noMoves: 3, giveUp: 5 })) {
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
    assert.deepEqual(plain(E.view(s).streak), { now: n, best: n, stage: n });
  }
});

test('れんぞく：出さずに置くと0に戻る。streakBroken は、戻る前が2以上のときだけ、blockMoved のあとに出る。best は残る', () => {
  for (const count of [0, 1, 2, 3]) {
    const before = outTimes(fixed('normal'), count).state;
    const r = step(before, findMove(before, false));
    assert.deepEqual(types(r.events), [...(count >= 2 ? ['blockMoved', 'streakBroken'] : ['blockMoved']), 'movesChanged'], `${count}`);
    if (count >= 2) assert.deepEqual(plain(r.events[1]), { type: 'streakBroken', count });
    assert.deepEqual(plain(E.view(r.state).streak), { now: 0, best: count, stage: count });
    const again = outTimes(r.state, 1);
    assert.equal(again.events[1].n, 1, 'また1から数える');
    assert.deepEqual(plain(E.view(again.state).streak), { now: 1, best: Math.max(1, count), stage: Math.max(1, count) });
  }
});

test('れんぞく：アイテム・出られないタップ・断られた操作・次の面では変わらない', () => {
  let s = outTimes(fixed('dopa'), 3).state;
  const same = (r, why, stage = 3) => {
    assert.deepEqual(plain(E.view(r.state).streak), { now: 3, best: 3, stage }, why);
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
  assert.deepEqual([E.view(s).clear.bestStreak, E.view(s).clear.stageStreak], [3, 3]);
  s = same(step(s, { type: 'next' }), '次の面', 0).state;
  // 面の最高は、前の面から続いた分も入る。面の始めに置き直して切れたら入らない
  assert.deepEqual(plain(E.view(outTimes(s, 1).state).streak), { now: 4, best: 4, stage: 4 });
  const cut = step(s, findMove(s, false)).state;
  assert.deepEqual(plain(E.view(cut).streak), { now: 0, best: 3, stage: 0 });
  assert.deepEqual(plain(E.view(outTimes(cut, 1).state).streak), { now: 1, best: 3, stage: 1 });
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
  assert.deepEqual(plain(E.view(r.state).moves), { used: 1, left: null });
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
  assert.deepEqual(plain(E.view(s).moves), { used: 0, left });
  assert.deepEqual(plain(E.view(s).items[0]), { key: 'hammer', label: 'ハンマー', left: 0, infinite: false, usable: false, addMoves: 0 });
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

test('イベントの並び（docs/api.md 6節の例）：itemUsed → blockBroken …。面が終わったら最後に stageCleared', () => {
  for (let seed = 1; seed <= 30; seed += 1) {
    const rng = Dopa.rng.create('engine-order:' + seed);
    let s = start({ mode: 'dopa' });
    while (E.view(s).phase === 'play') {
      const { state, events } = step(s, { type: 'item', item: rng.pick(['hammer', 'bomb', 'rocket']), dir: rng.pick(['row', 'col']), x: rng.int(5), y: rng.int(6) });
      const cleared = E.view(state).phase === 'clear';
      assert.match(types(events).join(' '), cleared ? /^itemUsed( blockBroken)+ stageCleared reelSpun$/ : /^(rejected|itemUsed( blockBroken)+)$/);
      assert.deepEqual(plain(events).filter((e) => e.last), cleared ? [plain(events.at(-3))] : []);
      s = state;
    }
  }
  // 最後の1個が出たとき
  let s = start({ mode: 'dopa' });
  s = outTimes(s, E.view(s).blocksLeft - 1).state;
  const [b] = E.view(s).board.blocks;
  const r = step(s, { type: 'tap', id: b.id });
  assert.deepEqual(types(r.events), ['blockMoved', 'blockOut', 'stageCleared', 'reelSpun']);
  assert.equal(r.events[1].last, true);
});

// ---- 持ち手数（企画書6節、docs/api.md 4節） ----

test('持ち手数：1手で1減り、れんぞくが5の倍数なら続けて1戻る', () => {
  let s = fixed('normal', { movesLeft: 50 });
  let left = 50;
  let big = 0;
  while (findMove(s, true) && E.view(s).blocksLeft > 1) {
    const r = step(s, findMove(s, true));
    const changed = plain(r.events).filter((e) => e.type === 'movesChanged');
    const n = r.events[1].n;
    const want = [{ type: 'movesChanged', left: left - 1, delta: -1, reason: 'move' }];
    if (n % 5 === 0) want.push({ type: 'movesChanged', left, delta: 1, reason: 'streak' });
    if (n % 5 === 0) big += 1;
    else left -= 1;
    assert.deepEqual(changed, want, `${n}`);
    assert.equal(E.view(r.state).moves.left, left);
    s = r.state;
  }
  assert.ok(big > 0);
});

test('最後の1手でも、5の倍数で1戻れば止まらない', () => {
  const s = patch(outTimes(fixed('normal', { stage: 2, boards: [null, 'n007'] }), 4).state, { movesLeft: 1 });
  const r = step(s, findMove(s, true));
  assert.equal(r.events[1].n, 5);
  assert.deepEqual([E.view(r.state).phase, E.view(r.state).moves.left], ['play', 1]);
});

test('H-005：3手より少なく消し切って next すると3手になり、足したときだけ movesChanged(refill) が出る', async () => {
  const LOT = 90;
  const boards = ['n007']; // 12個。最後の1個で手数が戻らない盤
  const spent = LOT - E.view((await solveStage(fixed('normal', { boards, movesLeft: LOT }))).state).moves.left;
  for (const [rest, after] of [[4, 4], [3, 3], [2, 3], [1, 3], [0, 3]]) {
    const { state, events } = await solveStage(fixed('normal', { boards, movesLeft: spent + rest }));
    assert.deepEqual([E.view(state).phase, E.view(state).moves.left], ['clear', rest], '最後の1手で消し切ったら clear');
    assert.ok(!types(events).includes('stuck'));
    const r = step(state, { type: 'next' });
    const refill = after > rest ? [{ type: 'movesChanged', left: 3, delta: 3 - rest, reason: 'refill' }] : [];
    assert.deepEqual(plain(r.events), [{ type: 'stageStarted', stage: 2, stages: 8 }, ...refill]);
    assert.deepEqual([E.view(r.state).phase, E.view(r.state).moves.left], ['play', after]);
  }
  // 始めた面には当てない
  assert.equal(E.view(fixed('normal', { movesLeft: 1 })).moves.left, 1);
});

test('stuck：手数が0で残りがあれば必ず止まる（アイテムがなくても）。できるのはアイテム・もどす・おわるだけ', () => {
  for (const [items, keys] of [[{}, []], [{ hammer: 2, rocket: 1 }, ['hammer', 'rocket']]]) {
    const s = fixed('normal', { movesLeft: 1, items });
    const r = step(s, findMove(s, false));
    assert.deepEqual(plain(r.events).slice(1), [{ type: 'movesChanged', left: 0, delta: -1, reason: 'move' }, { type: 'stuck', items: keys }]);
    const v = E.view(r.state);
    assert.deepEqual([v.phase, v.moves.left, v.canUndo, v.result], ['stuck', 0, true, null]);
    assert.deepEqual(plain(v.items).map((i) => [i.usable, i.addMoves]), ['hammer', 'bomb', 'rocket'].map((key) => [keys.includes(key), 3]));
    assert.deepEqual(plain(E.actions(r.state)), [...keys.map((item) => ({ type: 'item', item })), { type: 'undo' }, { type: 'giveUp' }]);
    rejected(r.state, findMove(r.state, true), 'phase');
    rejected(r.state, { type: 'next' }, 'phase');
  }
  // 出して0になったときも同じ
  const s = fixed('normal', { movesLeft: 1 });
  assert.deepEqual(types(step(s, findMove(s, true)).events), ['blockMoved', 'blockOut', 'movesChanged', 'stuck']);
});

test('stuck のアイテム：3手増えて play に戻る。noTarget では何も変わらない。play で使ったときは増えない', () => {
  const s0 = fixed('normal', { movesLeft: 1, items: { hammer: 1, bomb: 1, rocket: 1 } });
  const s = step(s0, findMove(s0, false)).state;
  rejected(s, { type: 'item', item: 'bomb', x: 99, y: 0 }, 'noTarget');
  rejected(s, { type: 'item', item: 'rocket', x: 0, y: 0 }, 'noTarget');
  const { x, y } = E.view(s).board.blocks[0];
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
  assert.deepEqual(types(r.events), ['itemUsed', 'blockBroken', 'movesChanged', 'stageCleared', 'reelSpun']);
  assert.deepEqual([E.view(r.state).phase, E.view(r.state).moves.left], ['clear', 3]);
  assert.deepEqual(types(step(r.state, { type: 'next' }).events), ['stageStarted']);
});

test('おわる：play からは giveUp、stuck からは noMoves。両方のモードで result に着く', () => {
  for (const mode of ['normal', 'dopa']) {
    const s = outTimes(fixed(mode, { stage: 2 }), 2).state;
    const v = plain(E.view(s));
    const r = step(s, { type: 'giveUp' });
    assert.deepEqual(plain(r.events), [{ type: 'runEnded', cleared: false, stage: 2, shards: v.shards.stage, reason: 'giveUp' }]);
    assert.ok(v.shards.stage >= 2);
    assert.deepEqual(plain(E.view(r.state).result), {
      cleared: false, reason: 'giveUp', stage: 2, stages: mode === 'normal' ? 8 : 5, blocksLeft: v.blocksLeft, bestStreak: 2,
      movesUsed: 2, shards: v.shards.stage,
    });
    assert.deepEqual([E.view(r.state).canUndo, plain(E.actions(r.state))], [false, []]);
  }
  const s = fixed('normal', { movesLeft: 1 });
  const r = step(step(s, findMove(s, true)).state, { type: 'giveUp' });
  assert.deepEqual([r.events[0].reason, r.events[0].cleared, E.view(r.state).result.reason], ['noMoves', false, 'noMoves']);
});

// ---- 取り消し（企画書6節、docs/api.md 5節） ----

test('もどす：盤・手数・つかった手数・かけら・れんぞくの3つの数が、1手前と全部同じ。続けて2回は noUndo', () => {
  const look = (state) => {
    const { canUndo, ...rest } = plain(E.view(state));
    return rest;
  };
  const cases = [
    ['置く', 0, false, 1], ['出す', 0, true, 1], ['れんぞくを切る', 3, false, 1], ['続けて出す', 2, true, 1], ['5の倍数で戻った手', 4, true, 0],
  ];
  for (const [why, outs, exit, delta] of cases) {
    const before = outTimes(fixed('normal', { boards: ['n007'], movesLeft: 20 }), outs).state;
    const after = step(before, findMove(before, exit)).state;
    assert.equal(E.view(after).canUndo, true);
    const r = step(after, { type: 'undo' });
    assert.deepEqual(look(r.state), look(before), why);
    const { left } = E.view(before).moves;
    const changed = delta ? [{ type: 'movesChanged', left, delta, reason: 'undo' }] : [];
    assert.deepEqual(plain(r.events), [{ type: 'undone' }, ...changed], why);
    assert.equal(E.view(r.state).canUndo, false);
    rejected(r.state, { type: 'undo' }, 'noUndo');
    assert.equal(E.view(step(r.state, findMove(r.state, exit)).state).canUndo, true, '次の手を指せば、また使える');
  }
});

test('もどす：0手になった最後の1手も戻せる。アイテムのあと・次の面・ドパモードでは使えない', async () => {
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

// ---- ドパリール（企画書5節） ----

// 残り1個の面を、リールに渡る乱数・面のれんぞくの最高・アイテムの数を決めて、消し切る
function reelMaker(mode) {
  const ready = plain(smash(fixed(mode, { items: { hammer: 99 } }), 1));
  const [b] = ready.board.blocks;
  return ({ rng, stage, items }) => {
    const state = { ...ready, rng, streak: { now: 0, best: stage, stage }, items: { bomb: 0, rocket: 0, ...items } };
    const r = E.apply(state, { type: 'item', item: 'hammer', x: b.x, y: b.y });
    return { reel: r.events[r.events.length - 1], state: r.state };
  };
}

const PERCENT = { x1: [50, 35, 15], x2: [30, 33, 35], x3: [10, 15, 23], x5: [3, 6, 12], x10: [1, 2, 5], item: [6, 9, 10] };
const TIMES = { x1: 1, x2: 2, x3: 3, x5: 5, x10: 10, item: 1 };

test('ドパリール：2万回引いて、企画書5節の表から±1ポイント。アイテムの種類は同じ確率', () => {
  const spin = reelMaker('normal');
  [0, 10, 20].forEach((stage, band) => {
    const got = {};
    const kinds = {};
    let rng = 12345 + band;
    for (let i = 0; i < 20000; i += 1) {
      const { reel, state } = spin({ rng, stage, items: { hammer: 1 } });
      got[reel.symbol] = (got[reel.symbol] || 0) + 1;
      if (reel.item) kinds[reel.item] = (kinds[reel.item] || 0) + 1;
      rng = state.rng;
    }
    for (const [key, row] of Object.entries(PERCENT)) {
      const share = got[key] / 200;
      assert.ok(Math.abs(share - row[band]) <= 1, `${band + 1}段め ${key}：${share}%`);
    }
    for (const key of ['hammer', 'bomb', 'rocket']) assert.ok(Math.abs(kinds[key] / got.item - 1 / 3) < 0.05, `${key} ${kinds[key]}/${got.item}`);
  });
});

test('ドパリール：段は streak.stage で決まり、9個までと10個、19個と20個で変わる（同じ乱数で比べる）', () => {
  const spin = reelMaker('normal');
  const symbols = (stage) => Array.from({ length: 400 }, (_, i) => spin({ rng: i * 7919, stage, items: { hammer: 1 } }).reel.symbol).join();
  const [low, mid, high] = [0, 10, 20].map(symbols);
  assert.equal(symbols(9), low);
  assert.equal(symbols(19), mid);
  assert.equal(symbols(90), high);
  assert.ok(low !== mid && mid !== high && low !== high);
});

test('ドパリール：目の倍率、当たったアイテムの増え方。3つ持っているときとドパモードは ×3 だけを知らせ、種類を引かない', () => {
  const seen = { item: 0, full: 0, dopa: 0 };
  const normal = reelMaker('normal');
  const dopa = reelMaker('dopa');
  const next = (rng) => {
    const r = Dopa.rng.create(rng);
    r.next();
    return r.save();
  };
  for (let i = 0; i < 1500; i += 1) {
    const rng = i * 104729;
    // ハンマーを1つ使って消すので、リールのときに持っているのは2つと3つ
    const some = normal({ rng, stage: 0, items: { hammer: 2, bomb: 1 } });
    const full = normal({ rng, stage: 0, items: { hammer: 2, bomb: 1, rocket: 1 } });
    const free = dopa({ rng, stage: 0, items: { hammer: 0 } });
    const held = (r) => plain(r.state.items);
    for (const { reel, state } of [some, full, free]) {
      const { type, ...shown } = plain(reel);
      assert.equal(type, 'reelSpun');
      assert.deepEqual(shown, plain(E.view(state).clear.reel));
      assert.equal(reel.multiplier, TIMES[reel.symbol]);
      assert.equal(reel.shards, E.view(state).clear.shards * reel.multiplier);
      assert.equal(reel.item !== null, reel.symbol === 'item');
    }
    assert.deepEqual(held(full), { hammer: 1, bomb: 1, rocket: 1 }, '3つを超えない');
    if (some.reel.symbol === 'item') {
      seen.item += 1;
      const want = { hammer: 1, bomb: 1, rocket: 0 };
      want[some.reel.item] += 1;
      assert.deepEqual(held(some), want);
      assert.deepEqual([full.reel.symbol, full.reel.item, free.reel.symbol, free.reel.item], ['x3', null, 'x3', null]);
      assert.equal(some.state.rng, next(next(rng)), '目 → 種類の2回');
    } else {
      assert.deepEqual([held(some), full.reel.symbol, free.reel.symbol], [{ hammer: 1, bomb: 1, rocket: 0 }, some.reel.symbol, some.reel.symbol]);
      assert.equal(some.state.rng, next(rng));
    }
    assert.deepEqual([full.state.rng, free.state.rng], [next(rng), next(rng)], '置き換えたときは、種類を引かない');
  }
  assert.ok(seen.item > 40, JSON.stringify(seen));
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
  assert.deepEqual(shards, { stage: total, run: total * TIMES[clear.reel.symbol] });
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
    'blocksLeft', 'board', 'canUndo', 'clear', 'items', 'mode', 'modeLabel', 'moves',
    'phase', 'result', 'shards', 'stage', 'stages', 'streak', 'version',
  ]);
  assert.equal(v.version, Dopa.config.version);
  assert.equal(v.modeLabel, '通常');
  assert.equal(v.blocksLeft, v.board.blocks.length);
  assert.deepEqual([v.moves, v.canUndo, v.streak, v.shards, v.clear, v.result], [
    { used: 0, left: v.moves.left }, false, { now: 0, best: 0, stage: 0 }, { stage: 0, run: 0 }, null, null,
  ]);
  assert.deepEqual(v.items, [
    { key: 'hammer', label: 'ハンマー', left: 1, infinite: false, usable: true, addMoves: 0 },
    { key: 'bomb', label: 'バクダン', left: 0, infinite: false, usable: false, addMoves: 0 },
    { key: 'rocket', label: 'ロケット', left: 0, infinite: false, usable: false, addMoves: 0 },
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
