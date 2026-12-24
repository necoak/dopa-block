'use strict';
// 盤のデータ（src/engine/boards.js）と、盤の道具（tools/boards.mjs）のテスト（docs/api.md 2.5節・9.5節、docs/backlog.md T-109）。
// 入っている盤を全部、毎回確かめる。期待値の数は企画書4・6節から写したもので、config からは読まない。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadEngine, ENGINE_DIR } = require('../helpers/engine.js');
const { data, freeze, plain, randomData } = require('../helpers/boards.js');

const Dopa = loadEngine();
const B = Dopa.board;
const boards = freeze(plain(Dopa.boards));
const ALL = [...boards.normal.map((b) => ['normal', b]), ...boards.dopa.map((b) => ['dopa', b])];
const tool = import('../../tools/boards.mjs');

const run = (board, moves) => moves.reduce((now, m) => B.move(now, m.id, m.to).board, board);
// 出さずに置いた手の数
function putCount(board, moves) {
  let now = board;
  let puts = 0;
  for (const m of moves) {
    const r = B.move(now, m.id, m.to);
    assert.equal(r.error, undefined);
    if (!r.out) puts += 1;
    now = r.board;
  }
  assert.equal(now.blocks.length, 0, '消し切る');
  return puts;
}
const openIds = (board) => board.blocks.filter((b) => B.reach(board, b.id).some((p) => p.exit)).map((b) => b.id);

test('試作の6面：通常は 5×6・3色、5×6・4色、6×7・3色で、下ごしらえは1・2・3手。ドパモードは 5×6・3色が3つ', () => {
  assert.deepEqual(boards.normal.map((b) => [b.id, b.w, b.h, b.exits.length, b.setups]), [['n004', 5, 6, 3, 1], ['n005', 5, 6, 4, 2], ['n006', 6, 7, 3, 3]]);
  assert.deepEqual(boards.dopa.map((b) => [b.id, b.w, b.h, b.exits.length, b.setups]), [['d006', 5, 6, 3, 0], ['d007', 5, 6, 3, 0], ['d008', 5, 6, 3, 0]]);
  for (const [kind, b] of ALL) assert.equal(b.par, kind === 'normal' ? b.blocks.length + b.setups : null, b.id);
});

test('入っている盤は、全部が条件に合う', async () => {
  const { checkAll } = await tool;
  const rows = checkAll(Dopa);
  assert.equal(rows.length, ALL.length);
  assert.ok(rows.length > 0);
  for (const { data: b, problems } of rows) assert.deepEqual(problems, [], b.id);
});

test('通常の盤：始めに2個以上出せる。最少の下ごしらえで消し切れ、始めに済ませれば残りを途切れずに出し切れる', async () => {
  const { findSetups, findFrontSetups } = await tool;
  for (const b of boards.normal) {
    const board = B.fromData(b);
    assert.ok(openIds(board).length >= 2, b.id);
    const best = findSetups(Dopa, board, { max: 5 });
    assert.equal(best.setups, b.setups, b.id);
    assert.equal(best.moves.length, b.par, b.id);
    assert.equal(putCount(board, best.moves), b.setups, b.id);
    const front = findFrontSetups(Dopa, board, b.setups);
    assert.equal(front.moves.length, b.par, b.id);
    assert.equal(putCount(board, front.moves), b.setups, b.id);
    assert.equal(run(board, front.moves.slice(0, b.setups)).blocks.length, b.blocks.length, `${b.id}：始めの ${b.setups} 手は置くだけ`);
    assert.equal(findFrontSetups(Dopa, board, b.setups - 1), null, b.id);
  }
});

test('1×1 のブロックは、どの盤でも全体の4割まで（企画書4節、D-025）', () => {
  for (const b of [...boards.normal, ...boards.dopa]) {
    const tiny = b.blocks.filter(([, , , w, h]) => w === 1 && h === 1).length;
    assert.ok(tiny <= b.blocks.length * 0.4, `${b.id}：${tiny}/${b.blocks.length}`);
  }
});

test('ドパモードの盤：12個以上、始めに4個以上。でたらめな順に100回出しても必ず消し切れ、出せるブロックが3個以上ある場面が8割以上', async () => {
  const { clearsAll, randomOrders } = await tool;
  for (const b of boards.dopa) {
    const board = B.fromData(b);
    assert.ok(b.blocks.length >= 12, b.id);
    assert.ok(openIds(board).length >= 4, b.id);
    assert.equal(clearsAll(Dopa, board), true, b.id);
    assert.ok(randomOrders(Dopa, board, { n: 20, seed: 1 }).manyShare >= 0.8, b.id);
    // 道具とは別に、テストの側でも数える（別のシード）
    let scenes = 0;
    let many = 0;
    for (let k = 0; k < 100; k += 1) {
      const rng = Dopa.rng.create('boards.test:' + k);
      let now = board;
      for (let open = openIds(now); now.blocks.length; open = openIds(now)) {
        assert.ok(open.length > 0, `${b.id}：途中で止まる`);
        scenes += 1;
        if (open.length >= 3) many += 1;
        now = B.tap(now, rng.pick(open)).board;
      }
    }
    assert.equal(scenes, 100 * b.blocks.length);
    assert.ok(many / scenes >= 0.8, `${b.id}：${many / scenes}`);
  }
});

// ---- 道具の関数 ----

test('openBlocks・randomOrders：手で数えた小さい盤と同じ。同じシードなら同じ結果', async () => {
  const { openBlocks, clearsAll, randomOrders } = await tool;
  // 縦1列。0 → 1 → 2 の順にしか出せない
  const queue = B.fromData(data(1, 4, [['red', 'top', 0, 1]], [['red', 0, 0, 1, 1], ['red', 0, 1, 1, 1], ['red', 0, 2, 1, 1]]));
  assert.deepEqual(openBlocks(Dopa, queue), [0]);
  assert.equal(clearsAll(Dopa, queue), true);
  assert.deepEqual(randomOrders(Dopa, queue, { n: 4, seed: 1 }), { cleared: 4, manyShare: 0, meanOpen: 1 });
  // どれもいつでも出せる4個：場面は 4・3・2・1
  const free = B.fromData(data(5, 6, [['red', 'top', 0, 2]], [0, 1, 2, 3].map((x) => ['red', x, 3, 1, 1])));
  assert.deepEqual(randomOrders(Dopa, free, { n: 6, seed: 1 }), { cleared: 6, manyShare: 0.5, meanOpen: 2.5 });
  const board = B.fromData(boards.dopa[0]);
  assert.deepEqual(randomOrders(Dopa, board, { n: 5, seed: 3 }), randomOrders(Dopa, board, { n: 5, seed: 3 }));
  assert.notDeepEqual(randomOrders(Dopa, board, { n: 5, seed: 3 }), randomOrders(Dopa, board, { n: 5, seed: 30 }));
});

test('findSetups：道具とは別の、出す手も1手ずつ全部試す総当たりと、最少の数が一致する', async () => {
  const { findSetups } = await tool;
  const rng = Dopa.rng.create('boards.test:brute');
  const name = (b) => b.blocks.map((v) => `${v.id}:${v.x},${v.y}`).join();
  // 下ごしらえの数ごとに、行ける盤を全部集める。出す手は0、置く手は1と数える
  const brute = (board, max) => {
    const seen = new Set([name(board)]);
    let layer = [board];
    for (let puts = 0; puts <= max; puts += 1) {
      const next = [];
      for (let i = 0; i < layer.length; i += 1) {
        if (!layer[i].blocks.length) return puts;
        for (const b of layer[i].blocks) {
          for (const p of B.reach(layer[i], b.id)) {
            const r = B.move(layer[i], b.id, p);
            if (r.error || seen.has(name(r.board))) continue;
            // 置いた盤は次の段で見る。同じ盤に、先に少ない段で来ていれば見ない
            if (r.out) {
              seen.add(name(r.board));
              layer.push(r.board);
            } else next.push(r.board);
          }
        }
      }
      layer = next.filter((b) => !seen.has(name(b)) && seen.add(name(b)));
    }
    return null;
  };
  const seen = {};
  for (let i = 0; i < 250; i += 1) {
    const board = B.fromData(randomData(Dopa, rng, { w: 3, h: 4, colors: 2, fill: 0.85 }));
    const found = findSetups(Dopa, board, { max: 2 });
    const want = brute(board, 2);
    assert.equal(found && found.setups, want, JSON.stringify(board));
    if (found) assert.equal(putCount(board, found.moves), want);
    seen[want] = (seen[want] || 0) + 1;
  }
  assert.ok(seen[0] > 5 && seen[1] > 5 && seen[2] > 0 && seen.null > 5, JSON.stringify(seen));
});

test('findSetups：max 手以内にない、limit で打ち切ったときは、数を答えずに null', async () => {
  const { findSetups } = await tool;
  const board = B.fromData(boards.normal[1]);
  assert.equal(findSetups(Dopa, board, { max: 1 }), null);
  assert.equal(findSetups(Dopa, board, { max: 2, limit: 3 }), null);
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

test('解けない盤・下ごしらえの数のちがう盤・par のちがう盤は、不合格になる', async () => {
  const { checkBoard, findSetups, clearsAll } = await tool;
  // すき間がなく、どの出口の前にも違う色がいるので、何も動かず何も出ない盤
  const colorAt = (x, y) => (y === 0 || x === 4 ? 'blue' : x === 0 && y >= 4 ? 'yellow' : 'red');
  const cells = Array.from({ length: 30 }, (_, i) => [colorAt(i % 5, Math.floor(i / 5)), i % 5, Math.floor(i / 5), 1, 1]);
  const locked = { ...data(5, 6, [['red', 'top', 0, 2], ['blue', 'left', 4, 2], ['yellow', 'right', 0, 2]], cells), setups: 1, par: 31 };
  assert.deepEqual(plain(B.problems(locked)), []);
  assert.equal(findSetups(Dopa, B.fromData(locked), { max: 5 }), null);
  assert.equal(clearsAll(Dopa, B.fromData(locked)), false);
  for (const [kind, b] of [['normal', locked], ['dopa', { ...locked, setups: 0, par: null }]]) {
    const problems = checkBoard(Dopa, kind, b);
    for (const why of [/では解けない/, /始めに出せるブロックが 0個/]) assert.ok(problems.some((p) => why.test(p)), `${why} が ${problems}`);
  }
  for (const b of boards.normal) {
    const count = b.blocks.length;
    const fails = (change, why) => assert.ok(checkBoard(Dopa, 'normal', { ...b, ...change }).some((p) => why.test(p)), `${b.id} ${JSON.stringify(change)}`);
    fails({ setups: b.setups - 1, par: count + b.setups - 1 }, /では解けない/);
    fails({ setups: b.setups + 1, par: count + b.setups + 1 }, /なのに、下ごしらえ/);
    fails({ setups: undefined }, /では解けない/);
    for (const par of [b.par - 1, b.par + 1, null]) fails({ par }, /par が/);
  }
});

test('ドパモードの条件：個数・始めに出せる数・3個以上の割合・setups・par が合わないと、不合格になる', async () => {
  const { checkBoard } = await tool;
  const small = data(5, 6, [['red', 'top', 0, 2], ['blue', 'left', 4, 2], ['yellow', 'right', 0, 2]], [
    ['red', 3, 3, 1, 1],
    ['blue', 1, 1, 1, 1],
    ['yellow', 1, 3, 1, 1],
  ]);
  const problems = checkBoard(Dopa, 'dopa', { ...small, setups: 0, par: 3 });
  for (const why of [/ブロックが 3個（12個以上）/, /1×1 のブロックの割合が 1\.00（0\.4以下）/, /始めに出せるブロックが 3個（4個以上）/, /割合が 0\.33（0\.8以上）/, /par が 3（正しくは null）/]) {
    assert.ok(problems.some((p) => why.test(p)), `${why} が ${problems}`);
  }
  assert.ok(checkBoard(Dopa, 'dopa', { ...small, w: 6, h: 7, setups: 0, par: null }).some((p) => /面がない/.test(p)));
  const [normal] = boards.normal;
  assert.ok(checkBoard(Dopa, 'dopa', { ...normal, setups: 0, par: null }).some((p) => /で消し切れたのが 0\/20回/.test(p)));
  assert.ok(checkBoard(Dopa, 'dopa', { ...normal, par: null }).some((p) => /下ごしらえ 1手の面がない/.test(p)));
});

test('checkAll：id の形と重なりを見る', async () => {
  const { checkAll } = await tool;
  const [one] = boards.dopa;
  const rows = checkAll(Dopa, { normal: [], dopa: [one, one, { ...one, id: 'x1' }] });
  assert.deepEqual(rows.map((r) => r.problems), [[], ['id が重なっている'], ['id の形が正しくない']]);
});

test('盤を解く計算が src/ に入っていない', () => {
  for (const name of fs.readdirSync(ENGINE_DIR).filter((n) => n.endsWith('.js'))) {
    const code = fs.readFileSync(path.join(ENGINE_DIR, name), 'utf8');
    assert.ok(!/openBlocks|clearsAll|findSetups|findFrontSetups|randomOrders/.test(code), name);
  }
});
