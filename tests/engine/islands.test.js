'use strict';
// 島の回（docs/stage-plan.md 3・4節、docs/api.md 11.4節、docs/backlog.md T-501）のテスト。
// 島の番号を渡した create と、島を通して遊ぶこと、★。1手ごとの規則は engine.test.js が見る。
// 面ごとの盤の id は、docs/backlog.md「島1の盤」の表から写したもの

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine } = require('../helpers/engine.js');
const { startMovesOf } = require('../helpers/design.js');
const { freeze, plain } = require('../helpers/boards.js');

const Dopa = loadEngine();
const E = Dopa.engine;
const tool = import('../../tools/boards.mjs');

const NORMAL = ['n004', 'n005', 'n006', 'n154', 'n129', 'n159', 'n066', 'n080', 'n130', 'n196'];
const start = (options) => freeze(E.create({ island: 1, ...options }));
const viewOf = (options) => plain(E.view(start(options)));
const step = (state, action) => {
  const r = E.apply(freeze(state), action);
  return { state: r.state, events: plain(r.events) };
};
const dataOf = (id) => [...Dopa.boards.normal, ...Dopa.boards.dopa].find((d) => d.id === id);
// データのままの盤（反転も色の入れ替えもない）が見えているか
function assertBoard(v, id) {
  const { w, h, exits, blocks } = plain(dataOf(id));
  assert.deepEqual([v.board.w, v.board.h], [w, h], id);
  assert.deepEqual(v.board.exits.map((e) => [e.color, e.side, e.at, e.len]), exits, id);
  assert.deepEqual(v.board.blocks.map((b) => [b.color, b.x, b.y, b.w, b.h]), blocks, id);
}

test('create({ island })：シードがちがっても、同じ10面・同じ盤（向きも色もデータのまま）。盤のために乱数を引かない', () => {
  for (const mode of ['normal', 'dopa']) {
    const ids = plain(Dopa.boards.islands[0][mode]);
    if (mode === 'normal') assert.deepEqual(ids, NORMAL);
    for (const seed of [1, 2, 99, 'abc']) {
      const s = start({ seed, mode });
      assert.equal(s.rng, Dopa.rng.create(Dopa.rng.toSeed(seed)).save(), '乱数は始めのまま');
      assert.deepEqual([s.island, s.stage, s.stages], [1, 1, 10]);
      ids.forEach((id, i) => {
        const v = viewOf({ seed, mode, from: { stage: i + 1 } });
        assertBoard(v, id);
        assert.equal(v.moves.left, mode === 'normal' ? startMovesOf(dataOf(id).par) : null, id);
      });
    }
  }
});

test('stage：ドパモードだけ効く。通常はいつも1面め。範囲の外の island・stage は1', () => {
  for (let stage = 1; stage <= 10; stage += 1) {
    assert.equal(viewOf({ mode: 'dopa', stage }).stage, stage);
    assert.equal(viewOf({ mode: 'normal', stage }).stage, 1);
  }
  for (const stage of [0, 11, -1, 1.5, '3', null, undefined]) assert.equal(viewOf({ mode: 'dopa', stage }).stage, 1, String(stage));
  for (const island of [0, 2, -1, 1.5, '1', null]) {
    const v = viewOf({ island, mode: 'dopa', stage: 4 });
    assert.deepEqual([v.island, v.stage, v.stages], [1, 4, 10], String(island));
  }
  // 見本の from.stage は、どちらのモードでも効き、stage より先に見る
  assert.equal(viewOf({ mode: 'normal', from: { stage: 7 } }).stage, 7);
  assert.equal(viewOf({ mode: 'dopa', stage: 2, from: { stage: 7 } }).stage, 7);
});

test('from.boards：名前を書いた面だけ、島の盤の代わりにその盤になる。知らない盤は例外', () => {
  const boards = [null, 'n079'];
  assertBoard(viewOf({ from: { boards } }), 'n004');
  assertBoard(viewOf({ from: { boards, stage: 2 } }), 'n079');
  assertBoard(viewOf({ from: { boards, stage: 3 } }), 'n006');
  assert.throws(() => start({ from: { boards: ['n999'] } }), /n999/);
  assert.throws(() => start({ mode: 'dopa', from: { boards: ['n004'] } }), /n004/);
});

test('view：島の番号・名前・できている島の数が増える。island を省いた回には、島の項目も★もない', () => {
  const v = viewOf({ mode: 'dopa' });
  assert.deepEqual([v.island, v.islandLabel, v.islands, v.stage, v.stages], [1, 'はじまりの しま', 1, 1, 10]);
  const old = E.create({ seed: 1 });
  assert.equal(old.stages, 8);
  assert.ok(!('island' in old));
  for (const key of ['island', 'islandLabel', 'islands']) assert.ok(!(key in E.view(old)), key);
});

test('通常：解き方どおりに指すと、10面を消し切って result（cleared: true）に着く。アイテムとれんぞくは持ち越し、手数は面ごと', async () => {
  const { findSetups, findFrontSetups } = await tool;
  let s = start({ seed: 3, mode: 'normal', from: undefined });
  let used = 0;
  let streak = 0;
  let items = 1;
  for (let stage = 1; stage <= 10; stage += 1) {
    const v = plain(E.view(s));
    const { par } = dataOf(NORMAL[stage - 1]);
    assert.deepEqual([v.stage, v.moves.left, v.moves.used, v.streak.now], [stage, startMovesOf(par), used, streak]);
    assert.equal(v.items.reduce((sum, i) => sum + i.left, 0), items, `${stage}面め：アイテムを持ち越す`);
    assertBoard(v, NORMAL[stage - 1]);
    const { setups } = findSetups(Dopa, v.board, { max: 5 });
    const { moves } = findFrontSetups(Dopa, v.board, setups) || findSetups(Dopa, v.board, { max: setups });
    let last;
    for (const { id, to } of moves) {
      last = step(s, { type: 'move', id, to });
      s = last.state;
    }
    used += par;
    const { clear, phase, streak: now } = plain(E.view(s));
    assert.equal(phase, 'clear');
    assert.ok(clear.stars >= 1 && clear.stars <= 3);
    assert.deepEqual(last.events.at(-1), { type: 'stageRated', ...clear });
    if (clear.item) items += 1;
    streak = now.now;
    const r = step(s, { type: 'next' });
    s = r.state;
    if (stage < 10) assert.deepEqual(r.events, [{ type: 'stageStarted', stage: stage + 1, stages: 10, moves: E.view(s).moves.start }]);
  }
  const { phase, result } = plain(E.view(s));
  assert.deepEqual([phase, result.cleared, result.reason, result.stage, result.stages, result.movesUsed, result.grades.length], ['result', true, 'allClear', 10, 10, used, 10]);
  assert.ok(items > 1, '途中でアイテムをもらっている');
});

test('ドパモード：タップだけで、1面めからも6面めからも、島の最後まで消し切れる。評価は、始めた面からの分だけ', () => {
  for (const first of [1, 6]) {
    for (let seed = 1; seed <= 20; seed += 1) {
      const rng = Dopa.rng.create('island-dopa:' + seed);
      let s = start({ seed, mode: 'dopa', stage: first });
      const stages = [first];
      let total = 0;
      for (let guard = 0; E.view(s).phase !== 'result'; guard += 1) {
        assert.ok(guard < 5000, '終わらない');
        const v = E.view(s);
        const r = step(s, v.phase === 'clear' ? { type: 'next' } : { type: 'tap', id: rng.pick(v.board.blocks).id });
        for (const e of r.events) {
          if (e.type === 'blockOut') total += 1;
          if (e.type === 'stageStarted') stages.push(e.stage);
          if (e.type === 'stageRated') assert.deepEqual([e.grade, e.stars, e.crown], ['best', 3, true]);
        }
        s = r.state;
      }
      assert.deepEqual(stages, Array.from({ length: 11 - first }, (_, i) => first + i));
      const { result } = plain(E.view(s));
      assert.deepEqual([result.cleared, result.stage, result.grades, result.bestStreak], [true, 10, Array(11 - first).fill('best'), total], 'れんぞくは面をまたぐ');
    }
  }
});

// 残り1個の面を、そこまでの連発・出した数・残りの手数を決めて、最後の1個を出して消し切る
function finish(mode, { best, outs, left = null, saved = false }) {
  let s = start({ mode, from: { stage: 3, items: { hammer: 99 } } });
  while (E.view(s).blocksLeft > 1) {
    const [b] = s.board.blocks;
    s = step(s, { type: 'item', item: 'hammer', x: b.x, y: b.y }).state;
  }
  const state = { ...plain(s), usedItem: false, saved, movesLeft: left === null ? null : left + 1, combo: { now: best - 1, best: best - 1, outs: outs - 1 } };
  const [b] = state.board.blocks;
  const to = plain(Dopa.board.reach(state.board, b.id)).find((p) => p.exit);
  return plain(E.view(step(state, { type: 'move', id: b.id, to: { x: to.x, y: to.y } }).state).clear);
}

test('★：評価5つのそれぞれで、stage-plan.md 4節の表どおり（さいこー！は★3つとかんむり）', () => {
  const { par } = dataOf('n006');
  const spare = startMovesOf(par) - par;
  const got = [
    finish('normal', { best: 16, outs: 16, left: spare }),
    finish('normal', { best: 15, outs: 16, left: spare }),
    finish('normal', { best: 8, outs: 16, left: 1 }),
    finish('normal', { best: 16, outs: 16, left: 2 }),
    finish('normal', { best: 1, outs: 16, left: 2 }),
    finish('dopa', { best: 10, outs: 10 }),
    finish('dopa', { best: 7, outs: 10 }),
    finish('dopa', { best: 4, outs: 10 }),
    finish('dopa', { best: 2, outs: 10 }),
  ].map((c) => [c.label, c.stars, c.crown]);
  assert.deepEqual(got, [
    ['さいこー！', 3, true], ['すごーい！', 3, false], ['ギリギリ！', 2, false], ['いいね！', 2, false], ['クリア！', 1, false],
    ['さいこー！', 3, true], ['すごーい！', 3, false], ['いいね！', 2, false], ['クリア！', 1, false],
  ]);
});

test('自動プレイの island：島の10面を、始めから結果まで。同じシードなら同じ', () => {
  const rows = plain(Dopa.sim.many({ n: 6, mode: 'normal', player: 'greedy', island: 1 }));
  assert.deepEqual(rows, plain(Dopa.sim.many({ n: 6, mode: 'normal', player: 'greedy', island: 1 })));
  for (const row of rows) {
    assert.equal(row.log.length, row.stage);
    if (row.cleared) assert.equal(row.stage, 10);
  }
  assert.ok(rows.some((r) => r.cleared));
  assert.deepEqual([Dopa.sim.playOne({ seed: 1, mode: 'dopa', player: 'random', island: 1 })].map((r) => [r.cleared, r.log.length]), [[true, 10]]);
});
