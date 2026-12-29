'use strict';
// config.js のテスト。数値はすべて config に置く（CLAUDE.md）。
//
// 値が、企画書（docs/game-design.md）の表と同じか。期待値は企画書の表から写したもので、
// config からは読まない。企画書の表を変えたら、config とここの両方を合わせる
// （手数の倍率と、評価の区切り・かけらの倍率は、企画書から読む。島2から先の面の表は、docs/api.md から読む。ここは直さない。H-016・D-091）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig } = require('../helpers/engine.js');
const { RATE, GRADES } = require('../helpers/design.js');
const { parseTables, stageTables } = require('../helpers/stage-table.js');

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

test('ステージ制 5・6節と「島1の盤」の表：島の名前は、できている島とまだの島を通して「ステージ 1」から順の番号。島1の10面の盤の大きさ・色・下ごしらえが表と同じで、かべはない', () => {
  // 島ができたら、islandsSoon の先頭から islands の終わりへ移る（docs/api.md 11.1節）
  const labels = [...config.islands.map((i) => i.label), ...config.islandsSoon];
  assert.deepEqual(labels, labels.map((_, i) => `ステージ ${i + 1}`));
  assert.ok(config.islandsSoon.length <= 1, 'まだの島の名前を出すのは、次の1つだけ（D-090）');
  assert.deepEqual(config.islands.slice(0, 3).map((i) => i.key), ['start', 'wall', 'rainbow']);
  assert.equal(new Set(config.islands.map((i) => i.key)).size, config.islands.length);
  for (const label of labels) assert.match(label, /^[ぁ-ゖァ-ヺー 0-9]+$/, 'どちらのモードも同じ名前なので、漢字は使えない');
  const [start] = config.islands;
  const table = [[5, 6, 3, 1], [5, 6, 4, 2], [6, 7, 3, 3], [6, 7, 4, 3], [5, 6, 3, 0], [6, 7, 4, 3], [6, 7, 3, 3], [6, 7, 4, 4], [5, 6, 3, 0], [6, 8, 4, 4]];
  assert.deepEqual(start.normal, table.map(([w, h, colors, n]) => ({ w, h, colors, setups: [n, n], walls: [0, 0] })));
  assert.deepEqual(start.dopa, Array.from({ length: 10 }, () => ({ w: 5, h: 6, colors: 3, setups: [0, 0], walls: [0, 0] })));
});

test('島2から先：どの島にも、docs/api.md に面の表（目印 stage-table）があり、config.islands の行が、項目の有無まで、表と1つずつ同じ', () => {
  const tables = stageTables();
  assert.ok(config.islands.length > 1);
  for (const { key, normal, dopa } of config.islands.slice(1)) {
    assert.ok(tables[key], `docs/api.md に、島 ${key} の面の表がない（目印は <!-- stage-table: ${key} -->）`);
    for (const [mode, rows] of [['normal', normal], ['dopa', dopa]]) {
      assert.equal(rows.length, tables[key][mode].length, `${key} ${mode}`);
      rows.forEach((row, i) => assert.deepEqual(row, tables[key][mode][i], `${key} ${mode} の ${i + 1}面め：config と docs/api.md の表がちがう`));
    }
  }
});

test('面の流れ（表を見ない決まり。ステージ制 6節）：どの島も、1面めの下ごしらえは1まで、5・9面めは0、8・10面めは、ほかのどの面よりも多い。ドパモードは全部0', () => {
  for (const { key, normal, dopa } of config.islands) {
    const setups = normal.map((row) => row.setups);
    assert.ok(setups[0][1] <= 1, `${key} の1面め`);
    for (const stage of [5, 9]) assert.deepEqual(setups[stage - 1], [0, 0], `${key} の${stage}面め`);
    const most = Math.max(...setups.filter((_, i) => ![8, 10].includes(i + 1)).map(([, high]) => high));
    for (const stage of [8, 10]) assert.ok(setups[stage - 1][0] > most, `${key} の${stage}面め`);
    for (const row of dopa) assert.deepEqual(row.setups, [0, 0], `${key} のドパモード`);
    for (const row of [...normal, ...dopa]) {
      for (const [name, range] of Object.entries(row).filter(([, v]) => Array.isArray(v))) assert.ok(range.length === 2 && range[0] <= range[1], `${key} ${name} ${range}`);
    }
  }
});

test('面の表の読み方：まとめた面を1面ずつに広げる。行・列・目印の抜けや重なり、書きまちがいは、例外', () => {
  const row = (stage, setups, ice) => `| ${stage} | 5×6・3 | ${setups} | ${ice} | 役目は読まない |`;
  const good = ['<!-- stage-table: ice -->', '| 面 | 大きさ・色 | `setups` | `ice` | 役目 |', '| --- | --- | --- | --- | --- |', row('1〜4', '[1, 2]', '[0, 1]'), row('5・9', '[0, 0]', '[2, 2]'), row('6〜8', '[3, 3]', '[2, 3]'), '| 10 | 6×8・4 | [4, 5] | [3, 6] | 山場 |', row('ドパモード 1〜10', '[0, 0]', '[1, 1]')];
  const { ice } = parseTables(['前の文', ...good, '', '| ほかの表 |'].join('\n'));
  assert.deepEqual([ice.normal.length, ice.dopa.length], [10, 10]);
  assert.deepEqual([ice.normal[3], ice.normal[8], ice.normal[9]], [
    { w: 5, h: 6, colors: 3, setups: [1, 2], ice: [0, 1] }, { w: 5, h: 6, colors: 3, setups: [0, 0], ice: [2, 2] }, { w: 6, h: 8, colors: 4, setups: [4, 5], ice: [3, 6] },
  ]);
  const without = (i) => good.filter((_, k) => k !== i);
  const swap = (i, from, to) => good.map((line, k) => (k === i ? line.replace(from, to) : line));
  assert.deepEqual(parseTables(without(0).join('\n')), {});
  for (const [lines, why] of [
    [without(4), /normal の 5面めの行がない/], [without(7), /dopa の 1面めの行がない/], [swap(5, '6〜8', '6〜9'), /normal の 9面めが2度ある/], [swap(6, '| 10 |', '| 10・11 |'), /より先がある/],
    [swap(3, '[1, 2]', '1〜2'), /幅の書き方/], [swap(3, '[1, 2]', '[2, 1]'), /少ないほうが多い/], [swap(3, '5×6・3', '5x6・3'), /「大きさ・色」/], [swap(3, '1〜4', '1-4'), /「面」/],
    [swap(3, ' 役目は読まない |', ''), /列の数/], [swap(1, '`setups`', 'setups'), /`setups` の列がない/], [[good[0], '', ...good.slice(1)], /すぐ下に表がない/], [[...good, '', ...good], /目印が2つ/],
  ]) assert.throws(() => parseTables(lines.join('\n')), why);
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

test('企画書7節「かけらと模型」：模型は8つで、順・要るかけら・完成すると、が表と同じ', () => {
  assert.deepEqual(config.models.map((m) => [m.label, m.need, m.unlock]), [
    ['いえ', 300, null],
    ['きょうりゅう', 600, { choice: 'bomb' }],
    ['ロケット', 1000, null],
    ['おしろ', 1500, { choice: 'rocket' }],
    ['くじら', 2200, null],
    ['ロボット', 3000, { count: 2 }],
    ['きかんしゃ', 3600, null],
    ['かんらんしゃ', 4200, null],
  ]);
  assert.equal(new Set(config.models.map((m) => m.key)).size, 8);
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
