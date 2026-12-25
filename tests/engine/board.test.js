'use strict';
// 規則の層 Dopa.board のテスト（企画書3・4・7節、docs/api.md 3.1節・6節、docs/backlog.md T-109）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine } = require('../helpers/engine.js');
const { data, freeze, plain, randomData } = require('../helpers/boards.js');

const Dopa = loadEngine();
const B = Dopa.board;

// ブロックの id は、並べた順の番号
const mk = (w, h, exits, blocks) => freeze(plain(B.fromData(data(w, h, exits, blocks))));
const last = (list) => list[list.length - 1];
const at = (board, id) => {
  const b = board.blocks.find((v) => v.id === id);
  return b ? [b.x, b.y] : null;
};
const ids = (board) => plain(board.blocks.map((b) => b.id));
// 出口から遠く、何の役もしないブロック（盤が空にならないように置く）
const FAR = ['green', 4, 5, 1, 1];
const GREEN = ['green', 'left', 0, 2];

// ---- 動かす ----

test('reach：空いたマスを曲がって進める。盤の端とほかのブロックを越えない', () => {
  // 0 は左上。1 と 2 が壁になって、右の列へは下を回らないと行けない
  const b = mk(3, 3, [['red', 'right', 0, 2], ['blue', 'left', 0, 3]], [
    ['red', 0, 0, 1, 1],
    ['blue', 1, 0, 1, 2],
  ]);
  const cells = plain(B.reach(b, 0)).map((p) => [p.x, p.y, p.steps, p.exit]);
  assert.deepEqual(cells, [
    [0, 0, 0, false],
    [0, 1, 1, false],
    [0, 2, 2, false],
    [1, 2, 3, false],
    [2, 2, 4, false], // 出口（右の辺の 0〜1）の範囲の外
    [2, 1, 5, true],
    [2, 0, 6, true],
  ]);
});

test('reach：大きいブロックは、体が入るすき間だけを通れる', () => {
  const b = mk(4, 3, [['red', 'right', 0, 2], ['blue', 'left', 0, 3]], [
    ['red', 0, 0, 2, 2],
    ['blue', 2, 2, 1, 1],
  ]);
  assert.deepEqual(plain(B.reach(b, 0)).map((p) => [p.x, p.y]), [[0, 0], [1, 0], [0, 1], [2, 0]]);
});

test('path：最短の道順（両端を含む）。同じ長さなら上 → 右 → 下 → 左の順に先のもの。from からも取れる', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2], GREEN], [['red', 1, 4, 1, 1], FAR]);
  assert.deepEqual(plain(B.path(b, 0, { x: 2, y: 3 })), [{ x: 1, y: 4 }, { x: 1, y: 3 }, { x: 2, y: 3 }]);
  assert.deepEqual(plain(B.path(b, 0, { x: 0, y: 5 })), [{ x: 1, y: 4 }, { x: 1, y: 5 }, { x: 0, y: 5 }]);
  assert.deepEqual(plain(B.path(b, 0, { x: 3, y: 0 }, { x: 4, y: 0 })), [{ x: 4, y: 0 }, { x: 3, y: 0 }]);
  assert.deepEqual(plain(B.path(b, 0, { x: 1, y: 4 })), [{ x: 1, y: 4 }]);
  assert.equal(B.path(b, 0, { x: 4, y: 5 }), null, 'ほかのブロックの上');
  assert.equal(B.path(b, 0, { x: 5, y: 0 }), null, '盤の外');
  assert.equal(B.path(b, 0, { x: 0, y: 0 }, { x: 4, y: 5 }), null, '始めがほかのブロックの上');
  assert.equal(B.path(b, 9, { x: 0, y: 0 }), null, '知らない id');
});

test('move：行けないマスは unreachable、出口の前でないいまのマスは samePlace、知らない id は unknownBlock（例外にしない）', () => {
  const b = mk(3, 3, [['red', 'top', 0, 2], ['blue', 'left', 0, 3]], [
    ['red', 0, 2, 1, 1],
    ['blue', 0, 1, 3, 1],
  ]);
  assert.deepEqual(plain(B.move(b, 0, { x: 0, y: 0 })), { error: 'unreachable' }, '出口の前でも、壁の向こう');
  assert.deepEqual(plain(B.move(b, 0, { x: 0, y: 1 })), { error: 'unreachable' }, 'ブロックの上');
  assert.deepEqual(plain(B.move(b, 0, { x: -1, y: 2 })), { error: 'unreachable' });
  assert.deepEqual(plain(B.move(b, 0, { x: 0.5, y: 2 })), { error: 'unreachable' });
  assert.deepEqual(plain(B.move(b, 0)), { error: 'unreachable' });
  assert.deepEqual(plain(B.move(b, 0, { x: 0, y: 2 })), { error: 'samePlace' });
  assert.deepEqual(plain(B.move(b, 7, { x: 0, y: 2 })), { error: 'unknownBlock' });
  assert.deepEqual(plain(B.tap(b, 7)), { error: 'unknownBlock' });
  assert.deepEqual(plain(B.reach(b, 7)), []);
  assert.equal(B.exitFrom(b, 7), null);
});

test('move：出口の前でないマスなら置くだけ。道が空いていて出口の範囲に入っていても、辺に着いていなければ出ない', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2], GREEN], [['red', 3, 4, 1, 1], FAR]);
  const r = B.move(b, 0, { x: 4, y: 3 });
  assert.deepEqual(plain(r.steps), [
    { type: 'blockMoved', id: 0, path: [{ x: 3, y: 4 }, { x: 3, y: 3 }, { x: 4, y: 3 }], by: 'drag' },
  ]);
  assert.equal(r.out, false);
  assert.deepEqual(at(r.board, 0), [4, 3]);
  assert.deepEqual(at(b, 0), [3, 4], 'もとの盤は変わらない');
  for (const y of [1, 2, 5]) {
    const near = B.move(b, 0, { x: 1, y });
    assert.equal(near.out, false, `出口の列の y ${y}`);
    assert.deepEqual(at(near.board, 0), [1, y]);
  }
  assert.equal(B.move(b, 0, { x: 1, y: 0 }).out, true, '対照：辺に着けば出る');
});

test('move：出口の前へ引くと、そのブロックだけが出る（blockMoved → blockOut）。中身が docs/api.md 6節のとおり', () => {
  const b = mk(5, 6, [['red', 'top', 1, 2], GREEN], [['red', 3, 1, 2, 1], FAR, ['red', 1, 1, 1, 1], ['red', 0, 0, 1, 1]]);
  const r = B.move(b, 0, { x: 1, y: 0 });
  assert.deepEqual(plain(r.steps), [
    { type: 'blockMoved', id: 0, path: [{ x: 3, y: 1 }, { x: 3, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 0 }], by: 'drag' },
    { type: 'blockOut', id: 0, color: 'red', x: 1, y: 0, w: 2, h: 1, side: 'top', out: { x: 1, y: -1 }, last: false },
  ]);
  assert.equal(r.out, true);
  assert.deepEqual(plain(r.board.blocks), plain(b.blocks).slice(1), 'くっついた同じ色も、道の開いた同じ色も、そのまま');
});

test('move：始めから出口の前にいれば、いまのマスのままでも出る。最後の1個なら last', () => {
  const b = mk(5, 6, [['red', 'left', 2, 2]], [['red', 0, 2, 3, 2]]);
  const r = B.move(b, 0, { x: 0, y: 2 });
  assert.deepEqual(plain(r.steps), [
    { type: 'blockMoved', id: 0, path: [{ x: 0, y: 2 }], by: 'drag' },
    { type: 'blockOut', id: 0, color: 'red', x: 0, y: 2, w: 3, h: 2, side: 'left', out: { x: -3, y: 2 }, last: true },
  ]);
  assert.deepEqual(ids(r.board), []);
});

// ---- 出口の前 ----

test('exitFrom：4つの辺のどれでも、まっすぐ出切った位置を返す', () => {
  const cases = [
    ['top', { x: 1, y: 0 }, { x: 1, y: -2 }],
    ['right', { x: 4, y: 2 }, { x: 5, y: 2 }],
    ['bottom', { x: 1, y: 4 }, { x: 1, y: 6 }],
    ['left', { x: 0, y: 2 }, { x: -1, y: 2 }],
  ];
  for (const [side, spot, out] of cases) {
    const b = mk(5, 6, [['red', side, 1, 3], ['green', side === 'left' ? 'right' : 'left', 0, 2]], [['red', 2, 2, 1, 2], FAR]);
    assert.equal(B.exitFrom(b, 0), null, '始めのマスは辺に着いていない');
    assert.deepEqual(plain(B.exitFrom(b, 0, spot)), { side, out }, side);
    assert.deepEqual(plain(last(B.move(b, 0, spot).steps)).out, out);
  }
});

test('出口の前でない：違う色の出口、幅（左右の出口では高さ）がはみ出す、辺に着いていない。どれも reach の exit が false で、引いても出ない', () => {
  const check = (exits, blocks, spot, want, why) => {
    const b = mk(5, 6, exits, blocks);
    assert.equal(plain(B.reach(b, 0)).find((p) => p.x === spot.x && p.y === spot.y).exit, want, why);
    assert.equal(B.exitFrom(b, 0, spot) !== null, want, why);
    assert.equal(B.move(b, 0, spot).out, want, why);
  };
  const wide = [['red', 1, 2, 2, 1], FAR];
  check([['red', 'top', 1, 2], GREEN], wide, { x: 1, y: 0 }, true, '対照：3つともそろう');
  check([['blue', 'top', 1, 2], ['red', 'bottom', 0, 2], GREEN], wide, { x: 1, y: 0 }, false, '色が違う');
  check([['red', 'top', 2, 2], GREEN], wide, { x: 1, y: 0 }, false, '左にはみ出す');
  check([['red', 'top', 0, 2], GREEN], wide, { x: 1, y: 0 }, false, '右にはみ出す');
  check([['red', 'top', 1, 2], GREEN], wide, { x: 1, y: 1 }, false, '辺に着いていない');
  const tall = [['red', 1, 1, 1, 3], FAR];
  const right = ['green', 'right', 0, 2];
  check([['red', 'left', 2, 3], right], tall, { x: 0, y: 2 }, true, '対照');
  check([['red', 'left', 2, 2], right], tall, { x: 0, y: 2 }, false, '高さがはみ出す');
  check([['red', 'left', 2, 3], right], tall, { x: 1, y: 2 }, false, '辺に着いていない');
});

test('exitFrom の at：そのマスにいるとしたとき。置けないマスなら null', () => {
  const b = mk(5, 6, [['red', 'top', 3, 2], GREEN], [['red', 0, 2, 1, 1], ['green', 3, 0, 1, 1]]);
  assert.equal(B.exitFrom(b, 0), null);
  assert.deepEqual(plain(B.exitFrom(b, 0, { x: 4, y: 0 })), { side: 'top', out: { x: 4, y: -1 } });
  assert.equal(B.exitFrom(b, 0, { x: 3, y: 0 }), null, 'ほかのブロックの上');
  assert.equal(B.exitFrom(b, 0, { x: 3, y: -1 }), null, '盤の外');
});

// ---- タップ ----

test('タップ：道があれば、押したブロック1個だけが、いちばん近い出口の前まで走って出る。くっついた同じ色は残る', () => {
  const b = mk(5, 6, [['red', 'right', 0, 2], ['blue', 'left', 3, 3]], [
    ['red', 0, 4, 1, 1], // 0：押す
    ['red', 0, 5, 2, 1], // 1：0 の下にくっついている
    ['blue', 1, 4, 1, 1], // 2：0 がどくと、左へ道が開く
    ['red', 4, 0, 1, 1], // 3：始めから出口の前
  ]);
  const r = B.tap(b, 0);
  const steps = plain(r.steps);
  assert.deepEqual(steps.map((s) => [s.type, s.id]), [['blockMoved', 0], ['blockOut', 0]]);
  assert.equal(steps[0].by, 'tap');
  assert.deepEqual([steps[0].path[0], last(steps[0].path), steps[0].path.length], [{ x: 0, y: 4 }, { x: 4, y: 1 }, 8]);
  assert.deepEqual(steps[1], { type: 'blockOut', id: 0, color: 'red', x: 4, y: 1, w: 1, h: 1, side: 'right', out: { x: 5, y: 1 }, last: false });
  assert.equal(r.out, true);
  assert.deepEqual(plain(r.board.blocks), plain(b.blocks).slice(1));
});

test('タップ：もう出口の前にいたら、path はいまのマス1つだけ', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2], GREEN], [['red', 1, 0, 1, 1], FAR]);
  assert.deepEqual(plain(B.tap(b, 0).steps[0]), { type: 'blockMoved', id: 0, path: [{ x: 1, y: 0 }], by: 'tap' });
});

test('じゃまなブロック：重なる数の少ない道 → 短い道 → 上右下左の順に選ぶ。同じ色も、じゃまに数える', () => {
  // まっすぐ上は2個、右へよけると1個
  const few = mk(3, 6, [['red', 'top', 0, 3], ['green', 'right', 0, 2], ['blue', 'left', 0, 2]], [
    ['red', 0, 5, 1, 1],
    ['green', 0, 3, 1, 1],
    ['green', 0, 1, 1, 1],
    ['blue', 1, 2, 1, 2],
    ['blue', 1, 0, 1, 1],
    ['green', 2, 0, 1, 3],
  ]);
  assert.deepEqual(plain(B.tap(few, 0)), { blocked: true, blockers: [5] });
  // 横いっぱいの壁。左の1と右の2のどちらを通っても1個ずつなら、短いほう
  const short = mk(5, 6, [['red', 'top', 0, 2], ['green', 'right', 0, 2]], [['red', 0, 4, 1, 2], ['green', 0, 2, 3, 1], ['green', 3, 2, 2, 1]]);
  assert.deepEqual(plain(B.tap(short, 0)).blockers, [1]);
  // 上も左も1個ずつで、同じ長さ。上が先。上のじゃまは同じ色
  const same = mk(5, 6, [['red', 'top', 0, 2], ['green', 'right', 0, 2]], [['red', 4, 5, 1, 1], ['green', 3, 5, 1, 1], ['red', 4, 4, 1, 1]]);
  assert.deepEqual(plain(B.tap(same, 0)).blockers, [2]);
});

test('じゃまなブロック：出口に収まらないブロックや、出口のない色では、例外にせず空の配列', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2], GREEN], [['red', 0, 3, 3, 1], FAR]);
  assert.deepEqual(plain(B.tap(b, 0)), { blocked: true, blockers: [] });
  const noExit = freeze({ w: 3, h: 3, exits: [], blocks: [{ id: 0, color: 'red', x: 0, y: 0, w: 1, h: 1 }] });
  assert.deepEqual(plain(B.tap(noExit, 0)), { blocked: true, blockers: [] });
});

// ---- アイテム ----

test('area：ハンマーは1マス、バクダンは3×3マスで、盤の外は切る。盤の外のマス・知らないアイテムは null', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2]], [['red', 2, 2, 1, 1]]);
  assert.deepEqual(plain(B.area(b, 'hammer', { x: 4, y: 5 })), { x: 4, y: 5, w: 1, h: 1 });
  const cases = [
    [2, 3, { x: 1, y: 2, w: 3, h: 3 }],
    [0, 0, { x: 0, y: 0, w: 2, h: 2 }],
    [4, 5, { x: 3, y: 4, w: 2, h: 2 }],
    [4, 2, { x: 3, y: 1, w: 2, h: 3 }],
    [1, 5, { x: 0, y: 4, w: 3, h: 2 }],
  ];
  for (const [x, y, want] of cases) assert.deepEqual(plain(B.area(b, 'bomb', { x, y })), want);
  for (const spot of [{ x: -1, y: 0 }, { x: 5, y: 0 }, { x: 0, y: 6 }, { x: 0.5, y: 0 }, {}, undefined]) {
    assert.equal(B.area(b, 'bomb', spot), null);
    assert.deepEqual(plain(B.targets(b, 'bomb', spot)), []);
  }
  for (const item of ['broom', 'constructor', undefined]) assert.equal(B.area(b, item, { x: 2, y: 2 }), null);
});

test('ハンマー：そのマスのブロック1個を壊す。道が開いたブロックも、くっついた同じ色も、出ない', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2], ['green', 'right', 4, 2]], [
    ['red', 0, 0, 1, 1], // 0：出口の前
    ['green', 0, 1, 2, 2], // 1：壊す
    ['red', 1, 3, 1, 1], // 2：1 がなくなると道が開く
    ['green', 2, 2, 1, 1], // 3：1 にくっついた同じ色
  ]);
  const r = B.useItem(b, 'hammer', { x: 1, y: 2 });
  assert.deepEqual(plain(r.steps), [{ type: 'blockBroken', id: 1, color: 'green', x: 0, y: 1, w: 2, h: 2, last: false }]);
  assert.deepEqual(plain(r.board.blocks), plain(b.blocks).filter((v) => v.id !== 1));
});

test('バクダン：3×3マスに1マスでもかかるブロックを、id の小さい順に全部壊す。空いたマスもねらえる', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2], ['green', 'right', 0, 2]], [
    ['green', 2, 2, 3, 1], // 0：1マスだけかかる
    ['red', 0, 0, 1, 1], // 1：角
    ['green', 3, 0, 1, 1], // 2：範囲のすぐ外
    ['red', 0, 3, 1, 1], // 3：範囲のすぐ外
  ]);
  const r = B.useItem(b, 'bomb', { x: 1, y: 1 });
  assert.deepEqual(plain(r.steps).map((s) => [s.type, s.id, s.last]), [['blockBroken', 0, false], ['blockBroken', 1, false]]);
  assert.deepEqual(ids(r.board), [2, 3]);
});

test('ロケット：area は盤の端から端までの1列。向きの間違いと盤の外は null', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2]], [['red', 2, 2, 1, 1]]);
  for (const x of [0, 2, 4]) {
    for (const y of [0, 3, 5]) {
      assert.deepEqual(plain(B.area(b, 'rocket', { x, y, dir: 'row' })), { x: 0, y, w: 5, h: 1 });
      assert.deepEqual(plain(B.area(b, 'rocket', { x, y, dir: 'col' })), { x, y: 0, w: 1, h: 6 });
    }
  }
  for (const dir of [undefined, null, '', 'up', 'constructor']) {
    assert.equal(B.area(b, 'rocket', { x: 2, y: 2, dir }), null);
    assert.deepEqual(plain(B.targets(b, 'rocket', { x: 2, y: 2, dir })), []);
    assert.deepEqual(plain(B.useItem(b, 'rocket', { x: 2, y: 2, dir })), { error: 'noTarget' });
  }
  for (const spot of [{ x: 5, y: 2 }, { x: 2, y: -1 }]) assert.equal(B.area(b, 'rocket', { ...spot, dir: 'row' }), null);
});

test('ロケット：1列に1マスでもかかるブロックを全部壊す。ほかのブロックは、道が開いても動かない。かかるものがなければ noTarget', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2], ['green', 'right', 4, 2]], [
    ['red', 0, 0, 1, 1], // 0：列の外（出口の前）
    ['green', 0, 1, 2, 2], // 1：下の1マス分だけ、横の列 y=2 にかかる
    ['red', 0, 3, 1, 1], // 2：1 がなくなると道が開く
    ['green', 4, 2, 1, 1], // 3：横の列の右の端
    ['green', 4, 5, 1, 1], // 4：縦の列 x=4 の下の端
  ]);
  const use = (x, y, dir) => plain(B.useItem(b, 'rocket', { x, y, dir }));
  const row = use(2, 2, 'row'); // 選んだマスは空いていてよい
  assert.deepEqual(row.steps.map((s) => [s.type, s.id, s.last]), [['blockBroken', 1, false], ['blockBroken', 3, false]]);
  assert.deepEqual(row.board.blocks, plain(b.blocks).filter((v) => ![1, 3].includes(v.id)));
  assert.deepEqual(use(4, 0, 'col').steps.map((s) => s.id), [3, 4]);
  assert.deepEqual(use(0, 5, 'col').steps.map((s) => s.id), [0, 1, 2]);
  assert.deepEqual(use(2, 4, 'row'), { error: 'noTarget' });
  assert.deepEqual(use(3, 0, 'col'), { error: 'noTarget' });
});

test('アイテム：壊れるものがなければ noTarget、知らないアイテムは noItem。盤の外は noTarget', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2], GREEN], [['red', 2, 0, 1, 1], FAR]);
  assert.deepEqual(plain(B.useItem(b, 'hammer', { x: 0, y: 0 })), { error: 'noTarget' });
  assert.deepEqual(plain(B.useItem(b, 'bomb', { x: 0, y: 4 })), { error: 'noTarget' });
  assert.deepEqual(plain(B.useItem(b, 'bomb', { x: 5, y: 5 })), { error: 'noTarget' }, '隣にブロックがあっても、盤の外は選べない');
  assert.deepEqual(plain(B.useItem(b, 'hammer')), { error: 'noTarget' });
  assert.deepEqual(plain(B.useItem(b, 'broom', { x: 2, y: 0 })), { error: 'noItem' });
});

test('アイテム：全部壊して消し切ったら、最後の blockBroken だけに last が付く', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2]], [['red', 3, 3, 1, 1], ['red', 3, 4, 1, 1]]);
  assert.deepEqual(plain(B.useItem(b, 'bomb', { x: 3, y: 3 }).steps).map((s) => s.last), [false, true]);
});

// ---- 盤のデータ ----

test('fromData：左右の反転と色の入れ替え。2回反転すると元に戻る', () => {
  const d = data(5, 6, [['red', 'top', 1, 2], ['blue', 'left', 0, 3]], [['red', 0, 0, 2, 1], ['blue', 2, 1, 1, 2]]);
  const b = plain(B.fromData(d));
  assert.deepEqual(b.blocks[1], { id: 1, color: 'blue', x: 2, y: 1, w: 1, h: 2 });
  assert.deepEqual(b.exits[0], { color: 'red', side: 'top', at: 1, len: 2 });
  const f = plain(B.fromData(d, { flip: true, colors: { red: 'green', blue: 'red' } }));
  assert.deepEqual(f.exits, [{ color: 'green', side: 'top', at: 2, len: 2 }, { color: 'red', side: 'right', at: 0, len: 3 }]);
  assert.deepEqual(f.blocks.map((v) => [v.color, v.x, v.y, v.w, v.h]), [['green', 3, 0, 2, 1], ['red', 2, 1, 1, 2]]);
  // 反転した盤でも、出口の前のマスの数は同じ
  const flat = B.fromData(d);
  const flipped = B.fromData(d, { flip: true });
  assert.equal(B.reach(flat, 1).filter((p) => p.exit).length, B.reach(flipped, 1).filter((p) => p.exit).length);
});

test('problems：正しい盤は空。1か所ずつ崩すと、必ず見つける', () => {
  const good = () => data(5, 6, [['red', 'top', 1, 2], ['blue', 'left', 0, 3]], [['red', 0, 0, 2, 1], ['blue', 2, 1, 1, 3], ['blue', 3, 1, 3 - 1, 1]]);
  assert.deepEqual(plain(B.problems(good())), []);
  const broken = {
    盤の大きさがない: (d) => delete d.w,
    出口がない: (d) => delete d.exits,
    知らない色の出口: (d) => (d.exits[0][0] = 'pink'),
    同じ色の出口が2つ: (d) => d.exits.push(['red', 'bottom', 0, 2]),
    知らない辺: (d) => (d.exits[0][1] = 'up'),
    出口の幅が1: (d) => (d.exits[0][3] = 1),
    出口の幅が4: (d) => (d.exits[0][3] = 4),
    出口がはみ出す: (d) => (d.exits[0][2] = 4),
    出口が重なる: (d) => d.exits.push(['green', 'top', 2, 2]) && d.blocks.push(['green', 0, 5, 1, 1]),
    使えない大きさ: (d) => (d.blocks[1] = ['blue', 2, 1, 1, 4]),
    ブロックがはみ出す: (d) => (d.blocks[0][1] = 4),
    ブロックが重なる: (d) => (d.blocks[0] = ['red', 2, 1, 2, 1]),
    小数の位置: (d) => (d.blocks[0][1] = 0.5),
    出口のない色のブロック: (d) => d.blocks.push(['green', 0, 5, 1, 1]),
    ブロックのない色の出口: (d) => d.exits.push(['green', 'right', 0, 2]),
    出口に収まらない横幅: (d) => (d.blocks[0] = ['red', 0, 5, 3, 1]),
    出口に収まらない高さ: (d) => (d.exits[1][3] = 2),
  };
  for (const [name, breakIt] of Object.entries(broken)) {
    const d = good();
    breakIt(d);
    assert.ok(B.problems(d).length > 0, name);
  }
  for (const v of [null, undefined, {}, { w: 5, h: 6, exits: [null], blocks: [null] }]) assert.ok(B.problems(v).length > 0);
});

// ---- でたらめな盤で、いつも成り立つこと ----

const rng = Dopa.rng.create('board.test');
const RANDOM = Array.from({ length: 150 }, (_, i) => {
  const size = [{ w: 5, h: 6, colors: 3 }, { w: 6, h: 7, colors: 4 }][i % 2];
  return freeze(plain(B.fromData(randomData(Dopa, rng, { ...size, fill: rng.float(0.5, 0.85) }))));
});
const others = (board, gone) => plain(board.blocks).filter((v) => !gone.includes(v.id));

test('1つの操作で変わるのは1個だけ：引く・タップのあと、動かした以外のブロックは数も位置も同じ', () => {
  const seen = { put: 0, out: 0, tapped: 0, blocked: 0 };
  for (const b of RANDOM) {
    for (const block of b.blocks) {
      for (const p of B.reach(b, block.id)) {
        const r = plain(B.move(b, block.id, p));
        assert.equal(B.exitFrom(b, block.id, p) !== null, p.exit);
        assert.equal(B.path(b, block.id, p).length, p.steps + 1);
        if (p.steps === 0 && !p.exit) {
          assert.deepEqual(r, { error: 'samePlace' });
          continue;
        }
        assert.equal(r.out, p.exit);
        assert.deepEqual(r.steps.map((s) => [s.type, s.id]), [['blockMoved', block.id], ['blockOut', block.id]].slice(0, p.exit ? 2 : 1));
        assert.deepEqual(others(r.board, [block.id]), others(b, [block.id]));
        assert.deepEqual(at(r.board, block.id), p.exit ? null : [p.x, p.y]);
        seen[p.exit ? 'out' : 'put'] += 1;
      }
      const t = plain(B.tap(b, block.id));
      const goal = plain(B.reach(b, block.id)).find((p) => p.exit);
      assert.equal(Boolean(t.blocked), !goal);
      seen[goal ? 'tapped' : 'blocked'] += 1;
      if (!goal) continue;
      assert.deepEqual(t.board.blocks, others(b, [block.id]));
      assert.deepEqual([t.steps[0].path.length, t.steps[1].x, t.steps[1].y, t.steps.length], [goal.steps + 1, goal.x, goal.y, 2]);
    }
  }
  assert.ok(seen.put + seen.out > 2000 && seen.out > 200 && seen.tapped > 200 && seen.blocked > 200, JSON.stringify(seen));
});

test('アイテム：全部のマスで、targets は area にかかるブロックと一致し、壊したもの以外は変わらない。blockOut は出ない', () => {
  for (const b of RANDOM.slice(0, 60)) {
    for (let y = 0; y < b.h; y += 1) {
      for (let x = 0; x < b.w; x += 1) {
        for (const [item, dx, dy, dir] of [['hammer', 0, 0], ['bomb', 1, 1], ['rocket', 9, 0, 'row'], ['rocket', 0, 9, 'col']]) {
          // テストの側では、マスを1つずつ数える
          const hit = new Set();
          let cells = 0;
          for (let cy = y - dy; cy <= y + dy; cy += 1) {
            for (let cx = x - dx; cx <= x + dx; cx += 1) {
              if (cx < 0 || cy < 0 || cx >= b.w || cy >= b.h) continue;
              cells += 1;
              for (const v of b.blocks) if (cx >= v.x && cx < v.x + v.w && cy >= v.y && cy < v.y + v.h) hit.add(v.id);
            }
          }
          const a = B.area(b, item, { x, y, dir });
          assert.deepEqual([a.x, a.y, a.w * a.h], [Math.max(0, x - dx), Math.max(0, y - dy), cells]);
          const want = [...hit].sort((p, q) => p - q);
          assert.deepEqual(plain(B.targets(b, item, { x, y, dir })), want);
          const r = plain(B.useItem(b, item, { x, y, dir }));
          if (!want.length) {
            assert.deepEqual(r, { error: 'noTarget' });
            continue;
          }
          assert.deepEqual(r.steps.map((s) => [s.type, s.id]), want.map((id) => ['blockBroken', id]));
          assert.deepEqual(r.board.blocks, others(b, want));
        }
      }
    }
  }
});

test('詰みがない：置き直しても、来た道を戻せば元の盤になる', () => {
  let seen = 0;
  for (const b of RANDOM) {
    for (const block of b.blocks) {
      // 始めから出口の前にいるブロックは、戻すと出る（消えるだけで、損はない）
      if (B.exitFrom(b, block.id)) continue;
      for (const p of B.reach(b, block.id).filter((v) => v.steps > 0 && !v.exit)) {
        assert.deepEqual(plain(B.move(B.move(b, block.id, p).board, block.id, block).board), b);
        seen += 1;
      }
    }
  }
  assert.ok(seen > 500, `見たのは ${seen} 手`);
});

test('じゃまなブロック：1つ以上あり、全部どけると出る。それより少ない数では、どのブロックをどけても出ない', () => {
  const opens = (b, id, gone) => !B.tap(freeze({ ...plain(b), blocks: others(b, gone) }), id).blocked;
  const sizes = {};
  for (const b of RANDOM) {
    for (const { id } of b.blocks) {
      const r = plain(B.tap(b, id));
      if (!r.blocked) continue;
      const n = r.blockers.length;
      sizes[n] = (sizes[n] || 0) + 1;
      assert.ok(n > 0 && new Set(r.blockers).size === n && !r.blockers.includes(id), 'じゃまなブロックが1つもない');
      assert.ok(opens(b, id, r.blockers));
      const rest = ids(b).filter((v) => v !== id);
      if (n > 1) for (const one of rest) assert.ok(!opens(b, id, [one]), `${one} だけで出る`);
      if (n === 3 && sizes[3] <= 20) rest.forEach((p, i) => rest.slice(i + 1).forEach((q) => assert.ok(!opens(b, id, [p, q]), `${p} と ${q} で出る`)));
    }
  }
  assert.ok(sizes[1] > 50 && sizes[2] > 50 && sizes[3] > 10, JSON.stringify(sizes));
});

test('同じ盤と操作なら、いつも同じ結果。ブロックの並び順にもよらない', () => {
  for (const b of RANDOM) {
    const shuffled = freeze({ ...plain(b), blocks: rng.shuffle(plain(b.blocks)) });
    for (const block of b.blocks) {
      const once = plain(B.tap(b, block.id));
      assert.deepEqual(plain(B.tap(b, block.id)), once);
      const other = plain(B.tap(shuffled, block.id));
      assert.deepEqual(other.steps || other.blockers, once.steps || once.blockers);
      assert.deepEqual(plain(B.reach(shuffled, block.id)), plain(B.reach(b, block.id)));
      assert.deepEqual(plain(B.useItem(shuffled, 'bomb', block).steps), plain(B.useItem(b, 'bomb', block).steps));
    }
  }
});

test('view の盤（飾りの付いた盤）をそのまま渡せる', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2], GREEN], [['red', 3, 4, 1, 1], FAR]);
  const view = freeze({ ...plain(b), exits: plain(b.exits).map((e) => ({ mark: '●', ...e })), blocks: plain(b.blocks).map((v) => ({ mark: '●', ...v })) });
  assert.deepEqual(plain(B.reach(view, 0)), plain(B.reach(b, 0)));
  assert.deepEqual(plain(B.tap(view, 0).steps), plain(B.tap(b, 0).steps));
});

test('Dopa.board にあるのは、docs/api.md 3.1節の関数だけ', () => {
  assert.deepEqual(Object.keys(B).sort(), ['area', 'exitFrom', 'fromData', 'move', 'path', 'problems', 'reach', 'tap', 'targets', 'useItem']);
});
