'use strict';
// 「本当にまだ消し切れるか」の答え（持ち主：qa。T-309）。Dopa.judge も tests/helpers/brute.js も使わず、
// ./solver.js（Dopa.board の reach と move だけ）と、企画書6・7節の文から組み立てる。
//
// - アイテムがないとき：下ごしらえの最少の数（solver.js の solve）で決まる。残りの手数 ≧ ブロックの数 ＋ 下ごしらえ
// - アイテムがあるとき：手の順番を全部ためす。アイテムは手数を使わず、手数が0のときに使うと3つ足す（6節「持ち手数」）。
//   手数が残っているうちに使うより、0になってから使うほうが得なので、「先にアイテム」だけでは答えにならない
//
// 返す手順（line）は、エンジンにそのまま渡せる操作の並び。届くと言った手順は、呼ぶ側がエンジンで指して確かめる。

const { keyOf, solve } = require('./solver.js');

const BONUS = 3; // 6節：持ち手数が0のときに使ったアイテムは、持ち手数を3つ足す
const KINDS = ['hammer', 'bomb', 'rocket'];
// 1回で壊せるブロックの、決して超えない数（ハンマー1個、バクダン 3×3、ロケット1列）
const COVER = { hammer: () => 1, bomb: () => 9, rocket: (b) => Math.max(b.w, b.h) };

module.exports = function truth(Dopa) {
  const B = Dopa.board;

  // いまの盤で、そのアイテムの「違う壊れ方」の全部 [{ action, ids }]
  function usesOf(board, item) {
    const out = new Map();
    for (const dir of item === 'rocket' ? ['row', 'col'] : [null]) {
      for (let y = 0; y < board.h; y += 1) {
        for (let x = 0; x < board.w; x += 1) {
          const ids = Array.from(B.targets(board, item, { x, y, dir }));
          if (!ids.length || out.has(ids.join())) continue;
          out.set(ids.join(), { action: { type: 'item', item, x, y, dir }, ids });
        }
      }
    }
    return [...out.values()].sort((a, b) => b.ids.length - a.ids.length);
  }

  const without = (board, ids) => ({ ...board, blocks: board.blocks.filter((b) => !ids.includes(b.id)) });
  const asActions = (moves) => moves.map(({ id, to }) => ({ type: 'move', id, to }));

  // アイテムなし。届くなら手順、届かないなら false
  function plainLine(board, moves) {
    const setups = moves - board.blocks.length;
    if (setups < 0) return false;
    const found = solve(B, board, setups);
    return found ? asActions(found.moves) : false;
  }

  // 届くなら手順（配列。空もある）、届かないと言い切れるなら false、調べる局面が limit を超えたら null
  function line(start, startMoves, startItems, limit = 3000) {
    const failed = new Set();
    let nodes = 0;
    const CUT = {};
    const go = (board, moves, held) => {
      const count = board.blocks.length;
      if (!count) return [];
      const most = KINDS.reduce((sum, k) => sum + held[k] * (BONUS + COVER[k](board)), moves);
      if (count > most) return false;
      if (KINDS.every((k) => !held[k])) return plainLine(board, moves);
      const key = `${keyOf(board)}/${moves}/${KINDS.map((k) => held[k]).join('')}`;
      if (failed.has(key)) return false;
      nodes += 1;
      if (nodes > limit) throw CUT;
      const outs = [];
      const puts = [];
      if (moves > 0) {
        for (const block of Array.from(board.blocks)) {
          const spots = Array.from(B.reach(board, block.id));
          const front = spots.find((p) => p.exit);
          if (front) outs.push({ type: 'move', id: block.id, to: { x: front.x, y: front.y } });
          for (const p of spots) if (p.steps && !p.exit) puts.push({ type: 'move', id: block.id, to: { x: p.x, y: p.y } });
        }
      }
      const tryMoves = (list) => {
        for (const action of list) {
          const rest = go(B.move(board, action.id, action.to).board, moves - 1, held);
          if (rest) return [action, ...rest];
        }
        return null;
      };
      const tryItems = () => {
        for (const item of KINDS) {
          if (!held[item]) continue;
          const after = { ...held, [item]: held[item] - 1 };
          for (const { action, ids } of usesOf(board, item)) {
            const rest = go(without(board, ids), moves === 0 ? BONUS : moves, after);
            if (rest) return [action, ...rest];
          }
        }
        return null;
      };
      const found = tryMoves(outs) || tryItems() || tryMoves(puts);
      if (found) return found;
      failed.add(key);
      return false;
    };
    try {
      return go(start, startMoves, { hammer: 0, bomb: 0, rocket: 0, ...startItems });
    } catch (error) {
      if (error === CUT) return null;
      throw error;
    }
  }

  // でたらめに n 手動かした盤（出ることも、置くこともある）
  function scramble(rng, board, n) {
    let now = board;
    for (let i = 0; i < n && now.blocks.length > 1; i += 1) {
      const block = rng.pick(now.blocks);
      const spots = Array.from(B.reach(now, block.id));
      const front = spots.find((p) => p.exit);
      const to = front && rng.int(3) ? front : rng.pick(spots);
      now = B.move(now, block.id, { x: to.x, y: to.y }).board || now;
    }
    return now;
  }

  // その盤・手数・アイテムの、通常の回（名前を書いた盤は、反転も色の入れ替えもなしで出る。api.md 3.2節）
  function stateOf(board, moves, items, id = 'n004') {
    const state = Dopa.engine.create({ seed: 1, mode: 'normal', from: { boards: [id], items: { hammer: 0, bomb: 0, rocket: 0, ...items } } });
    return { ...state, board, movesLeft: moves };
  }

  return { usesOf, without, asActions, plainLine, line, scramble, stateOf };
};
