'use strict';
// 島の回（docs/stage-plan.md 3・4節、docs/api.md 11.4節、docs/backlog.md T-501・T-510）のテスト。
// 島の番号を渡した create と、島を通して遊ぶこと、★。1手ごとの規則は engine.test.js が見る。
// 面ごとの盤の id は、docs/backlog.md「島1の盤」の表から写したもの

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine, loadPoolEngine } = require('../helpers/engine.js');
const { startMovesOf } = require('../helpers/design.js');
const { freeze, plain } = require('../helpers/boards.js');

const Dopa = loadPoolEngine(); // from.boards で、材料の盤の n079 も使う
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

test('stage：ドパモードはどの面でも効く。通常は半分の始め（1と6）だけで、ほかは1面め（D-068）。範囲の外の island・stage は1', () => {
  for (let stage = 1; stage <= 10; stage += 1) {
    assert.equal(viewOf({ mode: 'dopa', stage }).stage, stage);
    assert.equal(viewOf({ mode: 'normal', stage }).stage, stage === 6 ? 6 : 1);
  }
  for (const mode of ['normal', 'dopa']) {
    for (const stage of [0, 11, 16, -1, -4, 1.5, '6', NaN, Infinity, null, undefined]) assert.equal(viewOf({ mode, stage }).stage, 1, mode + String(stage));
    assert.equal(E.create({ mode, stage: 6 }).stage, 6, 'island を省いても効く');
  }
  for (const island of [0, 2, -1, 1.5, '1', null]) {
    const v = viewOf({ island, mode: 'dopa', stage: 4 });
    assert.deepEqual([v.island, v.stage, v.stages], [1, 4, 10], String(island));
  }
  // 見本の from.stage は、どちらのモードでも効き、stage より先に見る
  assert.equal(viewOf({ mode: 'normal', from: { stage: 7 } }).stage, 7);
  assert.equal(viewOf({ mode: 'normal', stage: 6, from: { stage: 2 } }).stage, 2);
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

test('view：島の番号・名前・できている島の数。island を省いた回は、島1の回と同じ', () => {
  const v = viewOf({ mode: 'dopa' });
  assert.deepEqual([v.island, v.islandLabel, v.islands, v.stage, v.stages], [1, 'ステージ 1', 1, 1, 10]);
  for (const mode of ['normal', 'dopa']) {
    const usual = E.create({ seed: 1, mode });
    assert.deepEqual(plain(usual), plain(start({ seed: 1, mode })));
    assert.deepEqual([usual.island, usual.stages, E.view(usual).islandLabel], [1, 10, 'ステージ 1']);
  }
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
    if (stage < 10) assert.deepEqual(r.events, [{ type: 'stageStarted', stage: stage + 1, stages: 10, moves: E.view(s).moves.start, ...(stage === 5 && { save: true }) }], '「セーブ！」は6面めに入ったときだけ');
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

// ---- セーブポイント（docs/stage-plan.md 3節「前半と後半」、D-068、T-510） ----

// 島の面を、解き方どおりに指して消し切る
async function solve(state) {
  const { findSetups, findFrontSetups } = await tool;
  const { board } = plain(E.view(state));
  const { setups } = findSetups(Dopa, board, { max: 5 });
  const { moves } = findFrontSetups(Dopa, board, setups) || findSetups(Dopa, board, { max: setups });
  return moves.reduce((s, { id, to }) => step(s, { type: 'move', id, to }).state, state);
}

test('通常の6面めから：島の6面めの盤・手数で、アイテムは始めの数、れんぞくもスコアも0。10面めまで消し切ると、クリアで評価は5つ', async () => {
  const progress = { shards: 8600 }; // 模型が全部できている（アイテムを2つ選べる）
  const chosen = viewOf({ stage: 6, startItems: ['bomb', 'rocket'], progress });
  assert.deepEqual(chosen.items.map((i) => i.left), [0, 1, 1]);
  let s = start({ seed: 9, stage: 6 });
  const v = plain(E.view(s));
  assertBoard(v, NORMAL[5]);
  assert.deepEqual([v.moves.left, v.moves.used, v.items.map((i) => i.left)], [startMovesOf(dataOf(NORMAL[5]).par), 0, [1, 0, 0]]);
  assert.deepEqual([v.streak, v.score, v.shards], [{ now: 0, best: 0 }, { stage: 0, run: 0 }, { stage: 0, run: 0 }]);
  for (let stage = 6; stage <= 10; stage += 1) {
    assert.equal(E.view(s).stage, stage);
    const r = step(await solve(s), { type: 'next' });
    s = r.state;
    assert.ok(!r.events.some((e) => 'save' in e), 'セーブポイントを通っていない');
  }
  const { result } = plain(E.view(s));
  assert.deepEqual([result.cleared, result.reason, result.stage, result.grades.length, result.restart], [true, 'allClear', 10, 5, null]);
});

test('view.result.restart：通常で失敗したら、その半分の始め（1か6）。おわる・手数0・「ここまで！」のどれでも。クリアとドパモードは null', async () => {
  const nudge = (state) => {
    for (const { id } of state.board.blocks) {
      const p = plain(Dopa.board.reach(state.board, id)).find((q) => q.exit || q.steps > 0);
      if (p) return step(state, { type: 'move', id, to: { x: p.x, y: p.y } }).state;
    }
    throw new Error('動かせない');
  };
  const seen = new Set();
  for (let stage = 1; stage <= 10; stage += 1) {
    const ends = [start({ from: { stage } }), nudge(start({ from: { stage, movesLeft: 2, items: {} } })), nudge(start({ from: { stage, movesLeft: 1, items: { hammer: 1, bomb: 1, rocket: 1 } } }))];
    if (stage >= 6) ends.push({ ...plain(start({ stage: 6 })), ...plain(start({ from: { stage } })) });
    for (const state of ends) {
      assert.ok(!E.view(state).result);
      seen.add(state.phase);
      const { result } = E.view(step(state, { type: 'giveUp' }).state);
      assert.deepEqual([result.cleared, result.stage, result.restart], [false, stage, stage <= 5 ? 1 : 6], `${stage}面め ${state.phase}`);
    }
    const dopa = E.view(step(start({ mode: 'dopa', stage }), { type: 'giveUp' }).state).result;
    assert.deepEqual([dopa.cleared, dopa.restart], [false, null]);
  }
  assert.deepEqual([...seen].sort(), ['over', 'play', 'stuck']);
  // island を省いた回も同じ
  for (const [mode, want] of [['normal', 1], ['dopa', null]]) assert.equal(E.view(E.apply(E.create({ mode }), { type: 'giveUp' }).state).result.restart, want);
});

test('stageStarted の save：通常の6面めに入ったときだけ。ほかの面と、ドパモードの6面めには付かない', async () => {
  const next = async (options) => step(await solve(freeze(E.create(options))), { type: 'next' }).events;
  const at = { stage: 5 };
  const [normal, dopa, other] = [await next({ island: 1, from: at }), await next({ island: 1, mode: 'dopa', stage: 5 }), await next({ island: 1, from: { stage: 4 } })];
  assert.deepEqual([normal, dopa, other].map(([e, ...rest]) => [e.type, e.stage, e.save, 'save' in e, rest.length]), [
    ['stageStarted', 6, true, true, 0], ['stageStarted', 6, undefined, false, 0], ['stageStarted', 5, undefined, false, 0],
  ]);
});

test('自動プレイの stage：通常の6面めから始められる。省くと1面めから', () => {
  const row = (options) => plain(Dopa.sim.playOne({ seed: 4, mode: 'normal', player: 'greedy', island: 1, ...options }));
  assert.deepEqual([row({ stage: 6 }).log[0].stage, row({}).log[0].stage, row({ stage: 7 }).log[0].stage], [6, 1, 1]);
  assert.deepEqual(row({ stage: 1 }), row({}));
  assert.deepEqual(plain(Dopa.sim.many({ n: 2, mode: 'normal', player: 'greedy', island: 1, stage: 6, seedFrom: 4 }))[0], row({ stage: 6 }));
});

// ---- 島2から（かべ T-507、にじ T-514）。ゲームと同じ、できている島が全部ある世界で ----

test('島2から：面ごとに決まった盤（かべ・にじも）が出て、手数は盤の par から。通常は解き方どおり、ドパモードはでたらめのタップで、10面を消し切って結果に着く', async () => {
  const { findFrontSetups } = await tool;
  const Real = loadEngine();
  const act = (state, action) => Real.engine.apply(freeze(state), action).state;
  const places = Real.config.islands.flatMap(({ label }, k) => (k ? [[k, label, 'normal'], [k, label, 'dopa']] : []));
  for (const [k, label, mode] of places) {
    const rng = Real.rng.create('island-' + (k + 1));
    let s = Real.engine.create({ seed: 5, mode, island: k + 1 });
    let progress = Real.save.empty().progress;
    Real.boards.islands[k][mode].forEach((id, i) => {
      const d = plain(Real.boards[mode].find((b) => b.id === id));
      const v = plain(Real.engine.view(s));
      assert.deepEqual([v.island, v.islandLabel, v.islands, v.stage, v.stages], [k + 1, label, Real.config.islands.length, i + 1, 10]);
      assert.deepEqual([v.board.w, v.board.h, v.board.walls], [d.w, d.h, (d.walls || []).map(([x, y]) => ({ x, y }))], id);
      assert.deepEqual(v.board.blocks.map((b) => [b.color, b.x, b.y, b.w, b.h]), d.blocks, id);
      assert.equal(v.moves.left, mode === 'normal' ? startMovesOf(d.par) : null, id);
      if (mode === 'normal') for (const { id: block, to } of findFrontSetups(Real, s.board, d.setups).moves) s = act(s, { type: 'move', id: block, to });
      for (let n = 0; s.phase === 'play'; n += 1) {
        assert.ok(n < 500 && mode === 'dopa', id);
        s = act(s, { type: 'tap', id: rng.pick(s.board.blocks).id });
      }
      assert.deepEqual(plain(Real.save.parse(Real.save.serialize({ ...plain(Real.save.empty()), mode, runs: { normal: null, dopa: null, [mode]: s } })).data.runs[mode]), plain(s), `${id}：書いて読んでも同じ`);
      ({ progress } = Real.progress.addStars(progress, s));
      s = act(s, { type: 'next' });
    });
    const { phase, result } = plain(Real.engine.view(s));
    assert.deepEqual([phase, result.cleared, result.reason, result.stage, result.grades], ['result', true, 'allClear', 10, Array(10).fill('best')], mode);
    assert.deepEqual(plain(progress.stars[mode]), Array.from(Real.config.islands, (_, i) => Array(10).fill(i === k ? 4 : 0)), '★は、その島の列だけに付く');
  }
});
