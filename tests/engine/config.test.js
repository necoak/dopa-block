'use strict';
// config.js のテスト。数値はすべて config に置く（CLAUDE.md）。
//
// 前半：ドパブロックの値が、企画書（docs/game-design.md）の表と同じか。期待値は企画書の表から写したもので、
// config からは読まない。企画書の表を変えたら、config とここの両方を合わせる。
// 後半：見本のゲームの値の形と整合。T-104 で、見本のゲームの値といっしょに消す（版のテストは残す）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig } = require('../helpers/engine.js');

const config = loadConfig();

// ---- ドパブロックの値（企画書の表） ----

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

test('企画書3・4節：出口の幅は2〜3、盤は通常200とドパモード100、ドパモードは9個以上・20回押して平均4個以上', () => {
  assert.deepEqual(config.boardGen, {
    exitLen: [2, 3],
    count: { normal: 200, dopa: 100 },
    dopa: { minBlocks: 9, minMeanChain: 4, tapRuns: 20, tapSeed: 1 },
  });
});

test('企画書7節「アイテム」：ハンマー・バクダン（3×3マス）・ロケット（横→縦）の3つ', () => {
  assert.deepEqual(config.items.map((i) => [i.key, i.label]), [
    ['hammer', 'ハンマー'],
    ['bomb', 'バクダン'],
    ['rocket', 'ロケット'],
  ]);
  assert.equal(config.items[1].size, 3);
  assert.deepEqual(config.items[2].dirs, ['row', 'col']);
});

test('企画書6節「言葉」：ドパモードで見せる名前は、ひらがなとカタカナだけ', () => {
  for (const text of [config.runs.dopa.label, ...config.items.map((i) => i.labelKana)]) {
    assert.match(text, /^[ぁ-ゖァ-ヺー]+$/, text);
  }
});

test('企画書6・7節：連鎖5個以上で手数が1戻る、取り消しは1手、アイテムは3つまで', () => {
  assert.deepEqual(config.rules, { bigChain: 5, refund: 1, undoDepth: 1, maxItems: 3 });
});

test('企画書6節「通常の8面」：盤の大きさ・色の数・最短手数の幅', () => {
  const table = [
    // 横, 縦, 色, 最短手数
    [5, 6, 3, 3, 4],
    [5, 6, 4, 4, 6],
    [6, 7, 3, 5, 7],
    [6, 7, 4, 9, 11],
    [5, 6, 3, 3, 4],
    [6, 7, 4, 7, 9],
    [6, 7, 4, 9, 11],
    [6, 8, 4, 11, 14],
  ];
  assert.deepEqual(config.runs.normal.stages.map((s) => [s.w, s.h, s.colors, ...s.par]), table);
  assert.equal(config.runs.normal.label, '通常');
});

test('企画書6節「持ち手数」・7節「アイテム」：最短手数の合計の1.5倍、始めはハンマー1つ', () => {
  assert.equal(config.runs.normal.movesRate, 1.5);
  assert.deepEqual(config.runs.normal.startItems, ['hammer']);
});

test('企画書6節「ドパモード」：5面とも 5×6・3色、アイテムは無限、6秒で誘う', () => {
  assert.equal(config.runs.dopa.label, 'ドパモード');
  assert.deepEqual(config.runs.dopa.stages.map((s) => [s.w, s.h, s.colors, s.par]), Array.from({ length: 5 }, () => [5, 6, 3, null]));
  assert.equal(config.runs.dopa.infiniteItems, true);
  assert.equal(config.hint.idleMs, 6000);
});

test('企画書5節「ドパリール」：目・倍率・3段階の確率が表と同じ', () => {
  assert.deepEqual(config.dopaReel.symbols.map((s) => [s.key, s.multiplier, ...s.percent]), [
    // 目, 倍率, 2個以下, 3〜4個, 5個以上
    ['x1', 1, 50, 35, 15],
    ['x2', 2, 30, 33, 35],
    ['x3', 3, 10, 15, 23],
    ['x5', 5, 3, 6, 12],
    ['x10', 10, 1, 2, 5],
    ['item', 1, 6, 9, 10],
  ]);
  assert.deepEqual(config.dopaReel.bands.map((b) => b.minChain), [0, 3, 5]);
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
    ['きょうりゅう', 400, { choice: 'bomb' }],
    ['ロケット', 500, null],
    ['おしろ', 600, { choice: 'rocket' }],
    ['くじら', 700, null],
    ['ロボット', 800, { count: 2 }],
  ]);
  assert.equal(new Set(config.models.map((m) => m.key)).size, 6);
});

test('企画書7節「保存」：キーは dopablock.v1', () => {
  assert.equal(config.storage.key, 'dopablock.v1');
});

// ---- 見本のゲームの値。T-104 で消す ----

test('役の確率の合計は1', () => {
  const sum = config.reel.tiers.reduce((a, t) => a + t.prob, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, `合計 ${sum}`);
});

test('役は伸びの小さい順に並び、伸びの幅は min ≤ max', () => {
  let last = -1;
  for (const t of config.reel.tiers) {
    assert.ok(t.growth[0] <= t.growth[1], t.key);
    assert.ok(t.growth[0] >= last, `${t.key} が前の役より小さい`);
    last = t.growth[0];
  }
  assert.ok(config.reel.tiers.some((t) => t.key === config.reel.hugeTierFrom));
});

test('ランクは S から G まで、min の大きい順', () => {
  assert.deepEqual(config.ranks.map((r) => r.rank), ['S', 'A', 'B', 'C', 'D', 'E', 'F', 'G']);
  for (let i = 1; i < config.ranks.length; i += 1) assert.ok(config.ranks[i].min < config.ranks[i - 1].min);
  assert.equal(config.ranks[config.ranks.length - 1].min, 0);
});

test('能力の key が重ならず、abilityKeys と同じ並び', () => {
  assert.deepEqual(config.abilityKeys, config.abilities.map((a) => a.key));
  assert.equal(new Set(config.abilityKeys).size, config.abilityKeys.length);
});

test('モードの最初は通常', () => {
  assert.equal(config.modes[0].key, 'normal');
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
