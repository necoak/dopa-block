'use strict';
// 島2からの盤の材料（tests/helpers/pool-<島の key>.js）を、道具（tools/boards.mjs）とは別に数える小道具。
// 面の条件は config.islands から読む（その数が、決めたこと（docs/api.md の表）と同じかは config.test.js が見る）。

const { loadEngine, loadPoolEngine, loadMadeEngine } = require('./engine.js');
const { freeze, plain } = require('./boards.js');

const KINDS = ['normal', 'dopa'];
const isRainbow = ([color]) => color === 'rainbow';
const wallsOf = (b) => b.walls || [];

// 仕掛けの数え方。名前は config.islands の行の項目と同じ。新しい仕掛けは、ここに1つ足す（足し忘れると facesOf が例外を出す）
const COUNT = {
  walls: (b) => wallsOf(b).length,
  rainbow: (b) => b.blocks.filter(isRainbow).length,
};

const within = (n, [low, high]) => n >= low && n <= high;

// 島 island の面の全部（20）。{ kind, stage, name, w, h, colors, setups, ranges }
const facesOf = (island) =>
  KINDS.flatMap((kind) =>
    island[kind].map(({ w, h, colors, setups, ...ranges }, i) => {
      for (const name of Object.keys(ranges)) if (!COUNT[name]) throw new Error(`tests/helpers/made.js の COUNT に、${name} の数え方がない`);
      return { kind, stage: i + 1, name: `${kind} ${i + 1}面め`, w, h, colors, setups, ranges };
    }),
  );

// 盤 b（種別 kind）を、面 face に置けるか。面の行に項目のない仕掛けは、0個
const fits = (face, kind, b) =>
  face.kind === kind && b.w === face.w && b.h === face.h && b.exits.length === face.colors && within(b.setups, face.setups) &&
  Object.entries(COUNT).every(([name, count]) => within(count(b), face.ranges[name] || [0, 0]));

// もとの盤の id の全部。道具の basesOf とは別に数える：出口が同じで、ブロックが全部入っている材料の盤。にじは、場所と大きさだけをくらべる
const sorted = (list) => list.map((v) => v.join()).sort().join('|');
const baseIds = (pool, kind, b) =>
  pool[kind]
    .filter((d) => d.w === b.w && d.h === b.h && sorted(d.exits) === sorted(b.exits))
    .filter((d) => b.blocks.every((v) => d.blocks.some((u) => (isRainbow(v) ? u.slice(1).join() === v.slice(1).join() : u.join() === v.join()))))
    .map((d) => d.id);

// 選べるものの一覧 choices（1つが1面）から、同じものを2度使わずに、全部の面を埋められるか。埋められない面の番号（0から）か、-1
function firstUnfilled(choices) {
  const taken = new Map();
  // うまらなければ、前の面を別のものへずらす
  const place = (i, seen) =>
    choices[i].some((id) => {
      if (seen.has(id)) return false;
      seen.add(id);
      if (taken.has(id) && !place(taken.get(id), seen)) return false;
      taken.set(id, i);
      return true;
    });
  return choices.findIndex((_, i) => !place(i, new Set()));
}

// 島 key の材料の、テストで使うものの一式
function loadMade(key) {
  const Dopa = loadMadeEngine(key);
  const B = Dopa.board;
  const boards = freeze(plain(Dopa.boards));
  const pool = freeze(plain(loadPoolEngine().boards));
  const { config, boards: usual } = loadEngine();
  const game = freeze(plain(usual));
  const at = config.islands.findIndex((island) => island.key === key); // 何番めの島か（0から）
  const all = KINDS.flatMap((kind) => boards[kind].map((b) => [kind, b]));
  const faces = facesOf(plain(config.islands[at]));
  return {
    key, at, Dopa, boards, pool, game, all, faces,
    face: (kind, stage) => faces.find((f) => f.kind === kind && f.stage === stage),
    boardsFor: (face) => all.filter(([kind, b]) => fits(face, kind, b)).map(([, b]) => b),
    baseIds: (kind, b) => baseIds(pool, kind, b),
    // 始めにすぐ出せるブロックの id
    openOf: (b) => b.blocks.flatMap((_, id) => (B.reach(B.fromData(b), id).some((p) => p.exit) ? [id] : [])),
    // 始めの count 個の島の盤の、もとの盤（島1の盤は、それ自身）
    usedIds: (kind, count) => game.islands.slice(0, count).flatMap((island) => island[kind]).flatMap((id) => baseIds(pool, kind, game[kind].find((d) => d.id === id))),
  };
}

module.exports = { KINDS, COUNT, isRainbow, wallsOf, fits, firstUnfilled, loadMade };
