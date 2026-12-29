'use strict';
// 保存（持ち主：qa）。企画書7節「保存」「かけらと模型」、docs/api.md 8節。
//
// - 保存の文字列がどう壊れていても、parse は例外を投げない
// - parse が「続けて遊べる」として残した回は、そのまま遊んで、結果に着いて、かけらを足して、また保存できる
// - 途中で閉じて読み直しながら遊んでも、かけらの合計は、結果に着いた回の runEnded の合計と同じ
// 画面がいつ足して、いつ消すか（2度足さない）は、ブラウザの自己テスト（src/ui/selftest-save.js）が見る。
// 途中の回は、モードごとに1つ（data.runs。api.md 11.6節）。盤は回ごとに材料の盤300から引き直す（./deal.js。T-505）。
// 「片方がだめでももう片方は残る」・★・前の版（format 1）からの引き継ぎは stage.test.js。

const test = require('./thread.js')(__filename); // 別のスレッドで走る（./thread.js）
const assert = require('node:assert/strict');
const { loadPoolEngine } = require('../helpers/engine.js');

const Dopa = loadPoolEngine();
const B = Dopa.board;
const E = Dopa.engine;
const P = Dopa.progress;
const S = Dopa.save;
const plain = (v) => structuredClone(v);
const deal = require('./deal.js')(Dopa);
const NO_RUNS = () => ({ normal: null, dopa: null });
// その回だけを入れた保存
const withRun = (run, rest = {}) => ({ ...S.empty(), ...rest, runs: { ...NO_RUNS(), [run.mode]: run } });
const readRun = (run) => S.parse(S.serialize(withRun(run))).data.runs[run.mode];

// でたらめの1手（受け付けない操作も混ぜる）
function anyAction(rng, state) {
  const v = E.view(state);
  if (v.phase === 'clear') return { type: 'next' };
  if (v.phase === 'result') return null;
  if (rng.int(40) === 0) return { type: 'giveUp' };
  if (rng.int(10) === 0) return { type: 'undo' };
  if (!v.board.blocks.length) return { type: 'giveUp' };
  const open = v.board.blocks.filter((b) => Array.from(B.reach(v.board, b.id)).some((p) => p.exit));
  const k = rng.pick(open.length && rng.int(5) ? open : v.board.blocks);
  if (v.phase === 'stuck' || rng.int(6) === 0) return { type: 'item', item: rng.pick(['hammer', 'bomb', 'rocket']), x: k.x, y: k.y, dir: rng.pick(['row', 'col']) };
  const spots = Array.from(B.reach(v.board, k.id));
  const out = spots.find((p) => p.exit);
  const to = out || (spots.length ? rng.pick(spots) : { x: k.x, y: k.y });
  return { type: 'move', id: k.id, to: { x: to.x, y: to.y } };
}

// いろいろな局面の、本物の回
function samples() {
  const rng = Dopa.rng.create('save-samples');
  const out = [];
  for (let seed = 0; seed < 40; seed += 1) {
    const mode = seed % 3 ? 'normal' : 'dopa';
    const from = mode === 'normal' && seed % 2 ? { movesLeft: 3 + (seed % 9), items: { hammer: 3, bomb: 1 } } : undefined;
    const name = deal.use(`samples ${seed}`);
    let state = E.create({ seed, mode, from });
    const stop = rng.int(60);
    const seen = new Set(); // 面の終わりと、止まったところは、通ったときに1つずつ取っておく
    for (let i = 0; i < 200 && state.phase !== 'result'; i += 1) {
      state = E.apply(state, anyAction(rng, state)).state;
      // 結果に着いた回は、途中の回ではないので入れない
      if (state.phase !== 'result' && (i === stop || (state.phase !== 'play' && !seen.has(state.phase)))) {
        seen.add(state.phase);
        out.push({ name, run: plain(state) });
      }
    }
  }
  return out.concat(itemOvers());
}

// アイテムで「ここまで！」になった回（取り消しの控えに、使う前の局面・アイテム・印・前の控えが入る形。D-053）。
// play から使った形（前の控えあり）と、0手の stuck から使った形
function itemOvers() {
  const rng = Dopa.rng.create('save-item-over');
  const found = { play: [], stuck: [] };
  for (let seed = 0; seed < 4000 && (found.play.length < 4 || found.stuck.length < 4); seed += 1) {
    const name = deal.use(`item over ${seed}`);
    let state = E.create({ seed, mode: 'normal', from: { movesLeft: 2 + (seed % 14), items: { hammer: 1, bomb: seed % 2 } } });
    for (let i = 0; i < 80 && state.phase !== 'over' && state.phase !== 'result' && state.phase !== 'clear'; i += 1) {
      const before = state;
      state = E.apply(state, anyAction(rng, state)).state;
      if (state.phase !== 'over' || !state.history[0] || !state.history[0].items) continue;
      if (found[before.phase].length < 4 && (before.phase === 'stuck' || before.history.length)) found[before.phase].push({ name, run: plain(state) });
    }
  }
  assert.deepEqual([found.play.length, found.stuck.length], [4, 4], 'アイテムの over が集まらない');
  return [...found.play, ...found.stuck];
}

// 値の木の、どこか1か所を壊す
const BAD = [null, -1, 0, 1, 2, 7, 99, 1.5, 1e300, '', 'x', 'clear', 'stuck', 'over', 'play', 'result', 'dopa', 'normal', 'red', 'best', true, false, [], {}, [null], [{}]];
function mutate(rng, value) {
  const spots = [];
  (function walk(node) {
    if (node === null || typeof node !== 'object') return;
    for (const key of Object.keys(node)) {
      spots.push([node, key]);
      walk(node[key]);
    }
  })(value);
  if (!spots.length) return value;
  const [node, key] = rng.pick(spots);
  const how = rng.int(4);
  if (how === 0) delete node[key];
  else if (how === 1 && Array.isArray(node) && node.length) node.push(plain(node[rng.int(node.length)]));
  else if (how === 2) node[key] = plain(rng.pick(spots.map(([n, k]) => n[k]).filter((x) => x !== undefined)));
  else node[key] = plain(rng.pick(BAD));
  return value;
}

test('7節「保存」：どう壊れた文字列でも parse は例外を投げない。残した回は、そのまま遊んでかけらを足せる', () => {
  const rng = Dopa.rng.create('save-fuzz');
  const runs = samples();
  assert.ok(runs.length >= 15, `途中の回の見本が少ない: ${runs.length}`);
  assert.deepEqual([...new Set(runs.map((r) => r.run.phase))].sort(), ['clear', 'over', 'play', 'stuck'], '4つの局面がそろっていない');
  assert.deepEqual([...new Set(runs.map((r) => r.run.mode))].sort(), ['dopa', 'normal']);
  for (const { name, run } of runs) {
    deal.use(name);
    assert.ok(readRun(run), `壊していない回が捨てられた（${run.mode}・${run.phase}）`);
  }
  let kept = 0;
  let dropped = 0;
  for (let n = 0; n < 6000; n += 1) {
    const sample = rng.pick(runs);
    const { mode } = sample.run;
    deal.use(sample.name);
    const data = plain(withRun(sample.run, { startItems: ['bomb'], mode }));
    data.progress.shards = 500;
    for (let i = 0; i <= rng.int(2); i += 1) mutate(rng, rng.int(4) && data.runs && data.runs[mode] && typeof data.runs[mode] === 'object' ? data.runs[mode] : data);
    let text = JSON.stringify(data);
    if (rng.int(20) === 0) text = text.slice(0, rng.int(text.length));
    const read = S.parse(text);
    const got = read.data;
    assert.ok(Number.isSafeInteger(got.progress.shards) && got.progress.shards >= 0, `#${n}: かけら`);
    P.view(got.progress);
    P.startItems(got.progress);
    const left = got.runs.normal || got.runs.dopa;
    if (!left) {
      dropped += 1;
      continue;
    }
    kept += 1;
    let state = left;
    try {
      E.view(state);
      for (let i = 0; i < 400 && state.phase !== 'result'; i += 1) {
        state = E.apply(state, anyAction(rng, state)).state;
        E.view(state);
      }
      if (state.phase !== 'result') state = E.apply(state.phase === 'clear' ? E.apply(state, { type: 'next' }).state : state, { type: 'giveUp' }).state;
      const added = P.addRun(got.progress, state);
      assert.ok(Number.isSafeInteger(added.progress.shards) && added.progress.shards >= got.progress.shards, 'かけらの足し算');
      S.parse(S.serialize({ ...got, progress: added.progress, runs: NO_RUNS() }));
    } catch (error) {
      assert.fail(`#${n}: 残した回で失敗: ${error.message}\n${text.slice(0, 600)}`);
    }
  }
  assert.ok(kept > 100 && dropped > 1000, `残した ${kept}・捨てた ${dropped}`);
});

test('7節「かけら」：何度も閉じて読み直しながら模型を全部作っても、合計は runEnded の合計と同じ（両方のモード）', () => {
  const all = Dopa.config.models.reduce((sum, m) => sum + m.need, 0);
  for (const mode of ['normal', 'dopa']) {
    const rng = Dopa.rng.create(`save-pile-${mode}`);
    let data = S.empty();
    let owed = 0;
    let reloads = 0;
    let runsDone = 0;
    const reload = () => {
      data = S.parse(S.serialize(data)).data;
      reloads += 1;
    };
    for (let n = 0; data.progress.shards <= all; n += 1) {
      assert.ok(n < 600, `${mode}: 模型がそろわない`);
      const count = P.startItems(data.progress).count;
      const choices = Array.from(P.startItems(data.progress).choices);
      const startItems = Array.from({ length: count }, () => rng.pick(choices));
      deal.use(`pile ${mode} ${n}`);
      data.runs[mode] = E.create({ seed: n, mode, startItems, progress: data.progress });
      if (mode === 'normal') assert.equal(E.view(data.runs[mode]).items.reduce((a, i) => a + i.left, 0), count, '始めのアイテムの数');
      let ended = null;
      while (!ended) {
        if (rng.int(12) === 0) {
          reload();
          assert.ok(data.runs[mode], `${mode}#${n}: 読み直したら途中の回が消えた`);
        }
        const action = data.runs[mode].phase === 'clear' || rng.int(80) ? anyAction(rng, data.runs[mode]) : { type: 'giveUp' };
        const { state, events } = E.apply(data.runs[mode], action);
        data.runs[mode] = state;
        ended = events.find((e) => e.type === 'runEnded') || null;
      }
      owed += ended.shards;
      data.progress = P.addRun(data.progress, data.runs[mode]).progress;
      data.runs[mode] = null;
      runsDone += 1;
      reload();
      assert.equal(data.progress.shards, owed, `${mode}#${n}: かけらの合計`);
      assert.deepEqual(plain(data.runs), NO_RUNS());
    }
    assert.ok(Array.from(P.view(data.progress).models).every((m) => m.done), `${mode}: 全部`);
    assert.ok(reloads > runsDone, '読み直していない');
  }
});

// T-305 の条件3：画面の約束（docs/api.md 3.2・8節）どおりに、エンジンと Dopa.progress だけで積み上げる。
// 始めのアイテムは startItems() の count 個ちょうどを渡す／結果に着いた回は1回だけ足して消す／
// 続きがあるのに新しく始めるときは、残った回を閉じて（面の終わりなら next、そのあと giveUp）足してから始める
test('7節「かけら」：続きを閉じて始めながら全部完成しても、合計は runEnded の合計と同じ（両方のモード）', () => {
  const all = Dopa.config.models.reduce((sum, m) => sum + m.need, 0);
  for (const mode of ['normal', 'dopa']) {
    const rng = Dopa.rng.create(`save-abandon-${mode}`);
    let data = S.empty();
    let owed = 0;
    let ended = 0;
    const closed = { clear: 0, other: 0 };
    let counts = 0;
    let extra = 0;
    const finish = (events) => {
      for (const e of events) {
        if (e.type !== 'runEnded') continue;
        owed += e.shards;
        ended += 1;
        data.progress = P.addRun(data.progress, data.runs[mode]).progress;
        data.runs[mode] = null;
      }
    };
    const act = (action) => {
      const r = E.apply(data.runs[mode], action);
      data.runs[mode] = r.state;
      finish(r.events);
    };
    for (let n = 0; extra < 5; n += 1) {
      assert.ok(n < 2000, `${mode}: 模型がそろわない`);
      if (data.runs[mode]) {
        // 画面の「新しく始める」：残った回を閉じる
        closed[data.runs[mode].phase === 'clear' ? 'clear' : 'other'] += 1;
        if (data.runs[mode].phase === 'clear') act({ type: 'next' });
        if (data.runs[mode]) act({ type: 'giveUp' });
        assert.equal(data.runs[mode], null, `${mode}#${n}: 閉じた回が残った`);
      }
      const can = P.startItems(data.progress);
      const startItems = Array.from({ length: can.count }, () => rng.pick(Array.from(can.choices)));
      counts = Math.max(counts, can.count);
      deal.use(`abandon ${mode} ${n}`);
      data.runs[mode] = E.create({ seed: n, mode, startItems, progress: data.progress });
      if (mode === 'normal') {
        for (const item of E.view(data.runs[mode]).items) {
          assert.equal(item.left, startItems.filter((k) => k === item.key).length, `${mode}#${n}: 選んだとおりに持っていない`);
        }
      }
      const stopAt = rng.int(3) ? 400 : rng.int(30); // 3回に1回は、途中で放り出す
      const stopOnClear = rng.int(5) === 0; // 面の終わり（clear）で放り出す回も、必ず混ぜる
      for (let i = 0; data.runs[mode] && i < stopAt && !(stopOnClear && data.runs[mode].phase === 'clear'); i += 1) {
        if (rng.int(20) === 0) data = S.parse(S.serialize(data)).data;
        const phase = data.runs[mode].phase;
        const action = phase === 'clear' || rng.int(60) ? anyAction(rng, data.runs[mode]) : { type: 'giveUp' };
        act(action);
      }
      data = S.parse(S.serialize(data)).data;
      assert.equal(data.progress.shards, owed, `${mode}#${n}: かけらの合計`);
      if (data.progress.shards >= all) extra += 1;
    }
    assert.ok(closed.clear > 0 && closed.other > 3 && ended > 10, `${mode}: 閉じ方が足りない ${JSON.stringify(closed)}`);
    assert.ok(Array.from(P.view(data.progress).models).every((m) => m.done), `${mode}: 全部`);
    assert.equal(counts, 2, `${mode}: 2つの枠まで届かない`);
  }
});

test('D-053 と保存：アイテムで「ここまで！」になった回を、閉じて何度開き直しても、もどすと使う前と同じ', () => {
  const open = readRun;
  for (const { name, run } of itemOvers()) {
    deal.use(name);
    const want = plain(E.apply(run, { type: 'undo' }).state);
    const read = open(open(open(run)));
    assert.deepEqual(plain(read), plain(run));
    const back = E.apply(read, { type: 'undo' }).state;
    assert.deepEqual(plain(back), want);
    assert.deepEqual(plain(open(back)), want, 'もどしたあとの回も保存できる');
    assert.deepEqual(Object.keys(want.items).reduce((n, k) => n + want.items[k] - run.items[k], 0), 1, '使ったアイテムが1つ返る');
  }
});

test('6節「クリア不能」と保存：「ここまで！」の回は、同じ局面・同じ操作で続きから開く。ドパモードと消し切った盤の over は捨てる', () => {
  // でたらめの置き直しで over になった、本物の回を集める（もどせる形と、もどせない形）
  const rng = Dopa.rng.create('save-over');
  const found = [];
  for (let seed = 0; found.length < 12 && seed < 300; seed += 1) {
    const name = deal.use(`save over ${seed}`);
    let state = E.create({ seed, mode: 'normal', from: { movesLeft: 8 + (seed % 12), items: seed % 2 ? { hammer: 1 } : {} } });
    for (let i = 0; i < 80 && state.phase !== 'over' && state.phase !== 'result'; i += 1) state = E.apply(state, anyAction(rng, state)).state;
    if (state.phase === 'over') found.push({ name, run: plain(state) });
  }
  assert.ok(found.length === 12, `over の回が ${found.length}`);
  const open = readRun;
  for (const { name, run } of found) {
    deal.use(name);
    const read = open(run);
    assert.ok(read, 'over の回が捨てられた');
    assert.deepEqual(plain(E.view(read)), plain(E.view(run)));
    assert.deepEqual(plain(E.actions(read)), plain(E.actions(run)));
  }
  deal.use(found[0].name);
  assert.equal(open({ ...E.create({ seed: 1, mode: 'dopa' }), phase: 'over' }), null, 'ドパモードに over はない');
  assert.equal(open({ ...found[0].run, board: { ...found[0].run.board, blocks: [] } }), null, '消し切った盤の over');
});
