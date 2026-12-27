'use strict';
// かべの盤の材料（tests/helpers/pool-wall.js）の、かべだけの分（docs/api.md 11.9節）。ほかの種類と同じ確かめは pool-made.test.js。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadWallEngine } = require('../helpers/engine.js');
const { plain } = require('../helpers/boards.js');
const { loadMade } = require('../helpers/made.js');

const { Dopa, boards, pool, all, baseIds } = loadMade('wall');
const tool = import('../../tools/boards.mjs');

test('かべの盤には、どれも、かべがある。読み込む関数（ファイルの先頭に書いた名前）でも、同じ盤になる', () => {
  for (const [, b] of all) assert.ok(b.walls.length > 0, b.id);
  assert.deepEqual(plain(loadWallEngine().boards), boards);
});

test('だめなかべの盤は、不合格になる：かべの数が合わない・ブロックが足りない', async () => {
  const { checkMade } = await tool;
  const has = (data, why, kind = 'normal') => {
    const { problems } = checkMade(Dopa, 'walls', kind, data);
    assert.ok(problems.some((p) => why.test(p)), `${why} が ${problems}`);
  };
  const [b] = boards.normal;
  has({ ...b, walls: [] }, /かべ 0個の面がない/);
  has({ ...pool.normal.find((d) => d.id === 'n004'), walls: [] }, /もとの盤 n004 は、島1で使っている/);
  has({ ...boards.dopa[0], blocks: boards.dopa[0].blocks.slice(0, 11) }, /ブロックが 11個/, 'dopa');
});

test('かべを外した盤は、もとの盤から、はずしたブロックを除いただけのもの', async () => {
  const { GIMMICKS } = await tool;
  for (const [kind, b] of all) {
    const { walls, ...bare } = b;
    assert.deepEqual(GIMMICKS.walls.without(b), bare);
    assert.deepEqual(baseIds(kind, bare), baseIds(kind, b));
  }
});
