'use strict';
// walls.test.js の多い回数（持ち主：qa。T-506）。ふだんの `node --test tests/` には入らない。
//
//   node tools/gate.mjs --long             ゲートの表の「長い通し」の行に入る
//   node --test tests/flow/walls.long.js   これだけを回す（6〜7分）

const test = require('./thread.js')(__filename);
const assert = require('node:assert/strict');
const W = require('./walls.js');
const R = require('./walls-rules.js');

test('かべで分かれた盤3,000場面：まだ消し切れるのに false と言わない', (t) => {
  const { tally, wrong } = W.scenes(3000, 'flow-walls-long-split', { limit: 20000, splitOnly: true });
  t.diagnostic(JSON.stringify(tally));
  assert.deepEqual(wrong.slice(0, 3), []);
  assert.ok(tally['分かれた・届く'] > 1200 && tally['両側に同じ色の大きさ違い・届く'] > 600 && tally['大きい盤・届く'] > 200, JSON.stringify(tally));
  assert.equal(tally['届かない・アイテム0→false'], tally['届かない・アイテム0'], JSON.stringify(tally));
});

test('かべの規則300盤と、でたらめに動かしたあとも解ける120盤・1,200場面', (t) => {
  t.diagnostic(JSON.stringify(R.rulesRun(300, 'flow-walls-long-rules')));
  const free = R.stuckFree(120, 10, 'flow-walls-long-free');
  t.diagnostic(JSON.stringify(free));
  assert.ok(free.盤 === 120 && free.場面 >= 1000, JSON.stringify(free));
});

test('10面がかべの盤の通し（多い回数）', (t) => {
  const solvable = R.playWalled('flow-walls-long-play', 120);
  const locked = R.playWalled('flow-walls-long-locked', 50, { locked: true });
  const dopa = R.playWalled('flow-walls-long-dopa', 40, { mode: 'dopa' });
  t.diagnostic(JSON.stringify({ solvable, locked, dopa }));
  assert.ok(locked['end:hopeless'] > 35 && locked.overChecked > 15, JSON.stringify(locked));
});
