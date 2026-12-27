'use strict';
// かべの盤の材料（tests/helpers/pool-wall.js）と、それを作る道具（tools/boards.mjs の --walls）のテスト（docs/api.md 11.9節、docs/backlog.md T-507 の回9a）。
// 形・もとの盤・数は、材料の全部を毎回確かめる。解けるか・上限に着かないか・1枚だけで遊んだ割合は時間がかかるので、ここでは組ごとに1盤だけ。
// 全部は node tools/boards.mjs --check --walls が確かめる。期待値の数は docs/api.md 11.1節の表から写したもので、道具からは読まない。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { loadEngine, loadPoolEngine, loadWallEngine, ROOT, WALL_FILE } = require('../helpers/engine.js');
const { freeze, plain } = require('../helpers/boards.js');
const { startMovesOf } = require('../helpers/design.js');

const Dopa = loadWallEngine();
const B = Dopa.board;
const boards = freeze(plain(Dopa.boards));
const pool = freeze(plain(loadPoolEngine().boards));
const ALL = ['normal', 'dopa'].flatMap((kind) => boards[kind].map((b) => [kind, b]));
const tool = import('../../tools/boards.mjs');

// docs/api.md 11.1節の、島2の表：[面, 種別, 横, 縦, 色, 下ごしらえ, かべ]
const STAGES = [
  ['1', 'normal', 5, 6, 3, [1, 1], [2, 2]],
  ['2', 'normal', 5, 6, 4, [2, 2], [2, 3]],
  ['3', 'normal', 6, 7, 3, [2, 3], [3, 4]],
  ['4', 'normal', 6, 7, 4, [2, 3], [3, 4]],
  ['5', 'normal', 5, 6, 3, [0, 0], [2, 4]],
  ['6', 'normal', 6, 7, 4, [3, 3], [3, 5]],
  ['7', 'normal', 6, 7, 3, [3, 3], [3, 5]],
  ['8', 'normal', 6, 7, 4, [4, 4], [3, 6]],
  ['9', 'normal', 5, 6, 3, [0, 0], [2, 4]],
  ['10', 'normal', 6, 8, 4, [4, 5], [4, 6]],
  ['ド1・2', 'dopa', 5, 6, 3, [0, 0], [1, 2]],
  ['ド3〜10', 'dopa', 5, 6, 3, [0, 0], [2, 4]],
];
const within = (n, [low, high]) => n >= low && n <= high;
const fits = ([, kind, w, h, colors, setups, walls], [k, b]) =>
  k === kind && b.w === w && b.h === h && b.exits.length === colors && within(b.setups, setups) && within(b.walls.length, walls);
const boardsFor = (stage) => ALL.filter((row) => fits(stage, row)).map(([, b]) => b);

// もとの盤の探し方。道具の basesOf とは別に数える：出口が同じで、ブロックが全部入っている材料の盤
const key = (list) => list.map((v) => v.join()).sort();
const baseIds = (kind, b) =>
  pool[kind].filter((d) => d.w === b.w && d.h === b.h && key(d.exits).join('|') === key(b.exits).join('|') && key(b.blocks).every((v) => key(d.blocks).includes(v))).map((d) => d.id);

test('かべの盤の形：id は n301〜・d301〜 で続き番号。形が正しく、かべがあり、par はブロックの数 ＋ 下ごしらえ（ドパモードは null）。どれも、面のどれかに置ける', () => {
  for (const kind of ['normal', 'dopa']) {
    assert.deepEqual(boards[kind].map((b) => b.id), boards[kind].map((_, i) => kind[0] + (301 + i)));
  }
  for (const [kind, b] of ALL) {
    assert.deepEqual(Object.keys(b), ['id', 'w', 'h', 'setups', 'par', 'exits', 'blocks', 'walls'], b.id);
    assert.deepEqual(plain(B.problems(b)), [], b.id);
    assert.equal(b.par, kind === 'normal' ? b.blocks.length + b.setups : null, b.id);
    assert.deepEqual(b.walls, [...b.walls].sort((p, q) => p[1] - q[1] || p[0] - q[0]), `${b.id}：かべは上から下、左から右の順`);
    assert.ok(STAGES.some((stage) => fits(stage, [kind, b])), `${b.id}：置ける面がない`);
    const open = b.blocks.filter((_, id) => B.reach(B.fromData(b), id).some((p) => p.exit)).length;
    assert.ok(open >= (kind === 'normal' ? 2 : 4), `${b.id}：始めに出せる数`);
    assert.ok(b.blocks.filter(([, , , w, h]) => w * h === 1).length <= b.blocks.length * 0.4, `${b.id}：1×1 の割合`);
    if (kind === 'dopa') assert.ok(b.blocks.length >= 12, b.id);
  }
});

test('もとの盤：材料の300の中のちょうど1つに決まり、島1の20盤ではない。はずしたブロックは0〜2個', async () => {
  const { basesOf } = await tool;
  for (const [kind, b] of ALL) {
    const ids = baseIds(kind, b);
    assert.equal(ids.length, 1, `${b.id}：${ids}`);
    assert.ok(!pool.islands[0][kind].includes(ids[0]), `${b.id}：もとの盤 ${ids[0]} は島1の盤`);
    assert.ok(pool[kind].find((d) => d.id === ids[0]).blocks.length - b.blocks.length <= 2, b.id);
    assert.deepEqual(basesOf(pool, kind, b), ids);
  }
});

test('選べる数：もとの盤が1つも重ならないように、20面を埋められる。どの面も、もとの盤を3つ以上から選べる', () => {
  const places = STAGES.slice(0, 10).concat([1, 2].map(() => STAGES[10]), [3, 4, 5, 6, 7, 8, 9, 10].map(() => STAGES[11]));
  const choices = places.map((stage) => [...new Set(boardsFor(stage).flatMap((b) => baseIds(stage[1], b)))]);
  choices.forEach((ids, i) => assert.ok(ids.length >= 3, `${places[i][0]}面：もとの盤 ${ids.length}`));
  // 面ともとの盤を1つずつ組にする（うまらなければ、前の面を別の盤へずらす）
  const taken = new Map();
  const place = (i, seen) =>
    choices[i].some((id) => {
      if (seen.has(id)) return false;
      seen.add(id);
      if (taken.has(id) && !place(taken.get(id), seen)) return false;
      taken.set(id, i);
      return true;
    });
  places.forEach((stage, i) => assert.ok(place(i, new Set()), `${stage[0]}面に置く盤がない`));
});

test('同じ盤（反転・色の入れ替え）が、1組もない。かべのない材料の盤とも重ならない', async () => {
  const { lookOf } = await tool;
  const looks = [...ALL.map(([, b]) => b), ...pool.normal, ...pool.dopa].map(lookOf);
  assert.equal(new Set(looks).size, looks.length);
});

test('通常の盤（面ごとに1盤）：始めに下ごしらえを済ませると「さいこー！」', async () => {
  const { findFrontSetups } = await tool;
  for (const stage of STAGES.filter(([, kind]) => kind === 'normal')) {
    const b = boardsFor(stage)[0];
    const board = B.fromData(b);
    const id = 'n999';
    const E = loadEngine();
    E.boards.normal.push({ ...b, id });
    E.boards.islands[0].normal[0] = id;
    let state = E.engine.create({ mode: 'normal' });
    for (const { id: block, to } of findFrontSetups(Dopa, board, b.setups).moves) state = E.engine.apply(state, { type: 'move', id: block, to }).state;
    assert.deepEqual([state.phase, E.engine.view(state).clear.grade], ['clear', 'best'], b.id);
  }
});

test('1枚だけで遊んだ割合（1・6面めの1盤ずつ）：手数のない回で、始めの手数のうちに消し切ったシードの割合と同じ。上限には着かず、測ったあとの島の決まりは元のまま', async () => {
  const { checkWalls } = await tool;
  for (const stage of [STAGES[0], STAGES[5]]) {
    const b = boardsFor(stage)[0];
    const board = B.fromData(b);
    const { problems, base, solo } = checkWalls(Dopa, 'normal', b);
    assert.deepEqual([problems, base], [[], baseIds('normal', b)[0]], b.id);
    for (const player of ['greedy', 'ahead']) {
      const plays = Array.from({ length: 80 }, (_, k) => Dopa.sim.playBoard({ board, player, seed: k + 1 }));
      assert.ok(plays.every((p) => p.cleared), `${b.id}：置き直しの上限に着く`);
      assert.equal(solo[player].clear, plays.filter((p) => p.moves <= startMovesOf(b.par)).length / 80, `${b.id} ${player}`);
    }
  }
  assert.equal(Dopa.config.islands.length, loadEngine().config.islands.length, '測ったあと、島の決まりは元のまま');
  assert.deepEqual(plain(Dopa.boards), boards);
  assert.deepEqual(plain(Dopa.config.runs), plain(loadEngine().config.runs));
});

test('だめなかべの盤は、不合格になる：もとの盤にないブロック・3個はずした・島1の盤から作った・かべの数が合わない', async () => {
  const { checkWalls } = await tool;
  const [b] = boards.normal;
  const has = (data, why, kind = 'normal') => assert.ok(checkWalls(Dopa, kind, data).problems.some((p) => why.test(p)), `${why} が ${checkWalls(Dopa, kind, data).problems}`);
  const recolor = b.exits.find(([color]) => color !== b.blocks[0][0])[0];
  has({ ...b, blocks: [[recolor, ...b.blocks[0].slice(1)], ...b.blocks.slice(1)] }, /もとの盤が 0つ/);
  has({ ...b, blocks: pool.normal.find((d) => d.id === baseIds('normal', b)[0]).blocks.slice(3) }, /もとの盤が 0つ/);
  has({ ...b, walls: [] }, /かべ 0個の面がない/);
  const first = pool.normal.find((d) => d.id === 'n004'); // 島1の1面め
  has({ ...first, walls: [] }, /もとの盤 n004 は、島1で使っている/);
  has({ ...boards.dopa[0], blocks: boards.dopa[0].blocks.slice(0, 11) }, /ブロックが 11個/, 'dopa');
});

// ---- 作る道具 ----

test('--make --walls：分け方・並べる数・回す順がちがっても同じファイルになる。足りないのは、回していない分だけ', async () => {
  const { searchPart, mergeParts, wallStages } = await tool;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dopa-walls-test-'));
  // 本物の組を、回数だけ減らして使う（下ごしらえ0・1と、ドパモード）
  const sets = [...wallStages('normal'), ...wallStages('dopa')].filter((s) => ['かべ1', 'かべ5', 'かべド'].includes(s.name)).map((s) => ({ ...s, tries: 60, count: 4 }));
  const run = (folder, set, part, of, workers) => searchPart({ set, seed: 1, part, of, work: path.join(root, folder), workers });
  const merged = (folder) => mergeParts(Dopa, { sets, seed: 1, work: path.join(root, folder) });
  try {
    for (const set of sets) await run('a', set, 1, 1, 1);
    for (const set of sets) for (const part of [3, 1]) await run('b', set, part, 3, 3);
    assert.ok(merged('b').short.some((why) => /かべ1：20〜59 番めの盤をまだ回していない/.test(why)), merged('b').short.join());
    for (const set of sets) await run('b', set, 2, 3, 3);
    const a = merged('a');
    assert.deepEqual(a.short, []);
    assert.equal(merged('b').source, a.source);
    assert.ok(a.boards.normal.length >= 5 && a.boards.dopa.length === 4, JSON.stringify([a.boards.normal.length, a.boards.dopa.length]));
    assert.deepEqual([a.boards.normal[0].id, a.boards.dopa[0].id], ['n301', 'd301']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('pool-wall.js は、道具が書き出した形のまま。--use は、かべの盤も材料から探して、かべごと写す', async () => {
  const { allMaterials, packBoard, useBoards } = await tool;
  const text = fs.readFileSync(WALL_FILE, 'utf8');
  for (const [, b] of ALL) assert.ok(text.includes(`    '${packBoard(b)}',\n`), b.id);
  assert.match(text, /--make --walls --seed 1 が書き出したもの/);
  const { boards: used, source } = useBoards(allMaterials(), [{ normal: ['n004', 'n301'], dopa: ['d301'] }]);
  assert.deepEqual(plain(used.normal), plain([pool.normal[0], boards.normal[0]]));
  assert.ok(source.includes(packBoard(boards.normal[0])) && source.includes(packBoard(boards.dopa[0])));
});

test('使い方の間違いは終了コード2：かべの組の名前は --walls のときだけ。--pool と --walls は、いっしょに使えない', () => {
  for (const args of [['--make', '--only', 'かべ1'], ['--make', '--walls', '--only', '通常1'], ['--check', '--pool', '--walls'], ['--walls'], ['--merge', '--walls']]) {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'boards.mjs'), ...args], { encoding: 'utf8' });
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /使い方/);
  }
});
