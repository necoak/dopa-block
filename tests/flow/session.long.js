'use strict';
// 一覧から始めて遊ぶ通し（持ち主：qa。T-509）の、多い回数。`node tools/gate.mjs --long` が回す。中身と期待値は session.js。
const test = require('node:test');
const assert = require('node:assert/strict');
const sessions = require('./session.js');

// いちばん新しいステージ（にじ）が、本当に混ざった回数。少なすぎたら、通しが届いていない（T-516）
function mixed(t, tally, byIsland) {
  t.diagnostic(`ステージ別 ${JSON.stringify(byIsland)}`);
  const last = byIsland.faces.length - 1;
  for (const key of Object.keys(byIsland)) assert.ok(byIsland[key][last] > 10, `ステージ${last + 1}の ${key}：${JSON.stringify(byIsland)}`);
  assert.ok(tally.rainbowOut > 100 && tally.rainbowBroken > 0, `にじで出した・壊した回数：${tally.rainbowOut}・${tally.rainbowBroken}`);
}

test('T-509・T-516：一覧から始める通し1,200回以上（両モード、全部の面、閉じて開き直し・失敗して半分の始め・6面めから・モードを替える・済んだ面の選び直し）', (t) => {
  const { tally, byIsland, startsPerIsland, faceOk, want, visits } = sessions({ runs: 1200, seed: 'session-long' });
  t.diagnostic(`訪問 ${visits}回、${JSON.stringify(tally)}`);
  mixed(t, tally, byIsland);
  t.diagnostic(`始めた回（ステージ別）${JSON.stringify(startsPerIsland)}、さいごの端末のかけら ${want.shards}、記録 ${JSON.stringify(want.records)}`);
  for (const mode of ['normal', 'dopa']) {
    for (const row of faceOk[mode]) assert.ok(row.every((n) => n > 0), `${mode}：消し切っていない面がある ${JSON.stringify(row)}`);
  }
  for (const key of ['cleared', 'failed', 'closedByNew', 'reload', 'reloadMidRun', 'reloadClear', 'switched', 'from6', 'restartFront', 'restartBack', 'reselect', 'up', 'record', 'noRecord', 'stuck', 'over', 'undo', 'item', 'fresh']) {
    assert.ok(tally[key] > 10, `${key}：${JSON.stringify(tally)}`);
  }
});

test('T-509・T-516：全部の面の通し（ステージ1の10面 → 一覧 → 2の10面 → 一覧 → 3の10面）1,000回以上。途中で閉じる・失敗・6面めから・モード替え・選び直しを混ぜる', (t) => {
  const { tally, byIsland, want, visits } = sessions({ runs: 0, journeys: 1000, seed: 'journey-long' });
  t.diagnostic(`訪問 ${visits}回、${JSON.stringify(tally)}、さいごの端末のかけら ${want.shards}`);
  mixed(t, tally, byIsland);
  assert.ok(tally.journeys >= 1000, JSON.stringify(tally));
  for (const key of ['failed', 'closedByNew', 'reloadMidRun', 'reloadClear', 'switched', 'from6', 'restartFront', 'restartBack', 'reselect', 'up', 'record', 'noRecord']) {
    assert.ok(tally[key] > 10, `${key}：${JSON.stringify(tally)}`);
  }
});
