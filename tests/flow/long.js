'use strict';
// 長い通しプレイ（持ち主：qa）。ふだんの `node --test tests/` には入らない（tests/index.js は *.test.js だけを拾う）。
//
//   node tools/gate.mjs --long        ゲートの表に「1万回の通し」の行を足して回す（T-206。M2 以降の区切りと、規則・盤を変えたとき）
//   node --test tests/flow/long.js    これだけを回す
//
// 中身（期待値は企画書3〜7節・10節）
//   1. でたらめな操作で、通常6,000回とドパモード4,000回。数・盤の形・「動かしていないブロックが消えない」は ./game.js が毎回確かめる。
//      あわせて、面の終わり・打ち切りのたびに残った盤が解けること（詰みがない）、途中で保存して読み直しても続くこと、模型のかけら
//   2. 入っている300盤の全部を、実装（Dopa.board と tools/boards.mjs）を使わない数え方（./grid.js）で数え直す
//   3. 通常の面ごとに3盤ずつと、ドパモードの5盤を、道具を使わず Dopa.board だけで数え直す

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine } = require('../helpers/engine.js');
const G = require('./grid.js');
const { solve, outAll } = require('./solver.js');

const Dopa = loadEngine();
const B = Dopa.board;
const E = Dopa.engine;
const S = Dopa.save;
const P = Dopa.progress;
const boards = structuredClone(Dopa.boards);
const { plain, game, anyAction, anyOut, checkDone } = require('./game.js')(Dopa);

// ---- 始めの盤の解き方（実装と関係のない数え方）。盤ごとに1回だけ解く ----
const solved = new Map();
function answerOf(data) {
  if (!solved.has(data.id)) {
    const found = G.solve(G.load(data));
    assert.ok(found, `${data.id}：解けない`);
    solved.set(data.id, found);
  }
  return solved.get(data.id);
}
const dataOf = (mode, id) => boards[mode].find((d) => d.id === id);

// 面の始めからの置き直しを逆にたどって始めのマスへ戻し、始めの盤の解き方を指せば、残りが全部出る（詰みがない）
function assertSolvable(state, puts, label) {
  const plan = state.boards[state.stage - 1];
  const data = dataOf(state.mode, plan.id);
  let now = state.board;
  const go = (id, x, y, what) => {
    const k = now.blocks.find((b) => b.id === id);
    if (!k || (k.x === x && k.y === y && !B.exitFrom(now, id))) return;
    const r = B.move(now, id, { x, y });
    assert.ok(!r.error, `${label}：${what}が指せない（${plan.id} ブロック${id} → ${x},${y}、${r.error}）`);
    now = r.board;
  };
  for (let i = puts.length - 1; i >= 0; i -= 1) go(puts[i].id, puts[i].x, puts[i].y, '戻す手');
  for (const [id, x, y] of answerOf(data).moves) go(id, plan.flip ? data.w - x - data.blocks[id][3] : x, y, '解き方の手');
  assert.equal(now.blocks.length, 0, `${label}：残った盤が解けない（${plan.id}、残り ${now.blocks.length}）`);
}

// 1回を遊ぶ。next(view) が次の操作を返す。途中で、詰みがないことと、保存して読み直せることを見る
function run(state, name, tally, rng, next, cap) {
  const g = game(state, name, tally);
  let puts = []; // いまの面の置き直し（元のマス）
  let lastPut = false;
  let ops = 0;
  while (g.view.phase !== 'result' && ops < cap) {
    ops += 1;
    const action = next(g.view);
    const block = action.type === 'move' ? g.view.board.blocks.find((k) => k.id === action.id) : null;
    const wasStuck = g.view.phase === 'stuck';
    const types = g.act(action);
    if (types[0] === 'blockMoved' && action.type === 'move') {
      lastPut = !types.includes('blockOut');
      if (lastPut) puts.push({ id: block.id, x: block.x, y: block.y });
    } else if (types[0] === 'undone') {
      if (lastPut) puts.pop();
      lastPut = false;
    } else if (types[0] === 'itemUsed') lastPut = false;
    else if (types[0] === 'stageStarted') puts = [];
    if ((g.view.phase === 'stuck' && !wasStuck) || rng.int(100) === 0) {
      if (g.view.phase === 'play' || g.view.phase === 'stuck') {
        assertSolvable(g.state, puts, `${name} ${ops}番め`);
        tally.solvable = (tally.solvable || 0) + 1;
      }
    }
    if (rng.int(40) === 0) {
      const read = S.parse(S.serialize({ ...S.empty(), run: g.state }));
      assert.ok(!read.broken && read.data.run, `${name} ${ops}番め：途中の回が保存できない（${g.view.phase}）`);
      g.reload(read.data.run);
      tally.reload = (tally.reload || 0) + 1;
    }
  }
  return { g, puts };
}

// 結果に着いた回を、積み上がりに足す
function bank(progress, state, label) {
  const { result, mode } = E.view(state);
  const r = P.addRun(progress, state);
  assert.equal(r.progress.shards, progress.shards + result.shards, `${label}：かけら`);
  if (mode === 'dopa') assert.deepEqual(plain(r.progress.records), plain(progress.records), `${label}：ドパモードは記録を変えない`);
  const read = S.parse(S.serialize({ ...S.empty(), progress: r.progress }));
  assert.deepEqual(plain(read.data.progress), plain(r.progress), `${label}：記録の保存`);
  return r.progress;
}

test('ドパモード4,000回：タップだけ1,000回と、引く・アイテム・おわるを混ぜた3,000回。必ず result に着き、数が合う', (t) => {
  const rng = Dopa.rng.create('long-dopa');
  const tally = {};
  const ends = { allClear: 0, giveUp: 0 };
  let progress = S.empty().progress;
  for (let n = 0; n < 4000; n += 1) {
    const taps = n < 1000;
    const quits = !taps && n % 4 === 0;
    const state = E.create({ seed: 100000 + n, mode: 'dopa' });
    const next = taps
      ? (v) => (v.phase === 'clear' ? { type: 'next' } : { type: 'tap', id: rng.pick(v.board.blocks).id })
      : (v) => anyAction(rng, v, [25, 55, 11, 0, quits ? 20 : 0]);
    const { g } = run(state, `dopa#${n}`, tally, rng, next, 3000);
    assert.equal(g.view.phase, 'result', `dopa#${n}：終わらない（残り ${g.view.blocksLeft}）`);
    ends[g.state.reason] += 1;
    if (!quits) checkDone(g, `dopa#${n}`, 5);
    progress = bank(progress, g.state, `dopa#${n}`);
  }
  t.diagnostic(`ドパモード ${4000}回：終わり方 ${JSON.stringify(ends)}、かけらの合計 ${progress.shards}、数えたもの ${JSON.stringify(tally)}`);
  assert.ok(ends.allClear >= 3000 && ends.giveUp > 100 && tally.reload > 1000 && tally.solvable > 1000 && tally.tapBlocked > 10000, JSON.stringify({ ends, tally }));
});

test('通常6,000回：引く・タップ・3つのアイテム・もどす・おわる・次へ。どれも数が合い、詰まず、必ず result に着ける', (t) => {
  const rng = Dopa.rng.create('long-normal');
  const tally = {};
  const ends = { allClear: 0, giveUp: 0, noMoves: 0 };
  let progress = S.empty().progress;
  for (let n = 0; n < 6000; n += 1) {
    const kind = n % 4;
    const from = kind === 0 ? undefined
      : kind === 1 ? { movesLeft: 1 + rng.int(12), items: { hammer: 1, bomb: 1, rocket: 1 } }
      : kind === 2 ? { items: { hammer: 40, bomb: 40, rocket: 40 } } // 8面まで行き切る
      : { stage: 1 + rng.int(8), movesLeft: 1 + rng.int(120), items: { hammer: 1 } }; // 出せるものを先に出す
    // 5回に1回は、積み上がりに応じた始めのアイテムを選んで始める
    const startItems = kind === 0 && n % 20 === 0 ? Array.from({ length: P.startItems(progress).count }, () => rng.pick(P.startItems(progress).choices)) : undefined;
    const state = E.create({ seed: n, mode: 'normal', from, progress, startItems });
    if (startItems) for (const item of E.view(state).items) assert.equal(item.left, startItems.filter((k) => k === item.key).length, `normal#${n}：始めのアイテム`);
    const rate = kind === 2 ? [40, 0, 45, 6, 0] : [66, 2, 8, 16, kind === 0 ? 2 : 8];
    const next = (v) => (kind === 3 && v.phase === 'play' && rng.int(100) < 75 && anyOut(rng, v.board)) || anyAction(rng, v, rate);
    const { g } = run(state, `normal#${n}`, tally, rng, next, 700);
    // まだ途中なら、面の終わりは次へ進み、おわる
    if (g.view.phase === 'clear') g.act({ type: 'next' });
    if (g.view.phase !== 'result') g.act({ type: 'giveUp' });
    assert.equal(g.view.phase, 'result', `normal#${n}`);
    ends[g.state.reason] += 1;
    progress = bank(progress, g.state, `normal#${n}`);
  }
  t.diagnostic(`通常 6,000回：終わり方 ${JSON.stringify(ends)}、かけらの合計 ${progress.shards}、記録 ${JSON.stringify(plain(progress.records))}、数えたもの ${JSON.stringify(tally)}`);
  assert.ok(ends.allClear > 1000 && ends.giveUp > 2000 && ends.noMoves > 300, JSON.stringify(ends));
  assert.ok(tally.undone > 5000 && tally.rescue > 500 && tally.refill > 20 && tally.prize > 100 && tally.reload > 3000 && tally.solvable > 2000, JSON.stringify(tally));
});

test('300盤の全部を、実装を使わない数え方で数え直す（解ける・下ごしらえの最少の数・par・盤の条件）', (t) => {
  assert.deepEqual([boards.normal.length, boards.dopa.length], [200, 100]);
  let seed = 7;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let minShare = 1;
  let orders = 0;
  for (const [mode, list] of Object.entries(boards)) {
    for (const d of list) {
      const g = G.load(d);
      const found = answerOf(d);
      assert.equal(found.setups, d.setups, `${d.id}：下ごしらえの最少の数`);
      assert.equal(d.par, mode === 'normal' ? d.blocks.length + found.setups : null, `${d.id}：最短手数`);
      const tiny = d.blocks.filter((b) => b[3] === 1 && b[4] === 1).length / d.blocks.length;
      assert.ok(tiny <= 0.4, `${d.id}：1×1 が4割を超える`);
      const open = G.openOf(g, G.startPos(g)).length;
      assert.ok(open >= (mode === 'normal' ? 2 : 4), `${d.id}：始めに出せるのが ${open}個`);
      if (mode !== 'dopa') continue;
      assert.ok(d.blocks.length >= 12, `${d.id}：ブロックが12個未満`);
      const got = G.randomOrders(g, { n: 100, rand });
      assert.equal(got.cleared, 100, `${d.id}：順によって消し切れない`);
      assert.ok(got.manyShare >= 0.8, `${d.id}：出せるのが3個以上の場面が ${got.manyShare}`);
      minShare = Math.min(minShare, got.manyShare);
      orders += got.cleared;
    }
  }
  t.diagnostic(`300盤一致。ドパモードの順の確かめ ${orders}/10000回、3個以上の場面の割合の最小 ${minShare.toFixed(3)}`);
});

test('道具を使わず Dopa.board だけで数え直す：通常の面ごとに3盤の下ごしらえの最少の数と、ドパモードの5盤の条件', () => {
  // [横, 縦, 色の数, 下ごしらえの最少の数の幅]（企画書6節「通常の8面」）
  const FACES = [[5, 6, 3, 1, 1], [5, 6, 4, 2, 2], [6, 7, 3, 3, 3], [6, 7, 4, 4, 4], [5, 6, 3, 0, 0], [6, 7, 4, 3, 3], [6, 7, 4, 4, 4], [6, 8, 4, 4, 5]];
  FACES.forEach(([w, h, colors, lo, hi], i) => {
    const pool = boards.normal.filter((d) => d.w === w && d.h === h && d.exits.length === colors && d.setups >= lo && d.setups <= hi);
    assert.ok(pool.length >= 25, `面${i + 1}の盤が ${pool.length}`);
    for (const d of [pool[1], pool[Math.floor(pool.length / 2)], pool[pool.length - 1]]) {
      assert.equal(solve(B, B.fromData(d), 6).setups, d.setups, `面${i + 1} ${d.id}`);
    }
  });
  for (const d of [1, 30, 50, 70, 99].map((i) => boards.dopa[i])) {
    const start = B.fromData(d);
    assert.equal(outAll(B, start).board.blocks.length, 0, `${d.id}：出すだけで消し切れない`);
    const openIds = (now) => now.blocks.filter((k) => B.reach(now, k.id).some((p) => p.exit)).map((k) => k.id);
    assert.ok(d.blocks.length >= 12 && openIds(start).length >= 4, d.id);
    const rng = Dopa.rng.create('long-orders:' + d.id);
    let scenes = 0;
    let many = 0;
    for (let k = 0; k < 20; k += 1) {
      for (let now = start; now.blocks.length; ) {
        const open = openIds(now);
        assert.ok(open.length > 0, `${d.id}：出せるものがなくなった`);
        scenes += 1;
        if (open.length >= 3) many += 1;
        now = B.tap(now, rng.pick(open)).board;
      }
    }
    assert.ok(many / scenes >= 0.8, `${d.id}：${many / scenes}`);
  }
});
