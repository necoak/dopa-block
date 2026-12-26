'use strict';
// over.test.js の多い回数（持ち主：qa）。ふだんの `node --test tests/` には入らない。
//
//   node tools/gate.mjs --long            ゲートの表の「長い通し」の行に入る
//   node --test tests/flow/over.long.js   これだけを回す

const test = require('node:test');
const assert = require('node:assert/strict');
const { Dopa, exactMoves, itemSaves, lateItem, kitSaves } = require('./over.js');

test('200盤の始めと途中の場面：残りの手数がちょうど足りるときは終わらせず、解き方どおりに消し切れる', (t) => {
  const tally = exactMoves(Dopa.boards.normal, 1, 'over-long-exact');
  t.diagnostic(JSON.stringify(tally));
  assert.ok(tally['ちょうどの場面'] >= 390 && tally['下ごしらえ4'] > 50, JSON.stringify(tally));
});

test('アイテム1つで助かる場面：小さい場面は手の順番を全部ためし、全部のブロックがある盤は「先に使う」と「使い切ってから使う」', (t) => {
  const tally = {};
  for (const item of ['hammer', 'bomb', 'rocket']) {
    itemSaves(item, 800, 'over-long-full', { full: true, tally });
    itemSaves(item, 300, 'over-long-first', { tally });
    lateItem(item, 25, 'over-long-late', tally);
    assert.ok(tally[`${item}:先にアイテムでは届かない`] > 100, JSON.stringify(tally));
  }
  t.diagnostic(JSON.stringify(tally));
});

test('アイテムを2〜3個持つ場面', (t) => {
  const tally = kitSaves(1500, 'over-long-kit');
  t.diagnostic(JSON.stringify(tally));
});
