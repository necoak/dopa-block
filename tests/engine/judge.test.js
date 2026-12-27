'use strict';
// クリア不能の判定 Dopa.judge（docs/api.md 3.3節、企画書4・6節、docs/backlog.md T-306）のテスト。
//
// いちばん大事なのは「まだ消し切れるのに false と言わない」。答え合わせは、判定とは別の計算でする：
// 下ごしらえの数は盤のデータ（tools/boards.mjs が解いた数）、アイテムは規則だけの総当たり（tests/helpers/brute.js）。
// 数の多い答え合わせ（200盤を指し切る・場面1,000・総当たり3,000。かべのある盤でも）は long.js にある。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine, loadPoolEngine } = require('../helpers/engine.js');
const { data, freeze, plain } = require('../helpers/boards.js');
const { clearable, scene, crumble, KITS } = require('../helpers/brute.js');
const { solidData, wildBoard, partsOf, hasFarTwins } = require('../helpers/walls.js');
const { RAINBOW, isRainbow, paintData, wildStart, rainbowScene, hasSameSize } = require('../helpers/rainbow.js');

const Dopa = loadPoolEngine(); // 材料の盤（通常200・ドパモード100）で確かめる
const J = Dopa.judge;
const B = Dopa.board;
const NONE = { hammer: 0, bomb: 0, rocket: 0 };
const NORMAL = Dopa.boards.normal.map((d) => ({ d, board: freeze(B.fromData(d)), n: d.blocks.length }));
const byId = (id) => NORMAL.find(({ d }) => d.id === id);

// 決まりの数を仮に変えて呼ぶ（読むのは、呼んだときの config）
function withLimits(limits, run) {
  const usual = { ...Dopa.config.judge };
  Object.assign(Dopa.config.judge, limits);
  try {
    return run();
  } finally {
    Object.assign(Dopa.config.judge, usual);
  }
}
const needAll = (board) => withLimits({ boards: Infinity }, () => J.need(board));

const without = (board, ids) => ({ ...board, blocks: board.blocks.filter((b) => !ids.includes(b.id)) });
// そのアイテムで、いまの盤を1回壊すときの当たり方の全部 [[id…]]
function hitsOf(board, item) {
  const out = [];
  for (const dir of item === 'rocket' ? ['row', 'col'] : [null]) {
    for (let y = 0; y < board.h; y += 1) for (let x = 0; x < board.w; x += 1) out.push(plain(B.targets(board, item, { x, y, dir })));
  }
  return out;
}
const mostHits = (board, item) => Math.max(...hitsOf(board, item).map((ids) => ids.length));

test('200盤：ちょうど足りる手数（ブロック ＋ 下ごしらえの最少）では false と言わない。1手少なければ、true とは言わない', () => {
  const said = { true: 0, false: 0, null: 0 };
  for (const { d, board, n } of NORMAL) {
    assert.notEqual(J.canClear(board, d.par, NONE), false, d.id);
    for (const items of [{ hammer: 1 }, { bomb: 1 }, { rocket: 1 }]) assert.notEqual(J.canClear(board, d.par, { ...NONE, ...items }), false, d.id);
    const less = J.canClear(board, d.par - 1, NONE);
    assert.notEqual(less, true, d.id);
    said[less] += 1;
    assert.equal(J.canClear(board, n - 1, NONE), false, d.id + '：ブロックの数より少ない');
  }
  assert.ok(said.false >= 180, JSON.stringify(said)); // ほとんどは、その場で気づく
});

test('アイテムなし：下ごしらえの分まで足りなければ false、ちょうどなら true。余裕が deep をこえたら null', () => {
  // 下ごしらえが 0・1・2・3・4 の盤
  for (const setups of [0, 1, 2, 3, 4]) {
    const { board, n } = NORMAL.find(({ d }) => d.setups === setups);
    for (let spare = -1; spare <= 5; spare += 1) {
      const want = spare > 3 ? null : spare >= setups;
      assert.equal(withLimits({ boards: Infinity }, () => J.canClear(board, n + spare, NONE)), want, `下ごしらえ${setups}・余裕${spare}`);
    }
    // 4 でも、deep を上げれば true（null は「調べていない」だけ）
    withLimits({ deep: 9, boards: Infinity }, () => assert.deepEqual([J.canClear(board, n + setups, NONE), J.canClear(board, n + setups - 1, NONE)], [true, false]));
    assert.equal(needAll(board), n + setups);
  }
  // 解けない盤でも止まる（正しい盤では起きない）
  const walled = B.fromData(data(3, 3, [['red', 'right', 0, 2]], [['red', 0, 0, 1, 2], ['blue', 1, 0, 1, 3], ['blue', 2, 0, 1, 3]]));
  assert.equal(J.canClear(walled, 6, NONE), false); // 動かせるのは赤だけで、出口へは行けない
  assert.ok(J.need(walled) > 3);
});

test('ハンマー1つ（手数あり）：どの1個を始めからなくしても届かないときだけ false', () => {
  const kit = { ...NONE, hammer: 1 };
  for (const id of ['n004', 'n005', 'n006', 'n007', 'n008']) {
    const { board, n } = byId(id);
    // どれか1個を壊したあとに要る、いちばん少ない手数。手数0で使えば3手増える
    const best = Math.min(...board.blocks.map((b) => needAll(without(board, [b.id]))));
    assert.ok(best >= n - 1);
    assert.equal(J.canClear(board, best - 3 - 1, kit), false, id);
    assert.equal(J.canClear(board, best - 3, kit), null, id);
    assert.equal(J.canClear(board, n + 4, kit), null, id);
  }
});

test('ほかのアイテム（手数あり）：いまの盤で当たる最大の数を引いても、手数 ＋ 3×アイテムの数 をこえるときだけ false', () => {
  let looked = 0;
  for (const id of ['n005', 'n006', 'n089', 'n091', 'n127', 'n157']) {
    const { board, n } = byId(id);
    for (const items of [{ bomb: 1 }, { rocket: 1 }, { hammer: 2 }, { hammer: 1, bomb: 1 }, { hammer: 1, rocket: 1 }, { bomb: 2 }]) {
      const list = Object.entries(items);
      const count = list.reduce((sum, [, k]) => sum + k, 0);
      const edge = n - list.reduce((sum, [key, k]) => sum + k * mostHits(board, key), 0) - 3 * count;
      const kit = { ...NONE, ...items };
      if (edge >= 1) assert.equal(J.canClear(board, edge, kit), null, `${id} ${JSON.stringify(items)}`);
      if (edge < 2) continue;
      looked += 1;
      assert.equal(J.canClear(board, edge - 1, kit), false, `${id} ${JSON.stringify(items)}`);
    }
  }
  assert.ok(looked >= 15, `見た境目 ${looked}`);
});

test('手数0：アイテムがなければ false。どこに使っても、3手と残りのアイテムで届かないときだけ false。helps は、届くかもしれないものだけ', () => {
  const seen = {};
  for (const d of Dopa.boards.dopa.slice(0, 10)) {
    // ドパモードの盤は、どの順でも下ごしらえなしで消し切れる。だから、1つ使ったあと残り3個までなら届き、4個なら届かない
    for (let n = 1; n <= 12; n += 1) {
      const all = B.fromData(d);
      const board = freeze(without(all, all.blocks.slice(n).map((b) => b.id)));
      assert.equal(J.canClear(board, 0, NONE), false);
      const can = {};
      for (const item of ['hammer', 'bomb', 'rocket']) {
        can[item] = n - mostHits(board, item) <= 3;
        // 置き直しが要る形が残ることはない（抜いても、下ごしらえ0のまま）
        assert.equal(J.canClear(board, 0, { ...NONE, [item]: 1 }), can[item], `${d.id} ${n}個 ${item}`);
        assert.deepEqual(plain(J.helps(board, { ...NONE, [item]: 1 })), can[item] ? [item] : []);
        seen[item + can[item]] = true;
      }
      // 2つ持っているとき：どちらかを先に使って、確かに届くものは、必ず helps に入る
      const both = plain(J.helps(board, { hammer: 1, bomb: 1, rocket: 0 }));
      assert.equal(both.length === 0, J.canClear(board, 0, { hammer: 1, bomb: 1, rocket: 0 }) === false);
      if (can.bomb) assert.ok(both.includes('bomb'));
      if (can.hammer) assert.ok(both.includes('hammer'));
    }
  }
  assert.equal(Object.keys(seen).length, 6, '3つとも、届く・届かないの両方を見た');
});

// 1回の判定で調べる盤は300まで。list は [{ board, n }]。打ち切った回数を返す
function countBoards(list) {
  // vm の中の Set に入れた盤を数える（調べる盤は、必ず名前を Set に入れる）
  const { prototype } = Dopa.util.clone.constructor('return Set')();
  const { add } = prototype;
  let count = 0;
  let most = 0;
  let cut = 0;
  prototype.add = function (value) {
    count += 1;
    return add.call(this, value);
  };
  try {
    for (const { board, n } of list) {
      for (const [items, spare] of [[NONE, 3], [{ ...NONE, hammer: 1 }, 0], [{ ...NONE, hammer: 1 }, 2]]) {
        count = 0;
        const answer = J.canClear(board, n + spare, items);
        most = Math.max(most, count);
        if (count === 300) {
          assert.equal(answer, null);
          cut += 1;
        }
        const turned = { ...board, blocks: [...board.blocks].reverse() };
        assert.equal(J.canClear(turned, n + spare, items), answer, 'ブロックの並びによらない');
      }
    }
  } finally {
    prototype.add = add;
  }
  assert.equal(most, 300);
  return cut;
}

test('打ち切り：調べる盤は、1回の判定で多くても300。こえたら false と言わずに null。同じ場面はいつも同じ答えで、盤は書き換えない', () => {
  assert.ok(countBoards(NORMAL.filter((_, i) => i % 4 === 0)) > 0);
  // 上限を0にすれば、下ごしらえを調べられない
  const { board, n } = byId('n006');
  assert.deepEqual([J.canClear(board, n + 2, NONE), withLimits({ boards: 0 }, () => J.canClear(board, n + 2, NONE))], [false, null]);
});

test('need：要る手数は、確かに言える数。上限で打ち切っても、本当の数より多くは言わない', () => {
  for (const boards of [1, 5, 30, 300]) {
    for (const { d, board, n } of NORMAL.filter((_, i) => i % 16 === 0)) {
      const need = withLimits({ boards }, () => J.need(board));
      assert.ok(need >= n && need <= d.par, `${d.id} ${boards}`);
      // 判定が「足りない」と言った手数より、必ず多い
      for (const spare of [0, 1, 2, 3]) if (withLimits({ boards }, () => J.canClear(board, n + spare, NONE)) === false) assert.ok(need > n + spare);
    }
  }
});

test('総当たりとくらべる（30場面。3,000場面は long.js）：本当に届く場面を、1つも false と言わない', () => {
  const rng = Dopa.rng.create('judge-brute');
  const seen = { true: 0, false: 0 };
  while (seen.true + seen.false < 30) {
    const { board, moves, items } = scene(Dopa, rng);
    const truth = clearable(Dopa, board, moves, items, 200);
    if (truth === null) continue;
    seen[truth] += 1;
    const said = J.canClear(board, moves, items);
    assert.notEqual(said, !truth, JSON.stringify([truth, moves, items, plain(board)]));
  }
  assert.ok(seen.true >= 10 && seen.false >= 4, JSON.stringify(seen));
});

// ---- かべのある盤（docs/api.md 11.3節、docs/backlog.md T-506 の条件2） ----

const line = (n, cellOf) => Array.from({ length: n }, (_, i) => cellOf(i));

test('かべ：同じ種類の2個が、かべの両側にいても、まだ消し切れる回を終わらせない（docs/api.md 11.3節の例1・例2。左右の反転と、ブロックの並びの逆でも同じ）', () => {
  // 例1：アイテムなしで解ける正しい盤。1×2 の赤が1つずつ、かべの左右にいて、どちらもまっすぐ上がれば出る
  const one = data(5, 6, [['red', 'top', 0, 3]], [['red', 0, 4, 1, 2], ['red', 2, 4, 1, 2]], line(5, (i) => [1, i + 1]));
  // 例2：かべで上下に分かれていて、上の赤は壊すしかない
  const two = data(5, 6, [['red', 'bottom', 0, 2]], [['red', 0, 0, 1, 1], ['red', 4, 5, 1, 1]], line(5, (i) => [i, 2]));
  for (const flip of [false, true]) {
    for (const turned of [false, true]) {
      const read = (d) => {
        assert.deepEqual(plain(B.problems(d)), []);
        const board = plain(B.fromData(d, { flip }));
        return freeze(turned ? { ...board, blocks: [...board.blocks].reverse() } : board);
      };
      const first = read(one);
      assert.equal(clearable(Dopa, first, 2, NONE), true);
      assert.equal(J.canClear(first, 2, NONE), true);
      assert.equal(J.need(first), 2);
      assert.equal(J.canClear(first, 1, NONE), false);
      const second = read(two);
      const kit = { ...NONE, hammer: 1 };
      assert.equal(clearable(Dopa, second, 1, kit), true);
      assert.equal(J.canClear(second, 1, kit), null); // アイテムがあって手数が1以上なら、届くときも null（3.3節）
      assert.equal(J.canClear(second, 1, NONE), false);
      assert.equal(J.canClear(second, 3, NONE), false, 'かべの向こうからは、置き直しても出られない');
      // 手数0：上を壊せば3手増えて、下が出る
      assert.equal(J.canClear(second, 0, kit), true);
      assert.deepEqual(plain(J.helps(second, kit)), ['hammer']);
    }
  }
});

test('かべ：総当たりとくらべる（120場面。3,000場面は long.js）：本当に届く場面を、1つも false と言わない', () => {
  const rng = Dopa.rng.create('judge-walls');
  const seen = { true: 0, false: 0, said: 0, split: 0, twins: 0 };
  while (seen.true + seen.false < 120) {
    const items = { ...NONE, ...rng.pick(KITS) };
    const moves = rng.int(4);
    const { board } = crumble(Dopa, rng, wildBoard(Dopa, rng), moves, items);
    const truth = clearable(Dopa, board, moves, items, 300);
    if (truth === null) continue;
    const said = J.canClear(board, moves, items);
    assert.notEqual(said, !truth, JSON.stringify([truth, moves, items, plain(board)]));
    if (moves === 0) assert.equal(J.helps(board, items).length === 0, said === false);
    seen[truth] += 1;
    if (said === false) seen.said += 1;
    if (partsOf(board) > 1) seen.split += 1;
    if (hasFarTwins(Dopa, board)) seen.twins += 1;
  }
  assert.ok(seen.true >= 60 && seen.false >= 10 && seen.said >= seen.false * 0.8 && seen.split >= 20 && seen.twins >= 10, JSON.stringify(seen));
});

test('かべのある盤：ちょうど足りる手数では false と言わない。need は、下ごしらえの最少の数まで。調べる盤は、ここでも300まで', async () => {
  const { findSetups } = await import('../../tools/boards.mjs');
  const rng = Dopa.rng.create('judge-solid');
  const list = [];
  let no = 0;
  for (let i = 0; i < 30; i += 1) {
    const { data: d, board, setups, moves } = solidData(Dopa, findSetups, rng, Dopa.boards.normal);
    list.push({ board: freeze(plain(board)), n: d.blocks.length });
    assert.equal(needAll(board), d.par);
    assert.ok(J.need(board) <= d.par);
    if (setups && J.canClear(board, d.par - 1, NONE) === false) no += 1;
    // 解き方のどの手のあとでも、残りの手数で届く
    let now = board;
    moves.forEach(({ id, to }, k) => {
      assert.notEqual(J.canClear(now, d.par - k, NONE), false);
      now = B.move(now, id, to).board;
    });
    assert.equal(now.blocks.length, 0);
  }
  assert.ok(no >= 8, `1手少ないと気づいた ${no}`);
  assert.ok(countBoards(list) > 0);
});

// ---- にじのある盤（docs/api.md 11.10節、docs/backlog.md T-513 の条件2・3・8） ----

test('にじ：ブロックの1種類として、正しく数える（番号か、表の大きさの、どちらかを直し忘れると落ちる）', () => {
  const exits = [['red', 'top', 0, 2], ['blue', 'bottom', 0, 2]];
  const shapes = [[1, 1], [1, 2], [2, 1], [2, 2], [1, 3], [3, 1]];
  for (const [w, h] of shapes) {
    // 1個だけ。横3マスは、どの出口にも収まらないので、壊すしかない
    const one = freeze(plain(B.fromData(data(5, 6, exits, [[RAINBOW, 1, 2, w, h]]))));
    const fits = w < 3;
    assert.equal(J.canClear(one, 1, NONE), fits, `${w}×${h}`);
    if (fits) assert.equal(J.need(one), 1);
    for (const item of ['hammer', 'bomb', 'rocket']) {
      assert.equal(J.canClear(one, 0, { ...NONE, [item]: 1 }), true, `${w}×${h} ${item}`);
      assert.deepEqual(plain(J.helps(one, { ...NONE, [item]: 1 })), [item]);
    }
  }
  // 上の出口はにじがふさいでいて、赤は出られない。先ににじが出れば、赤も出る
  const front = freeze(plain(B.fromData(data(3, 3, exits.slice(0, 1), [['red', 0, 2, 1, 1], [RAINBOW, 0, 1, 2, 1], ['red', 2, 0, 1, 3]]))));
  assert.equal(clearable(Dopa, front, 3, NONE), true);
  assert.deepEqual([J.canClear(front, 3, NONE), J.canClear(front, 2, NONE), J.need(front)], [true, false, 3]);
  // 同じ大きさの赤とにじは、別の種類：赤は、右の出口からは出られない。にじは出られる
  const wall = Array.from({ length: 6 }, (_, y) => [2, y]);
  const cut = (color) => freeze(plain(B.fromData(data(5, 6, [['red', 'top', 0, 2], ['blue', 'right', 0, 2]], [['red', 0, 4, 1, 1], [color, 3, 4, 1, 1], [RAINBOW, 4, 4, 1, 1], ['blue', 3, 2, 1, 1]], wall))));
  assert.deepEqual([J.canClear(cut(RAINBOW), 4, NONE), J.canClear(cut('red'), 4, NONE)], [true, false]);
});

test('にじ：総当たりとくらべる（200場面。3,000場面は long.js）：本当に届く場面を、1つも false と言わない。黙ってもいない', () => {
  const rng = Dopa.rng.create('judge-rainbow');
  const seen = { true: 0, false: 0, said: 0, same: 0, red: 0 };
  for (let i = 0; seen.true + seen.false < 200; i += 1) {
    const { board, moves, items } = rainbowScene(Dopa, rng, i % 4 === 3 ? B.fromData(rng.pick(Dopa.boards.normal)) : wildStart(Dopa, rng, i % 2 === 0));
    assert.ok(board.blocks.some(isRainbow));
    const truth = clearable(Dopa, board, moves, items, 300);
    if (truth === null) continue;
    const said = J.canClear(board, moves, items);
    assert.notEqual(said, !truth, JSON.stringify([truth, moves, items, plain(board)]));
    if (moves === 0) assert.equal(J.helps(board, items).length === 0, said === false);
    seen[truth] += 1;
    if (said === false) seen.said += 1;
    if (hasSameSize(board)) seen.same += 1;
    if (hasSameSize(board, 'red')) seen.red += 1;
  }
  assert.ok(seen.true >= 100 && seen.false >= 15 && seen.said >= seen.false * 0.8 && seen.same >= 60 && seen.red >= 20, JSON.stringify(seen));
});

test('にじのある盤：ちょうど足りる手数では false と言わない。need は、下ごしらえの最少の数まで。調べる盤は、ここでも300まで', async () => {
  const { findSetups } = await import('../../tools/boards.mjs');
  const rng = Dopa.rng.create('judge-rainbow-solid');
  const list = [];
  let no = 0;
  for (let i = 0; i < 40; i += 1) {
    // 下ごしらえの多い盤から作る（にじで、少なくなりやすい）。半分は、かべもある
    const source = i % 2 ? solidData(Dopa, findSetups, rng, Dopa.boards.normal).data : rng.pick(Dopa.boards.normal.filter((d) => d.setups >= 3));
    const board = freeze(plain(B.fromData(paintData(rng, plain(source), 1 + rng.int(3)))));
    const { setups, moves } = findSetups(Dopa, board, { max: source.setups });
    const par = board.blocks.length + setups;
    list.push({ board, n: board.blocks.length });
    assert.equal(needAll(board), par);
    assert.ok(J.need(board) <= par);
    if (setups && J.canClear(board, par - 1, NONE) === false) no += 1;
    let now = board;
    moves.forEach(({ id, to }, k) => {
      assert.notEqual(J.canClear(now, par - k, NONE), false);
      now = B.move(now, id, to).board;
    });
    assert.equal(now.blocks.length, 0);
  }
  assert.ok(no >= 10, `1手少ないと気づいた ${no}`);
  assert.ok(countBoards(list) > 0);
});

test('ドパモードでは、判定を1度も呼ばない（手数を数えないので、終わりにならない）', () => {
  const other = loadEngine();
  for (const key of Object.keys(other.judge)) other.judge[key] = () => assert.fail(key + ' を呼んだ');
  const [row] = other.sim.many({ n: 1, mode: 'dopa', player: 'random' });
  assert.equal(row.cleared, true);
  assert.throws(() => other.sim.many({ n: 1, mode: 'normal', player: 'random' }), /canClear を呼んだ/);
});
