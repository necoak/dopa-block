'use strict';
// にじの盤の材料（tests/helpers/pool-rainbow.js）と、それを作る道具（tools/boards.mjs の --rainbow）のテスト（docs/api.md 11.10節、docs/backlog.md T-514）。
// 形・もとの盤・数・始めのにじは、材料の全部を毎回確かめる。解けるか・上限に着かないか・1枚だけで遊んだ割合は時間がかかるので、ここでは組ごとに1盤だけ。
// 全部は node tools/boards.mjs --check --rainbow が確かめる。期待値の数は docs/api.md 11.10節の表から写したもので、道具からは読まない。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { loadEngine, loadPoolEngine, loadRainbowEngine, ROOT, RAINBOW_FILE } = require('../helpers/engine.js');
const { freeze, plain } = require('../helpers/boards.js');
const { startMovesOf } = require('../helpers/design.js');

const Dopa = loadRainbowEngine();
const B = Dopa.board;
const boards = freeze(plain(Dopa.boards));
const pool = freeze(plain(loadPoolEngine().boards));
const game = freeze(plain(loadEngine().boards));
const ALL = ['normal', 'dopa'].flatMap((kind) => boards[kind].map((b) => [kind, b]));
const tool = import('../../tools/boards.mjs');

// docs/api.md 11.10節の、島3の表：[面, 種別, 横, 縦, 色, 下ごしらえ, にじ, かべ]
const STAGES = [
  ['1', 'normal', 5, 6, 3, [1, 1], [1, 2], [0, 0]],
  ['2', 'normal', 5, 6, 4, [1, 2], [1, 2], [0, 0]],
  ['3', 'normal', 6, 7, 3, [2, 3], [1, 2], [0, 0]],
  ['4', 'normal', 6, 7, 4, [2, 3], [1, 2], [0, 0]],
  ['5', 'normal', 5, 6, 3, [0, 0], [2, 3], [0, 0]],
  ['6', 'normal', 6, 7, 4, [3, 3], [2, 3], [2, 4]],
  ['7', 'normal', 6, 7, 3, [3, 3], [2, 3], [2, 4]],
  ['8', 'normal', 6, 7, 4, [4, 4], [2, 3], [3, 5]],
  ['9', 'normal', 5, 6, 3, [0, 0], [2, 3], [0, 0]],
  ['10', 'normal', 6, 8, 4, [4, 5], [2, 3], [3, 6]],
  ['ド1・2', 'dopa', 5, 6, 3, [0, 0], [1, 2], [0, 0]],
  ['ド3〜10', 'dopa', 5, 6, 3, [0, 0], [2, 3], [0, 2]],
];
const within = (n, [low, high]) => n >= low && n <= high;
const isRainbow = ([color]) => color === 'rainbow';
const wallsOf = (b) => b.walls || [];
const openOf = (b) => b.blocks.flatMap((_, id) => (B.reach(B.fromData(b), id).some((p) => p.exit) ? [id] : []));
// 始めのにじ：1面め（ドパモードは1・2面めの材料）は、すぐ出せるものが1個以上、ほかは、すぐ出せないものが1個以上
const isFirst = (name) => name === '1' || name === 'ド1・2';
const firstRight = (name, b) => {
  const open = openOf(b);
  return b.blocks.some((v, id) => isRainbow(v) && open.includes(id) === isFirst(name));
};
const fits = ([name, kind, w, h, colors, setups, rainbow, walls], [k, b]) =>
  k === kind && b.w === w && b.h === h && b.exits.length === colors && within(b.setups, setups) && within(b.blocks.filter(isRainbow).length, rainbow) && within(wallsOf(b).length, walls) && firstRight(name, b);
const stagesOf = new Map(ALL.map((row) => [row[1], STAGES.filter((stage) => fits(stage, row))]));
const boardsFor = (stage) => ALL.filter(([, b]) => stagesOf.get(b).includes(stage)).map(([, b]) => b);

// もとの盤の探し方。道具の basesOf とは別に数える：出口が同じで、ブロックが全部入っている材料の盤。にじは、場所と大きさだけをくらべる
const key = (list) => list.map((v) => v.join()).sort();
const baseIds = (kind, b) =>
  pool[kind]
    .filter((d) => d.w === b.w && d.h === b.h && key(d.exits).join('|') === key(b.exits).join('|'))
    .filter((d) => b.blocks.every((v) => d.blocks.some((u) => (isRainbow(v) ? u.slice(1).join() === v.slice(1).join() : u.join() === v.join()))))
    .map((d) => d.id);

test('にじの盤の形：id は n501〜・d501〜 で続き番号。形が正しく、にじがあり、par はブロックの数 ＋ 下ごしらえ（ドパモードは null）。どれも、面のどれかに置ける', () => {
  for (const kind of ['normal', 'dopa']) {
    assert.deepEqual(boards[kind].map((b) => b.id), boards[kind].map((_, i) => kind[0] + (501 + i)));
  }
  for (const [kind, b] of ALL) {
    assert.deepEqual(Object.keys(b), ['id', 'w', 'h', 'setups', 'par', 'exits', 'blocks', ...(b.walls ? ['walls'] : [])], b.id);
    assert.deepEqual(plain(B.problems(b)), [], b.id);
    assert.equal(b.par, kind === 'normal' ? b.blocks.length + b.setups : null, b.id);
    if (b.walls) assert.ok(b.walls.length > 0, `${b.id}：かべがなければ、項目を付けない`);
    assert.deepEqual(wallsOf(b), [...wallsOf(b)].sort((p, q) => p[1] - q[1] || p[0] - q[0]), `${b.id}：かべは上から下、左から右の順`);
    assert.ok(stagesOf.get(b).length > 0, `${b.id}：置ける面がない`);
    for (const [color] of b.exits) assert.ok(b.blocks.some((v) => v[0] === color), `${b.id}：${color} が、にじでなく残っていない`);
    assert.ok(openOf(b).length >= (kind === 'normal' ? 2 : 4), `${b.id}：始めに出せる数`);
    assert.ok(b.blocks.filter(([, , , w, h]) => w * h === 1).length <= b.blocks.length * 0.4, `${b.id}：1×1 の割合`);
    if (kind === 'dopa') assert.ok(b.blocks.length >= 12, b.id);
  }
});

// 島 count 個までの面の盤と、そのもとの盤
const usedIds = (kind, count) => game.islands.slice(0, count).flatMap((island) => island[kind]).flatMap((id) => baseIds(kind, game[kind].find((d) => d.id === id)));

test('もとの盤：材料の300の中のちょうど1つに決まり、島1の20盤でも、島2の盤のもとの盤でもない。はずしたブロックは0〜2個', async () => {
  const { basesOf } = await tool;
  for (const kind of ['normal', 'dopa']) assert.equal(new Set(usedIds(kind, 2)).size, 20, '島1の10盤と、島2のもとの盤10');
  for (const [kind, b] of ALL) {
    const ids = baseIds(kind, b);
    assert.equal(ids.length, 1, `${b.id}：${ids}`);
    assert.ok(!usedIds(kind, 2).includes(ids[0]), `${b.id}：もとの盤 ${ids[0]} は、島1か島2で使っている`);
    assert.ok(pool[kind].find((d) => d.id === ids[0]).blocks.length - b.blocks.length <= 2, b.id);
    assert.deepEqual(basesOf(pool, kind, b), ids);
  }
});

test('選べる数：もとの盤が1つも重ならないように、20面を埋められる。どの面も、もとの盤を5つ以上から選べる', () => {
  const places = STAGES.slice(0, 10).concat([1, 2].map(() => STAGES[10]), [3, 4, 5, 6, 7, 8, 9, 10].map(() => STAGES[11]));
  const choices = places.map((stage) => [...new Set(boardsFor(stage).flatMap((b) => baseIds(stage[1], b)))]);
  choices.forEach((ids, i) => assert.ok(ids.length >= 5, `${places[i][0]}面：もとの盤 ${ids.length}`));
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

test('同じ盤（反転・色の入れ替え）が、1組もない', async () => {
  const { lookOf } = await tool;
  assert.equal(new Set(ALL.map(([, b]) => lookOf(b))).size, ALL.length);
});

test('通常の盤（面ごとに1盤）：始めに下ごしらえを済ませると「さいこー！」', async () => {
  const { findFrontSetups } = await tool;
  for (const stage of STAGES.filter(([, kind]) => kind === 'normal')) {
    const b = boardsFor(stage)[0];
    const id = 'n999';
    const E = loadEngine();
    E.boards.normal.push({ ...b, id });
    E.boards.islands[0].normal[0] = id;
    let state = E.engine.create({ mode: 'normal' });
    for (const { id: block, to } of findFrontSetups(Dopa, B.fromData(b), b.setups).moves) state = E.engine.apply(state, { type: 'move', id: block, to }).state;
    assert.deepEqual([state.phase, E.engine.view(state).clear.grade], ['clear', 'best'], b.id);
  }
});

test('1枚だけで遊んだ割合（1・6面めの1盤ずつ）：手数のない回で、始めの手数のうちに消し切ったシードの割合と同じ。上限には着かず、測ったあとの島の決まりと規則は元のまま', async () => {
  const { checkRainbow } = await tool;
  const { reach } = Dopa.board;
  for (const stage of [STAGES[0], STAGES[5]]) {
    const b = boardsFor(stage)[0];
    const board = B.fromData(b);
    const { problems, base, solo, openRainbows } = checkRainbow(Dopa, 'normal', b);
    assert.deepEqual([problems, base], [[], baseIds('normal', b)[0]], b.id);
    assert.equal(openRainbows, openOf(b).filter((id) => isRainbow(b.blocks[id])).length);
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

test('もとの色にもどしたときの下ごしらえ：もとの盤の色で作り直した盤を解いた数と同じ。同じ数で解けなければ needed', async () => {
  const { checkRainbow, findSetups } = await tool;
  const seen = new Set();
  // 解くのが速い、下ごしらえ0と1の盤で
  for (const [kind, b] of ALL.filter(([, d]) => d.setups < 2 && d.h === 6)) {
    if (kind === 'normal' && b.setups > 0 && seen.has('normal 1')) continue; // 1枚だけで遊ばせるので時間がかかる。1盤だけ
    const base = pool[kind].find((d) => d.id === baseIds(kind, b)[0]);
    const blocks = b.blocks.map((v) => base.blocks.find((u) => u.slice(1).join() === v.slice(1).join()));
    const found = findSetups(Dopa, B.fromData({ ...b, blocks }), { max: b.setups });
    const { plain: setups, needed } = checkRainbow(Dopa, kind, b);
    assert.deepEqual([setups, needed], [found && found.setups, found === null], b.id);
    seen.add(`${kind} ${b.setups}`).add(needed);
  }
  assert.ok(seen.has(true) && seen.has(false) && seen.has('normal 1'), [...seen].join('、'));
});

test('だめなにじの盤は、不合格になる：もとの盤にないブロック・3個はずした・島1と島2の盤から作った・にじの数や始めのにじが合わない', async () => {
  const { checkRainbow } = await tool;
  const has = (data, why, kind = 'normal') => {
    const { problems } = checkRainbow(Dopa, kind, data);
    assert.ok(problems.some((p) => why.test(p)), `${why} が ${problems}`);
  };
  const b = boardsFor(STAGES[0])[0];
  const at = b.blocks.findIndex((v) => !isRainbow(v));
  const recolor = b.exits.find(([color]) => color !== b.blocks[at][0])[0];
  has({ ...b, blocks: b.blocks.map((v, i) => (i === at ? [recolor, ...v.slice(1)] : v)) }, /もとの盤が 0つ/);
  const base = pool.normal.find((d) => d.id === baseIds('normal', b)[0]);
  has({ ...b, blocks: base.blocks }, /にじ 0個の面がない/);
  has({ ...b, blocks: base.blocks.slice(3) }, /もとの盤が 0つ/);
  has({ ...b, blocks: base.blocks.map((v, i) => (i < 4 ? ['rainbow', ...v.slice(1)] : v)) }, /にじ 4個の面がない/);
  // もとの盤：島1の1面めと、島2の1面めのもとの盤（ブロック1個をにじに替えただけ）
  const rainbowFirst = (id) => {
    const d = pool.normal.find((v) => v.id === id);
    return { ...d, blocks: d.blocks.map((v, i) => (i === 0 ? ['rainbow', ...v.slice(1)] : v)) };
  };
  has(rainbowFirst('n004'), /もとの盤 n004 は、島1か島2で使っている/);
  const [second] = baseIds('normal', game.normal.find((d) => d.id === game.islands[1].normal[0]));
  has(rainbowFirst(second), new RegExp(`もとの盤 ${second} は、島1か島2で使っている`));
  // 始めにすぐ出せるにじしかない盤は、1面めのほか（5・9面め）には置けない
  const calm = pool.normal.find((d) => d.setups === 0 && !usedIds('normal', 2).includes(d.id));
  const open = openOf(calm).slice(0, 2);
  has({ ...calm, blocks: calm.blocks.map((v, i) => (open.includes(i) ? ['rainbow', ...v.slice(1)] : v)) }, /始めのにじが、置ける組の決まりに合わない/);
});

// ---- 作る道具 ----

test('--make --rainbow：分け方・並べる数・回す順がちがっても同じファイルになる。足りないのは、回していない分だけ', async () => {
  const { searchPart, mergeParts, rainbowStages } = await tool;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dopa-rainbow-test-'));
  // 本物の組を、回数だけ減らして使う（下ごしらえ0・1と、ドパモード）
  const sets = [...rainbowStages('normal'), ...rainbowStages('dopa')].filter((s) => ['にじ1', 'にじ5', 'にじド3'].includes(s.name)).map((s) => ({ ...s, tries: 60, count: 4 }));
  assert.equal(sets.length, 3);
  const run = (folder, set, part, of, workers) => searchPart({ set, seed: 1, part, of, work: path.join(root, folder), workers });
  const merged = (folder) => mergeParts(Dopa, { sets, seed: 1, work: path.join(root, folder) });
  try {
    for (const set of sets) await run('a', set, 1, 1, 1);
    for (const set of sets) for (const part of [3, 1]) await run('b', set, part, 3, 3);
    assert.ok(merged('b').short.some((why) => /にじ1：20〜59 番めの盤をまだ回していない/.test(why)), merged('b').short.join());
    for (const set of sets) await run('b', set, 2, 3, 3);
    const a = merged('a');
    assert.deepEqual(a.short, []);
    assert.equal(merged('b').source, a.source);
    assert.deepEqual([a.boards.normal.length, a.boards.dopa.length], [8, 4]);
    assert.deepEqual([a.boards.normal[0].id, a.boards.dopa[0].id], ['n501', 'd501']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('pool-rainbow.js は、道具が書き出した形のまま。--use は、にじの盤も材料から探して、にじとかべごと写す', async () => {
  const { allMaterials, packBoard, useBoards } = await tool;
  const text = fs.readFileSync(RAINBOW_FILE, 'utf8');
  for (const [, b] of ALL) assert.ok(text.includes(`    '${packBoard(b)}',\n`), b.id);
  assert.match(text, /--make --rainbow --seed 1 が書き出したもの/);
  const walled = boards.normal.find((b) => b.walls);
  const { boards: used, source } = useBoards(allMaterials(), [{ normal: ['n004', 'n301', walled.id], dopa: ['d501'] }]);
  assert.deepEqual(plain([used.normal[0], used.normal[2], used.dopa[0]]), plain([pool.normal[0], walled, boards.dopa[0]]));
  assert.ok(source.includes(packBoard(walled)) && source.includes(packBoard(boards.dopa[0])));
});

test('使い方の間違いは終了コード2：にじの組の名前は --rainbow のときだけ。--pool・--walls・--rainbow は、いっしょに使えない', () => {
  for (const args of [['--make', '--only', 'にじ1'], ['--make', '--walls', '--only', 'にじ1'], ['--make', '--rainbow', '--only', 'かべ1'], ['--check', '--pool', '--rainbow'], ['--check', '--walls', '--rainbow'], ['--rainbow'], ['--merge', '--rainbow']]) {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'boards.mjs'), ...args], { encoding: 'utf8' });
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /使い方/);
  }
});
