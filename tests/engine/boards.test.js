'use strict';
// 盤のデータ（src/engine/boards.js）と、盤の道具（tools/boards.mjs）のテスト（docs/api.md 2.5節・9.5節、docs/backlog.md T-201）。
// 形・数・par・始めに出せる数は、300盤の全部を毎回確かめる。時間のかかる「下ごしらえの最少の数」は一部の盤だけで、
// 全部は node tools/boards.mjs --check が解く。期待値の数は企画書4・6節から写したもので、config からは読まない。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { loadEngine, ENGINE_DIR } = require('../helpers/engine.js');
const { data, freeze, plain, randomData } = require('../helpers/boards.js');

const Dopa = loadEngine();
const B = Dopa.board;
const boards = freeze(plain(Dopa.boards));
const ALL = [...boards.normal.map((b) => ['normal', b]), ...boards.dopa.map((b) => ['dopa', b])];
const tool = import('../../tools/boards.mjs');
// 盤の形（大きさ・色の数・下ごしらえの数）ごとの始めの2盤。試作の6面も入る
const shapeOf = (b) => [b.w, b.h, b.exits.length, b.setups].join();
const SOME = ALL.filter(([kind, b], i) => ALL.slice(0, i).filter(([k, v]) => k === kind && shapeOf(v) === shapeOf(b)).length < 2);
const someOf = (kind) => SOME.filter(([k]) => k === kind).map(([, b]) => b);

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

test('盤は300：通常200（企画書6節の表の面ごとに、4面と7面は合わせて50、ほかは25）、ドパモード100', () => {
  const count = {};
  for (const [kind, b] of ALL) count[kind + ' ' + shapeOf(b)] = (count[kind + ' ' + shapeOf(b)] || 0) + 1;
  // 8面は下ごしらえ4〜5手
  const last = ['normal 6,8,4,4', 'normal 6,8,4,5'].reduce((sum, key) => sum + (count[key] || 0), 0);
  delete count['normal 6,8,4,4'];
  delete count['normal 6,8,4,5'];
  assert.equal(last, 25);
  assert.deepEqual(count, {
    'normal 5,6,3,1': 25,
    'normal 5,6,4,2': 25,
    'normal 6,7,3,3': 25,
    'normal 6,7,4,4': 50,
    'normal 5,6,3,0': 25,
    'normal 6,7,4,3': 25,
    'dopa 5,6,3,0': 100,
  });
  assert.equal(boards.normal.length, 200);
});

test('盤の形：id は n004〜n203・d006〜d105 で重ならない。形が正しく、par はブロックの数 ＋ 下ごしらえ（ドパモードは null）', () => {
  const ids = (first, n, head) => Array.from({ length: n }, (_, i) => head + String(first + i).padStart(3, '0'));
  assert.deepEqual(boards.normal.map((b) => b.id), ids(4, 200, 'n'));
  assert.deepEqual(boards.dopa.map((b) => b.id), ids(6, 100, 'd'));
  for (const [kind, b] of ALL) {
    assert.deepEqual(Object.keys(b), ['id', 'w', 'h', 'setups', 'par', 'exits', 'blocks'], b.id);
    assert.deepEqual(plain(B.problems(b)), [], b.id);
    assert.equal(b.par, kind === 'normal' ? b.blocks.length + b.setups : null, b.id);
    assert.ok(openIds(B.fromData(b)).length >= (kind === 'normal' ? 2 : 4), `${b.id}：始めに出せる数`);
  }
});

test('試作の6面は、id も中身も変えない（docs/backlog.md T-201 の2。画面の見本と自己テストが名前で使う）', async () => {
  const { packBoard } = await tool;
  const kept = [
    'n004 561 rl13bt22yr33 b3312y0021r0121b0412r4012b1311b4411b2111y4311y3521y2211r2411b0212b3221b1521',
    'n005 562 rt22br23yb22gl32 r3011r4411r0221y2521g0431b1131b0321b1011b0012r3212g0521r4111g4011',
    'n006 673 rt33bb13yr32 r2411r1413b3213r2521y2611b0312b4521r0611r2012b4013b1212y2212y0121b4312r3611y5211',
    'd006 560 rb13bl03yt22 r3213b1212r4212b2312b0021y3111r2521r4411r4511y2013r1511b0212b0412y4011y4111',
    'd007 560 rr23bt23yl23 y1421b2111b2021r4111r3511y0012r3212r1012y1221r3421y0531b4511y0212r3111y4011',
    'd008 560 rt32bb03yl32 y0331b3112b1012b0521y1431r4212y0112r2021y4411y3311b2511b4511r4012y0011y2211',
  ];
  assert.deepEqual([...boards.normal.slice(0, 3), ...boards.dopa.slice(0, 3)].map(packBoard), kept);
  // 短い書き方と、読み込んだあとの形
  assert.deepEqual(boards.normal[0].exits, [['red', 'left', 1, 3], ['blue', 'top', 2, 2], ['yellow', 'right', 3, 3]]);
  assert.deepEqual(boards.normal[0].blocks.slice(0, 2), [['blue', 3, 3, 1, 2], ['yellow', 0, 0, 2, 1]]);
  assert.deepEqual(boards.dopa[0].blocks[9], ['yellow', 2, 0, 1, 3]);
});

test('左右の反転と色の入れ替えで同じになる盤が、1組もない', async () => {
  const { lookOf } = await tool;
  assert.equal(new Set(ALL.map(([, b]) => lookOf(b))).size, ALL.length);
  // 物差しの点検：反転・色の入れ替え・並べ替えは同じ名前、1か所ちがえば別の名前
  const [first] = boards.normal;
  const swap = { red: 'yellow', blue: 'green', yellow: 'red' };
  const twin = plain(B.fromData(first, { flip: true, colors: swap }));
  const asData = {
    w: twin.w,
    h: twin.h,
    exits: twin.exits.map((e) => [e.color, e.side, e.at, e.len]).reverse(),
    blocks: twin.blocks.map((b) => [b.color, b.x, b.y, b.w, b.h]).reverse(),
  };
  assert.notDeepEqual(asData.exits[0], first.exits[0]);
  assert.equal(lookOf(asData), lookOf(first));
  assert.notEqual(lookOf({ ...first, blocks: first.blocks.slice(1) }), lookOf(first));
  assert.notEqual(lookOf({ ...first, blocks: first.blocks.map((b, i) => (i ? b : ['red', ...b.slice(1)])) }), lookOf(first));
});

test('始めの盤の感じ：通常のブロックは 5×6 が12個、6×7 が15個、6×8 が16個以上。3マス以上のブロックは、形ごとに1盤平均2個以上', () => {
  for (const b of boards.normal) assert.ok(b.blocks.length >= { 6: 12, 7: 15, 8: 16 }[b.h], `${b.id}：${b.blocks.length}個`);
  const big = {};
  for (const [kind, b] of ALL) {
    const key = kind + ' ' + b.w + '×' + b.h;
    (big[key] = big[key] || []).push(b.blocks.filter(([, , , w, h]) => w * h >= 3).length);
  }
  for (const [key, list] of Object.entries(big)) assert.ok(list.reduce((a, n) => a + n, 0) / list.length >= 2, key);
});

test('盤の条件：形ごとに2盤ずつ、道具の --check と同じ確かめ方で合格する', async () => {
  const { checkAll } = await tool;
  const rows = checkAll(Dopa, { normal: someOf('normal'), dopa: someOf('dopa') });
  assert.ok(rows.length >= 16 && rows.length === SOME.length);
  for (const { data: b, problems } of rows) assert.deepEqual(problems, [], b.id);
});

test('通常の盤（形ごとに2盤）：始めに2個以上出せる。最少の下ごしらえで消し切れ、始めに済ませれば残りを途切れずに出し切れる', async () => {
  const { findSetups, findFrontSetups } = await tool;
  for (const b of someOf('normal')) {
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
    if (b.setups) assert.equal(findFrontSetups(Dopa, board, b.setups - 1), null, b.id);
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
  const ORDERS = 100; // テストの側で数える回数（盤ごと）
  for (const b of boards.dopa) {
    const board = B.fromData(b);
    assert.ok(b.blocks.length >= 12, b.id);
    assert.ok(openIds(board).length >= 4, b.id);
    assert.equal(clearsAll(Dopa, board), true, b.id);
    assert.ok(randomOrders(Dopa, board, { n: 20, seed: 1 }).manyShare >= 0.8, b.id);
    // 道具とは別に、テストの側でも数える（別のシード）
    let scenes = 0;
    let many = 0;
    for (let k = 0; k < ORDERS; k += 1) {
      const rng = Dopa.rng.create('boards.test:' + k);
      let now = board;
      for (let open = openIds(now); now.blocks.length; open = openIds(now)) {
        assert.ok(open.length > 0, `${b.id}：途中で止まる`);
        scenes += 1;
        if (open.length >= 3) many += 1;
        now = B.tap(now, rng.pick(open)).board;
      }
    }
    assert.equal(scenes, ORDERS * b.blocks.length);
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
  for (const [kind, b] of SOME) {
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
  for (const b of someOf('normal').filter((v) => v.setups)) {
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

test('checkAll：id の形と重なり、同じ盤（反転・色の入れ替え）を見る', async () => {
  const { checkAll } = await tool;
  const [one, other] = boards.dopa;
  const rows = checkAll(Dopa, { normal: [], dopa: [one, { ...other, id: one.id }, { ...one, id: 'x1' }] });
  assert.deepEqual(rows.map((r) => r.problems), [[], ['id が重なっている'], ['id の形が正しくない', `左右の反転と色の入れ替えで ${one.id} と同じ盤`]]);
});

test('盤探し：分け方・並べる数・回す順がちがっても、途中で止めて続けても、同じ boards.js になる。回していない分があれば足りないと言う', async () => {
  const { searchPart, mergeParts } = await tool;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dopa-boards-test-'));
  const base = { fill: [0.75, 0.9], tries: 3000, minBlocks: 12 };
  const sets = [
    { name: 'テスト通常', key: 'tn', kind: 'normal', stage: 0, keep: ['n004'], count: 4, ...base, minFlow: 0.4 },
    { name: 'テストドパ', key: 'td', kind: 'dopa', stage: 0, keep: ['d006'], count: 3, ...base, tries: 6000, minFlow: 0.8 },
  ];
  const run = (folder, set, part, of, workers) => searchPart({ set, seed: 1, part, of, work: path.join(root, folder), workers });
  const merged = (folder) => mergeParts(Dopa, { sets, seed: 1, work: path.join(root, folder) });
  try {
    for (const set of sets) await run('a', set, 1, 1, 1);
    // b：3つに分けて、うしろから。まん中を残して止めると、足りないと言う
    for (const set of sets) for (const part of [3, 1]) await run('b', set, part, 3, 2);
    assert.ok(merged('b').short.some((why) => /テスト通常：1000〜2999 番めの盤をまだ回していない/.test(why)));
    const file = path.join(root, 'b', 'tn-1-3.json');
    const before = fs.statSync(file).mtimeMs;
    for (const set of sets) for (const part of [1, 2, 3]) await run('b', set, part, 3, 2);
    assert.equal(fs.statSync(file).mtimeMs, before, 'もう書いてある分は、回し直さない');

    const a = merged('a');
    assert.deepEqual(a.short, []);
    assert.equal(merged('b').source, a.source);
    assert.deepEqual([a.boards.normal, a.boards.dopa].map((list) => list.map((b) => b.id)), [['n004', 'n007', 'n008', 'n009'], ['d006', 'd009', 'd010']]);
    // 書き出したものを読み込むと、選んだ盤がそのまま入っている
    const sandbox = { Dopa: { config: Dopa.config } };
    vm.runInNewContext(a.source, sandbox);
    assert.deepEqual(plain(sandbox.Dopa.boards), plain(a.boards));
    // ちがうシードで探した候補は混ぜない
    assert.ok(mergeParts(Dopa, { sets, seed: 2, work: path.join(root, 'a') }).short.length > 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('盤を解く計算が src/ に入っていない', () => {
  for (const name of fs.readdirSync(ENGINE_DIR).filter((n) => n.endsWith('.js'))) {
    const code = fs.readFileSync(path.join(ENGINE_DIR, name), 'utf8');
    assert.ok(!/openBlocks|clearsAll|findSetups|findFrontSetups|randomOrders/.test(code), name);
  }
});
