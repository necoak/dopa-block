'use strict';
// 盤を選ぶ道具（tools/boards.mjs の --pick）の、残した答えの扱い（docs/api.md 11.11節。持ち主：qa）。
// エンジン・道具・面の表・前の島の盤を直したら、作業フォルダに残った答えは使わずに取り直す。
// 直したあとに古い答えで表が出ると、気づかずにまちがった盤を選ぶので、ここで見る（T-519 の検証で足した）。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { loadEngine, ROOT } = require('../helpers/engine.js');

test('--pick の残した答え：道具やエンジンの目印がちがえば使わずに取り直し、同じなら使い回す', () => {
  const Dopa = loadEngine();
  const at = Dopa.config.islands.findIndex((island) => island.key === 'wall');
  const { normal, dopa } = Dopa.boards.islands[at];
  const fix = [...normal, ...dopa].map((id, i) => `${(i % 10) + 1}=${id}`).join();
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dopa-pick-stale-'));
  const file = path.join(work, 'pick-walls.json');
  const run = () =>
    spawnSync(process.execPath, [path.join(ROOT, 'tools', 'boards.mjs'), '--pick', '--walls', '--work', work, '--n', '10', '--fix', fix], { encoding: 'utf8' });
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  try {
    const first = run();
    assert.equal(first.status, 0, first.stderr + first.stdout);
    assert.doesNotMatch(first.stdout, /残っていた答えは使わない/);

    // 通常の盤の答えを、どれも「置けない」に書き替える
    const saved = read();
    for (const [name, answer] of Object.entries(saved.answers)) if (name.startsWith('normal ')) answer.problems = ['書き替えた答え'];

    // 目印が同じなら、書き替えた答えがそのまま使われる（この確かめが、下の確かめに意味があることを示す）
    fs.writeFileSync(file, JSON.stringify(saved));
    const kept = run();
    assert.equal(kept.status, 2, kept.stdout);
    assert.match(kept.stderr, /書き替えた答え/);

    // 目印がちがえば（直す前のエンジンや道具の答え）、使わずに取り直して、始めと同じ表が出る
    fs.writeFileSync(file, JSON.stringify({ ...saved, basis: 'old' }));
    const renewed = run();
    assert.equal(renewed.status, 0, renewed.stderr + renewed.stdout);
    assert.match(renewed.stdout, /残っていた答えは使わない/);
    assert.equal(renewed.stdout.slice(renewed.stdout.indexOf('盤の組')), first.stdout.slice(first.stdout.indexOf('盤の組')));
    assert.equal(read().basis, saved.basis);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});
