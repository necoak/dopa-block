'use strict';
// 盤のデータ（src/engine/boards.js）と、盤の道具（tools/boards.mjs）のテスト（docs/api.md 2.5節・9.5節、docs/backlog.md T-103）。
// 入っている盤を全部、毎回確かめる。期待値の数は企画書4・6節から写したもので、config からは読まない。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadEngine, ENGINE_DIR } = require('../helpers/engine.js');
const { data, freeze, plain } = require('../helpers/boards.js');

const Dopa = loadEngine();
const B = Dopa.board;
const boards = freeze(plain(Dopa.boards));
const ALL = [...boards.normal.map((b) => ['normal', b]), ...boards.dopa.map((b) => ['dopa', b])];
const tool = import('../../tools/boards.mjs');

test('試作の6面：通常は 5×6・3色で3〜4手、5×6・4色で4〜6手、6×7・3色で5〜7手。ドパモードは 5×6・3色が3つ', () => {
  const table = [[5, 6, 3, 3, 4], [5, 6, 4, 4, 6], [6, 7, 3, 5, 7]];
  assert.equal(boards.normal.length, 3);
  boards.normal.forEach((b, i) => {
    const [w, h, colors, low, high] = table[i];
    assert.deepEqual([b.w, b.h, b.exits.length], [w, h, colors], b.id);
    assert.ok(b.par >= low && b.par <= high, `${b.id} の最短手数 ${b.par}`);
  });
  assert.deepEqual(boards.dopa.map((b) => [b.w, b.h, b.exits.length, b.par]), [[5, 6, 3, null], [5, 6, 3, null], [5, 6, 3, null]]);
});

test('入っている盤は、全部が条件に合う（形・始めに出ない・つれだしなしで解ける・最短手数・ドパモードの条件）', async () => {
  const { checkAll } = await tool;
  const rows = checkAll(Dopa);
  assert.equal(rows.length, ALL.length);
  assert.ok(rows.length > 0);
  for (const { data: b, problems } of rows) assert.deepEqual(problems, [], b.id);
});

test('つれだしなしの解き方を、Dopa.board.move に順に渡すと消し切れる', async () => {
  const { solveAlone, startsMoving } = await tool;
  for (const [, b] of ALL) {
    let now = B.fromData(b);
    assert.equal(startsMoving(Dopa, now), false, b.id);
    const { ok, moves } = solveAlone(Dopa, now);
    assert.equal(ok, true, b.id);
    for (const m of moves) now = B.move(now, m.id, m.to, { alone: true }).board;
    assert.equal(now.blocks.length, 0, b.id);
  }
});

test('通常の盤：最短手数より1手少ない手数では、全部の手を試しても消し切れない', async () => {
  const { solveShort } = await tool;
  // 盤が増えたら重くなるので、企画書の面1〜3の大きさ（最短手数が短い盤）だけ
  for (const b of boards.normal.slice(0, 3)) {
    assert.equal(solveShort(Dopa, B.fromData(b), { width: Infinity, maxMoves: b.par - 1 }), null, b.id);
  }
});

test('通常の盤：最短手数＋2手以内に、5個以上の連鎖を起こして消し切れる', async () => {
  const { findBigChain, maxChainOf } = await tool;
  for (const b of boards.normal.slice(0, 3)) {
    const found = findBigChain(Dopa, B.fromData(b), { maxMoves: b.par + 2, width: 200 });
    assert.ok(found.moves.length <= b.par + 2, b.id);
    assert.equal(maxChainOf(Dopa, B.fromData(b), found.moves), found.maxChain, b.id);
    assert.ok(found.maxChain >= 5, `${b.id} の最大の連鎖 ${found.maxChain}`);
  }
});

test('ドパモードの盤：9個以上。タップだけで消し切れ、20回でたらめに押した最大の連鎖の平均が4個以上、タップの平均が5回以上', async () => {
  const { tapsOut, randomTaps } = await tool;
  for (const b of boards.dopa) {
    const board = B.fromData(b);
    assert.ok(b.blocks.length >= 9, b.id);
    assert.equal(tapsOut(Dopa, board), true, b.id);
    const taps = randomTaps(Dopa, board, { n: 20, seed: 1 });
    assert.equal(taps.cleared, 20, b.id);
    assert.ok(taps.meanMaxChain >= 4, `${b.id} の平均 ${taps.meanMaxChain}`);
    assert.ok(taps.meanTaps >= 5, `${b.id} のタップの平均 ${taps.meanTaps}`);
    assert.deepEqual(randomTaps(Dopa, board, { n: 20, seed: 1 }), taps, '同じシードなら同じ結果');
  }
});

test('試作のドパモード3面（D-016）：1面めは大きい連鎖が1回。2・3面めは、どの順に押しても、タップの3つに2つ以上で3個以上出る', () => {
  // どの順に押しても：残りのブロックの組ごとに1回だけ調べて、出た数の並びを全部集める
  const orders = (b) => {
    const memo = new Map([['', [[]]]]);
    const go = (now) => {
      const key = now.blocks.map((k) => k.id).join();
      if (!memo.has(key)) {
        const found = new Map();
        for (const k of now.blocks) {
          const r = B.tap(now, k.id);
          if (r.blocked) continue;
          for (const rest of go(r.board)) {
            const list = [...rest, r.chain].sort((x, y) => y - x);
            found.set(list.join(), list);
          }
        }
        memo.set(key, [...found.values()]);
      }
      return memo.get(key);
    };
    return go(B.fromData(b));
  };
  const [first, ...steady] = boards.dopa;
  assert.equal(first.id, 'd001');
  for (const list of orders(first)) assert.ok(list[0] >= 10, `d001：${list}`);
  assert.deepEqual(steady.map((b) => b.id), [...Dopa.config.boardGen.dopa.steady.boards]);
  for (const b of steady) {
    // いちばん運の悪い順でも3分の2。平均の下限（config の minTapShare）は checkBoard が見る
    for (const list of orders(b)) assert.ok(list.filter((n) => n >= 3).length * 3 >= list.length * 2, `${b.id}：${list}`);
    const start = B.fromData(b);
    const open = start.blocks.filter((k) => B.tap(start, k.id).chain >= 3).length;
    assert.ok(open / start.blocks.length >= 0.6, `${b.id}：始めに3個以上出るブロック ${open}/${start.blocks.length}`);
  }
});

// ---- 物差しの点検：だめな盤は、不合格になる ----

test('わざと1マスずらした盤は、不合格になる', async () => {
  const { checkBoard } = await tool;
  for (const [kind, b] of ALL) {
    const seen = [];
    b.blocks.forEach((_, i) => {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const moved = plain(b);
        moved.blocks[i][1] += dx;
        moved.blocks[i][2] += dy;
        if (B.problems(moved).length) seen.push(checkBoard(Dopa, kind, moved).length);
      }
    });
    assert.ok(seen.length > 0 && seen.every((n) => n > 0), `${b.id}：重なり・はみ出しを見逃した`);
  }
});

test('解けない盤・始めに出てしまう盤・par のちがう盤は、不合格になる', async () => {
  const { checkBoard, solveAlone, tapsOut } = await tool;
  // すき間がなく、どの出口の前にも違う色がいるので、何も動かず何も出ない盤
  const colorAt = (x, y) => (y === 0 || x === 4 ? 'blue' : x === 0 && y >= 4 ? 'yellow' : 'red');
  const cells = Array.from({ length: 30 }, (_, i) => [colorAt(i % 5, Math.floor(i / 5)), i % 5, Math.floor(i / 5), 1, 1]);
  const locked = { ...data(5, 6, [['red', 'top', 0, 2], ['blue', 'left', 4, 2], ['yellow', 'right', 0, 2]], cells), par: 4 };
  assert.deepEqual(plain(B.problems(locked)), []);
  assert.equal(solveAlone(Dopa, B.fromData(locked)).ok, false);
  assert.equal(tapsOut(Dopa, B.fromData(locked)), false);
  assert.ok(checkBoard(Dopa, 'normal', locked).some((p) => /つれだしなしで解けない/.test(p)));
  assert.ok(checkBoard(Dopa, 'dopa', { ...locked, par: null }).some((p) => /タップだけでは消し切れない/.test(p)));

  const starts = plain(boards.normal[0]);
  starts.blocks = [['red', 0, 0, 1, 1], ['blue', 2, 2, 1, 1], ['yellow', 4, 4, 1, 1]];
  starts.exits = [['red', 'top', 0, 2], ['blue', 'left', 4, 2], ['yellow', 'right', 0, 2]];
  assert.ok(checkBoard(Dopa, 'normal', starts).some((p) => /始めに/.test(p)));

  for (const b of boards.normal) {
    for (const par of [b.par - 1, b.par + 1, null]) {
      assert.ok(checkBoard(Dopa, 'normal', { ...b, par }).some((p) => /par が/.test(p)), `${b.id} par ${par}`);
    }
  }
});

test('つれだしがないと解けない盤は、不合格になる（企画の試算で実際に見つかった落とし穴。D-005）', async () => {
  const { solveAlone, findPar, checkBoard } = await tool;
  // でたらめに作った盤から見つけたもの。つれだしなしでは、動ける形を全部試しても1個も出ないところに行きつく
  const b = data(5, 6, [['red', 'bottom', 0, 3], ['blue', 'top', 2, 3], ['yellow', 'right', 3, 2]], [
    ['blue', 0, 0, 2, 2],
    ['yellow', 1, 2, 2, 2],
    ['blue', 3, 2, 2, 2],
    ['red', 0, 4, 3, 1],
    ['blue', 0, 5, 3, 1],
    ['yellow', 2, 0, 1, 2],
    ['yellow', 3, 0, 2, 2],
    ['yellow', 0, 2, 1, 2],
  ]);
  assert.deepEqual(plain(B.problems(b)), []);
  const board = B.fromData(b);
  assert.ok(findPar(Dopa, board) !== null, '対照：つれだしがあれば解ける');
  assert.equal(solveAlone(Dopa, board, { limit: Infinity }).ok, false);
  assert.ok(checkBoard(Dopa, 'normal', { ...b, par: findPar(Dopa, board) }).some((p) => /つれだしなしで解けない/.test(p)));
});

test('ドパモードの条件：個数・平均の連鎖・par が合わないと、不合格になる', async () => {
  const { checkBoard } = await tool;
  const small = data(5, 6, [['red', 'top', 0, 2], ['blue', 'left', 4, 2], ['yellow', 'right', 0, 2]], [
    ['red', 3, 3, 1, 1],
    ['blue', 1, 1, 1, 1],
    ['yellow', 1, 3, 1, 1],
  ]);
  const problems = checkBoard(Dopa, 'dopa', { ...small, par: 3 });
  for (const why of [/3個（9個以上）/, /平均が 1\.00/, /par が null でない/]) assert.ok(problems.some((p) => why.test(p)), `${why} が ${problems}`);
  assert.ok(problems.some((p) => /タップの平均が 3\.00回（5回以上）/.test(p)), `${problems}`);
  assert.ok(checkBoard(Dopa, 'dopa', { ...small, w: 6, h: 7, par: null }).some((p) => /面がない/.test(p)));
});

test('「ほとんどのタップで3個以上」の盤の id で、そうでない盤を入れると、不合格になる（D-016）', async () => {
  const { checkBoard } = await tool;
  const [first] = boards.dopa;
  assert.deepEqual(checkBoard(Dopa, 'dopa', first), []);
  const problems = checkBoard(Dopa, 'dopa', { ...first, id: 'd004' });
  for (const why of [/3個以上出るタップの割合/, /始めに押すと3個以上出る/]) assert.ok(problems.some((p) => why.test(p)), `${why} が ${problems}`);
});

test('checkAll：id の形と重なりを見る', async () => {
  const { checkAll } = await tool;
  const [one] = boards.dopa;
  const rows = checkAll(Dopa, { normal: [], dopa: [one, one, { ...one, id: 'x1' }] });
  assert.deepEqual(rows.map((r) => r.problems), [[], ['id が重なっている'], ['id の形が正しくない']]);
});

test('盤を解く計算が src/ に入っていない（D-011）', () => {
  for (const name of fs.readdirSync(ENGINE_DIR).filter((n) => n.endsWith('.js'))) {
    const code = fs.readFileSync(path.join(ENGINE_DIR, name), 'utf8');
    assert.ok(!/solveAlone|findPar|findBigChain|tapsOut|randomTaps/.test(code), name);
  }
});
