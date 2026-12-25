'use strict';
// 時間のかかるエンジンのテスト。ふだんの `node --test tests/` には入らない（tests/index.js は *.test.js だけを拾う）。
//
//   node --test tests/engine/long.js    これだけを回す（約7秒）
//
// 盤の道具（tools/boards.mjs）の「盤探し」（docs/api.md 9.5節）。盤・道具・規則を変えたときに回す。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { loadEngine } = require('../helpers/engine.js');
const { plain } = require('../helpers/boards.js');

const Dopa = loadEngine();
const tool = import('../../tools/boards.mjs');

test('盤探し：分け方・並べる数・回す順がちがっても、途中で止めて続けても、同じ boards.js になる。回していない分があれば足りないと言う', async () => {
  const { searchPart, mergeParts } = await tool;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dopa-boards-test-'));
  const base = { fill: [0.75, 0.9], tries: 3000, minBlocks: 12 };
  const sets = [
    { name: 'テスト通常', key: 'tn', kind: 'normal', stage: 0, keep: ['n004'], count: 4, ...base, minFlow: 0.4 },
    { name: 'テストドパ', key: 'td', kind: 'dopa', stage: 0, keep: ['d006'], count: 3, ...base, tries: 6000, minFlow: 0.8 },
  ];
  const run = (folder, set, part, of, workers) => searchPart({ set, seed: 1, part, of, work: path.join(root, folder), workers });
  const merged = (folder) => mergeParts(Dopa, { sets, seed: 1, work: path.join(root, folder) });
  try {
    for (const set of sets) await run('a', set, 1, 1, 1);
    // b：3つに分けて、うしろから。まん中を残して止めると、足りないと言う
    for (const set of sets) for (const part of [3, 1]) await run('b', set, part, 3, 2);
    assert.ok(merged('b').short.some((why) => /テスト通常：1000〜2999 番めの盤をまだ回していない/.test(why)));
    const file = path.join(root, 'b', 'tn-1-3.json');
    const before = fs.statSync(file).mtimeMs;
    for (const set of sets) for (const part of [1, 2, 3]) await run('b', set, part, 3, 2);
    assert.equal(fs.statSync(file).mtimeMs, before, 'もう書いてある分は、回し直さない');

    const a = merged('a');
    assert.deepEqual(a.short, []);
    assert.equal(merged('b').source, a.source);
    assert.deepEqual([a.boards.normal, a.boards.dopa].map((list) => list.map((b) => b.id)), [['n004', 'n007', 'n008', 'n009'], ['d006', 'd009', 'd010']]);
    // 書き出したものを読み込むと、選んだ盤がそのまま入っている
    const sandbox = { Dopa: { config: Dopa.config } };
    vm.runInNewContext(a.source, sandbox);
    assert.deepEqual(plain(sandbox.Dopa.boards), plain(a.boards));
    // ちがうシードで探した候補は混ぜない
    assert.ok(mergeParts(Dopa, { sets, seed: 2, work: path.join(root, 'a') }).short.length > 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
