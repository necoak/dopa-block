'use strict';
// 積み上がり Dopa.progress（docs/api.md 8節、企画書7節「かけらと模型」「保存」、docs/backlog.md T-205）と、★とスコアと地図（docs/api.md 11.5節、T-502・T-510）のテスト。
// 期待値は企画書7節の表から写したもの：いえ300・きょうりゅう600・ロケット1000・おしろ1500・くじら2200・ロボット3000・きかんしゃ3600・かんらんしゃ4200
// （ここまでの合計は 300・900・1900・3400・5600・8600・12200・16400）

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine, loadPoolEngine } = require('../helpers/engine.js');
const { freeze, plain } = require('../helpers/boards.js');

const Dopa = loadEngine();
const P = Dopa.progress;
const ZERO = Array(10).fill(0);
// できている島の数だけ並べる。list は始めの島の分で、うしろは0（島が増えても、直さなくてよい）
const upTo = (list) => Array.from(Dopa.config.islands, (_, k) => list[k] || ZERO);
const NONE = upTo([]); // どの面もまだ
const NAMES = ['house', 'dinosaur', 'rocket', 'castle', 'whale', 'robot', 'train', 'wheel'];
const NEED = [300, 600, 1000, 1500, 2200, 3000, 3600, 4200];

const progressOf = (shards, records) => freeze({ shards, records: { clears: 0, bestStage: 0, bestStreak: 0, ...records } });

// 結果に着いた回。かけらの数などは直に決める（回の中の数え方は engine.test.js が見る）
function ended(shards, { mode = 'normal', reason = 'noMoves', stage = 3, best = 12, scores = [] } = {}) {
  const state = plain(Dopa.engine.create({ seed: 1, mode }));
  return freeze({ ...state, phase: 'result', reason, stage, streak: { now: 0, best }, shards: { stage: 0, run: shards }, rated: scores.map((score, i) => ({ stage: i + 1, grade: 'good', score })) });
}
const add = (shards, gained, options) => plain(P.addRun(progressOf(shards), ended(gained, options)));

test('addRun：かけらを足し、作りかけの模型の伸びを返す', () => {
  const r = add(100, 150);
  assert.equal(r.gained, 150);
  assert.equal(r.progress.shards, 250);
  assert.deepEqual(r.steps, [{ model: 'house', from: 100, to: 250, need: 300, done: false }]);
});

test('addRun：ちょうどいっぱいなら完成だけ。次の模型は、まだ伸びない', () => {
  assert.deepEqual(add(100, 200).steps, [{ model: 'house', from: 100, to: 300, need: 300, done: true }]);
  assert.deepEqual(add(300, 10).steps, [{ model: 'dinosaur', from: 0, to: 10, need: 600, done: false }]);
});

test('addRun：1回で2つ完成し、余りは次へ入る', () => {
  assert.deepEqual(add(250, 660).steps, [
    { model: 'house', from: 250, to: 300, need: 300, done: true },
    { model: 'dinosaur', from: 0, to: 600, need: 600, done: true },
    { model: 'rocket', from: 0, to: 10, need: 1000, done: false },
  ]);
});

test('addRun：全部できたあとも合計は数え続ける。模型は伸びない', () => {
  assert.deepEqual(add(8590, 50).steps, [
    { model: 'robot', from: 2990, to: 3000, need: 3000, done: true },
    { model: 'train', from: 0, to: 40, need: 3600, done: false },
  ]);
  assert.deepEqual(add(16390, 50).steps, [{ model: 'wheel', from: 4190, to: 4200, need: 4200, done: true }]);
  const r = add(16400, 50);
  assert.equal(r.progress.shards, 16450);
  assert.deepEqual(r.steps, []);
  assert.deepEqual(add(100, 0).steps, []);
});

test('addRun：記録は通常だけ。クリア回数・最高の面・最高のれんぞく。下がらない', () => {
  const old = progressOf(0, { clears: 2, bestStage: 5, bestStreak: 20 });
  const after = (options) => plain(P.addRun(old, ended(10, options)).progress.records);
  assert.deepEqual(after({ stage: 4, best: 19 }), { clears: 2, bestStage: 5, bestStreak: 20 });
  assert.deepEqual(after({ stage: 6, best: 21, reason: 'giveUp' }), { clears: 2, bestStage: 6, bestStreak: 21 });
  assert.deepEqual(after({ stage: 8, best: 9, reason: 'allClear' }), { clears: 3, bestStage: 8, bestStreak: 20 });
  assert.deepEqual(after({ mode: 'dopa', stage: 5, best: 90, reason: 'allClear' }), { clears: 2, bestStage: 5, bestStreak: 20 });
  assert.equal(P.addRun(old, ended(10, { mode: 'dopa' })).progress.shards, 10, 'かけらは両方のモードで入る');
});

test('最高のスコアは、モードごと・面ごとに addStars が残す。途中で終わった回でも、済んだ面の分は残る。addRun は変えない。下がらない', () => {
  const at = (normal, dopa) => ({ normal: upTo([[...normal, ...Array(8).fill(0)]]), dopa: upTo([[...dopa, ...Array(8).fill(0)]]) });
  const old = freeze({ ...plain(progressOf(0)), scores: at([200, 300], [100, 200]) });
  // 1面めと2面めを、それぞれのスコアで消し切って、おわった回
  const after = ({ scores, ...options }) => {
    const states = scores.map((score, i) => {
      const from = { stage: i + 1 };
      const state = plain(Dopa.engine.create({ mode: options.mode || 'normal', from }));
      const clear = freeze({ ...state, phase: 'clear', points: score, movesLeft: options.mode ? null : 0, board: { ...state.board, blocks: [] } });
      assert.equal(Dopa.engine.view(clear).clear.score, score);
      return clear;
    });
    const stars = states.reduce((progress, state) => freeze(plain(P.addStars(progress, state).progress)), old);
    const end = plain(P.addRun(stars, ended(10, { ...options, scores })).progress);
    assert.deepEqual(end.scores, plain(stars.scores));
    return [end.scores, plain(P.view(end)).scores];
  };
  assert.deepEqual(after({ scores: [200, 299] }), [at([200, 300], [100, 200]), { normal: 500, dopa: 300 }]);
  assert.deepEqual(after({ scores: [200, 301] }), [at([200, 301], [100, 200]), { normal: 501, dopa: 300 }]);
  assert.deepEqual(after({ scores: [200, 301], reason: 'allClear', mode: 'dopa' }), [at([200, 300], [200, 301]), { normal: 500, dopa: 501 }]);
});

test('addRun の beats：前の記録を超えたものだけ。同じ数と、はじめての記録（前が0）は入れない。ドパモードはいつも空', () => {
  const old = progressOf(0, { bestStage: 5, bestStreak: 20 });
  const beats = (from, options) => plain(P.addRun(from, ended(10, options)).beats);
  assert.deepEqual(beats(old, { stage: 6, best: 21, scores: [501] }), ['bestStage', 'bestStreak']);
  assert.deepEqual(beats(old, { stage: 5, best: 20, scores: [500] }), []);
  assert.deepEqual(beats(old, { stage: 5, best: 21, scores: [499] }), ['bestStreak']);
  assert.deepEqual(beats(old, { mode: 'dopa', stage: 5, best: 90, scores: [301] }), []);
  assert.deepEqual(beats(progressOf(0), { stage: 6, best: 21, scores: [501] }), []);
  assert.deepEqual(beats(progressOf(0, { bestStreak: 20 }), { stage: 6, best: 21 }), ['bestStreak'], '前が0の記録だけ、入れない');
});

test('addRun：実際に遊んだ回の、結果のかけらがそのまま入る。まだ結果でない回は足さない', () => {
  const play = Dopa.engine.create({ seed: 1, mode: 'dopa' });
  const old = progressOf(5);
  assert.deepEqual(plain(P.addRun(old, play)), { progress: plain(old), gained: 0, steps: [], beats: [], island: null });
  let state = play;
  for (const { id } of play.board.blocks) state = Dopa.engine.apply(state, { type: 'tap', id }).state; // 出られないものは残る
  if (state.phase === 'play') state = Dopa.engine.apply(state, { type: 'giveUp' }).state;
  const { shards } = Dopa.engine.view(state).result;
  assert.ok(shards > 0);
  const r = P.addRun(old, state);
  assert.equal(r.gained, shards);
  assert.equal(r.progress.shards, 5 + shards);
  assert.deepEqual(plain(r.progress.records), plain(old.records), 'ドパモードでは、記録は変わらない');
});

test('view：8つの模型が表の順に並び、余りは次に入る。current はいま作っているもの、全部できたら null', () => {
  const have = (shards) => Array.from(P.view(progressOf(shards)).models, (m) => m.have);
  assert.deepEqual(plain(P.view(progressOf(0)).models).map((m) => [m.key, m.label, m.need, m.have, m.done]),
    ['いえ', 'きょうりゅう', 'ロケット', 'おしろ', 'くじら', 'ロボット', 'きかんしゃ', 'かんらんしゃ'].map((label, i) => [NAMES[i], label, NEED[i], 0, false]));
  assert.deepEqual(have(299), [299, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(have(1000), [300, 600, 100, 0, 0, 0, 0, 0]);
  assert.deepEqual(have(9999), [...NEED.slice(0, 6), 1399, 0]);
  assert.deepEqual(have(99999), NEED);
  const current = [0, 299, 300, 900, 1900, 3400, 5600, 8599, 8600, 12200, 16399, 16400, 99999].map((shards) => P.view(progressOf(shards)).current);
  assert.deepEqual(current, ['house', 'house', ...NAMES.slice(1, 6), 'robot', 'train', 'wheel', 'wheel', null, null]);
  const records = { clears: 1, bestStage: 8, bestStreak: 40 };
  const v = plain(P.view(progressOf(9999, records)));
  assert.equal(v.shards, 9999);
  assert.deepEqual(v.records, records);
});

test('startItems：きょうりゅうでバクダン、おしろでロケット、ロボットで2つ（企画書7節の表の「完成すると」）', () => {
  const at = (shards) => plain(P.startItems(progressOf(shards)));
  assert.deepEqual(at(0), { count: 1, choices: ['hammer'] });
  assert.deepEqual(at(899), { count: 1, choices: ['hammer'] });
  assert.deepEqual(at(900), { count: 1, choices: ['hammer', 'bomb'] });
  assert.deepEqual(at(3399), { count: 1, choices: ['hammer', 'bomb'] });
  assert.deepEqual(at(3400), { count: 1, choices: ['hammer', 'bomb', 'rocket'] });
  assert.deepEqual(at(8599), { count: 1, choices: ['hammer', 'bomb', 'rocket'] });
  for (const shards of [8600, 12200, 16400]) assert.deepEqual(at(shards), { count: 2, choices: ['hammer', 'bomb', 'rocket'] });
});

// ---- ★と地図（docs/stage-plan.md 3・4節、docs/api.md 11.5節） ----

// 島2つの、作りものの世界。2つめの島は、面が3つで、材料の盤から借りる
function twoIslands() {
  const D = loadPoolEngine();
  const [one] = D.config.islands;
  D.config.islands.push({ key: 'second', label: 'つぎの しま', normal: one.normal.slice(0, 3), dopa: one.dopa.slice(0, 3) });
  D.boards.islands.push({ normal: ['n007', 'n030', 'n055'], dopa: ['d009', 'd010', 'd011'] });
  return D;
}
const withStars = (normal, dopa = []) => freeze({ ...plain(Dopa.save.empty().progress), stars: { normal, dopa } });
// 島 island の stage 面めを、評価 grade で消し切ったところ（評価の決まりは engine.test.js。ここは、残り1個から決まった連発で出す）
function clearedAt(D, { mode, island = 1, stage, grade }) {
  const start = plain(D.engine.create({ mode, island, from: { stage } }));
  const { blocks } = start.board;
  const open = (b) => Array.from(D.board.reach(start.board, b.id)).find((p) => p.exit);
  const b = blocks.find(open);
  const [best, left] = { best: [10, 99], great: [9, 99], good: [6, 5], close: [2, 1], plain: [1, 2] }[grade];
  const state = { ...start, board: { ...start.board, blocks: [b] }, combo: { now: best - 1, best: best - 1, outs: 9 }, movesLeft: mode === 'normal' ? left + 1 : null };
  const { x, y } = open(b);
  const after = D.engine.apply(state, { type: 'move', id: b.id, to: { x, y } }).state;
  assert.deepEqual([after.phase, D.engine.view(after).clear.grade], ['clear', grade]);
  return freeze(plain(after));
}

test('addStars：面のいちばんよかった★だけを残す。低い★で上書きせず、同じ回で2度呼んでも同じ', () => {
  const start = freeze(plain(Dopa.save.empty().progress));
  const cleared = (grade) => clearedAt(Dopa, { mode: 'normal', stage: 3, grade });
  const scoreOf = (grade) => Dopa.engine.view(cleared(grade)).clear.score;
  const good = plain(P.addStars(start, cleared('good')));
  const only = (value) => ({ normal: upTo([ZERO.map((_, i) => (i === 2 ? value : 0))]), dopa: NONE });
  const score = scoreOf('good');
  assert.deepEqual(good, { progress: { ...plain(start), stars: only(2), scores: only(score) }, stars: 2, crown: false, better: true, score, scoreBetter: true, islandScore: score });
  assert.deepEqual(plain(P.addStars(start, cleared('good'))), good, '同じ progress と state なら、いつも同じ');
  assert.deepEqual(plain(P.addStars(freeze(good.progress), cleared('good'))), { ...good, better: false, scoreBetter: false });
  const lower = plain(P.addStars(freeze(good.progress), cleared('plain')));
  assert.deepEqual(lower, { progress: good.progress, stars: 1, crown: false, better: false, score: scoreOf('plain'), scoreBetter: false, islandScore: scoreOf('good') });
  let now = start;
  let top = 0; // スコアの最高（★とは別に残る）
  for (const [grade, stars, crown, better, value] of [
    ['plain', 1, false, true, 1], ['close', 2, false, true, 2], ['great', 3, false, true, 3], ['best', 3, true, true, 4], ['great', 3, false, false, 4], ['best', 3, true, false, 4],
  ]) {
    const r = plain(P.addStars(now, cleared(grade)));
    const got = scoreOf(grade);
    const scoreBetter = got > top;
    top = Math.max(top, got);
    assert.deepEqual(r, { progress: { ...plain(start), stars: only(value), scores: only(top) }, stars, crown, better, score: got, scoreBetter, islandScore: top }, grade);
    now = freeze(r.progress);
  }
  // モードごとに別。★が入っていない progress にも足せる
  const dopa = P.addStars(progressOf(5), clearedAt(Dopa, { mode: 'dopa', stage: 10, grade: 'best' }));
  assert.deepEqual(plain(dopa.progress.stars), { normal: NONE, dopa: upTo([[0, 0, 0, 0, 0, 0, 0, 0, 0, 4]]) });
  assert.equal(dopa.progress.shards, 5);
});

test('addStars：clear でない回では、何も変えない（遊んでいる途中・止まったところ・失敗・お祝いのあとの結果）', () => {
  const start = freeze(plain(Dopa.save.empty().progress));
  const none = { progress: plain(start), stars: 0, crown: false, better: false, score: 0, scoreBetter: false, islandScore: 0 };
  const clear = clearedAt(Dopa, { mode: 'normal', stage: 10, grade: 'best' });
  assert.deepEqual(plain(P.addStars(start, Dopa.engine.create({ island: 1 }))), none);
  assert.deepEqual(plain(P.addStars(start, Dopa.engine.apply(clear, { type: 'next' }).state)), none, 'お祝いのあとの result');
  for (const phase of ['stuck', 'over', 'result']) {
    const state = freeze({ ...plain(Dopa.engine.create({ from: { stage: 3 } })), phase, reason: phase === 'result' ? 'giveUp' : null, points: 500 });
    assert.equal(P.addStars(start, state).progress, start, phase);
  }
});

const openOf = (stages) => stages.filter((s) => s.open).map((s) => s.stage);

test('map：始めは島1だけが開き、始められるのは1面めだけ。形は docs/api.md 11.5節', () => {
  for (const mode of ['normal', 'dopa']) {
    const m = plain(P.map(Dopa.save.empty().progress, mode));
    assert.deepEqual(m, {
      now: { island: 1, stage: 1 },
      islands: Array.from(Dopa.config.islands, ({ key, label }, k) => ({
        island: k + 1, key, label, open: k === 0, cleared: false, gold: false, stars: 0, starsMax: 30, score: 0,
        stages: ZERO.map((_, i) => ({ stage: i + 1, open: k === 0 && i === 0, cleared: false, stars: 0, crown: false, save: mode === 'normal' && i === 5, score: 0 })),
      })),
    });
    assert.deepEqual(plain(P.map(progressOf(0), mode)), m, '★の項目がなくても同じ');
  }
});

test('map：ドパモードは次の面だけが開く。通常は、5面めがまだなら、★があっても1面めだけ', () => {
  const values = [4, 3, 2, 1, 0, 0, 0, 0, 0, 0];
  const p = withStars([values], [values]);
  const [normal, dopa] = ['normal', 'dopa'].map((mode) => plain(P.map(p, mode)));
  assert.deepEqual([openOf(normal.islands[0].stages), normal.now], [[1], { island: 1, stage: 1 }]);
  assert.deepEqual([openOf(dopa.islands[0].stages), dopa.now], [[1, 2, 3, 4, 5], { island: 1, stage: 5 }]);
  for (const { islands: [one] } of [normal, dopa]) {
    assert.deepEqual([one.stars, one.starsMax, one.cleared, one.gold], [9, 30, false, false]);
    assert.deepEqual(one.stages.slice(0, 5).map((s) => [s.stars, s.crown, s.cleared]), [[3, true, true], [3, false, true], [2, false, true], [1, false, true], [0, false, false]]);
  }
});

test('map：10面めが済むと、同じモードの次の島だけが開く（★の数では止めない）。全部済んだら最後の島の1面め', () => {
  const D = twoIslands();
  const ones = Array(10).fill(1);
  const mapOf = (normal, dopa, mode) => plain(D.progress.map(withStars(normal, dopa), mode));
  for (const mode of ['normal', 'dopa']) {
    const [before, after, done] = [[[...ones.slice(1), 0]], [ones], [ones, [1, 1, 1]]].map((list) => mapOf(mode === 'normal' ? list : [], mode === 'dopa' ? list : [], mode));
    assert.deepEqual(before.islands.map((i) => [i.open, i.cleared]), [[true, false], [false, false]]);
    assert.deepEqual(before.islands[1].stages.filter((s) => s.open), []);
    assert.deepEqual(before.now, { island: 1, stage: mode === 'normal' ? 6 : 10 });
    assert.deepEqual(after.islands.map((i) => [i.label, i.open, i.cleared, i.stars, i.starsMax]), [['ステージ 1', true, true, 10, 30], ['つぎの しま', true, false, 0, 9]]);
    assert.deepEqual([openOf(after.islands[1].stages), after.now], [[1], { island: 2, stage: 1 }]);
    assert.deepEqual([done.islands[1].cleared, done.now], [true, { island: 2, stage: 1 }]);
    assert.deepEqual(openOf(done.islands[0].stages), mode === 'normal' ? [1, 6] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 'クリアした島も、何度でも遊べる');
  }
  assert.equal(mapOf([ones], [], 'dopa').islands[1].open, false, 'もう1つのモードでは開かない');
  assert.equal(mapOf([[], [1, 1, 1]], [], 'normal').islands[1].open, false, '前の島が済んでいなければ、あとの島に★があっても開かない');
  // 本当に面を消し切って、★を足すと開く
  const won = D.progress.addStars(D.save.empty().progress, clearedAt(D, { mode: 'normal', stage: 10, grade: 'plain' }));
  assert.deepEqual(plain(D.progress.map(won.progress, 'normal').now), { island: 2, stage: 1 });
  const second = D.progress.addStars(won.progress, clearedAt(D, { mode: 'normal', island: 2, stage: 3, grade: 'best' }));
  assert.deepEqual(plain(second.progress.stars.normal), [[0, 0, 0, 0, 0, 0, 0, 0, 0, 1], [0, 0, 4]]);
});

test('map：10面とも★3つ以上で、旗が金色になる。1つでも2なら、ならない', () => {
  const goldOf = (values) => P.map(withStars([values]), 'normal').islands[0].gold;
  assert.equal(goldOf(Array(10).fill(3)), true);
  assert.equal(goldOf([4, 3, 4, 3, 4, 3, 4, 3, 4, 3]), true);
  for (let i = 0; i < 10; i += 1) assert.equal(goldOf(ZERO.map((_, k) => (k === i ? 2 : 4))), false);
  assert.equal(P.map(withStars([Array(10).fill(4)]), 'normal').islands[0].stars, 30, 'かんむりも★3つ');
});

test('島が増えた版で開いても、前の★が残り、次の島がそのまま開く', () => {
  const text = Dopa.save.serialize({ ...plain(Dopa.save.empty()), progress: withStars([Array(10).fill(3)]) });
  const D = twoIslands();
  const { data, broken } = plain(D.save.parse(text));
  assert.deepEqual([broken, data.progress.stars.normal], [false, [Array(10).fill(3), [0, 0, 0]]]);
  const { now, islands } = plain(D.progress.map(data.progress, 'normal'));
  assert.deepEqual([now, islands[0].gold, islands[1].open], [{ island: 2, stage: 1 }, true, true]);
});

test('addRun：島の回でも、かけらと記録を足し、★はそのまま。いちばん先の面は、島をまたいだ通しの番号', () => {
  const D = twoIslands();
  const old = withStars([Array(10).fill(2)]);
  const end = (island, stage, reason) => freeze({ ...plain(D.engine.create({ island })), phase: 'result', reason, stage, shards: { stage: 0, run: 30 }, rated: [] });
  const first = D.progress.addRun(old, end(1, 10, 'allClear')).progress;
  assert.deepEqual([first.shards, first.records.bestStage, first.records.clears], [30, 10, 1]);
  const next = D.progress.addRun(first, end(2, 2, 'hopeless'));
  assert.deepEqual([next.progress.shards, next.progress.records.bestStage, next.progress.records.clears], [60, 12, 1]);
  assert.deepEqual(plain(next.beats), ['bestStage']);
  assert.deepEqual(plain(next.progress.stars), plain(old.stars));
  assert.equal(D.progress.addRun(next.progress, end(1, 5, 'hopeless')).progress.records.bestStage, 12, '前の島を遊び直しても下がらない');
});

// ---- セーブポイント（D-068）と、スコア（D-069・D-070） ----

test('map：通常は、5面めが済むとセーブポイント（6面め）も開き、now もそこへ。save は着く前から6面めだけ。ドパモードには付かない', () => {
  const at = (values, mode = 'normal') => plain(P.map(withStars([values], [values]), mode));
  const four = at([1, 1, 1, 1]);
  const five = at([1, 1, 1, 1, 1]);
  const nine = at(Array(9).fill(2));
  const skip = at([0, 0, 0, 0, 1]);
  const all = at(Array(10).fill(1));
  assert.deepEqual([four, five, nine, skip, all].map((m) => [openOf(m.islands[0].stages), m.now.stage]), [[[1], 1], [[1, 6], 6], [[1, 6], 6], [[1, 6], 6], [[1, 6], 1]]);
  for (const m of [four, five, all]) assert.deepEqual(m.islands[0].stages.filter((s) => s.save).map((s) => s.stage), [6]);
  assert.deepEqual(at(Array(10).fill(1), 'dopa').islands[0].stages.filter((s) => s.save), []);
  // 開いていない島のセーブポイントも、印だけは見える
  const [, second] = plain(twoIslands().progress.map(withStars([]), 'normal')).islands;
  assert.deepEqual([second.open, second.stages.some((s) => s.open)], [false, false]);
});

// 面 stage を、評価 grade・連発の点 points で消し切ったところ
const clearAt = (stage, grade, points, mode = 'normal', D = Dopa, island = 1) => {
  const s = plain(clearedAt(D, { mode, island, stage, grade }));
  return freeze({ ...s, points });
};

test('addStars：★とスコアは別々に、高いほうが残る（★だけ・スコアだけ・両方下がる）。同じ回を2度渡しても同じ', () => {
  const empty = freeze(plain(Dopa.save.empty().progress));
  const scoreOf = (state) => Dopa.engine.view(state).clear.score;
  const base = clearAt(3, 'close', 500); // ★2
  const first = plain(P.addStars(empty, base));
  assert.deepEqual([first.stars, first.better, first.score, first.scoreBetter, first.islandScore], [2, true, scoreOf(base), true, scoreOf(base)]);
  const at = (r) => [r.progress.stars.normal[0][2], r.progress.scores.normal[0][2], r.better, r.scoreBetter];
  // [評価, その面のスコア]
  const cases = { '★だけ': ['great', first.score - 1], 'スコアだけ': ['plain', first.score + 1], '両方下がる': ['plain', first.score - 1], '両方上がる': ['great', first.score + 1] };
  for (const [name, [grade, score]] of Object.entries(cases)) {
    const state = clearAt(3, grade, score - scoreOf(clearAt(3, grade, 0)));
    assert.equal(scoreOf(state), score);
    const r = plain(P.addStars(freeze(first.progress), state));
    const upStars = grade === 'great';
    const upScore = score > first.score;
    assert.deepEqual(at(r), [upStars ? 3 : 2, upScore ? score : first.score, upStars, upScore], name);
    assert.deepEqual([r.score, r.islandScore], [score, Math.max(score, first.score)], name);
    const again = plain(P.addStars(freeze(r.progress), state));
    assert.deepEqual(again, { ...r, better: false, scoreBetter: false }, name + '：2度め');
  }
});

test('スコアはモードと島で混ざらない。map の島のスコアと view の合計は、面ごとの数を足した値', () => {
  const D = twoIslands();
  let progress = freeze(plain(D.save.empty().progress));
  const want = { normal: [Array(10).fill(0), [0, 0, 0]], dopa: [Array(10).fill(0), [0, 0, 0]] };
  [['normal', 1, 2, 100], ['normal', 1, 9, 200], ['normal', 2, 2, 300], ['dopa', 1, 2, 400], ['dopa', 2, 3, 500]].forEach(([mode, island, stage, points]) => {
    const state = clearAt(stage, 'best', points, mode, D, island);
    const r = plain(D.progress.addStars(progress, state));
    want[mode][island - 1][stage - 1] = D.engine.view(state).clear.score;
    progress = freeze(r.progress);
    assert.deepEqual(progress.scores, want);
    assert.equal(r.islandScore, want[mode][island - 1].reduce((a, b) => a + b, 0));
  });
  const sum = (list) => list.flat().reduce((a, b) => a + b, 0);
  for (const mode of ['normal', 'dopa']) {
    const { islands } = plain(D.progress.map(progress, mode));
    assert.deepEqual(islands.map((i) => i.stages.map((s) => s.score)), want[mode]);
    assert.deepEqual(islands.map((i) => i.score), want[mode].map(sum));
  }
  assert.deepEqual(plain(D.progress.view(progress).scores), { normal: sum(want.normal), dopa: sum(want.dopa) });
  assert.deepEqual(plain(P.view(progressOf(5)).scores), { normal: 0, dopa: 0 }, 'スコアの項目がなくても読める');
});

// 島1の結果に着いた回
const endAt = (stage, reason, more) => freeze({ ...plain(Dopa.engine.create({ island: 1, ...more })), phase: 'result', reason, stage, rated: [] });
const TEN = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000];
const withScores = (progress, change) => freeze({ ...plain(progress), scores: { ...plain(progress.scores), normal: upTo([progress.scores.normal[0].map((n, i) => change[i + 1] ?? n)]) } });

test('addRun の island：はじめてのクリアは印なし。次のクリアで、前のクリアより上がった面と新記録に印。失敗をはさんでも数え落とさない', () => {
  const empty = plain(Dopa.save.empty().progress);
  const reload = (progress) => freeze(plain(Dopa.save.parse(Dopa.save.serialize({ ...plain(Dopa.save.empty()), progress })).data.progress));
  const stars = { normal: upTo([[4, 3, 2, 1, 1, 1, 1, 1, 1, 1]]), dopa: NONE };
  let progress = freeze({ ...empty, stars, scores: { normal: upTo([TEN]), dopa: NONE } });
  const run = (state) => {
    const r = plain(P.addRun(progress, state));
    assert.deepEqual(plain(P.addRun(reload(progress), state)), r, '閉じて読み直しても同じ');
    progress = freeze(r.progress);
    return r.island;
  };
  const ups = (i) => i.stages.filter((s) => s.up).map((s) => s.stage);
  // 失敗：10面の並びと島のスコアは出るが、印はなく、くらべる相手も変わらない
  const failed = run(endAt(7, 'hopeless'));
  assert.deepEqual([failed.cleared, failed.score, failed.before, failed.record, ups(failed)], [false, 5500, 0, false, []]);
  assert.deepEqual(progress.shown, empty.shown);
  // はじめてのクリア
  const first = run(endAt(10, 'allClear'));
  assert.deepEqual(first, {
    island: 1, label: 'ステージ 1', cleared: true, score: 5500, before: 0, record: false, gold: false,
    stages: TEN.map((score, i) => ({ stage: i + 1, stars: [3, 3, 2, 1][i] ?? 1, crown: i === 0, score, up: false })),
  });
  assert.deepEqual(progress.shown, { normal: upTo([TEN]), dopa: NONE });
  // 1つも上がらないクリア
  const same = run(endAt(10, 'allClear'));
  assert.deepEqual([same.score, same.before, same.record, ups(same)], [5500, 5500, false, []]);
  // 前半で上がって失敗 → 6面めから始めて、後半でも上がってクリア
  progress = withScores(progress, { 2: 250 });
  const miss = run(endAt(8, 'noMoves'));
  assert.deepEqual([miss.score, miss.before, miss.record, ups(miss)], [5550, 5500, false, []], '失敗した回には、上がっていても印を付けない');
  progress = withScores(progress, { 9: 901 });
  const back = run(endAt(10, 'allClear', { stage: 6 }));
  assert.deepEqual([back.stages.length, back.score, back.before, back.record, ups(back)], [10, 5551, 5500, true, [2, 9]]);
  assert.deepEqual([run(endAt(10, 'allClear')).record, progress.records.clears], [false, 4]);
});

test('addRun の island：前のクリアで0だった面には up を付けない。金は10面とも★3つ。もう1つのモードの shown に触らない。まだ結果でない回は null', () => {
  const empty = plain(Dopa.save.empty().progress);
  const stars = { normal: upTo([Array(10).fill(3)]), dopa: NONE };
  const old = freeze({ ...empty, stars, scores: { normal: upTo([TEN]), dopa: upTo([TEN]) }, shown: { normal: upTo([[0, 200, ...ZERO.slice(2)]]), dopa: upTo([ZERO.map(() => 7)]) } });
  const r = plain(P.addRun(old, endAt(10, 'allClear')));
  assert.deepEqual([r.island.gold, r.island.record, r.island.stages.filter((s) => s.up)], [true, true, []]);
  assert.deepEqual(r.progress.shown, { normal: upTo([TEN]), dopa: upTo([ZERO.map(() => 7)]) });
  assert.deepEqual([r.progress.stars, r.progress.scores], [stars, plain(old.scores)], '★とスコアは addStars だけが変える');
  const before = plain(P.addRun(old, Dopa.engine.create({ from: { stage: 10 } })));
  assert.deepEqual([before.island, before.progress.shown], [null, plain(old.shown)]);
  assert.equal(P.addRun(progressOf(0), endAt(10, 'allClear')).island.score, 0, 'スコアの項目がなくても例外を出さない');
});

test('本当に遊んだ島：面ごとの clear のスコアの合計が、結果の島のスコアになる', () => {
  let progress = Dopa.save.empty().progress;
  let state = Dopa.engine.create({ seed: 2, mode: 'dopa', island: 1 });
  const scores = [];
  while (state.phase !== 'result') {
    if (state.phase === 'clear') {
      const r = P.addStars(progress, state);
      scores.push(Dopa.engine.view(state).clear.score);
      assert.equal(r.islandScore, scores.reduce((a, b) => a + b, 0));
      progress = r.progress;
      state = Dopa.engine.apply(state, { type: 'next' }).state;
    } else for (const { id } of state.board.blocks) state = Dopa.engine.apply(state, { type: 'tap', id }).state;
  }
  const { island } = plain(P.addRun(progress, state));
  assert.deepEqual([island.stages.map((s) => s.score), island.score, island.gold], [scores, scores.reduce((a, b) => a + b, 0), true]);
});
