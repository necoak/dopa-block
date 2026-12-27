'use strict';
// エンジンのファイルを、ビルドと同じ順（src/engine/order.json）で読み込む道具。
// エンジンはモジュールではなく globalThis.Dopa に登録する普通のスクリプトなので、
// vm で1つのコンテキストに同じ順に読み込む（docs/dev-plan.md 8節）。

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const ENGINE_DIR = path.join(ROOT, 'src', 'engine');
const POOL_FILE = path.join(__dirname, 'pool.js');
// 島2からの盤の材料のファイル。key は島の名前（config.islands の key）
const madeFile = (key) => path.join(__dirname, 'pool-' + key + '.js');

function engineFiles() {
  const order = JSON.parse(fs.readFileSync(path.join(ENGINE_DIR, 'order.json'), 'utf8'));
  return order.map((name) => path.join(ENGINE_DIR, name));
}

// files を、1つの新しい世界に順に読み込む。more は、その世界に足すもの（画面のファイルを読むときの localStorage など）
function run(files, more) {
  const sandbox = { console, ...more };
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);
  for (const file of files) {
    const code = fs.readFileSync(file, 'utf8');
    vm.runInContext(code, context, { filename: path.relative(ROOT, file) });
  }
  if (!sandbox.Dopa) throw new Error('エンジンを読み込んでも globalThis.Dopa がありません');
  return sandbox.Dopa;
}

// エンジンを読み込んで globalThis.Dopa を返す。呼ぶたびに新しいコンテキストを作る
const loadEngine = () => run(engineFiles());

// 材料の盤（300。tools/boards.mjs の先頭）を入れた、島1だけの世界のエンジン。盤をたくさん使うテストと、盤の道具が使う。
// 島1の割り当てはゲームと同じ。島が増えても、ここの盤と島は変わらない（docs/api.md 11.9節。全部の島を見るのは loadEngine）。
// 材料の盤で遊ぶには、create の from.boards に id を書く
function loadPoolEngine() {
  const { islands } = loadEngine().boards;
  const Dopa = run(engineFiles().concat(POOL_FILE));
  Dopa.boards.islands = islands.slice(0, 1);
  Dopa.config.islands = Dopa.config.islands.slice(0, 1);
  return Dopa;
}

// 島 key の盤の材料（pool-<key>.js）だけを入れたエンジン。盤を選ぶ道具と、その材料のテストが使う。島の割り当てはゲームと同じ
function loadMadeEngine(key) {
  const { islands } = loadEngine().boards;
  const Dopa = run(engineFiles().concat(madeFile(key)));
  Dopa.boards.islands = islands;
  return Dopa;
}
const loadWallEngine = () => loadMadeEngine('wall');
const loadRainbowEngine = () => loadMadeEngine('rainbow');

// config だけを、このテストの世界（realm）の素のオブジェクトとして返す。
// vm の中で作られた配列は別の realm の Array なので、そのまま assert.deepStrictEqual に
// かけるとプロトタイプ違いで落ちる。structuredClone でこちら側に写して使う。
function loadConfig() {
  return structuredClone(loadEngine().config);
}

module.exports = { run, loadEngine, loadPoolEngine, loadMadeEngine, loadWallEngine, loadRainbowEngine, loadConfig, engineFiles, ROOT, ENGINE_DIR, POOL_FILE, madeFile };
