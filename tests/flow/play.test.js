'use strict';
// 通しプレイの自動テスト（持ち主：qa）。でたらめな操作で多数回遊ばせ、企画書の決まりが崩れないことを確かめる。
//
// - 通常（企画書3・4節）：どう動かし、アイテムで壊したあとでも、必ず解ける形が保たれる
// - ドパモード（4節・6節）：でたらめな順のタップで、必ず消し切れる
//
// 前半は規則の層（Dopa.board）だけで遊ぶ。後半は進行の層（Dopa.engine）で、面・アイテムの残り・終わりまで通す
// （docs/backlog.md T-108 の2・4。config.trial の3面）。
// 盤は、入っている盤と、ここででたらめに作った盤の両方を使う（決まりは、条件に合う盤ならどれでも成り立つはず）。
// tools/boards.mjs の solveAlone は「つれだしなしの解き方」を見つけるのにだけ使う。見つけた解き方は、
// Dopa.board（か Dopa.engine）に実際に指して確かめるので、道具が間違えていれば、ここが落ちる。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine } = require('../helpers/engine.js');

const Dopa = loadEngine();
const B = Dopa.board;
const data = structuredClone(Dopa.boards);
const tool = import('../../tools/boards.mjs');

const SIZES = [[1, 1], [1, 2], [2, 1], [2, 2], [1, 3], [3, 1]];

// でたらめな盤（出口は色ごとに別の辺・幅2〜3、ブロックは出口に収まる大きさ。fill は埋める割合の目安）
function randomData(rng, fill) {
  const [w, h] = [5, 6];
  const sides = rng.shuffle(['top', 'right', 'bottom', 'left']);
  const exits = ['red', 'blue', 'yellow'].map((color, i) => {
    const len = 2 + rng.int(2);
    const size = sides[i] === 'top' || sides[i] === 'bottom' ? w : h;
    return [color, sides[i], rng.int(size - len + 1), len];
  });
  const used = new Set();
  const blocks = [];
  for (let t = 0; t < 120 && used.size < w * h * fill; t += 1) {
    const [bw, bh] = rng.pick(SIZES);
    const x = rng.int(w - bw + 1);
    const y = rng.int(h - bh + 1);
    const exit = rng.pick(exits);
    if ((exit[1] === 'top' || exit[1] === 'bottom' ? bw : bh) > exit[3]) continue;
    const cells = [];
    for (let cy = y; cy < y + bh; cy += 1) for (let cx = x; cx < x + bw; cx += 1) cells.push(cy * w + cx);
    if (cells.some((c) => used.has(c))) continue;
    cells.forEach((c) => used.add(c));
    blocks.push([exit[0], x, y, bw, bh]);
  }
  return { w, h, exits, blocks };
}

const startsStill = (board) => B.resolve(board).chain === 0;

// つれだしなしのタップだけで消し切れるか（4節のドパモードの条件）
function tapsOutAlone(board) {
  let now = board;
  while (now.blocks.length) {
    const hit = now.blocks.find((k) => !B.tap(now, k.id, { alone: true }).blocked);
    if (!hit) return false;
    now = B.tap(now, hit.id, { alone: true }).board;
  }
  return true;
}

// 盤が壊れていないこと：はみ出さない、重ならない、id が重ならない
function checkShape(board, label) {
  const cells = new Set();
  const ids = new Set();
  for (const k of board.blocks) {
    assert.ok(!ids.has(k.id), `${label}：id ${k.id} が2つ`);
    ids.add(k.id);
    assert.ok(k.x >= 0 && k.y >= 0 && k.x + k.w <= board.w && k.y + k.h <= board.h, `${label}：はみ出し ${k.id}`);
    for (let y = k.y; y < k.y + k.h; y += 1) {
      for (let x = k.x; x < k.x + k.w; x += 1) {
        assert.ok(!cells.has(x + ',' + y), `${label}：重なり ${x},${y}`);
        cells.add(x + ',' + y);
      }
    }
  }
}

// 1回の操作の前後：消えた分だけ出た・壊れたのイベントがあり、出られるブロックを残さない
function checkStep(before, r, label) {
  checkShape(r.board, label);
  const out = r.steps.filter((s) => s.type === 'blockOut');
  const broken = r.steps.filter((s) => s.type === 'blockBroken');
  assert.equal(r.chain, out.length, `${label}：連鎖の数`);
  const gone = [...out, ...broken].map((s) => s.id).sort((a, b) => a - b);
  const left = new Set(Array.from(r.board.blocks, (k) => k.id));
  const want = Array.from(before.blocks, (k) => k.id).filter((id) => !left.has(id)).sort((a, b) => a - b);
  assert.deepEqual(Array.from(gone), want, `${label}：消えたブロックとイベントが合わない`);
  assert.equal(r.board.blocks.length + gone.length, before.blocks.length, `${label}：ブロックが増えた`);
  assert.deepEqual(Array.from(out, (s) => s.n), Array.from(out, (_, i) => i + 1), `${label}：n が通し番号でない`);
  assert.equal(B.resolve(r.board).chain, 0, `${label}：出られるブロックが残っている`);
}

const blockOf = (board, id) => board.blocks.find((k) => k.id === id);

// でたらめに遊ぶ（引く・ハンマー・バクダン）。そのあと、来た道を戻って、つれだしなしの解き方を指して消し切る
function walk(rng, start, solution, label, tally) {
  let now = start;
  const history = [];
  const length = 1 + rng.int(40);
  for (let i = 0; i < length && now.blocks.length; i += 1) {
    const where = `${label} ${i}手め`;
    if (rng.int(20) === 0) {
      const item = rng.pick(['hammer', 'bomb']);
      const r = B.useItem(now, item, { x: rng.int(now.w), y: rng.int(now.h) });
      if (r.error) continue;
      checkStep(now, r, `${where}（${item}）`);
      now = r.board;
      tally.items += 1;
      continue;
    }
    const block = rng.pick(now.blocks);
    const spots = B.reach(now, block.id).filter((p) => p.steps > 0);
    if (!spots.length) continue;
    const to = rng.pick(spots);
    const r = B.move(now, block.id, { x: to.x, y: to.y });
    assert.ok(!r.error, `${where}：reach が返した行き先に動かせない（${r.error}）`);
    checkStep(now, r, where);
    history.push({ id: block.id, from: { x: block.x, y: block.y } });
    tally.moves += 1;
    tally.chains += r.chain;
    // 4節：動かしたブロックは来た道を戻せる（何も出なかった手は、ちょうど元の盤に戻る）
    if (r.chain === 0) {
      const back = B.move(r.board, block.id, { x: block.x, y: block.y });
      assert.ok(!back.error && back.chain === 0, `${where}：元のマスに戻せない`);
      assert.deepEqual(structuredClone(back.board.blocks), structuredClone(now.blocks), `${where}：戻しても元の盤でない`);
    }
    now = r.board;
  }

  // 残ったブロックは、逆の順に戻せば始めのマスに帰れる
  for (let i = history.length - 1; i >= 0 && now.blocks.length; i -= 1) {
    const { id, from } = history[i];
    const block = blockOf(now, id);
    if (!block || (block.x === from.x && block.y === from.y)) continue;
    const r = B.move(now, id, from);
    assert.ok(!r.error, `${label}：逆にたどれない（${i}手め、ブロック${id}、${r.error}）`);
    now = r.board;
  }
  for (const k of now.blocks) {
    const first = blockOf(start, k.id);
    assert.deepEqual([k.x, k.y], [first.x, first.y], `${label}：始めのマスに戻っていない ${k.id}`);
  }
  // そこからは、始めの盤の解き方（消えたブロックの手は飛ばす）で消し切れる
  for (const { id, to } of solution) {
    const block = blockOf(now, id);
    if (!block || (block.x === to.x && block.y === to.y)) continue;
    const r = B.move(now, id, to);
    assert.ok(!r.error, `${label}：解き方の手が指せない（ブロック${id}、${r.error}）`);
    now = r.board;
  }
  assert.equal(now.blocks.length, 0, `${label}：解ける形が保たれていない（残り ${now.blocks.length}）`);
}

test('通常：でたらめに引いて、壊したあとでも、必ず解ける形が保たれる（入っている盤とでたらめな盤）', async () => {
  const { solveAlone } = await tool;
  const rng = Dopa.rng.create('play-normal');
  const targets = data.normal.map((d) => ({ name: d.id, board: B.fromData(d), runs: 400 }));
  for (let i = 0; targets.length < data.normal.length + 40; i += 1) {
    assert.ok(i < 4000, 'でたらめな盤が集まらない');
    const d = randomData(rng, 0.65);
    if (B.problems(d).length) continue;
    const board = B.fromData(d);
    if (!startsStill(board) || !solveAlone(Dopa, board).ok) continue;
    targets.push({ name: `random${i}`, board, runs: 30 });
  }
  const tally = { moves: 0, items: 0, chains: 0 };
  for (const t of targets) {
    const solved = solveAlone(Dopa, t.board);
    assert.ok(solved.ok, `${t.name}：つれだしなしの解き方がない`);
    for (let k = 0; k < t.runs; k += 1) walk(rng, t.board, solved.moves, `${t.name}#${k}`, tally);
  }
  // 空回りしていないこと（操作も連鎖も起きている）
  assert.ok(tally.moves > 10000 && tally.items > 200 && tally.chains > 1000, JSON.stringify(tally));
});

// ドパモードの1回：でたらめに選んでタップする（ときどきアイテムも）。消し切るまで
function tapRun(rng, start, label, itemRate) {
  let now = start;
  let ops = 0;
  while (now.blocks.length) {
    ops += 1;
    assert.ok(ops < 2000, `${label}：終わらない`);
    if (itemRate && rng.int(itemRate) === 0) {
      const item = rng.pick(['hammer', 'bomb']);
      const r = B.useItem(now, item, { x: rng.int(now.w), y: rng.int(now.h) });
      if (!r.error) {
        checkStep(now, r, `${label}（${item}）`);
        now = r.board;
      }
      continue;
    }
    // 出るものが、いつも1つ以上ある
    assert.ok(
      now.blocks.some((k) => !B.tap(now, k.id).blocked),
      `${label}：どれを押しても出ない（残り ${now.blocks.length}）`,
    );
    const r = B.tap(now, rng.pick(now.blocks).id);
    if (r.blocked) {
      assert.ok(r.blockers.length >= 1, `${label}：じゃまなブロックがない`);
      assert.equal(r.board, undefined);
      continue;
    }
    assert.ok(r.chain >= 1, `${label}：タップしたのに何も出ない`);
    assert.ok(!r.steps.some((s) => s.type === 'blockBroken'), `${label}：タップでブロックが壊れた`);
    checkStep(now, r, label);
    now = r.board;
  }
}

function tapTargets(rng) {
  // 入っている盤そのものは、下の進行の層の通しプレイ（タップだけ500回、でたらめ1,000回）でも数百回ずつ遊ぶ
  const targets = data.dopa.map((d) => ({ name: d.id, board: B.fromData(d), runs: 20 }));
  for (const d of data.dopa) {
    targets.push({ name: `${d.id}-flip`, board: B.fromData(d, { flip: true, colors: { red: 'blue', blue: 'yellow', yellow: 'red' } }), runs: 30 });
  }
  const base = targets.length;
  for (let i = 0; targets.length < base + 40; i += 1) {
    assert.ok(i < 20000, 'でたらめな盤が集まらない');
    const d = randomData(rng, 0.85);
    if (B.problems(d).length || d.blocks.length < 9) continue;
    const board = B.fromData(d);
    if (!startsStill(board) || !tapsOutAlone(board)) continue;
    targets.push({ name: `random${i}`, board, runs: 8 });
  }
  return targets;
}

test('ドパモード：でたらめな順のタップだけで、必ず消し切れる（アイテムは使わない）', () => {
  const rng = Dopa.rng.create('play-dopa');
  for (const t of tapTargets(rng)) {
    for (let k = 0; k < t.runs; k += 1) tapRun(rng, t.board, `${t.name}#${k}`, 0);
  }
});

test('ドパモード：タップのあいだにアイテムを使っても、残りはタップで必ず消し切れる', () => {
  const rng = Dopa.rng.create('play-dopa-items');
  for (const t of tapTargets(rng)) {
    for (let k = 0; k < Math.ceil(t.runs / 4); k += 1) tapRun(rng, t.board, `${t.name}#${k}`, 4);
  }
});

// ==========================================================================
// 進行の層 Dopa.engine の通しプレイ（T-108 の2・4）
// ==========================================================================
const E = Dopa.engine;

// 画面が読む形が壊れていないこと
function checkView(v, label) {
  checkShape(v.board, label);
  assert.ok(['play', 'clear', 'result'].includes(v.phase), `${label}：phase ${v.phase}`);
  assert.equal(v.blocksLeft, v.board.blocks.length, `${label}：残りの数`);
  assert.equal(v.stages, 3, `${label}：面の数`);
  assert.ok(v.stage >= 1 && v.stage <= 3, `${label}：面 ${v.stage}`);
  assert.equal(v.moves.left, null, `${label}：M1 は持ち手数を数えない`);
  assert.ok(Number.isInteger(v.moves.used) && v.moves.used >= 0, `${label}：つかった手数`);
  for (const i of v.items) {
    if (v.mode === 'dopa') assert.deepEqual([i.left, i.infinite], [null, true], `${label}：アイテムは無限`);
    else assert.ok(i.left === 0 || i.left === 1, `${label}：${i.key} の残り ${i.left}`);
  }
  // 消し切ったら play でない。残っていれば play
  assert.equal(v.phase === 'play', v.blocksLeft > 0, `${label}：${v.phase} で残り ${v.blocksLeft}`);
}

// でたらめな1操作。rate は [引く, タップ, アイテム]（残りは、おかしな操作）
function anyAction(rng, v, rate) {
  const block = v.board.blocks.length ? rng.pick(v.board.blocks) : { id: 0 };
  const r = rng.int(100);
  if (v.phase === 'clear' && r < 90) return { type: 'next' };
  if (r < rate[0]) {
    const spots = Dopa.board.reach(v.board, block.id);
    const to = spots.length ? rng.pick(spots) : { x: 0, y: 0 };
    return { type: 'move', id: block.id, to: { x: to.x, y: to.y } };
  }
  if (r < rate[0] + rate[1]) return { type: 'tap', id: block.id };
  if (r < rate[0] + rate[1] + rate[2]) {
    return { type: 'item', item: rng.pick(['hammer', 'bomb']), x: rng.int(v.board.w), y: rng.int(v.board.h) };
  }
  return rng.pick([
    { type: 'undo' }, { type: 'giveUp' }, { type: 'next' }, { type: 'move', id: 999, to: { x: 0, y: 0 } },
    { type: 'move', id: block.id, to: null }, { type: 'item', item: 'rocket', x: 0, y: 0, dir: 'row' },
    { type: 'item', item: 'bomb', x: 1.5, y: -1 }, { type: 'tap', id: String(block.id) }, null, {},
  ]);
}

// 断られた操作は state を変えない。同じ state を返すこと
function play(state, action, label, tally) {
  const r = E.apply(state, action);
  const first = r.events[0].type;
  if (first === 'rejected' || first === 'tapBlocked') assert.equal(r.state, state, `${label}：断ったのに state が変わった`);
  tally[first] = (tally[first] || 0) + 1;
  if (first !== 'rejected') assert.ok(!(action.type === 'tap' && r.events.some((e) => e.type === 'blockBroken')), `${label}：タップで壊れた`);
  return r.state;
}

test('進行の層：ドパモードを、でたらめな操作で1,000回。例外がなく、ブロックが重ならず、必ず result に着く', () => {
  const rng = Dopa.rng.create('engine-play-dopa');
  const tally = {};
  for (let game = 0; game < 1000; game += 1) {
    let s = E.create({ seed: game, mode: 'dopa' });
    for (let i = 0; E.view(s).phase !== 'result'; i += 1) {
      const label = `dopa#${game} ${i}手め`;
      assert.ok(i < 3000, `${label}：終わらない`);
      const v = E.view(s);
      s = play(s, anyAction(rng, v, [20, 62, 14]), label, tally);
      if (game % 10 === 0 && E.view(s).phase !== 'result') checkView(E.view(s), label);
    }
    const end = E.view(s);
    assert.deepEqual([end.result.cleared, end.result.stage, end.result.blocksLeft], [true, 3, 0]);
    assert.deepEqual(Array.from(E.actions(s)), []);
  }
  assert.ok(tally.blockMoved > 3000 && tally.tapBlocked > 1000 && tally.itemUsed > 1000 && tally.rejected > 500, JSON.stringify(tally));
});

test('進行の層：ドパモードを、タップだけで500回。アイテムも引くのも使わず、必ず result に着く', () => {
  const rng = Dopa.rng.create('engine-taps-only');
  for (let game = 0; game < 500; game += 1) {
    let s = E.create({ seed: game, mode: 'dopa' });
    for (let i = 0; E.view(s).phase !== 'result'; i += 1) {
      assert.ok(i < 1000, `taps#${game}：終わらない（残り ${E.view(s).blocksLeft}）`);
      const v = E.view(s);
      s = E.apply(s, v.phase === 'clear' ? { type: 'next' } : { type: 'tap', id: rng.pick(v.board.blocks).id }).state;
    }
    assert.equal(E.view(s).result.movesUsed, 0);
  }
});

test('進行の層：通常を、でたらめな操作で1,000回。打ち切ったところの盤が、まだ解ける（詰みがない）', async () => {
  const { solveAlone } = await tool;
  const rng = Dopa.rng.create('engine-play-normal');
  const tally = {};
  let stopped = 0;
  for (let game = 0; game < 1000; game += 1) {
    let s = E.create({ seed: game, mode: 'normal', from: { stage: 1 + (game % 3), items: { hammer: 1, bomb: 1 } } });
    const length = 1 + rng.int(60);
    for (let i = 0; i < length && E.view(s).phase !== 'result'; i += 1) {
      const label = `normal#${game} ${i}手め`;
      s = play(s, anyAction(rng, E.view(s), [78, 4, 8]), label, tally);
      if (game % 10 === 0 && E.view(s).phase !== 'result') checkView(E.view(s), label);
    }
    if (E.view(s).phase !== 'play') continue;
    stopped += 1;
    const solved = solveAlone(Dopa, E.view(s).board);
    assert.ok(solved.ok, `normal#${game}：残った盤の解き方が見つからない`);
    for (const { id, to } of solved.moves) {
      // 先の手で出てしまったブロックの手は飛ばす
      const block = E.view(s).board.blocks.find((k) => k.id === id);
      if (!block || (block.x === to.x && block.y === to.y)) continue;
      s = play(s, { type: 'move', id, to }, `normal#${game} 解き方`, tally);
    }
    assert.equal(E.view(s).phase, 'clear', `normal#${game}：解き方を指しても消し切れない（残り ${E.view(s).blocksLeft}）`);
  }
  assert.ok(stopped > 700 && tally.blockMoved > 10000 && tally.itemUsed > 200, JSON.stringify({ stopped, tally }));
});

// D-012(3)：引くと、互いの出口をふさいで、タップでは何も出ない形が作れる。それでも進めなくならないこと
test('進行の層：ドパモードで、タップでは何も出ない形になっても、アイテムで必ず抜けられる', () => {
  const rng = Dopa.rng.create('engine-dopa-stuck');
  const noTap = (v) => v.phase === 'play' && v.board.blocks.every((k) => Dopa.board.tap(v.board, k.id).blocked);
  let found = 0;
  for (let game = 0; game < 1500 && found < 30; game += 1) {
    let s = E.create({ seed: game, mode: 'dopa', from: { stage: 1 + (game % 3) } });
    for (let i = 0; i < 60 && E.view(s).phase === 'play'; i += 1) {
      const v = E.view(s);
      if (noTap(v)) break;
      s = E.apply(s, anyAction(rng, v, [70, 30, 0])).state;
    }
    if (!noTap(E.view(s))) continue;
    found += 1;
    // タップで出るものがあればタップ、なければハンマー。面の終わりまで必ず進む
    for (let i = 0; E.view(s).phase === 'play'; i += 1) {
      assert.ok(i < 40, `stuck#${game}：抜けられない`);
      const v = E.view(s);
      const open = v.board.blocks.find((k) => !Dopa.board.tap(v.board, k.id).blocked);
      const [first] = v.board.blocks;
      const r = E.apply(s, open ? { type: 'tap', id: open.id } : { type: 'item', item: 'hammer', x: first.x, y: first.y });
      assert.notEqual(r.events[0].type, 'rejected', `stuck#${game}：ハンマーが使えない`);
      assert.ok(E.view(r.state).blocksLeft < v.blocksLeft, `stuck#${game}：減らない`);
      s = r.state;
    }
  }
  assert.ok(found > 0, 'タップで何も出ない形が一度も作れない（この確かめが空回りしている）');
});
