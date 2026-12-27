'use strict';
// 「本当に消し切れるか」を、規則（Dopa.board）だけで総当たりする道具。クリア不能の判定（Dopa.judge）の答え合わせに使う。
// 判定が使っている考え（下ごしらえ・出して損はない・当たる最大の数）は、ここでは使わない。
//
// 枝を切るのは「1手で消えるのは多くても1個、ハンマーは1個、バクダンは9マス、ロケットは1列のマスの数まで」だけ。
// 手数が0のときにアイテムを使うと手数が3増える（企画書6節）

const { randomData } = require('./boards.js');

const BONUS = 3;
const KEYS = ['hammer', 'bomb', 'rocket'];
const reachOf = { hammer: () => 1, bomb: () => 9, rocket: (b) => Math.max(b.w, b.h) };

// true ／ false ／ null（limit 個の場面を調べても決まらない）
function clearable(Dopa, start, moves, items, limit = 20000) {
  const { reach, targets } = Dopa.board;
  const seen = new Set();
  const go = (blocks, m, held) => {
    if (!blocks.length) return true;
    const most = KEYS.reduce((sum, k) => sum + held[k] * (BONUS + reachOf[k](start)), m);
    if (blocks.length > most) return false;
    const name = blocks.map((b) => b.color + b.w + b.h + b.x + b.y).sort().join() + '/' + m + '/' + KEYS.map((k) => held[k]).join('');
    if (seen.has(name)) return false;
    if (seen.size >= limit) throw limit;
    seen.add(name);
    const board = { ...start, blocks };
    const puts = [];
    for (const b of m > 0 ? blocks : []) {
      const spots = reach(board, b.id);
      // 出口の前に置くと、必ず出る（3.1節の move）
      if (spots.some((p) => p.exit) && go(blocks.filter((c) => c !== b), m - 1, held)) return true;
      if (blocks.length > most - 1) continue; // 置いたら、もう足りない
      for (const p of spots) if (p.steps && !p.exit) puts.push(blocks.map((c) => (c === b ? { ...b, x: p.x, y: p.y } : c)));
    }
    for (const item of KEYS) {
      if (!held[item]) continue;
      const rest = { ...held, [item]: held[item] - 1 };
      const tried = new Set();
      for (const dir of item === 'rocket' ? ['row', 'col'] : [null]) {
        for (let y = 0; y < start.h; y += 1) {
          for (let x = 0; x < start.w; x += 1) {
            const ids = targets(board, item, { x, y, dir });
            if (!ids.length || tried.has(ids.join())) continue;
            tried.add(ids.join());
            if (go(blocks.filter((b) => !ids.includes(b.id)), m === 0 ? BONUS : m, rest)) return true;
          }
        }
      }
    }
    return puts.some((next) => go(next, m - 1, held));
  };
  try {
    return go(Array.from(start.blocks), moves, items);
  } catch (error) {
    if (error === limit) return null;
    throw error;
  }
}

// 境目に近い場面 { board, moves, items }。通常の盤（材料の盤まで使うなら、loadPoolEngine の Dopa を渡す）をでたらめに崩し、ブロックを抜いて、残りの手3まで・ブロック14個までにする。
// ときどき、でたらめに作った盤も混ぜる（入っている盤にない、解けない形も出る）
const KITS = [{}, { hammer: 1 }, { bomb: 1 }, { rocket: 1 }, { hammer: 2 }, { hammer: 1, bomb: 1 }, { hammer: 1, rocket: 1 }, { bomb: 1, rocket: 1 }, { bomb: 2 }, { rocket: 2 }];
function scene(Dopa, rng, kits = KITS) {
  const items = { hammer: 0, bomb: 0, rocket: 0, ...rng.pick(kits) };
  const moves = rng.int(4);
  const source = rng.int(4) ? rng.pick(Dopa.boards.normal) : randomData(Dopa, rng, { w: 5 + rng.int(2), h: 6 + rng.int(3), colors: 3 + rng.int(2), fill: 0.8 });
  return crumble(Dopa, rng, Dopa.board.fromData(source), moves, items);
}

// 盤 start を、境目に近い場面に崩す：ブロックを抜いて、5手まで動かす。かべはそのまま
function crumble(Dopa, rng, start, moves, items) {
  let board = start;
  const far = moves + BONUS * KEYS.reduce((sum, k) => sum + items[k], 0) + items.hammer + (items.bomb + items.rocket) * 4;
  const count = Math.min(14, board.blocks.length, Math.max(1, far - 3 + rng.int(6)));
  board = { ...board, blocks: rng.shuffle(board.blocks).slice(0, count) };
  for (let i = rng.int(6); i > 0; i -= 1) {
    const { id } = rng.pick(board.blocks);
    const to = rng.pick(Dopa.board.reach(board, id).filter((p) => !p.exit).concat({ x: -1, y: -1 }));
    board = Dopa.board.move(board, id, to).board || board;
  }
  return { board, moves, items };
}

module.exports = { clearable, scene, crumble, KITS };
