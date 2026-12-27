'use strict';
// にじのある盤（docs/api.md 11.10節）を作る小道具と、「にじ＝どの出口の色にもなれるブロック」として答え合わせをする小道具。
// 規則と判定は、入っている盤（島3のにじの盤）や材料に頼らず、いろいろな形で確かめたいので、テストの中で、ほかの色のブロックをにじに替えて作る
// （場所と大きさはそのまま）。

const { randomData } = require('./boards.js');
const { crumble, KITS } = require('./brute.js');
const { wildBoard } = require('./walls.js');

const RAINBOW = 'rainbow';

const isRainbow = (b) => b.color === RAINBOW;

// 盤のデータ source のブロックを n 個までにじに替える。どの色も、にじでないブロックが1個は残る
function paintData(rng, source, n) {
  const blocks = source.blocks.map((b) => [...b]);
  for (const b of rng.shuffle(blocks)) {
    if (n > 0 && blocks.filter(([color]) => color === b[0]).length > 1) {
      b[0] = RAINBOW;
      n -= 1;
    }
  }
  return { ...source, blocks };
}

// 盤 board（{ blocks: [{ color, … }] }）の n 個（ブロックがそれより少なければ全部）を、にじに替える。色が残るかは見ない
function paint(rng, board, n) {
  const ids = rng.shuffle(board.blocks).slice(0, n).map((b) => b.id);
  return { ...board, blocks: board.blocks.map((b) => (ids.includes(b.id) ? { ...b, color: RAINBOW } : b)) };
}

// id のブロックを、その色に替えた盤
const recolor = (board, id, color) => ({ ...board, blocks: board.blocks.map((b) => (b.id === id ? { ...b, color } : b)) });

// でたらめな盤（解けるとは限らない）。walls なら、かべのある盤
function wildStart(Dopa, rng, walls) {
  if (walls) return wildBoard(Dopa, rng);
  return Dopa.board.fromData(randomData(Dopa, rng, { w: 5 + rng.int(2), h: 6 + rng.int(3), colors: 1 + rng.int(4), fill: 0.4 + rng.int(5) / 10 }));
}

// 判定の境目に近い、にじ1〜3個の場面 { board, moves, items }（アイテム0〜2個、手数0〜3）。start は崩す前の盤
function rainbowScene(Dopa, rng, start) {
  const items = { hammer: 0, bomb: 0, rocket: 0, ...rng.pick(KITS) };
  const made = crumble(Dopa, rng, start, rng.int(4), items);
  return { ...made, board: paint(rng, made.board, 1 + rng.int(3)) };
}

// 同じ大きさの、にじと、その色（省くと、にじでないどれか）がいっしょにいるか
const hasSameSize = (board, color) =>
  board.blocks.some((a) => isRainbow(a) && board.blocks.some((b) => !isRainbow(b) && (!color || b.color === color) && a.w === b.w && a.h === b.h));

module.exports = { RAINBOW, isRainbow, paintData, paint, recolor, wildStart, rainbowScene, hasSameSize };
