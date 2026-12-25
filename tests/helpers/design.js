'use strict';
// 企画書（docs/game-design.md）の文から、試遊のたびに変わりうる数を読む道具。config からは読まない。
// 企画書と config が食い違えば、使っているテストが落ちる（tests/flow/spec.test.js も、自分で同じ行を読む）。

const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('./engine.js');

// 6節「持ち手数」の倍率。{ text: '1.1', num: 11, den: 10 }。
// 倍率を変えるときに直すのは、企画書6節の式と config の movesRate だけ（tests/engine/ は直さない。H-016）
function movesRate() {
  const text = fs.readFileSync(path.join(ROOT, 'docs', 'game-design.md'), 'utf8');
  const found = text.match(/始めの持ち手数 ＝ 8面の最短手数の合計 × (\d+)(?:\.(\d+))?（切り上げ/);
  if (!found) throw new Error('企画書6節の「始めの持ち手数 ＝ 8面の最短手数の合計 × 倍率（切り上げ…」の行が読めない');
  const [, whole, frac = ''] = found;
  return { text: frac ? `${whole}.${frac}` : whole, num: Number(whole + frac), den: 10 ** frac.length };
}

const RATE = movesRate();
// 始めの持ち手数。切り上げは整数で数える（小数のまま掛けると 40×1.1 が 44 をわずかに超えて、1手増える）
const startMovesOf = (par) => Math.floor((par * RATE.num + RATE.den - 1) / RATE.den);

module.exports = { RATE, startMovesOf };
