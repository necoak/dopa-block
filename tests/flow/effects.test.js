// 画面全体の演出と評価の札の「上限」。出どころは docs/backlog.md「M2 の直し」T-208 の2・T-209 の3・5・6・10 と
// docs/decisions.md D-041(10)・D-044。画面の自己テストは、粒の上限を src/ui/timing.js の数そのものと比べるので、
// その数を大きくしても落ちない。ここでは、決まりの数を直に書いて src/ui/timing.js と突き合わせる。
// 実際に画面がこの数のとおりに動くかは、画面の自己テスト（tools/shot.mjs）が見る。
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadTiming() {
  const context = { matchMedia: () => ({ matches: false }) };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../src/ui/timing.js'), 'utf8'), context);
  return context.Dopa.ui;
}
const ui = loadTiming();
const normal = ui.timing(true);
const show = normal.show;
const GRADES = ['best', 'great', 'close', 'good', 'plain'];

test('演出：粒は同時に120個まで、画面全体の光は1秒に2回まで・濃さ0.35まで', () => {
  assert.ok(show.most <= 120, `粒の上限 ${show.most}`);
  assert.ok(show.lightMost <= 2, `1秒の光の回数 ${show.lightMost}`);
  assert.ok(show.light <= 0.35, `光の濃さ ${show.light}`);
  assert.ok(show.dusk <= 0.35, `ためのふちの濃さ ${show.dusk}`);
});

test('演出：遊んでいるあいだ、盤に重なる大きな字は1回0.4秒まで・濃さ0.6まで', () => {
  for (const [name, ms, ink] of [['山と節目', show.yell, show.ink], ['あいだ', show.yellLight, show.inkLight]]) {
    assert.ok(ms <= 400, `${name}の長さ ${ms}ms`);
    assert.ok(ink <= 0.6, `${name}の濃さ ${ink}`);
  }
});

test('面の終わり：言葉まで0.5秒以内、出そろうまで1.2秒以内、そのあと0.8〜1.7秒で次の面', () => {
  for (const grade of GRADES) {
    const lead = normal.cardLead[grade];
    assert.ok(normal.clearWait + lead <= 500, `${grade}：札の言葉まで ${normal.clearWait + lead}ms`);
    assert.ok(lead + normal.cardOpen <= 1200, `${grade}：出そろうまで ${lead + normal.cardOpen}ms`);
    assert.ok(normal.cardShow[grade] >= 800 && normal.cardShow[grade] <= 1700, `${grade}：見せる長さ ${normal.cardShow[grade]}ms`);
  }
});

test('演出：動きを減らす設定では、画面全体の演出の数がない（何も出さない）', () => {
  ui.motionOverride = 'reduce';
  assert.equal(ui.timing().show, null);
  ui.motionOverride = null;
});
