'use strict';
// 通しプレイの自動テスト（持ち主：qa）。でたらめな操作で多数回遊ばせ、企画書の決まりが崩れないことを確かめる。
//
// - 通常（企画書3・4節）：どう動かし、アイテムで壊したあとでも、必ず解ける形が保たれる
// - ドパモード（4節・6節）：でたらめな順のタップで、必ず消し切れる
//
// いまは規則の層（Dopa.board）だけで遊ぶ。手数・面・終わりまでの通しプレイは、T-104 で Dopa.engine が
// 入れ替わってから足す（docs/backlog.md T-108 の2・4）。
// 盤は、入っている盤と、ここででたらめに作った盤の両方を使う（決まりは、条件に合う盤ならどれでも成り立つはず）。
// tools/boards.mjs の solveAlone は「つれだしなしの解き方」を見つけるのにだけ使う。見つけた解き方は、
// Dopa.board に実際に指して確かめるので、道具が間違えていれば、ここが落ちる。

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
  const targets = data.dopa.map((d) => ({ name: d.id, board: B.fromData(d), runs: 100 }));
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
