'use strict';
// 一覧から始めて遊ぶ通し（持ち主：qa。T-509）。session.test.js（少ない回数）と session.long.js（多い回数）が使う。
//
// 画面の保存のつなぎ（src/ui/saved.js）をそのまま読み込み、置き場（localStorage）だけを作りものにして、
// 画面と同じ呼び方（saved.begin・saved.note・saved.load）で、できている全部の面を両方のモードで遊ぶ。
// 混ぜるもの：途中で閉じて開き直す・失敗して半分の始めから・6面めから始める・モードを替える（途中の回はモードごとに残る）・
// 済んだ面を選び直す・途中の回を残したまま別の面から始める（前の回は閉じる）。
//
// 期待値は、このファイルで別に数える（docs/stage-plan.md 3・4節、企画書5・7節）：
//   かけら（消したマス × 評価の倍率。途中で終わった面の分は等倍）、★（面ごとの最高）、スコア（1個ごとに 10×その面の連続の数 ＋
//   残った手数 × 200）、開いたステージと面、ステージのスコア、上がった面の印と新記録（前にクリアしたときとくらべる）、
//   記録（クリアの回数・いちばん先の面・れんぞく）、模型。
//
// 「全部の面の通し」（いまは30面）は、同じモードで、できているステージの10面を全部消し切るまで（tally.journeys）。数えたら、また1面めから数える。
// journeys を渡すと、その回数に届くまで回し、始める面は通しの次の面を選ぶことを多くする。

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { engineFiles, ROOT } = require('../helpers/engine.js');
const { solve } = require('./solver.js');
const D = require('./design.js');

const plain = (v) => structuredClone(v);
const MODES = ['normal', 'dopa'];
const total = (list) => list.reduce((a, b) => a + b, 0);

// stage-plan.md 4節の★の表
const PLAN = fs.readFileSync(path.join(ROOT, 'docs', 'stage-plan.md'), 'utf8');
const STAR_OF = (() => {
  const body = PLAN.match(/\n\| 評価 \| ★ \|\n\|[- |]+\|\n((?:\|.*\n)+)/);
  if (!body) throw new Error('stage-plan.md 4節の★の表が読めない');
  const out = {};
  for (const line of body[1].trim().split('\n')) {
    const [, names, value] = line.split('|').map((c) => c.trim());
    const found = value.match(/^★(\d)つ(と、かんむり)?$/);
    if (!found) throw new Error(`★の表が読めない：${value}`);
    for (const label of names.split('・')) out[label] = found[2] ? 4 : Number(found[1]);
  }
  return out;
})();
const MULTIPLIER = Object.fromEntries(D.GRADES.map((g) => [g.label, g.multiplier]));

function load(device) {
  const sandbox = { console };
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);
  const files = [...engineFiles(), path.join(ROOT, 'src', 'ui', 'saved.js')];
  for (const file of files) vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  const app = sandbox.Dopa;
  app.ui.store = {
    read: () => device.text,
    write: (key, text) => {
      device.text = text;
      return true;
    },
  };
  app.ui.saved.load();
  return app;
}

module.exports = function sessions({ runs: target, seed, journeys = 0 }) {
  const device = { text: null };
  let app = load(device);
  const rng = app.rng.create(seed);
  const { islands } = app.config;
  const count = islands.length;
  const SIZE = 10;
  const halfOf = (stage) => (stage <= 5 ? 1 : 6);
  const zeros = () => Array.from({ length: count }, () => Array(SIZE).fill(0));

  const solved = new Map();
  function putFor(board) {
    const key = JSON.stringify([board.exits, board.walls || [], board.blocks]);
    if (!solved.has(key)) solved.set(key, solve(app.board, board).moves[0]);
    return solved.get(key);
  }
  const data = (mode, id) => app.boards[mode].find((d) => d.id === id);
  const startMoves = (mode, island, stage) => (mode === 'dopa' ? null : D.startMovesOf(data(mode, app.boards.islands[island - 1][mode][stage - 1]).par));

  // 別に数えるもの
  const want = {
    shards: 0,
    records: { clears: 0, bestStage: 0, bestStreak: 0 },
    stars: { normal: zeros(), dopa: zeros() },
    scores: { normal: zeros(), dopa: zeros() },
    shown: { normal: zeros(), dopa: zeros() },
  };
  const counters = { normal: null, dopa: null }; // 途中の回ごとに、このファイルで数えた分

  const tally = {
    started: 0, finished: 0, cleared: 0, failed: 0, closedByNew: 0, reload: 0, reloadMidRun: 0, reloadClear: 0, switched: 0,
    from6: 0, restarted: 0, restartFront: 0, restartBack: 0, reselect: 0, faces: 0, up: 0, record: 0, noRecord: 0, gold: 0,
    stuck: 0, over: 0, undo: 0, item: 0, fresh: 0, journeys: 0, rainbowOut: 0, rainbowBroken: 0,
  };
  // ステージごとに数える（いちばん新しいステージが、本当に混ざったか。T-516）
  const per = () => Array(count).fill(0);
  const byIsland = { faces: per(), cleared: per(), failed: per(), reloadMidRun: per(), closedByNew: per(), restarted: per(), from6: per() };
  // いまの通しで消し切った面
  const seen = { normal: null, dopa: null };
  const newJourney = (mode) => {
    seen[mode] = Array.from({ length: count }, () => new Set());
  };
  MODES.forEach(newJourney);
  const startsPerIsland = { normal: Array(count).fill(0), dopa: Array(count).fill(0) };
  // 模型・始めのアイテムまで踏むために、かけらは端末を替えるまで積み上がる
  const faceOk = { normal: zeros(), dopa: zeros() };

  const newCounter = (mode, island, stage) => ({
    island, stage, from: stage, moves: startMoves(mode, island, stage), cells: 0, shards: 0, combo: 0, points: 0, streak: 0, best: 0, hist: null,
  });
  const copy = (c) => ({ ...c, hist: null });

  function modelsOf(shards) {
    let rest = shards;
    return Array.from(app.config.models).map((m) => {
      const have = Math.min(rest, m.need);
      rest -= have;
      return have === m.need;
    });
  }

  // 回が終わった（結果に着いた）。面の分の足し方と、記録・ステージのスコアの印
  function finish(mode, cleared, island, stage, label) {
    const c = counters[mode];
    want.shards += c.shards + c.cells; // 途中の面の分は等倍（消し切った面の分は、もう倍率を掛けて入っている）
    if (mode === 'normal') {
      if (cleared) want.records.clears += 1;
      want.records.bestStage = Math.max(want.records.bestStage, (island - 1) * SIZE + stage);
      want.records.bestStreak = Math.max(want.records.bestStreak, c.best);
    }
    counters[mode] = null;
    tally.finished += 1;
    tally[cleared ? 'cleared' : 'failed'] += 1;
    const k = island - 1;
    byIsland[cleared ? 'cleared' : 'failed'][k] += 1;
    const scores = want.scores[mode][k];
    const before = total(want.shown[mode][k]);
    const expect = {
      island,
      cleared,
      score: total(scores),
      before,
      record: cleared && before > 0 && total(scores) > before,
      gold: want.stars[mode][k].every((v) => v >= 3),
      ups: scores.map((s, j) => cleared && want.shown[mode][k][j] > 0 && s > want.shown[mode][k][j]),
    };
    if (cleared) {
      if (expect.record) tally.record += 1;
      else if (before > 0) tally.noRecord += 1;
      if (expect.ups.some(Boolean)) tally.up += 1;
      if (expect.gold) tally.gold += 1;
      want.shown[mode][k] = scores.slice();
    }
    return expect;
  }

  function checkIslandResult(expect, label) {
    const got = plain(app.ui.saved.last.island);
    assert.deepEqual(
      { island: got.island, cleared: got.cleared, score: got.score, before: got.before, record: got.record, gold: got.gold, ups: got.stages.map((s) => s.up) },
      expect,
      `${label}：ステージのスコアの画面`,
    );
    assert.equal(got.score, total(got.stages.map((s) => s.score)), `${label}：合計`);
  }

  // 保存の中身と一覧が、別に数えた値と合う
  function check(label) {
    const progress = plain(app.ui.saved.data.progress);
    assert.equal(progress.shards, want.shards, `${label}：かけら`);
    assert.deepEqual(progress.records, want.records, `${label}：記録`);
    for (const key of ['stars', 'scores', 'shown']) assert.deepEqual(progress[key], want[key], `${label}：${key}`);
    assert.deepEqual(plain(app.progress.view(app.ui.saved.data.progress).models.map((m) => m.done)), modelsOf(want.shards), `${label}：模型`);
    assert.deepEqual(plain(app.progress.view(app.ui.saved.data.progress).scores), { normal: total(want.scores.normal.map(total)), dopa: total(want.scores.dopa.map(total)) }, `${label}：スコアの合計`);
    for (const mode of MODES) {
      const map = plain(app.progress.map(app.ui.saved.data.progress, mode));
      let open = true;
      const starts = [];
      map.islands.forEach((island, k) => {
        const stars = want.stars[mode][k];
        const cleared = stars[SIZE - 1] > 0;
        const where = `${label}：${mode} ステージ${k + 1}`;
        assert.deepEqual([island.open, island.cleared, island.score, island.gold], [open, cleared, total(want.scores[mode][k]), stars.every((v) => v >= 3)], where);
        island.stages.forEach((s, j) => {
          const reached = open && (j === 0 || stars[j - 1] > 0);
          const can = mode === 'dopa' ? reached : reached && (j === 0 || j === 5);
          assert.deepEqual([s.open, s.cleared, s.stars + (s.crown ? 1 : 0), s.score], [can, stars[j] > 0, stars[j], want.scores[mode][k][j]], `${where} ${j + 1}面`);
          if (can) starts.push({ island: k + 1, stage: j + 1, open: can, cleared: stars[j] > 0, done: cleared });
        });
        open = open && cleared;
      });
      // 次に遊ぶところ：通常は、まだクリアしていないステージの、始められるいちばん先の面。ドパモードは、始められてまだ済んでいない、いちばん先の面
      const rest = starts.filter((s) => !(mode === 'dopa' ? s.cleared : s.done));
      const next = rest.length ? { island: rest[rest.length - 1].island, stage: rest[rest.length - 1].stage } : { island: count, stage: 1 };
      assert.deepEqual(map.now, next, `${label}：${mode} 次に遊ぶところ`);
    }
  }

  // 閉じて開き直す（アプリを作り直す）。途中の回も進み具合も、そのまま
  function reopen(label) {
    const before = plain(app.ui.saved.data);
    app = load(device);
    const after = plain(app.ui.saved.data);
    for (const mode of MODES) if (before.runs[mode] && before.runs[mode].phase === 'result') before.runs[mode] = null;
    // 1回も書いていないあいだは、置き場は空
    if (device.text !== null) assert.deepEqual(after, before, `${label}：開き直したら変わった`);
    tally.reload += 1;
    if (MODES.some((m) => after.runs[m])) tally.reloadMidRun += 1;
    for (const m of MODES) if (after.runs[m]) byIsland.reloadMidRun[after.runs[m].island - 1] += 1;
    if (MODES.some((m) => after.runs[m] && after.runs[m].phase === 'clear')) tally.reloadClear += 1;
  }

  // 一覧で始められる面（src/ui/map.js と同じ読み方：面は cleared・open・いまの面が押せる。通常は、押すと始められる面へ輪が移る）
  function startable(mode) {
    const map = plain(app.progress.map(app.ui.saved.data.progress, mode));
    const out = [];
    for (const island of map.islands) for (const s of island.stages) if (s.open) out.push({ island: island.island, stage: s.stage, cleared: s.cleared });
    return { now: map.now, out };
  }

  // 新しく始める。途中の回があれば閉じる（saved.begin）。そのとき、前の回の分を別に数える
  function begin(mode, at, label) {
    const old = app.ui.saved.data.runs[mode];
    if (old) {
      const c = counters[mode];
      assert.ok(c, `${label}：途中の回がある`);
      // 評価の札で閉じる回は、次の面へ進んでから「おわる」（最後の面なら、クリアになる）
      let cleared = false;
      let stage = old.stage;
      if (old.phase === 'clear') {
        if (old.stage === SIZE) cleared = true;
        else {
          stage += 1;
          c.combo = 0;
          c.points = 0;
        }
      }
      finish(mode, cleared, old.island, stage, label);
      tally.closedByNew += 1;
      byIsland.closedByNew[old.island - 1] += 1;
    }
    const state = app.ui.saved.begin(tally.started + 1, mode, at);
    tally.started += 1;
    startsPerIsland[mode][at.island - 1] += 1;
    if (at.stage === 6 && mode === 'normal') {
      tally.from6 += 1;
      byIsland.from6[at.island - 1] += 1;
    }
    assert.deepEqual([state.mode, state.island, state.stage], [mode, at.island, at.stage], `${label}：始めの面`);
    counters[mode] = newCounter(mode, at.island, at.stage);
    // 始めのアイテム：模型で決まる数と種類（きょうりゅうでバクダン、おしろでロケット、ロボットで2つ）
    if (mode === 'normal') {
      const done = modelsOf(want.shards);
      const held = app.config.items.reduce((sum, { key }) => sum + state.items[key], 0);
      assert.equal(held, done[5] ? 2 : 1, `${label}：始めのアイテムの数`);
      if (!done[1]) assert.equal(state.items.bomb, 0, label);
      if (!done[3]) assert.equal(state.items.rocket, 0, label);
    }
  }

  // 1回の操作。画面と同じに、engine.apply → saved.note
  function act(mode, action, label) {
    const state = app.ui.saved.data.runs[mode];
    const c = counters[mode];
    const stuck = state.phase === 'stuck';
    const colors = new Map(Array.from(state.board.blocks, (b) => [b.id, b.color]));
    const r = app.engine.apply(state, action);
    assert.notEqual(r.events[0].type, 'rejected', `${label}：${JSON.stringify(action)} ${r.events[0].reason}`);
    if (action.type === 'move' || action.type === 'item') c.hist = copy(c);
    if (action.type === 'item' && stuck && mode === 'normal') c.moves += D.STUCK_MOVES;
    if (action.type === 'move' && mode === 'normal') c.moves -= 1; // 面を消し切った手も、数えてから点にする
    let out = false;
    let cleared = false;
    let ended = null;
    for (const e of r.events) {
      if (e.type === 'blockOut') {
        out = true;
        c.cells += e.w * e.h;
        c.combo += 1;
        c.points += 10 * c.combo;
        c.streak += 1;
        c.best = Math.max(c.best, c.streak);
      }
      if (e.type === 'blockBroken') c.cells += e.w * e.h;
      // にじで出しても、消したマスと点の数え方は、ほかの色と同じ（上と下で、色を見ずに数える）。出た出口の色は、にじにだけ付く
      if (e.type === 'blockOut') {
        const rainbow = colors.get(e.id) === 'rainbow';
        assert.equal(e.exit !== undefined, rainbow, `${label}：出た出口の色は、にじのときだけ`);
        if (rainbow) tally.rainbowOut += 1;
      }
      if (e.type === 'blockBroken' && colors.get(e.id) === 'rainbow') tally.rainbowBroken += 1;
      if (e.type === 'undone') Object.assign(c, c.hist, { hist: null });
      if (e.type === 'stageRated') {
        cleared = true;
        const k = r.state.island - 1;
        const at = r.state.stage - 1;
        const score = c.points + (mode === 'normal' ? c.moves * 200 : 0);
        assert.equal(e.score, score, `${label}：面のスコア`);
        want.stars[mode][k][at] = Math.max(want.stars[mode][k][at], STAR_OF[e.label]);
        want.scores[mode][k][at] = Math.max(want.scores[mode][k][at], score);
        c.shards += c.cells * MULTIPLIER[e.label];
        c.cells = 0;
        faceOk[mode][k][at] += 1;
        seen[mode][k].add(at);
        if (seen[mode].every((faces) => faces.size === SIZE)) {
          tally.journeys += 1;
          newJourney(mode);
        }
        tally.faces += 1;
        byIsland.faces[k] += 1;
      }
      if (e.type === 'runEnded') ended = e;
      if (e.type === 'stageStarted') {
        c.stage = r.state.stage;
        c.moves = startMoves(mode, r.state.island, r.state.stage);
        c.combo = 0;
        c.points = 0;
        c.hist = null;
      }
    }
    if (action.type === 'move' && !out) {
      c.streak = 0;
      c.combo = 0;
    }
    if (action.type === 'tap' && r.events.some((e) => e.type === 'tapBlocked')) tally.tapBlocked = (tally.tapBlocked || 0) + 1;
    if (action.type === 'undo') tally.undo += 1;
    if (action.type === 'item') tally.item += 1;
    if (mode === 'normal' && r.state.phase !== 'result') assert.equal(r.state.movesLeft, c.moves, `${label}：手数`);
    app.ui.saved.note(r.state);
    if (ended) {
      const expect = finish(mode, ended.cleared, r.state.island, r.state.stage, label);
      assert.equal(app.ui.saved.data.runs[mode], null, `${label}：終わった回は残らない`);
      checkIslandResult(expect, label);
      return { ended, restart: plain(app.engine.view(r.state).result).restart, island: r.state.island };
    }
    return { cleared, state: r.state };
  }

  function exitable(board) {
    return board.blocks.filter((b) => app.board.reach(board, b.id).some((p) => p.exit));
  }
  function exitMove(board, b) {
    const to = app.board.reach(board, b.id).find((p) => p.exit);
    return { type: 'move', id: b.id, to: { x: to.x, y: to.y } };
  }
  function idleMove(board) {
    const blocks = Array.from(board.blocks);
    for (let i = blocks.length - 1; i >= 0; i -= 1) {
      const j = rng.int(i + 1);
      [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
      const b = blocks[i];
      const to = app.board.reach(board, b.id).find((p) => !p.exit && (p.x !== b.x || p.y !== b.y));
      if (to) return { type: 'move', id: b.id, to: { x: to.x, y: to.y } };
    }
    return null;
  }

  // 次の操作。style：good（解き方どおり）・sloppy（ときどきむだ・アイテム・もどす）・fail（手数を使い切る）
  function choose(state, style) {
    if (state.phase === 'clear') return { type: 'next' };
    if (state.phase === 'stuck' || state.phase === 'over') {
      tally[state.phase] += 1;
      if (style !== 'fail' && state.history.length && rng.int(3) === 0) return { type: 'undo' };
      const items = app.config.items.filter(({ key }) => state.items[key] > 0);
      if (style === 'good' && state.phase === 'stuck' && items.length && rng.int(2) === 0) {
        const block = rng.pick(Array.from(state.board.blocks));
        return { type: 'item', item: rng.pick(items).key, x: block.x, y: block.y, dir: 'row' };
      }
      return { type: 'giveUp' };
    }
    const { board, mode } = state;
    const open = exitable(board);
    if (mode === 'dopa') {
      if (rng.int(60) === 0) {
        const block = rng.pick(Array.from(board.blocks));
        return { type: 'item', item: rng.pick(['hammer', 'bomb', 'rocket']), x: block.x, y: block.y, dir: 'row' };
      }
      return { type: 'tap', id: rng.pick(open.length && rng.int(5) ? open : Array.from(board.blocks)).id };
    }
    if (style === 'fail' && state.items.hammer > 0 && rng.int(4) === 0) {
      const block = rng.pick(Array.from(board.blocks));
      return { type: 'item', item: 'hammer', x: block.x, y: block.y }; // 助けを先に使い切ると、「ここまで！」になる
    }
    if (style === 'fail' && rng.int(4) > 0) {
      const idle = idleMove(board);
      if (idle) return idle;
    }
    if (style === 'sloppy') {
      if (rng.int(25) === 0 && state.history.length) return { type: 'undo' };
      if (rng.int(8) === 0) {
        const idle = idleMove(board);
        if (idle) return idle;
      }
      if (rng.int(30) === 0 && state.items.hammer > 0) {
        const block = rng.pick(Array.from(board.blocks));
        return { type: 'item', item: 'hammer', x: block.x, y: block.y };
      }
    }
    if (open.length) return exitMove(board, rng.pick(open));
    const next = putFor(plain(board));
    return next ? { type: 'move', id: next.id, to: next.to } : { type: 'giveUp' };
  }

  // 通しの次に始める面：まだ消し切っていない、いちばん前の面の手前で、始められるいちばん先の面
  function ahead(mode, out) {
    const k = seen[mode].findIndex((faces) => faces.size < SIZE);
    let missing = 0;
    while (seen[mode][k].has(missing)) missing += 1;
    const can = out.filter((s) => s.island === k + 1 && s.stage <= missing + 1);
    return can.length ? can[can.length - 1] : out[0];
  }

  // まっさらな端末に替える（全部★3つのまま回り続けると、ステージが開く・上がった面の印・新記録を、ほとんど踏まない）
  function wipe() {
    device.text = null;
    app = load(device);
    want.shards = 0;
    want.records = { clears: 0, bestStage: 0, bestStreak: 0 };
    for (const key of ['stars', 'scores', 'shown']) want[key] = { normal: zeros(), dopa: zeros() };
    counters.normal = null;
    counters.dopa = null;
    MODES.forEach(newJourney);
    tally.fresh += 1;
  }

  let lastMode = null;
  let restart = null; // 失敗した直後の「はじめから」「セーブポイントから」
  let wipeAt = 80;
  let visits = 0;
  while (tally.finished < target || tally.journeys < journeys) {
    visits += 1;
    assert.ok(visits < Math.max(target, journeys * 4) * 40, `終わらない：${JSON.stringify(tally)}`);
    const label = `訪問${visits}`;
    if (tally.finished >= wipeAt) {
      wipeAt += 80;
      wipe();
      restart = null;
      lastMode = null;
    }
    if (rng.int(4) === 0) reopen(label);
    let mode = rng.pick(MODES);
    if (restart) mode = restart.mode;
    if (lastMode && mode !== lastMode) tally.switched += 1;
    lastMode = mode;
    const other = plain(app.ui.saved.data.runs[mode === 'normal' ? 'dopa' : 'normal']);
    if (restart) {
      begin(mode, restart.at, label);
      tally.restarted += 1;
      byIsland.restarted[restart.at.island - 1] += 1;
      tally[restart.at.stage === 1 ? 'restartFront' : 'restartBack'] += 1;
      restart = null;
    } else if (!app.ui.saved.data.runs[mode] || rng.int(5) === 0) {
      const { now, out } = startable(mode);
      let choice = rng.int(2) ? { island: now.island, stage: now.stage } : rng.pick(out);
      if (journeys && rng.int(4) > 0) choice = ahead(mode, out);
      const picked = out.find((s) => s.island === choice.island && s.stage === choice.stage);
      if (picked && picked.cleared) tally.reselect += 1;
      begin(mode, { island: choice.island, stage: choice.stage }, label);
    }
    assert.deepEqual(plain(app.ui.saved.data.runs[mode === 'normal' ? 'dopa' : 'normal']), other, `${label}：もう1つのモードの回に触った`);
    const style = mode === 'dopa' ? 'good' : rng.pick(['good', 'good', 'good', 'sloppy', 'fail']);
    // この訪問で指す回数。小さいと、途中で一覧へ戻るか閉じる
    const budget = rng.int(4) === 0 ? 1 + rng.int(30) : 100000;
    for (let i = 0; i < budget && app.ui.saved.data.runs[mode]; i += 1) {
      const state = app.ui.saved.data.runs[mode];
      if (rng.int(400) === 0) break; // 「ステージ」で一覧へ
      const r = act(mode, choose(state, style), label);
      if (r.ended) {
        if (r.restart !== null && r.restart !== undefined) {
          assert.equal(r.restart, halfOf(r.ended.stage), `${label}：始め直す面`);
          if (rng.int(2)) restart = { mode, at: { island: r.island, stage: r.restart } };
        } else assert.ok(r.ended.cleared || mode === 'dopa', label);
      }
      if (r.cleared && rng.int(40) === 0) reopen(`${label} 札で`);
      else if (rng.int(300) === 0) reopen(`${label} 途中で`);
    }
    check(label);
  }
  // さいごに、開き直しても同じ
  reopen('おわり');
  check('おわり');
  return { tally, byIsland, startsPerIsland, faceOk, want, visits };
};
