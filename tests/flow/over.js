'use strict';
// 「まだ消し切れるのに終わらせない」の確かめの本体（持ち主：qa。T-309。企画書6節「クリア不能」、D-048）。
// over.test.js（ふだんの少ない回数）と over.long.js（多い回数。node tools/gate.mjs --long）が使う。
// 答えは ./truth.js（Dopa.judge を使わない）。届くと分かった手順は、エンジンで実際に指して、途中で 'over' にならず、
// 消し切れることを見る。

const assert = require('node:assert/strict');
const { loadPoolEngine } = require('../helpers/engine.js');
const { solve } = require('./solver.js');

const Dopa = loadPoolEngine(); // 材料の盤（通常200・ドパモード100）で確かめる（T-505）
const B = Dopa.board;
const E = Dopa.engine;
const J = Dopa.judge;
const T = require('./truth.js')(Dopa);
const plain = (v) => structuredClone(v);
const NONE = { hammer: 0, bomb: 0, rocket: 0 };

// 手順をエンジンで指す。1手ごとに 'over' にならず、最後は 'clear'。返すのは、手数0で使ったアイテムの数
function playOut(state, line, label) {
  let now = state;
  let rescued = 0;
  for (const [i, action] of line.entries()) {
    const before = now.phase;
    const r = E.apply(now, action);
    const types = Array.from(r.events, (e) => e.type);
    assert.ok(!types.includes('rejected'), `${label} ${i + 1}手め：断られた ${JSON.stringify(action)}`);
    assert.ok(!types.includes('hopeless') && r.state.phase !== 'over', `${label} ${i + 1}手め：届く手順の途中で終わらせた ${JSON.stringify({ action, moves: now.movesLeft, items: now.items, board: plain(now.board) })}`);
    if (action.type === 'item' && before === 'stuck') rescued += 1;
    now = r.state;
  }
  assert.equal(now.phase, 'clear', `${label}：手順の終わりで消し切れない`);
  return rescued;
}

// (1) 残りの手数がちょうどの場面。list は盤のデータ、mids は1つの盤あたりの途中の場面の数
function exactMoves(list, mids, seed, tally = {}) {
  const rng = Dopa.rng.create(seed);
  const add = (k, n = 1) => (tally[k] = (tally[k] || 0) + n);
  for (const d of list) {
    let start = B.fromData(d);
    for (let k = 0; k <= mids; k += 1) {
      const board = k ? T.scramble(rng, start, 1 + rng.int(9)) : start;
      const found = solve(B, board, 5);
      if (!found) {
        add('解けない（下ごしらえ6以上）');
        continue;
      }
      const moves = found.moves.length;
      const n = board.blocks.length;
      assert.equal(moves, n + found.setups, d.id);
      const label = `${d.id} 途中${k}（残り${n}個・手数${moves}）`;
      assert.notEqual(J.canClear(board, moves, NONE), false, `${label}：ちょうどなのに false ${JSON.stringify(plain(board))}`);
      assert.ok(J.need(board) <= moves, `${label}：need ${J.need(board)} が、本当に要る数より多い`);
      playOut(T.stateOf(board, moves, {}, d.id), T.asActions(found.moves), label);
      add('ちょうどの場面');
      add(`下ごしらえ${found.setups}`);
      // 1手少ないと、届くと言ってはいけない
      assert.notEqual(J.canClear(board, moves - 1, NONE), true, `${label}：1手少ないのに true`);
      add(J.canClear(board, moves - 1, NONE) === false ? '1手少ない→false' : '1手少ない→null');
      // ちょうどの手数のまま、アイテムを持っていても、false と言わない
      for (const item of ['hammer', 'bomb', 'rocket']) assert.notEqual(J.canClear(board, moves, { ...NONE, [item]: 1 }), false, `${label} ${item}`);
    }
  }
  return tally;
}

// (2') 手数を使い切ってからアイテムを使う（+3 がいちばん効く順）。全部のブロックがある盤で、
// 「そのアイテムで壊したあとを L 手で出し切る」解き方の、はじめの L − 3 手が、壊す前の盤でもそのまま指せれば、
// 持ち手数 L − 3 ＋ アイテム1つで届く。判定の下限がいちばんきつくなる形
function lateItem(item, want, seed, tally = {}) {
  const rng = Dopa.rng.create(seed);
  const add = (k) => (tally[`${item}:${k}`] = (tally[`${item}:${k}`] || 0) + 1);
  const items = { ...NONE, [item]: 1 };
  let got = 0;
  for (let t = 0; got < want; t += 1) {
    assert.ok(t < want * 60, `${item}：場面が集まらない（${got}/${want}）`);
    const d = rng.pick(Dopa.boards.normal);
    const board = T.scramble(rng, B.fromData(d), rng.int(5));
    const use = rng.pick(T.usesOf(board, item));
    if (!use) continue;
    const rest = T.without(board, use.ids);
    const found = solve(B, rest, 3);
    if (!found) continue;
    const moves = found.moves.length - 3;
    if (moves < 1) continue;
    // はじめの moves 手を、壊す前の盤で指す
    let now = board;
    let ok = true;
    for (const { id, to } of found.moves.slice(0, moves)) {
      const r = B.move(now, id, to);
      if (r.error) {
        ok = false;
        break;
      }
      now = r.board;
    }
    if (!ok) continue;
    // そこで使うアイテムは、同じ当て方で、同じブロックだけが壊れること
    if (Array.from(B.targets(now, item, use.action)).join() !== use.ids.join()) continue;
    if (T.plainLine(board, moves)) continue; // アイテムがなくても届く場面は数えない
    got += 1;
    const label = `${item} late #${t} ${d.id}（残り${board.blocks.length}個・手数${moves}）`;
    assert.notEqual(J.canClear(board, moves, items), false, `${label}：アイテムで届くのに false ${JSON.stringify(plain(board))}`);
    const line = [...T.asActions(found.moves.slice(0, moves)), use.action, ...T.asActions(found.moves.slice(moves))];
    playOut(T.stateOf(board, moves, items, d.id), line, label);
    add('手数を使い切ってから助かる場面');
  }
  return tally;
}

// (2) アイテム1つで助かる場面。アイテムなしでは届かず、そのアイテム1つで届く手順がある場面を、item ごとに want 個集めて指す。
// full：手の順番を全部ためす探し方（小さい場面）。そうでなければ「先にアイテム → 出し切る」（大きい盤のまま）
function itemSaves(item, want, seed, { full = false, tally = {} } = {}) {
  const rng = Dopa.rng.create(seed);
  const add = (k, n = 1) => (tally[`${item}:${k}`] = (tally[`${item}:${k}`] || 0) + n);
  const items = { ...NONE, [item]: 1 };
  let got = 0;
  for (let t = 0; got < want; t += 1) {
    assert.ok(t < want * 60, `${item}：場面が集まらない（${got}/${want}）`);
    const d = rng.pick(Dopa.boards.normal);
    let board = B.fromData(d);
    if (full) {
      // ブロックを抜いて小さくする（4〜10個）
      const count = 4 + rng.int(7);
      board = { ...board, blocks: rng.shuffle(Array.from(board.blocks)).slice(0, count) };
    }
    board = T.scramble(rng, board, rng.int(7));
    const n = board.blocks.length;
    let moves;
    let line = null;
    if (full) {
      moves = rng.int(5);
      if (T.plainLine(board, moves)) continue; // アイテムがなくても届く
      line = T.line(board, moves, items, 1500);
      if (!line) {
        add(line === null ? '探し切れない' : '届かない');
        continue;
      }
      // 「先にアイテム」では届かない場面（動かしてから使う・手数0まで待ってから使う）
      const first = T.usesOf(board, item).some(({ ids }) => T.plainLine(T.without(board, ids), moves || 3));
      if (!first) add('先にアイテムでは届かない');
    } else {
      // いちばん少ない手数（ここより1つ少ないと、このアイテムを先に使っても届かない）を探す
      const uses = T.usesOf(board, item);
      for (moves = 0; !line && moves < n + 5; moves += 1) {
        const budget = moves || 3;
        for (const { action, ids } of uses) {
          const rest = T.plainLine(T.without(board, ids), budget);
          if (rest) {
            line = [action, ...rest];
            break;
          }
        }
      }
      moves -= 1;
      if (!line || T.plainLine(board, moves)) continue;
    }
    got += 1;
    const label = `${item} #${t} ${d.id}（残り${n}個・手数${moves}）`;
    assert.notEqual(J.canClear(board, moves, items), false, `${label}：アイテムで届くのに false ${JSON.stringify(plain(board))}`);
    let state = T.stateOf(board, moves, items, d.id);
    if (moves === 0) {
      assert.ok(Array.from(J.helps(board, items)).includes(item), `${label}：手数0で、助かるアイテムを勧めない`);
      state = { ...state, phase: 'stuck' };
      add('手数0');
    }
    const rescued = playOut(state, line, label);
    add('助かる場面');
    if (rescued) add('手数0で使う手順');
    if (moves > 0 && line[0].type === 'move') add('動かしてから使う手順');
  }
  return tally;
}

// アイテムを2〜3個持つ、小さい場面（手の順番を全部ためす）。届く手順があるのに false と言わず、手順どおりに指せる
const KITS = [{ hammer: 2 }, { bomb: 2 }, { rocket: 2 }, { hammer: 1, bomb: 1 }, { hammer: 1, rocket: 1 }, { bomb: 1, rocket: 1 }, { hammer: 1, bomb: 1, rocket: 1 }];
function kitSaves(want, seed, tally = {}) {
  const rng = Dopa.rng.create(seed);
  const add = (k) => (tally[`複数:${k}`] = (tally[`複数:${k}`] || 0) + 1);
  let got = 0;
  for (let t = 0; got < want; t += 1) {
    assert.ok(t < want * 40, `複数のアイテム：場面が集まらない（${got}/${want}）`);
    const d = rng.pick(Dopa.boards.normal);
    const all = B.fromData(d);
    const items = { ...NONE, ...rng.pick(KITS) };
    const total = items.hammer + items.bomb + items.rocket;
    const count = Math.min(all.blocks.length, 4 + rng.int(total >= 2 ? 10 : 7));
    const board = T.scramble(rng, { ...all, blocks: rng.shuffle(Array.from(all.blocks)).slice(0, count) }, rng.int(6));
    const moves = rng.int(3);
    if (T.plainLine(board, moves)) continue;
    const line = T.line(board, moves, items, 800);
    if (!line) {
      add(line === null ? '探し切れない' : '届かない');
      continue;
    }
    got += 1;
    const label = `複数 #${t} ${d.id}（残り${board.blocks.length}個・手数${moves}）`;
    assert.notEqual(J.canClear(board, moves, items), false, `${label}：アイテムで届くのに false ${JSON.stringify([items, plain(board)])}`);
    let state = T.stateOf(board, moves, items, d.id);
    if (moves === 0) {
      assert.ok(J.helps(board, items).length, `${label}：手数0で、助かるアイテムを勧めない`);
      state = { ...state, phase: 'stuck' };
    }
    playOut(state, line, label);
    add('助かる場面');
  }
  return tally;
}

module.exports = { Dopa, T, playOut, exactMoves, lateItem, itemSaves, kitSaves };
