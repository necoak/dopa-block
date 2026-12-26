'use strict';
// 通しプレイの自動テスト（持ち主：qa）。でたらめな操作で多数回遊ばせ、企画書の決まりが崩れないことを確かめる。
// 期待値は企画書 docs/game-design.md の3〜7節から。呼び方は docs/api.md 3〜7節。確かめの本体は ./game.js。
//
// - 1つの操作で盤から変わるのは、引いた・タップしたブロック1個か、アイテムで壊したブロックだけ（D-020）
// - れんぞく・連発・面ごとの手数・評価・スコア・かけら・アイテムの数・取り消しの戻り先は、数え直した数と、いつも同じ
// - ここは、ふだんの `node --test tests/` の少ない回数。1万回と全300盤の数え直しは long.js（node tools/gate.mjs --long）
// - ドパモードはタップだけで必ず終わりに着く。通常は、どこで打ち切っても、残った盤が解ける（詰みがない）

const test = require('./thread.js')(__filename); // 別のスレッドで走る（./thread.js）
const assert = require('node:assert/strict');
const { loadPoolEngine } = require('../helpers/engine.js');
const { solve } = require('./solver.js');

const Dopa = loadPoolEngine(); // 材料の盤300。面の盤は、回ごとに引き直す（./deal.js。T-505）
const B = Dopa.board;
const E = Dopa.engine;
const { plain, checkShape, hit, checkOthers, game, anyAction, anyOut, checkDone, follower } = require('./game.js')(Dopa, { lineEvery: 3, needEvery: 16 });
const deal = require('./deal.js')(Dopa);
const D = require('./design.js');

test('ドパモード：タップだけで120回。アイテムも引くのも使わず、必ず10面の result に着き、れんぞくは途切れない', () => {
  const rng = Dopa.rng.create('flow-taps');
  const tally = {};
  for (let n = 0; n < 120; n += 1) {
    deal.use(`taps ${n}`);
    const g = game(E.create({ seed: n, mode: 'dopa' }), `taps#${n}`, tally);
    let blocks = 0;
    for (let i = 0; g.view.phase !== 'result'; i += 1) {
      assert.ok(i < 1000, `taps#${n}：終わらない（残り ${g.view.blocksLeft}）`);
      if (g.view.phase === 'clear') {
        blocks = g.view.streak.now;
        g.act({ type: 'next' });
      } else g.act({ type: 'tap', id: rng.pick(g.view.board.blocks).id });
    }
    checkDone(g, `taps#${n}`, 10);
    assert.equal(g.view.result.movesUsed, 0);
    assert.equal(g.view.result.bestStreak, blocks, `taps#${n}：面をまたいで続く`);
  }
  assert.ok(tally.tapBlocked > 400 && tally.out > 14000 && tally.clear === 1200, JSON.stringify(tally));
  assert.ok(deal.seen.size >= 100, `出た盤が少ない ${deal.seen.size}`);
  deal.use(null);
});

test('両方のモード：引く・タップ・アイテム・もどす・おわる・面を選んだ遊び直しのでたらめな操作で合わせて640回。どれも数が合い、必ず result に着ける', (t) => {
  const rng = Dopa.rng.create('flow-random');
  const tally = {};
  const ends = { allClear: 0, giveUp: 0, noMoves: 0, hopeless: 0 };

  // ドパモード 160回。おわるを使わなければ、必ず消し切る（120回）。40回は途中でおわる。
  // 結果のあと、着いた面を選んで0〜3回遊び直す（stage-plan.md 3節。D-043）
  for (let n = 0; n < 160; n += 1) {
    const quits = n >= 120;
    deal.use(`random dopa ${n}`);
    const g = game(E.create({ seed: n, mode: 'dopa' }), `dopa#${n}`, tally);
    let from = 1;
    for (let round = 0; round <= n % 4; round += 1) {
      for (let i = 0; g.view.phase !== 'result'; i += 1) {
        assert.ok(i < 2000, `dopa#${n}：終わらない`);
        g.act(anyAction(rng, g.view, [25, 55, 11, 0, quits ? 20 : 0]));
      }
      ends[g.state.reason] += 1;
      if (!quits) checkDone(g, `dopa#${n}`, 10, from);
      if (round < n % 4) {
        from = 1 + rng.int(g.view.stage);
        g.again(from, rng.int(1000000));
      }
    }
  }

  // 通常 480回（10面になって、0手で止まってアイテムで助かる場面の割合が下がったので、前の360回から増やした。下限の数は変えない）。持ち手数が少ないとき・アイテムがたくさんのとき・ふつうのとき・解き方をなぞるときを混ぜる
  for (let n = 0; n < 480; n += 1) {
    const kind = n % 6;
    const from = kind === 0 ? undefined
      : kind === 1 ? { movesLeft: 1 + rng.int(12), items: { hammer: 1, bomb: 1, rocket: 1 } }
      : kind === 2 ? { items: { hammer: 40, bomb: 40, rocket: 40 } } // 10面まで行き切る
      : kind === 3 ? { stage: 1 + rng.int(10), movesLeft: 1 + rng.int(40), items: { hammer: 1 } } // 出せるものを先に出す（手数ぎりぎりの面の終わり）
      : kind === 4 ? undefined // 解き方をなぞる（さいこー！とアイテムが出る）
      : { stage: 1 + rng.int(10), movesLeft: 10 + rng.int(20), items: { hammer: 1, bomb: 1 } }; // なぞって、手数がぎりぎり
    // 解き方をなぞる回は、盤の組を2つに限る（6×8 などの盤を解くのに時間がかかるため。遊び方は回ごとに違う）
    deal.use(kind >= 4 ? `random follow ${n % 2}` : `random normal ${n}`);
    const g = game(E.create({ seed: n, mode: 'normal', from }), `normal#${n}`, tally);
    const rate = kind === 2 ? [40, 0, 45, 6, 0] : [66, 2, 8, 16, kind === 0 ? 2 : 8];
    const follow = kind >= 4 ? follower(rng, kind === 4 ? n % 12 === 4 ? 0 : 6 : 3, [60, 2, 20, 16, 0]) : null;
    for (let i = 0; i < 900 && g.view.phase !== 'result'; i += 1) {
      const out = kind === 3 && g.view.phase === 'play' && rng.int(100) < 75 ? anyOut(rng, g.view.board) : null;
      g.act(follow ? follow(g) : out || anyAction(rng, g.view, rate));
    }
    // まだ途中なら、おわる（面の終わりなら次へ進んでから）
    if (g.view.phase === 'clear') g.act({ type: 'next' });
    if (g.view.phase !== 'result') g.act({ type: 'giveUp' });
    assert.equal(g.view.phase, 'result', `normal#${n}`);
    ends[g.state.reason] += 1;
    g.act({ type: 'replay', stage: 1 }); // 消した操作は、結果でも断られる
  }
  assert.equal(E.replay, undefined);
  assert.ok(deal.seen.size >= 280, `出た盤が少ない ${deal.seen.size}`);
  deal.use(null);
  t.diagnostic(`終わり方 ${JSON.stringify(ends)}、数えたもの ${JSON.stringify(tally)}`);
  assert.ok(ends.allClear > 160 && ends.giveUp > 40 && ends.noMoves > 24 && ends.hopeless > 60, JSON.stringify(ends));
  assert.ok(tally.over > 40 && tally.overUndone > 5 && tally.itemUndone > 5 && tally.itemUndoneToStuck > 0 && tally.low1 > 20 && tally.low2 > 20, JSON.stringify(tally));
  assert.ok(
    tally.blockMoved > 8000 && tally.tapBlocked > 400 && tally.itemUsed > 800 && tally.rejected > 400 && tally.big > 200
      && tally.undone > 400 && tally.rescue > 40 && tally.savedClear > 0 && tally.prize > 5 && tally.again > 200 && tally.replayRefused > 400,
    JSON.stringify(tally),
  );
  for (const g of D.GRADES) assert.ok(tally[`grade:${g.key}`] > 20, `評価 ${g.label} が出ていない ${JSON.stringify(tally)}`);
});

test('通常の盤は、どこで打ち切っても解ける（詰みがない）。試作の3面で300回', () => {
  const rng = Dopa.rng.create('flow-deadlock');
  const trial = ['n004', 'n005', 'n006'];
  const answers = trial.map((id) => {
    const found = solve(B, B.fromData(Dopa.boards.normal.find((d) => d.id === id)));
    assert.ok(found, `${id}：解き方がない`);
    return found.moves;
  });
  const tally = {};
  let stopped = 0;
  for (let n = 0; n < 300; n += 1) {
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
    if (!['play', 'stuck', 'over'].includes(g.view.phase)) continue;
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
  assert.ok(stopped > 150, `打ち切った回が少ない ${stopped}`);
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
