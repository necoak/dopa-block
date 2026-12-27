'use strict';
// 一覧から始めて遊ぶ通し（持ち主：qa。T-509）の、多い回数。`node tools/gate.mjs --long` が回す。中身と期待値は session.js。
const test = require('node:test');
const assert = require('node:assert/strict');
const sessions = require('./session.js');

test('T-509：一覧から始める通し1,200回以上（両モード、20面、閉じて開き直し・失敗して半分の始め・6面めから・モードを替える・済んだ面の選び直し）', (t) => {
  const { tally, startsPerIsland, faceOk, want, visits } = sessions({ runs: 1200, seed: 'session-long' });
  t.diagnostic(`訪問 ${visits}回、${JSON.stringify(tally)}`);
  t.diagnostic(`始めた回（ステージ別）${JSON.stringify(startsPerIsland)}、さいごの端末のかけら ${want.shards}、記録 ${JSON.stringify(want.records)}`);
  for (const mode of ['normal', 'dopa']) {
    for (const row of faceOk[mode]) assert.ok(row.every((n) => n > 0), `${mode}：消し切っていない面がある ${JSON.stringify(row)}`);
  }
  for (const key of ['cleared', 'failed', 'closedByNew', 'reload', 'reloadMidRun', 'reloadClear', 'switched', 'from6', 'restartFront', 'restartBack', 'reselect', 'up', 'record', 'noRecord', 'stuck', 'over', 'undo', 'item', 'fresh']) {
    assert.ok(tally[key] > 10, `${key}：${JSON.stringify(tally)}`);
  }
});

test('T-509：20面の通し（ステージ1の10面 → 一覧 → ステージ2の10面）1,000回以上。途中で閉じる・失敗・6面めから・モード替え・選び直しを混ぜる', (t) => {
  const { tally, want, visits } = sessions({ runs: 0, journeys: 1000, seed: 'journey-long' });
  t.diagnostic(`訪問 ${visits}回、${JSON.stringify(tally)}、さいごの端末のかけら ${want.shards}`);
  assert.ok(tally.journeys >= 1000, JSON.stringify(tally));
  for (const key of ['failed', 'closedByNew', 'reloadMidRun', 'reloadClear', 'switched', 'from6', 'restartFront', 'restartBack', 'reselect', 'up', 'record', 'noRecord']) {
    assert.ok(tally[key] > 10, `${key}：${JSON.stringify(tally)}`);
  }
});
