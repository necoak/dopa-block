'use strict';
// にじ（持ち主：qa。T-513。docs/api.md 11.10節、D-086）。本体は rainbow.js。答えは Dopa.judge も tests/helpers/ も使わない。

const test = require('./thread.js')(__filename); // 別のスレッドで走る（./thread.js）
const assert = require('node:assert/strict');
const R = require('./rainbow.js');
const G = require('./grid.js');
const W = require('./walls.js');
const { exactMoves } = require('./over.js');

const { Dopa } = R;
const B = Dopa.board;
const plain = (v) => structuredClone(v);

test('にじの規則：出口の前・side・角・タップの同じ近さ・じゃまなブロックが、盤のデータからの数え直しと同じ', (t) => {
  const tally = R.rulesRun(320, 'flow-rainbow-rules');
  t.diagnostic(JSON.stringify(tally));
  assert.ok(tally['角'] > 50 && tally['同じ近さで辺がちがう'] > 20 && tally['にじ'] > 200 && tally['じゃまあり'] > 50, JSON.stringify(tally));
});

test('にじのある場面で、まだ消し切れるのに false と言わない（手数0〜3・アイテム0〜2個。かべあり・なし）', (t) => {
  const { tally, wrong } = R.scenes(260, 'flow-rainbow-judge');
  assert.deepEqual(wrong.slice(0, 3), []);
  t.diagnostic(JSON.stringify(tally));
  assert.ok(tally['届く'] > 100 && tally['同じ大きさの にじと赤・届く'] > 20 && tally['エンジンで指した'] > 80, JSON.stringify(tally));
  assert.ok(tally['届かない→false'] >= tally['届かない'] * 0.8, JSON.stringify(tally));
});

test('にじを塗った材料の盤：ちょうどの手数では false と言わず、解き方を指して消し切れる', (t) => {
  const tally = exactMoves(R.paintedPool(30, 'flow-rainbow-pool'), 3, 'flow-rainbow-exact');
  t.diagnostic(JSON.stringify(tally));
  assert.ok(tally['ちょうどの場面'] >= 100 && tally['下ごしらえ1'] > 10, JSON.stringify(tally));
});

test('にじと赤の見分け：道具の数え方が、同じ大きさの赤とにじを別のものとして数える', () => {
  // 赤は右の出口へ行けず（かべ）、にじだけが行ける。にじと赤の場所が入れ替わった局面を同じとみなすと、答えがまちがう
  const data = { w: 5, h: 6, exits: [['red', 'top', 0, 2], ['blue', 'right', 0, 2]], walls: [[2, 0], [2, 1], [2, 2], [2, 3], [2, 4], [2, 5]], blocks: [['red', 0, 4, 1, 1], ['rainbow', 3, 4, 1, 1], ['blue', 3, 2, 1, 1]] };
  const red = { ...data, blocks: data.blocks.map((b) => (b[0] === 'rainbow' ? ['red', ...b.slice(1)] : b)) };
  assert.ok(Array.isArray(W.search(data, 3, {})));
  assert.equal(W.search(red, 3, {}), false);
  const g = G.load(data);
  // 覚えておく局面の名前：同じ大きさの赤と にじ が場所を入れ替えた局面は、別の名前（色の頭文字だけで書くと、同じ名前になる）
  assert.notEqual(G.keyOf(g, G.startPos(g)), G.keyOf(g, Int16Array.from([g.blocks[1].start, g.blocks[0].start, g.blocks[2].start])));
  assert.ok(G.solve(g, { max: 0 }));
  assert.equal(G.solve(G.load(red), { max: 2 }), null);
});

test('にじ：problems は、にじの出口・どの出口にも収まらないにじ・にじでないブロックのない色を言う', () => {
  const base = { w: 5, h: 6, exits: [['red', 'top', 0, 2]], setups: 0 };
  const why = (blocks, exits = base.exits) => Array.from(B.problems({ ...base, exits, blocks }));
  const red = ['red', 0, 5, 1, 1];
  assert.deepEqual(why([red, ['rainbow', 2, 2, 2, 2]]), []);
  assert.equal(why([red, ['rainbow', 2, 2, 3, 1]]).length, 1, '上の出口（幅2）に収まらない');
  assert.equal(why([['rainbow', 0, 5, 1, 1]]).length, 1, '赤が、にじのほかに1個もない');
  assert.ok(why([red, ['rainbow', 2, 2, 1, 1]], [...base.exits, ['rainbow', 'left', 0, 2]]).length >= 1, 'にじの出口');
});

test('出せるものは先に出してよい：届く場面で、出せるブロックのどれを先に出しても届く', (t) => {
  const tally = R.outFirst(400, 'flow-rainbow-out');
  t.diagnostic(JSON.stringify(tally));
  assert.ok(tally.にじを先に出した > 100 && tally.ほかを先に出した > 50 && tally.置き直しが要る場面 > 20, JSON.stringify(tally));
});

test('にじの盤の通し：色は変わらず、控え・view・保存に残り、必ず結果に着く（通常・ドパモード）', (t) => {
  const normal = R.playRainbow('flow-rainbow-play', 8);
  const dopa = R.playRainbow('flow-rainbow-dopa', 4, { mode: 'dopa' });
  t.diagnostic(JSON.stringify({ normal, dopa }));
  assert.ok(normal['にじが盤にある手'] > 50 && normal.reload > 5 && dopa['end:allClear'] === 4 && normal['end:allClear'] > 0, JSON.stringify({ normal, dopa }));
});

test('にじ：道具の findSetups・openBlocks は、盤のデータからの数え方と同じ。1行に書いて読み直しても同じ', async () => {
  const { findSetups, openBlocks, packBoard, useBoards, lookOf } = await import('../../tools/boards.mjs');
  const rng = Dopa.rng.create('flow-rainbow-tool');
  const made = [];
  let compared = 0;
  for (let i = 0; i < 40; i += 1) {
    const data = plain(R.paint(rng, rng.int(2) ? W.wildData(rng, 4 + rng.int(6)) : plain(rng.pick(Dopa.boards.normal))));
    const g = G.load(data);
    const board = B.fromData(data);
    assert.deepEqual(Array.from(openBlocks(Dopa, board)).sort((a, b) => a - b), G.openOf(g, G.startPos(g)).map(([id]) => id));
    let want = null;
    try {
      want = G.solve(g, { max: 2, cap: 40000 });
    } catch (error) {
      continue;
    }
    const found = findSetups(Dopa, board, { max: 2 });
    assert.equal(found ? found.setups : null, want ? want.setups : null, JSON.stringify(data));
    compared += 1;
    made.push({ ...data, id: `n${900 + i}`, setups: want ? want.setups : 0, par: data.blocks.length + (want ? want.setups : 0) });
    // かべの盤も、にじを赤に替えると別の盤
    const at = data.blocks.findIndex(([c]) => c === 'rainbow');
    const recolored = { ...data, blocks: data.blocks.map((b, k) => (k === at ? [data.exits[0][0], ...b.slice(1)] : b)) };
    assert.notEqual(lookOf(recolored), lookOf(data));
  }
  assert.ok(compared >= 30);
  const lines = made.map(packBoard);
  assert.ok(lines.every((line) => / (?:.{5})*n\d{4}/.test(line)), 'にじは n');
  const { source } = useBoards({ normal: made, dopa: [] }, [{ normal: made.map((b) => b.id), dopa: [] }]);
  const vm = require('node:vm');
  const sandbox = { Dopa: { config: Dopa.config } };
  vm.runInNewContext(source, sandbox);
  const back = plain(sandbox.Dopa.boards.normal);
  assert.equal(back.length, made.length);
  back.forEach((b, i) => {
    const { walls = [], ...rest } = made[i];
    const { walls: read = [], ...got } = b;
    assert.deepEqual([got, read], [rest, walls], lines[i]);
  });
});
