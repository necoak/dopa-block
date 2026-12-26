'use strict';
// 長い通しプレイ（持ち主：qa）。ふだんの `node --test tests/` には入らない（tests/index.js は *.test.js だけを拾う）。
//
//   node tools/gate.mjs --long        ゲートの表に「長い通し」の行を足して回す（T-206。M2 以降の区切りと、規則・盤を変えたとき）
//   node --test tests/flow/long.js    これだけを回す
//
// 中身（期待値は企画書3〜7節・10節）
//   1. でたらめな操作で、通常6,000回とドパモード4,000回（ドパモードは、結果のあとの「着いた面を選んで遊び直す」も混ぜる）。
//      面の盤は、回ごとに材料の盤300から引き直す（./deal.js。T-505）。面の終わりごとに★とスコアを残して、別に数えた値と合わせる。
//      手数・連発・評価・スコア・かけら・盤の形・「動かしていないブロックが消えない」は ./game.js が毎回確かめる。
//      あわせて、面の終わり・打ち切りのたびに残った盤が解けること（詰みがない）、途中で保存して読み直しても続くこと、模型のかけら
//   2. 材料の300盤の全部（ゲームに入る20盤はその一部）を、実装（Dopa.board と tools/boards.mjs）を使わない数え方（./grid.js）で数え直す
//   3. 通常の面の条件ごとに3盤ずつと、ドパモードの5盤を、道具を使わず Dopa.board だけで数え直す

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPoolEngine } = require('../helpers/engine.js');
const G = require('./grid.js');
const { solve, outAll } = require('./solver.js');

const Dopa = loadPoolEngine();
const B = Dopa.board;
const E = Dopa.engine;
const S = Dopa.save;
const P = Dopa.progress;
const boards = structuredClone(Dopa.boards);
const { plain, game, anyAction, anyOut, checkDone, answerOf, follower } = require('./game.js')(Dopa);
const deal = require('./deal.js')(Dopa);
const D = require('./design.js');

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

// 1回を遊ぶ。next(view) が次の操作を返す。途中で、詰みがないことと、保存して読み直せることを見る。
// onClear は面を消し切るたび、onResult は結果に着くたびに呼ぶ。遊び直す回数（rounds）だけ、着いた面を選んで始め直す
function run(state, name, tally, rng, next, cap, { rounds = 0, onClear = () => {}, onResult = () => {} } = {}) {
  const g = game(state, name, tally);
  let puts = []; // いまの面の置き直し（元のマス）
  let lastPut = false;
  let beforeItem = false; // アイテムを使う前の lastPut（「ここまで！」からもどすと、その前の1手がまた戻せる。D-053）
  let itemLast = false;
  let ops = 0;
  let from = 1; // いまの回を始めた面（遊び直しで変わる）
  for (let round = 0; ; round += 1) {
    const limit = ops + cap;
    while (g.view.phase !== 'result' && ops < limit) {
      ops += 1;
      const action = next(g.view, g);
      const block = action.type === 'move' ? g.view.board.blocks.find((k) => k.id === action.id) : null;
      const wasStuck = g.view.phase === 'stuck' || g.view.phase === 'over';
      const types = g.act(action);
      if (types.includes('stageCleared')) onClear(g);
      if (types[0] === 'blockMoved' && action.type === 'move') {
        lastPut = !types.includes('blockOut');
        if (lastPut) puts.push({ id: block.id, x: block.x, y: block.y });
      } else if (types[0] === 'undone') {
        if (itemLast) lastPut = beforeItem; // アイテムを戻しただけ。ブロックの置き直しは戻っていない
        else {
          if (lastPut) puts.pop();
          lastPut = false;
        }
      } else if (types[0] === 'itemUsed') {
        beforeItem = lastPut;
        lastPut = false;
      } else if (types[0] === 'stageStarted') puts = [];
      if (types[0] === 'blockMoved' || types[0] === 'undone' || types[0] === 'stageStarted') itemLast = false;
      else if (types[0] === 'itemUsed') itemLast = true;
      const halted = g.view.phase === 'stuck' || g.view.phase === 'over'; // 「もう消し切れない」盤も、手数を別にすれば解ける
      if ((halted && !wasStuck) || rng.int(100) === 0) {
        if (g.view.phase === 'play' || halted) {
          assertSolvable(g.state, puts, `${name} ${ops}番め`);
          tally.solvable = (tally.solvable || 0) + 1;
        }
      }
      if (rng.int(40) === 0) {
        const { mode } = g.view;
        const read = S.parse(S.serialize({ ...S.empty(), runs: { normal: null, dopa: null, [mode]: g.state }, mode }));
        assert.ok(!read.broken && read.data.runs[mode], `${name} ${ops}番め：途中の回が保存できない（${g.view.phase}）`);
        g.reload(read.data.runs[mode]);
        tally.reload = (tally.reload || 0) + 1;
      }
    }
    // まだ途中なら、面の終わりは次へ進み、おわる
    if (g.view.phase === 'clear') g.act({ type: 'next' });
    if (g.view.phase !== 'result') g.act({ type: 'giveUp' });
    assert.equal(g.view.phase, 'result', `${name}：終わらない（残り ${g.view.blocksLeft}）`);
    onResult(g, from);
    if (round >= rounds) return g;
    from = 1 + rng.int(g.view.stage);
    g.again(from, rng.int(1000000));
    puts = [];
    lastPut = false;
  }
}

// 積み上がり。面の終わりごとに★とスコアを残し、結果で足す。最高のスコアと★は、このファイルでも別に数える
// （docs/stage-plan.md 4節：面ごとに、いちばんよかった★とスコア。モードは混ざらない）
function bankBook() {
  const zero = () => Array(10).fill(0);
  const best = { normal: { score: zero(), stars: zero() }, dopa: { score: zero(), stars: zero() } };
  let progress = S.empty().progress;
  const table = () => ({
    stars: { normal: [best.normal.stars], dopa: [best.dopa.stars] },
    scores: { normal: [best.normal.score], dopa: [best.dopa.score] },
  });
  return {
    get progress() {
      return progress;
    },
    clear(state, label) {
      const { mode, stage, clear } = E.view(state);
      const { stars, crown } = D.STARS[clear.grade];
      best[mode].score[stage - 1] = Math.max(best[mode].score[stage - 1], clear.score);
      best[mode].stars[stage - 1] = Math.max(best[mode].stars[stage - 1], crown ? stars + 1 : stars);
      progress = P.addStars(progress, state).progress;
      assert.deepEqual(plain({ stars: progress.stars, scores: progress.scores }), table(), `${label}：★とスコア`);
    },
    result(state, label) {
      const { result, mode } = E.view(state);
      const r = P.addRun(progress, state);
      assert.equal(r.progress.shards, progress.shards + result.shards, `${label}：かけら`);
      assert.deepEqual(plain({ stars: r.progress.stars, scores: r.progress.scores }), table(), `${label}：結果で★とスコアが変わった`);
      const sum = (list) => list.reduce((a, b) => a + b, 0);
      assert.deepEqual(plain(P.view(r.progress).scores), { normal: sum(best.normal.score), dopa: sum(best.dopa.score) }, `${label}：最高のスコア`);
      // ドパモードは、ほかの記録を変えない
      if (mode === 'dopa') assert.deepEqual(plain(r.progress.records), plain(progress.records), `${label}：ドパモードの記録`);
      const read = S.parse(S.serialize({ ...S.empty(), progress: r.progress }));
      assert.deepEqual(plain(read.data.progress), plain(r.progress), `${label}：記録の保存`);
      progress = r.progress;
    },
  };
}

test('ドパモード4,000回：タップだけ1,000回と、引く・アイテム・おわるを混ぜた3,000回。結果のあと0〜3回やり直す。必ず result に着き、数が合う', (t) => {
  const rng = Dopa.rng.create('long-dopa');
  const tally = {};
  const ends = { allClear: 0, giveUp: 0 };
  const book = bankBook();
  let gained = 0; // 結果に着くたびの、かけらの合計
  for (let n = 0; n < 4000; n += 1) {
    const taps = n < 1000;
    const quits = !taps && n % 4 === 0;
    deal.use(`long dopa ${n}`);
    const state = E.create({ seed: 100000 + n, mode: 'dopa' });
    const next = taps
      ? (v) => (v.phase === 'clear' ? { type: 'next' } : { type: 'tap', id: rng.pick(v.board.blocks).id })
      : (v) => anyAction(rng, v, [25, 55, 11, 0, quits ? 20 : 0]);
    run(state, `dopa#${n}`, tally, rng, next, 6000, {
      rounds: n % 4,
      onClear: (g) => book.clear(g.state, `dopa#${n}`),
      onResult: (g, from) => {
        ends[g.state.reason] += 1;
        if (!quits) checkDone(g, `dopa#${n}`, 10, from); // 評価は、始めた面からの分だけ
        gained += g.view.result.shards;
        book.result(g.state, `dopa#${n}`);
      },
    });
  }
  assert.equal(book.progress.shards, gained);
  t.diagnostic(`ドパモード ${4000}回（面を選んだ遊び直し ${tally.again}回）：終わり方 ${JSON.stringify(ends)}、かけらの合計 ${book.progress.shards}、数えたもの ${JSON.stringify(tally)}`);
  assert.ok(ends.allClear >= 3000 && ends.giveUp > 100 && tally.reload > 1000 && tally.solvable > 1000 && tally.tapBlocked > 10000, JSON.stringify({ ends, tally }));
  assert.ok(tally.again > 5000 && tally.replayRefused > 500 && tally['grade:best'] > 1000 && tally['grade:great'] > 500 && tally['grade:good'] > 500 && tally['grade:plain'] > 20 && !tally['grade:close'], JSON.stringify(tally));
});

test('通常6,000回：引く・タップ・3つのアイテム・もどす・おわる・次へ。どれも数が合い、詰まず、必ず result に着ける', (t) => {
  const rng = Dopa.rng.create('long-normal');
  const tally = {};
  const ends = { allClear: 0, giveUp: 0, noMoves: 0, hopeless: 0 };
  const book = bankBook();
  for (let n = 0; n < 6000; n += 1) {
    const kind = n % 6;
    const from = kind === 0 || kind === 4 ? undefined
      : kind === 1 ? { movesLeft: 1 + rng.int(12), items: { hammer: 1, bomb: 1, rocket: 1 } }
      : kind === 2 ? { items: { hammer: 40, bomb: 40, rocket: 40 } } // 10面まで行き切る
      : kind === 3 ? { stage: 1 + rng.int(10), movesLeft: 1 + rng.int(40), items: { hammer: 1 } } // 出せるものを先に出す
      : { stage: 1 + rng.int(10), movesLeft: 10 + rng.int(20), items: { hammer: 1, bomb: 1 } }; // 解き方をなぞって、手数がぎりぎり
    // 20回に1回は、積み上がりに応じた始めのアイテムを選んで始める
    const startItems = kind === 0 && n % 20 === 0 ? Array.from({ length: P.startItems(book.progress).count }, () => rng.pick(P.startItems(book.progress).choices)) : undefined;
    deal.use(`long normal ${n}`);
    const state = E.create({ seed: n, mode: 'normal', from, progress: book.progress, startItems });
    if (startItems) for (const item of E.view(state).items) assert.equal(item.left, startItems.filter((k) => k === item.key).length, `normal#${n}：始めのアイテム`);
    const rate = kind === 2 ? [40, 0, 45, 6, 0] : [66, 2, 8, 16, kind === 0 ? 2 : 8];
    const follow = kind >= 4 ? follower(rng, kind === 4 ? (n % 12 === 4 ? 0 : 6) : 3, [60, 2, 20, 16, 0]) : null;
    const next = follow
      ? (v, g) => follow(g)
      : (v) => (kind === 3 && v.phase === 'play' && rng.int(100) < 75 && anyOut(rng, v.board)) || anyAction(rng, v, rate);
    run(state, `normal#${n}`, tally, rng, next, 900, {
      onClear: (g) => book.clear(g.state, `normal#${n}`),
      onResult: (g) => {
        ends[g.state.reason] += 1;
        book.result(g.state, `normal#${n}`);
        g.act({ type: 'replay', stage: 1 }); // T-505 で消した操作は、結果でも断られる
      },
    });
  }
  t.diagnostic(`通常 6,000回：終わり方 ${JSON.stringify(ends)}、かけらの合計 ${book.progress.shards}、記録 ${JSON.stringify(plain(book.progress.records))}、数えたもの ${JSON.stringify(tally)}`);
  // 「もう消し切れない」ところで おわる と、終わり方は 'hopeless' になる（前は 'giveUp' に数えていた。D-047）。だから「自分で終わる」は2つの合計
  assert.ok(ends.allClear > 1000 && ends.giveUp + ends.hopeless > 1500 && ends.giveUp > 500 && ends.noMoves > 500 && ends.hopeless > 300, JSON.stringify(ends));
  assert.ok(tally.over > 1000 && tally.overChecked > tally.over * 0.9 && tally.overUndone > 200 && tally.low1 > 500 && tally.low2 > 500, JSON.stringify(tally));
  assert.ok(tally.itemUndone > 100 && tally.itemUndoneToStuck > 10, JSON.stringify(tally)); // アイテムの「ここまで！」からもどす（D-053）
  assert.ok(tally.undone > 5000 && tally.rescue > 500 && tally.savedClear > 50 && tally.prize > 100 && tally.reload > 3000 && tally.solvable > 2000, JSON.stringify(tally));
  for (const { key } of D.GRADES) assert.ok(tally[`grade:${key}`] > 100, `評価 ${key}：${JSON.stringify(tally)}`);
  for (const item of ['hammer', 'bomb', 'rocket']) assert.ok(tally[`prize:${item}`] > 20, JSON.stringify(tally));
});

test('材料の300盤の全部を、実装を使わない数え方で数え直す（解ける・下ごしらえの最少の数・par・盤の条件）', (t) => {
  assert.deepEqual([boards.normal.length, boards.dopa.length], [200, 100]);
  let seed = 7;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let minShare = 1;
  let orders = 0;
  // boards.islands は盤の一覧ではなく、面ごとの盤の id（D-061、docs/api.md 11.2節）。盤を持つのは normal と dopa
  assert.deepEqual(Object.keys(boards).sort(), ['dopa', 'islands', 'normal']);
  for (const mode of ['normal', 'dopa']) {
    const list = boards[mode];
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
  // [横, 縦, 色の数, 下ごしらえの最少の数の幅]。前の8面の8つの形（材料の盤の分け方）。島1の10面の条件は、どれもこの中に入る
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
