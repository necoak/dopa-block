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

test('3節・D-061・D-068：面の盤は決まっていて、シード・持ち物・かけらによらず、同じ盤・同じ向き・同じ色。通常は1面めか6面めから、ドパモードは選んだ面から', () => {
  assert.equal(Dopa.config.halfStages, 5);
  for (const island of Dopa.config.islands) for (const mode of MODES) assert.equal(island[mode].length % Dopa.config.halfStages, 0, `${island.key} ${mode}`);
  for (const mode of MODES) {
    const ids = Array.from(Dopa.boards.islands[0][mode]);
    assert.equal(ids.length, 10);
    const want = ids.map((id) => shapeOf(plain(B.fromData(boardData(mode, id)))));
    for (let seed = 0; seed < 40; seed += 1) {
      const rich = seed % 2 === 1; // 模型が全部できていて、始めのアイテムを2つ選べる
      const options = { seed: seed * 7919, mode, island: 1, startItems: ['rocket', 'bomb'], progress: { ...S.empty().progress, shards: rich ? 9000 : 0 } };
      const state = E.create(options);
      assert.deepEqual(plain(state.boards), ids.map((id) => ({ id, flip: false, colors: null })), `seed ${seed}`);
      assert.equal(E.view(state).stage, 1);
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
    for (const bad of [0, 11, -1, 1.5, 6.5, '3', '6', null, NaN, undefined, {}]) assert.equal(E.view(E.create({ seed: 1, mode, island: 1, stage: bad })).stage, 1, `stage ${bad}`);
    for (const bad of [0, 2, -1, 1.5, '1', null]) assert.equal(E.view(E.create({ seed: 1, mode, island: bad })).island, 1, `island ${bad}`);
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

test('D-074・D-075：画面に出すステージの名前は、できている分と作っていない分を通して「ステージ 1」〜「ステージ 5」。進み具合と結果にも同じ名前が出て、「しま」「ちず」がない', () => {
  const names = [...Dopa.config.islands.map((i) => i.label), ...Dopa.config.islandsSoon];
  assert.deepEqual(plain(names), [1, 2, 3, 4, 5].map((n) => `ステージ ${n}`));
  for (const mode of ['normal', 'dopa']) {
    const v = E.view(E.create({ seed: 1, mode, island: 1 }));
    assert.equal(v.islandLabel, names[0]);
    const map = P.map(S.empty().progress, mode);
    assert.deepEqual(plain(map.islands.map((i) => i.label)), plain(names.slice(0, map.islands.length)));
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
    assert.deepEqual([v.stage, v.stages, v.moves.left, v.island, v.islands, v.islandLabel], [stage, 10, D.startMovesOf(data.par), 1, 1, 'ステージ 1']);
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
  assert.deepEqual([opens(map('normal', Array(5).fill(1))), map('normal', Array(5).fill(1)).now], [[[1, 6], []], { island: 1, stage: 6 }]);
  // 9面まで★3つでも、10面めがまだなら、次の島は開かない。10面めが★1つなら開く
  assert.equal(map('dopa', Array(9).fill(4)).islands[1].open, false);
  const cleared = map('dopa', Array(10).fill(1));
  assert.deepEqual([cleared.islands[1].open, cleared.islands[0].cleared, cleared.islands[0].gold, cleared.now], [true, true, false, { island: 2, stage: 1 }]);
  assert.deepEqual(map('normal', Array(10).fill(1)).now, { island: 2, stage: 1 });
  assert.equal(map('normal', [...Array(9).fill(4), 2]).islands[0].gold, false);
  const gold = map('normal', [...Array(9).fill(4), 3]);
  assert.deepEqual([gold.islands[0].gold, gold.islands[0].stars, gold.islands[0].starsMax, gold.islands[1].stars], [true, 30, 30, 0]);
  assert.deepEqual(gold.islands[0].stages[0], { stage: 1, open: true, cleared: true, stars: 3, crown: true, save: false, score: 0 });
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

test('D-068：地図。5面めの★で6面めが開き、次に遊ぶのは6面め。旗の印は通常の6面めだけ（着く前から）。済んだ島は1面めと6面めの両方', () => {
  const two = twoIslands();
  const pad = (n, value = 2) => Array.from({ length: 10 }, (_, i) => (i < n ? value : 0));
  const range = (n) => Array.from({ length: n }, (_, i) => i + 1);
  for (const mode of MODES) {
    for (let one = 0; one <= 10; one += 1) {
      for (let next = 0; next <= (one === 10 ? 10 : 0); next += 1) {
        const stars = { normal: [zeros(), zeros()], dopa: [zeros(), zeros()] };
        stars[mode] = [pad(one), pad(next)];
        const got = plain(two.progress.map({ ...S.empty().progress, stars }, mode));
        const opensFor = (n, open) => {
          if (!open) return [];
          if (mode === 'dopa') return range(Math.min(10, n + 1));
          return n >= 5 ? [1, 6] : [1];
        };
        const want = [opensFor(one, true), opensFor(next, one === 10)];
        const where = `${mode} ${one}・${next}`;
        assert.deepEqual(got.islands.map((i) => i.stages.filter((x) => x.open).map((x) => x.stage)), want, where);
        assert.deepEqual(got.islands.map((i) => [i.open, i.cleared]), [[true, one === 10], [one === 10, next === 10]], where);
        for (const i of got.islands) {
          assert.deepEqual(i.stages.filter((x) => x.save).map((x) => x.stage), mode === 'normal' ? [6] : [], where);
          assert.deepEqual([i.score, i.stages.every((x) => x.score === 0)], [0, true], where);
        }
        // 次に遊ぶところ：まだ済んでいない所の、始められるいちばん先。全部済んでいれば、最後の島の1面め
        const [island, n] = one < 10 ? [1, one] : [2, next];
        const stage = n === 10 ? 1 : mode === 'dopa' ? n + 1 : n >= 5 ? 6 : 1;
        assert.deepEqual(got.now, { island, stage }, where);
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
  const progress = { ...S.empty().progress, shards: 77, stars: { normal: [[5, -1, 1.5, '3', null, 4, 1]], dopa: [[2, 3, {}, true, 99, 0, 0, 0, 0, 4, 4, 4]] } };
  const read = S.parse(S.serialize({ ...S.empty(), progress }));
  assert.equal(read.broken, false);
  assert.equal(read.data.progress.shards, 77);
  assert.deepEqual(plain(read.data.progress.stars), { normal: [[0, 0, 0, 0, 0, 4, 1, 0, 0, 0]], dopa: [[2, 3, 0, 0, 0, 0, 0, 0, 0, 4]] });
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
function walk(mode, from, stage, onEvents = () => {}) {
  let state = E.create({ seed: stage * 31 + from, mode, island: 1, stage: from });
  while (state.stage < stage) {
    for (const m of answer(mode, state.stage).moves) state = play(state, m);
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
    for (const m of answer('normal', s.stage).moves.slice(0, -1)) s = play(s, m);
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
  const reached = { play: 0, stuck: 0, over: 0 };
  for (let stage = 1; stage <= 10; stage += 1) {
    for (const from of stage >= SAVE_STAGE ? [1, SAVE_STAGE] : [1]) {
      let progress = S.empty().progress;
      const start = walk('normal', from, stage, (events, before) => {
        progress = P.addStars(progress, before).progress;
      });
      assert.equal(E.view(start).result, null);
      for (const [name, fail] of Object.entries(FAILS)) {
        const stopped = fail(start);
        const where = `${from}面めから ${stage}面 ${name}`;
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
    let state = walk('normal', from, 10);
    for (const m of answer('normal', 10).moves) state = play(state, m);
    const { result } = E.view(E.apply(state, { type: 'next' }).state);
    assert.deepEqual([result.cleared, result.restart, result.grades.length, result.stage], [true, null, 11 - from, 10], `${from}`);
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
  const two = twoIslands();
  const clearOf = (mode, island, stage, from) => {
    let state = two.engine.create({ seed: 1, mode, island, stage: mode === 'dopa' ? stage : 1, from });
    for (const m of answer(mode, stage).moves) state = two.engine.apply(state, { type: 'move', id: m.id, to: m.to }).state;
    assert.equal(state.phase, 'clear');
    return state;
  };
  const spare = answer('normal', 3).moves.length;
  const states = [clearOf('dopa', 1, 4), clearOf('dopa', 2, 7), clearOf('normal', 1, 3, { stage: 3, movesLeft: spare }), clearOf('normal', 2, 3, { stage: 3, movesLeft: spare + 9 })];
  let cases = 0;
  for (const state of states) {
    const { mode, island, stage } = two.engine.view(state);
    const { score, stars, crown } = two.engine.view(state).clear;
    const value = crown ? 4 : stars;
    assert.ok(score > 0, `${mode} ${stage}`);
    const filled = () => ({ normal: [Array(10).fill(1), Array(10).fill(2)], dopa: [Array(10).fill(3), Array(10).fill(4)] });
    const points = () => ({ normal: [Array(10).fill(111), Array(10).fill(222)], dopa: [Array(10).fill(333), Array(10).fill(444)] });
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
  assert.ok(cases >= 60, `${cases}`);
});

// ==========================================================================
// D-069・D-070(8)：「しまの スコア」（上がった面・新記録）と、混ぜた通し
// ==========================================================================
// 面の★とスコア、前にクリアしたときのスコアを、イベントだけから別に数えて、addRun の island とくらべる。
// 回は、アイテムでこわす・むだな置き直し（スコアが下がる）・途中でやめる、を混ぜる
test('D-069・D-070(8)：1面め・6面めから、両方のモードを混ぜて1,200回。島のスコア・上がった面・新記録・かけらが、別に数えた値と合う（保存の読み直しもはさむ）', () => {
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
      bestStars[mode] = zeros();
      best[mode] = zeros();
      shown[mode] = zeros();
      failRaised[mode] = new Set();
    }
  };
  const seen = { first: 0, again: 0, record: 0, noRecord: 0, up: 0, noUp: 0, failed: 0, fromSave: 0, markedAfterFail: 0, reloads: 0 };
  reset();
  for (let n = 0; n < 1200; n += 1) {
    if (n % 100 === 0) reset();
    const mode = rng.pick(MODES);
    const opens = P.map(data.progress, mode).islands[0].stages.filter((x) => x.open).map((x) => x.stage);
    const from = rng.int(3) ? opens[opens.length - 1] : rng.pick(Array.from(opens));
    const stopAt = rng.int(3) === 0 ? from + rng.int(11 - from) : 0;
    const clumsy = rng.int(5); // この回の下手さ
    let state = E.create({ seed: n, mode, island: 1, stage: from, progress: data.progress });
    assert.equal(state.stage, from);
    if (from === SAVE_STAGE) seen.fromSave += 1;
    const apply = (action) => {
      const r = E.apply(state, action);
      state = r.state;
      for (const e of r.events) {
        if (e.type === 'stageRated') {
          const at = state.stage - 1;
          bestStars[mode][at] = Math.max(bestStars[mode][at], valueOf(e.label));
          if (e.score > best[mode][at]) {
            best[mode][at] = e.score;
            failRaised[mode].add(at);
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
      const moves = answer(mode, stage).moves;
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
    const score = total(best[mode]);
    const before = total(shown[mode]);
    const want = {
      island: 1,
      label: 'ステージ 1',
      cleared,
      stages: best[mode].map((points, j) => ({
        stage: j + 1,
        stars: Math.min(3, bestStars[mode][j]),
        crown: bestStars[mode][j] > 3,
        score: points,
        up: cleared && shown[mode][j] > 0 && points > shown[mode][j],
      })),
      score,
      before,
      record: cleared && before > 0 && score > before,
      gold: bestStars[mode].every((v) => v >= 3),
    };
    assert.deepEqual(plain(added.island), want, `${n}回め ${mode} ${from}面から`);
    if (cleared) {
      seen[before ? 'again' : 'first'] += 1;
      if (before) seen[want.record ? 'record' : 'noRecord'] += 1;
      if (before) seen[want.stages.some((x) => x.up) ? 'up' : 'noUp'] += 1;
      if (want.stages.some((x, j) => x.up && failRaised[mode].has(j) && (j + 1 < from))) seen.markedAfterFail += 1;
      shown[mode] = [...best[mode]];
      failRaised[mode].clear();
    } else seen.failed += 1;
    data.progress = added.progress;
    assert.equal(data.progress.shards, shards, `${n}回め：かけら`);
    assert.deepEqual(plain(data.progress.scores[mode][0]), best[mode]);
    assert.deepEqual(plain(data.progress.shown[mode][0]), shown[mode]);
    for (const m of MODES) {
      assert.equal(P.map(data.progress, m).islands[0].score, total(best[m]));
      assert.equal(P.view(data.progress).scores[m], total(best[m]));
    }
    if (rng.int(6) === 0) {
      const read = S.parse(S.serialize(data));
      assert.deepEqual([read.broken, plain(read.data)], [false, plain(data)]);
      data = read.data;
      seen.reloads += 1;
    }
  }
  assert.ok(Object.values(seen).every((v) => v > 10), JSON.stringify(seen));
});

test('D-070(7)・11.6節：scores・shown がない保存も、長さや中身のおかしい保存も読めて、ほかの面・★・かけらは残る', () => {
  const stars = { normal: [[3, 3, 3, 3, 3, 2, 0, 0, 0, 0]], dopa: [[4, 0, 0, 0, 0, 0, 0, 0, 0, 0]] };
  const text = (extra) => JSON.stringify({ format: 2, progress: { shards: 77, stars, ...extra }, sound: true });
  const none = S.parse(text({}));
  assert.equal(none.broken, false);
  assert.deepEqual([plain(none.data.progress.scores), plain(none.data.progress.shown)], [{ normal: [zeros()], dopa: [zeros()] }, { normal: [zeros()], dopa: [zeros()] }]);
  assert.deepEqual([plain(none.data.progress.stars), none.data.progress.shards], [stars, 77]);
  const odd = [10, -1, 1.5, '30', null, 40, {}, true, 1e300, 90];
  const cleaned = [10, 0, 0, 0, 0, 40, 0, 0, 0, 90];
  for (const key of ['scores', 'shown']) {
    for (const [table, want] of [
      [{ normal: [odd], dopa: [[5]] }, { normal: [cleaned], dopa: [[5, 0, 0, 0, 0, 0, 0, 0, 0, 0]] }],
      [{ normal: [Array(30).fill(7), Array(10).fill(9)] }, { normal: [Array(10).fill(7)], dopa: [zeros()] }],
      [{ normal: 'x', dopa: [null] }, { normal: [zeros()], dopa: [zeros()] }],
      [5, { normal: [zeros()], dopa: [zeros()] }],
      [null, { normal: [zeros()], dopa: [zeros()] }],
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
