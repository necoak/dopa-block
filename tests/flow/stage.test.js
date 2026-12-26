'use strict';
// ステージ制（持ち主：qa）。期待値は docs/stage-plan.md 3・4・8節と、docs/api.md 11節・D-061〜D-064 から決める。
// T-501・T-502（エンジン）の分。画面がいつ呼ぶかは、ここでは api.md 11.6節の表のとおりに真似る。
//
// saved-v1.json は、ステージ制の前の版（3f5e16a。試遊中の版）のエンジンと src/ui/saved.js で書いた保存。

const test = require('./thread.js')(__filename); // 別のスレッドで走る（./thread.js）
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadEngine } = require('../helpers/engine.js');
const G = require('./grid.js');
const { solve } = require('./solver.js');
const D = require('./design.js');

const Dopa = loadEngine();
const B = Dopa.board;
const E = Dopa.engine;
const P = Dopa.progress;
const S = Dopa.save;
const plain = (v) => structuredClone(v);
const MODES = ['normal', 'dopa'];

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
const shapeOf = ({ w, h, exits, blocks }) => ({
  w,
  h,
  exits: exits.map(({ color, side, at, len }) => [color, side, at, len]),
  blocks: blocks.map(({ id, color, x, y, w: bw, h: bh }) => [id, color, x, y, bw, bh]),
});

test('3節・D-061：面の盤は決まっていて、シード・持ち物・かけらによらず、同じ盤・同じ向き・同じ色。通常は1面めから、ドパモードは選んだ面から', () => {
  for (const mode of MODES) {
    const ids = Array.from(Dopa.boards.islands[0][mode]);
    assert.equal(ids.length, 10);
    const want = ids.map((id) => shapeOf(plain(B.fromData(boardData(mode, id)))));
    for (let seed = 0; seed < 40; seed += 1) {
      const options = { seed: seed * 7919, mode, island: 1, startItems: ['rocket', 'bomb'], progress: { ...S.empty().progress, shards: seed % 2 ? 9000 : 0 } };
      const state = E.create(options);
      assert.deepEqual(plain(state.boards), ids.map((id) => ({ id, flip: false, colors: null })), `seed ${seed}`);
      assert.equal(E.view(state).stage, 1);
      const at = 1 + (seed % 10);
      const picked = E.create({ ...options, stage: at });
      assert.equal(E.view(picked).stage, mode === 'dopa' ? at : 1, `stage ${at}`);
      assert.deepEqual(shapeOf(plain(E.view(picked).board)), want[mode === 'dopa' ? at - 1 : 0], `seed ${seed}`);
    }
    for (const bad of [0, 11, -1, 1.5, '3', null, NaN]) assert.equal(E.view(E.create({ seed: 1, mode, island: 1, stage: bad })).stage, 1, `stage ${bad}`);
    for (const bad of [0, 2, -1, 1.5, '1', null]) assert.equal(E.view(E.create({ seed: 1, mode, island: bad })).island, 1, `island ${bad}`);
  }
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

test('3節：通常の島は、1面めから10面を続けて遊んで結果に着く。アイテムとれんぞくは持ち越し、手数は面ごと', () => {
  let state = E.create({ seed: 5, mode: 'normal', island: 1, startItems: ['hammer'] });
  let progress = S.empty().progress;
  let total = 0; // 出したブロックの数
  let streak = 0; // れんぞく。1個出すたびに1つ増え、出さない置き直しで0にもどる。面をまたいで続く（企画書「れんぞく」）
  let best = 0;
  for (let stage = 1; stage <= 10; stage += 1) {
    const data = boardData('normal', Dopa.boards.islands[0].normal[stage - 1]);
    const v = E.view(state);
    assert.deepEqual([v.stage, v.stages, v.moves.left, v.island, v.islands, v.islandLabel], [stage, 10, D.startMovesOf(data.par), 1, 1, 'はじまりの しま']);
    assert.deepEqual([v.streak.now, v.streak.best], [streak, best], `${stage}面の始めのれんぞく`);
    assert.equal(v.items.find((i) => i.key === 'hammer').left >= 1, true, '使っていないハンマーが残る');
    for (const m of answer('normal', stage).moves) {
      const count = state.board.blocks.length;
      state = E.apply(state, { type: 'move', id: m.id, to: m.to }).state;
      streak = state.board.blocks.length < count ? streak + 1 : 0;
      best = Math.max(best, streak);
    }
    assert.equal(state.phase, 'clear', `${stage}面`);
    total += data.blocks.length;
    progress = P.addStars(progress, state).progress;
    state = E.apply(state, { type: 'next' }).state;
  }
  const v = E.view(state);
  assert.deepEqual([v.phase, v.result.cleared, v.result.stage, v.result.bestStreak, v.result.grades.length], ['result', true, 10, best, 10]);
  assert.ok(best > 15 && total > 150, `面をまたいで続いていない：${best}`);
  const added = P.addRun(progress, state);
  assert.deepEqual(
    [added.progress.records.clears, added.progress.records.bestStage, added.progress.shards, added.gained > 0],
    [1, 10, v.result.shards, true],
  );
  assert.deepEqual(plain(added.progress.stars), plain(progress.stars), 'かけらを足しても★は残る');
  const island = P.map(added.progress, 'normal').islands[0];
  assert.deepEqual([island.cleared, island.stars >= 20, P.map(added.progress, 'dopa').islands[0].cleared], [true, true, false]);
});

test('3節：ドパモードは、1面めからも6面めからも、タップだけで島の終わりに着く（どの順でも）', () => {
  const rng = Dopa.rng.create('stage-dopa');
  for (let seed = 0; seed < 60; seed += 1) {
    const from = [1, 6, 10][seed % 3];
    let state = E.create({ seed, mode: 'dopa', island: 1, stage: from });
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

test('8節：前の版（3f5e16a）で書いた保存から、かけら・音・始めのアイテムを引き継ぐ。何度読んで書いても増えも減りもしない', () => {
  assert.deepEqual(V1.map((f) => JSON.parse(f.text).format), [1, 1, 1, 1, 1]);
  assert.ok(V1.some((f) => f.shards > 6600 && !f.sound && f.startItems.includes('rocket')), '見本が、始めの値と区別できない');
  for (const f of V1) {
    let read = S.parse(f.text);
    assert.equal(read.broken, false, f.name);
    const want = plain(S.empty());
    want.progress.shards = f.shards;
    want.sound = f.sound;
    want.startItems = f.startItems;
    assert.deepEqual(plain(read.data), want, f.name);
    for (let i = 0; i < 3; i += 1) read = S.parse(S.serialize(read.data));
    assert.deepEqual(plain(read.data), want, `${f.name}：書き直したあと`);
    // 引き継いだところから島の回を1つ終える。足されるのは、その回の分だけ
    let state = E.create({ seed: 1, mode: 'normal', island: 1, startItems: read.data.startItems, progress: read.data.progress });
    for (const m of answer('normal', 1).moves) state = E.apply(state, { type: 'move', id: m.id, to: m.to }).state;
    state = E.apply(E.apply(state, { type: 'next' }).state, { type: 'giveUp' }).state;
    const added = P.addRun(read.data.progress, state);
    assert.deepEqual([added.progress.shards, added.gained > 0], [f.shards + E.view(state).result.shards, true], f.name);
  }
});

// 面を2つ進んだところの、島の回
function midRun(mode, seed = 3) {
  let state = E.create({ seed, mode, island: 1, stage: mode === 'dopa' ? 4 : 1 });
  for (let k = 0; k < 2; k += 1) {
    for (const m of answer(mode, state.stage).moves) state = E.apply(state, { type: 'move', id: m.id, to: m.to }).state;
    state = E.apply(state, { type: 'next' }).state;
  }
  const m = answer(mode, state.stage).moves[0];
  return E.apply(state, { type: 'move', id: m.id, to: m.to }).state;
}

test('11.6節：途中の回はモードごと。片方がだめでも、もう片方・かけら・★は残る', () => {
  const runs = { normal: midRun('normal'), dopa: midRun('dopa') };
  const progress = { ...S.empty().progress, shards: 321, stars: { normal: [[3, 4, 0, 0, 0, 0, 0, 0, 0, 0]], dopa: [[0, 0, 0, 2, 1, 0, 0, 0, 0, 0]] } };
  const data = { ...S.empty(), progress, runs, mode: 'dopa' };
  const whole = S.parse(S.serialize(data));
  assert.deepEqual([whole.broken, plain(whole.data)], [false, plain(data)]);
  // 続きから：読み直した回は、同じ操作で同じ出来事になる
  for (const mode of MODES) {
    const m = answer(mode, runs[mode].stage).moves[1];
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
    知らない島: (run) => ({ ...plain(run), island: 2 }),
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
});

test('11.6節：島の回の保存をどう壊しても parse は例外を投げない。残した回は、そのまま遊んで結果に着く', () => {
  const rng = Dopa.rng.create('stage-fuzz');
  const BAD = [null, -1, 0, 1, 2, 7, 11, 99, 1.5, 1e300, '', 'x', 'clear', 'stuck', 'over', 'play', 'result', 'dopa', 'normal', true, false, [], {}];
  const base = JSON.stringify({ ...S.empty(), runs: { normal: midRun('normal'), dopa: midRun('dopa') }, mode: 'normal' });
  let kept = 0;
  let dropped = 0;
  for (let n = 0; n < 4000; n += 1) {
    const data = JSON.parse(base);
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
  const best = { normal: Array(10).fill(0), dopa: Array(10).fill(0) };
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
        best[mode][at] = Math.max(best[mode][at], valueOf(e.label));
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
  for (let step = 0; step < 6000; step += 1) {
    const mode = rng.pick(MODES);
    if (!data.runs[mode] || rng.int(150) === 0) {
      const other = plain(data.runs[mode === 'normal' ? 'dopa' : 'normal']);
      if (data.runs[mode]) {
        if (data.runs[mode].phase === 'clear') act(mode, { type: 'next' });
        if (data.runs[mode]) act(mode, { type: 'giveUp' });
      }
      const open = P.map(data.progress, mode).islands[0].stages.filter((s) => s.open);
      data.runs[mode] = E.create({ seed: step, mode, island: 1, stage: rng.pick(Array.from(open)).stage, progress: data.progress });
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
  assert.deepEqual(plain(data.progress.stars), { normal: [best.normal], dopa: [best.dopa] });
  assert.ok(tally.runs > 30 && tally.ended > 20 && tally.clears > 100 && tally.reloads > 100, JSON.stringify(tally));
});

// ==========================================================================
// 11.5節：★と地図（島が2つある作りものの config で）
// ==========================================================================
function twoIslands() {
  const two = loadEngine();
  two.config.islands.push({ ...two.config.islands[0], key: 'fake', label: 'ふたつめの しま' });
  two.boards.islands.push(two.boards.islands[0]);
  return two;
}

test('3・4節：次の島は前の島の10面めで開く（★の数では止めない）。ドパモードは次の面だけ。10面とも★3つで金の旗', () => {
  const two = twoIslands();
  const map = (mode, one, second = []) => {
    const pad = (list) => Array.from({ length: 10 }, (_, i) => list[i] || 0);
    const stars = { normal: [pad([]), pad([])], dopa: [pad([]), pad([])] };
    stars[mode] = [pad(one), pad(second)];
    return plain(two.progress.map({ ...S.empty().progress, stars }, mode));
  };
  const opens = (m) => m.islands.map((i) => i.stages.filter((s) => s.open).map((s) => s.stage));
  for (const mode of MODES) {
    assert.deepEqual(opens(map(mode, [])), [[1], []]);
    assert.deepEqual(map(mode, []).now, { island: 1, stage: 1 });
  }
  assert.deepEqual(opens(map('dopa', [1, 1, 1])), [[1, 2, 3, 4], []]);
  assert.deepEqual(map('dopa', [1, 1, 1]).now, { island: 1, stage: 4 });
  assert.deepEqual(opens(map('normal', [1, 1, 1])), [[1], []]);
  assert.deepEqual(map('normal', [1, 1, 1]).now, { island: 1, stage: 1 });
  // 9面まで★3つでも、10面めがまだなら、次の島は開かない。10面めが★1つなら開く
  assert.equal(map('dopa', Array(9).fill(4)).islands[1].open, false);
  const cleared = map('dopa', Array(10).fill(1));
  assert.deepEqual([cleared.islands[1].open, cleared.islands[0].cleared, cleared.islands[0].gold, cleared.now], [true, true, false, { island: 2, stage: 1 }]);
  assert.deepEqual(map('normal', Array(10).fill(1)).now, { island: 2, stage: 1 });
  assert.equal(map('normal', [...Array(9).fill(4), 2]).islands[0].gold, false);
  const gold = map('normal', [...Array(9).fill(4), 3]);
  assert.deepEqual([gold.islands[0].gold, gold.islands[0].stars, gold.islands[0].starsMax, gold.islands[1].stars], [true, 30, 30, 0]);
  assert.deepEqual(gold.islands[0].stages[0], { stage: 1, open: true, cleared: true, stars: 3, crown: true });
  assert.deepEqual(map('normal', Array(10).fill(4), Array(10).fill(3)).now, { island: 2, stage: 1 });
  // モードは別々
  const one = { ...S.empty().progress, stars: { normal: [Array(10).fill(3), Array(10).fill(0)], dopa: [Array(10).fill(0), Array(10).fill(0)] } };
  assert.deepEqual(plain(two.progress.map(one, 'dopa')).islands.map((i) => i.open), [true, false]);
  // 2つめの島の面は、通しの番号で記録に残る
  let state = two.engine.create({ seed: 1, mode: 'normal', island: 2 });
  for (const m of answer('normal', 1).moves) state = two.engine.apply(state, { type: 'move', id: m.id, to: m.to }).state;
  assert.equal(two.progress.addStars(one, state).progress.stars.normal[1][0], valueOf(two.engine.view(state).clear.label));
  state = two.engine.apply(two.engine.apply(state, { type: 'next' }).state, { type: 'giveUp' }).state;
  assert.equal(two.progress.addRun(one, state).progress.records.bestStage, 12);
  // 島が増えても、前の保存の★は残り、増えた島は0
  const grown = two.save.parse(S.serialize({ ...S.empty(), progress: { ...S.empty().progress, stars: { normal: [Array(10).fill(2)], dopa: [Array(10).fill(1)] } } }));
  assert.deepEqual(plain(grown.data.progress.stars), { normal: [Array(10).fill(2), Array(10).fill(0)], dopa: [Array(10).fill(1), Array(10).fill(0)] });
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
      assert.deepEqual(plain(P.addStars(progress, s)), { progress: plain(progress), stars: 0, crown: false, better: false });
    }
  }
  assert.ok(values[0] < 3 && values[1] === 4, `低い★の場面がない：${values}`);
});

test('8節：保存の★がおかしいところだけ0になる。ほかの★とかけらは残る', () => {
  const progress = { ...S.empty().progress, shards: 77, stars: { normal: [[5, -1, 1.5, '3', null, 4, 1]], dopa: [[2, 3, {}, true, 99, 0, 0, 0, 0, 4, 4, 4]] } };
  const read = S.parse(S.serialize({ ...S.empty(), progress }));
  assert.equal(read.broken, false);
  assert.equal(read.data.progress.shards, 77);
  assert.deepEqual(plain(read.data.progress.stars), { normal: [[0, 0, 0, 0, 0, 4, 1, 0, 0, 0]], dopa: [[2, 3, 0, 0, 0, 0, 0, 0, 0, 4]] });
});
