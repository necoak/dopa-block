'use strict';
// 通しプレイの自動テスト（持ち主：qa）。でたらめな操作で多数回遊ばせ、企画書の決まりが崩れないことを確かめる。
// 期待値は企画書 docs/game-design.md の3・4・6・7節から。呼び方は docs/api.md 3・5〜7節。
//
// - 1つの操作で盤から変わるのは、引いた・タップしたブロック1個か、アイテムで壊したブロックだけ（D-020）
// - れんぞくの数は、イベントからここで数え直した数と、いつも同じ
// - ドパモードはタップだけで必ず終わりに着く。通常は、どこで打ち切っても、残った盤が解ける（詰みがない）
//
// 盤の形・当たる範囲・れんぞくは、このファイルで数える（実装の数え方を写さない）。解き方は ./solver.js。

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

// 企画書7節の範囲：ハンマーは選んだブロック1個、バクダンは選んだマスを中心に 3×3 にかかるブロック全部
function hit(board, item, x, y) {
  const half = item === 'bomb' ? 1 : 0;
  if (x < 0 || y < 0 || x >= board.w || y >= board.h) return [];
  return Array.from(board.blocks)
    .filter((k) => k.x <= x + half && k.x + k.w - 1 >= x - half && k.y <= y + half && k.y + k.h - 1 >= y - half)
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

// 1回の通し。state を持ち、操作のたびに、盤の変わり方とれんぞくを確かめる
function game(state, name, tally) {
  let s = state;
  let v = E.view(s);
  let streak = v.streak.now;
  let best = v.streak.best;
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
      if (first === 'rejected' || first === 'tapBlocked') {
        if (r.state !== s) assert.fail(`${label}：断ったのに state が変わった`);
        if (types.length !== 1) assert.fail(`${label}：${types}`);
        return types;
      }
      s = r.state;
      v = E.view(s);
      checkShape(v.board, label);
      const outs = events.filter((e) => e.type === 'blockOut');
      const broken = events.filter((e) => e.type === 'blockBroken').map((e) => e.id);
      const broke = events.find((e) => e.type === 'streakBroken');
      if (action.type === 'move' || action.type === 'tap') {
        if (outs.length > 1 || broken.length) assert.fail(`${label}：1つの操作で消えるのは1個だけ（${types}）`);
        if (outs.length && outs[0].id !== action.id) assert.fail(`${label}：動かしていない ${outs[0].id} が出た`);
        if (action.type === 'tap' && !outs.length) assert.fail(`${label}：タップして出なかったのに tapBlocked でない`);
        checkOthers(before.board, v.board, action.id, outs.map((e) => e.id), label);
        if (outs.length) {
          streak += 1;
          if (outs[0].n !== streak) assert.fail(`${label}：n が ${outs[0].n}（数えると ${streak}）`);
          if (outs[0].big !== (streak % 5 === 0)) assert.fail(`${label}：big が ${outs[0].big}（${streak}）`);
          if (broke) assert.fail(`${label}：出たのに streakBroken`);
          tally.out = (tally.out || 0) + 1;
          if (outs[0].big) tally.big = (tally.big || 0) + 1;
        } else {
          const after = v.board.blocks.find((k) => k.id === action.id);
          assert.deepEqual([after.x, after.y], [action.to.x, action.to.y], `${label}：置いたマスが違う`);
          if (streak >= 2) {
            if (!broke || broke.count !== streak) assert.fail(`${label}：streakBroken がない（${streak}）`);
          } else if (broke) assert.fail(`${label}：${streak} で streakBroken`);
          streak = 0;
        }
      } else if (action.type === 'item') {
        if (outs.length || broke) assert.fail(`${label}：アイテムで ${types}`);
        const want = hit(before.board, action.item, action.x, action.y);
        if (!want.length) assert.fail(`${label}：壊れるものがないのに使えた`);
        assert.deepEqual(broken.sort((a, b) => a - b), want.sort((a, b) => a - b), `${label}：壊れたブロック`);
        checkOthers(before.board, v.board, null, broken, label);
        if (v.moves.used !== before.moves.used) assert.fail(`${label}：アイテムで手数が変わった`);
      } else if (action.type !== 'next') {
        assert.fail(`${label}：受け付けるはずのない操作（${types}）`);
      } else if (outs.length || broke) assert.fail(`${label}：next で ${types}`);
      best = Math.max(best, streak);
      if (v.streak.now !== streak || v.streak.best !== best) {
        assert.fail(`${label}：れんぞく view ${v.streak.now}/${v.streak.best}、数えると ${streak}/${best}`);
      }
      if (v.blocksLeft !== v.board.blocks.length) assert.fail(`${label}：残りの数`);
      if (v.phase === 'play' && !v.blocksLeft) assert.fail(`${label}：消し切ったのに play`);
      if (v.phase === 'clear' && v.blocksLeft) assert.fail(`${label}：残っているのに clear`);
      return types;
    },
  };
}

// でたらめな1操作。rate は [引く, タップ, アイテム]（残りは、おかしな操作）
function anyAction(rng, v, rate) {
  const block = v.board.blocks.length ? rng.pick(v.board.blocks) : { id: 0 };
  const r = rng.int(100);
  if (v.phase === 'clear' && r < 90) return { type: 'next' };
  if (r < rate[0]) {
    const spots = B.reach(v.board, block.id);
    const to = spots.length ? rng.pick(spots) : { x: 0, y: 0 };
    return { type: 'move', id: block.id, to: { x: to.x, y: to.y } };
  }
  if (r < rate[0] + rate[1]) return { type: 'tap', id: block.id };
  if (r < rate[0] + rate[1] + rate[2]) {
    return { type: 'item', item: rng.pick(['hammer', 'bomb']), x: rng.int(v.board.w), y: rng.int(v.board.h) };
  }
  return rng.pick([
    { type: 'undo' },
    { type: 'next' },
    { type: 'move', id: 999, to: { x: 0, y: 0 } },
    { type: 'move', id: block.id, to: { x: -1, y: 0 } },
    { type: 'item', item: 'rocket', x: 0, y: 0, dir: 'row' },
    { type: 'item', item: 'bomb', x: -3, y: -3 },
    { type: 'tap', id: String(block.id) },
    { type: 'giveup-unknown' },
  ]);
}

function checkDone(g, name) {
  const v = g.view;
  assert.deepEqual([v.phase, v.result.cleared, v.result.stage, v.result.blocksLeft], ['result', true, 3, 0], name);
  assert.equal(v.result.bestStreak, v.streak.best, name);
  assert.deepEqual(Array.from(E.actions(g.state)), [], name);
}

test('ドパモード：タップだけで500回。アイテムも引くのも使わず、必ず result に着き、れんぞくは途切れない', () => {
  const rng = Dopa.rng.create('flow-taps');
  const tally = {};
  for (let n = 0; n < 500; n += 1) {
    const g = game(E.create({ seed: n, mode: 'dopa' }), `taps#${n}`, tally);
    let blocks = 0;
    for (let i = 0; g.view.phase !== 'result'; i += 1) {
      assert.ok(i < 1000, `taps#${n}：終わらない（残り ${g.view.blocksLeft}）`);
      if (g.view.phase === 'clear') {
        blocks = g.view.streak.now;
        g.act({ type: 'next' });
      } else g.act({ type: 'tap', id: rng.pick(g.view.board.blocks).id });
    }
    checkDone(g, `taps#${n}`);
    assert.equal(g.view.result.movesUsed, 0);
    assert.equal(g.view.result.bestStreak, blocks, `taps#${n}：面をまたいで続く`);
  }
  assert.ok(tally.tapBlocked > 1000 && tally.out > 20000, JSON.stringify(tally));
});

test('両方のモード：引く・タップ・アイテムのでたらめな操作で合わせて2,000回。通常は打ち切ったところの盤が解ける（詰みがない）', () => {
  const rng = Dopa.rng.create('flow-random');
  const tally = {};

  // ドパモード 1,000回。最後まで
  for (let n = 0; n < 1000; n += 1) {
    const g = game(E.create({ seed: n, mode: 'dopa' }), `dopa#${n}`, tally);
    for (let i = 0; g.view.phase !== 'result'; i += 1) {
      assert.ok(i < 2000, `dopa#${n}：終わらない`);
      g.act(anyAction(rng, g.view, [25, 60, 11]));
    }
    checkDone(g, `dopa#${n}`);
  }

  // 通常 1,000回。決めた数の操作で打ち切る。面ごとの始めの盤の解き方は、先に1度だけ求める
  const answers = [1, 2, 3].map((stage) => {
    const found = solve(B, E.view(E.create({ seed: 0, mode: 'normal', from: { stage } })).board);
    assert.ok(found, `面${stage}：解き方がない`);
    return found.moves;
  });
  let stopped = 0;
  for (let n = 0; n < 1000; n += 1) {
    const from = { stage: 1 + (n % 3), items: { hammer: 1 + (n % 2), bomb: n % 3 ? 1 : 0 } };
    const g = game(E.create({ seed: n, mode: 'normal', from }), `normal#${n}`, tally);
    let history = [];
    const length = 1 + rng.int(60);
    for (let i = 0; i < length && g.view.phase !== 'result'; i += 1) {
      const action = anyAction(rng, g.view, [76, 4, 9]);
      const before = action.type === 'move' && g.view.board.blocks.find((k) => k.id === action.id);
      const types = g.act(action);
      if (action.type === 'next' && types[0] !== 'rejected') history = [];
      else if (types[0] === 'blockMoved' && !types.includes('blockOut')) history.push({ id: before.id, x: before.x, y: before.y });
    }
    if (g.view.phase !== 'play') continue;
    stopped += 1;
    const stage = g.view.stage;
    const find = (id) => g.view.board.blocks.find((k) => k.id === id);
    const go = (id, x, y, what) => {
      const k = find(id);
      // もう無いブロックと、もうそこにいて出口の前でないブロックは、飛ばす
      if (!k || (k.x === x && k.y === y && !B.exitFrom(g.view.board, id))) return;
      const types = g.act({ type: 'move', id, to: { x, y } });
      assert.notEqual(types[0], 'rejected', `normal#${n}：${what}が指せない（ブロック${id} → ${x},${y}）`);
    };
    // 置き直した手を逆にたどって始めのマスへ戻し、始めの盤の解き方を指す（消えたブロックの分は飛ばす）
    for (let i = history.length - 1; i >= 0; i -= 1) go(history[i].id, history[i].x, history[i].y, '戻す手');
    for (const { id, to } of answers[stage - 1]) go(id, to.x, to.y, '解き方の手');
    assert.equal(g.view.phase, 'clear', `normal#${n}：消し切れない（残り ${g.view.blocksLeft}）`);
  }
  assert.ok(stopped > 500, `打ち切った回が少ない ${stopped}`);
  assert.ok(
    tally.blockMoved > 20000 && tally.tapBlocked > 1000 && tally.itemUsed > 2000 && tally.rejected > 1000 && tally.big > 500,
    JSON.stringify(tally),
  );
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
          const item = rng.pick(['hammer', 'bomb']);
          const x = rng.int(now.w);
          const y = rng.int(now.h);
          const r = B.useItem(now, item, { x, y });
          const want = hit(now, item, x, y);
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
