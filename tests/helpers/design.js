'use strict';
// 企画書（docs/game-design.md）の文と表から、試遊のたびに変わりうる数を読む道具。config からは読まない。
// 企画書と config が食い違えば、使っているテストが落ちる（tests/flow/spec.test.js も、自分で同じ行を読む）。
// 数を変えるときに直すのは、企画書と config だけ（tests/engine/ は直さない。H-016）

const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('./engine.js');

const DESIGN = fs.readFileSync(path.join(ROOT, 'docs', 'game-design.md'), 'utf8');

function read(pattern, what) {
  const found = DESIGN.match(pattern);
  if (!found) throw new Error('企画書の「' + what + '」が読めない');
  return found;
}

// 6節「持ち手数」の倍率。{ text: '1.55', num: 155, den: 100 }
function movesRate() {
  const [, whole, frac = ''] = read(/面の始めの手数 ＝ その盤の最短手数 × (\d+)(?:\.(\d+))?（切り上げ/, '面の始めの手数 ＝ その盤の最短手数 × 倍率（切り上げ…');
  return { text: frac ? `${whole}.${frac}` : whole, num: Number(whole + frac), den: 10 ** frac.length };
}

// 5節「評価」の表。上から順に [{ label, normal, dopa, multiplier }]。
// normal・dopa は割合の下限（%）。割合の条件でないところは null
function grades() {
  const [, body] = read(/\n\| 評価 \|.*\n\|[- |]+\|\n((?:\|.*\n)+)/, '5節の評価の表');
  const percentOf = (text) => {
    const found = text.match(/(\d+)%/);
    return found ? Number(found[1]) : null;
  };
  return body.trim().split('\n').map((line) => {
    const [label, normal, dopa, times] = line.split('|').slice(1, -1).map((cell) => cell.trim());
    return { label, normal: percentOf(normal), dopa: percentOf(dopa), multiplier: Number(times.replace('×', '')) };
  });
}

const RATE = movesRate();
// 面の始めの手数。切り上げは整数で数える（小数のまま掛けると、ちょうどの数をわずかに超えて1手増える）
const startMovesOf = (par) => Math.floor((par * RATE.num + RATE.den - 1) / RATE.den);

module.exports = { RATE, GRADES: grades(), startMovesOf };
