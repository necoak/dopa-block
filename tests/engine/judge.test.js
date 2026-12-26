'use strict';
// クリア不能の判定 Dopa.judge（docs/api.md 3.3節、企画書4・6節、docs/backlog.md T-306）のテスト。
//
// いちばん大事なのは「まだ消し切れるのに false と言わない」。答え合わせは、判定とは別の計算でする：
// 下ごしらえの数は盤のデータ（tools/boards.mjs が解いた数）、アイテムは規則だけの総当たり（tests/helpers/brute.js）。
// 数の多い答え合わせ（200盤を指し切る・場面1,000・総当たり3,000）は long.js にある。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine, loadPoolEngine } = require('../helpers/engine.js');
const { data, freeze, plain } = require('../helpers/boards.js');
const { clearable, scene } = require('../helpers/brute.js');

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

test('打ち切り：調べる盤は、1回の判定で多くても300。こえたら false と言わずに null。同じ場面はいつも同じ答えで、盤は書き換えない', () => {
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
    for (const { board, n } of NORMAL.filter((_, i) => i % 4 === 0)) {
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
  assert.ok(cut > 0);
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

test('ドパモードでは、判定を1度も呼ばない（手数を数えないので、終わりにならない）', () => {
  const other = loadEngine();
  for (const key of Object.keys(other.judge)) other.judge[key] = () => assert.fail(key + ' を呼んだ');
  const [row] = other.sim.many({ n: 1, mode: 'dopa', player: 'random' });
  assert.equal(row.cleared, true);
  assert.throws(() => other.sim.many({ n: 1, mode: 'normal', player: 'random' }), /canClear を呼んだ/);
});
