'use strict';
// 積み上がり Dopa.progress（docs/api.md 8節、企画書7節「かけらと模型」「保存」、docs/backlog.md T-205）のテスト。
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
