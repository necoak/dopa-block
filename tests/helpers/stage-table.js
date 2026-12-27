'use strict';
// docs/api.md の「面の表」（目印 <!-- stage-table: 島の key --> のすぐ下の表。11.1・11.10・11.11節）を読む道具。config からは読まない。
// 表は、人が決めたこと。config.islands は、道具・エンジン・画面が読むもの。2つが食い違えば config.test.js が落ちる（どちらも、写しではない）

const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('./engine.js');

const MODES = ['normal', 'dopa'];
const STAGES = 10; // どちらのモードも、1〜10面めがちょうど1度ずつ出る

const cellsOf = (line) => line.split('|').slice(1, -1).map((cell) => cell.trim());

// 1列め：`1`・`5・9`・`3〜10`。`ドパモード` で始まれば、ドパモードの面。{ mode, stages }
function stagesOf(cell, fail) {
  const [, dopa, list, first, last] = cell.match(/^(ドパモード )?(?:(\d+(?:・\d+)*)|(\d+)〜(\d+))$/) || fail(`「面」の書き方が正しくない：${cell}`);
  const stages = list ? list.split('・').map(Number) : Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => Number(first) + i);
  return { mode: dopa ? 'dopa' : 'normal', stages };
}

function rangeOf(cell, fail) {
  const [, low, high] = cell.match(/^\[(\d+), (\d+)\]$/) || fail(`幅の書き方が正しくない：${cell}`);
  if (Number(low) > Number(high)) fail(`幅の、少ないほうが多い：${cell}`);
  return [Number(low), Number(high)];
}

// 表1つ（lines の1行めが見出し、2行めが区切り）。{ normal: [10面], dopa: [10面] }。
// 1面は { w, h, colors, setups: [少ない, 多い], … }。見出しが ` で囲まれた列は、その名前の項目。ほかの列（役目）は読まない
function parse(lines, fail) {
  const head = cellsOf(lines[0]);
  if (head[0] !== '面' || head[1] !== '大きさ・色') fail('始めの2列が「面」「大きさ・色」でない');
  const names = head.map((cell) => (cell.match(/^`(\w+)`$/) || [])[1]);
  if (!names.includes('setups')) fail('`setups` の列がない');
  const out = { normal: [], dopa: [] };
  for (const line of lines.slice(2)) {
    const cells = cellsOf(line);
    if (cells.length !== head.length) fail(`列の数が見出しとちがう：${line}`);
    const { mode, stages } = stagesOf(cells[0], fail);
    const [, w, h, colors] = cells[1].match(/^(\d+)×(\d+)・(\d+)$/) || fail(`「大きさ・色」の書き方が正しくない：${cells[1]}`);
    for (const stage of stages) {
      if (out[mode][stage - 1]) fail(`${mode} の ${stage}面めが2度ある`);
      out[mode][stage - 1] = { w: Number(w), h: Number(h), colors: Number(colors) };
      names.forEach((name, i) => name && (out[mode][stage - 1][name] = rangeOf(cells[i], fail)));
    }
  }
  for (const mode of MODES) {
    for (let stage = 1; stage <= STAGES; stage += 1) if (!out[mode][stage - 1]) fail(`${mode} の ${stage}面めの行がない`);
    if (out[mode].length !== STAGES) fail(`${mode} に ${STAGES}面めより先がある`);
  }
  return out;
}

// 文書 text の、全部の面の表。{ 島の key: { normal, dopa } }。読めなければ例外
function parseTables(text) {
  const lines = text.split('\n');
  const out = {};
  lines.forEach((line, i) => {
    const [, key] = line.match(/^<!-- stage-table: (\S+) -->$/) || [];
    if (!key) return;
    const fail = (why) => {
      throw new Error(`面の表（${key}）：${why}`);
    };
    if (out[key]) fail('目印が2つある');
    let end = i + 1;
    while ((lines[end] || '').startsWith('|')) end += 1;
    if (end < i + 4) fail('目印のすぐ下に表がない');
    out[key] = parse(lines.slice(i + 1, end), fail);
  });
  return out;
}

const stageTables = () => parseTables(fs.readFileSync(path.join(ROOT, 'docs', 'api.md'), 'utf8'));

module.exports = { parseTables, stageTables };
