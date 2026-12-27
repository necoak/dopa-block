'use strict';
// 材料の盤の全部（持ち主：qa）。tests/helpers/ の pool.js・pool-<仕掛け>.js を、あるだけ読む。
// 材料の種類（かべ・にじ・このあとの仕掛け）が増えても、ここと、ここを使うテストは直さない。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { engineFiles, ROOT } = require('../helpers/engine.js');

const HELPERS = path.join(ROOT, 'tests', 'helpers');
const FILES = fs.readdirSync(HELPERS).filter((f) => /^pool(-[a-z]+)?\.js$/.test(f)).sort();

function boardsOf(file) {
  const sandbox = { console };
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);
  for (const at of [...engineFiles(), path.join(HELPERS, file)]) vm.runInContext(fs.readFileSync(at, 'utf8'), context, { filename: path.relative(ROOT, at) });
  return structuredClone(sandbox.Dopa.boards);
}

// { files: [名前], base: pool.js の盤（300）, all: { normal, dopa }（全部の材料） }
function loadMaterial() {
  const pools = FILES.map((file) => ({ file, boards: boardsOf(file) }));
  const base = pools.find((p) => p.file === 'pool.js').boards;
  const all = { normal: pools.flatMap((p) => p.boards.normal), dopa: pools.flatMap((p) => p.boards.dopa) };
  return { files: FILES, base, all };
}

module.exports = { loadMaterial };
