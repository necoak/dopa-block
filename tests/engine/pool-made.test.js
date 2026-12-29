'use strict';
// 島2からの盤の材料（tests/helpers/pool-<島の key>.js）と、それを作る道具（tools/boards.mjs の --<種類>）のテスト（docs/api.md 11.9〜11.11節）。
// 道具の MADE にある全部の種類を、同じ確かめで回す（種類を足せば、ここは書き足さなくても、その材料もかかる）。
// 仕掛けごとの分は pool-wall.test.js・pool-rainbow.test.js。
// 形・もとの盤・数は、材料の全部を毎回確かめる。解けるか・上限に着かないか・1枚だけで遊んだ割合は時間がかかるので、ここでは面ごとに1盤だけ。
// 全部は node tools/boards.mjs --check --<種類> が確かめる。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { loadConfig, loadEngine, madeFile, ROOT } = require('../helpers/engine.js');
const { plain } = require('../helpers/boards.js');
const { startMovesOf } = require('../helpers/design.js');
const { KINDS, isRainbow, wallsOf, fits, firstUnfilled, loadMade } = require('../helpers/made.js');

const tool = import('../../tools/boards.mjs');
const kinds = tool.then(({ MADE }) => Object.entries(MADE).map(([name, item]) => ({ name, ...item, ...loadMade(item.island) })));
// 種類ごとに1つのテスト
const each = (title, run) =>
  test(title, async (t) => {
    for (const made of await kinds) await t.test(`--${made.name}`, () => run(made));
  });

test('盤の種類：島2から先は、1つの島に1つ。材料のファイル（pool-*.js）も、種類と同じだけ。id は、ほかの種類・材料の300盤・テスト用（900〜999）と重ならない', async () => {
  const list = await kinds;
  const islands = loadConfig().islands.map((island) => island.key);
  assert.deepEqual(list.map((made) => made.island).sort(), islands.slice(1).sort());
  const files = fs.readdirSync(path.join(ROOT, 'tests', 'helpers')).filter((name) => /^pool-.+\.js$/.test(name));
  assert.deepEqual(files.sort(), list.map((made) => path.basename(madeFile(made.island))).sort());
  for (const kind of KINDS) {
    const ids = [...list[0].pool[kind], ...list.flatMap((made) => made.boards[kind])].map((b) => b.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.deepEqual(ids.filter((id) => /^.9\d\d$/.test(id)), []);
  }
});

each('組の行：どちらのモードも、1〜10面めをちょうど1度ずつ受け持つ。数は、受け持つ面の config.islands の行の幅を合わせたもの', ({ sets, faces }) => {
  for (const kind of KINDS) {
    const stages = sets.filter((s) => s.kind === kind).flatMap((s) => s.stages);
    assert.deepEqual(stages.sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], kind);
  }
  for (const set of sets) {
    const mine = faces.filter((f) => f.kind === set.kind && set.stages.includes(f.stage));
    for (const f of mine) assert.deepEqual([set.w, set.h, set.colors], [f.w, f.h, f.colors], `${set.name} ${f.name}`);
    for (const name of ['setups', ...Object.keys(mine[0].ranges)]) {
      const ranges = mine.map((f) => (name === 'setups' ? f.setups : f.ranges[name]));
      assert.deepEqual(set[name], [Math.min(...ranges.map(([low]) => low)), Math.max(...ranges.map(([, high]) => high))], `${set.name} ${name}`);
    }
  }
});

each('盤の形：id は種類の始まりから続き番号。形が正しく、par はブロックの数 ＋ 下ごしらえ（ドパモードは null）。どれも、面のどれかに置ける', ({ firstId, boards, all, faces, Dopa, openOf }) => {
  for (const kind of KINDS) {
    assert.ok(boards[kind].length > 0, kind);
    assert.deepEqual(boards[kind].map((b) => b.id), boards[kind].map((_, i) => kind[0] + (firstId + i)));
  }
  for (const [kind, b] of all) {
    assert.deepEqual(Object.keys(b), ['id', 'w', 'h', 'setups', 'par', 'exits', 'blocks', ...(b.walls ? ['walls'] : [])], b.id);
    assert.deepEqual(plain(Dopa.board.problems(b)), [], b.id);
    assert.equal(b.par, kind === 'normal' ? b.blocks.length + b.setups : null, b.id);
    if (b.walls) assert.ok(b.walls.length > 0, `${b.id}：かべがなければ、項目を付けない`);
    assert.deepEqual(wallsOf(b), [...wallsOf(b)].sort((p, q) => p[1] - q[1] || p[0] - q[0]), `${b.id}：かべは上から下、左から右の順`);
    assert.ok(faces.some((face) => fits(face, kind, b)), `${b.id}：置ける面がない`);
    for (const [color] of b.exits) assert.ok(b.blocks.some((v) => v[0] === color), `${b.id}：${color} が、にじでなく残っていない`);
    assert.ok(openOf(b).length >= (kind === 'normal' ? 2 : 4), `${b.id}：始めに出せる数`);
    assert.ok(b.blocks.filter(([, , , w, h]) => w * h === 1).length <= b.blocks.length * 0.4, `${b.id}：1×1 の割合`);
    if (kind === 'dopa') assert.ok(b.blocks.length >= 12, b.id);
  }
});

each('もとの盤：材料の300の中のちょうど1つに決まり、前の島の盤でも、そのもとの盤でもない。はずしたブロックは0〜2個', async ({ at, all, pool, baseIds, usedIds }) => {
  const { basesOf } = await tool;
  const used = {};
  for (const kind of KINDS) {
    used[kind] = new Set(usedIds(kind, at));
    assert.equal(used[kind].size, 10 * at, '前の島の、もとの盤（1つの島に10）');
  }
  for (const [kind, b] of all) {
    const ids = baseIds(kind, b);
    assert.equal(ids.length, 1, `${b.id}：${ids}`);
    assert.ok(!used[kind].has(ids[0]), `${b.id}：もとの盤 ${ids[0]} は、前の島で使っている`);
    assert.ok(pool[kind].find((d) => d.id === ids[0]).blocks.length - b.blocks.length <= 2, b.id);
    assert.deepEqual(basesOf(pool, kind, b), ids);
  }
});

each('選べる数：もとの盤が1つも重ならないように、20面を埋められる。どの面も、もとの盤を3つ以上から選べる', ({ faces, boardsFor, baseIds }) => {
  const choices = faces.map((face) => [...new Set(boardsFor(face).flatMap((b) => baseIds(face.kind, b)))]);
  choices.forEach((ids, i) => assert.ok(ids.length >= 3, `${faces[i].name}：もとの盤 ${ids.length}`));
  const missing = firstUnfilled(choices);
  assert.equal(missing, -1, missing < 0 ? '' : `${faces[missing].name}に置く盤がない`);
});

each('同じ盤（反転・色の入れ替え）が、1組もない。仕掛けのない材料の盤とも重ならない', async ({ all, pool }) => {
  const { lookOf } = await tool;
  const looks = [...all.map(([, b]) => b), ...pool.normal, ...pool.dopa].map(lookOf);
  assert.equal(new Set(looks).size, looks.length);
});

each('通常の盤（面ごとに1盤）：始めに下ごしらえを済ませると「さいこー！」', async ({ faces, boardsFor, Dopa }) => {
  const { findFrontSetups } = await tool;
  for (const face of faces.filter(({ kind }) => kind === 'normal')) {
    const [b] = boardsFor(face);
    const id = 'n999';
    const E = loadEngine();
    E.boards.normal.push({ ...b, id });
    E.boards.islands[0].normal[0] = id;
    let state = E.engine.create({ mode: 'normal' });
    for (const { id: block, to } of findFrontSetups(Dopa, Dopa.board.fromData(b), b.setups).moves) state = E.engine.apply(state, { type: 'move', id: block, to }).state;
    assert.deepEqual([state.phase, E.engine.view(state).clear.grade], ['clear', 'best'], b.id);
  }
});

each('1枚だけで遊んだ割合（1・6面めの1盤ずつ）：手数のない回で、始めの手数のうちに消し切ったシードの割合と同じ。上限には着かず、測ったあとの島の決まりと規則は元のまま', async ({ name, mix, face, boardsFor, baseIds, openOf, boards, Dopa }) => {
  const { checkMade } = await tool;
  const { reach } = Dopa.board;
  for (const stage of [1, 6]) {
    const [b] = boardsFor(face('normal', stage));
    const board = Dopa.board.fromData(b);
    const { problems, base, solo, openRainbows } = checkMade(Dopa, name, 'normal', b);
    assert.deepEqual([problems, base], [[], baseIds('normal', b)[0]], b.id);
    if (mix.includes('rainbow')) assert.equal(openRainbows, openOf(b).filter((id) => isRainbow(b.blocks[id])).length);
    for (const player of ['greedy', 'ahead']) {
      const plays = Array.from({ length: 80 }, (_, k) => Dopa.sim.playBoard({ board, player, seed: k + 1 }));
      assert.ok(plays.every((p) => p.cleared), `${b.id}：置き直しの上限に着く`);
      assert.equal(solo[player].clear, plays.filter((p) => p.moves <= startMovesOf(b.par)).length / 80, `${b.id} ${player}`);
    }
  }
  assert.equal(Dopa.board.reach, reach);
  assert.deepEqual(plain(Dopa.boards), boards);
  assert.deepEqual(plain(Dopa.config), plain(loadEngine().config));
});

each('だめな盤は、不合格になる：もとの盤にないブロック・3個はずした・前の島の盤から作った', async ({ name, at, boards, pool, baseIds, usedIds, Dopa }) => {
  const { checkMade } = await tool;
  const has = (data, why) => {
    const { problems } = checkMade(Dopa, name, 'normal', data);
    assert.ok(problems.some((p) => why.test(p)), `${why} が ${problems}`);
  };
  const [b] = boards.normal;
  const first = b.blocks.findIndex((v) => !isRainbow(v));
  const recolor = b.exits.find(([color]) => color !== b.blocks[first][0])[0];
  has({ ...b, blocks: b.blocks.map((v, i) => (i === first ? [recolor, ...v.slice(1)] : v)) }, /もとの盤が 0つ/);
  has({ ...b, blocks: pool.normal.find((d) => d.id === baseIds('normal', b)[0]).blocks.slice(3) }, /もとの盤が 0つ/);
  // 前の島の、どの島の盤（1面め）のもとの盤も
  for (let k = 0; k < at; k += 1) {
    const id = usedIds('normal', k + 1)[10 * k];
    has(pool.normal.find((d) => d.id === id), new RegExp(`もとの盤 ${id} は、島${k + 1}で使っている`));
  }
});

// ---- 作る道具 ----

// 下の小さい盤探しで選ばれる数 [通常, ドパモード]。書いていない種類は、1つでも選ばれればよい
const DRAWN = { walls: [7, 4], rainbow: [8, 4] };

each('--make --<種類>：分け方・並べる数・回す順がちがっても同じファイルになる。足りないのは、回していない分だけ', async ({ name, sets: all, firstId, Dopa }) => {
  const { searchPart, mergeParts } = await tool;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dopa-made-test-'));
  // 本物の組を、回数だけ減らして使う（通常の1面めと5面め、ドパモードの10面め）
  const sets = [['normal', 1], ['normal', 5], ['dopa', 10]].map(([kind, stage]) => ({ ...all.find((s) => s.kind === kind && s.stages.includes(stage)), tries: 60, count: 4 }));
  const run = (folder, set, part, of, workers) => searchPart({ set, seed: 1, part, of, work: path.join(root, folder), workers });
  const merged = (folder) => mergeParts(Dopa, { sets, seed: 1, work: path.join(root, folder) });
  try {
    for (const set of sets) await run('a', set, 1, 1, 1);
    for (const set of sets) for (const part of [3, 1]) await run('b', set, part, 3, 3);
    assert.ok(merged('b').short.some((why) => why === `${sets[0].name}：20〜59 番めの盤をまだ回していない`), merged('b').short.join());
    for (const set of sets) await run('b', set, 2, 3, 3);
    const a = merged('a');
    assert.deepEqual(a.short, []);
    assert.equal(merged('b').source, a.source);
    const found = [a.boards.normal.length, a.boards.dopa.length];
    if (DRAWN[name]) assert.deepEqual(found, DRAWN[name]);
    assert.ok(found[0] + found[1] > 0);
    for (const kind of KINDS) if (a.boards[kind].length) assert.equal(a.boards[kind][0].id, kind[0] + firstId);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

each('材料のファイルは、道具が書き出した形のまま。--use は、この種類の盤も材料から探して、仕掛けごと写す', async ({ name, island, all, pool, boards, game }) => {
  const { allMaterials, packBoard, useBoards } = await tool;
  const text = fs.readFileSync(madeFile(island), 'utf8');
  for (const [, b] of all) assert.ok(text.includes(`    '${packBoard(b)}',\n`), b.id);
  assert.ok(text.includes(`--make --${name} --seed 1 が書き出したもの（確かめるのは --check --${name}）`));
  const walled = boards.normal.find((b) => b.walls) || boards.normal[0]; // かべのある盤（なければ、始めの盤）
  const other = game.normal.find((b) => b.id === game.islands[1].normal[0]); // ほかの材料（島2の盤）
  const ids = [...new Set(['n004', other.id, boards.normal[0].id, walled.id])];
  const { boards: used, source } = useBoards(allMaterials(), [{ normal: ids, dopa: [boards.dopa[0].id] }]);
  assert.deepEqual(plain(used.dopa), [boards.dopa[0]]);
  assert.deepEqual(plain(used.normal).map((b) => b.id), [...ids].sort());
  for (const b of [pool.normal[0], other, boards.normal[0], walled]) assert.deepEqual(plain(used.normal.find((d) => d.id === b.id)), b);
  for (const b of [boards.normal[0], walled, boards.dopa[0]]) assert.ok(source.includes(packBoard(b)), b.id);
  assert.ok(source.includes(path.basename(madeFile(island))), 'どの材料から写したかを、先頭に書く');
});

test('使い方の間違いは終了コード2：組の名前は、その種類を付けたときだけ。--pool と種類、2つの種類は、いっしょに使えない', async () => {
  const wrong = [];
  for (const { name, sets } of await kinds) {
    const flag = `--${name}`;
    wrong.push(['--make', '--only', sets[0].name], ['--make', flag, '--only', '通常1'], ['--check', '--pool', flag], [flag], ['--merge', flag]);
    for (const other of await kinds) if (other.name !== name) wrong.push(['--make', `--${other.name}`, '--only', sets[0].name], ['--check', flag, `--${other.name}`]);
  }
  for (const args of wrong) {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'boards.mjs'), ...args], { encoding: 'utf8' });
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /使い方/);
  }
});
