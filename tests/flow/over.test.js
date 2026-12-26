'use strict';
// 「まだ消し切れるのに終わらせない」（企画書6節「クリア不能」、D-048）。持ち主：qa。T-309。
// ここは、ふだんの `node --test tests/` の少ない回数。多い回数は over.long.js（node tools/gate.mjs --long）。
// 答えは Dopa.judge を使わずに数える（./truth.js と ./solver.js）。本体は ./over.js。

const test = require('node:test');
const assert = require('node:assert/strict');
const { Dopa, exactMoves, itemSaves, lateItem, kitSaves } = require('./over.js');

test('残りの手数がちょうど足りる場面（始めと途中）では終わらせず、解き方どおりに消し切れる', () => {
  // 下ごしらえ2までの盤だけ（3より多い盤は解き直しに時間がかかる。over.long.js が200盤の全部を見る）
  const tally = exactMoves(Dopa.boards.normal.filter((d) => d.setups <= 2).filter((_, i) => i % 8 === 3), 1, 'over-exact');
  assert.ok(tally['ちょうどの場面'] >= 14 && tally['1手少ない→false'] > 8, JSON.stringify(tally));
});

test('200盤の始め：手数ちょうどでは、計算を打ち切る盤も終わらせない（分からなければ、まだできる。D-048）', () => {
  // par ＝ ブロックの数 ＋ 下ごしらえの最少。盤の数え直しは long.js（実装を使わない数え方）
  for (const d of Dopa.boards.normal) assert.notEqual(Dopa.judge.canClear(Dopa.board.fromData(d), d.par, { hammer: 0, bomb: 0, rocket: 0 }), false, d.id);
});

test('アイテム1つで助かる場面（ハンマー・バクダン・ロケット）：false と言わず、手順どおりに指して消し切れる', () => {
  for (const item of ['hammer', 'bomb', 'rocket']) {
    const small = itemSaves(item, 25, 'over-full', { full: true });
    assert.ok(small[`${item}:手数0で使う手順`] > 10 && small[`${item}:動かしてから使う手順`] > 5, JSON.stringify(small));
    itemSaves(item, 8, 'over-first');
    lateItem(item, 1, 'over-late');
  }
});

test('アイテムを2〜3個持つ場面：届く手順があるのに false と言わない', () => {
  const tally = kitSaves(40, 'over-kit');
  assert.ok(tally['複数:助かる場面'] === 40, JSON.stringify(tally));
});
