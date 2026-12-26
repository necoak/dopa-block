'use strict';
// 保存の形 Dopa.save（docs/api.md 8節・11.6節、企画書7節「保存」、docs/backlog.md T-205・T-502・T-510）のテスト
// 途中の回の確かめ方は、前の形の回（data.run。T-505 まで）と島の回（data.runs）で同じ。1か所ずつ壊すテストは、両方を回す

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine } = require('../helpers/engine.js');
const { freeze, plain, randomAction } = require('../helpers/boards.js');

const Dopa = loadEngine();
const S = Dopa.save;
const E = Dopa.engine;
const NONE = { normal: 0, dopa: 0 };
const ZERO = Array(10).fill(0);
const STARS = { normal: [ZERO], dopa: [ZERO] }; // できている島は1つ
const RUNS = { normal: null, dopa: null };
const EMPTY = { format: 2, progress: { shards: 0, records: { clears: 0, bestStage: 0, bestStreak: 0, bestScore: NONE }, stars: STARS, scores: STARS, shown: STARS }, sound: true, startItems: [], runs: RUNS, mode: null, run: null };
const PROGRESS = { shards: 1234, records: { clears: 3, bestStage: 8, bestStreak: 31, bestScore: { normal: 23456, dopa: 5678 } }, stars: { normal: [[4, 3, 2, 1, 0, 0, 0, 0, 0, 0]], dopa: [[4, 4, 4, 4, 4, 4, 4, 4, 4, 4]] }, scores: { normal: [[900, 800, 700, 600, 0, 0, 0, 0, 0, 0]], dopa: [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]] }, shown: { normal: [ZERO], dopa: [[1, 2, 3, 4, 5, 6, 7, 8, 9, 9]] } };
// 途中の回 value を、置く場所に入れた保存。at は 'normal'・'dopa'（島の回）か、null（前の形の回）
const dataAt = (at, value) => ({ format: 2, progress: PROGRESS, sound: false, startItems: ['bomb'], runs: { ...RUNS, ...(at && { [at]: value }) }, mode: 'dopa', run: at ? null : value });
const placeOf = (state) => (state && state.island ? state.mode : null);
const dataOf = (state) => dataAt(placeOf(state), state);
const parsed = (text) => plain(S.parse(text));
// 保存して読む
const reload = (state) => {
  const { run, runs } = S.parse(S.serialize(dataOf(state))).data;
  return placeOf(state) ? runs[state.mode] : run;
};

// でたらめに count 手まで進めた state の並び（止まったとき（stuck・over）のほかは、おわるを選ばない。結果に着いたら止まる）
function journey(seed, mode, count, from, island) {
  const rng = Dopa.rng.create('save ' + seed);
  const states = [E.create({ seed, mode, from, island })];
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
  S.empty().progress.records.bestScore.dopa = 9;
  assert.deepEqual(plain(S.empty()), EMPTY);
});

test('行って戻って同じ：どの局面（play・stuck・over・clear・result）の途中の回でも。引数は書き換えない', () => {
  assert.deepEqual(parsed(S.serialize(S.empty())), { data: EMPTY, broken: false });
  const seen = new Set();
  for (const mode of ['normal', 'dopa']) {
    for (let seed = 1; seed <= 6; seed += 1) {
      const from = mode === 'dopa' ? {} : seed % 2 ? { movesLeft: 6 + seed, items: {} } : { movesLeft: 2, items: { hammer: 1, bomb: 1, rocket: 1 } };
      for (const island of [undefined, 1]) {
        for (const state of journey(seed, mode, 400, from, island).states) {
          seen.add((island ? 'island ' : '') + mode + ' ' + state.phase);
          assert.deepEqual(parsed(S.serialize(freeze(dataOf(state)))), { data: plain(dataOf(state)), broken: false });
        }
      }
    }
  }
  // 色も反転も変えない、名前を書いた盤（colors: null）
  assert.ok(reload(E.create({ from: { boards: ['n004'] } })));
  for (const at of ['normal play', 'normal stuck', 'normal over', 'normal result', 'dopa play', 'dopa clear', 'dopa result']) {
    for (const head of ['', 'island ']) assert.ok(seen.has(head + at), head + at + ' を1度も見ていない');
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
  const read = (value) => parsed(JSON.stringify(dataOf(value))).data.run;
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
  const odd = { ...dataOf(E.create({ island: 1 })), format: 1 };
  assert.deepEqual(parsed(JSON.stringify(odd)).data, { ...EMPTY, progress: { ...EMPTY.progress, shards: PROGRESS.shards }, sound: false, startItems: ['bomb'] });
  // かけらが読めなければ、前の形でも broken
  assert.deepEqual(parsed(JSON.stringify({ format: 1, progress: { shards: -1 } })), { data: EMPTY, broken: true });
});

test('途中の回から続けた結果が、続けて遊んだ結果と同じ（1手ごとに保存して読み直す。評価・スコア・もらったアイテムも同じ）', () => {
  let rates = 0;
  for (const mode of ['normal', 'dopa']) {
    for (let seed = 11; seed <= 16; seed += 1) {
      const { states, actions } = journey(seed, mode, 250, {}, seed > 13 ? 1 : undefined);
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

test('記録や音だけが読めないときは、そこだけ始めの値にして、かけらは残す。bestScore がなくても読める', () => {
  const r = parsed(JSON.stringify({ format: 2, progress: { shards: 77, records: { clears: -1, bestStage: 4 } }, sound: 'x' }));
  assert.deepEqual(r, { data: { ...EMPTY, progress: { shards: 77, records: { clears: 0, bestStage: 4, bestStreak: 0, bestScore: NONE }, stars: STARS, scores: STARS, shown: STARS } }, broken: false });
  assert.equal(parsed(JSON.stringify({ format: 2, progress: { shards: 77 } })).data.progress.shards, 77);
  const scores = (bestScore) => parsed(JSON.stringify({ ...dataOf(null), progress: { ...PROGRESS, records: { ...PROGRESS.records, bestScore } } })).data.progress;
  for (const [saved, want] of [[undefined, NONE], [null, NONE], [7, NONE], [{ normal: 5 }, { normal: 5, dopa: 0 }], [{ normal: 'x', dopa: 6 }, { normal: 0, dopa: 6 }]]) {
    assert.deepEqual(scores(saved), { ...PROGRESS, records: { ...PROGRESS.records, bestScore: want } }, JSON.stringify(saved));
  }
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

test('色の割り当てが、4色の並べ替えになっていない回は捨てる。かけらと記録は残す（H-016）', () => {
  const run = plain(E.create({ seed: 3 }));
  const withColors = (at, colors) => ({ ...run, boards: run.boards.map((plan, i) => (i === at ? { ...plan, colors } : plan)) });
  const swap = run.boards[7].colors;
  const { green, ...three } = swap;
  // いまの面だけでなく、まだ来ていない面も見る（来たときに、同じ色ばかりの盤になる）
  const bad = [
    { red: 'red', blue: 'red', yellow: 'red', green: 'red' }, { ...swap, red: swap.blue }, { ...swap, red: 'purple' },
    three, { ...three, purple: green }, { ...swap, purple: 'red' }, {}, [], 'red', undefined,
  ];
  for (const at of [0, 7]) {
    for (const colors of bad) assert.deepEqual(parsed(JSON.stringify(dataOf(withColors(at, colors)))), { data: dataOf(null), broken: false }, JSON.stringify([at, colors]));
  }
  assert.deepEqual(plain(reload(run)), run, 'もとの回は読める');
  const other = { red: 'green', blue: 'yellow', yellow: 'blue', green: 'red' };
  assert.deepEqual(plain(reload(withColors(7, other))).boards[7].colors, other, '並べ替えなら読める');
});

for (const [kind, island, tooFar] of [['前の形の回', undefined, 9], ['島の回', 1, 11]]) test(`${kind}だけが読めない・版が違うときは、回だけを null にして、かけら・記録・★・音を残す`, () => {
  const at = island ? 'normal' : null;
  const run = plain(journey(3, 'normal', 40, {}, island).states[40]);
  const [first, second] = run.board.blocks;
  const withBlock = (b) => ({ ...run, board: { ...run.board, blocks: [b, ...run.board.blocks.slice(1)] } });
  const bad = {
    '数字': 5, '空のもの': {}, '並び': [], '前の版': { ...run, v: run.v - 1 }, '次の版': { ...run, v: run.v + 1 },
    '知らないモード': { ...run, mode: 'hard' }, 'もとからある名前': { ...run, mode: 'toString' },
    '知らない局面': { ...run, phase: 'reel' }, '最後の次の面': { ...run, stage: tooFar }, '0面': { ...run, stage: 0 },
    '盤がない': { ...run, board: null }, 'ブロックがない': { ...run, board: { ...run.board, blocks: [] } },
    '知らない盤': { ...run, boards: run.boards.map((b) => ({ ...b, id: 'n999' })) }, '面が足りない': { ...run, boards: run.boards.slice(1) },
    '別の盤': { ...run, stage: run.stage + 1 },
    'はみ出し': withBlock({ ...first, x: 9 }), '重なり': withBlock({ ...first, x: second.x, y: second.y }),
    '同じ id': withBlock(second), '知らない id': withBlock({ ...first, id: 99 }), '大きさ': withBlock({ ...first, w: first.w + 1 }),
    '手数が負': { ...run, movesLeft: -1 }, '手数がない': { ...run, movesLeft: null }, '手数0なのに play': { ...run, movesLeft: 0 },
    'アイテムがない': { ...run, items: {} }, 'れんぞくが文字': { ...run, streak: { ...run.streak, now: '3' } },
    '控えがおかしい': { ...run, history: [{}] }, '控えがない': { ...run, history: undefined },
    '連発がない': { ...run, combo: undefined }, '点が文字': { ...run, points: '10' }, '印がない': { ...run, usedItem: null },
    '評価の並びがない': { ...run, rated: null }, '知らない評価': { ...run, rated: [{ stage: 1, grade: 'super', score: 1 }] },
    '評価のない clear': { ...run, phase: 'clear', rated: [], board: { ...run.board, blocks: [] } },
    '知らないアイテムの clear': { ...run, phase: 'clear', rated: [{ stage: run.stage, grade: 'best', score: 1 }], gift: 'sword', board: { ...run.board, blocks: [] } },
  };
  assert.deepEqual(plain(reload(run)), run, 'もとの回は読める');
  // 消し切った面の並びは、面の順（面3の途中で、1・2なら読める）
  const third = plain(E.create({ island, from: { stage: 3 } }));
  const rated = (...stages) => ({ ...third, rated: stages.map((stage) => ({ stage, grade: 'good', score: 1 })) });
  assert.deepEqual(plain(reload(rated(1, 2))), rated(1, 2));
  for (const stages of [[1, 1], [2, 1], [1, 3], [1, 4], [0, 1]]) bad['面の並び ' + stages] = rated(...stages);
  for (const [name, value] of Object.entries(bad)) assert.deepEqual(parsed(JSON.stringify(dataAt(at, value))), { data: dataOf(null), broken: false }, name);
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
  const pool = ['normal', 'dopa'].flatMap((mode) => [1, 2, 3, 4].flatMap((seed) => journey(seed, mode, 120, mode === 'normal' ? { movesLeft: 20 } : {}, seed > 2 ? 1 : undefined).states));
  let kept = 0;
  for (let i = 0; i < 600; i += 1) {
    const run = plain(rng.pick(pool));
    const at = placeOf(run);
    breakOne(rng, run);
    const { data } = S.parse(JSON.stringify(dataAt(at, run)));
    let state = at ? data.runs[at] : data.run;
    if (!state) continue;
    kept += 1;
    for (let k = 0; k < 25 && state.phase !== 'result'; k += 1) state = E.apply(state, randomAction(Dopa, rng, state)).state;
    E.view(state);
  }
  assert.ok(kept > 30 && kept < 500, `読めた回 ${kept}`);
});

test('途中の回はモードごと：片方だけが読めなければ、そこだけが null。もう片方・★・モードは残る', () => {
  const normal = plain(journey(5, 'normal', 30, {}, 1).states.at(-1));
  const dopa = plain(E.create({ seed: 6, mode: 'dopa', island: 1, stage: 7 }));
  const read = (runs, more) => parsed(JSON.stringify({ ...dataOf(null), runs, ...more })).data;
  assert.deepEqual(read({ normal, dopa }).runs, { normal, dopa });
  const old = plain(E.create({ seed: 6, mode: 'dopa' })); // 前の形（島の番号がない）
  const swapped = dopa.boards.map((plan, i) => (i === 9 ? { ...plan, id: 'd009' } : plan));
  const bad = {
    'ない': undefined, '数字': 5, '前の版': { ...dopa, v: dopa.v - 1 }, '前の形の回': old, 'ちがうモードの回': normal,
    '知らない島': { ...dopa, island: 2 }, '島0': { ...dopa, island: 0 }, '島が文字': { ...dopa, island: '1' }, '島が null': { ...dopa, island: null }, '前の形に島だけ': { ...old, island: 1 },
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
  assert.equal(reload(E.create({ island: 1, from: { boards: ['n079'] } })), null);
  // 途中の面から始めたドパモードの回も、そのまま続く
  assert.deepEqual(plain(E.view(reload(dopa))), plain(E.view(dopa)));
});

test('mode：最後に遊んだモード。読めなければ null', () => {
  for (const [value, want] of [['normal', 'normal'], ['dopa', 'dopa'], [null, null], [undefined, null], ['hard', null], ['toString', null], [0, null], [['normal'], null]]) {
    assert.deepEqual(parsed(JSON.stringify({ ...dataOf(null), mode: value })), { data: { ...dataOf(null), mode: want }, broken: false }, String(value));
  }
});

test('★の配列が短い・長い・中身がおかしいときは、そこだけ0。ほかの★とかけらは残る', () => {
  const [normal] = PROGRESS.stars.normal;
  const [dopa] = PROGRESS.stars.dopa;
  const read = (stars) => parsed(JSON.stringify({ ...dataOf(null), progress: { ...PROGRESS, stars } }));
  const same = (value, stars, name) => assert.deepEqual(read(value), { data: { ...dataOf(null), progress: { ...PROGRESS, stars: { ...PROGRESS.stars, ...stars } } }, broken: false }, name);
  same({ normal: [[4, 3]], dopa: [dopa] }, { normal: [[4, 3, 0, 0, 0, 0, 0, 0, 0, 0]] }, '面が足りない');
  same({ normal: [[...normal, 3, 3]], dopa: [dopa] }, {}, '面が多い');
  same({ normal: [normal, normal], dopa: [dopa] }, {}, '島が多い');
  same({ normal: [], dopa: [dopa] }, { normal: [ZERO] }, '島が足りない');
  same({ normal: [normal.map((v, i) => [5, -1, 1.5, '3'][i] ?? v)], dopa: [dopa] }, { normal: [ZERO] }, '値がおかしい');
  same({ normal: [[4, null, 2, {}, 0]], dopa: [dopa] }, { normal: [[4, 0, 2, 0, 0, 0, 0, 0, 0, 0]] }, 'ところどころおかしい');
  same({ normal: '4444', dopa: [dopa] }, { normal: [ZERO] }, '文字');
  same({ dopa: [dopa] }, { normal: [ZERO] }, 'モードがない');
  for (const stars of [undefined, null, 5, 'x', []]) same(stars, STARS, String(stars));
});

// ---- 前の版の途中の回のかけら（D-071(3)） ----

// 前の版（format 1、state の版4）の保存。前の形の回と、いまの前の形の回は、版の番号のほかは同じ
const oldText = (state, shards = 1000) => JSON.stringify({ format: 1, progress: { shards, records: PROGRESS.records }, sound: true, startItems: [], run: state && { ...plain(state), v: 4 } });
const oldShards = (state, shards) => parsed(oldText(state, shards)).data.progress.shards;
// 前の版の画面（saved.js の begin）が、残っていた回を閉じて足していた数
function closed(state) {
  let now = state;
  if (now.phase === 'result') return 0; // 前の版は、結果に着いた回を、もう足したものとして捨てていた
  if (now.phase === 'clear') now = E.apply(now, { type: 'next' }).state;
  if (now.phase !== 'result') now = E.apply(now, { type: 'giveUp' }).state;
  return E.view(now).result.shards;
}

test('format 1 の途中の回：どの局面からでも、前の版が「おわる」で足していた数と同じだけ足す。回は捨てる。2度は足さない（D-071）', () => {
  const seen = new Set();
  let most = 0;
  for (const mode of ['normal', 'dopa']) {
    for (let seed = 1; seed <= 8; seed += 1) {
      const from = mode === 'dopa' || seed % 2 ? {} : { stage: 3, movesLeft: 2, items: { hammer: 1, bomb: 1, rocket: 1 } };
      for (const state of journey(seed, mode, 300, from).states) {
        const want = closed(state);
        const text = oldText(state);
        const { data, broken } = parsed(text);
        assert.deepEqual([data, broken], [{ ...EMPTY, progress: { ...EMPTY.progress, shards: 1000 + want } }, false]);
        assert.equal(parsed(text).data.progress.shards, 1000 + want, '書く前にもう1度読んでも同じ');
        assert.deepEqual(parsed(S.serialize(data)), { data, broken: false }, '書いて読み直しても同じ');
        seen.add(mode + ' ' + state.phase);
        most = Math.max(most, want);
      }
    }
  }
  for (const at of ['normal play', 'normal stuck', 'normal over', 'normal result', 'dopa play', 'dopa clear', 'dopa result']) assert.ok(seen.has(at), at + ' を1度も見ていない');
  assert.ok(most > 300, '倍率の付いた分が入った回を見ていない');
});

test('format 1 の途中の回：消し切ったところ・手数ちょうど・最後の面でも、面の分を2度数えない', () => {
  // 残り1個を出して消し切る。いまの面の分は、もう倍率つきで run に入っている
  for (const stage of [3, 8]) {
    const s = plain(E.create({ seed: 4, from: { stage } }));
    const open = s.board.blocks.find((b) => Array.from(Dopa.board.reach(s.board, b.id)).some((p) => p.exit));
    const state = go({ ...s, board: { ...s.board, blocks: [open] }, shards: { stage: 20, run: 50 } }, true);
    assert.equal(state.phase, 'clear');
    const { gained } = E.view(state).clear;
    assert.ok(gained >= state.shards.stage);
    assert.deepEqual([oldShards(state), closed(state)], [1000 + 50 + gained, 50 + gained]);
  }
});

test('format 1 の途中の回がおかしければ、足さない。かけらはそのまま残る', () => {
  const run = plain(journey(3, 'normal', 40).states[40]);
  assert.ok(closed(run) > 0 && oldShards(run) === 1000 + closed(run));
  const read = (value) => parsed(JSON.stringify({ ...JSON.parse(oldText(null)), run: value }));
  const bad = {
    ない: undefined, 数字: 5, 文字: 'x', 並び: [], 空のもの: {}, 前の前の版: { ...run, v: 3 }, いまの版: { ...run, v: 5 }, 版がない: { ...run, v: undefined },
    かけらがない: { ...run, v: 4, shards: undefined }, かけらが負: { ...run, v: 4, shards: { stage: -5, run: 9 } }, かけらが小数: { ...run, v: 4, shards: { stage: 1.5, run: 9 } },
    かけらが文字: { ...run, v: 4, shards: { stage: 3, run: '9' } }, 大きすぎる: { ...run, v: 4, shards: { stage: 1, run: Number.MAX_SAFE_INTEGER } },
    盤がない: { ...run, v: 4, board: null }, 知らないモード: { ...run, v: 4, mode: 'hard' }, 知らない局面: { ...run, v: 4, phase: 'reel' },
    島の回: { ...plain(E.create({ island: 1 })), v: 4, shards: { stage: 5, run: 5 } },
  };
  for (const [name, value] of Object.entries(bad)) assert.deepEqual(read(value), { data: { ...EMPTY, progress: { ...EMPTY.progress, shards: 1000 } }, broken: false }, name);
  // いまの形（format 2）の途中の回は、足さずに残す
  assert.equal(parsed(S.serialize(dataOf(run))).data.progress.shards, PROGRESS.shards);
});

// ---- スコアとセーブポイント（D-068・D-069） ----

test('scores・shown がない format 2（T-502 の形）も、おかしいものも読める。だめなところだけ0。★とかけらは残る', () => {
  const read = (more) => parsed(JSON.stringify({ ...dataOf(null), progress: { ...PROGRESS, ...more } }));
  for (const key of ['scores', 'shown']) {
    const same = (value, want, name) => assert.deepEqual(read({ [key]: value }), { data: { ...dataOf(null), progress: { ...PROGRESS, [key]: want } }, broken: false }, key + ' ' + name);
    for (const value of [undefined, null, 5, 'x', [], {}]) same(value, STARS, String(value));
    same({ normal: [[10, 20]], dopa: [[...ZERO, 5]] }, { normal: [[10, 20, ...ZERO.slice(2)]], dopa: [ZERO] }, '長さ');
    same({ normal: [[-1, 1.5, '3', null, {}, 1e300, 123456, true]], dopa: 'x' }, { normal: [[0, 0, 0, 0, 0, 0, 123456, 0, 0, 0]], dopa: [ZERO] }, '中身');
  }
  const { scores, shown, ...before } = PROGRESS;
  assert.deepEqual(parsed(JSON.stringify({ ...dataOf(null), progress: before })), { data: { ...dataOf(null), progress: { ...before, scores: STARS, shown: STARS } }, broken: false });
});

test('6面めから始めた通常の回も、書いて読むと同じ形で残り、続けて遊べる', () => {
  let state = E.create({ seed: 8, island: 1, stage: 6 });
  assert.deepEqual([state.v, state.stage], [5, 6]);
  for (let i = 0; i < 12; i += 1) {
    assert.deepEqual(plain(reload(state)), plain(state));
    const next = go(state, true) || go(state, false);
    assert.deepEqual(plain(go(reload(state), true) || go(reload(state), false)), plain(next));
    state = next;
  }
  assert.equal(E.view(E.apply(reload(state), { type: 'giveUp' }).state).result.restart, 6);
});
