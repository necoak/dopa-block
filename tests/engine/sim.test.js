'use strict';
// 自動プレイ Dopa.sim（docs/api.md 9.5節、docs/backlog.md T-205）と、tools/sim.mjs の引数のテスト。
// 不変条件（I1〜I7）そのものは node tools/sim.mjs が測る。ここは、測る側が約束どおりに遊んでいるか。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { loadPoolEngine, ROOT } = require('../helpers/engine.js');
const { data, plain } = require('../helpers/boards.js');

const Dopa = loadPoolEngine(); // 盤1つのテストは、材料の盤でもする。通しの回は、ゲームと同じ島の10面
const S = Dopa.sim;
const B = Dopa.board;

// 盤1つを遊んだときの、1手ごとの { board, id, to, out, after }
function movesOf(options) {
  const list = [];
  const real = B.move;
  B.move = (board, id, to) => {
    const r = real(board, id, to);
    list.push({ board, id, to: plain(to), out: r.out, after: r.board });
    return r;
  };
  try {
    return { result: plain(S.playBoard(options)), list };
  } finally {
    B.move = real;
  }
}

// 1回を通して遊んだときの、1つの操作ごとの { before, action, after, events }
function actionsOf(options) {
  const list = [];
  const real = Dopa.engine.apply;
  Dopa.engine.apply = (before, action) => {
    const r = real(before, action);
    list.push({ before, action: plain(action), after: r.state, events: plain(r.events) });
    return r;
  };
  try {
    return { row: plain(S.playOne(options)), list };
  } finally {
    Dopa.engine.apply = real;
  }
}

// ---- 期待値を出すための、速さを考えない数え方 ----
const canGo = (board, id) => B.reach(board, id).some((p) => p.exit);
function rest(board) {
  let now = board;
  for (let id; (id = (now.blocks.find((b) => canGo(now, b.id)) || {}).id) !== undefined; ) now = B.tap(now, id).board;
  return now;
}
const putsOf = (board) =>
  board.blocks.flatMap((b) => B.reach(board, b.id).filter((p) => p.steps && !p.exit).map((p) => B.move(board, b.id, { x: p.x, y: p.y }).board));
const gain = (board) => board.blocks.length - rest(board).blocks.length;
const SCORE = {
  greedy: gain,
  ahead: (board) => {
    const left = rest(board);
    return left.blocks.length ? gain(board) + Math.max(0, ...putsOf(left).map(gain)) : Infinity;
  },
};
const shapeOf = (board) => plain(board.blocks).map((b) => [b.color, b.x, b.y, b.w, b.h].join()).sort().join(' ');

test('greedy・ahead：出せるものは先に全部出し、置き直す1手は、点がいちばん高く、その面でまだなっていない形になる手（かべのある盤でも）', () => {
  // かべのある盤：材料の盤の、出口に接しない空きマスをかべにしたもの（アイテムなしで解ける）
  const walled = {
    かべ1: data(5, 6, [['red', 'left', 1, 2], ['blue', 'bottom', 3, 2], ['yellow', 'right', 3, 3], ['green', 'top', 2, 3]], [
      ['green', 0, 0, 1, 2], ['green', 3, 1, 1, 1], ['green', 3, 0, 1, 1], ['blue', 1, 0, 1, 3], ['red', 2, 2, 3, 1], ['red', 2, 0, 1, 1], ['green', 1, 3, 1, 2], ['yellow', 2, 3, 2, 1], ['yellow', 4, 3, 1, 3], ['green', 0, 3, 1, 2], ['green', 4, 0, 1, 1],
    ], [[2, 4], [3, 4], [0, 5], [1, 5]]),
    かべ2: data(5, 6, [['red', 'right', 3, 2], ['blue', 'top', 1, 3], ['yellow', 'left', 3, 2], ['green', 'bottom', 0, 3]], [
      ['yellow', 3, 4, 2, 1], ['green', 2, 2, 3, 1], ['red', 3, 5, 2, 1], ['blue', 0, 0, 3, 1], ['red', 2, 1, 1, 1], ['green', 0, 5, 1, 1], ['green', 1, 2, 1, 3], ['blue', 3, 0, 1, 2], ['yellow', 1, 5, 2, 1], ['red', 0, 4, 1, 1], ['green', 2, 3, 2, 1],
    ], [[4, 0], [0, 1], [1, 1], [4, 1]]),
  };
  const boardOf = (id) => B.fromData(walled[id] || Dopa.boards.normal.find((d) => d.id === id));
  for (const [player, ids] of [['greedy', ['n006', 'n080', 'n150', 'かべ1']], ['ahead', ['n004', 'n031', 'n040', 'かべ2']]]) {
    let puts = 0;
    for (const id of ids) {
      const { list, result } = movesOf({ board: boardOf(id), player, seed: 3 });
      const seen = new Set();
      for (const { board, out, after } of list) {
        seen.add(shapeOf(board));
        const open = board.blocks.some((b) => canGo(board, b.id));
        assert.equal(out, open, `${id}：出せるものがあるのに置き直した`);
        if (out) continue;
        puts += 1;
        const all = putsOf(board);
        const fresh = all.filter((b) => !seen.has(shapeOf(b)));
        if (fresh.length) assert.ok(!seen.has(shapeOf(after)), `${id}：1度なった形に戻った`);
        assert.equal(SCORE[player](after), Math.max(...(fresh.length ? fresh : all).map(SCORE[player])), `${player} ${id}`);
      }
      assert.deepEqual([result.cleared, result.moves, result.setups], [true, list.length, list.filter((m) => !m.out).length]);
    }
    assert.ok(puts >= 5, `${player}：置き直した手が少なすぎて確かめられない（${puts}）`);
  }
});

test('playBoard：れんぞくの最高は、置き直しのあいだに続けて出した数。同じシードなら同じ。消し切れない盤では止まる', () => {
  const board = B.fromData(Dopa.boards.normal.find((d) => d.id === 'n006'));
  const { result, list } = movesOf({ board, player: 'greedy', seed: 5 });
  const runs = list.map((m) => (m.out ? 'o' : '-')).join('').split('-').map((s) => s.length);
  assert.equal(result.bestStreak, Math.max(...runs));
  assert.deepEqual(plain(S.playBoard({ board, player: 'greedy', seed: 5 })), result);
  // 赤の前を、出口に収まらない青の壁がふさいでいる（正しい盤では起きない）
  const walled = B.fromData(data(3, 3, [['red', 'right', 0, 2]], [['red', 0, 0, 1, 2], ['blue', 1, 0, 1, 3], ['blue', 2, 0, 1, 3]]));
  const { cleared, setups } = S.playBoard({ board: walled, player: 'ahead', seed: 1 });
  assert.equal(cleared, false);
  assert.ok(setups <= 60, `置き直し ${setups}`);
});

test('playOne：結果はエンジンの数のまま。アイテムは止まったときだけ使い、取り消しは使わない。使えるものがなければ、おわる', () => {
  let items = 0;
  let ends = 0;
  for (let seed = 1; seed <= 25; seed += 1) {
    const { row, list } = actionsOf({ seed, mode: 'normal', player: 'greedy' });
    const last = list[list.length - 1];
    const { result, moves } = plain(Dopa.engine.view(last.after));
    assert.deepEqual([row.cleared, row.stage, row.movesUsed, row.movesLeft, row.bestStreak, row.score, row.shards], [result.cleared, result.stage, result.movesUsed, moves.left, result.bestStreak, result.score, result.shards]);
    for (const { before, action, events } of list) {
      assert.ok(!events.some((e) => e.type === 'rejected'), JSON.stringify(action));
      assert.notEqual(action.type, 'undo');
      if (action.type === 'item') {
        items += 1;
        assert.equal(before.phase, 'stuck');
        // ハンマーがあれば、壊したあとに出せる数が、どこにハンマーを使うよりも少なくない
        const after = (at) => B.useItem(before.board, action.item, at).board;
        const open = (board) => (board.blocks.length ? board.blocks.filter((b) => canGo(board, b.id)).length : Infinity);
        const all = before.board.blocks.map((b) => (before.items.hammer ? B.useItem(before.board, 'hammer', { x: b.x, y: b.y }).board : after(action)));
        assert.ok(open(after(action)) >= Math.max(...all.map(open)));
      }
      if (action.type === 'giveUp') {
        ends += 1;
        // もう消し切れなくなったら、もどさずに終わる（止まったときは、届くかもしれないアイテムが必ずある）
        assert.ok(row.ended === 'unfinished' || (before.phase === 'over' && row.ended === 'hopeless'));
      }
    }
    // 手数の警告は、出した手では1度も出ない。「ここまで！」の前には、その面で必ず1度は出ている（アイテムで壊した面を除く）
    let [warned, broke] = [false, false];
    for (const { action, events } of list) {
      const has = (type) => events.some((e) => e.type === type);
      if (has('stageStarted')) [warned, broke] = [false, false];
      if (has('movesLow')) warned = true;
      if (action.type === 'item') broke = true;
      assert.ok(!has('movesLow') || (action.type === 'move' && !has('blockOut')));
      if (has('hopeless')) assert.ok(warned || broke, `シード ${seed}`);
    }
    assert.equal(row.log.length, row.stage);
    assert.equal(row.log.reduce((sum, s) => sum + s.setups, 0), list.filter((a) => a.action.type === 'move' && !a.events.some((e) => e.type === 'blockOut')).length);
    const rated = list.flatMap((a) => a.events.filter((e) => e.type === 'stageRated')).map((e) => [e.stage, e.movesLeft, e.grade, e.combo, e.score]);
    assert.deepEqual(row.log.filter((s) => s.grade !== null).map((s) => [s.stage, s.left, s.grade, s.combo, s.score]), rated);
    assert.equal(rated.length, row.cleared ? 10 : row.stage - 1);
  }
  assert.ok(items > 3 && ends > 3, `アイテム ${items}回、おわる ${ends}回`);
});

test('random：ドパモードでは、でたらめのタップだけ（出られないブロックも押す）で消し切る。アイテムも引くのも使わない', () => {
  const { row, list } = actionsOf({ seed: 2, mode: 'dopa', player: 'random' });
  assert.deepEqual([row.cleared, row.ended, row.stage, row.movesLeft], [true, 'allClear', 10, null]);
  assert.deepEqual([...new Set(list.map((a) => a.action.type))].sort(), ['next', 'tap']);
  assert.ok(list.some((a) => a.events[0].type === 'tapBlocked'));
});

test('many・stats：シードの順に n 回。分けて回しても同じ。まとめの数が、1回ずつの数と合う', () => {
  const rows = plain(S.many({ n: 12, mode: 'normal', player: 'greedy', seedFrom: 4 }));
  assert.deepEqual(rows.map((r) => r.seed), Array.from({ length: 12 }, (_, i) => i + 4));
  assert.deepEqual(rows, plain([...S.many({ n: 5, mode: 'normal', player: 'greedy', seedFrom: 4 }), ...S.many({ n: 7, mode: 'normal', player: 'greedy', seedFrom: 9 })]));
  const row = (cleared, grades, more) => ({ cleared, stage: grades.length, movesUsed: 100, bestStreak: 20, score: 900, shards: 300, ended: 'allClear', log: grades.map((grade) => ({ grade })), ...more });
  const s = plain(S.stats([row(true, ['best', 'great', 'great', 'plain']), row(false, ['close', null], { ended: 'unfinished', movesUsed: 50, stage: 3, bestStreak: 30, score: 100, shards: 100 })]));
  assert.deepEqual(s, { n: 2, clearRate: 0.5, bestStreakMean: 25, movesMean: 75, stageMean: 3.5, scoreMean: 500, shardsMean: 200, unfinished: 1, gradeShares: { best: 1 / 5, great: 2 / 5, close: 1 / 5, good: 0, plain: 1 / 5 } });
});

// ---- tools/sim.mjs ----
const sim = (...args) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'sim.mjs'), ...args.flat()], { encoding: 'utf8' });
  return { status, stdout, stderr };
};

test('tools/sim.mjs：引数の間違いは終了コード2', () => {
  const work = path.join(os.tmpdir(), 'dopa-sim-never');
  const bad = [
    ['--nn'], ['--n', 'x'], ['--n=5'], ['--rate', '0'], ['--workers', '0'], ['--boards', '0'],
    ...['0/6', '7/6', '1', '1/0', 'x/6', '1.5/6'].map((part) => ['--part', part, '--work', work]),
    ['--part'], ['--part', '1/6'], ['--merge'], ['--merge', '--work'], ['--work', work], ['--part', '1/6', '--merge', '--work', work],
  ];
  for (const args of bad) assert.equal(sim(args).status, 2, args.join(' '));
  assert.ok(!fs.existsSync(work));
  assert.equal(sim('--help').status, 0);
});

test('tools/sim.mjs：--part で分けて --merge した表・合否・終了コードが、分けないときと、時間の行のほか1文字も同じ（順・--workers・分ける数がちがっても）。足りない・混ぜられない結果は、理由を言って終了コード2', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dopa-sim-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const FEW = ['--n', '10', '--boards', '1'];
  const work = ['--work', path.join(root, 'new', 'work')];
  const refused = (args, ...words) => {
    const { status, stdout, stderr } = sim(args);
    assert.deepEqual([status, stdout], [2, ''], args.join(' '));
    for (const word of words) assert.ok(stderr.includes(word), `「${word}」がない：${stderr}`);
  };
  refused(['--merge', ...work], '--part の結果がありません');
  // 4つに分けた4つめ・2つめと、2つに分けた1つめで、ちょうど全部
  const part = (value, workers) => {
    const { status, stderr, stdout } = sim(FEW, '--part', value, work, '--workers', workers);
    assert.deepEqual([status, stderr], [0, ''], value);
    assert.doesNotMatch(stdout, /^結果:/m, '1つだけの結果を、全体の合否と読ませない');
  };
  part('4/4', '3');
  part('1/2', '4');
  refused([...FEW, '--merge', ...work], '--part 2/4');
  part('2/4', '2');
  const lines = ({ stdout }) => stdout.split('\n').filter((line) => !line.startsWith('かかった時間: '));
  const [whole, merged] = [sim(FEW), sim(FEW, '--merge', work)];
  assert.match(merged.stdout, /\n結果: \d+\/7 合格\n$/);
  assert.deepEqual([lines(merged), merged.status, merged.stderr], [lines(whole), whole.status, '']);

  // 回数・倍率・エンジンの中身のちがう結果
  refused(['--merge', ...work], '回数（', '10回・盤1つ1回', '4000回・盤1つ80回');
  refused([...FEW, '--rate', '1.6', '--merge', ...work], '--rate', '1.6');
  const file = path.join(work[1], 'sim-2-4.json');
  const good = fs.readFileSync(file, 'utf8');
  const made = JSON.parse(good);
  const engine = Object.keys(made.basis).find((key) => key.includes('src/engine/'));
  fs.writeFileSync(file, JSON.stringify({ ...made, basis: { ...made.basis, [engine]: 'x' } }));
  refused([...FEW, '--merge', ...work], 'sim-2-4.json：src/engine/ の中身 がちがう');
  fs.writeFileSync(file, good.slice(0, 50));
  refused([...FEW, '--merge', ...work], 'sim-2-4.json：読めない');
});
