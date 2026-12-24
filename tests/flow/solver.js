'use strict';
// tests/flow/ の自分用の解き方（持ち主：qa）。`tools/boards.mjs` は使わず、`Dopa.board` の reach と move だけで解く。
//
// 考え方は企画書4節「詰みがない決まり」：出せるブロックを出して損をすることはない（消えると場所が空くだけ）。
// だから「出せるものを全部出す → 出ないマスへの置き直しを1手 → また全部出す」を1段ずつ幅優先で広げれば、
// 初めて盤が空になった段の数が、下ごしらえの最少の数になる。
// この考えが合っていることは、spec.test.js が小さな盤の総当たりと突き合わせて確かめる。

// 同じ色・大きさのブロックは区別しない（局面の重なりを省くため）
const keyOf = (board) => Array.from(board.blocks, (k) => `${k.color}${k.w}${k.h}@${k.x},${k.y}`).sort().join(';');

// 出せるブロックがなくなるまで出す。{ board, moves }（moves は Dopa.board.move に順に渡す手）
function outAll(B, board) {
  let now = board;
  const moves = [];
  for (let again = true; again; ) {
    again = false;
    for (const block of Array.from(now.blocks)) {
      const spot = B.reach(now, block.id).find((p) => p.exit);
      if (!spot) continue;
      const to = { x: spot.x, y: spot.y };
      const r = B.move(now, block.id, to);
      if (r.error || !r.out) throw new Error(`出口の前のはずが出ない：id ${block.id} → ${to.x},${to.y}（${r.error}）`);
      now = r.board;
      moves.push({ id: block.id, to });
      again = true;
    }
  }
  return { board: now, moves };
}

// 下ごしらえの最少の数と解き方。max 手の下ごしらえで解けなければ null
function solve(B, start, max = 6) {
  const first = outAll(B, start);
  if (!first.board.blocks.length) return { setups: 0, moves: first.moves };
  const seen = new Set([keyOf(first.board)]);
  let layer = [first];
  for (let setups = 1; setups <= max && layer.length; setups += 1) {
    const next = [];
    for (const node of layer) {
      for (const block of Array.from(node.board.blocks)) {
        for (const p of Array.from(B.reach(node.board, block.id))) {
          if (p.steps === 0 || p.exit) continue;
          const to = { x: p.x, y: p.y };
          const placed = B.move(node.board, block.id, to);
          const after = outAll(B, placed.board);
          const moves = () => [...node.moves, { id: block.id, to }, ...after.moves];
          if (!after.board.blocks.length) return { setups, moves: moves() };
          const key = keyOf(after.board);
          if (seen.has(key)) continue;
          seen.add(key);
          next.push({ board: after.board, moves: moves() });
        }
      }
    }
    layer = next;
  }
  return null;
}

module.exports = { keyOf, outAll, solve };
