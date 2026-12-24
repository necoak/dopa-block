'use strict';
// 規則の層 Dopa.board のテスト（企画書3・4・7節、docs/api.md 3.1節・6節、docs/backlog.md T-102）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine } = require('../helpers/engine.js');
const { data, freeze, plain, randomData } = require('../helpers/boards.js');

const Dopa = loadEngine();
const B = Dopa.board;

// ブロックの id は、並べた順の番号
const mk = (w, h, exits, blocks) => freeze(plain(B.fromData(data(w, h, exits, blocks))));
const outs = (r) => plain(r.steps).filter((s) => s.type === 'blockOut');
const outIds = (r) => outs(r).map((s) => s.id);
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

test('move：行けないマスは unreachable、同じマスは samePlace、知らない id は unknownBlock（例外にしない）', () => {
  const b = mk(3, 3, [['red', 'top', 0, 2], ['blue', 'left', 0, 3]], [
    ['red', 0, 2, 1, 1],
    ['blue', 0, 1, 3, 1],
  ]);
  assert.deepEqual(plain(B.move(b, 0, { x: 0, y: 0 })), { error: 'unreachable' }); // 壁の向こう
  assert.deepEqual(plain(B.move(b, 0, { x: 0, y: 1 })), { error: 'unreachable' }); // ブロックの上
  assert.deepEqual(plain(B.move(b, 0, { x: -1, y: 2 })), { error: 'unreachable' });
  assert.deepEqual(plain(B.move(b, 0, { x: 0.5, y: 2 })), { error: 'unreachable' });
  assert.deepEqual(plain(B.move(b, 0)), { error: 'unreachable' });
  assert.deepEqual(plain(B.move(b, 0, { x: 0, y: 2 })), { error: 'samePlace' });
  assert.deepEqual(plain(B.move(b, 7, { x: 0, y: 2 })), { error: 'unknownBlock' });
  assert.deepEqual(plain(B.tap(b, 7)), { error: 'unknownBlock' });
  assert.deepEqual(plain(B.reach(b, 7)), []);
  assert.equal(B.exitFrom(b, 7), null);
});

test('move：動いただけなら blockMoved（道順つき）だけで、chain は 0', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2], GREEN], [['red', 3, 4, 1, 1], FAR]);
  const r = B.move(b, 0, { x: 4, y: 3 });
  assert.deepEqual(plain(r.steps), [
    { type: 'blockMoved', id: 0, path: [{ x: 3, y: 4 }, { x: 3, y: 3 }, { x: 4, y: 3 }], by: 'drag' },
  ]);
  assert.equal(r.chain, 0);
  assert.deepEqual(at(r.board, 0), [4, 3]);
  assert.deepEqual(at(b, 0), [3, 4], 'もとの盤は変わらない');
});

// ---- 出られる ----

test('exitFrom：4つの辺のどれでも、まっすぐ出切った位置を返す', () => {
  const cases = [
    ['top', { x: 1, y: -2 }],
    ['right', { x: 5, y: 2 }],
    ['bottom', { x: 1, y: 6 }],
    ['left', { x: -1, y: 2 }],
  ];
  for (const [side, out] of cases) {
    const b = mk(5, 6, [['red', side, 1, 3], ['green', side === 'left' ? 'right' : 'left', 0, 2]], [['red', 1, 2, 1, 2], FAR]);
    assert.deepEqual(plain(B.exitFrom(b, 0)), { side, out }, side);
  }
});

test('出られない：違う色の出口、幅（左右の出口では高さ）が収まらない、道がふさがれている', () => {
  const blocks = [['red', 1, 2, 2, 1], FAR];
  assert.ok(B.exitFrom(mk(5, 6, [['red', 'top', 1, 2], GREEN], blocks), 0), '対照：3つともそろえば出られる');
  // 色：同じ場所に、違う色の出口
  assert.equal(B.exitFrom(mk(5, 6, [['blue', 'top', 1, 2], ['red', 'bottom', 3, 2], GREEN], blocks), 0), null);
  // 幅：1マスずれている（範囲に収まらない）
  assert.equal(B.exitFrom(mk(5, 6, [['red', 'top', 2, 2], GREEN], blocks), 0), null);
  assert.equal(B.exitFrom(mk(5, 6, [['red', 'top', 0, 2], GREEN], blocks), 0), null);
  // 高さ：左右の出口では、高さが収まらないと出られない
  const tall = [['red', 1, 2, 1, 3], FAR];
  assert.ok(B.exitFrom(mk(5, 6, [['red', 'left', 2, 3], ['green', 'right', 0, 2]], tall), 0), '対照');
  assert.equal(B.exitFrom(mk(5, 6, [['red', 'left', 2, 2], ['green', 'right', 0, 2]], tall), 0), null);
  // 道：1マスだけふさがっている
  const exits = [['red', 'top', 1, 2], GREEN];
  assert.equal(B.exitFrom(mk(5, 6, exits, [...blocks, ['green', 2, 0, 1, 1]]), 0), null);
  // 同じ色でも、道をふさぐ
  assert.equal(B.exitFrom(mk(5, 6, exits, [...blocks, ['red', 2, 0, 1, 1]]), 0), null);
  // 道の外なら、じゃまにならない
  assert.ok(B.exitFrom(mk(5, 6, exits, [...blocks, ['green', 3, 0, 1, 1]]), 0));
});

test('exitFrom の at：そのマスにいるとしたとき。置けないマスなら null', () => {
  const b = mk(5, 6, [['red', 'top', 3, 2], GREEN], [['red', 0, 2, 1, 1], ['green', 3, 3, 1, 1]]);
  assert.equal(B.exitFrom(b, 0), null);
  assert.deepEqual(plain(B.exitFrom(b, 0, { x: 4, y: 4 })), { side: 'top', out: { x: 4, y: -1 } });
  assert.equal(B.exitFrom(b, 0, { x: 3, y: 4 }), null, '3,3 にじゃまがいる');
  assert.equal(B.exitFrom(b, 0, { x: 3, y: 3 }), null, 'ほかのブロックの上');
  assert.equal(B.exitFrom(b, 0, { x: 3, y: -1 }), null, '盤の外');
});

test('move：出口の前で離すと出る。イベントの中身が docs/api.md 6節のとおり', () => {
  const b = mk(5, 6, [['red', 'top', 1, 2], GREEN], [['red', 3, 2, 2, 1], FAR]);
  const r = B.move(b, 0, { x: 1, y: 2 });
  assert.equal(r.chain, 1);
  assert.deepEqual(ids(r.board), [1]);
  assert.deepEqual(outs(r), [
    {
      type: 'blockOut', id: 0, color: 'red', x: 1, y: 2, w: 2, h: 1,
      n: 1, wave: 1, cause: 'self', lead: null, via: null, side: 'top', out: { x: 1, y: -1 }, last: false,
    },
  ]);
});

// ---- つれだし ----

test('つれだし：辺でくっついた同じ色は、何個つながっていても全部出る。斜めと、違う色の向こうは出ない', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2], ['blue', 'right', 0, 2]], [
    ['red', 0, 3, 1, 1], // 0：引いて、(0,1) で離す
    ['red', 1, 1, 3, 1], // 1：出口より大きい。0 に右からくっつく
    ['red', 3, 2, 1, 2], // 2：1 の下
    ['red', 4, 4, 1, 1], // 3：2 の斜め
    ['blue', 1, 2, 1, 1], // 4
    ['red', 1, 3, 1, 1], // 5：4 をはさんで 1 の下（0 には、始めのマスでだけくっついている）
  ]);
  const r = B.move(b, 0, { x: 0, y: 1 });
  assert.deepEqual(outs(r).map((s) => [s.id, s.n, s.wave, s.cause, s.lead, s.via, s.side, s.out && s.out.y]), [
    [0, 1, 1, 'self', null, null, 'top', -1],
    [1, 2, 1, 'carried', 0, 0, 'top', null],
    [2, 3, 1, 'carried', 0, 1, 'top', null],
  ]);
  assert.deepEqual(ids(r.board), [3, 4, 5]);
});

test('つれだしの順：くっついている段数の少ない順 → id の小さい順。via は、元に近い相手のうち id の小さいもの', () => {
  const b = mk(5, 6, [['red', 'top', 2, 2], ['green', 'bottom', 0, 2]], [
    ['red', 1, 3, 1, 1], // 0：2段め（2 と 1 の両方にくっつく）
    ['red', 1, 2, 1, 1], // 1：1段め
    ['red', 2, 3, 1, 1], // 2：1段め
    ['red', 2, 2, 1, 1], // 3：引かれずに、道が開いて出る（元）
    ['green', 2, 0, 1, 1], // 4：道をふさいでいる
    FAR,
  ]);
  const r = B.move(b, 4, { x: 4, y: 0 });
  assert.deepEqual(outs(r).map((s) => [s.id, s.cause, s.lead, s.via]), [
    [3, 'opened', null, null],
    [1, 'carried', 3, 3],
    [2, 'carried', 3, 3],
    [0, 'carried', 3, 1],
  ]);
});

test('引いたときは、離したマスでくっついた仲間が出る。始めのマスでだけくっついていた同じ色は出ない（Q-2）', () => {
  const b = mk(5, 6, [['red', 'top', 3, 2], ['blue', 'right', 3, 2]], [
    ['red', 1, 4, 1, 1], // 0：引く
    ['red', 0, 4, 1, 1], // 1：始めのマスでくっついている
    ['red', 3, 3, 1, 1], // 2：離すマス (4,3) の左でくっつく
    ['blue', 3, 2, 1, 1], // 3：2 の道をふさぐ
  ]);
  const r = B.move(b, 0, { x: 4, y: 3 });
  assert.deepEqual(outs(r).map((s) => [s.id, s.cause, s.wave]), [[0, 'self', 1], [2, 'carried', 1]]);
  assert.deepEqual(ids(r.board), [1, 3]);
});

test('alone：つれだしなしで解く（move と resolve）', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2], ['green', 'bottom', 3, 2]], [
    ['red', 0, 3, 1, 1],
    ['red', 2, 2, 1, 1],
    ['red', 1, 1, 1, 1],
    ['green', 1, 0, 1, 1],
  ]);
  assert.deepEqual(outIds(B.move(b, 0, { x: 0, y: 1 })), [0, 2]);
  assert.deepEqual(outIds(B.move(b, 0, { x: 0, y: 1 }, { alone: true })), [0]);
  const c = mk(5, 6, [['red', 'top', 0, 2], GREEN], [['red', 1, 1, 1, 1], ['red', 2, 1, 1, 1], FAR]);
  assert.deepEqual(outIds(B.resolve(c)), [0, 1]);
  assert.deepEqual(outIds(B.resolve(c, { alone: true })), [0]);
});

// ---- 連鎖 ----

test('連鎖：道が開いたブロックが次の段（wave）で出る。n は通し、面の最後の1個だけ last が true', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2], ['blue', 'left', 2, 2], ['yellow', 'left', 4, 2]], [
    ['yellow', 3, 5, 1, 1], // 0：3 がどくまで出られない
    ['red', 0, 3, 1, 1], // 1：引く。2 の道をふさいでいる
    ['blue', 1, 3, 1, 1], // 2
    ['blue', 2, 3, 1, 1], // 3：2 とくっついている
    ['red', 1, 5, 1, 1], // 4：0 の道をふさぐ。5 と 2 がどくまで上に出られない
    ['blue', 1, 4, 1, 1], // 5：4 の上。2 の仲間
  ]);
  const r = B.move(b, 1, { x: 0, y: 2 });
  assert.deepEqual(outs(r).map((s) => [s.id, s.n, s.wave, s.cause, s.lead, s.last]), [
    [1, 1, 1, 'self', null, false],
    [2, 2, 1, 'opened', null, false], // 1 がどいたので、1段めに道が開いている
    [3, 3, 1, 'carried', 2, false],
    [5, 4, 1, 'carried', 2, false],
    [4, 5, 2, 'opened', null, false],
    [0, 6, 3, 'opened', null, true],
  ]);
  assert.equal(r.chain, 6);
  assert.deepEqual(ids(r.board), []);
});

test('1段の中の順：操作したブロック → 出口に近い → id の小さい順。つれだしに入ったものは1回だけ', () => {
  const b = mk(5, 6, [['red', 'top', 0, 3], GREEN], [
    ['red', 0, 1, 1, 1], // 0：道は空く
    ['red', 2, 0, 1, 1], // 1：いちばん出口に近い
    ['red', 1, 5, 1, 1], // 2：引く
    ['red', 0, 2, 1, 1], // 3：0 の下（つれだし）
    FAR,
  ]);
  const r = B.move(b, 2, { x: 1, y: 4 });
  assert.deepEqual(outs(r).map((s) => [s.id, s.cause, s.lead]), [
    [2, 'self', null],
    [1, 'opened', null],
    [0, 'opened', null],
    [3, 'carried', 0],
  ]);
  // 自分でも出られるブロックが、先のつれだしに入る：つれだしとして1回だけ
  const c = mk(5, 6, [['red', 'top', 0, 3], GREEN], [['red', 1, 3, 1, 1], ['red', 0, 3, 1, 1], ['red', 2, 5, 1, 1], FAR]);
  const s = B.move(c, 2, { x: 2, y: 3 });
  assert.deepEqual(outs(s).map((o) => [o.id, o.n, o.cause, o.via]), [[2, 1, 'self', null], [0, 2, 'carried', 2], [1, 3, 'carried', 0]]);
});

test('引いたブロックが1段めに出ず、あとの段で出たときは opened', () => {
  // 3 を右へどけると、2 が出て、1 が出て、最後に、先に寄せておいた 0 が出る
  const b = mk(5, 6, [['red', 'top', 0, 2], ['blue', 'left', 0, 2], ['green', 'right', 2, 2]], [
    ['red', 0, 3, 1, 1], // 0：1 の道をふさいでいたのをどけて、2 の下へ
    ['blue', 1, 1, 1, 1], // 1
    ['red', 0, 1, 1, 1], // 2：1 の道をふさぐ
    ['green', 0, 0, 1, 1], // 3：2 の道をふさぐ
    FAR,
  ]);
  const one = B.move(b, 0, { x: 1, y: 3 });
  assert.equal(one.chain, 0);
  const two = B.move(one.board, 3, { x: 4, y: 0 });
  assert.deepEqual(outs(two).map((s) => [s.id, s.wave, s.cause]), [[2, 1, 'opened'], [1, 2, 'opened'], [0, 3, 'opened']]);
});

// ---- タップ ----

test('タップ：くっついた塊ごと出る。走った先が離れていても、押したときのマスで見る（Q-1）', () => {
  const b = mk(5, 6, [['red', 'right', 0, 2], ['blue', 'left', 3, 3]], [
    ['red', 0, 4, 1, 1], // 0：押す。(4,1) まで走る
    ['red', 0, 5, 2, 1], // 1：0 の下
    ['red', 2, 5, 1, 1], // 2：1 の右
    ['blue', 2, 4, 1, 1], // 3：0 と 1 と 2 が出ると、左へ出られる
  ]);
  const r = B.tap(b, 0);
  const steps = plain(r.steps);
  assert.equal(steps[0].type, 'blockMoved');
  assert.equal(steps[0].by, 'tap');
  assert.equal(steps[0].id, 0);
  assert.deepEqual(steps[0].path[0], { x: 0, y: 4 });
  const stop = steps[0].path[steps[0].path.length - 1];
  assert.deepEqual(stop, { x: 0, y: 1 }, '出られる、いちばん少ないマスで止まる');
  assert.deepEqual(outs(r).map((s) => [s.id, s.n, s.wave, s.cause, s.lead, s.via, s.x, s.y, s.side]), [
    [0, 1, 1, 'self', null, null, 0, 1, 'right'], // 走って止まったマス
    [1, 2, 1, 'carried', 0, 0, 0, 5, 'right'], // 元のマス
    [2, 3, 1, 'carried', 0, 1, 2, 5, 'right'],
    [3, 4, 2, 'opened', null, null, 2, 4, 'left'],
  ]);
  assert.equal(outs(r)[3].last, true);
});

test('タップ：もう出口の前にいたら、path はいまのマス1つだけ', () => {
  // 触らなくても出られる形（規則だけを見るための盤）
  const b = mk(5, 6, [['red', 'top', 0, 2], GREEN], [['red', 0, 3, 1, 1], FAR]);
  assert.deepEqual(plain(B.tap(b, 0).steps[0]), { type: 'blockMoved', id: 0, path: [{ x: 0, y: 3 }], by: 'tap' });
});

test('タップ：押したブロックに道がなくても、仲間に道があれば塊ごと出る。どれを押しても同じ組が1段めに出る（D-012(2)）', () => {
  const b = mk(5, 6, [['red', 'left', 0, 3], ['green', 'right', 3, 3]], [
    ['red', 4, 5, 1, 1], // 0：囲まれて動けない
    ['red', 4, 4, 1, 1], // 1：道がある
    ['red', 4, 3, 1, 1], // 2：道がある。1 より近い
    ['green', 3, 5, 1, 1], // 3
  ]);
  const pressed0 = B.tap(b, 0);
  assert.equal(plain(pressed0.steps[0]).id, 2, 'steps の少ない仲間が走る');
  assert.deepEqual(outs(pressed0).map((s) => [s.id, s.cause, s.via, s.wave]), [
    [2, 'self', null, 1],
    [1, 'carried', 2, 1],
    [0, 'carried', 1, 1],
    [3, 'opened', null, 2],
  ]);
  const pressed1 = B.tap(b, 1);
  assert.equal(plain(pressed1.steps[0]).id, 1, '押したブロックに道があれば、遠くてもそれが走る');
  for (const id of [0, 1, 2]) {
    const wave1 = outs(B.tap(b, id)).filter((s) => s.wave === 1);
    assert.deepEqual(wave1.map((s) => s.id).sort(), [0, 1, 2]);
  }
});

test('タップ：steps が同じ仲間なら、id の小さいほうが走る', () => {
  const b = mk(5, 6, [['red', 'top', 1, 3], ['green', 'left', 4, 2]], [
    ['green', 0, 4, 1, 1], // 0
    ['red', 0, 5, 1, 1], // 1：道がない（押す）
    ['red', 1, 5, 3, 1], // 2：1 と 3 の間。横3マスで、上の 4・5 がじゃま
    ['red', 4, 5, 1, 1], // 3：道がある
    ['green', 1, 4, 1, 1], // 4
    ['green', 3, 4, 1, 1], // 5
  ]);
  const r = B.tap(b, 1);
  assert.equal(plain(r.steps[0]).id, 3);
  // 左右対称の形：1 と 2 が、どちらも同じ steps。押した 0 は動けない
  const c = mk(5, 6, [['red', 'top', 1, 3], ['green', 'left', 4, 2]], [
    ['red', 1, 5, 3, 1],
    ['red', 0, 5, 1, 1],
    ['red', 4, 5, 1, 1],
    ['green', 1, 4, 1, 1],
    ['green', 3, 4, 1, 1],
  ]);
  const steps = [1, 2].map((id) => plain(B.reach(c, id)).find((p) => p.exit).steps);
  assert.equal(steps[0], steps[1], '対照：steps が同じ');
  assert.equal(plain(B.tap(c, 0).steps[0]).id, 1);
});

test('タップ：走った先で初めてくっつく同じ色は、つれだしにならない。道があれば2段めに自分で出る', () => {
  const exits = [['red', 'top', 1, 2], ['green', 'bottom', 0, 2]];
  // 0 は (4,3) から左へ走り、(2,3) で止まる。1 は (2,4) で、止まったところで初めてくっつく
  const run = ['red', 4, 3, 1, 1];
  const near = ['red', 2, 4, 1, 1];
  const open = B.tap(mk(5, 6, exits, [run, near, ['green', 4, 5, 1, 1]]), 0);
  assert.deepEqual([outs(open)[0].x, outs(open)[0].y], [2, 3]);
  assert.deepEqual(outs(open).map((o) => [o.id, o.wave, o.cause, o.lead]), [[0, 1, 'self', null], [1, 2, 'opened', null]]);
  // 道が開いていなければ、残る（1 は横2マスで、出口の範囲からはみ出している）
  const shut = B.tap(mk(5, 6, exits, [run, ['red', 2, 4, 2, 1], ['green', 4, 5, 1, 1]]), 0);
  assert.deepEqual([outs(shut)[0].x, outs(shut)[0].y], [2, 3]);
  assert.deepEqual(outs(shut).map((o) => o.id), [0]);
  assert.deepEqual(ids(shut.board), [1, 2]);
});

test('タップ：塊のどれにも道がなければ、じゃまなブロックだけを返す', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2], ['green', 'right', 0, 2], ['blue', 'left', 4, 2]], [
    ['red', 0, 4, 1, 2], // 0
    ['green', 0, 2, 3, 1], // 1：横いっぱいの壁（左）
    ['green', 3, 2, 2, 1], // 2：壁（右）
    ['blue', 1, 4, 1, 1], // 3：じゃまではない
  ]);
  const r = plain(B.tap(b, 0));
  assert.deepEqual(r, { blocked: true, blockers: [1] });
});

test('じゃまなブロック：重なる回数の少ない道 → 短い道の順に選ぶ', () => {
  // まっすぐ上は2個、右へよけると1個
  const b = mk(3, 6, [['red', 'top', 0, 3], ['green', 'right', 0, 2], ['blue', 'left', 0, 2]], [
    ['red', 0, 5, 1, 1],
    ['green', 0, 3, 1, 1],
    ['green', 0, 1, 1, 1],
    ['blue', 1, 2, 1, 2],
    ['blue', 1, 0, 1, 1],
    ['green', 2, 0, 1, 3],
  ]);
  assert.deepEqual(plain(B.tap(b, 0)).blockers, [5]);
});

test('じゃまなブロック：塊の仲間が入るのは、仲間をよける道がないときだけ', () => {
  // 押した 0 のまっすぐ上には仲間の 1 がいる。1 の道を選ぶので、仲間は入らない
  const b = mk(3, 4, [['red', 'top', 0, 2], ['green', 'right', 0, 2]], [
    ['red', 0, 3, 1, 1],
    ['red', 0, 2, 1, 1],
    ['green', 0, 1, 3, 1],
    ['green', 1, 2, 1, 2],
  ]);
  assert.deepEqual(plain(B.tap(b, 0)).blockers, [2]);
  // 仲間（1）と緑1個を通る道より、仲間をよけて緑2個を通る道を選ぶ。1 自身の道は緑3個
  const c = mk(4, 4, [['red', 'top', 0, 3], ['green', 'bottom', 0, 2]], [
    ['red', 0, 3, 1, 1],
    ['red', 0, 2, 3, 1],
    ['green', 0, 1, 1, 1],
    ['green', 1, 1, 1, 1],
    ['green', 2, 1, 1, 1],
    ['green', 3, 1, 1, 1],
    ['green', 3, 2, 1, 1],
  ]);
  for (const id of [0, 1]) assert.deepEqual(plain(B.tap(c, id)).blockers, [6, 5], '通る順');
});

test('じゃまなブロック：引いて互いの出口をふさいだ形では、仲間どうしがじゃまになる（D-012(3)）', () => {
  // どちらも縦2マスで、出口（右の 2〜3）に収まるには、相手のマスに入るしかない
  const b = mk(5, 6, [['red', 'right', 2, 2]], [['red', 4, 1, 1, 2], ['red', 4, 3, 1, 2]]);
  assert.deepEqual(plain(B.tap(b, 0)), { blocked: true, blockers: [1] });
  assert.deepEqual(plain(B.tap(b, 1)), { blocked: true, blockers: [0] });
  // 引けばほどける
  const loose = B.move(b, 0, { x: 3, y: 1 });
  assert.equal(loose.chain, 0);
  const one = B.tap(loose.board, 1);
  assert.deepEqual(outIds(one), [1]);
  assert.deepEqual(outIds(B.tap(one.board, 0)), [0]);
});

test('じゃまなブロック：出口に収まらないブロックだけの塊では、例外にせず空の配列', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2], GREEN], [['red', 0, 3, 3, 1], FAR]);
  assert.deepEqual(plain(B.tap(b, 0)), { blocked: true, blockers: [] });
  const noExit = freeze({ w: 3, h: 3, exits: [], blocks: [{ id: 0, color: 'red', x: 0, y: 0, w: 1, h: 1 }] });
  assert.deepEqual(plain(B.tap(noExit, 0)), { blocked: true, blockers: [] });
});

test('タップ（alone）：押したブロックに道があるときだけ、それ1個が1段めに出る', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2], ['green', 'right', 0, 2]], [
    ['red', 4, 5, 1, 1],
    ['red', 4, 4, 1, 1],
    ['green', 3, 5, 1, 1],
  ]);
  assert.equal(B.tap(b, 0, { alone: true }).blocked, true);
  assert.deepEqual(plain(B.tap(b, 0, { alone: true })).blockers, [1], '仲間（1）も、ほかのブロックとして数える。上も左も1個ずつ・同じ長さなので、上が先');
  assert.deepEqual(outIds(B.tap(b, 1, { alone: true })), [1]);
  // 2段めからも、つれだしなし：道が開いた青（1・3）は自分で出て、くっついただけの青（2）は残る
  const c = mk(5, 6, [['red', 'top', 0, 2], ['blue', 'left', 2, 2]], [['red', 1, 4, 1, 1], ['blue', 2, 3, 1, 1], ['blue', 3, 4, 1, 1], ['blue', 3, 3, 1, 1], ['red', 1, 3, 1, 1]]);
  assert.deepEqual(outIds(B.tap(c, 4)), [4, 0, 1, 3, 2]);
  assert.deepEqual(outIds(B.tap(c, 4, { alone: true })), [4, 1, 0, 3], '段の中は出口に近い順');
});

// ---- アイテム ----

test('ハンマー：そのマスのブロック1個を壊す。壊した数は chain に入らない', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2], ['green', 'right', 4, 2]], [
    ['red', 0, 3, 1, 1], // 0
    ['green', 0, 1, 2, 2], // 1：壊す
    ['red', 1, 3, 1, 1], // 2：0 の仲間
  ]);
  assert.deepEqual(plain(B.targets(b, 'hammer', { x: 1, y: 2 })), [1]);
  assert.deepEqual(plain(B.targets(b, 'hammer', { x: 3, y: 2 })), []);
  const r = B.useItem(b, 'hammer', { x: 1, y: 2 });
  assert.deepEqual(plain(r.steps)[0], { type: 'blockBroken', id: 1, color: 'green', x: 0, y: 1, w: 2, h: 2, last: false });
  assert.deepEqual(outs(r).map((s) => [s.id, s.n, s.wave, s.cause, s.lead, s.last]), [
    [0, 1, 1, 'opened', null, false],
    [2, 2, 1, 'carried', 0, true],
  ]);
  assert.equal(r.chain, 2);
  assert.deepEqual(ids(r.board), []);
});

test('バクダン：3×3マスに1マスでもかかるブロックを全部壊す。空いたマスも、盤の端もねらえる', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2], ['green', 'right', 0, 2]], [
    ['red', 0, 0, 1, 1], // 0：角（1,1 を中心にした範囲の中）
    ['green', 2, 2, 3, 1], // 1：1マスだけかかる
    ['green', 3, 0, 1, 1], // 2：範囲のすぐ外
    ['red', 0, 3, 1, 1], // 3：範囲のすぐ外
  ]);
  assert.deepEqual(plain(B.targets(b, 'bomb', { x: 1, y: 1 })), [0, 1]);
  const r = B.useItem(b, 'bomb', { x: 1, y: 1 });
  assert.deepEqual(plain(r.steps).map((s) => [s.type, s.id]), [['blockBroken', 0], ['blockBroken', 1], ['blockOut', 2], ['blockOut', 3]]); // 2 のほうが出口に近い
  assert.equal(r.chain, 2);
  assert.deepEqual(plain(B.targets(b, 'bomb', { x: 4, y: 0 })), [2], '盤の端');
});

test('アイテム：壊れるものがなければ noTarget、知らないアイテムは noItem。盤の外は noTarget', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2], GREEN], [['red', 2, 0, 1, 1], FAR]);
  assert.deepEqual(plain(B.useItem(b, 'hammer', { x: 0, y: 0 })), { error: 'noTarget' });
  assert.deepEqual(plain(B.useItem(b, 'bomb', { x: 0, y: 4 })), { error: 'noTarget' });
  assert.deepEqual(plain(B.useItem(b, 'bomb', { x: 5, y: 5 })), { error: 'noTarget' }, '隣にブロックがあっても、盤の外は選べない');
  assert.deepEqual(plain(B.useItem(b, 'hammer')), { error: 'noTarget' });
  assert.deepEqual(plain(B.useItem(b, 'broom', { x: 2, y: 0 })), { error: 'noItem' });
  assert.deepEqual(plain(B.targets(b, 'broom', { x: 2, y: 0 })), []);
});

test('アイテム：全部壊して消し切ったら、最後の blockBroken に last が付き、chain は 0', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2]], [['red', 3, 3, 1, 1], ['red', 3, 4, 1, 1]]);
  const r = B.useItem(b, 'bomb', { x: 3, y: 3 });
  assert.deepEqual(plain(r.steps).map((s) => s.last), [false, true]);
  assert.equal(r.chain, 0);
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
  // 反転した盤でも、出られるかと連鎖の数は同じ（左右の道の選び方だけが変わりうる）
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
  const d = randomData(Dopa, rng, { ...size, fill: rng.float(0.5, 0.85) });
  // 触らなくても出るものを先に出しておく
  return freeze(plain(B.resolve(B.fromData(d)).board));
}).filter((b) => b.blocks.length > 1);

test('詰みがない：動かして何も出なければ、来た道を戻せる。盤が勝手に変わることもない', () => {
  let seen = 0;
  for (const b of RANDOM) {
    for (const block of b.blocks) {
      for (const p of B.reach(b, block.id).slice(1)) {
        const r = B.move(b, block.id, p);
        assert.equal(r.error, undefined);
        if (r.chain > 0) continue;
        const back = B.move(r.board, block.id, { x: block.x, y: block.y });
        assert.deepEqual(plain(back.board), b);
        seen += 1;
      }
    }
  }
  assert.ok(seen > 500, `見たのは ${seen} 手`);
});

test('reach の exit と、そこで離したときに引いたブロックが自分で出るかが、いつも合う', () => {
  for (const b of RANDOM.slice(0, 80)) {
    for (const block of b.blocks) {
      for (const p of B.reach(b, block.id).slice(1)) {
        const self = outs(B.move(b, block.id, p)).filter((s) => s.cause === 'self').map((s) => s.id);
        assert.deepEqual(self, p.exit ? [block.id] : []);
        assert.equal(B.exitFrom(b, block.id, p) !== null, p.exit);
        assert.equal(B.path(b, block.id, p).length, p.steps + 1);
      }
    }
  }
});

test('イベントのつじつま：n は1からの通し、消えたものと残りが合う、last は最後だけ、出られるものを残さない', () => {
  for (const b of RANDOM) {
    for (const block of b.blocks) {
      const results = [B.tap(b, block.id), B.useItem(b, 'bomb', block), B.useItem(b, 'hammer', block)];
      for (const r of results.filter((v) => !v.blocked)) {
        const steps = plain(r.steps);
        const o = steps.filter((s) => s.type === 'blockOut');
        const broken = steps.filter((s) => s.type === 'blockBroken');
        assert.deepEqual(o.map((s) => s.n), o.map((_, i) => i + 1));
        assert.equal(r.chain, o.length);
        assert.equal(new Set(o.concat(broken).map((s) => s.id)).size, b.blocks.length - r.board.blocks.length);
        const lasts = o.concat(broken).filter((s) => s.last);
        assert.equal(lasts.length, r.board.blocks.length ? 0 : 1);
        if (lasts.length) assert.equal(lasts[0].id, steps[steps.length - 1].id);
        assert.ok(r.board.blocks.every((v) => B.exitFrom(r.board, v.id) === null));
      }
    }
  }
});

test('タップの塊：どれを押しても同じ組が1段めに出る。出ないときは、じゃまが必ずあり、仲間がいなければ全部どけると塊ごと出る', () => {
  const seen = { out: 0, blocked: 0, mate: 0 };
  // 動かしたあとの盤も見る（仲間どうしが出口をふさぐ形が混ざる）
  const boards = RANDOM.concat(RANDOM.map((b) => {
    let now = b;
    for (let k = 0; k < 6 && now.blocks.length > 1; k += 1) {
      const id = now.blocks[rng.int(now.blocks.length)].id;
      const spots = B.reach(now, id).slice(1).filter((p) => !p.exit);
      if (spots.length) now = B.move(now, id, spots[rng.int(spots.length)]).board;
    }
    return freeze(plain(now));
  }));
  for (const b of boards) {
    const done = new Set();
    for (const block of b.blocks) {
      if (done.has(block.id)) continue;
      // 塊を、テストの側で別に求める
      const clump = [block];
      for (let i = 0; i < clump.length; i += 1) {
        const near = new Set();
        for (let y = clump[i].y; y < clump[i].y + clump[i].h; y += 1) {
          for (let x = clump[i].x; x < clump[i].x + clump[i].w; x += 1) for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) near.add(`${x + dx},${y + dy}`);
        }
        for (const o of b.blocks) {
          if (o.color !== block.color || clump.includes(o)) continue;
          let hit = false;
          for (let y = o.y; y < o.y + o.h; y += 1) for (let x = o.x; x < o.x + o.w; x += 1) hit = hit || near.has(`${x},${y}`);
          if (hit) clump.push(o);
        }
      }
      const group = clump.map((c) => c.id).sort((p, q) => p - q);
      for (const id of group) {
        done.add(id);
        const r = plain(B.tap(b, id));
        const free = clump.filter((c) => B.reach(b, c.id).some((p) => p.exit));
        if (free.length) {
          seen.out += 1;
          const w1 = r.steps.filter((s) => s.wave === 1);
          assert.deepEqual(w1.map((s) => s.id).sort((p, q) => p - q), group);
          assert.deepEqual(w1.map((s) => s.cause), w1.map((_, i) => (i ? 'carried' : 'self')));
          assert.equal(w1[0].id, r.steps[0].id);
          assert.equal(r.steps[0].type, 'blockMoved');
          if (free.some((c) => c.id === id)) assert.equal(w1[0].id, id);
          continue;
        }
        seen.blocked += 1;
        assert.equal(r.blocked, true);
        assert.ok(r.blockers.length > 0, 'じゃまなブロックが1つもない');
        if (r.blockers.some((v) => group.includes(v))) {
          seen.mate += 1;
          continue;
        }
        const cleared = freeze({ ...plain(b), blocks: plain(b.blocks).filter((v) => !r.blockers.includes(v.id)) });
        const again = B.tap(cleared, id);
        assert.deepEqual(outs(again).filter((s) => s.wave === 1).map((s) => s.id).sort((p, q) => p - q), group);
      }
    }
  }
  assert.ok(seen.out > 100 && seen.blocked > 100, JSON.stringify(seen));
});

test('同じ盤と操作なら、いつも同じ steps（順も同じ）。ブロックの並び順にもよらない', () => {
  for (const b of RANDOM) {
    const shuffled = freeze({ ...plain(b), blocks: rng.shuffle(plain(b.blocks)) });
    for (const block of b.blocks) {
      const once = plain(B.tap(b, block.id));
      assert.deepEqual(plain(B.tap(b, block.id)), once);
      const other = plain(B.tap(shuffled, block.id));
      assert.deepEqual(other.steps || other.blockers, once.steps || once.blockers);
      for (const p of B.reach(b, block.id).slice(1)) {
        assert.deepEqual(plain(B.move(shuffled, block.id, p).steps), plain(B.move(b, block.id, p).steps));
      }
    }
  }
});

test('view の盤（飾りの付いた盤）をそのまま渡せる', () => {
  const b = mk(5, 6, [['red', 'top', 0, 2], GREEN], [['red', 3, 4, 1, 1], FAR]);
  const view = freeze({ ...plain(b), exits: plain(b.exits).map((e) => ({ mark: '●', ...e })), blocks: plain(b.blocks).map((v) => ({ mark: '●', ...v })) });
  assert.deepEqual(plain(B.reach(view, 0)), plain(B.reach(b, 0)));
  assert.deepEqual(plain(B.tap(view, 0).steps), plain(B.tap(b, 0).steps));
});
