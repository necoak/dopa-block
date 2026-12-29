'use strict';
// 保存の形 Dopa.save（docs/api.md 8節・11.6節、企画書7節「保存」、docs/backlog.md T-205・T-502・T-505・T-510・T-518・T-524）のテスト
// 本物の保存：saved-before-*.json は format 1、saved-c671554.json は9回めの試遊の版（format 2。いまは書かない run と bestScore が入っている）、
// saved-0bb47f2.json は10回めの試遊の版（島が2つのときのもの）が、画面で遊んで書いたもの。公開した版の控え（saved-<版>.json）は、おわりの節。saved-format1.json は、盤を消す前のエンジンで作った format 1 の回と、足すかけらの数

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { loadEngine, ROOT } = require('../helpers/engine.js');
const { boardsOf, collectedOf, loadScreen, makeSaves, playOut } = require('../helpers/make-saves.js');
const { freeze, plain, randomAction } = require('../helpers/boards.js');

const Dopa = loadEngine();
const S = Dopa.save;
const E = Dopa.engine;
const ZERO = Array(10).fill(0);
// できている島の数だけ並べる。list は始めの島の分で、うしろは0（島が増えても、直さなくてよい）
const upTo = (list) => Array.from(Dopa.config.islands, (_, k) => list[k] || ZERO);
const NONE = upTo([]); // どの面もまだ
const STARS = { normal: NONE, dopa: NONE };
const RUNS = { normal: null, dopa: null };
const EMPTY = { format: 2, progress: { shards: 0, records: { clears: 0, bestStage: 0, bestStreak: 0 }, stars: STARS, scores: STARS, shown: STARS }, sound: true, startItems: [], runs: RUNS, mode: null };
const PROGRESS = { shards: 1234, records: { clears: 3, bestStage: 8, bestStreak: 31 }, stars: { normal: upTo([[4, 3, 2, 1, 0, 0, 0, 0, 0, 0]]), dopa: upTo([[4, 4, 4, 4, 4, 4, 4, 4, 4, 4], [4, 3, 0, 0, 0, 0, 0, 0, 0, 0]]) }, scores: { normal: upTo([[900, 800, 700, 600, 0, 0, 0, 0, 0, 0]]), dopa: upTo([[1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [11, 12, 0, 0, 0, 0, 0, 0, 0, 0]]) }, shown: { normal: NONE, dopa: upTo([[1, 2, 3, 4, 5, 6, 7, 8, 9, 9]]) } };
// 途中の回 value を、モード mode の所に入れた保存。value が null なら、途中の回がない保存
const dataAt = (mode, value) => ({ format: 2, progress: PROGRESS, sound: false, startItems: ['bomb'], runs: { ...RUNS, ...(value && { [mode]: value }) }, mode: 'dopa' });
const dataOf = (state) => dataAt(state && state.mode, state);
const parsed = (text) => plain(S.parse(text));
// 保存して読む
const reload = (state) => S.parse(S.serialize(dataOf(state))).data.runs[state.mode];

// でたらめに count 手まで進めた state の並び（止まったとき（stuck・over）のほかは、おわるを選ばない。結果に着いたら止まる）
function journey(seed, mode, count, from) {
  const rng = Dopa.rng.create('save ' + seed);
  const states = [E.create({ seed, mode, from })];
  const actions = [];
  while (actions.length < count && states[states.length - 1].phase !== 'result') {
    const now = states[states.length - 1];
    const action = randomAction(Dopa, rng, now);
    if (action.type === 'giveUp' && now.phase === 'play') continue;
    actions.push(action);
    states.push(E.apply(now, action).state);
  }
  return { states, actions };
}

test('「さいこー！」の clear で保存して読み直しても、評価・スコア・もらったアイテムが同じで、次の面へ進める', async () => {
  const { findSetups, findFrontSetups } = await import('../../tools/boards.mjs');
  let state = E.create({ seed: 5, from: { boards: ['n004', 'n005', 'n006'], stage: 3 } });
  const { board } = E.view(state);
  for (const { id, to } of findFrontSetups(Dopa, board, findSetups(Dopa, board, { max: 5 }).setups).moves) state = E.apply(state, { type: 'move', id, to }).state;
  const v = plain(E.view(state));
  assert.deepEqual([v.phase, v.clear.grade], ['clear', 'best']);
  assert.ok(['hammer', 'bomb', 'rocket'].includes(v.clear.item));
  assert.deepEqual(plain(E.view(reload(state))), v);
  assert.deepEqual(plain(E.apply(reload(state), { type: 'next' })), plain(E.apply(state, { type: 'next' })));
});

test('empty：形は docs/api.md 8節。呼ぶたびに別のもの', () => {
  assert.deepEqual(plain(S.empty()), EMPTY);
  S.empty().progress.records.clears = 9;
  S.empty().progress.scores.dopa[0][0] = 9;
  assert.deepEqual(plain(S.empty()), EMPTY);
});

test('行って戻って同じ：どの局面（play・stuck・over・clear・result）の途中の回でも。引数は書き換えない', () => {
  assert.deepEqual(parsed(S.serialize(S.empty())), { data: EMPTY, broken: false });
  const seen = new Set();
  for (const mode of ['normal', 'dopa']) {
    for (let seed = 1; seed <= 12; seed += 1) {
      const from = mode === 'dopa' ? {} : seed % 2 ? { movesLeft: 6 + seed, items: {} } : { movesLeft: 2, items: { hammer: 1, bomb: 1, rocket: 1 } };
      for (const state of journey(seed, mode, 400, from).states) {
        seen.add(mode + ' ' + state.phase);
        assert.deepEqual(parsed(S.serialize(freeze(dataOf(state)))), { data: plain(dataOf(state)), broken: false });
      }
    }
  }
  // 名前を書いた盤（決まった盤と同じなら読める）
  assert.ok(reload(E.create({ from: { boards: ['n004'] } })));
  for (const at of ['normal play', 'normal stuck', 'normal over', 'normal result', 'dopa play', 'dopa clear', 'dopa result']) {
    assert.ok(seen.has(at), at + ' を1度も見ていない');
  }
});

// 出口から出せるもの（exit）か、置き直せるものを1つ動かす
function go(state, exit) {
  for (const { id } of state.board.blocks) {
    const p = Dopa.board.reach(state.board, id).find((v) => v.exit === exit && (exit || v.steps > 0));
    if (p) return E.apply(state, { type: 'move', id, to: { x: p.x, y: p.y } }).state;
  }
  return null;
}

test('over の回：書いて読んでも、同じ局面・同じ操作（もどせるなら、もどせる）。ドパモード・消し切った盤の over は捨てる', () => {
  const over = go(E.create({ seed: 4, from: { stage: 3, movesLeft: 3, items: {} } }), true);
  const v = plain(E.view(over));
  assert.deepEqual([over.v, v.phase, v.canUndo, v.moves.left], [5, 'over', true, 2]);
  assert.ok(v.moves.need > 2);
  for (const state of [over, { ...plain(over), history: [] }]) {
    const back = reload(state);
    assert.deepEqual(plain(E.view(back)), plain(E.view(state)));
    assert.deepEqual(plain(E.actions(back)), plain(E.actions(state)));
    for (const type of ['undo', 'giveUp']) assert.deepEqual(plain(E.apply(back, { type })), plain(E.apply(state, { type })));
  }
  const run = plain(over);
  const bad = {
    'ドパモード': { ...plain(go(E.create({ seed: 4, mode: 'dopa' }), true)), phase: 'over' },
    '消し切った盤': { ...run, board: { ...run.board, blocks: [] } },
    '消し切った面': { ...run, rated: [{ stage: 3, grade: 'good', score: 1 }] },
  };
  for (const [name, value] of Object.entries(bad)) assert.deepEqual(parsed(JSON.stringify(dataOf(value))), { data: dataOf(null), broken: false }, name);
});

// 残り n 個だけを残し、手数と持ち物を直に決めた通常の3面め（1手指したあとの場面。取り消しの控えが1つある）
function few(n, movesLeft, items) {
  const s = plain(E.create({ seed: 4, from: { stage: 3 } }));
  const { blocks } = s.board;
  return go({ ...s, board: { ...s.board, blocks: blocks.slice(0, n) }, movesLeft: movesLeft + 1, items: { hammer: 0, bomb: 0, rocket: 0, ...items } }, false);
}
// アイテムを、いちばん当たらない所に使う
function miss(state, item) {
  const { board } = state;
  const aims = board.blocks.map(({ x, y }) => ({ x, y, n: Dopa.board.targets(board, item, { x, y }).length })).sort((a, b) => a.n - b.n);
  return E.apply(state, { type: 'item', item, x: aims[0].x, y: aims[0].y }).state;
}

test('アイテムで over になった回：閉じて開いても、使う前（play・stuck）にもどせる。控えがおかしければ、回だけを捨てる（D-053）', () => {
  const cases = [few(5, 2, { hammer: 1 }), few(9, 0, { hammer: 1, bomb: 1 })];
  assert.deepEqual(cases.map((s) => s.phase), ['play', 'stuck']);
  const overs = [miss(cases[0], 'hammer'), miss(cases[1], 'bomb')];
  overs.forEach((over, i) => {
    assert.deepEqual([over.phase, over.v, E.view(over).canUndo], ['over', 5, true]);
    const back = reload(over);
    assert.deepEqual(plain(back), plain(over));
    const undone = E.apply(back, { type: 'undo' }).state;
    assert.deepEqual(plain(undone), plain(E.apply(over, { type: 'undo' }).state));
    assert.deepEqual([undone.phase, plain(undone.items), undone.history.length], [cases[i].phase, cases[i].items, 1]);
    assert.deepEqual(plain(reload(undone)), plain(undone));
  });
  const run = plain(overs[0]);
  const [kept] = run.history;
  const { items, usedItem, saved, phase, history, ...old } = kept;
  const read = (value) => parsed(JSON.stringify(dataOf(value))).data.runs.normal;
  // 前の版の回：控えがない（もどせない）・move の控え（もどせる）
  for (const list of [[], [old]]) assert.deepEqual(read({ ...run, history: list }), { ...run, history: list });
  const bad = {
    'アイテムがない': { ...kept, items: undefined }, 'アイテムが足りない': { ...kept, items: { hammer: 1 } }, 'アイテムが負': { ...kept, items: { ...items, bomb: -1 } },
    '印がない': { ...kept, usedItem: undefined }, '印が文字': { ...kept, saved: 'x' },
    '局面がない': { ...kept, phase: undefined }, 'over にもどる': { ...kept, phase: 'over' }, 'clear にもどる': { ...kept, phase: 'clear' }, '手数があるのに stuck': { ...kept, phase: 'stuck' },
    '手数0の play': { ...kept, movesLeft: 0 }, '消し切った盤': { ...kept, board: { ...kept.board, blocks: [] } },
    '中の控えがない': { ...kept, history: undefined }, '中の控えがおかしい': { ...kept, history: [{}] }, '中の控えが深い': { ...kept, history: [kept] },
    '中の控えだけ': { ...old, history }, '局面だけ': { ...old, phase },
  };
  for (const [name, value] of Object.entries(bad)) assert.equal(read({ ...run, history: [value] }), null, name);
  assert.equal(read({ ...plain(cases[0]), history: [kept] }), null, 'アイテムの控えがあるのは over だけ');
});

test('ステージ制の前の保存（format 1）：かけら・音・始めのアイテムだけを引き継ぎ、途中の回で消した分のかけらを足す。記録・★・途中の回は始めの値（D-062・D-071）', () => {
  // 本物の、前の版が書いた保存（どれも途中の回と記録つき）
  const olds = { ...require('./saved-before-item-undo.json'), ...require('./saved-before-judge.json') };
  assert.ok(Object.keys(olds).length >= 5);
  // その途中の回（どれも1つも消し切っていない）で消したマスの数
  const swept = { play: 4, overByMove: 2, overByItem: 6, stuck: 3, dopa: 10 };
  for (const [name, text] of Object.entries(olds)) {
    const old = JSON.parse(text);
    assert.ok(old.format === 1 && old.run && old.progress.shards === 120 && old.progress.records.bestStreak === 7, name);
    assert.deepEqual(parsed(text), { data: { ...EMPTY, progress: { ...EMPTY.progress, shards: 120 + swept[name] }, sound: old.sound, startItems: old.startItems }, broken: false }, name);
  }
  const quiet = parsed(JSON.stringify({ format: 1, progress: { shards: 77 }, sound: false, startItems: ['bomb', 'bomb'] }));
  assert.deepEqual(quiet, { data: { ...EMPTY, progress: { ...EMPTY.progress, shards: 77 }, sound: false, startItems: ['bomb', 'bomb'] }, broken: false });
  // 新しい項目が紛れていても、前の形からは読まない
  const odd = { ...dataOf(E.create({})), format: 1 };
  assert.deepEqual(parsed(JSON.stringify(odd)).data, { ...EMPTY, progress: { ...EMPTY.progress, shards: PROGRESS.shards }, sound: false, startItems: ['bomb'] });
  // かけらが読めなければ、前の形でも broken
  assert.deepEqual(parsed(JSON.stringify({ format: 1, progress: { shards: -1 } })), { data: EMPTY, broken: true });
});

test('途中の回から続けた結果が、続けて遊んだ結果と同じ（1手ごとに保存して読み直す。評価・スコア・もらったアイテムも同じ）', () => {
  let rates = 0;
  for (const mode of ['normal', 'dopa']) {
    for (let seed = 11; seed <= 16; seed += 1) {
      const { states, actions } = journey(seed, mode, 250, seed > 13 ? { stage: 5 } : {});
      let now = states[0];
      actions.forEach((action, i) => {
        const r = E.apply(reload(now), action);
        rates += Array.from(r.events).filter((e) => e.type === 'stageRated').length;
        now = r.state;
        assert.deepEqual(plain(now), plain(states[i + 1]), `${mode} ${seed} の ${i + 1}手め`);
        assert.deepEqual(plain(E.view(reload(now))), plain(E.view(now)));
      });
    }
  }
  assert.ok(rates > 5, '面の終わりをまたいでいない');
});

test('読めない保存は、例外を投げずに empty と broken: true。まだ保存がなければ（null）broken にしない', () => {
  const good = S.serialize(dataOf(null));
  const bad = [
    '', ' ', 'x', '{', good.slice(0, -5), 'null', '0', '"a"', '[]', '{}', '[1]',
    JSON.stringify({ ...dataOf(null), format: 3 }),
    JSON.stringify({ ...dataOf(null), format: '2' }),
    JSON.stringify({ ...dataOf(null), format: undefined }),
    JSON.stringify({ ...dataOf(null), progress: null }),
    ...[-1, 1.5, '5', null].map((shards) => JSON.stringify({ ...dataOf(null), progress: { ...PROGRESS, shards } })),
    {}, 5, Symbol('x'),
  ];
  for (const text of bad) assert.deepEqual(parsed(text), { data: EMPTY, broken: true }, String(text));
  for (const text of [null, undefined]) assert.deepEqual(parsed(text), { data: EMPTY, broken: false });
});

test('記録や音だけが読めないときは、そこだけ始めの値にして、かけらは残す。前の版の bestScore は、何が入っていても読み飛ばす', () => {
  const r = parsed(JSON.stringify({ format: 2, progress: { shards: 77, records: { clears: -1, bestStage: 4 } }, sound: 'x' }));
  assert.deepEqual(r, { data: { ...EMPTY, progress: { shards: 77, records: { clears: 0, bestStage: 4, bestStreak: 0 }, stars: STARS, scores: STARS, shown: STARS } }, broken: false });
  assert.equal(parsed(JSON.stringify({ format: 2, progress: { shards: 77 } })).data.progress.shards, 77);
  const scores = (bestScore) => parsed(JSON.stringify({ ...dataOf(null), progress: { ...PROGRESS, records: { ...PROGRESS.records, bestScore } } })).data.progress;
  for (const saved of [undefined, null, 7, { normal: 5 }, { normal: 'x', dopa: 6 }, { normal: 23456, dopa: 5678 }]) assert.deepEqual(scores(saved), PROGRESS, JSON.stringify(saved));
});

test('startItems：知っているアイテムの key が3つまでなら、そのまま残る。読めないとき・ないとき（前の形）は [] で、ほかは残す', () => {
  const run = plain(E.create({ seed: 1 }));
  const read = (startItems) => parsed(JSON.stringify({ ...dataOf(run), startItems }));
  // いま選べるものかは見ない（画面がそろえる）
  for (const ok of [[], ['hammer'], ['rocket'], ['bomb', 'bomb'], ['hammer', 'bomb', 'rocket']]) {
    assert.deepEqual(read(ok), { data: { ...dataOf(run), startItems: ok }, broken: false });
    assert.deepEqual(parsed(S.serialize(freeze({ ...dataOf(run), startItems: ok }))).data.startItems, ok);
  }
  for (const ng of [undefined, null, 'bomb', 1, {}, { 0: 'bomb', length: 1 }, ['sword'], ['bomb', 'sword'], [null], [['bomb']], ['toString'], ['bomb', 'bomb', 'bomb', 'bomb']]) {
    assert.deepEqual(read(ng), { data: { ...dataOf(run), startItems: [] }, broken: false }, JSON.stringify(ng));
  }
});

test('色の割り当てが入った回は捨てる（盤はどれもデータの色のまま）。おかしな割り当てでも、4色の並べ替えでも。かけらと記録は残す（H-016）', () => {
  const run = plain(E.create({ seed: 3 }));
  const withColors = (at, colors) => ({ ...run, boards: run.boards.map((plan, i) => (i === at ? { ...plan, colors } : plan)) });
  const swap = { red: 'blue', blue: 'green', yellow: 'red', green: 'yellow' };
  const { green, ...three } = swap;
  // いまの面だけでなく、まだ来ていない面も見る（来たときに、同じ色ばかりの盤になる）
  const bad = [
    { red: 'red', blue: 'red', yellow: 'red', green: 'red' }, { ...swap, red: swap.blue }, { ...swap, red: 'purple' },
    three, { ...three, purple: green }, { ...swap, purple: 'red' }, {}, [], 'red', undefined,
    swap, { red: 'green', blue: 'yellow', yellow: 'blue', green: 'red' }, { red: 'red', blue: 'blue', yellow: 'yellow', green: 'green' },
  ];
  for (const at of [0, 7, 9]) {
    for (const colors of bad) assert.deepEqual(parsed(JSON.stringify(dataOf(withColors(at, colors)))), { data: dataOf(null), broken: false }, JSON.stringify([at, colors]));
  }
  assert.deepEqual(plain(reload(run)), run, 'もとの回は読める');
  assert.deepEqual(plain(reload(withColors(7, null))), run, '割り当てなし（null）は、もとのまま');
});

for (const mode of ['normal', 'dopa']) test(`途中の回（${mode}）だけが読めない・版が違うときは、回だけを null にして、かけら・記録・★・音を残す`, () => {
  const run = plain(journey(3, mode, mode === 'normal' ? 40 : 6).states.at(-1));
  assert.equal(run.phase, 'play');
  const [first, second] = run.board.blocks;
  const withBlock = (b) => ({ ...run, board: { ...run.board, blocks: [b, ...run.board.blocks.slice(1)] } });
  const bad = {
    '数字': 5, '空のもの': {}, '並び': [], '前の版': { ...run, v: run.v - 1 }, '次の版': { ...run, v: run.v + 1 },
    '知らないモード': { ...run, mode: 'hard' }, 'もとからある名前': { ...run, mode: 'toString' },
    '知らない局面': { ...run, phase: 'reel' }, '最後の次の面': { ...run, stage: 11 }, '0面': { ...run, stage: 0 },
    '盤がない': { ...run, board: null }, 'ブロックがない': { ...run, board: { ...run.board, blocks: [] } },
    '知らない盤': { ...run, boards: run.boards.map((b) => ({ ...b, id: 'n999' })) }, '面が足りない': { ...run, boards: run.boards.slice(1) },
    '別の盤': { ...run, stage: run.stage + 1 },
    'はみ出し': withBlock({ ...first, x: 9 }), '重なり': withBlock({ ...first, x: second.x, y: second.y }),
    '同じ id': withBlock(second), '知らない id': withBlock({ ...first, id: 99 }), '大きさ': withBlock({ ...first, w: first.w + 1 }),
    '手数が負': { ...run, movesLeft: -1 }, [mode === 'normal' ? '手数がない' : '手数がある']: { ...run, movesLeft: mode === 'normal' ? null : 5 }, '手数0なのに play': { ...run, movesLeft: 0 },
    'アイテムがない': { ...run, items: {} }, 'れんぞくが文字': { ...run, streak: { ...run.streak, now: '3' } },
    '控えがおかしい': { ...run, history: [{}] }, '控えがない': { ...run, history: undefined },
    '連発がない': { ...run, combo: undefined }, '点が文字': { ...run, points: '10' }, '印がない': { ...run, usedItem: null },
    '評価の並びがない': { ...run, rated: null }, '知らない評価': { ...run, rated: [{ stage: 1, grade: 'super', score: 1 }] },
    '評価のない clear': { ...run, phase: 'clear', rated: [], board: { ...run.board, blocks: [] } },
    '知らないアイテムの clear': { ...run, phase: 'clear', rated: [{ stage: run.stage, grade: 'best', score: 1 }], gift: 'sword', board: { ...run.board, blocks: [] } },
  };
  assert.deepEqual(plain(reload(run)), run, 'もとの回は読める');
  // 消し切った面の並びは、面の順（面3の途中で、1・2なら読める）
  const third = plain(E.create({ mode, from: { stage: 3 } }));
  const rated = (...stages) => ({ ...third, rated: stages.map((stage) => ({ stage, grade: 'good', score: 1 })) });
  assert.deepEqual(plain(reload(rated(1, 2))), rated(1, 2));
  for (const stages of [[1, 1], [2, 1], [1, 3], [1, 4], [0, 1]]) bad['面の並び ' + stages] = rated(...stages);
  for (const [name, value] of Object.entries(bad)) assert.deepEqual(parsed(JSON.stringify(dataAt(mode, value))), { data: dataOf(null), broken: false }, name);
});

// でたらめに1か所だけ壊す
function breakOne(rng, value) {
  let owner = value;
  let key = rng.pick(Object.keys(owner));
  while (owner[key] && typeof owner[key] === 'object' && Object.keys(owner[key]).length && rng.chance(0.8)) {
    owner = owner[key];
    key = rng.pick(Object.keys(owner));
  }
  const how = rng.int(6);
  if (how === 0) delete owner[key];
  else owner[key] = [null, -1, 7, 'x', []][how - 1];
}

test('途中の回をでたらめに壊しても、読むときも、読めたものを続けて遊ぶときも、例外が出ない（600回）', () => {
  const rng = Dopa.rng.create('break');
  const pool = ['normal', 'dopa'].flatMap((mode) => [1, 2, 3, 4].flatMap((seed) => journey(seed, mode, 120, mode === 'normal' ? { movesLeft: 20 } : {}).states));
  let kept = 0;
  for (let i = 0; i < 600; i += 1) {
    const run = plain(rng.pick(pool));
    const { mode } = run;
    breakOne(rng, run);
    let state = S.parse(JSON.stringify(dataAt(mode, run))).data.runs[mode];
    if (!state) continue;
    kept += 1;
    for (let k = 0; k < 25 && state.phase !== 'result'; k += 1) state = E.apply(state, randomAction(Dopa, rng, state)).state;
    E.view(state);
  }
  assert.ok(kept > 30 && kept < 500, `読めた回 ${kept}`);
});

test('途中の回はモードごと：片方だけが読めなければ、そこだけが null。もう片方・★・モードは残る', () => {
  const normal = plain(journey(5, 'normal', 30).states.at(-1));
  const dopa = plain(E.create({ seed: 6, mode: 'dopa', island: 1, stage: 7 }));
  const read = (runs, more) => parsed(JSON.stringify({ ...dataOf(null), runs, ...more })).data;
  assert.deepEqual(read({ normal, dopa }).runs, { normal, dopa });
  const { island, ...old } = dopa; // 島の番号がない
  const swapped = dopa.boards.map((plan, i) => (i === 9 ? { ...plan, id: 'd006' } : plan));
  const bad = {
    'ない': undefined, '数字': 5, '前の版': { ...dopa, v: dopa.v - 1 }, '島の番号がない回': old, 'ちがうモードの回': normal,
    '知らない島': { ...dopa, island: Dopa.config.islands.length + 1 }, 'ほかの島': { ...dopa, island: 2 }, '島0': { ...dopa, island: 0 }, '島が文字': { ...dopa, island: '1' }, '島が null': { ...dopa, island: null }, '盤の順がちがう': { ...dopa, boards: [...dopa.boards.slice(1), dopa.boards[0]] },
    'まだ来ていない面の盤が、割り当てとちがう': { ...dopa, boards: swapped },
    '反転した盤': { ...dopa, boards: dopa.boards.map((plan) => ({ ...plan, flip: true })) },
    '色を入れ替えた盤': { ...dopa, boards: dopa.boards.map((plan) => ({ ...plan, colors: { red: 'green', blue: 'yellow', yellow: 'blue', green: 'red' } })) },
    '盤の出口がちがう': { ...dopa, board: { ...dopa.board, exits: dopa.board.exits.slice(1) } },
  };
  for (const [name, value] of Object.entries(bad)) {
    assert.deepEqual(read({ normal, dopa: value }), { ...dataOf(null), runs: { normal, dopa: null } }, name);
  }
  assert.deepEqual(read({ normal: dopa, dopa }).runs, { normal: null, dopa });
  for (const runs of [undefined, null, 5, [], [normal, dopa]]) assert.deepEqual(read(runs).runs, RUNS, JSON.stringify(runs) && String(runs));
  // 見本のように、盤を名前で決めた回は、割り当てとちがえば読まない
  assert.equal(reload(E.create({ from: { boards: ['n005'] } })), null);
  // 途中の面から始めたドパモードの回も、そのまま続く
  assert.deepEqual(plain(E.view(reload(dopa))), plain(E.view(dopa)));
});

test('mode：最後に遊んだモード。読めなければ null', () => {
  for (const [value, want] of [['normal', 'normal'], ['dopa', 'dopa'], [null, null], [undefined, null], ['hard', null], ['toString', null], [0, null], [['normal'], null]]) {
    assert.deepEqual(parsed(JSON.stringify({ ...dataOf(null), mode: value })), { data: { ...dataOf(null), mode: want }, broken: false }, String(value));
  }
});

test('★の配列が短い・長い・中身がおかしいときは、そこだけ0。ほかの★とかけらは残る', () => {
  const [normal, ...rest] = PROGRESS.stars.normal; // rest は、1つめの島のほか
  const { dopa } = PROGRESS.stars;
  const read = (stars) => parsed(JSON.stringify({ ...dataOf(null), progress: { ...PROGRESS, stars } }));
  const same = (value, stars, name) => assert.deepEqual(read(value), { data: { ...dataOf(null), progress: { ...PROGRESS, stars: { ...PROGRESS.stars, ...stars } } }, broken: false }, name);
  same({ normal: [[4, 3], ...rest], dopa }, { normal: upTo([[4, 3, 0, 0, 0, 0, 0, 0, 0, 0]]) }, '面が足りない');
  same({ normal: [[...normal, 3, 3], ...rest], dopa }, {}, '面が多い');
  same({ normal: [normal, ...rest, normal], dopa }, {}, '島が多い');
  same({ normal: [], dopa }, { normal: NONE }, '島が足りない');
  same({ normal: [normal], dopa: [dopa[0]] }, { dopa: upTo([dopa[0]]) }, '島が1つだけのころの保存');
  same({ normal: [normal.map((v, i) => [5, -1, 1.5, '3'][i] ?? v), ...rest], dopa }, { normal: NONE }, '値がおかしい');
  same({ normal: [[4, null, 2, {}, 0], ...rest], dopa }, { normal: upTo([[4, 0, 2, 0, 0, 0, 0, 0, 0, 0]]) }, 'ところどころおかしい');
  same({ normal: '4444', dopa }, { normal: NONE }, '文字');
  same({ dopa }, { normal: NONE }, 'モードがない');
  for (const stars of [undefined, null, 5, 'x', []]) same(stars, STARS, String(stars));
});

// ---- 前の版の途中の回のかけら（D-071(3)） ----

const BEFORE = require('./saved-format1.json');
const oldText = (run, shards = 1000) => JSON.stringify({ format: 1, progress: { shards, records: PROGRESS.records }, sound: true, startItems: [], run });
const only = (shards) => ({ ...EMPTY, progress: { ...EMPTY.progress, shards } });

test('format 1 の途中の回：どの局面からでも、前の版が「おわる」で足していた数と同じだけ足す。回は捨てる。2度は足さない（D-071。前のエンジンで作った控えの1,117通り）', () => {
  const seen = new Set();
  let most = 0;
  for (const [mode, phase, stage, now, before, gain] of BEFORE.rows) {
    const text = oldText({ v: 4, mode, phase, stage, shards: { stage: now, run: before } });
    const { data, broken } = parsed(text);
    assert.deepEqual([data, broken], [only(1000 + gain), false], JSON.stringify([mode, phase, stage, now, before]));
    assert.equal(parsed(text).data.progress.shards, 1000 + gain, '書く前にもう1度読んでも同じ');
    assert.deepEqual(parsed(S.serialize(data)), { data, broken: false }, '書いて読み直しても同じ');
    seen.add(mode + ' ' + phase);
    most = Math.max(most, gain);
  }
  assert.equal(BEFORE.rows.length, 1117);
  for (const at of ['normal play', 'normal stuck', 'normal over', 'normal clear', 'normal result', 'dopa play', 'dopa clear', 'dopa result']) assert.ok(seen.has(at), at + ' を1度も見ていない');
  assert.ok(most > 300, '倍率の付いた分が入った回を見ていない');
});

test('format 1 の途中の回：回が丸ごと入った保存でも同じ（局面8つ。盤は、もう入っていないもの）', () => {
  const runs = Object.entries(BEFORE.runs);
  assert.equal(runs.length, 8);
  for (const [name, { run, gain }] of runs) {
    assert.equal(gain > 0, run.phase !== 'result', name);
    assert.ok(run.boards.some(({ id }) => !Dopa.boards[run.mode].some((d) => d.id === id)), name);
    assert.deepEqual(parsed(oldText(run)), { data: only(1000 + gain), broken: false }, name);
    // 盤は見ない（D-072(1)）
    for (const board of [null, undefined, 'x']) assert.deepEqual(parsed(oldText({ ...run, board, boards: board })).data, only(1000 + gain), name);
  }
});

test('format 1 の途中の回：消し切ったところでは、面の分を2度数えない（もう倍率つきで入っている）', () => {
  for (const mode of ['normal', 'dopa']) {
    for (const [phase, want] of [['play', 170], ['stuck', 170], ['over', 170], ['clear', 150], ['result', 0]]) {
      assert.deepEqual(parsed(oldText({ v: 4, mode, phase, shards: { stage: 20, run: 150 } })).data, only(1000 + want), mode + phase);
    }
  }
});

test('format 1 の途中の回の版・型・数の範囲がおかしければ、足さない。もとのかけらはそのまま残る', () => {
  const { run, gain } = BEFORE.runs['normal play'];
  assert.deepEqual(parsed(oldText(run)).data, only(1000 + gain));
  const bad = {
    ない: undefined, 空: null, 数字: 5, 文字: 'x', 並び: [], 空のもの: {}, 前の前の版: { ...run, v: 3 }, いまの版: { ...run, v: 5 }, 版がない: { ...run, v: undefined }, 版が文字: { ...run, v: '4' },
    かけらがない: { ...run, shards: undefined }, かけらが数字: { ...run, shards: 5 }, かけらが負: { ...run, shards: { stage: -5, run: 9 } }, かけらが小数: { ...run, shards: { stage: 1.5, run: 9 } },
    かけらが文字: { ...run, shards: { stage: 3, run: '9' } }, 片方だけ: { ...run, shards: { run: 9 } }, 大きすぎる: { ...run, shards: { stage: 1, run: Number.MAX_SAFE_INTEGER } },
    知らないモード: { ...run, mode: 'hard' }, もとからある名前: { ...run, mode: 'toString' }, 知らない局面: { ...run, phase: 'reel' }, 局面がない: { ...run, phase: undefined },
  };
  for (const [name, value] of Object.entries(bad)) assert.deepEqual(parsed(oldText(value)), { data: only(1000), broken: false }, name);
  // 範囲ちょうどまでは足し、1こえたら足さない（いちばん大きい盤のマスの数と、全部の面のマスの数 × 倍率4）
  for (const [mode, most] of [['normal', { stage: 6 * 8, run: 306 * 4 }], ['dopa', { stage: 5 * 6, run: 150 * 4 }]]) {
    const read = (shards) => parsed(oldText({ v: 4, mode, phase: 'play', shards })).data;
    assert.deepEqual(read(most), only(1000 + most.stage + most.run), mode);
    for (const key of ['stage', 'run']) assert.deepEqual(read({ ...most, [key]: most[key] + 1 }), only(1000), `${mode} ${key}`);
  }
  // もとのかけらが大きすぎて、足すと数えられなくなるときも、もとのまま
  assert.deepEqual(parsed(oldText(run, Number.MAX_SAFE_INTEGER)).data, only(Number.MAX_SAFE_INTEGER));
  // いまの形（format 2）の途中の回は、足さずに残す
  assert.equal(parsed(S.serialize(dataOf(journey(3, 'normal', 40).states[40]))).data.progress.shards, PROGRESS.shards);
});

// ---- 試遊の版の保存：9回め（c671554。T-505）と10回め（0bb47f2。T-514） ----

const PLAYED = { c671554: Object.entries(require('./saved-c671554.json')), '0bb47f2': Object.entries(require('./saved-0bb47f2.json')) };

// 版 version（島が count 個のとき）の保存を全部読む：★・スコア・かけら・記録・途中の回・音・始めのアイテム・モードが、そのまま残る。
// 落ちるのは run と bestScore（9回めの版だけにある）で、増えるのは、あとからできた島の分の0の列だけ。返すのは、見た回の一覧と、読んだデータ
function readAll(version, count) {
  const seen = new Set();
  const grown = ({ normal, dopa }) => ({ normal: upTo(normal), dopa: upTo(dopa) });
  const all = [];
  let done = 0;
  for (const [name, text] of PLAYED[version]) {
    const { run = null, ...want } = JSON.parse(text);
    assert.equal(run, null, name);
    const { bestScore, ...records } = want.progress.records;
    if (version === 'c671554') assert.deepEqual(Object.keys(bestScore), ['normal', 'dopa'], name);
    else assert.equal(bestScore, undefined, name);
    const { data, broken } = parsed(text);
    all.push(data);
    const { stars, scores, shown } = want.progress;
    assert.ok([stars, scores, shown].every((v) => v.normal.length === count && v.dopa.length === count), name);
    const progress = { ...want.progress, records, stars: grown(stars), scores: grown(scores), shown: grown(shown) };
    assert.deepEqual([data, broken], [{ ...want, progress }, false], name);
    assert.deepEqual(parsed(S.serialize(data)), { data, broken: false }, name + '：書いて読み直しても同じ');
    // 図鑑・地図の数も、保存に入っていた数から出る
    const sum = (list) => list.flat().reduce((a, b) => a + b, 0);
    for (const mode of ['normal', 'dopa']) {
      const { now, islands } = plain(Dopa.progress.map(data.progress, mode));
      // その版の最後の島の10面めが済んでいて、次の島ができていれば、それが開いて、その1面めが次に遊ぶ所になる
      const isDone = want.progress.stars[mode].every((list) => list[9] > 0);
      const next = islands[count];
      if (next) assert.deepEqual([next.open, next.stars, next.score, now.island === count + 1], [isDone, 0, 0, isDone], name);
      if (isDone) assert.deepEqual(now, { island: next ? count + 1 : count, stage: 1 }, name);
      done += isDone ? 1 : 0;
      assert.deepEqual(islands.slice(0, count).map((i) => i.stages.map((s) => (s.crown ? 4 : s.stars))), want.progress.stars[mode], name);
      assert.equal(plain(Dopa.progress.view(data.progress)).scores[mode], sum(want.progress.scores[mode]), name);
      const { [mode]: state } = data.runs;
      if (state) seen.add([mode, ...(count > 1 ? [state.island] : []), state.phase, state.stage].join(' '));
    }
  }
  assert.ok(done > 0, 'その版の最後の面が済んだ保存がない');
  return { all, seen: [...seen].sort() };
}

test('9回めの試遊の版が書いた保存（21場面）：★・スコア・かけら・記録・途中の回・音・始めのアイテム・モードが、そのまま残る。落ちるのは run と bestScore だけで、増えるのは、あとからできた島の分の0の列だけ', () => {
  assert.equal(PLAYED.c671554.length, 21);
  assert.ok(Dopa.config.islands.length > 1);
  const { all, seen } = readAll('c671554', 1);
  assert.deepEqual(seen, ['dopa clear 1', 'dopa play 1', 'dopa play 2', 'normal clear 1', 'normal clear 10', 'normal clear 5', 'normal over 1', 'normal play 1', 'normal play 5', 'normal play 6', 'normal stuck 6']);
  const last = all.at(-1);
  assert.deepEqual([last.sound, last.startItems, last.progress.records.clears], [false, ['bomb'], 1]);
  assert.ok(last.progress.shards > 2000 && last.progress.stars.normal[0].every((v) => v > 0) && last.progress.stars.dopa[0].every((v) => v === 4));
});

test('10回めの試遊の版が書いた保存（32場面。ステージ2の途中・クリアも）：全部そのまま残る。増えるのは、あとからできた島の分の0の列だけで、ステージ2の10面めが済んでいれば、3つめの島ができたときに開く', () => {
  assert.equal(PLAYED['0bb47f2'].length, 32);
  const { all, seen } = readAll('0bb47f2', 2);
  // [モード 島 局面 面]
  assert.deepEqual(seen, [
    'dopa 1 clear 1', 'dopa 1 play 1', 'dopa 1 play 2', 'dopa 2 play 1', 'dopa 2 play 10', 'dopa 2 play 2',
    'normal 1 clear 1', 'normal 1 clear 10', 'normal 1 play 1', 'normal 1 play 6',
    'normal 2 clear 1', 'normal 2 clear 10', 'normal 2 over 8', 'normal 2 play 1', 'normal 2 play 3', 'normal 2 play 4', 'normal 2 play 6', 'normal 2 play 8', 'normal 2 stuck 6',
  ]);
  const both = all.filter((d) => ['normal', 'dopa'].every((mode) => d.progress.stars[mode][1][9] > 0));
  assert.deepEqual(both.map((d) => d.progress.records.clears), [2, 3, 3], '両方のモードでステージ2まで済んだ保存');
  for (const { progress, sound, startItems } of both) {
    assert.deepEqual([sound, startItems, progress.records.bestStage], [false, ['rocket'], 20]);
    for (const mode of ['normal', 'dopa']) {
      assert.ok(progress.stars[mode].slice(0, 2).flat().every((v) => v > 0));
      // スコアが0なのは、バクダンだけで消し切ったドパモードの 2-2 だけ
      for (const key of ['scores', 'shown']) assert.deepEqual(progress[key][mode].slice(0, 2).flat().flatMap((v, i) => (v ? [] : [i])), mode === 'dopa' ? [11] : [], key);
    }
  }
});

test('10回めの試遊の版で、ステージ2の10面めまで済んだ保存：3-1 が次に遊ぶ所になり、そこから遊べる。★・スコア・記録・途中の回は残る', () => {
  const saved = Object.fromEntries(PLAYED['0bb47f2']);
  const read = (name) => ({ before: JSON.parse(saved[name]), after: parsed(saved[name]) });
  // [保存の名前, ステージ2まで済んだモード, 残る途中の回]
  const table = [
    ['通常：ステージ2をクリアした結果（ドパモードは途中）', ['normal'], ['dopa']],
    ['ドパモード：ステージ2をクリアした結果（通常は2回めの途中）', ['normal', 'dopa'], ['normal']],
    ['通常：2回めのステージ2をクリアした結果（両方のモードとも、ステージ2まで済み）', ['normal', 'dopa'], []],
    ['通常：3回めの 2-1 の途中（両方のモードとも、ステージ2まで済み）', ['normal', 'dopa'], ['normal']],
  ];
  for (const [name, modes, running] of table) {
    const { before, after: { data, broken } } = read(name);
    assert.equal(broken, false, name);
    for (const key of ['stars', 'scores', 'shown']) {
      for (const mode of ['normal', 'dopa']) {
        assert.deepEqual(data.progress[key][mode].slice(0, 2), before.progress[key][mode], `${name} ${key} ${mode}`);
        assert.deepEqual(data.progress[key][mode][2], ZERO, `${name} ${key} ${mode}：ステージ3はまだ0`);
      }
    }
    assert.deepEqual([data.progress.records, data.progress.shards, data.runs], [before.progress.records, before.progress.shards, before.runs], name);
    assert.deepEqual(['normal', 'dopa'].filter((mode) => data.runs[mode]), running, name);
    for (const mode of modes) {
      const { now, islands } = plain(Dopa.progress.map(data.progress, mode));
      assert.deepEqual([now, islands[2].open, islands[2].stages.map((s) => s.open)], [{ island: 3, stage: 1 }, true, [true, ...Array(9).fill(false)]], `${name} ${mode}`);
      // 始めて、書いて読んでも、その回と前の★が残る
      const state = E.create({ seed: 1, mode, ...now });
      const again = parsed(S.serialize({ ...data, runs: { ...data.runs, [mode]: state } }));
      assert.deepEqual([again.broken, again.data.runs[mode], again.data.progress], [false, plain(state), data.progress], `${name} ${mode}`);
      assert.deepEqual([state.island, state.stage, state.board.blocks.some((b) => b.color === 'rainbow')], [3, 1, true]);
    }
  }
  // まだ済んでいないモードでは、ステージ3は開かない
  const { after } = read(table[0][0]);
  assert.equal(plain(Dopa.progress.map(after.data.progress, 'dopa')).islands[2].open, false);
});

test('試遊の版の途中の回（9回めの26個と、10回めの39個）：読んだあと、結果まで続けて遊べる（途中で書いて読み直しても同じ）', () => {
  for (const [version, count] of [['c671554', 26], ['0bb47f2', 39]]) {
    let runs = 0;
    for (const [name, text] of PLAYED[version]) {
      for (const saved of Object.values(parsed(text).data.runs).filter(Boolean)) {
        const rng = Dopa.rng.create('played ' + runs);
        runs += 1;
        assert.deepEqual(plain(E.view(reload(saved))), plain(E.view(saved)), name);
        let state = saved;
        for (let i = 0; state.phase !== 'result'; i += 1) {
          assert.ok(i < 3000, name);
          const { events, state: next } = E.apply(state, randomAction(Dopa, rng, state));
          for (const e of events) if (e.type === 'rejected') assert.ok(['noTarget', 'samePlace'].includes(e.reason), name); // 何もない所をねらったときと、動かさなかったときだけ
          state = reload(next);
          assert.deepEqual(plain(state), plain(next), name);
        }
        assert.ok(E.view(state).result.stage >= saved.stage);
      }
    }
    assert.equal(runs, count, version);
  }
});

test('run に前の形の回が残っていても、読み飛ばすだけ（broken にせず、ほかは残す。かけらも足さない）', () => {
  const normal = plain(journey(5, 'normal', 30).states.at(-1));
  for (const { run } of Object.values(BEFORE.runs)) {
    for (const value of [run, { ...run, v: 5 }]) assert.deepEqual(parsed(JSON.stringify({ ...dataOf(normal), run: value })), { data: dataOf(normal), broken: false });
  }
  for (const value of [undefined, 5, 'x', [], {}, normal]) assert.deepEqual(parsed(JSON.stringify({ ...dataOf(null), run: value })), { data: dataOf(null), broken: false });
});

// ---- スコアとセーブポイント（D-068・D-069） ----

test('scores・shown がない format 2（T-502 の形）も、おかしいものも読める。だめなところだけ0。★とかけらは残る', () => {
  const read = (more) => parsed(JSON.stringify({ ...dataOf(null), progress: { ...PROGRESS, ...more } }));
  for (const key of ['scores', 'shown']) {
    const same = (value, want, name) => assert.deepEqual(read({ [key]: value }), { data: { ...dataOf(null), progress: { ...PROGRESS, [key]: want } }, broken: false }, key + ' ' + name);
    for (const value of [undefined, null, 5, 'x', [], {}]) same(value, STARS, String(value));
    same({ normal: [[10, 20]], dopa: [[...ZERO, 5]] }, { normal: upTo([[10, 20, ...ZERO.slice(2)]]), dopa: NONE }, '長さ');
    same({ normal: [[-1, 1.5, '3', null, {}, 1e300, 123456, true]], dopa: 'x' }, { normal: upTo([[0, 0, 0, 0, 0, 0, 123456, 0, 0, 0]]), dopa: NONE }, '中身');
  }
  const { scores, shown, ...before } = PROGRESS;
  assert.deepEqual(parsed(JSON.stringify({ ...dataOf(null), progress: before })), { data: { ...dataOf(null), progress: { ...before, scores: STARS, shown: STARS } }, broken: false });
});

test('6面めから始めた通常の回も、書いて読むと同じ形で残り、続けて遊べる', () => {
  let state = E.create({ seed: 8, stage: 6 });
  assert.deepEqual([state.v, state.stage], [5, 6]);
  for (let i = 0; i < 12; i += 1) {
    assert.deepEqual(plain(reload(state)), plain(state));
    const next = go(state, true) || go(state, false);
    assert.deepEqual(plain(go(reload(state), true) || go(reload(state), false)), plain(next));
    state = next;
  }
  assert.equal(E.view(E.apply(reload(state), { type: 'giveUp' }).state).result.restart, 6);
});

// ---- 公開した版ごとの保存の控え（docs/api.md 11.11節。T-518・T-524、D-092(4)・D-095・D-096） ----
// saved-<版>.json は、公開する直前にその版で node tests/helpers/make-saves.js が書いたもの。あるだけ読む。
// まだ1つもないときも空のまま合格にしないように、その場で作った控えにも、同じ確かめをかける

const MODES = ['normal', 'dopa'];
const RELEASED = fs.readdirSync(__dirname).map((name) => (name.match(/^saved-(\d+\.\d+(?:\.\d+)?)\.json$/) || [])[1]).filter(Boolean);
let made;
const madeNow = () => (made = made || makeSaves()); // いまの版の控え。作れないときも、公開した版の控えは確かめる
const datasOf = (control) => Object.values(control.saves).map((text) => JSON.parse(text));

// 控えに、要る場面がそろっているか（docs/backlog.md T-518 の3・T-524 の1）。足りないものの一覧
function lacks(control) {
  const datas = datasOf(control);
  const count = control.islands.length;
  const isDone = ({ progress }, mode, k) => progress.stars[mode][k].every((v) => v > 0);
  const isEnded = (d) => !d.runs.normal && !d.runs.dopa;
  const run = (test) => (d) => MODES.some((mode) => d.runs[mode] && test(d.runs[mode]));
  const list = {
    もどせる途中: run((s) => s.phase === 'play' && s.history.length > 0),
    アイテムのあと: run((s) => s.phase === 'play' && s.usedItem),
    stuck: run((s) => s.phase === 'stuck'),
    over: run((s) => s.phase === 'over' && s.history.some((h) => !h.phase)),
    アイテムでover: run((s) => s.phase === 'over' && s.history.some((h) => h.phase)),
    // 島の後半まで着いて、10面めは済んでいない
    失敗の結果: (d) => isEnded(d) && d.mode === 'normal' && d.progress.stars.normal.some((v) => v[5] > 0 && v[9] === 0),
    セーブポイントから: run((s) => s.mode === 'normal' && s.stage === 6 && s.rated.length === 0),
    両方のモードの途中: (d) => d.runs.normal && d.runs.dopa,
    全部済み: (d) => isEnded(d) && d.sound && MODES.every((mode) => control.islands.every((_, k) => isDone(d, mode, k))),
    音なしで始めのアイテムを替えた形: (d) => !d.sound && datas.some((o) => o.sound && isDone(o, 'dopa', count - 1) && o.startItems.join() !== d.startItems.join()),
  };
  // 集めた物は、どの場面にも書いてある。模型は、その版にあったどれも、できたばかりの場面がある
  const got = Object.keys(control.saves).map((name) => control.collected[name]);
  list.場面ごとの集めた物 = () => got.every(Boolean);
  const all = got.find((c) => c && !c.now);
  list.模型が全部できたところ = () => all;
  for (const [k, key] of (all ? all.done : []).entries()) list['模型 ' + key] = () => got.some((c) => c && c.done.length === k + 1 && c.done[k] === key);
  for (const mode of MODES) {
    control.islands.forEach((_, k) => {
      const at = `${mode} 島${k + 1} `;
      const is = (phase) => (d) => d.runs[mode] && d.runs[mode].island === k + 1 && d.runs[mode].phase === phase;
      list[at + '途中'] = (d) => is('play')(d) && d.runs[mode].combo.outs > 0;
      list[at + '札'] = is('clear');
      list[at + 'クリアの結果'] = (d) => isEnded(d) && d.mode === mode && isDone(d, mode, k) && (k === count - 1 || d.progress.stars[mode][k + 1].every((v) => v === 0));
    });
  }
  return Object.keys(list).filter((name) => !datas.some(list[name]));
}

// 集めた物が減っていないか（D-096）。その保存 name で、できていた模型・始めに選べたアイテム was が、いま now でも残っている
function checkCollected(name, was, now) {
  const at = name + '：';
  assert.deepEqual(was.done.filter((key) => !now.done.includes(key)), [], at + 'できていた模型が、作りかけに戻ったか、消えた');
  assert.ok(!was.now || now.done.includes(was.now.key) || (now.now && now.now.key === was.now.key && now.now.left <= was.now.left), at + '作りかけの模型の残りが増えた');
  assert.deepEqual(was.items.choices.filter((key) => !now.items.choices.includes(key)), [], at + '始めに選べるアイテムの種類が減った');
  assert.ok(now.items.count >= was.items.count, at + '始めに選べるアイテムの数が減った');
}

// 控え control を、画面の保存のつなぎまで読み込んだ世界で読む。11.11節の全部を確かめる（どれかがちがえば例外）
function checkControl(control, { Dopa: app, device }) {
  const { saved } = app.ui;
  const count = control.islands.length;
  // 盤が変わると、途中の回が消え、★とスコアの意味も変わる（D-095）
  assert.deepEqual(boardsOf(app).slice(0, count), control.islands, '公開した島の並びか、面の盤が変わった');
  for (const [name, text] of Object.entries(control.saves)) {
    const { data, broken } = app.save.parse(text);
    assert.equal(broken, false, name + '：読めない');
    checkCollected(name, control.collected[name], collectedOf(app, data.progress));
  }
  const open = (text) => {
    for (const key of Object.keys(device)) delete device[key];
    device[control.key] = text;
    saved.load();
    return plain(saved.data);
  };
  // あとからできた島の分だけ、0の列が増える
  const added = Array.from(app.config.islands).slice(count).map(() => ZERO);
  const grown = ({ normal, dopa }) => ({ normal: [...normal, ...added], dopa: [...dopa, ...added] });
  for (const [name, text] of Object.entries(control.saves)) {
    const { format: _was, ...old } = JSON.parse(text);
    const { progress: { stars, scores, shown, ...rest } } = old;
    for (const table of [stars, scores, shown]) assert.deepEqual([table.normal.length, table.dopa.length], [count, count], name);
    const want = { ...old, progress: { ...rest, stars: grown(stars), scores: grown(scores), shown: grown(shown) } };
    const { format: _now, ...data } = open(text);
    assert.deepEqual(data, want, name + '：読んだ中身が、書いたものとちがう');
    for (const mode of MODES) {
      const map = plain(app.progress.map(data.progress, mode));
      const value = (v) => ({ stars: Math.min(v, 3), crown: v === 4 }); // 保存の値：1〜3は★の数、4は★3つとかんむり
      assert.deepEqual(map.islands.slice(0, count).map((i) => i.stages.map((s) => ({ stars: s.stars, crown: s.crown }))), stars[mode].map((list) => list.map(value)), name + '：★の意味が変わった');
      // その版の最後の島まで済んでいれば、次の島が開いて、次に遊ぶ所になる
      const isDone = stars[mode].every((list) => list[9] > 0);
      const next = map.islands[count];
      if (next) assert.deepEqual([next.open, next.stars, next.score, map.now.island === count + 1], [isDone, 0, 0, isDone], name + '：次の島');
      // 途中の回は、結果まで続けて遊べる（1つ進むごとに、閉じて開いても同じ）
      let run = data.runs[mode];
      if (!run) continue;
      open(text);
      const step = (state, events) => {
        assert.ok(events.every((e) => e.type !== 'rejected'), name);
        saved.note(state);
        const { data: again, broken } = app.save.parse(device[control.key]);
        assert.deepEqual([plain(again), broken], [plain(saved.data), false], name);
      };
      run = saved.data.runs[mode];
      if (run.phase === 'over' && run.history.length) {
        const { state, events } = app.engine.apply(run, { type: 'undo' });
        step(state, events);
        run = state;
      }
      const result = playOut(app, run, mode === 'dopa' ? 'random' : 'greedy', step);
      assert.deepEqual([result.phase, saved.data.runs[mode]], ['result', null], name + '：結果まで遊べない');
      const other = mode === 'dopa' ? 'normal' : 'dopa';
      assert.deepEqual(plain(saved.data.runs[other]), old.runs[other], name + '：もう1つのモードの回');
      assert.ok(saved.data.progress.shards > rest.shards && saved.data.progress.stars[mode].every((list, k) => list.every((v, j) => v >= want.progress.stars[mode][k][j])), name);
    }
  }
}

// 次の版の世界：島を1つ（盤は島1のものを借りる）と、うしろに模型を2つ足し、予告の名前を替え、版を上げる
function loadGrown() {
  const screen = loadScreen();
  const { config, boards } = screen.Dopa;
  config.islands = [...config.islands, { ...config.islands[0], key: 'next', label: 'つぎの しま' }];
  boards.islands = [...boards.islands, boards.islands[0]];
  config.models = [...config.models, ...['next1', 'next2'].map((key) => ({ ...config.models.at(-1), key, unlock: null }))];
  config.islandsSoon = config.islandsSoon.map((label) => 'つぎの ' + label);
  config.version += '.1';
  return screen;
}

test('保存の控えを作る道具：要る場面が全部そろい、2度作っても同じ。版と、画面が使うキーが入り、大きさは決まりの中', () => {
  assert.deepEqual(lacks(madeNow()), []);
  assert.deepEqual([madeNow().version, madeNow().key, madeNow().islands.map((i) => i.key)], [Dopa.config.version, 'dopablock.v1', plain(Dopa.config.islands.map((i) => i.key))]);
  assert.equal(JSON.stringify(makeSaves()), JSON.stringify(madeNow()));
  // 島3つで120KB、島が1つ増えるごとに25KBまで
  assert.ok(Buffer.byteLength(JSON.stringify(madeNow(), null, 1)) <= 120e3 + 25e3 * Math.max(0, madeNow().islands.length - 3));
});

test('いまの版で作った控え：いまの版でも、島と模型を足した次の版でも、全部そのまま読めて、途中の回は結果まで遊べる。済んだモードでは次の島が開く', () => {
  checkControl(madeNow(), loadScreen());
  checkControl(madeNow(), loadGrown());
});

test('控えの確かめは、変えてはいけないもの（stage-plan.md 11.8節）を変えると落ちる', () => {
  const swap = (list) => [list[1], list[0], ...list.slice(2)];
  const breaks = {
    キー: [/読んだ中身/, ({ config }) => (config.storage = { ...config.storage, key: 'dopablock.v2' })],
    '★の数え方': [/★の意味/, ({ config }) => config.rating.grades.forEach((g) => (g.stars += 1))],
    島の順: [/島の並び/, ({ config, boards }) => {
      config.islands = swap(config.islands);
      boards.islands = swap(boards.islands);
    }],
    盤の入れ替え: [/島の並び/, ({ boards }) => (boards.islands[0].normal = swap(boards.islands[0].normal))],
    'ドパモードの盤の入れ替え': [/島の並び/, ({ boards }) => (boards.islands[0].dopa = swap(boards.islands[0].dopa))],
    盤の中身: [/島の並び/, ({ boards }) => (boards.normal.find(({ id }) => id === boards.islands[0].normal[0]).blocks[0][0] = 'rainbow')],
    島を減らす: [/島の並び/, ({ config }) => (config.islands = config.islands.slice(0, -1))],
    始めのアイテムを減らす: [/アイテムの種類が減った/, ({ config }) => (config.runs.normal.startItems = [])],
  };
  const fails = (name, control, [message, edit]) => {
    const screen = loadScreen();
    edit(screen.Dopa);
    assert.throws(() => checkControl(control, screen), message, name);
  };
  for (const [name, one] of Object.entries(breaks)) fails(name, madeNow(), one);

  // 模型ごとに、必要数を1だけ上げる・消す・前に足す・1つ次と入れ替える・ごほうびを消す。その模型ができたばかりの場面だけで落ちる
  const LOST = /作りかけに戻ったか/;
  Dopa.config.models.forEach(({ key, unlock }, i, { length }) => {
    const scene = '模型ができたところ：' + key;
    const only = { ...madeNow(), saves: { [scene]: madeNow().saves[scene] } };
    const models = (edit) => ({ config }) => (config.models = edit(Array.from(config.models)));
    fails('必要数 ' + key, only, [LOST, models((list) => list.with(i, { ...list[i], need: list[i].need + 1 }))]);
    fails('消す ' + key, only, [LOST, models((list) => list.toSpliced(i, 1))]);
    fails('前に足す ' + key, only, [LOST, models((list) => list.toSpliced(i, 0, { key: 'new', label: 'あたらしい もけい', need: 1, unlock: null }))]);
    if (i + 1 < length) fails('入れ替え ' + key, only, [LOST, models((list) => list.with(i, list[i + 1]).with(i + 1, list[i]))]);
    if (unlock) fails('ごほうび ' + key, only, [/アイテムの(種類|数)が減った/, models((list) => list.with(i, { ...list[i], unlock: null }))]);
  });
});

for (const version of RELEASED) test(`公開した版 ${version} の控え：全部そのまま読めて、途中の回は結果まで遊べる。面の盤も、公開したときのまま`, () => {
  const control = require(`./saved-${version}.json`);
  assert.equal(control.version, version, '控えを作った版');
  assert.deepEqual(lacks(control), []);
  checkControl(control, loadScreen());
});

// 控えのファイルそのものの目印。公開したら変えない（★をありうる別の値に書きかえても、上の確かめでは分からないため。T-604b）。
// 版を足すときは、控えを作ったあとに1行足す
const SEALS = {
  '0.1': 'fbf4f98648cca92f1d7a0242eb7dd797810e3d773367592251c51002b1dff182',
};
test('公開した版の控えは、作ったときから1文字も変わっていない。どの控えにも目印がある', () => {
  const now = Object.fromEntries(RELEASED.map((version) => [version, crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, `saved-${version}.json`))).digest('hex')]));
  assert.deepEqual(now, SEALS, '控えを直さない。新しい版を足したのなら、SEALS に1行足す');
});

test('控えを作る道具：ファイル名の版が config.version とちがえば、作らずに理由を言って2。場所は、どこから打ってもリポジトリの一番上から見る', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dopa-saves-'));
  try {
    const make = (out) => spawnSync(process.execPath, [path.join(ROOT, 'tests', 'helpers', 'make-saves.js'), '--out', out], { cwd: dir, encoding: 'utf8' });
    const { version } = Dopa.config;
    for (const name of [`saved-${version}.1.json`, `saved-${version}1.json`, 'saved.json']) {
      const { status, stderr } = make(path.join(dir, name));
      assert.equal(status, 2, name);
      assert.ok(stderr.includes(`saved-${version}.json`) && stderr.includes(name), stderr);
    }
    assert.deepEqual(fs.readdirSync(dir), []);
    const name = `saved-${version}.json`;
    assert.equal(make(path.relative(ROOT, path.join(dir, name))).status, 0);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')), JSON.parse(JSON.stringify(madeNow())));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// 更新履歴 text の、版の見出しのうち、直すもの。released は、控えのある版の一覧。
// 版の番号（0.1 など）の入った見出しは、# の数・すき間・全角がちがっても、見出しと見る
function headProblems(text, released) {
  const heads = text.split(/\r?\n/).filter((line) => /^## /.test(line) || /^\s*#.*\d\s*\.\s*\d/.test(line.normalize('NFKC')));
  return heads.flatMap((head) => {
    const [, version] = head.match(/^## (\d+(?:\.\d+)+)（/) || [];
    if (!version) return [`「${head}」の形を直す（「## 0.1（2026-12-31）」の形）`];
    if (released.includes(version)) return [];
    return [`「${head}」の控えがない。公開する版で node tests/helpers/make-saves.js --out tests/engine/saved-${version}.json を1度だけ回す`];
  });
}

test('更新履歴（docs/changelog.md）の版の見出しごとに、保存の控えがある。見出しの形がちがえば、直すように言って落ちる', () => {
  assert.deepEqual(headProblems(fs.readFileSync(path.join(ROOT, 'docs', 'changelog.md'), 'utf8'), RELEASED), []);
  // 見逃さないことの確かめ
  assert.deepEqual(headProblems('# 題\n\n文の中の 0.2 と ## 0.2\n\n## 0.1（2026-12-31）\n\n- 1.5倍\n', ['0.1']), []);
  assert.match(headProblems('## 0.2（2026-12-31）', ['0.1']).join(), /控えがない/);
  for (const head of ['# 0.1', '### 0.1（2026-12-31）', '##0.1（2026-12-31）', '##  0.1（2026-12-31）', ' ## 0.1（2026-12-31）', '## 0.1', '## v0.1（2026-12-31）', '＃＃ ０．１（2026-12-31）', '## はじめの版']) {
    assert.match(headProblems(`# 題\n\n${head}\n`, ['0.1']).join(), /形を直す/, head);
  }
});
