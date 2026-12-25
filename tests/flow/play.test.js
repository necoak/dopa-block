'use strict';
// 通しプレイの自動テスト（持ち主：qa）。でたらめな操作で多数回遊ばせ、企画書の決まりが崩れないことを確かめる。
// 期待値は企画書 docs/game-design.md の3〜7節から。呼び方は docs/api.md 3〜7節。
//
// - 1つの操作で盤から変わるのは、引いた・タップしたブロック1個か、アイテムで壊したブロックだけ（D-020）
// - れんぞく・持ち手数・つかった手数・かけら・アイテムの数・取り消しの戻り先は、ここで数え直した数と、いつも同じ
// - 回数は、ふだんの `node --test tests/` が30秒に収まる数にしてある（1万回は T-206 で別に回す）
// - ドパモードはタップだけで必ず終わりに着く。通常は、どこで打ち切っても、残った盤が解ける（詰みがない）
//
// 盤の形・当たる範囲・数は、このファイルで数える（実装の数え方を写さない）。解き方は ./solver.js。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine } = require('../helpers/engine.js');
const { solve } = require('./solver.js');

const Dopa = loadEngine();
const B = Dopa.board;
const E = Dopa.engine;

const plain = (v) => structuredClone(v);
const covers = (k, x, y) => x >= k.x && x < k.x + k.w && y >= k.y && y < k.y + k.h;
const same = (a, b) => a.id === b.id && a.color === b.color && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

// 盤が壊れていないこと：はみ出さない、重ならない、id が重ならない
function checkShape(board, label) {
  const cells = new Set();
  const ids = new Set();
  for (const k of board.blocks) {
    if (ids.has(k.id)) assert.fail(`${label}：id ${k.id} が2つ`);
    ids.add(k.id);
    if (!(k.x >= 0 && k.y >= 0 && k.x + k.w <= board.w && k.y + k.h <= board.h)) assert.fail(`${label}：はみ出し ${k.id}`);
    for (let y = k.y; y < k.y + k.h; y += 1) {
      for (let x = k.x; x < k.x + k.w; x += 1) {
        const c = y * board.w + x;
        if (cells.has(c)) assert.fail(`${label}：重なり ${x},${y}`);
        cells.add(c);
      }
    }
  }
}

// 企画書7節の範囲：ハンマーは選んだブロック1個、バクダンは選んだマスを中心に 3×3、ロケットは選んだマスを通る横1列か縦1列
function hit(board, item, x, y, dir) {
  if (x < 0 || y < 0 || x >= board.w || y >= board.h) return [];
  let x0 = x;
  let x1 = x;
  let y0 = y;
  let y1 = y;
  if (item === 'bomb') [x0, x1, y0, y1] = [x - 1, x + 1, y - 1, y + 1];
  else if (item === 'rocket') {
    if (dir === 'row') [x0, x1] = [0, board.w - 1];
    else if (dir === 'col') [y0, y1] = [0, board.h - 1];
    else return [];
  }
  return Array.from(board.blocks)
    .filter((k) => k.x <= x1 && k.x + k.w - 1 >= x0 && k.y <= y1 && k.y + k.h - 1 >= y0)
    .map((k) => k.id);
}

// 盤の前後で、変わってよいブロックだけが変わったか。moved は動かした id（なければ null）、gone は消えた id
function checkOthers(before, after, moved, gone, label) {
  const left = new Map(Array.from(after.blocks, (k) => [k.id, k]));
  const removed = new Set(gone);
  if (left.size !== before.blocks.length - gone.length) assert.fail(`${label}：ブロックの数が合わない`);
  for (const k of before.blocks) {
    if (removed.has(k.id)) {
      if (left.has(k.id)) assert.fail(`${label}：消えたはずの ${k.id} が残っている`);
      continue;
    }
    const now = left.get(k.id);
    if (!now) assert.fail(`${label}：動かしていない ${k.id} が消えた`);
    if (k.id !== moved && !same(k, now)) assert.fail(`${label}：動かしていない ${k.id} が変わった`);
  }
}

const cellsGone = (board, ids) => Array.from(board.blocks).filter((k) => ids.includes(k.id)).reduce((n, k) => n + k.w * k.h, 0);
const blocksKey = (board) => JSON.stringify(plain(board.blocks).sort((a, b) => a.id - b.id));

// 1回の通し。state を持ち、操作のたびに、盤の変わり方と、ここで数え直した数を確かめる
function game(state, name, tally) {
  let s = state;
  let v = E.view(s);
  const dopa = v.mode === 'dopa';
  // このファイルで数える数
  const me = {
    streak: 0,
    best: 0,
    face: 0, // この面のれんぞくの最高
    left: v.moves.left,
    used: 0,
    stageShards: 0,
    run: 0,
    items: Object.fromEntries(v.items.map((i) => [i.key, i.left])),
  };
  let back = null; // 取り消しで戻る先（直前の1手の前）
  let ops = 0;
  checkShape(v.board, name);
  return {
    get view() {
      return v;
    },
    get state() {
      return s;
    },
    act(action) {
      ops += 1;
      const label = `${name} ${ops}番め ${JSON.stringify(action)}`;
      const before = v;
      const r = E.apply(s, action);
      const events = Array.from(r.events);
      const types = events.map((e) => e.type);
      const first = types[0];
      tally[first] = (tally[first] || 0) + 1;
      // 企画書6節・7節：局面ごとにできること
      const allowed = before.phase === 'play' ? (dopa ? ['move', 'tap', 'item', 'giveUp'] : ['move', 'item', 'undo', 'giveUp'])
        : before.phase === 'stuck' ? ['item', 'undo', 'giveUp'] : before.phase === 'clear' ? ['next'] : [];
      if (first === 'rejected' || first === 'tapBlocked') {
        if (r.state !== s) assert.fail(`${label}：断ったのに state が変わった`);
        if (types.length !== 1) assert.fail(`${label}：${types}`);
        if (first === 'rejected' && allowed.includes(action.type) && action.type === 'undo' && back) assert.fail(`${label}：戻せるはずの取り消しを断った`);
        if (first === 'rejected' && action.type === 'giveUp' && allowed.includes('giveUp')) assert.fail(`${label}：おわれない`);
        return types;
      }
      if (!allowed.includes(action.type)) assert.fail(`${label}：${before.phase} では受け付けないはず（${types}）`);
      s = r.state;
      v = E.view(s);
      checkShape(v.board, label);
      const outs = events.filter((e) => e.type === 'blockOut');
      const broken = events.filter((e) => e.type === 'blockBroken').map((e) => e.id);
      const broke = events.find((e) => e.type === 'streakBroken');
      const moved = events.filter((e) => e.type === 'movesChanged').map((e) => [e.reason, e.delta, e.left]);
      const wantMoved = [];
      let ended = false;
      if (action.type === 'move' || action.type === 'tap') {
        if (outs.length > 1 || broken.length) assert.fail(`${label}：1つの操作で消えるのは1個だけ（${types}）`);
        if (outs.length && outs[0].id !== action.id) assert.fail(`${label}：動かしていない ${outs[0].id} が出た`);
        if (action.type === 'tap' && !outs.length) assert.fail(`${label}：タップして出なかったのに tapBlocked でない`);
        checkOthers(before.board, v.board, action.id, outs.map((e) => e.id), label);
        if (action.type === 'move') {
          if (!dopa) back = { board: before.board, streak: me.streak, best: me.best, face: me.face, left: me.left, used: me.used, stageShards: me.stageShards, run: me.run };
          me.used += 1;
        }
        if (outs.length) {
          me.streak += 1;
          me.best = Math.max(me.best, me.streak);
          me.face = Math.max(me.face, me.streak);
          me.stageShards += cellsGone(before.board, [action.id]);
          if (outs[0].n !== me.streak) assert.fail(`${label}：n が ${outs[0].n}（数えると ${me.streak}）`);
          if (outs[0].big !== (me.streak % 5 === 0)) assert.fail(`${label}：big が ${outs[0].big}（${me.streak}）`);
          if (broke) assert.fail(`${label}：出たのに streakBroken`);
          tally.out = (tally.out || 0) + 1;
          if (outs[0].big) tally.big = (tally.big || 0) + 1;
        } else {
          const after = v.board.blocks.find((k) => k.id === action.id);
          assert.deepEqual([after.x, after.y], [action.to.x, action.to.y], `${label}：置いたマスが違う`);
          if (me.streak >= 2) {
            if (!broke || broke.count !== me.streak) assert.fail(`${label}：streakBroken がない（${me.streak}）`);
          } else if (broke) assert.fail(`${label}：${me.streak} で streakBroken`);
          me.streak = 0;
        }
        if (!dopa) {
          me.left -= 1;
          wantMoved.push(['move', -1, me.left]);
          if (outs.length && me.streak % 5 === 0) {
            me.left += 1;
            wantMoved.push(['streak', 1, me.left]);
            tally.refund = (tally.refund || 0) + 1;
          }
        }
      } else if (action.type === 'item') {
        if (outs.length || broke) assert.fail(`${label}：アイテムで ${types}`);
        const want = hit(before.board, action.item, action.x, action.y, action.dir);
        if (!want.length) assert.fail(`${label}：壊れるものがないのに使えた`);
        assert.deepEqual(broken.sort((a, b) => a - b), want.sort((a, b) => a - b), `${label}：壊れたブロック`);
        checkOthers(before.board, v.board, null, broken, label);
        me.stageShards += cellsGone(before.board, want);
        if (!dopa) {
          if (!(me.items[action.item] > 0)) assert.fail(`${label}：持っていないのに使えた`);
          me.items[action.item] -= 1;
          if (before.phase === 'stuck') {
            me.left += 3;
            wantMoved.push(['item', 3, me.left]);
            tally.rescue = (tally.rescue || 0) + 1;
          }
        }
        back = null;
      } else if (action.type === 'undo') {
        if (!back) assert.fail(`${label}：戻せる手がないのに戻った`);
        if (outs.length || broke || first !== 'undone') assert.fail(`${label}：${types}`);
        if (blocksKey(v.board) !== blocksKey(back.board)) assert.fail(`${label}：盤が1手前と違う`);
        if (back.left !== me.left) wantMoved.push(['undo', back.left - me.left, back.left]);
        Object.assign(me, { streak: back.streak, best: back.best, face: back.face, left: back.left, used: back.used, stageShards: back.stageShards, run: back.run });
        back = null;
        tally.undone = (tally.undone || 0) + 1;
      } else if (action.type === 'giveUp') {
        me.run += me.stageShards; // 途中の面の分は等倍
        const end = events[0];
        if (types.join() !== 'runEnded') assert.fail(`${label}：${types}`);
        assert.deepEqual([end.cleared, end.stage, end.shards, end.reason], [false, before.stage, me.run, before.phase === 'stuck' ? 'noMoves' : 'giveUp'], label);
        back = null;
        ended = true;
      } else {
        // next
        if (outs.length || broke) assert.fail(`${label}：next で ${types}`);
        back = null;
        if (before.stage === before.stages) {
          if (types.join() !== 'runEnded') assert.fail(`${label}：${types}`);
          assert.deepEqual([events[0].cleared, events[0].stage, events[0].shards, events[0].reason], [true, before.stages, me.run, 'allClear'], label);
          ended = true;
        } else {
          assert.equal(v.stage, before.stage + 1, label);
          me.face = 0;
          me.stageShards = 0;
          if (!dopa && me.left < 3) {
            wantMoved.push(['refill', 3 - me.left, 3]);
            me.left = 3;
            tally.refill = (tally.refill || 0) + 1;
          }
        }
      }
      assert.deepEqual(moved, wantMoved, `${label}：持ち手数の知らせ`);
      // 面を消し切ったら、かけらに倍率が掛かり、リールのアイテムが増える
      const cleared = types.includes('stageCleared');
      if (cleared) {
        if (v.blocksLeft) assert.fail(`${label}：残っているのに stageCleared`);
        const reel = events[events.length - 1];
        if (reel.type !== 'reelSpun') assert.fail(`${label}：reelSpun がない`);
        if (![1, 2, 3, 5, 10].includes(reel.multiplier)) assert.fail(`${label}：倍率 ${reel.multiplier}`);
        assert.equal(reel.shards, me.stageShards * reel.multiplier, `${label}：かけら`);
        me.run += reel.shards;
        if (reel.item) {
          if (dopa) assert.fail(`${label}：ドパモードでアイテムの目`);
          me.items[reel.item] += 1;
          if (Object.values(me.items).reduce((a, b) => a + b, 0) > 3) assert.fail(`${label}：アイテムが3つを超える`);
          tally.prize = (tally.prize || 0) + 1;
        }
        back = null;
        tally.clear = (tally.clear || 0) + 1;
      }
      // 画面が読む数が、数え直した数と同じ
      const got = [v.streak.now, v.streak.best, v.streak.stage, v.moves.left, v.moves.used];
      const want = [me.streak, me.best, me.face, me.left, me.used];
      if (got.join() !== want.join()) assert.fail(`${label}：れんぞく・手数 view ${got}、数えると ${want}`);
      if (v.shards.run !== me.run) assert.fail(`${label}：かけらの合計 view ${v.shards.run}、数えると ${me.run}`);
      if (!ended && v.shards.stage !== me.stageShards) assert.fail(`${label}：面のかけら view ${v.shards.stage}、数えると ${me.stageShards}`);
      for (const item of v.items) if (item.left !== me.items[item.key]) assert.fail(`${label}：${item.key} view ${item.left}、数えると ${me.items[item.key]}`);
      if (v.blocksLeft !== v.board.blocks.length) assert.fail(`${label}：残りの数`);
      // 局面
      const phase = ended ? 'result' : !v.blocksLeft ? 'clear' : !dopa && me.left === 0 ? 'stuck' : 'play';
      if (v.phase !== phase) assert.fail(`${label}：局面 ${v.phase}（こうなるはず ${phase}）`);
      if (v.phase === 'stuck') tally.stuckNow = (tally.stuckNow || 0) + 1;
      if (v.canUndo !== Boolean(back && (v.phase === 'play' || v.phase === 'stuck'))) assert.fail(`${label}：canUndo ${v.canUndo}`);
      if (me.left !== null && me.left < 0) assert.fail(`${label}：持ち手数が負`);
      if (ended) {
        assert.deepEqual(
          [v.result.shards, v.result.bestStreak, v.result.movesUsed, v.result.blocksLeft, v.result.stage, v.result.stages],
          [me.run, me.best, me.used, v.blocksLeft, v.stage, v.stages],
          `${label}：結果`,
        );
      }
      return types;
    },
  };
}

// でたらめな1操作。rate は [引く, タップ, アイテム, もどす, おわる（千分率）]（残りは、おかしな操作）
function anyAction(rng, v, rate) {
  const block = v.board.blocks.length ? rng.pick(v.board.blocks) : { id: 0 };
  if (rng.int(1000) < (rate[4] || 0)) return { type: 'giveUp' };
  let r = rng.int(100);
  if (v.phase === 'clear' && r < 90) return { type: 'next' };
  // 止まったら、引いても意味がないので、アイテムと取り消しに寄せる
  if (v.phase === 'stuck' && r < 80) r = rate[0] + rate[1] + rng.int(rate[2] + (rate[3] || 0) || 1);
  if (r < rate[0]) {
    const spots = B.reach(v.board, block.id);
    const to = spots.length ? rng.pick(spots) : { x: 0, y: 0 };
    return { type: 'move', id: block.id, to: { x: to.x, y: to.y } };
  }
  if (r < rate[0] + rate[1]) return { type: 'tap', id: block.id };
  if (r < rate[0] + rate[1] + rate[2]) {
    return { type: 'item', item: rng.pick(['hammer', 'bomb', 'rocket']), x: rng.int(v.board.w), y: rng.int(v.board.h), dir: rng.pick(['row', 'col']) };
  }
  if (r < rate[0] + rate[1] + rate[2] + (rate[3] || 0)) return { type: 'undo' };
  return rng.pick([
    { type: 'undo' },
    { type: 'next' },
    { type: 'move', id: 999, to: { x: 0, y: 0 } },
    { type: 'move', id: block.id, to: { x: -1, y: 0 } },
    { type: 'item', item: 'rocket', x: 0, y: 0, dir: 'diagonal' },
    { type: 'item', item: 'bomb', x: -3, y: -3 },
    { type: 'tap', id: String(block.id) },
    { type: 'giveup-unknown' },
  ]);
}

// いま出せるブロックを1つ、出口の前へ引く手（なければ null）
function anyOut(rng, board) {
  for (const k of rng.shuffle(Array.from(board.blocks))) {
    const spot = B.reach(board, k.id).find((p) => p.exit);
    if (spot) return { type: 'move', id: k.id, to: { x: spot.x, y: spot.y } };
  }
  return null;
}

function checkDone(g, name, stages) {
  const v = g.view;
  assert.deepEqual([v.phase, v.result.cleared, v.result.stage, v.result.blocksLeft], ['result', true, stages, 0], name);
  assert.equal(v.result.bestStreak, v.streak.best, name);
  assert.deepEqual(Array.from(E.actions(g.state)), [], name);
}

test('ドパモード：タップだけで300回。アイテムも引くのも使わず、必ず5面の result に着き、れんぞくは途切れない', () => {
  const rng = Dopa.rng.create('flow-taps');
  const tally = {};
  for (let n = 0; n < 300; n += 1) {
    const g = game(E.create({ seed: n, mode: 'dopa' }), `taps#${n}`, tally);
    let blocks = 0;
    for (let i = 0; g.view.phase !== 'result'; i += 1) {
      assert.ok(i < 1000, `taps#${n}：終わらない（残り ${g.view.blocksLeft}）`);
      if (g.view.phase === 'clear') {
        blocks = g.view.streak.now;
        g.act({ type: 'next' });
      } else g.act({ type: 'tap', id: rng.pick(g.view.board.blocks).id });
    }
    checkDone(g, `taps#${n}`, 5);
    assert.equal(g.view.result.movesUsed, 0);
    assert.equal(g.view.result.bestStreak, blocks, `taps#${n}：面をまたいで続く`);
  }
  assert.ok(tally.tapBlocked > 600 && tally.out > 18000 && tally.clear === 1500, JSON.stringify(tally));
});

test('両方のモード：引く・タップ・アイテム・もどす・おわるのでたらめな操作で合わせて1,000回。どれも数が合い、必ず result に着ける', () => {
  const rng = Dopa.rng.create('flow-random');
  const tally = {};
  const ends = { allClear: 0, giveUp: 0, noMoves: 0 };

  // ドパモード 400回。おわるを使わなければ、必ず消し切る（300回）。100回は途中でおわる
  for (let n = 0; n < 400; n += 1) {
    const quits = n >= 300;
    const g = game(E.create({ seed: n, mode: 'dopa' }), `dopa#${n}`, tally);
    for (let i = 0; g.view.phase !== 'result'; i += 1) {
      assert.ok(i < 2000, `dopa#${n}：終わらない`);
      g.act(anyAction(rng, g.view, [25, 55, 11, 0, quits ? 20 : 0]));
    }
    ends[g.state.reason] += 1;
    if (!quits) checkDone(g, `dopa#${n}`, 5);
  }

  // 通常 600回。持ち手数が少ないとき・アイテムがたくさんのとき・ふつうのときを混ぜる
  for (let n = 0; n < 600; n += 1) {
    const kind = n % 4;
    const from = kind === 0 ? undefined
      : kind === 1 ? { movesLeft: 1 + rng.int(12), items: { hammer: 1, bomb: 1, rocket: 1 } }
      : kind === 2 ? { items: { hammer: 40, bomb: 40, rocket: 40 } } // 8面まで行き切る
      : { stage: 1 + rng.int(8), movesLeft: 1 + rng.int(120), items: { hammer: 1 } }; // 出せるものを先に出す（手数ぎりぎりの面の終わりと、リールのアイテム）
    const g = game(E.create({ seed: n, mode: 'normal', from }), `normal#${n}`, tally);
    const rate = kind === 2 ? [40, 0, 45, 6, 0] : [66, 2, 8, 16, kind === 0 ? 2 : 8];
    for (let i = 0; i < 700 && g.view.phase !== 'result'; i += 1) {
      const out = kind === 3 && g.view.phase === 'play' && rng.int(100) < 75 ? anyOut(rng, g.view.board) : null;
      g.act(out || anyAction(rng, g.view, rate));
    }
    // まだ途中なら、おわる（面の終わりなら次へ進んでから）
    if (g.view.phase === 'clear') g.act({ type: 'next' });
    if (g.view.phase !== 'result') g.act({ type: 'giveUp' });
    assert.equal(g.view.phase, 'result', `normal#${n}`);
    ends[g.state.reason] += 1;
  }
  assert.ok(ends.allClear > 400 && ends.giveUp > 100 && ends.noMoves > 60, JSON.stringify(ends));
  assert.ok(
    tally.blockMoved > 20000 && tally.tapBlocked > 1000 && tally.itemUsed > 2000 && tally.rejected > 1000 && tally.big > 500
      && tally.undone > 1000 && tally.rescue > 100 && tally.refill > 5 && tally.refund > 100 && tally.prize > 5,
    JSON.stringify(tally),
  );
});

test('通常の盤は、どこで打ち切っても解ける（詰みがない）。試作の3面で1,000回', () => {
  const rng = Dopa.rng.create('flow-deadlock');
  const trial = ['n004', 'n005', 'n006'];
  const answers = trial.map((id) => {
    const found = solve(B, B.fromData(Dopa.boards.normal.find((d) => d.id === id)));
    assert.ok(found, `${id}：解き方がない`);
    return found.moves;
  });
  const tally = {};
  let stopped = 0;
  for (let n = 0; n < 1000; n += 1) {
    const stage = 1 + (n % 3);
    const from = { stage, boards: trial, items: { hammer: 1 + (n % 2), bomb: n % 3 ? 1 : 0 } };
    const g = game(E.create({ seed: n, mode: 'normal', from }), `trial#${n}`, tally);
    let history = [];
    const length = 1 + rng.int(60);
    for (let i = 0; i < length && g.view.phase === 'play'; i += 1) {
      const action = anyAction(rng, g.view, [80, 0, 9]);
      if (action.type === 'undo' || action.type === 'giveUp') continue;
      const before = action.type === 'move' && g.view.board.blocks.find((k) => k.id === action.id);
      const types = g.act(action);
      if (types[0] === 'blockMoved' && !types.includes('blockOut')) history.push({ id: before.id, x: before.x, y: before.y });
    }
    if (g.view.phase !== 'play' && g.view.phase !== 'stuck') continue;
    stopped += 1;
    // 手数と関係なく、盤の上の規則で指せるかを見る
    let now = g.view.board;
    const go = (id, x, y, what) => {
      const k = now.blocks.find((b) => b.id === id);
      // もう無いブロックと、もうそこにいて出口の前でないブロックは、飛ばす
      if (!k || (k.x === x && k.y === y && !B.exitFrom(now, id))) return;
      const r = B.move(now, id, { x, y });
      assert.ok(!r.error, `trial#${n}：${what}が指せない（ブロック${id} → ${x},${y}、${r.error}）`);
      now = r.board;
    };
    // 置き直した手を逆にたどって始めのマスへ戻し、始めの盤の解き方を指す
    for (let i = history.length - 1; i >= 0; i -= 1) go(history[i].id, history[i].x, history[i].y, '戻す手');
    for (const { id, to } of answers[stage - 1]) go(id, to.x, to.y, '解き方の手');
    assert.equal(now.blocks.length, 0, `trial#${n}：消し切れない（残り ${now.blocks.length}）`);
  }
  assert.ok(stopped > 500, `打ち切った回が少ない ${stopped}`);
});

// ==========================================================================
// 規則の層：入っている6面だけに頼らず、ここで作った盤でも同じ決まりが成り立つこと
// ==========================================================================
function randomBoard(rng) {
  const [w, h] = [5, 6];
  const sides = rng.shuffle(['top', 'right', 'bottom', 'left']);
  const exits = ['red', 'blue', 'yellow'].map((color, i) => {
    const len = 2 + rng.int(2);
    const size = sides[i] === 'top' || sides[i] === 'bottom' ? w : h;
    return { color, side: sides[i], at: rng.int(size - len + 1), len };
  });
  const used = new Set();
  const blocks = [];
  for (let t = 0; t < 60 && used.size < w * h * 0.7; t += 1) {
    const [bw, bh] = rng.pick([[1, 1], [1, 2], [2, 1], [2, 2], [1, 3], [3, 1]]);
    const x = rng.int(w - bw + 1);
    const y = rng.int(h - bh + 1);
    const exit = rng.pick(exits);
    if ((exit.side === 'top' || exit.side === 'bottom' ? bw : bh) > exit.len) continue;
    const cells = [];
    for (let cy = y; cy < y + bh; cy += 1) for (let cx = x; cx < x + bw; cx += 1) cells.push(cy * w + cx);
    if (cells.some((c) => used.has(c))) continue;
    cells.forEach((c) => used.add(c));
    blocks.push({ id: blocks.length, color: exit.color, x, y, w: bw, h: bh });
  }
  return { w, h, exits, blocks };
}

test('でたらめに作った盤でも、1つの操作で変わるのは1個だけで、解ける盤はどう動かしたあとでも解ける', () => {
  const rng = Dopa.rng.create('flow-boards');
  const tally = { boards: 0, out: 0, put: 0, blocked: 0, items: 0 };
  for (let i = 0; tally.boards < 60; i += 1) {
    assert.ok(i < 3000, '解ける盤が集まらない');
    const start = randomBoard(rng);
    const answer = solve(B, start, 1);
    if (!answer) continue;
    tally.boards += 1;
    for (let run = 0; run < 20; run += 1) {
      let now = start;
      const history = [];
      const length = 1 + rng.int(30);
      for (let step = 0; step < length && now.blocks.length; step += 1) {
        const label = `盤${i} #${run} ${step}手め`;
        const block = rng.pick(now.blocks);
        const kind = rng.int(20);
        if (kind === 0) {
          const item = rng.pick(['hammer', 'bomb', 'rocket']);
          const x = rng.int(now.w);
          const y = rng.int(now.h);
          const dir = rng.pick(['row', 'col']);
          const r = B.useItem(now, item, { x, y, dir });
          const want = hit(now, item, x, y, dir);
          if (!want.length) assert.equal(r.error, 'noTarget', label);
          else {
            checkOthers(now, r.board, null, want, label);
            checkShape(r.board, label);
            now = r.board;
            tally.items += 1;
          }
        } else if (kind < 6) {
          const r = B.tap(now, block.id);
          if (r.blocked) {
            // 光らせた「じゃまなブロック」を全部どければ、本当に出られる
            const hits = new Set(r.blockers);
            assert.ok(hits.size >= 1 && !hits.has(block.id), `${label}：じゃまなブロックがない`);
            const opened = B.tap({ ...now, blocks: Array.from(now.blocks).filter((b) => !hits.has(b.id)) }, block.id);
            assert.equal(opened.out, true, `${label}：じゃまなブロックをどけても出ない`);
            tally.blocked += 1;
          } else {
            checkOthers(now, r.board, block.id, [block.id], label);
            now = r.board;
            tally.out += 1;
          }
        } else {
          const spots = Array.from(B.reach(now, block.id)).filter((p) => p.steps > 0);
          if (!spots.length) continue;
          const to = rng.pick(spots);
          const r = B.move(now, block.id, { x: to.x, y: to.y });
          // 出口の前に着けば出る。ほかは置くだけ
          assert.equal(r.out, to.exit, `${label}：出る・置くが違う`);
          checkOthers(now, r.board, block.id, r.out ? [block.id] : [], label);
          checkShape(r.board, label);
          if (r.out) tally.out += 1;
          else {
            history.push({ id: block.id, x: block.x, y: block.y });
            tally.put += 1;
          }
          now = r.board;
        }
      }
      const go = (id, x, y) => {
        const k = now.blocks.find((b) => b.id === id);
        if (!k || (k.x === x && k.y === y && !B.exitFrom(now, id))) return;
        const r = B.move(now, id, { x, y });
        assert.ok(!r.error, `盤${i} #${run}：解けない（ブロック${id} → ${x},${y}、${r.error}）`);
        now = r.board;
      };
      for (let k = history.length - 1; k >= 0; k -= 1) go(history[k].id, history[k].x, history[k].y);
      for (const { id, to } of answer.moves) go(id, to.x, to.y);
      assert.equal(now.blocks.length, 0, `盤${i} #${run}：消し切れない ${JSON.stringify(plain(start))}`);
    }
  }
  assert.ok(tally.out > 1000 && tally.put > 500 && tally.blocked > 300 && tally.items > 50, JSON.stringify(tally));
});
