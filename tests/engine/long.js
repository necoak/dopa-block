'use strict';
// 時間のかかるエンジンのテスト。ふだんの `node --test tests/` には入らない（tests/index.js は *.test.js だけを拾う）。
//
//   node --test tests/engine/long.js    これだけを回す（約5分）
//
// 盤の道具（tools/boards.mjs）の「盤探し」（docs/api.md 9.5節）と、クリア不能の判定（Dopa.judge。3.3節）の答え合わせ。
// 盤・道具・規則・判定を変えたときに回す。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { loadEngine, loadPoolEngine } = require('../helpers/engine.js');
const { plain, randomData } = require('../helpers/boards.js');
const { clearable, scene, crumble, KITS } = require('../helpers/brute.js');
const { solidData, solidWild, wildBoard, partsOf, hasFarTwins } = require('../helpers/walls.js');
const { isRainbow, paint, paintData, wildStart, rainbowScene, hasSameSize } = require('../helpers/rainbow.js');

const Dopa = loadPoolEngine(); // 材料の盤（通常200・ドパモード100）で確かめる
const tool = import('../../tools/boards.mjs');

test('盤探し：分け方・並べる数・回す順がちがっても、途中で止めて続けても、同じファイルになる。回していない分があれば足りないと言う', async () => {
  const { searchPart, mergeParts } = await tool;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dopa-boards-test-'));
  const base = { fill: [0.75, 0.9], tries: 3000, minBlocks: 12 };
  const sets = [
    { name: 'テスト通常', key: 'tn', kind: 'normal', w: 5, h: 6, colors: 3, setups: [1, 1], keep: ['n004'], count: 4, ...base, minFlow: 0.4 },
    { name: 'テストドパ', key: 'td', kind: 'dopa', w: 5, h: 6, colors: 3, setups: [0, 0], keep: ['d006'], count: 3, ...base, tries: 6000, minFlow: 0.8 },
  ];
  const run = (folder, set, part, of, workers) => searchPart({ set, seed: 1, part, of, work: path.join(root, folder), workers });
  const merged = (folder) => mergeParts(Dopa, { sets, seed: 1, work: path.join(root, folder) });
  try {
    for (const set of sets) await run('a', set, 1, 1, 1);
    // b：3つに分けて、うしろから。まん中を残して止めると、足りないと言う
    for (const set of sets) for (const part of [3, 1]) await run('b', set, part, 3, 2);
    assert.ok(merged('b').short.some((why) => /テスト通常：1000〜2999 番めの盤をまだ回していない/.test(why)));
    const file = path.join(root, 'b', 'tn-1-3.json');
    const before = fs.statSync(file).mtimeMs;
    for (const set of sets) for (const part of [1, 2, 3]) await run('b', set, part, 3, 2);
    assert.equal(fs.statSync(file).mtimeMs, before, 'もう書いてある分は、回し直さない');

    const a = merged('a');
    assert.deepEqual(a.short, []);
    assert.equal(merged('b').source, a.source);
    assert.deepEqual([a.boards.normal, a.boards.dopa].map((list) => list.map((b) => b.id)), [['n004', 'n007', 'n008', 'n009'], ['d006', 'd009', 'd010']]);
    // 書き出したものを読み込むと、選んだ盤がそのまま入っている
    const sandbox = { Dopa: { config: Dopa.config } };
    vm.runInNewContext(a.source, sandbox);
    assert.deepEqual(plain(sandbox.Dopa.boards), plain(a.boards));
    // ちがうシードで探した候補は混ぜない
    assert.ok(mergeParts(Dopa, { sets, seed: 2, work: path.join(root, 'a') }).short.length > 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ---- クリア不能の判定（docs/backlog.md T-306 の条件1・2・6） ----

test('判定：200盤を、ちょうど足りる手数で解き方どおりに指すと、1度も over にならずに消し切れる。決まりの手数なら、警告も1度も出ない', async () => {
  const { findSetups, findFrontSetups } = await tool;
  const E = Dopa.engine;
  for (const d of Dopa.boards.normal) {
    const board = Dopa.board.fromData(d);
    const best = findSetups(Dopa, board, { max: d.setups });
    const front = findFrontSetups(Dopa, board, d.setups) || best;
    for (const [moves, from] of [[best.moves, { movesLeft: d.par, items: {} }], [front.moves, { items: {} }], [best.moves, {}]]) {
      let state = E.create({ from: { boards: [d.id], ...from } });
      const seen = [];
      for (const { id, to } of moves) {
        const r = E.apply(state, { type: 'move', id, to });
        state = r.state;
        for (const { type } of r.events) seen.push(type);
        assert.notEqual(state.phase, 'over', d.id);
      }
      assert.equal(state.phase, 'clear', d.id);
      if (!from.movesLeft) assert.ok(!seen.includes('movesLow'), d.id);
    }
  }
});

test('判定：下ごしらえの数は、上限を外せば findSetups といつも同じ（200盤と、途中の場面1,000以上）', async () => {
  const { findSetups } = await tool;
  const other = loadPoolEngine();
  other.config.judge.boards = Infinity;
  const setupsOf = (board) => other.judge.need(board) - board.blocks.length;
  const rng = Dopa.rng.create('judge-setups');
  const seen = {};
  let scenes = 0;
  for (const d of Dopa.boards.normal) {
    let board = Dopa.board.fromData(d);
    assert.equal(setupsOf(board), d.setups, d.id);
    for (let k = 0; k < 5; k += 1) {
      // でたらめに2手動かす（出ることも、置くこともある）
      for (let i = 0; i < 2 && board.blocks.length > 1; i += 1) {
        const { id } = rng.pick(board.blocks);
        board = Dopa.board.move(board, id, rng.pick(Dopa.board.reach(board, id))).board || board;
      }
      const setups = setupsOf(board);
      // findSetups は「その数でちょうど解け、少なくては解けない」ことを、自分で数える
      const found = findSetups(Dopa, board, { max: setups });
      assert.equal(found && found.setups, setups, d.id + JSON.stringify(plain(board.blocks)));
      seen[setups] = (seen[setups] || 0) + 1;
      scenes += 1;
    }
  }
  assert.ok(scenes >= 1000 && [0, 1, 2, 3, 4].every((k) => seen[k] >= 20), JSON.stringify(seen));
});

test('判定：規則だけの総当たりと3,000場面でくらべる。アイテム0〜2個で本当に届く場面を、1つも false と言わない', () => {
  const rng = Dopa.rng.create('judge-long');
  const seen = { yes: 0, no: 0, said: 0, skipped: 0 };
  while (seen.yes + seen.no < 3000) {
    const { board, moves, items } = scene(Dopa, rng);
    const truth = clearable(Dopa, board, moves, items, 300);
    if (truth === null) {
      seen.skipped += 1;
      continue;
    }
    const said = Dopa.judge.canClear(board, moves, items);
    assert.notEqual(said, !truth, JSON.stringify([truth, moves, items, plain(board)]));
    if (moves === 0) assert.equal(Dopa.judge.helps(board, items).length === 0, said === false);
    seen[truth ? 'yes' : 'no'] += 1;
    if (said === false) seen.said += 1;
  }
  assert.ok(seen.yes >= 1000 && seen.no >= 300 && seen.said >= seen.no * 0.9, JSON.stringify(seen));
});

// ---- かべのある盤（docs/api.md 11.3節、docs/backlog.md T-506 の条件2・4） ----

// アイテムなしで解けるかべの盤。材料の盤から作ったものと、しきりのある、でたらめな盤を半分ずつ
const solidBoard = (findSetups, rng, i) => (i % 2 ? solidWild(Dopa, findSetups, rng) : solidData(Dopa, findSetups, rng, Dopa.boards.normal).board);

test('かべ：規則だけの総当たりと、2通りの盤の3,000場面でくらべる。アイテム0〜2個で本当に届く場面を、1つも false と言わない', async () => {
  const { findSetups } = await tool;
  const rng = Dopa.rng.create('judge-walls-long');
  const none = () => ({ yes: 0, no: 0, said: 0, skipped: 0 });
  const seen = { solid: none(), wild: none(), split: none(), twins: none() };
  for (const kind of ['solid', 'wild']) {
    for (let i = 0; seen[kind].yes + seen[kind].no < 1500; i += 1) {
      const start = kind === 'solid' ? solidBoard(findSetups, rng, i) : wildBoard(Dopa, rng);
      for (let k = 0; k < 2; k += 1) {
        const items = { hammer: 0, bomb: 0, rocket: 0, ...rng.pick(KITS) };
        const moves = rng.int(4);
        const { board } = crumble(Dopa, rng, start, moves, items);
        assert.ok(board.walls.length > 0);
        const truth = clearable(Dopa, board, moves, items, 1000);
        const said = Dopa.judge.canClear(board, moves, items);
        if (truth !== null) assert.notEqual(said, !truth, JSON.stringify([truth, moves, items, plain(board)]));
        if (moves === 0) assert.equal(Dopa.judge.helps(board, items).length === 0, said === false);
        const groups = [kind].concat(partsOf(board) > 1 ? 'split' : [], hasFarTwins(Dopa, board) ? 'twins' : []);
        for (const name of groups) {
          seen[name][truth === null ? 'skipped' : truth ? 'yes' : 'no'] += 1;
          if (truth === false && said === false) seen[name].said += 1;
        }
      }
    }
  }
  const text = JSON.stringify(seen);
  console.log('かべの場面：' + text);
  const { solid, wild, split, twins } = seen;
  assert.ok(solid.said + wild.said >= (solid.no + wild.no) * 0.8 && solid.no + wild.no >= 400, text);
  for (const [group, least] of [[split, 500], [twins, 300]]) assert.ok(group.yes + group.no >= least && group.yes >= group.no, text);
});

test('かべ：でたらめに動かしたあとも、必ず解ける（120盤・1,200場面）。判定の下ごしらえの数は、上限を外せば findSetups といつも同じ', async () => {
  const { findSetups } = await tool;
  const other = loadPoolEngine();
  Object.assign(other.config.judge, { boards: Infinity, deep: Infinity });
  const rng = Dopa.rng.create('judge-walls-setups');
  const seen = {};
  let scenes = 0;
  let cut = 0;
  for (let i = 0; i < 120; i += 1) {
    const start = solidBoard(findSetups, rng, i);
    let board = start;
    for (let k = 0; k < 10; k += 1) {
      if (k === 5) board = start;
      // 前の半分は、置き直すだけ（ブロックが減らないまま、散らかっていく）。あとの半分は、出ることもある
      for (let j = 0; j < 2 && board.blocks.length > 1; j += 1) {
        const { id } = rng.pick(board.blocks);
        const spots = Dopa.board.reach(board, id).filter((p) => k >= 5 || !p.exit);
        if (spots.length) board = Dopa.board.move(board, id, rng.pick(spots)).board || board;
      }
      const found = findSetups(Dopa, board, { max: 48, limit: 30000 });
      if (!found) {
        // 探す上限で打ち切ったのか、本当に解けないのか。上限のない判定で、解けることまで確かめる
        assert.equal(other.judge.canClear(board, board.blocks.length + 12, { hammer: 0, bomb: 0, rocket: 0 }), true, JSON.stringify(plain(board)));
        cut += 1;
        continue;
      }
      scenes += 1;
      assert.equal(other.judge.need(board) - board.blocks.length, found.setups, JSON.stringify(plain(board)));
      seen[found.setups] = (seen[found.setups] || 0) + 1;
    }
  }
  console.log('かべの途中の場面：下ごしらえの数 ' + JSON.stringify(seen) + '、打ち切り ' + cut);
  assert.ok([0, 1, 2, 3, 4].every((n) => seen[n] >= 20), JSON.stringify(seen));
  assert.ok(scenes >= 1000 && cut <= 24, `数えた場面 ${scenes}、打ち切り ${cut}`);
});

// ---- にじのある盤（docs/api.md 11.10節、docs/backlog.md T-513 の条件2・3） ----

test('にじ：規則だけの総当たりと3,000場面でくらべる（半分は、かべもある）。アイテム0〜2個で本当に届く場面を、1つも false と言わない。届かない場面の8割以上に気づく', () => {
  const rng = Dopa.rng.create('judge-rainbow-long');
  const none = () => ({ yes: 0, no: 0, said: 0, skipped: 0 });
  const seen = { open: none(), wall: none(), noItem: none(), sameSize: none(), sameRed: none() };
  const shapes = {};
  for (const kind of ['open', 'wall']) {
    for (let i = 0; seen[kind].yes + seen[kind].no < 1500; i += 1) {
      // かべのない盤の半分は、材料の盤から。ほかは、でたらめな盤
      const start = kind === 'open' && i % 2 ? Dopa.board.fromData(rng.pick(Dopa.boards.normal)) : wildStart(Dopa, rng, kind === 'wall');
      const { board, moves, items } = rainbowScene(Dopa, rng, start);
      const rainbows = board.blocks.filter(isRainbow);
      assert.ok(rainbows.length >= 1 && rainbows.length <= 3 && Boolean(board.walls) === (kind === 'wall'));
      const truth = clearable(Dopa, board, moves, items, 1000);
      const said = Dopa.judge.canClear(board, moves, items);
      if (truth !== null) assert.notEqual(said, !truth, JSON.stringify([truth, moves, items, plain(board)]));
      if (moves === 0) assert.equal(Dopa.judge.helps(board, items).length === 0, said === false);
      const kit = items.hammer + items.bomb + items.rocket;
      const groups = [kind].concat(kit ? [] : 'noItem', hasSameSize(board) ? 'sameSize' : [], hasSameSize(board, 'red') ? 'sameRed' : []);
      for (const name of groups) {
        seen[name][truth === null ? 'skipped' : truth ? 'yes' : 'no'] += 1;
        if (truth === false && said === false) seen[name].said += 1;
      }
      if (truth !== null) for (const { w, h } of rainbows) shapes[w + '×' + h] = (shapes[w + '×' + h] || 0) + 1;
    }
  }
  const text = JSON.stringify({ ...seen, shapes });
  console.log('にじの場面：' + text);
  const { open, wall, sameSize, sameRed } = seen;
  for (const { no, said } of [open, wall]) assert.ok(no >= 150 && said >= no * 0.8, text);
  assert.ok(sameSize.yes + sameSize.no >= 500 && sameRed.yes + sameRed.no >= 200, text);
  assert.ok(Object.keys(shapes).length === 6 && Object.values(shapes).every((n) => n >= 100), text);
});

test('にじ：判定の下ごしらえの数は、上限を外せば findSetups といつも同じ（途中の場面600以上。半分は、かべもある）。でたらめに動かしたあとも、必ず解ける', async () => {
  const { findSetups } = await tool;
  const other = loadPoolEngine();
  Object.assign(other.config.judge, { boards: Infinity, deep: Infinity });
  const rng = Dopa.rng.create('judge-rainbow-setups');
  const seen = {};
  let scenes = 0;
  let cut = 0;
  for (let i = 0; i < 160; i += 1) {
    const source = i % 2 ? solidData(Dopa, findSetups, rng, Dopa.boards.normal).data : plain(rng.pick(Dopa.boards.normal));
    let board = Dopa.board.fromData(paintData(rng, source, 1 + rng.int(3)));
    for (let k = 0; k < 5; k += 1) {
      // 始めの3回は、置き直すだけ（散らかっていく）。あとは、出ることもある
      for (let j = 0; j < 2 && board.blocks.length > 1; j += 1) {
        const { id } = rng.pick(board.blocks);
        const spots = Dopa.board.reach(board, id).filter((p) => k >= 3 || !p.exit);
        if (spots.length) board = Dopa.board.move(board, id, rng.pick(spots)).board || board;
      }
      const found = findSetups(Dopa, board, { max: 48, limit: 30000 });
      if (!found) {
        assert.equal(other.judge.canClear(board, board.blocks.length + 12, { hammer: 0, bomb: 0, rocket: 0 }), true, JSON.stringify(plain(board)));
        cut += 1;
        continue;
      }
      if (board.blocks.some(isRainbow)) scenes += 1;
      assert.equal(other.judge.need(board) - board.blocks.length, found.setups, JSON.stringify(plain(board)));
      seen[found.setups] = (seen[found.setups] || 0) + 1;
    }
  }
  console.log('にじの途中の場面：下ごしらえの数 ' + JSON.stringify(seen) + '、にじのある場面 ' + scenes + '、打ち切り ' + cut);
  assert.ok(scenes >= 600 && cut <= 16 && [0, 1, 2, 3].every((n) => seen[n] >= 20), JSON.stringify({ scenes, cut, seen }));
});

test('にじ：出せるものは先に出してよい。アイテムなしで届く場面（規則だけの総当たり）で、出せるブロックのどれを出しても、まだ届く（300手以上）', () => {
  const rng = Dopa.rng.create('rainbow-out-first');
  const none = { hammer: 0, bomb: 0, rocket: 0 };
  const tried = { rainbow: 0, other: 0 };
  let setups = 0; // 置き直しも要る場面（余りの手がある）の手
  for (let i = 0; tried.rainbow + tried.other < 1200; i += 1) {
    // 半分は、かべのある盤にブロックが5個まで。半分は、置き直しの要る形が出やすい、つまった小さい盤
    const { board: wide } = rainbowScene(Dopa, rng, wildStart(Dopa, rng, true));
    const tight = Dopa.board.fromData(randomData(Dopa, rng, { w: 3 + rng.int(2), h: 4, colors: 2, fill: 0.95 }));
    const board = i % 2 ? { ...wide, blocks: wide.blocks.slice(0, 2 + rng.int(4)) } : paint(rng, tight, 1 + rng.int(2));
    // ちょうど足りる手数（多くても、ブロックの数 ＋ 2）
    let moves = board.blocks.length;
    while (moves <= board.blocks.length + 2 && clearable(Dopa, board, moves, none, 3000) === false) moves += 1;
    if (clearable(Dopa, board, moves, none, 3000) !== true) continue;
    for (const { id } of board.blocks) {
      const front = Dopa.board.reach(board, id).filter((p) => p.exit);
      if (!front.length) continue;
      const block = board.blocks.find((b) => b.id === id);
      const after = Dopa.board.move(board, id, rng.pick(front)).board;
      assert.equal(after.blocks.length, board.blocks.length - 1);
      const still = clearable(Dopa, after, moves - 1, none, 6000);
      if (still === null) continue;
      assert.equal(still, true, JSON.stringify([moves, id, plain(board)]));
      tried[isRainbow(block) ? 'rainbow' : 'other'] += 1;
      if (moves > board.blocks.length) setups += 1;
    }
  }
  console.log('にじ：先に出した手 ' + JSON.stringify(tried) + '、置き直しも要る場面で ' + setups);
  assert.ok(tried.rainbow >= 100 && tried.other >= 100 && setups >= 50, JSON.stringify({ tried, setups }));
});

test('入っている通常の盤の全部：2手先まで読む自動プレイ（シード1〜80）が、置き直しの上限に着かない（docs/api.md 11.9節）', () => {
  const Real = loadEngine();
  for (const data of Real.boards.normal) {
    const board = Real.board.fromData(data);
    for (let seed = 1; seed <= 80; seed += 1) assert.ok(Real.sim.playBoard({ board, player: 'ahead', seed }).cleared, `${data.id} シード${seed}`);
  }
});
