'use strict';
// ステージ制（持ち主：qa）。期待値は docs/stage-plan.md 3・4・8節と、docs/api.md 11節・D-061〜D-072 から決める。
// T-501・T-502・T-510（エンジン）の分。画面がいつ呼ぶかは、ここでは api.md 11.6節の表のとおりに真似る。
//
// saved-v1.json は、ステージ制の前の版（3f5e16a。試遊中の版）のエンジンと src/ui/saved.js で書いた保存。

const test = require('./thread.js')(__filename); // 別のスレッドで走る（./thread.js）
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { loadEngine, engineFiles, ROOT } = require('../helpers/engine.js');
const G = require('./grid.js');
const { loadMaterial } = require('./material.js');
const { solve } = require('./solver.js');
const D = require('./design.js');

const Dopa = loadEngine();
const B = Dopa.board;
const E = Dopa.engine;
const P = Dopa.progress;
const S = Dopa.save;
const plain = (v) => structuredClone(v);
const MODES = ['normal', 'dopa'];

// D-068：島は前半5面・後半5面。通常で始められるのは、半分の始め（1面めと、セーブポイントの6面め）
const SAVE_STAGE = 6;
const halfOf = (stage) => (stage < SAVE_STAGE ? 1 : SAVE_STAGE);
const total = (list) => list.reduce((sum, n) => sum + n, 0);
const zeros = () => Array(10).fill(0);
// 島の数は config から。下のテストは、島が何個でも同じ形で通る（島を足しても直さない）
const N = Dopa.config.islands.length;
const NUMBERS = Array.from({ length: N }, (_, i) => i + 1);
// 島の行の並びを、島の数にそろえる（足りない行は0。多い行は落とす）
const padRows = (rows) => Array.from({ length: N }, (_, i) => rows[i] || zeros());

// ---- stage-plan.md 4節の★の表 ----
const PLAN = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'stage-plan.md'), 'utf8');
const STARS = (() => {
  const body = PLAN.match(/\n\| 評価 \| ★ \|\n\|[- |]+\|\n((?:\|.*\n)+)/);
  if (!body) throw new Error('stage-plan.md 4節の★の表が読めない');
  const out = {};
  for (const line of body[1].trim().split('\n')) {
    const [, names, value] = line.split('|').map((c) => c.trim());
    const count = value.match(/^★(\d)つ(と、かんむり)?$/);
    if (!count) throw new Error(`★の表が読めない：${value}`);
    for (const label of names.split('・')) out[label] = { stars: Number(count[1]), crown: Boolean(count[2]) };
  }
  return out;
})();
const valueOf = (label) => (STARS[label].crown ? 4 : STARS[label].stars); // 保存の値（D-062）

// 出せるものがないときの置き直し（同じ局面は1回だけ解く）
const nexts = new Map();
function nextPut(board) {
  const key = JSON.stringify([board.exits, board.blocks]);
  if (!nexts.has(key)) nexts.set(key, solve(B, board).moves[0]);
  return nexts.get(key);
}

// ---- 島の面の盤の解き方（実装を使わない数え方） ----
const boardData = (mode, id) => Dopa.boards[mode].find((d) => d.id === id);
const solved = new Map();
function answer(mode, stage, island = 1) {
  const id = Dopa.boards.islands[island - 1][mode][stage - 1];
  if (!solved.has(id)) {
    const found = solve(B, B.fromData(boardData(mode, id)));
    assert.ok(found, `${id}：解けない`);
    solved.set(id, found);
  }
  return solved.get(id);
}

test('4節：★の数は評価の表どおり（5つの評価の全部。両方のモードの、島の面を消し切ったその場）', () => {
  assert.deepEqual(Object.keys(STARS).sort(), ['いいね！', 'ギリギリ！', 'クリア！', 'さいこー！', 'すごーい！'].sort());
  const rng = Dopa.rng.create('stage-stars');
  const seen = new Set();
  let clears = 0;
  for (let n = 0; n < 900 && (seen.size < 7 || n < 150); n += 1) {
    const mode = n % 3 ? 'normal' : 'dopa';
    const stage = 1 + (n % 10);
    const moves = answer(mode, stage).moves;
    let state;
    if (mode === 'dopa') state = E.create({ seed: n, mode, island: 1, stage });
    else state = E.create({ seed: n, mode, island: 1, from: { stage, movesLeft: moves.length + rng.pick([0, 1, 3, 9, 30]), items: n % 4 === 1 ? { bomb: 3 } : {} } });
    if (mode === 'normal' && n % 4 === 1) {
      // アイテムを1回使う（「さいこー！」の条件から外れる）
      const block = state.board.blocks[rng.int(state.board.blocks.length)];
      state = E.apply(state, { type: 'item', item: 'bomb', x: block.x, y: block.y }).state;
    }
    for (let i = 0; i < 300 && state.phase === 'play'; i += 1) {
      const open = Array.from(state.board.blocks).filter((b) => B.reach(state.board, b.id).some((p) => p.exit));
      if (mode === 'dopa') {
        // アイテムで壊した分は連発に数えないので、割合を下げられる（企画書5節）。壊す割合を回ごとに変える
        if (rng.int(10) < n % 8) {
          const block = rng.pick(Array.from(state.board.blocks));
          state = E.apply(state, { type: 'item', item: rng.pick(['hammer', 'bomb']), x: block.x, y: block.y }).state;
        } else state = E.apply(state, { type: 'tap', id: rng.pick(open).id }).state;
        continue;
      }
      if (open.length) {
        const to = B.reach(state.board, rng.pick(open).id).find((p) => p.exit);
        const block = open.find((b) => B.reach(state.board, b.id).some((p) => p.exit && p.x === to.x && p.y === to.y));
        state = E.apply(state, { type: 'move', id: block.id, to: { x: to.x, y: to.y } }).state;
      } else {
        const next = nextPut(state.board);
        state = E.apply(state, { type: 'move', id: next.id, to: next.to }).state;
      }
    }
    if (state.phase !== 'clear') continue;
    clears += 1;
    const { label, stars, crown, grade } = E.view(state).clear;
    assert.deepEqual({ stars, crown }, STARS[label], `${mode} ${stage}面 ${label}`);
    seen.add(mode + grade);
    const added = P.addStars(S.empty().progress, state);
    assert.deepEqual([added.stars, added.crown, added.better], [stars, crown, true]);
    const want = plain(S.empty().progress.stars);
    want[mode][0][stage - 1] = valueOf(label);
    assert.deepEqual(plain(added.progress.stars), want);
  }
  // 通常は5つとも出る。ドパモードは、出られないブロックを押しても連発が切れないので、「さいこー！」と、
  // 全部アイテムで壊した「クリア！」だけ（前の版から同じ）
  assert.deepEqual([...seen].sort(), ['dopabest', 'dopaplain', 'normalbest', 'normalclose', 'normalgood', 'normalgreat', 'normalplain']);
  assert.ok(clears > 100, `${clears}`);
});

// 盤の形・向き・色（view が足す見分けの印は除く）
const shapeOf = ({ w, h, exits, blocks, walls }) => ({
  w,
  h,
  walls: (walls || []).map(({ x, y }) => [x, y]),
  exits: exits.map(({ color, side, at, len }) => [color, side, at, len]),
  blocks: blocks.map(({ id, color, x, y, w: bw, h: bh }) => [id, color, x, y, bw, bh]),
});

test('3節・D-061・D-068：面の盤は決まっていて、シード・持ち物・かけらによらず、同じ盤・同じ向き・同じ色。通常は1面めか6面めから、ドパモードは選んだ面から', () => {
  assert.equal(Dopa.config.halfStages, 5);
  for (const island of Dopa.config.islands) for (const mode of MODES) assert.equal(island[mode].length % Dopa.config.halfStages, 0, `${island.key} ${mode}`);
  assert.equal(Dopa.boards.islands.length, N);
  for (const island of NUMBERS) for (const mode of MODES) {
    const ids = Array.from(Dopa.boards.islands[island - 1][mode]);
    assert.equal(ids.length, 10);
    const want = ids.map((id) => shapeOf(plain(B.fromData(boardData(mode, id)))));
    for (let seed = 0; seed < 40; seed += 1) {
      const rich = seed % 2 === 1; // 模型が全部できていて、始めのアイテムを2つ選べる
      const options = { seed: seed * 7919, mode, island, startItems: ['rocket', 'bomb'], progress: { ...S.empty().progress, shards: rich ? 9000 : 0 } };
      const state = E.create(options);
      assert.deepEqual(plain(state.boards), ids.map((id) => ({ id, flip: false, colors: null })), `island ${island} seed ${seed}`);
      assert.deepEqual([E.view(state).stage, E.view(state).island], [1, island]);
      for (let at = 1; at <= 10; at += 1) {
        const from = mode === 'dopa' || at === 1 || at === SAVE_STAGE ? at : 1;
        const picked = E.create({ ...options, stage: at });
        const v = E.view(picked);
        assert.equal(v.stage, from, `${mode} stage ${at}`);
        assert.deepEqual(shapeOf(plain(v.board)), want[from - 1], `seed ${seed} stage ${at}`);
        assert.deepEqual([v.streak.now, v.streak.best, v.combo.best, v.score.stage, v.score.run, v.shards.run, v.moves.used], [0, 0, 0, 0, 0, 0, 0], `stage ${at}`);
        if (mode === 'normal') {
          assert.equal(v.moves.left, D.startMovesOf(boardData(mode, ids[from - 1]).par), `stage ${at}`);
          assert.deepEqual(plain(picked.items), rich ? { hammer: 0, bomb: 1, rocket: 1 } : { hammer: 1, bomb: 0, rocket: 0 }, `stage ${at}`);
        }
      }
    }
    for (const bad of [0, 11, -1, 1.5, 6.5, '3', '6', null, NaN, undefined, {}]) assert.equal(E.view(E.create({ seed: 1, mode, island, stage: bad })).stage, 1, `stage ${bad}`);
    for (const bad of [0, N + 1, -1, 1.5, '1', '2', null]) assert.equal(E.view(E.create({ seed: 1, mode, island: bad })).island, 1, `island ${bad}`);
  }
  // 半分の面の数は config の1か所（5・6 を直書きしていない）：2にすると、始められる面も始め直す面も2つごとになる
  const two = loadEngine();
  two.config.halfStages = 2;
  for (let at = 1; at <= 10; at += 1) {
    const from = at % 2 ? at : 1;
    const state = two.engine.create({ seed: 1, mode: 'normal', island: 1, stage: at });
    assert.equal(two.engine.view(state).stage, from, `half 2: stage ${at}`);
    const failed = two.engine.apply(two.engine.create({ seed: 1, mode: 'normal', island: 1, from: { stage: at } }), { type: 'giveUp' }).state;
    assert.equal(two.engine.view(failed).result.restart, at % 2 ? at : at - 1, `half 2: restart ${at}`);
  }
  const stars = { normal: [[3, 3, 0, 0, 0, 0, 0, 0, 0, 0]], dopa: [zeros()] };
  const map = plain(two.progress.map({ ...S.empty().progress, stars }, 'normal'));
  assert.deepEqual(map.islands[0].stages.filter((x) => x.open).map((x) => x.stage), [1, 3]);
  assert.deepEqual(map.islands[0].stages.filter((x) => x.save).map((x) => x.stage), [3, 5, 7, 9]);
});

test('D-064・11.2節：島1の盤。20面で同じ盤は使わない。通常は D-064 の順。どの盤も解ける。ドパモードはどの順でも消し切れる', () => {
  const [{ normal, dopa }] = plain(Dopa.boards.islands);
  assert.deepEqual(normal, ['n004', 'n005', 'n006', 'n154', 'n129', 'n159', 'n066', 'n080', 'n130', 'n196']);
  assert.deepEqual(dopa.slice(0, 3), ['d006', 'd007', 'd008']);
  assert.equal(new Set([...normal, ...dopa]).size, 20);
  let seed = 11;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (const [mode, ids] of [['normal', normal], ['dopa', dopa]]) {
    for (const id of ids) {
      const data = boardData(mode, id);
      const g = G.load(data);
      const found = G.solve(g);
      assert.ok(found, `${id}：解けない`);
      assert.equal(found.setups, data.setups, `${id}：下ごしらえ`);
      if (mode === 'dopa') assert.equal(G.randomOrders(g, { n: 200, rand }).cleared, 200, `${id}：順によって消し切れない`);
    }
  }
});

// 島の盤を、実装の道具（tools/boards.mjs）を使わずに確かめる。解くのは ./grid.js。
// 島の数と材料の種類（かべ・にじ・このあとの仕掛け）によらない形。面の行に仕掛けの幅（walls・rainbow など）があれば、
// 盤の同じ名前の一覧の長さか、色の名前か印（blocks[i][5]）がその名前のブロックの数で数える
const BASIC = ['w', 'h', 'colors', 'setups'];
const countOf = (data, key) => (Array.isArray(data[key]) ? data[key].length : data.blocks.filter((b) => b[0] === key || (b[5] && key in b[5])).length);
test('11.1〜11.3・11.10節：どの島の盤も、面の行の大きさ・色・下ごしらえ・仕掛けの数どおりで解ける。ドパモードは順によらず消し切れる。島2から先の盤は、島1で使っていない材料の盤から1つに決まり、重ならない', () => {
  const material = loadMaterial().base;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const inRange = (n, [low, high]) => n >= low && n <= high;
  const colors = plain(Dopa.config.colors).map((c) => c.key);
  // もとの盤のブロックと同じか。色のブロックは色も、特別な色（にじなど）は場所と大きさだけを見る（api.md 11.10節）
  const fits = (b, v) => same(b.slice(1, 5), v.slice(1, 5)) && (!colors.includes(b[0]) || b[0] === v[0]);
  let seed = 23;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (const mode of MODES) {
    const island1 = new Set(plain(Dopa.boards.islands[0][mode]));
    const bases = [];
    const looks = [];
    for (const island of NUMBERS) {
      const rows = Dopa.config.islands[island - 1][mode];
      const ids = plain(Dopa.boards.islands[island - 1][mode]);
      assert.equal(ids.length, rows.length, `島${island} ${mode}`);
      ids.forEach((id, i) => {
        const data = plain(boardData(mode, id));
        const row = plain(rows[i]);
        const where = `島${island} ${mode} ${i + 1}面 ${id}`;
        const walls = data.walls || [];
        assert.deepEqual([data.w, data.h, data.exits.length], [row.w, row.h, row.colors], where);
        assert.ok(inRange(walls.length, row.walls), `${where}：かべ ${walls.length}`);
        for (const key of Object.keys(row).filter((k) => !BASIC.includes(k))) assert.ok(inRange(countOf(data, key), row[key]), `${where}：${key} が ${countOf(data, key)}`);
        // 行にない特別な色は置かない（島1・2に、にじはない）
        for (const b of data.blocks) if (!colors.includes(b[0])) assert.ok(row[b[0]] && row[b[0]][1] > 0, `${where}：${b[0]}`);
        // どの出口の色にも、その色のブロックがある
        for (const [color] of data.exits) assert.ok(data.blocks.some((b) => b[0] === color), `${where}：${color} の出口に合うブロックがない`);
        assert.deepEqual(plain(B.problems(data)), [], where);
        const g = G.load(data);
        const found = G.solve(g);
        assert.ok(found, `${where}：解けない`);
        assert.equal(found.setups, data.setups, `${where}：下ごしらえ`);
        assert.ok(inRange(found.setups, row.setups), `${where}：下ごしらえ ${found.setups}`);
        assert.equal(data.par, mode === 'normal' ? data.blocks.length + found.setups : null, where);
        if (mode === 'dopa') assert.equal(G.randomOrders(g, { n: 400, rand }).cleared, 400, `${where}：順によって消し切れない`);
        // かべの置き場所：盤の中・重ならない・ブロックと重ならない・出口に接しない
        const taken = new Set(data.blocks.flatMap(([, x, y, w, h]) => Array.from({ length: w * h }, (_, k) => `${x + (k % w)},${y + Math.floor(k / w)}`)));
        const gates = new Set(data.exits.flatMap(([, side, at, len]) => Array.from({ length: len }, (_, k) => {
          if (side === 'top') return `${at + k},0`;
          if (side === 'bottom') return `${at + k},${data.h - 1}`;
          return side === 'left' ? `0,${at + k}` : `${data.w - 1},${at + k}`;
        })));
        assert.equal(new Set(walls.map(String)).size, walls.length, `${where}：同じかべが2つ`);
        for (const [x, y] of walls) {
          assert.ok(x >= 0 && y >= 0 && x < data.w && y < data.h, `${where}：はみ出し`);
          assert.ok(!taken.has(`${x},${y}`) && !gates.has(`${x},${y}`), `${where}：かべ ${x},${y}`);
        }
        // 盤の見た目（仕掛けの一覧も入れる）
        const extra = Object.keys(data).filter((k) => !['id', 'w', 'h', 'setups', 'par', 'exits', 'blocks'].includes(k)).sort().map((k) => [k, data[k].map(String).sort()]);
        looks.push(JSON.stringify([data.w, data.h, data.exits, [...data.blocks].map((b) => JSON.stringify(b)).sort(), extra]));
        // D-066(3)・D-082・11.10節：材料の盤のブロックを0〜2個はずして、仕掛けを足した盤。もとの盤は1つに決まる
        if (island === 1) return;
        const from = material[mode].filter(
          (d) => d.w === data.w && d.h === data.h && same(plain(d.exits), data.exits) && d.blocks.length - data.blocks.length >= 0 && d.blocks.length - data.blocks.length <= 2
            && data.blocks.every((b) => plain(d.blocks).some((v) => fits(b, v))),
        );
        assert.equal(from.length, 1, `${where}：もとの盤 ${from.map((d) => d.id)}`);
        assert.ok(!island1.has(from[0].id), `${where}：もとの盤 ${from[0].id} は島1で使っている`);
        bases.push(from[0].id);
      });
    }
    assert.equal(new Set(looks).size, looks.length, `${mode}：同じ盤が2つの面にある`);
    assert.equal(new Set(bases).size, bases.length, `${mode}：同じもとの盤を2つの面で使う ${bases}`);
    assert.equal(bases.length, Dopa.config.islands.slice(1).flatMap((i) => i[mode]).length, mode);
  }
});

// api.md 11.10節の表の、ステージ 3 の行（T-514）。config を読まずに書き写す
test('11.10節の表：ステージ 3 の通常10面とドパモード10面の、大きさ・色・下ごしらえ・にじ・かべの数', () => {
  const normal = [
    [5, 6, 3, [1, 1], [1, 2], [0, 0]], [5, 6, 4, [1, 2], [1, 2], [0, 0]], [6, 7, 3, [2, 3], [1, 2], [0, 0]], [6, 7, 4, [2, 3], [1, 2], [0, 0]], [5, 6, 3, [0, 0], [2, 3], [0, 0]],
    [6, 7, 4, [3, 3], [2, 3], [2, 4]], [6, 7, 3, [3, 3], [2, 3], [2, 4]], [6, 7, 4, [4, 4], [2, 3], [3, 5]], [5, 6, 3, [0, 0], [2, 3], [0, 0]], [6, 8, 4, [4, 5], [2, 3], [3, 6]],
  ];
  const dopa = Array.from({ length: 10 }, (_, i) => [5, 6, 3, [0, 0], i < 2 ? [1, 2] : [2, 3], i < 2 ? [0, 0] : [0, 2]]);
  const island = plain(Dopa.config.islands[2]);
  assert.deepEqual([island.key, island.label], ['rainbow', 'ステージ 3']);
  for (const [mode, want] of [['normal', normal], ['dopa', dopa]]) {
    assert.deepEqual(island[mode].map((r) => [r.w, r.h, r.colors, r.setups, r.rainbow, r.walls]), want, mode);
  }
});

// api.md 11.1節の表の、ステージ 2 の行（T-507）。config を読まずに書き写す
test('11.1節の表：ステージ 2 の通常10面とドパモード10面の、大きさ・色・下ごしらえ・かべの数', () => {
  const normal = [
    [5, 6, 3, [1, 1], [2, 2]], [5, 6, 4, [2, 2], [2, 3]], [6, 7, 3, [2, 3], [3, 4]], [6, 7, 4, [2, 3], [3, 4]], [5, 6, 3, [0, 0], [2, 4]],
    [6, 7, 4, [3, 3], [3, 5]], [6, 7, 3, [3, 3], [3, 5]], [6, 7, 4, [4, 4], [3, 6]], [5, 6, 3, [0, 0], [2, 4]], [6, 8, 4, [4, 5], [4, 6]],
  ];
  const dopa = Array.from({ length: 10 }, (_, i) => [5, 6, 3, [0, 0], i < 2 ? [1, 2] : [2, 4]]);
  const island = plain(Dopa.config.islands[1]);
  assert.equal(island.key, 'wall');
  for (const [mode, want] of [['normal', normal], ['dopa', dopa]]) {
    assert.deepEqual(island[mode].map((r) => [r.w, r.h, r.colors, r.setups, r.walls]), want, mode);
  }
});

// 島の数と、まだのステージの名前の数は、ステージを足すたびに変わる（T-517・T-521）ので、数は決め打ちしない
test('D-074・D-075：画面に出すステージの名前は、できている分と作っていない分を通して「ステージ 1」から順の番号。進み具合と結果にも同じ名前が出て、「しま」「ちず」がない', () => {
  const built = Dopa.config.islands.length;
  const names = plain([...Dopa.config.islands.map((i) => i.label), ...Dopa.config.islandsSoon]);
  assert.ok(built >= 3, `できているステージは、ステージ 1〜3 より減らない：${built}`);
  assert.deepEqual(names, names.map((_, i) => `ステージ ${i + 1}`));
  assert.ok(Dopa.config.islandsSoon.length <= 1, `まだのステージは、次の1つだけ（D-090(2)）：${Dopa.config.islandsSoon.join()}`);
  for (const mode of ['normal', 'dopa']) {
    for (let island = 1; island <= built; island += 1) {
      assert.equal(E.view(E.create({ seed: 1, mode, island })).islandLabel, names[island - 1], `${mode} ステージ ${island}`);
    }
    const map = P.map(S.empty().progress, mode);
    assert.deepEqual(plain(map.islands.map((i) => i.label)), names.slice(0, built), `${mode}：一覧には、できている全部のステージが、同じ名前で出る`);
  }
});

test('3節：通常の島は、1面めから10面を続けて遊んで結果に着く。アイテムとれんぞくは持ち越し、手数は面ごと', () => {
  for (const island of NUMBERS) {
    let state = E.create({ seed: 5, mode: 'normal', island, startItems: ['hammer'] });
    let progress = S.empty().progress;
    let total = 0; // 出したブロックの数
    let widest = 0; // 1面のブロックの数の、いちばん多いもの
    let streak = 0; // れんぞく。1個出すたびに1つ増え、出さない置き直しで0にもどる。面をまたいで続く（企画書「れんぞく」）
    let best = 0;
    for (let stage = 1; stage <= 10; stage += 1) {
      const data = boardData('normal', Dopa.boards.islands[island - 1].normal[stage - 1]);
      const v = E.view(state);
      assert.deepEqual([v.stage, v.stages, v.moves.left, v.island, v.islands, v.islandLabel], [stage, 10, D.startMovesOf(data.par), island, N, `ステージ ${island}`]);
      assert.deepEqual([v.streak.now, v.streak.best], [streak, best], `${stage}面の始めのれんぞく`);
      assert.equal(v.items.find((i) => i.key === 'hammer').left >= 1, true, '使っていないハンマーが残る');
      for (const m of answer('normal', stage, island).moves) {
        const count = state.board.blocks.length;
        state = E.apply(state, { type: 'move', id: m.id, to: m.to }).state;
        streak = state.board.blocks.length < count ? streak + 1 : 0;
        best = Math.max(best, streak);
      }
      assert.equal(state.phase, 'clear', `${stage}面`);
      total += data.blocks.length;
      widest = Math.max(widest, data.blocks.length);
      progress = P.addStars(progress, state).progress;
      state = E.apply(state, { type: 'next' }).state;
    }
    const v = E.view(state);
    assert.deepEqual([v.phase, v.result.cleared, v.result.stage, v.result.bestStreak, v.result.grades.length], ['result', true, 10, best, 10]);
    // 1面のブロックの数より長いれんぞくは、面をまたいで続いたときにしか出ない
    assert.ok(best > widest && best > 15, `面をまたいで続いていない：${best}（1面の最多 ${widest}、合計 ${total}）`);
    const added = P.addRun(progress, state);
    assert.deepEqual(
      [added.progress.records.clears, added.progress.records.bestStage, added.progress.shards, added.gained > 0],
      [1, (island - 1) * 10 + 10, v.result.shards, true],
    );
    assert.deepEqual(plain(added.progress.stars), plain(progress.stars), 'かけらを足しても★は残る');
    const shown = P.map(added.progress, 'normal').islands[island - 1];
    assert.deepEqual([shown.cleared, shown.stars >= 20, P.map(added.progress, 'dopa').islands[island - 1].cleared], [true, true, false]);
  }
});

test('3節：ドパモードは、1面めからも6面めからも、タップだけで島の終わりに着く（どの順でも）', () => {
  const rng = Dopa.rng.create('stage-dopa');
  for (let seed = 0; seed < 60 * N; seed += 1) {
    const from = [1, 6, 10][seed % 3];
    const island = 1 + (Math.floor(seed / 3) % N);
    let state = E.create({ seed, mode: 'dopa', island, stage: from });
    for (let i = 0; i < 900 && state.phase !== 'result'; i += 1) {
      if (state.phase === 'clear') state = E.apply(state, { type: 'next' }).state;
      else {
        assert.equal(state.phase, 'play');
        state = E.apply(state, { type: 'tap', id: rng.pick(Array.from(state.board.blocks)).id }).state;
      }
    }
    const { result } = E.view(state);
    assert.deepEqual([result.cleared, result.stage, result.grades.length], [true, 10, 11 - from], `seed ${seed}`);
    assert.deepEqual(Array.from(state.rated, (r) => r.stage), Array.from({ length: 11 - from }, (_, i) => from + i), `seed ${seed}`);
  }
});

// ==========================================================================
// 8節・D-062：保存
// ==========================================================================
const V1 = require('./saved-v1.json');

// gain は、その保存を前の版（3f5e16a）で開いて「おわる」を押すと足される数（前の版の parse と addRun で出して、見本に書いた）
test('8節・D-071(3)：前の版の保存から、かけら・音・始めのアイテムと、途中の回で消した分のかけらを引き継ぐ。何度読んで書いても足し直さない', () => {
  assert.deepEqual(V1.map((f) => JSON.parse(f.text).format), [1, 1, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual(V1.map((f) => f.gain), [6, 0, 48, 473, 105, 120, 107, 80]);
  assert.deepEqual([...new Set(V1.map((f) => JSON.parse(f.text).run?.phase ?? null))].sort(), ['clear', null, 'over', 'play', 'stuck'].sort());
  assert.ok(V1.some((f) => f.shards > 6600 && !f.sound && f.startItems.includes('rocket')), '見本が、始めの値と区別できない');
  for (const f of V1) {
    // 途中の回の数え方（終わった面の分は回に入っていて、いまの面の分は等倍で足す）でも、gain と同じになる
    const run = JSON.parse(f.text).run;
    assert.equal(f.gain, run ? run.shards.run + (run.phase === 'clear' ? 0 : run.shards.stage) : 0, f.name);
    let read = S.parse(f.text);
    assert.equal(read.broken, false, f.name);
    const want = plain(S.empty());
    want.progress.shards = f.shards + f.gain;
    want.sound = f.sound;
    want.startItems = f.startItems;
    assert.deepEqual(plain(read.data), want, f.name);
    assert.deepEqual(plain(S.parse(f.text).data), want, `${f.name}：書かずに、もう1回読む`);
    for (let i = 0; i < 3; i += 1) read = S.parse(S.serialize(read.data));
    assert.deepEqual(plain(read.data), want, `${f.name}：書き直したあと`);
    // 引き継いだところから島の回を1つ終える。足されるのは、その回の分だけ
    let state = E.create({ seed: 1, mode: 'normal', island: 1, startItems: read.data.startItems, progress: read.data.progress });
    for (const m of answer('normal', 1).moves) state = E.apply(state, { type: 'move', id: m.id, to: m.to }).state;
    state = E.apply(E.apply(state, { type: 'next' }).state, { type: 'giveUp' }).state;
    const added = P.addRun(read.data.progress, state);
    assert.deepEqual([added.progress.shards, added.gained > 0], [f.shards + f.gain + E.view(state).result.shards, true], f.name);
  }
});

// いまの画面の保存のつなぎ（src/ui/saved.js）を、そのまま読み込む。置き場（ui.store）だけを作りものにする
function screenSaved(device) {
  const sandbox = { console };
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);
  for (const file of [...engineFiles(), path.join(ROOT, 'src', 'ui', 'saved.js')]) vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  const { Dopa: app } = sandbox;
  app.ui.store = {
    read: () => device.text,
    write: (key, text) => {
      if (!device.writable) return false;
      device.text = text;
      return true;
    },
  };
  return app;
}

test('D-071(3)・企画書7節：画面の読み書きをとおしても、途中の回のかけらは1度だけ（開くだけで閉じる・何度も開く・書けない端末）', () => {
  for (const f of V1) {
    for (const writable of [true, false]) {
      const device = { text: f.text, writable };
      // 開くだけ（何も書かない）を何回しても、同じ数。前の保存はそのまま残る
      for (let i = 0; i < 3; i += 1) {
        const app = screenSaved(device);
        app.ui.saved.load();
        app.ui.saved.load();
        assert.equal(app.ui.saved.data.progress.shards, f.shards + f.gain, `${f.name} ${writable} 開く${i}`);
        assert.equal(device.text, f.text);
      }
      // 音を切り替えて書く／新しい回を始める（前の版の回は閉じない＝2度足さない）→ 開き直す
      const app = screenSaved(device);
      app.ui.saved.load();
      app.ui.saved.setSound(f.sound);
      app.ui.saved.begin(9, 'normal');
      assert.equal(app.ui.saved.data.progress.shards, f.shards + f.gain, f.name);
      assert.equal(app.ui.saved.unsaved, !writable, f.name);
      for (let i = 0; i < 3; i += 1) {
        const again = screenSaved(device);
        again.ui.saved.load();
        assert.equal(again.ui.saved.data.progress.shards, f.shards + f.gain, `${f.name} ${writable} 開き直し${i}`);
        again.ui.saved.setSound(f.sound);
      }
      assert.equal(JSON.parse(device.text).format, writable ? 2 : 1, f.name);
    }
  }
});

// 面を2つ進んだところの、島の回
function midRun(mode, island = 1, seed = 3) {
  let state = E.create({ seed, mode, island, stage: mode === 'dopa' ? 4 : 1 });
  for (let k = 0; k < 2; k += 1) {
    for (const m of answer(mode, state.stage, island).moves) state = E.apply(state, { type: 'move', id: m.id, to: m.to }).state;
    state = E.apply(state, { type: 'next' }).state;
  }
  const m = answer(mode, state.stage, island).moves[0];
  return E.apply(state, { type: 'move', id: m.id, to: m.to }).state;
}

test('11.6節：途中の回はモードごと。片方がだめでも、もう片方・かけら・★は残る', () => {
  // 島ごとの途中の回。★の行は島ごとに違う中身にする（どの島の行も残ることを見る）
  const stars = {
    normal: NUMBERS.map((k) => Array.from({ length: 10 }, (_, i) => (i < k + 1 ? 1 + ((i + k) % 4) : 0))),
    dopa: NUMBERS.map((k) => Array.from({ length: 10 }, (_, i) => (i === k + 2 ? 2 : 0))),
  };
  const progress = { ...S.empty().progress, shards: 321, stars };
  for (const island of NUMBERS) checkRuns({ normal: midRun('normal', island), dopa: midRun('dopa', island) }, progress);
});

function checkRuns(runs, progress) {
  const data = { ...S.empty(), progress, runs, mode: 'dopa' };
  const whole = S.parse(S.serialize(data));
  assert.deepEqual([whole.broken, plain(whole.data)], [false, plain(data)]);
  // 続きから：読み直した回は、同じ操作で同じ出来事になる
  for (const mode of MODES) {
    const m = answer(mode, runs[mode].stage, runs[mode].island).moves[1];
    const a = E.apply(runs[mode], { type: 'move', id: m.id, to: m.to });
    const b = E.apply(whole.data.runs[mode], { type: 'move', id: m.id, to: m.to });
    assert.deepEqual(plain(b.events), plain(a.events));
    assert.deepEqual(plain(E.view(b.state)), plain(E.view(a.state)));
  }
  const swapped = (run) => {
    const out = plain(run);
    out.boards[9] = { id: out.boards[0].id, flip: false, colors: null }; // まだ入っていない面の盤が、割り当てとちがう
    return out;
  };
  const flipped = (run) => ({ ...plain(run), boards: plain(run.boards).map((p, i) => (i === 9 ? { ...p, flip: true } : p)) });
  const bad = {
    盤が割り当てとちがう: swapped,
    向きがちがう: flipped,
    知らない島: (run) => ({ ...plain(run), island: N + 1 }),
    盤とちがう島: (run) => ({ ...plain(run), island: (run.island % N) + 1 }),
    かべがちがう: (run) => {
      const out = plain(run);
      if (out.board.walls) delete out.board.walls; // あるはずのかべがない
      else out.board.walls = [{ x: 0, y: 0 }]; // ないはずのかべがある
      return out;
    },
    島が0: (run) => ({ ...plain(run), island: 0 }),
    島が文字: (run) => ({ ...plain(run), island: '1' }),
    島の番号がない: (run) => {
      const { island, ...rest } = plain(run);
      return rest;
    },
    前の版の形: (run) => ({ ...plain(run), v: 4 }),
    盤が壊れた: (run) => ({ ...plain(run), board: { ...plain(run.board), blocks: [{ ...plain(run.board.blocks[0]), x: 99 }] } }),
    数: () => 5,
  };
  for (const [name, breakIt] of Object.entries(bad)) {
    for (const mode of MODES) {
      const other = mode === 'normal' ? 'dopa' : 'normal';
      const read = S.parse(S.serialize({ ...data, runs: { ...runs, [mode]: breakIt(runs[mode]) } }));
      assert.equal(read.broken, false, name);
      assert.equal(read.data.runs[mode], null, `${name} ${mode}`);
      assert.deepEqual(plain(read.data.runs[other]), plain(runs[other]), `${name}：${other} は残る`);
      assert.deepEqual(plain(read.data.progress), plain(progress), name);
    }
  }
  // モードの取りちがえ
  const crossed = S.parse(S.serialize({ ...data, runs: { normal: runs.dopa, dopa: runs.normal } }));
  assert.deepEqual(plain(crossed.data.runs), { normal: null, dopa: null });
  assert.equal(S.parse(S.serialize({ ...data, mode: 'x' })).data.mode, null);
  for (const value of [null, 5, 'x', []]) assert.deepEqual(plain(S.parse(S.serialize({ ...data, runs: value })).data.runs), { normal: null, dopa: null });
}

test('11.6節：島の回の保存をどう壊しても parse は例外を投げない。残した回は、そのまま遊んで結果に着く', () => {
  const rng = Dopa.rng.create('stage-fuzz');
  const BAD = [null, -1, 0, 1, 2, 7, 11, 99, 1.5, 1e300, '', 'x', 'clear', 'stuck', 'over', 'play', 'result', 'dopa', 'normal', true, false, [], {}];
  const bases = NUMBERS.map((island) => JSON.stringify({ ...S.empty(), runs: { normal: midRun('normal', island), dopa: midRun('dopa', island) }, mode: 'normal' }));
  let kept = 0;
  let dropped = 0;
  for (let n = 0; n < 4000; n += 1) {
    const data = JSON.parse(bases[n % N]);
    const spots = [];
    (function walk(node) {
      if (node === null || typeof node !== 'object') return;
      for (const key of Object.keys(node)) {
        spots.push([node, key]);
        walk(node[key]);
      }
    })(rng.int(5) ? data.runs : data);
    const [node, key] = rng.pick(spots);
    if (rng.int(4) === 0) delete node[key];
    else node[key] = plain(rng.pick(BAD));
    const read = S.parse(JSON.stringify(data));
    P.map(read.data.progress, 'normal');
    P.map(read.data.progress, 'dopa');
    for (const mode of MODES) {
      let state = read.data.runs[mode];
      if (!state) {
        dropped += 1;
        continue;
      }
      kept += 1;
      E.view(state);
      for (let i = 0; i < 40 && state.phase !== 'result'; i += 1) {
        const { phase, board } = state;
        const action = phase === 'clear' ? { type: 'next' }
          : phase !== 'play' || !board.blocks.length || i === 39 ? { type: 'giveUp' }
            : { type: 'tap', id: rng.pick(Array.from(board.blocks)).id };
        state = E.apply(state, mode === 'normal' && action.type === 'tap' ? { type: 'undo' } : action).state;
        E.view(state);
      }
      P.addStars(read.data.progress, state);
      P.addRun(read.data.progress, state);
    }
  }
  assert.ok(kept > 1000 && dropped > 500, `残した ${kept}・捨てた ${dropped}`);
});

// api.md 11.6節の表のとおりに、両方のモードを混ぜて遊ぶ。かけらと★は、イベントと評価から別に数える
test('11.6節の約束どおりに両方のモードを混ぜて、閉じて開き直しながら遊ぶ：かけらと★が、別に数えた値と合う', () => {
  const rng = Dopa.rng.create('stage-session');
  let data = S.empty();
  let shards = 0;
  const best = { normal: NUMBERS.map(zeros), dopa: NUMBERS.map(zeros) };
  const rated = NUMBERS.map(() => 0); // 島ごとの、消し切った面の数
  const tally = { runs: 0, ended: 0, clears: 0, reloads: 0, kept: 0 };
  const reload = () => {
    const before = plain(data);
    const read = S.parse(S.serialize(data));
    assert.equal(read.broken, false);
    data = read.data;
    assert.deepEqual(plain(data), before, '読み直したら変わった');
    tally.reloads += 1;
  };
  function act(mode, action) {
    const r = E.apply(data.runs[mode], action);
    data.runs[mode] = r.state;
    for (const e of r.events) {
      if (e.type === 'stageRated') {
        tally.clears += 1;
        const at = E.view(r.state).stage - 1;
        const row = r.state.island - 1;
        rated[row] += 1;
        best[mode][row][at] = Math.max(best[mode][row][at], valueOf(e.label));
        data.progress = P.addStars(data.progress, r.state).progress;
      }
      if (e.type === 'runEnded') {
        shards += e.shards;
        tally.ended += 1;
        data.progress = P.addRun(data.progress, r.state).progress;
        data.runs[mode] = null;
      }
    }
  }
  for (let step = 0; step < 6000 * N; step += 1) {
    const mode = rng.pick(MODES);
    if (!data.runs[mode] || rng.int(150) === 0) {
      const other = plain(data.runs[mode === 'normal' ? 'dopa' : 'normal']);
      if (data.runs[mode]) {
        if (data.runs[mode].phase === 'clear') act(mode, { type: 'next' });
        if (data.runs[mode]) act(mode, { type: 'giveUp' });
      }
      // 開いた島のうち、半分は先の島
      const islands = Array.from(P.map(data.progress, mode).islands).filter((i) => i.open);
      const island = rng.int(2) ? islands[islands.length - 1] : rng.pick(islands);
      const open = island.stages.filter((s) => s.open);
      data.runs[mode] = E.create({ seed: step, mode, island: island.island, stage: rng.pick(Array.from(open)).stage, progress: data.progress });
      data.mode = mode;
      tally.runs += 1;
      assert.deepEqual(plain(data.runs[mode === 'normal' ? 'dopa' : 'normal']), other, 'もう1つのモードの回に触った');
    }
    const state = data.runs[mode];
    if (state.phase === 'clear') act(mode, { type: 'next' });
    else if (state.phase !== 'play') act(mode, { type: 'giveUp' });
    else {
      const blocks = Array.from(state.board.blocks);
      const open = blocks.filter((b) => B.reach(state.board, b.id).some((p) => p.exit));
      if (mode === 'dopa') act(mode, { type: 'tap', id: rng.pick(rng.int(4) ? open : blocks).id });
      else if (open.length) {
        const block = rng.pick(open);
        const to = B.reach(state.board, block.id).find((p) => p.exit);
        act(mode, { type: 'move', id: block.id, to: { x: to.x, y: to.y } });
      } else {
        const next = nextPut(state.board);
        act(mode, { type: 'move', id: next.id, to: next.to });
      }
    }
    if (rng.int(40) === 0) reload();
    assert.equal(data.progress.shards, shards, `${step}手め：かけら`);
  }
  reload();
  assert.deepEqual(plain(data.progress.stars), best);
  assert.ok(rated.every((n) => n > 20), `どの島も遊んでいる：${rated}`);
  assert.ok(tally.runs > 30 && tally.ended > 20 && tally.clears > 100 && tally.reloads > 100, JSON.stringify(tally));
});

// ==========================================================================
// 11.5節：★と地図（ゲームの島の全部で。島が1つしかなければ、作りものの島を足して2つにする）
// ==========================================================================
function manyIslands() {
  const many = loadEngine();
  while (many.config.islands.length < 2) {
    many.config.islands.push({ ...many.config.islands[0], key: 'fake', label: 'ふたつめの しま' });
    many.boards.islands.push(many.boards.islands[0]);
  }
  return many;
}

test('3・4節：次の島は前の島の10面めで開く（★の数では止めない）。ドパモードは次の面だけ。10面とも★3つで金の旗', () => {
  const many = manyIslands();
  const M = many.config.islands.length;
  const pad = (list) => Array.from({ length: 10 }, (_, i) => list[i] || 0);
  // lists[k] が、島 k+1 の★（書かない島は0）
  const map = (mode, ...lists) => {
    const rows = () => Array.from({ length: M }, () => pad([]));
    const stars = { normal: rows(), dopa: rows() };
    stars[mode] = Array.from({ length: M }, (_, i) => pad(lists[i] || []));
    return plain(many.progress.map({ ...S.empty().progress, stars }, mode));
  };
  const opens = (m) => m.islands.map((i) => i.stages.filter((s) => s.open).map((s) => s.stage));
  // 島 at（0から）のほかは、開いた面がない
  const only = (at, stages) => Array.from({ length: M }, (_, i) => (i === at ? stages : []));
  for (const mode of MODES) {
    assert.deepEqual(opens(map(mode, [])), only(0, [1]));
    assert.deepEqual(map(mode, []).now, { island: 1, stage: 1 });
  }
  // 島 at+1 を遊んでいるところ（前の島は全部済み）
  for (let at = 0; at < M; at += 1) {
    const before = Array(at).fill(Array(10).fill(1));
    const done = (list) => list.map((stages, i) => (i < at ? stages : list[i]));
    const state = (mode, list) => map(mode, ...before, list);
    const want = (mode, list) => done(Array.from({ length: M }, (_, i) => {
      if (i === at) return list;
      if (i > at) return [];
      return mode === 'dopa' ? Array.from({ length: 10 }, (_, k) => k + 1) : [1, 6];
    }));
    assert.deepEqual(opens(state('dopa', [1, 1, 1])), want('dopa', [1, 2, 3, 4]), `${at}`);
    assert.deepEqual(state('dopa', [1, 1, 1]).now, { island: at + 1, stage: 4 });
    assert.deepEqual(opens(state('normal', [1, 1, 1])), want('normal', [1]));
    assert.deepEqual(state('normal', [1, 1, 1]).now, { island: at + 1, stage: 1 });
    assert.deepEqual([opens(state('normal', Array(5).fill(1))), state('normal', Array(5).fill(1)).now], [want('normal', [1, 6]), { island: at + 1, stage: 6 }]);
    // 9面まで★3つでも、10面めがまだなら、次の島は開かない。10面めが★1つなら開く
    const next = at + 1;
    if (next < M) {
      assert.equal(state('dopa', Array(9).fill(4)).islands[next].open, false);
      const cleared = state('dopa', Array(10).fill(1));
      assert.deepEqual([cleared.islands[next].open, cleared.islands[at].cleared, cleared.islands[at].gold, cleared.now], [true, true, false, { island: next + 1, stage: 1 }]);
      assert.deepEqual(state('normal', Array(10).fill(1)).now, { island: next + 1, stage: 1 });
    }
    assert.equal(state('normal', [...Array(9).fill(4), 2]).islands[at].gold, false);
    const gold = state('normal', [...Array(9).fill(4), 3]);
    assert.deepEqual([gold.islands[at].gold, gold.islands[at].stars, gold.islands[at].starsMax, gold.islands.slice(next).every((i) => i.stars === 0)], [true, 30, 30, true]);
    assert.deepEqual(gold.islands[at].stages[0], { stage: 1, open: true, cleared: true, stars: 3, crown: true, save: false, score: 0 });
  }
  // 最後の島まで全部済んだら、次に遊ぶのは最後の島の1面め
  assert.deepEqual(map('normal', ...Array(M).fill(Array(10).fill(4))).now, { island: M, stage: 1 });
  assert.deepEqual(map('dopa', ...Array(M).fill(Array(10).fill(3))).now, { island: M, stage: 1 });
  // モードは別々
  const rows = (first) => Array.from({ length: M }, (_, i) => (i ? Array(10).fill(0) : first));
  const one = { ...S.empty().progress, stars: { normal: rows(Array(10).fill(3)), dopa: rows(Array(10).fill(0)) } };
  assert.deepEqual(plain(many.progress.map(one, 'dopa')).islands.map((i) => i.open), Array.from({ length: M }, (_, i) => i === 0));
  // 2つめから先の島の面は、通しの番号で記録に残る
  for (let island = 2; island <= M; island += 1) {
    let state = many.engine.create({ seed: 1, mode: 'normal', island });
    for (const m of answer('normal', 1, island).moves) state = many.engine.apply(state, { type: 'move', id: m.id, to: m.to }).state;
    assert.equal(many.progress.addStars(one, state).progress.stars.normal[island - 1][0], valueOf(many.engine.view(state).clear.label));
    state = many.engine.apply(many.engine.apply(state, { type: 'next' }).state, { type: 'giveUp' }).state;
    assert.equal(many.progress.addRun(one, state).progress.records.bestStage, (island - 1) * 10 + 2);
  }
  // 島が増えても、前の保存の★は残り、増えた島は0（島が1つ〜いまより1つ少ないときの保存の全部）
  for (let had = 1; had < M; had += 1) {
    const old = { normal: Array(had).fill(Array(10).fill(2)), dopa: Array(had).fill(Array(10).fill(1)) };
    const grown = many.save.parse(S.serialize({ ...S.empty(), progress: { ...S.empty().progress, stars: old } }));
    const want = (n) => Array.from({ length: M }, (_, i) => Array(10).fill(i < had ? n : 0));
    assert.deepEqual(plain(grown.data.progress.stars), { normal: want(2), dopa: want(1) }, `${had}`);
  }
});

test('D-068：地図。5面めの★で6面めが開き、次に遊ぶのは6面め。旗の印は通常の6面めだけ（着く前から）。済んだ島は1面めと6面めの両方', () => {
  const many = manyIslands();
  const M = many.config.islands.length;
  const pad = (n, value = 2) => Array.from({ length: 10 }, (_, i) => (i < n ? value : 0));
  const range = (n) => Array.from({ length: n }, (_, i) => i + 1);
  for (const mode of MODES) {
    for (let at = 0; at < M; at += 1) {
      for (let one = 0; one <= 10; one += 1) {
        const after = one === 10 && at + 1 < M;
        for (let next = 0; next <= (after ? 10 : 0); next += 1) {
          // 島 at（0から）より前は全部済み、島 at は one 面、その次の島は next 面まで済んでいる
          const done = Array.from({ length: M }, (_, i) => (i < at ? 10 : i === at ? one : i === at + 1 ? next : 0));
          const stars = { normal: done.map(() => zeros()), dopa: done.map(() => zeros()) };
          stars[mode] = done.map((n) => pad(n));
          const got = plain(many.progress.map({ ...S.empty().progress, stars }, mode));
          const open = done.map((_, i) => i === 0 || done[i - 1] === 10);
          const opensFor = (n, isOpen) => {
            if (!isOpen) return [];
            if (mode === 'dopa') return range(Math.min(10, n + 1));
            return n >= 5 ? [1, 6] : [1];
          };
          const where = `${mode} 島${at + 1} ${one}・${next}`;
          assert.deepEqual(got.islands.map((i) => i.stages.filter((x) => x.open).map((x) => x.stage)), done.map((n, i) => opensFor(n, open[i])), where);
          assert.deepEqual(got.islands.map((i) => [i.open, i.cleared]), done.map((n, i) => [open[i], n === 10]), where);
          for (const i of got.islands) {
            assert.deepEqual(i.stages.filter((x) => x.save).map((x) => x.stage), mode === 'normal' ? [6] : [], where);
            assert.deepEqual([i.score, i.stages.every((x) => x.score === 0)], [0, true], where);
          }
          // 次に遊ぶところ：まだ済んでいない所の、始められるいちばん先。全部済んでいれば、最後の島の1面め
          const first = done.findIndex((n) => n < 10);
          const n = first < 0 ? 0 : done[first];
          const stage = first < 0 ? 1 : mode === 'dopa' ? n + 1 : n >= 5 ? 6 : 1;
          assert.deepEqual(got.now, { island: first < 0 ? M : first + 1, stage }, where);
        }
      }
    }
  }
});

test('4節：★は面ごとに、いちばんよかったものを残す（低い★では上書きしない。同じ面の終わりを2回渡しても同じ）', () => {
  // ★3つより下で終わる面の終わり（通常の1面め。手数ちょうどで出し切る）と、★3つとかんむり（ドパモードの1面め）の両方
  const moves = answer('normal', 1).moves;
  const ends = [
    E.create({ seed: 1, mode: 'normal', island: 1, from: { movesLeft: moves.length } }),
    E.create({ seed: 1, mode: 'dopa', island: 1 }),
  ];
  const values = [];
  for (let state of ends) {
    const mode = state.mode;
    for (const m of answer(mode, 1).moves) state = E.apply(state, { type: 'move', id: m.id, to: m.to }).state;
    assert.equal(state.phase, 'clear');
    const now = valueOf(E.view(state).clear.label);
    values.push(now);
    for (const before of [0, 1, 2, 3, 4]) {
      const stars = { normal: [Array(10).fill(0)], dopa: [Array(10).fill(0)] };
      stars[mode][0][0] = before;
      const progress = { ...S.empty().progress, stars };
      const kept = plain(progress);
      const first = P.addStars(progress, state);
      const second = P.addStars(first.progress, state);
      assert.deepEqual(plain(progress), kept, '渡した progress を書き換えた');
      assert.equal(first.progress.stars[mode][0][0], Math.max(before, now), `${mode}：前が ${before}、いま ${now}`);
      assert.deepEqual([first.better, second.better], [now > before, false]);
      assert.deepEqual(plain(second.progress), plain(first.progress));
    }
    // 消し切っていない回では、何も変えない
    const progress = S.empty().progress;
    for (const s of [E.create({ seed: 1, mode, island: 1 }), E.apply(state, { type: 'next' }).state]) {
      assert.deepEqual(plain(P.addStars(progress, s)), { progress: plain(progress), stars: 0, crown: false, better: false, score: 0, scoreBetter: false, islandScore: 0 });
    }
  }
  assert.ok(values[0] < 3 && values[1] === 4, `低い★の場面がない：${values}`);
});

test('8節：保存の★がおかしいところだけ0になる。ほかの★とかけらは残る', () => {
  const raw = { normal: [[5, -1, 1.5, '3', null, 4, 1]], dopa: [[2, 3, {}, true, 99, 0, 0, 0, 0, 4, 4, 4]] };
  const want = { normal: [[0, 0, 0, 0, 0, 4, 1, 0, 0, 0]], dopa: [[2, 3, 0, 0, 0, 0, 0, 0, 0, 4]] };
  // どの島の行も同じに確かめる（2つめから先は、行を並べかえた別の中身）
  for (const key of MODES) {
    for (let k = 1; k < N; k += 1) {
      raw[key].push([...raw[key][0]].reverse());
      want[key].push(Array.from({ length: 10 }, (_, i) => {
        const v = raw[key][k][i];
        return Number.isInteger(v) && v >= 0 && v <= 4 ? v : 0;
      }));
    }
  }
  const progress = { ...S.empty().progress, shards: 77, stars: raw };
  const read = S.parse(S.serialize({ ...S.empty(), progress }));
  assert.equal(read.broken, false);
  assert.equal(read.data.progress.shards, 77);
  assert.deepEqual(plain(read.data.progress.stars), want);
});

// ==========================================================================
// D-068：セーブポイント（始め直す面・「セーブ！」・6面めから始めた回）
// ==========================================================================
const play = (state, m) => E.apply(state, { type: 'move', id: m.id, to: m.to }).state;

// 出さずに、空いた所へ置くだけの1手（なければ null）
function idleMove(state) {
  for (const b of state.board.blocks) {
    const to = B.reach(state.board, b.id).find((p) => !p.exit && (p.x !== b.x || p.y !== b.y));
    if (to) return { type: 'move', id: b.id, to: { x: to.x, y: to.y } };
  }
  return null;
}

// from 面から始めて、解き方どおりに stage 面の始めまで進む
function walk(mode, from, stage, onEvents = () => {}, island = 1) {
  let state = E.create({ seed: stage * 31 + from, mode, island, stage: from });
  while (state.stage < stage) {
    for (const m of answer(mode, state.stage, island).moves) state = play(state, m);
    assert.equal(state.phase, 'clear', `${state.stage}面`);
    const r = E.apply(state, { type: 'next' });
    onEvents(r.events, state, r.state);
    state = r.state;
  }
  return state;
}

// stage 面の始めの回を、失敗の形にする
const FAILS = {
  // 手数が残っているのに「おわる」
  play: (state) => state,
  // 残り1個まで解いて、置き直しで手数を使い切る（ハンマーで消せるので、止まる）
  stuck: (state) => {
    let s = state;
    for (const m of answer('normal', s.stage, s.island).moves.slice(0, -1)) s = play(s, m);
    for (let i = 0; i < 300 && s.phase === 'play'; i += 1) s = E.apply(s, idleMove(s)).state;
    return s;
  },
  // 持っているアイテムを使い切ってから、置き直しを続けて、消し切れなくする（「ここまで！」）
  over: (state) => {
    let s = state;
    for (const [item, have] of Object.entries(state.items)) {
      for (let n = 0; n < have; n += 1) {
        const block = s.board.blocks[0];
        s = E.apply(s, { type: 'item', item, x: block.x, y: block.y, dir: 'row' }).state;
      }
    }
    for (let i = 0; i < 300 && s.phase === 'play'; i += 1) s = E.apply(s, idleMove(s) || { type: 'giveUp' }).state;
    return s;
  },
};

test('D-068：失敗したら、1〜5面めは1面め、6〜10面めは6面めから始め直す（手数の残る「おわる」・手数0・「ここまで！」。6面めから始めた回でも）。失っても★・スコア・かけらは減らない', () => {
  for (const island of NUMBERS) {
  const reached = { play: 0, stuck: 0, over: 0 };
  for (let stage = 1; stage <= 10; stage += 1) {
    for (const from of stage >= SAVE_STAGE ? [1, SAVE_STAGE] : [1]) {
      let progress = S.empty().progress;
      const start = walk('normal', from, stage, (events, before) => {
        progress = P.addStars(progress, before).progress;
      }, island);
      assert.equal(E.view(start).result, null);
      for (const [name, fail] of Object.entries(FAILS)) {
        const stopped = fail(start);
        const where = `島${island} ${from}面めから ${stage}面 ${name}`;
        assert.equal(stopped.phase, name, where);
        const end = E.apply(stopped, { type: 'giveUp' }).state;
        const { result } = E.view(end);
        assert.deepEqual([result.cleared, result.stage, result.restart], [false, stage, halfOf(stage)], where);
        assert.equal(result.reason, { play: 'giveUp', stuck: 'noMoves', over: 'hopeless' }[name], where);
        reached[name] += 1;
        const added = P.addRun(progress, end);
        assert.deepEqual([plain(added.progress.stars), plain(added.progress.scores), plain(added.progress.shown)], [plain(progress.stars), plain(progress.scores), plain(progress.shown)], where);
        assert.equal(added.progress.shards, progress.shards + result.shards, where);
        // 始め直す面を、そのまま create に渡すと、その面が始めの数のアイテムで始まる
        const again = E.view(E.create({ seed: 1, mode: 'normal', island: end.island, stage: result.restart }));
        assert.deepEqual([again.stage, again.streak.now, again.score.run], [halfOf(stage), 0, 0], where);
        assert.deepEqual(Array.from(again.items, (i) => i.left), [1, 0, 0], where);
      }
    }
  }
  assert.deepEqual(reached, { play: 15, stuck: 15, over: 15 });
  // クリアした回と、ドパモードは null。island を省いた回は、島1の回と同じ（T-505 で前の形の回を消した）
  for (const from of [1, SAVE_STAGE]) {
    let state = walk('normal', from, 10, () => {}, island);
    for (const m of answer('normal', 10, island).moves) state = play(state, m);
    const { result } = E.view(E.apply(state, { type: 'next' }).state);
    assert.deepEqual([result.cleared, result.restart, result.grades.length, result.stage], [true, null, 11 - from, 10], `${from}`);
  }
  }

  for (let stage = 1; stage <= 10; stage += 1) {
    const end = E.apply(E.create({ seed: 1, mode: 'dopa', island: 1, stage }), { type: 'giveUp' }).state;
    assert.equal(E.view(end).result.restart, null, `dopa ${stage}`);
  }
  for (const mode of MODES) {
    const end = E.apply(E.create({ seed: 1, mode }), { type: 'giveUp' }).state;
    assert.deepEqual([end.island, E.view(end).stages, E.view(end).result.restart], [1, 10, mode === 'normal' ? 1 : null], mode);
  }
});

test('D-068：「セーブ！」の印は、通常で5面めから6面めへ進んだときだけ。続けて入れば、アイテムとれんぞくを持ち越す', () => {
  const got = [];
  for (const [mode, from] of [['normal', 1], ['normal', SAVE_STAGE], ['dopa', 1], ['dopa', SAVE_STAGE]]) {
    const marked = [];
    walk(mode, from, 10, (events, before, after) => {
      for (const e of events) {
        if (e.type !== 'stageStarted') continue;
        if ('save' in e) marked.push([e.stage, e.save]);
      }
      assert.deepEqual([plain(after.items), plain(after.streak)], [plain(before.items), plain(before.streak)], `${mode} ${before.stage}面のあと`);
    });
    got.push(marked);
  }
  assert.deepEqual(got, [[[6, true]], [], [], []]);
  // 途中の面から始めた回（from.stage）でも、印が付くのは、通常で6面めに入るときだけ。island を省いても同じ
  for (const [mode, island] of [['normal', 1], ['normal', undefined], ['dopa', 1]]) {
    for (let stage = 1; stage < 10; stage += 1) {
      let s = E.create({ seed: 1, mode, island, from: { stage } });
      for (const b of Array.from(s.board.blocks)) {
        if (s.phase !== 'play') break;
        s = E.apply({ ...s, items: { hammer: 99, bomb: 0, rocket: 0 } }, { type: 'item', item: 'hammer', x: b.x, y: b.y }).state;
      }
      assert.equal(s.phase, 'clear', `${mode} ${stage}`);
      const events = E.apply(s, { type: 'next' }).events;
      assert.equal(events.some((e) => 'save' in e), mode === 'normal' && stage === SAVE_STAGE - 1, `${mode} ${stage}`);
    }
  }
});

test('D-068・11.6節：6面めから始めた途中の回は、書いて読むと同じ形で残り、続けて10面めを消し切れる（版は5、保存の format は2のまま）', () => {
  let state = E.create({ seed: 12, mode: 'normal', island: 1, stage: SAVE_STAGE });
  assert.equal(state.v, 5);
  let reloads = 0;
  const round = () => {
    const text = S.serialize({ ...S.empty(), runs: { normal: state, dopa: null }, mode: 'normal' });
    assert.equal(JSON.parse(text).format, 2);
    const read = S.parse(text);
    assert.deepEqual([read.broken, plain(read.data.runs.normal)], [false, plain(state)], `${state.stage}面 ${state.phase}`);
    state = read.data.runs.normal;
    reloads += 1;
  };
  for (let stage = SAVE_STAGE; stage <= 10; stage += 1) {
    round();
    for (const m of answer('normal', stage).moves) {
      state = play(state, m);
      round();
    }
    state = E.apply(state, { type: 'next' }).state;
  }
  assert.deepEqual([E.view(state).result.cleared, E.view(state).result.grades.length], [true, 5]);
  assert.ok(reloads > 30, `${reloads}`);
});

// ==========================================================================
// D-069・D-070(7)：★とスコアを別々に残す
// ==========================================================================
test('D-070(7)：★とスコアは別々に、高いほうが残る（★だけ上がる・スコアだけ上がる・両方下がる・同じ）。何度呼んでも同じで、ほかの面・モード・島は変わらない', () => {
  const two = manyIslands();
  const M = two.config.islands.length;
  const clearOf = (mode, island, stage, from) => {
    let state = two.engine.create({ seed: 1, mode, island, stage: mode === 'dopa' ? stage : 1, from });
    for (const m of answer(mode, stage, island).moves) state = two.engine.apply(state, { type: 'move', id: m.id, to: m.to }).state;
    assert.equal(state.phase, 'clear');
    return state;
  };
  const states = Array.from({ length: M }, (_, i) => i + 1).flatMap((k) => {
    const spare = answer('normal', 3, k).moves.length;
    return [clearOf('dopa', k, k % 2 ? 4 : 7), clearOf('normal', k, 3, { stage: 3, movesLeft: spare + (k % 2 ? 0 : 9) })];
  });
  let cases = 0;
  for (const state of states) {
    const { mode, island, stage } = two.engine.view(state);
    const { score, stars, crown } = two.engine.view(state).clear;
    const value = crown ? 4 : stars;
    assert.ok(score > 0, `${mode} ${stage}`);
    const rows = (value) => Array.from({ length: M }, (_, i) => Array(10).fill(value(i)));
    const filled = () => ({ normal: rows((i) => 1 + (i % 4)), dopa: rows((i) => 1 + ((i + 2) % 4)) });
    const points = () => ({ normal: rows((i) => 111 * (i + 1)), dopa: rows((i) => 111 * (i + 1) + 333) });
    for (const oldStar of [0, value - 1, value, Math.min(4, value + 1)]) {
      for (const oldScore of [0, score - 1, score, score + 5000]) {
        const progress = { ...two.save.empty().progress, shards: 9, stars: filled(), scores: points() };
        progress.stars[mode][island - 1][stage - 1] = oldStar;
        progress.scores[mode][island - 1][stage - 1] = oldScore;
        const before = plain(progress);
        const first = two.progress.addStars(progress, state);
        assert.deepEqual(plain(progress), before, '渡した progress を書き換えた');
        const want = plain(before);
        want.stars[mode][island - 1][stage - 1] = Math.max(oldStar, value);
        want.scores[mode][island - 1][stage - 1] = Math.max(oldScore, score);
        const where = `${mode} 島${island} ${stage}面 ★${oldStar}→${value} ${oldScore}→${score}`;
        assert.deepEqual(plain(first.progress), want, where);
        const sum = total(want.scores[mode][island - 1]);
        assert.deepEqual([first.stars, first.crown, first.better, first.score, first.scoreBetter, first.islandScore], [stars, crown, value > oldStar, score, score > oldScore, sum], where);
        const second = two.progress.addStars(first.progress, state);
        assert.deepEqual([plain(second.progress), second.better, second.scoreBetter, second.islandScore], [want, false, false, sum], where);
        const map = plain(two.progress.map(first.progress, mode));
        assert.deepEqual(map.islands.map((i) => i.score), want.scores[mode].map(total), where);
        assert.deepEqual(map.islands.map((i) => i.stages.map((x) => x.score)), want.scores[mode], where);
        assert.deepEqual(plain(two.progress.view(first.progress).scores), { normal: total(want.scores.normal.map(total)), dopa: total(want.scores.dopa.map(total)) }, where);
        cases += 1;
      }
    }
  }
  assert.ok(cases >= 30 * M, `${cases}`);
});

// ==========================================================================
// D-069・D-070(8)：「しまの スコア」（上がった面・新記録）と、混ぜた通し
// ==========================================================================
// 面の★とスコア、前にクリアしたときのスコアを、イベントだけから別に数えて、addRun の island とくらべる。
// 回は、アイテムでこわす・むだな置き直し（スコアが下がる）・途中でやめる、を混ぜる
test('D-069・D-070(8)：1面め・6面めから、両方のモードを混ぜて、ステージ1つにつき1,200回。島のスコア・上がった面・新記録・かけらが、別に数えた値と合う（保存の読み直しもはさむ）', () => {
  const rng = Dopa.rng.create('island-score');
  let data = S.empty();
  let shards = 0;
  let bestStars = {};
  let best = {};
  let shown = {};
  let failRaised = {}; // 失敗した回で上がって、まだ印の付いていない面
  const reset = () => {
    data = S.empty();
    shards = 0;
    for (const mode of MODES) {
      bestStars[mode] = NUMBERS.map(zeros);
      best[mode] = NUMBERS.map(zeros);
      shown[mode] = NUMBERS.map(zeros);
      failRaised[mode] = NUMBERS.map(() => new Set());
    }
  };
  const clearedOn = NUMBERS.map(() => 0); // 島ごとの、クリアした回の数
  const seen = { first: 0, again: 0, record: 0, noRecord: 0, up: 0, noUp: 0, failed: 0, fromSave: 0, markedAfterFail: 0, reloads: 0 };
  reset();
  for (let n = 0; n < 1200 * N; n += 1) {
    if (n % (100 * N) === 0) reset();
    const mode = rng.pick(MODES);
    const openIslands = Array.from(P.map(data.progress, mode).islands).filter((i) => i.open);
    const target = rng.int(2) ? openIslands[openIslands.length - 1] : rng.pick(openIslands);
    const k = target.island - 1;
    const opens = target.stages.filter((x) => x.open).map((x) => x.stage);
    const from = rng.int(3) ? opens[opens.length - 1] : rng.pick(Array.from(opens));
    const stopAt = rng.int(3) === 0 ? from + rng.int(11 - from) : 0;
    const clumsy = rng.int(5); // この回の下手さ
    let state = E.create({ seed: n, mode, island: k + 1, stage: from, progress: data.progress });
    assert.equal(state.stage, from);
    if (from === SAVE_STAGE) seen.fromSave += 1;
    const apply = (action) => {
      const r = E.apply(state, action);
      state = r.state;
      for (const e of r.events) {
        if (e.type === 'stageRated') {
          const at = state.stage - 1;
          bestStars[mode][k][at] = Math.max(bestStars[mode][k][at], valueOf(e.label));
          if (e.score > best[mode][k][at]) {
            best[mode][k][at] = e.score;
            failRaised[mode][k].add(at);
          }
          data.progress = P.addStars(data.progress, state).progress;
        }
      }
      return r;
    };
    while (state.phase !== 'result') {
      const { stage } = state;
      if (stage === stopAt) {
        apply({ type: 'giveUp' });
        break;
      }
      const moves = answer(mode, stage, k + 1).moves;
      if (rng.int(5) < clumsy) {
        const block = rng.pick(Array.from(state.board.blocks));
        if (mode === 'dopa') apply({ type: 'item', item: 'bomb', x: block.x, y: block.y });
        else if (state.items.hammer > 0) apply({ type: 'item', item: 'hammer', x: block.x, y: block.y });
      }
      // むだな置き直し（置いて、元へもどす）。手数に余りがあるときだけ
      if (mode === 'normal' && state.phase === 'play' && state.movesLeft >= moves.length + 2 && rng.int(5) < clumsy) {
        const idle = idleMove(state);
        if (idle) {
          const was = state.board.blocks.find((b) => b.id === idle.id);
          apply(idle);
          apply({ type: 'move', id: idle.id, to: { x: was.x, y: was.y } });
        }
      }
      for (const m of moves) {
        if (state.phase !== 'play') break;
        if (state.board.blocks.some((b) => b.id === m.id)) apply({ type: 'move', id: m.id, to: m.to });
      }
      if (state.phase !== 'clear') {
        apply({ type: 'giveUp' });
        break;
      }
      apply({ type: 'next' });
    }
    const { result } = E.view(state);
    shards += result.shards;
    const kept = plain(data.progress);
    const added = P.addRun(data.progress, state);
    assert.deepEqual(plain(data.progress), kept, '渡した progress を書き換えた');
    const cleared = result.cleared;
    const score = total(best[mode][k]);
    const before = total(shown[mode][k]);
    const want = {
      island: k + 1,
      label: `ステージ ${k + 1}`,
      cleared,
      stages: best[mode][k].map((points, j) => ({
        stage: j + 1,
        stars: Math.min(3, bestStars[mode][k][j]),
        crown: bestStars[mode][k][j] > 3,
        score: points,
        up: cleared && shown[mode][k][j] > 0 && points > shown[mode][k][j],
      })),
      score,
      before,
      record: cleared && before > 0 && score > before,
      gold: bestStars[mode][k].every((v) => v >= 3),
    };
    assert.deepEqual(plain(added.island), want, `${n}回め ${mode} ${from}面から`);
    if (cleared) {
      clearedOn[k] += 1;
      seen[before ? 'again' : 'first'] += 1;
      if (before) seen[want.record ? 'record' : 'noRecord'] += 1;
      if (before) seen[want.stages.some((x) => x.up) ? 'up' : 'noUp'] += 1;
      if (want.stages.some((x, j) => x.up && failRaised[mode][k].has(j) && (j + 1 < from))) seen.markedAfterFail += 1;
      shown[mode][k] = [...best[mode][k]];
      failRaised[mode][k].clear();
    } else seen.failed += 1;
    data.progress = added.progress;
    assert.equal(data.progress.shards, shards, `${n}回め：かけら`);
    // 遊んでいない島の行も、毎回くらべる
    assert.deepEqual(plain(data.progress.scores[mode]), best[mode]);
    assert.deepEqual(plain(data.progress.shown[mode]), shown[mode]);
    for (const m of MODES) {
      assert.deepEqual(Array.from(P.map(data.progress, m).islands, (i) => i.score), best[m].map(total));
      assert.equal(P.view(data.progress).scores[m], total(best[m].map(total)));
    }
    if (rng.int(6) === 0) {
      const read = S.parse(S.serialize(data));
      assert.deepEqual([read.broken, plain(read.data)], [false, plain(data)]);
      data = read.data;
      seen.reloads += 1;
    }
  }
  assert.ok(Object.values(seen).every((v) => v > 10), JSON.stringify(seen));
  assert.ok(clearedOn.every((v) => v > 30), `どの島もクリアしている：${clearedOn}`);
});

test('D-070(7)・11.6節：scores・shown がない保存も、長さや中身のおかしい保存も読めて、ほかの面・★・かけらは残る', () => {
  // ★の行は島の数だけ（2つめから先の行は、別の中身）
  const stars = {
    normal: NUMBERS.map((k) => (k === 1 ? [3, 3, 3, 3, 3, 2, 0, 0, 0, 0] : Array(10).fill(k % 4 || 4))),
    dopa: NUMBERS.map((k) => (k === 1 ? [4, 0, 0, 0, 0, 0, 0, 0, 0, 0] : Array(10).fill((k + 1) % 4 || 4))),
  };
  const blank = () => padRows([]);
  const text = (extra) => JSON.stringify({ format: 2, progress: { shards: 77, stars, ...extra }, sound: true });
  const none = S.parse(text({}));
  assert.equal(none.broken, false);
  assert.deepEqual([plain(none.data.progress.scores), plain(none.data.progress.shown)], [{ normal: blank(), dopa: blank() }, { normal: blank(), dopa: blank() }]);
  assert.deepEqual([plain(none.data.progress.stars), none.data.progress.shards], [stars, 77]);
  const odd = [10, -1, 1.5, '30', null, 40, {}, true, 1e300, 90];
  const cleaned = [10, 0, 0, 0, 0, 40, 0, 0, 0, 90];
  for (const key of ['scores', 'shown']) {
    for (const [table, want] of [
      [{ normal: [odd], dopa: [[5]] }, { normal: padRows([cleaned]), dopa: padRows([[5, 0, 0, 0, 0, 0, 0, 0, 0, 0]]) }],
      [{ normal: NUMBERS.map(() => odd) }, { normal: NUMBERS.map(() => cleaned), dopa: blank() }],
      // 長すぎる行は面の数まで、島の数より多い行は落とす
      [{ normal: [Array(30).fill(7), ...Array(N).fill(Array(10).fill(9))] }, { normal: padRows([Array(10).fill(7), ...Array(N - 1).fill(Array(10).fill(9))]), dopa: blank() }],
      [{ normal: 'x', dopa: [null] }, { normal: blank(), dopa: blank() }],
      [5, { normal: blank(), dopa: blank() }],
      [null, { normal: blank(), dopa: blank() }],
    ]) {
      const read = S.parse(text({ [key]: table }));
      assert.equal(read.broken, false);
      assert.deepEqual(plain(read.data.progress[key]), want, `${key} ${JSON.stringify(table)}`);
      assert.deepEqual([plain(read.data.progress.stars), read.data.progress.shards], [stars, 77]);
      P.map(read.data.progress, 'normal');
      P.view(read.data.progress);
    }
  }
});
