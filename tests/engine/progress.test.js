'use strict';
// 積み上がり Dopa.progress（docs/api.md 8節、企画書7節「かけらと模型」「保存」、docs/backlog.md T-205）と、★と地図（docs/api.md 11.5節、T-502）のテスト。
// 期待値は企画書7節の表から写したもの：いえ300・きょうりゅう600・ロケット1000・おしろ1500・くじら2200・ロボット3000
// （ここまでの合計は 300・900・1900・3400・5600・8600）

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine } = require('../helpers/engine.js');
const { freeze, plain } = require('../helpers/boards.js');

const Dopa = loadEngine();
const P = Dopa.progress;
const NAMES = ['house', 'dinosaur', 'rocket', 'castle', 'whale', 'robot'];
const NEED = [300, 600, 1000, 1500, 2200, 3000];

const NONE = { normal: 0, dopa: 0 };
const progressOf = (shards, records) => freeze({ shards, records: { clears: 0, bestStage: 0, bestStreak: 0, bestScore: NONE, ...records } });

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
  assert.deepEqual(add(8590, 50).steps, [{ model: 'robot', from: 2990, to: 3000, need: 3000, done: true }]);
  const r = add(8600, 50);
  assert.equal(r.progress.shards, 8650);
  assert.deepEqual(r.steps, []);
  assert.deepEqual(add(100, 0).steps, []);
});

test('addRun：記録は通常だけ。クリア回数・最高の面・最高のれんぞく。下がらない', () => {
  const old = progressOf(0, { clears: 2, bestStage: 5, bestStreak: 20 });
  const after = (options) => {
    const { bestScore, ...rest } = plain(P.addRun(old, ended(10, options)).progress.records);
    return rest;
  };
  assert.deepEqual(after({ stage: 4, best: 19 }), { clears: 2, bestStage: 5, bestStreak: 20 });
  assert.deepEqual(after({ stage: 6, best: 21, reason: 'giveUp' }), { clears: 2, bestStage: 6, bestStreak: 21 });
  assert.deepEqual(after({ stage: 8, best: 9, reason: 'allClear' }), { clears: 3, bestStage: 8, bestStreak: 20 });
  assert.deepEqual(after({ mode: 'dopa', stage: 5, best: 90, reason: 'allClear' }), { clears: 2, bestStage: 5, bestStreak: 20 });
  assert.equal(P.addRun(old, ended(10, { mode: 'dopa' })).progress.shards, 10, 'かけらは両方のモードで入る');
});

test('addRun：最高のスコアはモードごと。途中で終わった回も入る。下がらない', () => {
  const old = progressOf(0, { bestScore: { normal: 500, dopa: 300 } });
  const after = (options) => plain(P.addRun(old, ended(10, options)).progress.records.bestScore);
  assert.deepEqual(after({ scores: [200, 299] }), { normal: 500, dopa: 300 });
  assert.deepEqual(after({ scores: [200, 301] }), { normal: 501, dopa: 300 });
  assert.deepEqual(after({ scores: [200, 301], reason: 'allClear', mode: 'dopa' }), { normal: 500, dopa: 501 });
});

test('addRun の beats：前の記録を超えたものだけ。同じ数と、はじめての記録（前が0）は入れない。ドパモードはスコアだけ', () => {
  const old = progressOf(0, { bestStage: 5, bestStreak: 20, bestScore: { normal: 500, dopa: 300 } });
  const beats = (from, options) => plain(P.addRun(from, ended(10, options)).beats);
  assert.deepEqual(beats(old, { stage: 6, best: 21, scores: [501] }), ['bestStage', 'bestStreak', 'bestScore']);
  assert.deepEqual(beats(old, { stage: 5, best: 20, scores: [500] }), []);
  assert.deepEqual(beats(old, { stage: 5, best: 21, scores: [499] }), ['bestStreak']);
  assert.deepEqual(beats(old, { mode: 'dopa', stage: 5, best: 90, scores: [301] }), ['bestScore']);
  assert.deepEqual(beats(progressOf(0), { stage: 6, best: 21, scores: [501] }), []);
  assert.deepEqual(beats(progressOf(0, { bestScore: { normal: 500, dopa: 0 } }), { mode: 'dopa', scores: [301] }), []);
});

test('addRun：実際に遊んだ回の、結果のかけらがそのまま入る。まだ結果でない回は足さない', () => {
  const play = Dopa.engine.create({ seed: 1, mode: 'dopa' });
  const old = progressOf(5);
  assert.deepEqual(plain(P.addRun(old, play)), { progress: plain(old), gained: 0, steps: [], beats: [] });
  let state = play;
  for (const { id } of play.board.blocks) state = Dopa.engine.apply(state, { type: 'tap', id }).state; // 出られないものは残る
  if (state.phase === 'play') state = Dopa.engine.apply(state, { type: 'giveUp' }).state;
  const { shards } = Dopa.engine.view(state).result;
  assert.ok(shards > 0);
  const r = P.addRun(old, state);
  assert.equal(r.gained, shards);
  assert.equal(r.progress.shards, 5 + shards);
  assert.deepEqual(plain(r.progress.records.bestScore), { normal: 0, dopa: Dopa.engine.view(state).result.score });
  assert.ok(Dopa.engine.view(state).result.score > 0);
});

test('view：6つの模型が表の順に並び、余りは次に入る。current はいま作っているもの、全部できたら null', () => {
  const have = (shards) => Array.from(P.view(progressOf(shards)).models, (m) => m.have);
  assert.deepEqual(plain(P.view(progressOf(0)).models).map((m) => [m.key, m.label, m.need, m.have, m.done]),
    ['いえ', 'きょうりゅう', 'ロケット', 'おしろ', 'くじら', 'ロボット'].map((label, i) => [NAMES[i], label, NEED[i], 0, false]));
  assert.deepEqual(have(299), [299, 0, 0, 0, 0, 0]);
  assert.deepEqual(have(1000), [300, 600, 100, 0, 0, 0]);
  assert.deepEqual(have(9999), NEED);
  const current = [0, 299, 300, 900, 1900, 3400, 5600, 8599, 8600, 9999].map((shards) => P.view(progressOf(shards)).current);
  assert.deepEqual(current, ['house', 'house', ...NAMES.slice(1), 'robot', null, null]);
  const records = { clears: 1, bestStage: 8, bestStreak: 40, bestScore: { normal: 5, dopa: 6 } };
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
  assert.deepEqual(at(8600), { count: 2, choices: ['hammer', 'bomb', 'rocket'] });
});

// ---- ★と地図（docs/stage-plan.md 3・4節、docs/api.md 11.5節） ----

const ZERO = Array(10).fill(0);
// 島2つの、作りものの世界。2つめの島は、面が3つで、いまの盤から借りる
function twoIslands() {
  const D = loadEngine();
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
  const good = plain(P.addStars(start, cleared('good')));
  const only = (value) => ({ normal: [ZERO.map((_, i) => (i === 2 ? value : 0))], dopa: [ZERO] });
  assert.deepEqual(good, { progress: { ...plain(start), stars: only(2) }, stars: 2, crown: false, better: true });
  assert.deepEqual(plain(P.addStars(start, cleared('good'))), good, '同じ progress と state なら、いつも同じ');
  assert.deepEqual(plain(P.addStars(freeze(good.progress), cleared('good'))), { ...good, better: false });
  const lower = plain(P.addStars(freeze(good.progress), cleared('plain')));
  assert.deepEqual(lower, { progress: good.progress, stars: 1, crown: false, better: false });
  let now = start;
  for (const [grade, stars, crown, better, value] of [
    ['plain', 1, false, true, 1], ['close', 2, false, true, 2], ['great', 3, false, true, 3], ['best', 3, true, true, 4], ['great', 3, false, false, 4], ['best', 3, true, false, 4],
  ]) {
    const r = plain(P.addStars(now, cleared(grade)));
    assert.deepEqual(r, { progress: { ...plain(start), stars: only(value) }, stars, crown, better }, grade);
    now = freeze(r.progress);
  }
  // モードごとに別。★が入っていない progress にも足せる
  const dopa = P.addStars(progressOf(5), clearedAt(Dopa, { mode: 'dopa', stage: 10, grade: 'best' }));
  assert.deepEqual(plain(dopa.progress.stars), { normal: [ZERO], dopa: [[0, 0, 0, 0, 0, 0, 0, 0, 0, 4]] });
  assert.equal(dopa.progress.shards, 5);
});

test('addStars：clear でない回と、島の番号がない前の形の回では、何も変えない', () => {
  const start = freeze(plain(Dopa.save.empty().progress));
  const none = { progress: plain(start), stars: 0, crown: false, better: false };
  const clear = clearedAt(Dopa, { mode: 'normal', stage: 10, grade: 'best' });
  assert.deepEqual(plain(P.addStars(start, Dopa.engine.create({ island: 1 }))), none);
  assert.deepEqual(plain(P.addStars(start, Dopa.engine.apply(clear, { type: 'next' }).state)), none, 'お祝いのあとの result');
  const { island, ...old } = clear;
  assert.equal(P.addStars(start, freeze(old)).progress, start);
});

const openOf = (stages) => stages.filter((s) => s.open).map((s) => s.stage);

test('map：始めは島1だけが開き、始められるのは1面めだけ。形は docs/api.md 11.5節', () => {
  for (const mode of ['normal', 'dopa']) {
    const m = plain(P.map(Dopa.save.empty().progress, mode));
    assert.deepEqual(m, {
      now: { island: 1, stage: 1 },
      islands: [{
        island: 1, key: 'start', label: 'はじまりの しま', open: true, cleared: false, gold: false, stars: 0, starsMax: 30,
        stages: ZERO.map((_, i) => ({ stage: i + 1, open: i === 0, cleared: false, stars: 0, crown: false })),
      }],
    });
    assert.deepEqual(plain(P.map(progressOf(0), mode)), m, '★の項目がなくても同じ');
  }
});

test('map：ドパモードは次の面だけが開く。通常は、★があっても1面めだけ', () => {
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
    assert.deepEqual(before.now, { island: 1, stage: mode === 'normal' ? 1 : 10 });
    assert.deepEqual(after.islands.map((i) => [i.label, i.open, i.cleared, i.stars, i.starsMax]), [['はじまりの しま', true, true, 10, 30], ['つぎの しま', true, false, 0, 9]]);
    assert.deepEqual([openOf(after.islands[1].stages), after.now], [[1], { island: 2, stage: 1 }]);
    assert.deepEqual([done.islands[1].cleared, done.now], [true, { island: 2, stage: 1 }]);
    assert.deepEqual(openOf(done.islands[0].stages), mode === 'normal' ? [1] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 'クリアした島も、何度でも遊べる');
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
