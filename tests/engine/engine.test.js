'use strict';
// 進行の層 Dopa.engine（docs/api.md 3.2節〜7節の【M1】、docs/backlog.md T-104 の完了条件）のテスト。
// 盤の上の規則そのものは board.test.js が見る。ここは、面・手数・アイテムの残り・局面・イベントの並び・view。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadEngine, ENGINE_DIR } = require('../helpers/engine.js');
const { freeze, plain } = require('../helpers/boards.js');

const Dopa = loadEngine();
const E = Dopa.engine;
const tool = import('../../tools/boards.mjs');

const types = (events) => Array.from(events, (e) => e.type);
const start = (options) => freeze(E.create(options));

// 渡した state を凍らせて呼ぶ（書き換えたら、その場で例外になる）
function step(state, action) {
  const r = E.apply(freeze(state), action);
  assert.deepEqual(plain(JSON.parse(JSON.stringify(r))), plain(r), 'JSON にできる素の値だけ');
  return r;
}

function rejected(state, action, reason) {
  const r = step(state, action);
  assert.equal(r.state, state, `${JSON.stringify(action)}：state は変わらない`);
  assert.deepEqual(plain(r.events), [{ type: 'rejected', reason }], JSON.stringify(action));
}

// いま出せる操作を、でたらめに1つ選んで具体的にする（動けないブロックなどは断られることもある）
function randomAction(rng, state) {
  const { board } = E.view(state);
  const action = plain(rng.pick(E.actions(state)));
  const block = rng.pick(board.blocks);
  if (action.type === 'move') return { ...action, id: block.id, to: plain(rng.pick(Dopa.board.reach(board, block.id))) };
  if (action.type === 'tap') return { ...action, id: block.id };
  if (action.type === 'item') return { ...action, x: rng.int(board.w), y: rng.int(board.h) };
  return action;
}

// 通常の面を、道具が見つけた解き方で消し切る
async function solveStage(state) {
  const { solveShort } = await tool;
  const events = [];
  let now = state;
  const { moves } = solveShort(Dopa, E.view(state).board);
  for (const m of moves) {
    const r = step(now, { type: 'move', id: m.id, to: m.to });
    events.push(...r.events);
    now = r.state;
  }
  return { state: now, events, count: moves.length };
}

// ---- create ----

test('create：1面めの play から始まり、config.trial の盤を順に出す', () => {
  for (const mode of ['normal', 'dopa']) {
    const s = start({ seed: 5, mode });
    const v = E.view(s);
    assert.deepEqual([v.phase, v.mode, v.stage, v.stages], ['play', mode, 1, 3]);
    Dopa.config.trial[mode].boards.forEach((id, i) => {
      const want = Dopa.board.fromData(Dopa.boards[mode].find((b) => b.id === id));
      const got = E.view(start({ seed: 5, mode, from: { stage: i + 1 } }));
      assert.equal(got.stage, i + 1);
      assert.deepEqual(plain(got.board.blocks).map(({ mark, ...b }) => b), plain(want.blocks), id);
    });
  }
});

test('create：シードは state に持つだけで、M1 の盤と始まりはシードで変わらない。知らない mode は通常', () => {
  const [a, b] = [start({ seed: 1, mode: 'dopa' }), start({ seed: 'abc', mode: 'dopa' })];
  assert.notEqual(a.seed, b.seed);
  assert.deepEqual(plain(E.view(a)), plain(E.view(b)));
  for (const options of [undefined, {}, { mode: 'constructor' }, { mode: 'hard' }]) assert.equal(E.create(options).mode, 'normal');
});

test('create の from：面とアイテムの数を直に決める（書かなかったアイテムは0）。範囲の外の面は端に寄せる', () => {
  const v = E.view(start({ mode: 'normal', from: { stage: 3, items: { hammer: 99 } } }));
  assert.equal(v.stage, 3);
  assert.deepEqual([v.board.w, v.board.h], [6, 7]);
  assert.deepEqual(plain(v.items).map((i) => [i.key, i.left]), [['hammer', 99], ['bomb', 0]]);
  assert.deepEqual([0, 9, 'x'].map((stage) => E.view(start({ from: { stage } })).stage), [1, 3, 1]);
  assert.deepEqual(plain(E.view(start({ from: { stage: 2 } })).items).map((i) => i.left), [1, 1], 'items を省けば決まりの始めの数');
});

// ---- 通しで遊ぶ ----

test('通常：解き方どおりに指すと、3面を消し切って result（cleared: true）に着く', async () => {
  let s = start({ seed: 1, mode: 'normal' });
  let used = 0;
  for (let stage = 1; stage <= 3; stage += 1) {
    const solved = await solveStage(s);
    used += solved.count;
    s = solved.state;
    const v = E.view(s);
    assert.deepEqual([v.phase, v.stage, v.blocksLeft, v.moves.used, v.moves.left], ['clear', stage, 0, used, null]);
    const chains = solved.events.filter((e) => e.type === 'chainEnded').map((e) => e.chain);
    assert.deepEqual(plain(solved.events.at(-1)), { type: 'stageCleared', stage, maxChain: Math.max(...chains) });
    assert.deepEqual(plain(v.clear), { stage, maxChain: Math.max(...chains) });
    assert.equal(v.result, null);
    const r = step(s, { type: 'next' });
    s = r.state;
    if (stage < 3) {
      assert.deepEqual(plain(r.events), [{ type: 'stageStarted', stage: stage + 1, stages: 3 }]);
      const now = E.view(s);
      assert.deepEqual([now.phase, now.stage, now.chain.stageMax, now.clear], ['play', stage + 1, 0, null]);
      assert.ok(now.chain.runMax >= Math.max(...chains));
    } else {
      assert.deepEqual(plain(r.events), [{ type: 'runEnded', cleared: true, stage: 3, reason: 'allClear' }]);
    }
  }
  const v = E.view(s);
  assert.equal(v.phase, 'result');
  assert.deepEqual(plain(v.result), { cleared: true, stage: 3, stages: 3, blocksLeft: 0, maxChain: v.chain.runMax, movesUsed: used });
  assert.equal(v.clear, null);
  assert.deepEqual(plain(E.actions(s)), []);
});

test('ドパモード：でたらめのタップだけで、3面を消し切って result に着く。タップではブロックが壊れず、手数も数えない', () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const rng = Dopa.rng.create('engine-dopa:' + seed);
    let s = start({ seed, mode: 'dopa' });
    const seen = new Set();
    for (let guard = 0; E.view(s).phase !== 'result'; guard += 1) {
      assert.ok(guard < 5000, '終わらない');
      const v = E.view(s);
      const r = step(s, v.phase === 'clear' ? { type: 'next' } : { type: 'tap', id: rng.pick(v.board.blocks).id });
      types(r.events).forEach((t) => seen.add(t));
      s = r.state;
    }
    const { result, moves } = E.view(s);
    assert.deepEqual([result.cleared, result.stage, result.blocksLeft, moves.used, moves.left], [true, 3, 0, 0, null]);
    assert.ok(!seen.has('blockBroken') && !seen.has('rejected'), [...seen].join());
  }
});

test('同じシードと同じ操作の並びなら同じ結果。途中で JSON にして読み戻しても同じ', () => {
  for (const mode of ['normal', 'dopa']) {
    const rng = Dopa.rng.create('engine-same:' + mode);
    let a = start({ seed: 9, mode });
    let b = start({ seed: 9, mode });
    const seen = new Set();
    for (let i = 0; i < 400 && E.actions(a).length; i += 1) {
      const action = randomAction(rng, a);
      const [ra, rb] = [step(a, action), step(JSON.parse(JSON.stringify(b)), action)];
      assert.deepEqual(plain(ra), plain(rb));
      types(ra.events).forEach((t) => seen.add(t));
      [a, b] = [ra.state, rb.state];
    }
    for (const t of ['blockMoved', 'blockOut', 'blockBroken', 'itemUsed', 'chainEnded']) assert.ok(seen.has(t), `${mode} ${t}`);
  }
});

test('でたらめに遊んでも、手数・アイテム・連鎖の記録が、起きたイベントと合う', () => {
  for (const mode of ['normal', 'dopa']) {
    for (let seed = 1; seed <= 20; seed += 1) {
      const rng = Dopa.rng.create('engine-count:' + mode + seed);
      let s = start({ seed, mode });
      const want = { used: 0, stageMax: 0, runMax: 0, left: { hammer: 1, bomb: 1 } };
      for (let i = 0; i < 150 && E.actions(s).length; i += 1) {
        const action = randomAction(rng, s);
        const before = E.view(s);
        const { state, events } = step(s, action);
        const list = types(events);
        if (action.type === 'move' && list[0] === 'blockMoved') want.used += 1;
        if (list[0] === 'itemUsed') want.left[action.item] -= 1;
        if (list[0] === 'stageStarted') want.stageMax = 0;
        const out = events.filter((e) => e.type === 'blockOut').length;
        const broken = events.filter((e) => e.type === 'blockBroken').length;
        const ended = events.filter((e) => e.type === 'chainEnded');
        assert.deepEqual(plain(ended), out ? [{ type: 'chainEnded', chain: out, big: out >= 5 }] : []);
        want.stageMax = Math.max(want.stageMax, out);
        want.runMax = Math.max(want.runMax, out);
        const v = E.view(state);
        if (action.type !== 'next') {
          assert.equal(v.blocksLeft, before.blocksLeft - out - broken);
          assert.equal(v.phase, v.blocksLeft ? 'play' : 'clear');
          assert.equal(list.at(-1) === 'stageCleared', v.blocksLeft === 0);
        }
        assert.equal(v.moves.used, want.used);
        assert.deepEqual(plain(v.chain), { stageMax: want.stageMax, runMax: want.runMax });
        if (mode === 'normal') assert.deepEqual(plain(v.items).map((k) => k.left), [want.left.hammer, want.left.bomb]);
        s = state;
      }
    }
  }
});

// ---- 出せない操作 ----

test('断る：局面とモードに合わない操作は phase。知らない操作や中身のない操作でも例外にしない', () => {
  const normal = start({ mode: 'normal' });
  const dopa = start({ mode: 'dopa' });
  for (const action of [undefined, null, {}, 'move', { type: 'undo' }, { type: 'giveUp' }, { type: 'next' }, { type: 'constructor' }]) {
    rejected(normal, action, 'phase');
    rejected(dopa, action, 'phase');
  }
  for (const { id } of E.view(normal).board.blocks) rejected(normal, { type: 'tap', id }, 'phase');

  let s = start({ mode: 'normal', from: { stage: 3, items: { hammer: 99 } } });
  while (E.view(s).phase === 'play') {
    const [b] = E.view(s).board.blocks;
    s = step(s, { type: 'item', item: 'hammer', x: b.x, y: b.y }).state;
  }
  assert.equal(E.view(s).phase, 'clear');
  assert.deepEqual(plain(E.actions(s)), [{ type: 'next' }]);
  assert.ok(E.view(s).items.every((i) => !i.usable));
  rejected(s, { type: 'move', id: 0, to: { x: 0, y: 0 } }, 'phase');
  rejected(s, { type: 'item', item: 'hammer', x: 0, y: 0 }, 'phase');
  s = step(s, { type: 'next' }).state;
  assert.equal(E.view(s).result.movesUsed, 0, 'アイテムは手数に入らない');
  rejected(s, { type: 'next' }, 'phase');
});

test('断る：いないブロック・始めのマス・行けないマス。手数は増えない', () => {
  const s = start({ mode: 'normal' });
  const [b] = E.view(s).board.blocks;
  rejected(s, { type: 'move', id: 99, to: { x: 0, y: 0 } }, 'unknownBlock');
  rejected(s, { type: 'move', id: b.id, to: { x: b.x, y: b.y } }, 'samePlace');
  rejected(s, { type: 'move', id: b.id, to: { x: -1, y: 0 } }, 'unreachable');
  rejected(s, { type: 'move', id: b.id }, 'unreachable');
  rejected(start({ mode: 'dopa' }), { type: 'tap', id: 99 }, 'unknownBlock');
  assert.equal(E.view(s).moves.used, 0);
});

// ---- 引く・タップ ----

test('引いて何も出なければ、blockMoved だけ。1手と数える', () => {
  const s = start({ mode: 'normal' });
  const { board } = E.view(s);
  let quiet = 0;
  for (const b of board.blocks) {
    for (const p of Dopa.board.reach(board, b.id).filter((q) => q.steps > 0)) {
      const r = step(s, { type: 'move', id: b.id, to: { x: p.x, y: p.y } });
      assert.equal(r.events[0].type, 'blockMoved');
      assert.equal(r.events[0].by, 'drag');
      assert.equal(E.view(r.state).moves.used, 1);
      if (r.events.some((e) => e.type === 'blockOut')) continue;
      quiet += 1;
      assert.deepEqual(types(r.events), ['blockMoved']);
    }
  }
  assert.ok(quiet > 0);
});

test('ドパモード：道のないタップは tapBlocked で state は同じもの。道があれば blockMoved → blockOut … → chainEnded', () => {
  const s = start({ mode: 'dopa' });
  const { board } = E.view(s);
  const seen = { blocked: 0, out: 0 };
  for (const b of board.blocks) {
    const r = step(s, { type: 'tap', id: b.id });
    if (r.events[0].type === 'tapBlocked') {
      seen.blocked += 1;
      assert.equal(r.state, s);
      assert.deepEqual(plain(r.events), [{ type: 'tapBlocked', id: b.id, blockers: plain(Dopa.board.tap(board, b.id).blockers) }]);
      assert.ok(r.events[0].blockers.length > 0);
      continue;
    }
    seen.out += 1;
    const chain = r.events.filter((e) => e.type === 'blockOut').length;
    assert.deepEqual(types(r.events), ['blockMoved', ...Array(chain).fill('blockOut'), 'chainEnded']);
    assert.equal(r.events[0].by, 'tap');
  }
  assert.ok(seen.blocked > 0 && seen.out > 0, JSON.stringify(seen));
});

test('ドパモード：引くこともできる（1手と数える）', () => {
  const s = start({ mode: 'dopa' });
  const { board } = E.view(s);
  const b = board.blocks.find((k) => Dopa.board.reach(board, k.id).length > 1);
  const r = step(s, { type: 'move', id: b.id, to: plain(Dopa.board.reach(board, b.id)[1]) });
  assert.equal(r.events[0].by, 'drag');
  assert.equal(E.view(r.state).moves.used, 1);
});

// ---- アイテム ----

test('通常のアイテム：始めはハンマー1つとバクダン1つ。使うと減り、0なら noItem。面が変わっても戻らない', () => {
  let s = start({ mode: 'normal' });
  assert.deepEqual(plain(E.actions(s)), [{ type: 'move' }, { type: 'item', item: 'hammer' }, { type: 'item', item: 'bomb' }]);
  const b = E.view(s).board.blocks[0];
  const r = step(s, { type: 'item', item: 'hammer', x: b.x, y: b.y });
  assert.deepEqual(plain(r.events[0]), { type: 'itemUsed', item: 'hammer', x: b.x, y: b.y, dir: null, left: 0 });
  assert.deepEqual([r.events[1].type, r.events[1].id], ['blockBroken', b.id]);
  s = r.state;
  assert.equal(E.view(s).moves.used, 0);
  assert.deepEqual(plain(E.view(s).items[0]), { key: 'hammer', label: 'ハンマー', left: 0, infinite: false, usable: false });
  assert.deepEqual(plain(E.actions(s)), [{ type: 'move' }, { type: 'item', item: 'bomb' }]);
  const c = E.view(s).board.blocks[0];
  rejected(s, { type: 'item', item: 'hammer', x: c.x, y: c.y }, 'noItem');
});

test('通常のアイテム：使った分は、次の面に持ちこしても0のまま', async () => {
  const used = step(start({ mode: 'normal' }), { type: 'item', item: 'bomb', x: 2, y: 2 }).state;
  const { state } = await solveStage(used);
  const next = step(state, { type: 'next' }).state;
  assert.equal(E.view(next).stage, 2);
  assert.deepEqual(plain(E.view(next).items).map((i) => i.left), [1, 0]);
});

test('壊れるブロックがなければ noTarget で、アイテムは減らない。知らないアイテムと、まだないロケットは noItem', () => {
  for (const mode of ['normal', 'dopa']) {
    const s = start({ mode });
    const { board } = E.view(s);
    const inside = (b, x, y) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
    const cells = Array.from({ length: board.w * board.h }, (_, i) => [i % board.w, Math.floor(i / board.w)]);
    const [x, y] = cells.find(([cx, cy]) => !board.blocks.some((b) => inside(b, cx, cy)));
    rejected(s, { type: 'item', item: 'hammer', x, y }, 'noTarget');
    rejected(s, { type: 'item', item: 'bomb', x: 99, y: 0 }, 'noTarget');
    rejected(s, { type: 'item', item: 'bomb' }, 'noTarget');
    for (const item of ['rocket', 'laser', 'constructor', undefined]) rejected(s, { type: 'item', item, x: 0, y: 0, dir: 'row' }, 'noItem');
  }
});

test('ドパモードのアイテム：何回使っても減らない（left: null、infinite: true）', () => {
  let s = start({ mode: 'dopa' });
  let count = 0;
  while (E.view(s).phase === 'play') {
    const [b] = E.view(s).board.blocks;
    const r = step(s, { type: 'item', item: 'hammer', x: b.x, y: b.y });
    assert.deepEqual([r.events[0].type, r.events[0].left], ['itemUsed', null]);
    s = r.state;
    count += 1;
    const phase = E.view(s).phase;
    for (const i of E.view(s).items) assert.deepEqual([i.left, i.infinite, i.usable], [null, true, phase === 'play']);
  }
  assert.ok(count > 3, `${count}回`);
  assert.equal(E.view(s).moves.used, 0);
});

test('イベントの並び（docs/api.md 6節の例）：itemUsed → 壊れたもの → 出たもの → chainEnded → stageCleared', () => {
  // でたらめに使い、壊したあとに連鎖が起きて面が終わった場面を集める
  const want = /^itemUsed( blockBroken)+( blockOut)+ chainEnded stageCleared$/;
  let found = 0;
  // まれな場面なので、面の順（config.trial）に左右されないように、どのシードでも3面とも探す
  for (let n = 0; n < 600 && found < 3; n += 1) {
    const seed = 1 + Math.floor(n / 3);
    const rng = Dopa.rng.create('engine-order:' + seed);
    let s = start({ mode: 'dopa', from: { stage: 1 + (n % 3) } });
    while (E.view(s).phase === 'play') {
      const { state, events } = step(s, { type: 'item', item: rng.pick(['hammer', 'bomb']), x: rng.int(5), y: rng.int(6) });
      const line = types(events).join(' ');
      assert.match(line, /^(rejected|itemUsed( blockBroken)+(( blockOut)+ chainEnded)?( stageCleared)?)$/);
      if (want.test(line)) {
        found += 1;
        assert.equal(events.filter((e) => e.last).length, 1);
        assert.equal(events.at(-3).last, true, 'いちばん最後に出た1個');
      }
      s = state;
    }
  }
  assert.ok(found >= 3);
});

// ---- view ----

test('view：7節の形。色の印が付き、Dopa.board にそのまま渡せる', () => {
  const v = plain(E.view(start({ seed: 1, mode: 'normal' })));
  assert.deepEqual(Object.keys(v).sort(), [
    'blocksLeft', 'board', 'canUndo', 'chain', 'clear', 'items', 'mode', 'modeLabel', 'moves',
    'phase', 'result', 'shards', 'stage', 'stages', 'version',
  ]);
  assert.equal(v.version, Dopa.config.version);
  assert.equal(v.modeLabel, '通常');
  assert.equal(v.blocksLeft, v.board.blocks.length);
  assert.deepEqual([v.moves, v.canUndo, v.chain, v.shards, v.clear, v.result], [
    { used: 0, left: null }, false, { stageMax: 0, runMax: 0 }, { stage: 0, run: 0 }, null, null,
  ]);
  assert.deepEqual(v.items, [
    { key: 'hammer', label: 'ハンマー', left: 1, infinite: false, usable: true },
    { key: 'bomb', label: 'バクダン', left: 1, infinite: false, usable: true },
  ]);
  const marks = { red: '●', blue: '▲', yellow: '★', green: '◆' };
  for (const piece of [...v.board.exits, ...v.board.blocks]) assert.equal(piece.mark, marks[piece.color]);
  assert.deepEqual(Object.keys(v.board.exits[0]).sort(), ['at', 'color', 'len', 'mark', 'side']);
  assert.deepEqual(Object.keys(v.board.blocks[0]).sort(), ['color', 'h', 'id', 'mark', 'w', 'x', 'y']);
  assert.ok(Dopa.board.reach(v.board, 0).length > 0);
});

test('view：ドパモードの言葉は、ひらがなとカタカナだけ', () => {
  const v = E.view(start({ mode: 'dopa' }));
  for (const text of [v.modeLabel, ...v.items.map((i) => i.label)]) assert.match(text, /^[ぁ-ゖァ-ヺー]+$/, text);
});

test('order.json にあるファイルと、src/engine/ にあるファイルが同じ。見本のスロットが残っていない', () => {
  const order = JSON.parse(fs.readFileSync(path.join(ENGINE_DIR, 'order.json'), 'utf8'));
  assert.deepEqual([...order].sort(), fs.readdirSync(ENGINE_DIR).filter((n) => n.endsWith('.js')).sort());
  assert.equal(Dopa.slot, undefined);
});
