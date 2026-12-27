'use strict';
// 一覧から始めて遊ぶ通し（持ち主：qa。T-509）の、少ない回数。多い回数は session.long.js。中身と期待値は session.js。
const test = require('./thread.js')(__filename);
const assert = require('node:assert/strict');
const sessions = require('./session.js');

test('T-509：一覧から始める通し（両モード・閉じて開き直し・失敗して半分の始め・6面めから・済んだ面の選び直し）で、★・開いた面・スコア・印・かけら・記録が別に数えた値と合う', (t) => {
  const { tally, faceOk } = sessions({ runs: 60, seed: 'session-short' });
  t.diagnostic(JSON.stringify(tally));
  assert.ok(tally.finished >= 60 && tally.cleared > 5 && tally.failed > 5 && tally.reload > 5 && tally.faces > 100, JSON.stringify(tally));
  // 少ない回数でも、全部のステージの全部の面を消し切る（いちばん新しいステージが外れたら、ここで落ちる。T-516）
  for (const mode of ['normal', 'dopa']) assert.ok(faceOk[mode].every((row) => row.every((n) => n > 0)), JSON.stringify(faceOk));
});
