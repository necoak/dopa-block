'use strict';
// config.js のテスト。数値はすべて config に置く（CLAUDE.md）。
//
// 値が、企画書（docs/game-design.md）の表と同じか。期待値は企画書の表から写したもので、
// config からは読まない。企画書の表を変えたら、config とここの両方を合わせる
// （持ち手数の倍率だけは、企画書の文から読む。ここは直さない。H-016）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig } = require('../helpers/engine.js');
const { RATE } = require('../helpers/design.js');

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

test('企画書3節・4節「盤の用意」：出口の幅は2〜3、盤は通常200とドパモード100、始めに出せる数・ブロックの数・でたらめな順の条件が表と同じ', () => {
  assert.deepEqual(config.boardGen, {
    exitLen: [2, 3],
    count: { normal: 200, dopa: 100 },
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

test('企画書3・6・7節：れんぞくは5の倍数で祝い、手数が1戻る。取り消しは1手、アイテムは3つまで。次の面は3手から', () => {
  assert.deepEqual(config.rules, { bigEvery: 5, refund: 1, undoDepth: 1, maxItems: 3, minStageMoves: 3 });
});

test('企画書6節「通常の8面」：盤の大きさ・色の数・下ごしらえの最少の数', () => {
  const table = [
    // 横, 縦, 色, 下ごしらえ
    [5, 6, 3, 1, 1],
    [5, 6, 4, 2, 2],
    [6, 7, 3, 3, 3],
    [6, 7, 4, 4, 4],
    [5, 6, 3, 0, 0],
    [6, 7, 4, 3, 3],
    [6, 7, 4, 4, 4],
    [6, 8, 4, 4, 5],
  ];
  assert.deepEqual(config.runs.normal.stages.map((s) => [s.w, s.h, s.colors, ...s.setups]), table);
  assert.equal(config.runs.normal.label, '通常');
});

test('企画書6節「持ち手数」・7節「アイテム」：最短手数の合計に掛ける倍率が企画書の式と同じ、始めはハンマー1つ', () => {
  assert.equal(config.runs.normal.movesRate, RATE.num / RATE.den, `企画書の倍率 ${RATE.text} と config が違う`);
  assert.deepEqual(config.runs.normal.startItems, ['hammer']);
});

test('企画書6節「ドパモード」：5面とも 5×6・3色で下ごしらえは0、アイテムは無限、6秒で誘う', () => {
  assert.equal(config.runs.dopa.label, 'ドパモード');
  assert.deepEqual(config.runs.dopa.stages.map((s) => [s.w, s.h, s.colors, ...s.setups]), Array.from({ length: 5 }, () => [5, 6, 3, 0, 0]));
  assert.equal(config.runs.dopa.infiniteItems, true);
  assert.equal(config.hint.idleMs, 6000);
});

test('企画書5節「ドパリール」：目・倍率・3段階の確率が表と同じ', () => {
  assert.deepEqual(config.dopaReel.symbols.map((s) => [s.key, s.multiplier, ...s.percent]), [
    // 目, 倍率, 9個以下, 10〜19個, 20個以上
    ['x1', 1, 50, 35, 15],
    ['x2', 2, 30, 33, 35],
    ['x3', 3, 10, 15, 23],
    ['x5', 5, 3, 6, 12],
    ['x10', 10, 1, 2, 5],
    ['item', 1, 6, 9, 10],
  ]);
  assert.deepEqual(config.dopaReel.bands, [{ minStreak: 0 }, { minStreak: 10 }, { minStreak: 20 }]);
  assert.equal(config.dopaReel.itemFallback, 'x3');
});

test('ドパリールの確率は、3段階とも合計がちょうど100%', () => {
  assert.equal(config.dopaReel.bands.length, 3);
  for (let band = 0; band < 3; band += 1) {
    const sum = config.dopaReel.symbols.reduce((a, s) => a + s.percent[band], 0);
    assert.equal(sum, 100, `${band + 1}段めの合計 ${sum}%`);
  }
  for (const s of config.dopaReel.symbols) assert.equal(s.percent.length, 3, s.key);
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
    'boardGen', 'colors', 'dopaReel', 'hint', 'items', 'models', 'rules', 'runs', 'shapes', 'storage', 'version',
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
