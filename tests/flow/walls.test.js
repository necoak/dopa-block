'use strict';
// かべ（持ち主：qa。T-506。docs/api.md 11.3節、D-081）。ふだんの少ない回数。多い回数は walls.long.js（node tools/gate.mjs --long）。
// 本体は walls.js（判定）と walls-rules.js（規則・詰みがないこと・通し）。答えは Dopa.judge も tests/helpers/ も使わない。

const test = require('./thread.js')(__filename); // 別のスレッドで走る（./thread.js）
const assert = require('node:assert/strict');
const W = require('./walls.js');
const R = require('./walls-rules.js');

const { Dopa } = W;
const B = Dopa.board;
const J = Dopa.judge;
const plain = (v) => structuredClone(v);

test('かべの規則：行ける所・道・タップ・じゃまなブロック・アイテムの範囲が、別の数え方と同じ', () => {
  const tally = R.rulesRun(80, 'flow-walls-rules');
  assert.ok(tally['かべで道がない'] > 10 && tally['じゃまなブロックあり'] > 50 && tally['かべを選んで noTarget:hammer'] > 100, JSON.stringify(tally));
  assert.ok(tally['かべを選んで壊れる:bomb'] > 100 && tally['かべを選んで壊れる:rocket'] > 100, JSON.stringify(tally));
});

test('かべで分かれた盤を含む場面で、まだ消し切れるのに false と言わない（手数0〜3・アイテム0〜2個）', (t) => {
  for (const [seed, splitOnly] of [['flow-walls-split', true], ['flow-walls-mix', false]]) {
    const { tally, wrong } = W.scenes(110, seed, { limit: 4000, splitOnly });
    assert.deepEqual(wrong.slice(0, 3), [], seed);
    t.diagnostic(JSON.stringify(tally));
    assert.ok(tally['届く'] > 40 && tally['手数が増える手順'] > 30, JSON.stringify(tally));
    if (splitOnly) assert.ok(tally['分かれた・届く'] > 40 && tally['両側に同じ色の大きさ違い・届く'] > 10, JSON.stringify(tally));
    else assert.ok(tally['大きい盤・届く'] > 15, JSON.stringify(tally));
    // 黙ってもいない：アイテムがなければ、届かない場面はいつも false
    assert.equal(tally['届かない・アイテム0→false'], tally['届かない・アイテム0'], JSON.stringify(tally));
  }
});

// 11.3節の小さい例2つと、同じ色の大きさ違いが両側にいる形（どれも、届く手順を手で書いてから確かめる）
const EXAMPLES = [
  {
    name: '例1：アイテムなしで解ける正しい盤',
    data: { w: 5, h: 6, exits: [['red', 'top', 0, 3]], walls: [[1, 1], [1, 2], [1, 3], [1, 4], [1, 5]], blocks: [['red', 0, 4, 1, 2], ['red', 2, 4, 1, 2]] },
    moves: 2,
    items: {},
    line: [{ type: 'move', id: 0, to: { x: 0, y: 0 } }, { type: 'move', id: 1, to: { x: 2, y: 0 } }],
  },
  {
    name: '例2：ハンマーがいる形',
    data: { w: 5, h: 6, exits: [['red', 'bottom', 0, 2]], walls: [[0, 2], [1, 2], [2, 2], [3, 2], [4, 2]], blocks: [['red', 0, 0, 1, 1], ['red', 4, 5, 1, 1]] },
    moves: 1,
    items: { hammer: 1 },
    line: [{ type: 'move', id: 1, to: { x: 0, y: 5 } }, { type: 'item', item: 'hammer', x: 0, y: 0 }],
  },
  {
    name: '同じ色の大きさ違いが、しきりの両側にいる',
    data: { w: 7, h: 8, exits: [['red', 'top', 2, 3]], walls: [[3, 1], [3, 2], [3, 3], [3, 4], [3, 5], [3, 6], [3, 7]], blocks: [['red', 2, 6, 1, 2], ['red', 5, 6, 2, 1], ['red', 4, 4, 1, 1]] },
    moves: 3,
    items: {},
    line: [{ type: 'move', id: 0, to: { x: 2, y: 0 } }, { type: 'move', id: 1, to: { x: 3, y: 0 } }, { type: 'move', id: 2, to: { x: 4, y: 0 } }],
  },
];

test('名指しの例：届く手順があるので false と言わず、エンジンで指して消し切れる', () => {
  const { playOut } = require('./over.js');
  for (const { name, data, moves, items, line } of EXAMPLES) {
    assert.deepEqual(Array.from(B.problems(data)), [], name);
    const board = B.fromData(data);
    const held = { ...W.NONE, ...items };
    assert.notEqual(J.canClear(board, moves, held), false, name);
    assert.ok(Array.isArray(W.search(data, moves, held)), name);
    playOut(W.T.stateOf(board, moves, held, Dopa.boards.normal[0].id), line, name);
  }
});

test('詰まない：アイテムなしで解けるかべの盤は、でたらめに動かしたあとも解ける', () => {
  const tally = R.stuckFree(8, 8, 'flow-walls-free');
  assert.ok(tally.盤 === 8 && tally.場面 >= 60 && tally.分かれた盤 >= 3, JSON.stringify(tally));
});

test('10面がかべの盤の通し：数は企画書どおり、かべは動かず、重ならず、控え・view・保存に残り、必ず結果に着く', (t) => {
  const solvable = R.playWalled('flow-walls-play', 8);
  const locked = R.playWalled('flow-walls-locked', 8, { locked: true });
  const dopa = R.playWalled('flow-walls-dopa', 4, { mode: 'dopa' });
  t.diagnostic(JSON.stringify({ solvable, locked, dopa }));
  assert.ok(solvable.clear > 20 && solvable.reload > 20, JSON.stringify(solvable));
  assert.ok(locked['end:hopeless'] >= 2 && locked.itemUsed > 0 && locked.overChecked > 0, JSON.stringify(locked));
  assert.ok(solvable.rescue > 0, JSON.stringify(solvable));
  assert.ok(dopa['end:allClear'] === 4 && dopa.tapBlocked > 10, JSON.stringify(dopa));
});

test('保存：かべがない・多い・ずれている・ブロックが重なっている回は、その回だけを捨てる（もう片方のモード・かけらは残る）', () => {
  const { Dopa: D } = R.walled('flow-walls-save');
  const E = D.engine;
  const S = D.save;
  const normal = E.create({ seed: 1, mode: 'normal' });
  const dopa = E.create({ seed: 2, mode: 'dopa' });
  assert.ok(normal.board.walls.length, '1面めにかべがない');
  const data = { ...S.empty(), runs: { normal, dopa }, mode: 'normal' };
  data.progress.shards = 77;
  const text = S.serialize(data);
  const whole = S.parse(text);
  assert.ok(!whole.broken && whole.data.runs.normal && whole.data.runs.dopa, '書いて読むと同じ回が続く');
  assert.deepEqual(plain(whole.data.runs.normal), plain(normal));
  const free = (board) => {
    for (let y = 0; y < board.h; y += 1) {
      for (let x = 0; x < board.w; x += 1) {
        const used = board.walls.some((v) => v.x === x && v.y === y) || board.blocks.some((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
        if (!used) return { x, y };
      }
    }
    return null;
  };
  const changes = {
    かべがない: (board) => delete board.walls,
    かべが空の一覧: (board) => (board.walls = []),
    かべが少ない: (board) => board.walls.pop(),
    かべが多い: (board) => board.walls.push(free(board)),
    かべがずれている: (board) => (board.walls[0] = free(board)),
    // ほかのブロックとの重なりで捨てられないように、1個だけ残して、そのブロックをかべに重ねる
    ブロックがかべに重なる: (board) => {
      const [{ x, y }] = board.walls;
      const [b] = board.blocks.splice(0);
      board.blocks.push({ ...b, x: Math.min(x, board.w - b.w), y: Math.min(y, board.h - b.h) });
    },
  };
  // 対照：1個だけ残した盤（かべに重ならない）は読める
  const one = JSON.parse(text);
  one.runs.normal.board.blocks.splice(1);
  assert.ok(S.parse(JSON.stringify(one)).data.runs.normal, '1個だけ残した盤が読めない');
  for (const [name, change] of Object.entries(changes)) {
    const bad = JSON.parse(text);
    const board = bad.runs.normal.board;
    change(board);
    if (name === 'ブロックがかべに重なる') {
      const b = board.blocks[0];
      assert.ok(board.walls.some((v) => v.x >= b.x && v.x < b.x + b.w && v.y >= b.y && v.y < b.y + b.h), '重ねられていない');
    }
    const read = S.parse(JSON.stringify(bad));
    assert.equal(read.data.runs.normal, null, name);
    assert.ok(read.data.runs.dopa, `${name}：もう片方のモードの回が消えた`);
    assert.equal(read.data.progress.shards, 77, name);
  }
});

test('保存：もどすの控えの盤も、かべが違えば、その回を捨てる', () => {
  const { Dopa: D } = R.walled('flow-walls-save-history');
  const E = D.engine;
  const S = D.save;
  let state = E.create({ seed: 3, mode: 'normal' });
  // 出ないマスへ1回置く（控えが1つできて、面は終わらない）
  for (const block of state.board.blocks) {
    const spot = D.board.reach(state.board, block.id).find((p) => p.steps && !p.exit);
    if (!spot) continue;
    state = E.apply(state, { type: 'move', id: block.id, to: { x: spot.x, y: spot.y } }).state;
    break;
  }
  assert.equal(state.history.length, 1, '控えができていない');
  const text = S.serialize({ ...S.empty(), runs: { normal: state, dopa: null }, mode: 'normal' });
  assert.ok(S.parse(text).data.runs.normal, '書いて読むと同じ回が続く');
  for (const change of [(board) => delete board.walls, (board) => board.walls.pop()]) {
    const bad = JSON.parse(text);
    change(bad.runs.normal.history[0].board);
    assert.equal(S.parse(JSON.stringify(bad)).data.runs.normal, null, '控えのかべが違う回が残った');
  }
});

test('形の確かめ：かべの5つのまちがい（形・はみ出し・同じマス・ブロックと重なり・出口に接するマス）を言う', () => {
  const base = { w: 5, h: 6, exits: [['red', 'top', 1, 2], ['blue', 'right', 2, 3]], blocks: [['red', 0, 5, 1, 1], ['blue', 1, 5, 1, 1]] };
  const said = (walls) => Array.from(B.problems({ ...base, walls }));
  assert.deepEqual(said([[2, 2], [0, 0], [3, 0], [4, 1], [4, 5]]), []);
  assert.deepEqual(said([]), []);
  assert.deepEqual(Array.from(B.problems(base)), []);
  for (const walls of [null, 'x', [[1]], [[1, 2, 3]], [['1', 2]], [[1.5, 2]], [{ x: 1, y: 2 }]]) assert.match(said(walls).join(), /かべ/, JSON.stringify(walls));
  for (const at of [[-1, 0], [5, 0], [0, -1], [0, 6]]) assert.match(said([at]).join(), /はみ出/, String(at));
  assert.match(said([[2, 2], [2, 2]]).join(), /同じマス/);
  assert.match(said([[0, 5]]).join(), /重な/);
  for (const at of [[1, 0], [2, 0], [4, 2], [4, 3], [4, 4]]) assert.match(said([at]).join(), /出口に接/, String(at));
});
