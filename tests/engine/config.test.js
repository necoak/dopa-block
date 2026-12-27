'use strict';
// config.js のテスト。数値はすべて config に置く（CLAUDE.md）。
//
// 値が、企画書（docs/game-design.md）の表と同じか。期待値は企画書の表から写したもので、
// config からは読まない。企画書の表を変えたら、config とここの両方を合わせる
// （手数の倍率と、評価の区切り・かけらの倍率は、企画書から読む。ここは直さない。H-016）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig } = require('../helpers/engine.js');
const { RATE, GRADES } = require('../helpers/design.js');

const config = loadConfig();

test('企画書3節「盤」：色は赤●・青▲・黄★・緑◆の順', () => {
  assert.deepEqual(config.colors, [
    { key: 'red', label: '赤', mark: '●' },
    { key: 'blue', label: '青', mark: '▲' },
    { key: 'yellow', label: '黄', mark: '★' },
    { key: 'green', label: '緑', mark: '◆' },
  ]);
});

test('企画書3節「盤」：ブロックは 1×1、1×2、2×1、2×2、1×3、3×1 の6つだけ', () => {
  assert.deepEqual(config.shapes, [[1, 1], [1, 2], [2, 1], [2, 2], [1, 3], [3, 1]]);
});

test('企画書3節・4節「盤の用意」：出口の幅は2〜3、始めに出せる数・ブロックの数・でたらめな順の条件が表と同じ', () => {
  assert.deepEqual(config.boardGen, {
    exitLen: [2, 3],
    maxTinyShare: 0.4, // 1×1 は全体の4割まで
    normal: { minOpen: 2 },
    // 12個以上、始めに4個以上、20回、3個以上ある場面が8割以上
    dopa: { minBlocks: 12, minOpen: 4, orderRuns: 20, orderSeed: 1, manyOpen: 3, minManyShare: 0.8 },
  });
});

test('企画書7節「アイテム」：ハンマー・バクダン（3×3マス）・ロケット（横→縦）の3つ', () => {
  assert.deepEqual(config.items.map((i) => [i.key, i.label]), [
    ['hammer', 'ハンマー'],
    ['bomb', 'バクダン'],
    ['rocket', 'ロケット'],
  ]);
  assert.deepEqual(config.items.map((i) => i.stuckMoves), [3, 3, 3]); // 持ち手数が0のときに使うと3つ増える
  assert.equal(config.items[1].size, 3);
  assert.deepEqual(config.items[2].dirs, ['row', 'col']);
});

test('企画書6節「言葉」：ドパモードで見せる名前は、ひらがなとカタカナだけ', () => {
  for (const text of [config.runs.dopa.label, ...config.items.map((i) => i.labelKana)]) {
    assert.match(text, /^[ぁ-ゖァ-ヺー]+$/, text);
  }
});

test('企画書3・6・7節：れんぞくは5の倍数で祝う。取り消しは1手、アイテムは3つまで。残り3手から「少ない」', () => {
  assert.deepEqual(config.rules, { bigEvery: 5, undoDepth: 1, maxItems: 3, lowMoves: 3 });
});

test('企画書6節「クリア不能」「手数の警告」：余裕3までで下ごしらえを数え、300盤で打ち切る。色と知らせは余裕5以下・2以下', () => {
  assert.deepEqual(config.judge, { deep: 3, boards: 300 });
  assert.deepEqual(config.warn, { spare: [5, 2] });
});

test('企画書6節「持ち手数」・7節「アイテム」：最短手数に掛ける倍率が企画書の式と同じ、始めはハンマー1つ。面の数と条件は、モードには持たない', () => {
  assert.equal(config.runs.normal.label, '通常');
  assert.deepEqual(Object.keys(config.runs.normal), ['label', 'movesRate', 'startItems']);
  assert.equal(config.runs.normal.movesRate, RATE.num / RATE.den, `企画書の倍率 ${RATE.text} と config が違う`);
  assert.deepEqual(config.runs.normal.startItems, ['hammer']);
});

test('企画書6節「ドパモード」：アイテムは無限、6秒で誘う', () => {
  assert.deepEqual(config.runs.dopa, { label: 'ドパモード', infiniteItems: true });
  assert.equal(config.hint.idleMs, 6000);
});

test('企画書5節「評価」：言葉・順・区切り・かけらの倍率が表と同じ。「さいこー！」は両方の割合が100%でアイテムなし、「ギリギリ！」は残り0か1', () => {
  const { grades, itemFor } = config.rating;
  assert.deepEqual(grades.map((g) => g.key), ['best', 'great', 'close', 'good', 'plain']);
  assert.deepEqual(grades.map((g) => [g.label, g.multiplier]), GRADES.map((g) => [g.label, g.multiplier]));
  const [best, great, close, good, plain] = GRADES;
  assert.deepEqual(grades.map((g) => g.normal), [{ min: best.normal, noItem: true }, { min: great.normal }, { maxLeft: 1, orStuck: true }, { min: good.normal }, {}]);
  assert.deepEqual(grades.map((g) => g.dopa), [{ min: best.dopa }, { min: great.dopa }, null, { min: good.dopa }, {}]);
  assert.deepEqual([best.normal, best.dopa, close.normal, plain.normal, plain.dopa], [100, 100, null, null, null]);
  assert.equal(itemFor, 'best');
  for (const { label } of grades) assert.match(label, /^[ぁ-ゖァ-ヺー]+！$/, 'どちらのモードも同じ言葉なので、漢字は使えない');
});

test('ステージ制 5・6節と「島1の盤」の表：できている島とまだの島を合わせると5つ。島1の10面の盤の大きさ・色・下ごしらえが表と同じで、かべはない', () => {
  // 島ができたら、islandsSoon の先頭から islands の終わりへ移る（docs/api.md 11.1節）。名前は、どこまでできていても、合わせて順にこの5つ
  assert.deepEqual([...config.islands.map((i) => i.label), ...config.islandsSoon], ['ステージ 1', 'ステージ 2', 'ステージ 3', 'ステージ 4', 'ステージ 5']);
  assert.deepEqual(config.islands.slice(0, 3).map((i) => i.key), ['start', 'wall', 'rainbow']);
  assert.equal(new Set(config.islands.map((i) => i.key)).size, config.islands.length);
  for (const label of [...config.islands.map((i) => i.label), ...config.islandsSoon]) assert.match(label, /^[ぁ-ゖァ-ヺー 0-9]+$/, 'どちらのモードも同じ名前なので、漢字は使えない');
  const [start] = config.islands;
  const table = [[5, 6, 3, 1], [5, 6, 4, 2], [6, 7, 3, 3], [6, 7, 4, 3], [5, 6, 3, 0], [6, 7, 4, 3], [6, 7, 3, 3], [6, 7, 4, 4], [5, 6, 3, 0], [6, 8, 4, 4]];
  assert.deepEqual(start.normal, table.map(([w, h, colors, n]) => ({ w, h, colors, setups: [n, n], walls: [0, 0] })));
  assert.deepEqual(start.dopa, Array.from({ length: 10 }, () => ({ w: 5, h: 6, colors: 3, setups: [0, 0], walls: [0, 0] })));
});

test('島2（かべ）：面ごとの盤の大きさ・色・下ごしらえの幅・かべの数の幅が、docs/api.md 11.1節の表と同じ', () => {
  const table = [
    [5, 6, 3, [1, 1], [2, 2]], [5, 6, 4, [2, 2], [2, 3]], [6, 7, 3, [2, 3], [3, 4]], [6, 7, 4, [2, 3], [3, 4]], [5, 6, 3, [0, 0], [2, 4]],
    [6, 7, 4, [3, 3], [3, 5]], [6, 7, 3, [3, 3], [3, 5]], [6, 7, 4, [4, 4], [3, 6]], [5, 6, 3, [0, 0], [2, 4]], [6, 8, 4, [4, 5], [4, 6]],
  ];
  const rows = (list) => list.map(([w, h, colors, setups, walls]) => ({ w, h, colors, setups, walls }));
  assert.deepEqual(config.islands[1].normal, rows(table));
  assert.deepEqual(config.islands[1].dopa, rows(Array.from({ length: 10 }, (_, i) => [5, 6, 3, [0, 0], i < 2 ? [1, 2] : [2, 4]])));
});

test('島3（にじ）：面ごとの盤の大きさ・色・下ごしらえ・にじ・かべの幅が、docs/api.md 11.10節の表と同じ。島1・2の行には、にじの項目がない', () => {
  const table = [
    [5, 6, 3, [1, 1], [1, 2], [0, 0]], [5, 6, 4, [1, 2], [1, 2], [0, 0]], [6, 7, 3, [2, 3], [1, 2], [0, 0]], [6, 7, 4, [2, 3], [1, 2], [0, 0]], [5, 6, 3, [0, 0], [2, 3], [0, 0]],
    [6, 7, 4, [3, 3], [2, 3], [2, 4]], [6, 7, 3, [3, 3], [2, 3], [2, 4]], [6, 7, 4, [4, 4], [2, 3], [3, 5]], [5, 6, 3, [0, 0], [2, 3], [0, 0]], [6, 8, 4, [4, 5], [2, 3], [3, 6]],
  ];
  const rows = (list) => list.map(([w, h, colors, setups, rainbow, walls]) => ({ w, h, colors, setups, rainbow, walls }));
  assert.deepEqual(config.islands[2].normal, rows(table));
  assert.deepEqual(config.islands[2].dopa, rows(Array.from({ length: 10 }, (_, i) => [5, 6, 3, [0, 0], ...(i < 2 ? [[1, 2], [0, 0]] : [[2, 3], [0, 2]])])));
  assert.equal(config.islands[2].label, 'ステージ 3');
  for (const { normal, dopa } of config.islands.slice(0, 2)) for (const row of [...normal, ...dopa]) assert.ok(!('rainbow' in row));
});

test('ステージ制 3節（D-068）：島は前半5面・後半5面。どの島のどちらのモードも、半分ずつにちょうど分かれる', () => {
  assert.equal(config.halfStages, 5);
  for (const island of config.islands) {
    for (const mode of ['normal', 'dopa']) assert.deepEqual([island[mode].length % config.halfStages, island[mode].length / config.halfStages], [0, 2], island.key + ' ' + mode);
  }
});

test('ステージ制 4節：評価ごとの★の数。かんむりは「さいこー！」だけ', () => {
  assert.deepEqual(config.rating.grades.map((g) => [g.label, g.stars, g.crown]), [
    ['さいこー！', 3, true], ['すごーい！', 3, undefined], ['ギリギリ！', 2, undefined], ['いいね！', 2, undefined], ['クリア！', 1, undefined],
  ]);
});

test('企画書5節「スコア」：1個は 10 × 続けて出した数、残った手数は1つ200点', () => {
  assert.deepEqual(config.score, { perOut: 10, perMove: 200 });
});

test('企画書7節「かけらと模型」：模型は6つで、順・要るかけら・完成すると、が表と同じ', () => {
  assert.deepEqual(config.models.map((m) => [m.label, m.need, m.unlock]), [
    ['いえ', 300, null],
    ['きょうりゅう', 600, { choice: 'bomb' }],
    ['ロケット', 1000, null],
    ['おしろ', 1500, { choice: 'rocket' }],
    ['くじら', 2200, null],
    ['ロボット', 3000, { count: 2 }],
  ]);
  assert.equal(new Set(config.models.map((m) => m.key)).size, 6);
});

test('企画書7節「保存」：キーは dopablock.v1', () => {
  assert.equal(config.storage.key, 'dopablock.v1');
});

test('見本のゲームと試作（trial）の値が残っていない', () => {
  assert.deepEqual(Object.keys(config).sort(), [
    'boardGen', 'colors', 'halfStages', 'hint', 'islands', 'islandsSoon', 'items', 'judge', 'models', 'rainbow', 'rating', 'rules', 'runs', 'score', 'shapes', 'storage', 'version', 'warn',
  ]);
  assert.deepEqual(Object.keys(config.storage), ['key']);
});

// 版の形（docs/decisions.md S-08）：0.2 か 0.2.1。3つめは付けるなら 1 以上、先頭の 0 埋めはしない
const VERSION_FORM = /^(0|[1-9]\d*)\.(0|[1-9]\d*)(\.[1-9]\d*)?$/;

test('版の形の判定：0.2 か 0.2.1 の形だけを通す', () => {
  for (const ok of ['0.1', '0.1.1', '0.2', '1.0', '0.10.3']) assert.match(ok, VERSION_FORM, ok);
  for (const ng of ['0.2.0', '01.2', '0.2.1.1', 'v0.2', '0', '0.', '0.01', '']) {
    assert.doesNotMatch(ng, VERSION_FORM, ng);
  }
});

test('config の版は 0.2 か 0.2.1 の形（S-08）', () => {
  assert.equal(typeof config.version, 'string');
  assert.match(config.version, VERSION_FORM, `config.version = ${config.version}`);
});
