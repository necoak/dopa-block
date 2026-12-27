'use strict';
// 規則のテストで使う、盤を作る小道具。規則そのものは持たない（期待値はテストのほうに書く）。

// 盤のデータ（docs/api.md 2.5節の形）。exits は [色, 辺, 始まり, 幅]、blocks は [色, x, y, w, h]、walls は [x, y]（ない盤では省く）
function data(w, h, exits, blocks, walls) {
  return walls ? { w, h, exits, blocks, walls } : { w, h, exits, blocks };
}

// 中まで全部凍らせる。エンジンが引数を書き換えたら、その場で例外になる
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) freeze(value[key]);
  }
  return value;
}

// vm の中で作られた値を、こちら側の素の値に写す（deepEqual で比べるため）
const plain = (value) => structuredClone(value);

// でたらめな「正しい盤」（形の条件だけ。解けるとは限らない）。rng は Dopa.rng.create の戻り値
function randomData(Dopa, rng, { w, h, colors, fill }) {
  const { shapes, boardGen } = Dopa.config;
  const names = Dopa.config.colors.map((c) => c.key).slice(0, colors);
  for (;;) {
    const sides = rng.shuffle(['top', 'right', 'bottom', 'left']);
    const exits = names.map((color, i) => {
      const len = rng.between(boardGen.exitLen[0], boardGen.exitLen[1]);
      const size = sides[i] === 'top' || sides[i] === 'bottom' ? w : h;
      return [color, sides[i], rng.int(size - len + 1), len];
    });
    const used = new Set();
    const blocks = [];
    for (let miss = 0; miss < 60 && used.size < w * h * fill; miss += 1) {
      const [bw, bh] = rng.pick(shapes);
      const x = rng.int(w - bw + 1);
      const y = rng.int(h - bh + 1);
      const cells = [];
      for (let cy = y; cy < y + bh; cy += 1) for (let cx = x; cx < x + bw; cx += 1) cells.push(cy * w + cx);
      if (cells.some((c) => used.has(c))) continue;
      for (const c of cells) used.add(c);
      blocks.push([rng.pick(names), x, y, bw, bh]);
    }
    const out = data(w, h, exits, blocks);
    if (!Dopa.board.problems(out).length) return out;
  }
}

// 材料の盤（loadPoolEngine）から、島1の面の順に、大きさと色の数が同じ盤をでたらめに選んだ id の並び。同じ盤は2度出ない。
// create の from.boards に渡すと、決まった10面のほかの盤でも遊べる
function drawIds(Dopa, mode, seed) {
  const rng = Dopa.rng.create('draw ' + mode + seed);
  const ids = [];
  for (const { w, h, colors } of Dopa.config.islands[0][mode]) {
    ids.push(rng.pick(Dopa.boards[mode].filter((d) => d.w === w && d.h === h && d.exits.length === colors && !ids.includes(d.id))).id);
  }
  return ids;
}

// いま出せる操作を、でたらめに1つ選んで具体的にする（動けないブロックなどは断られることもある）
function randomAction(Dopa, rng, state) {
  const { board } = Dopa.engine.view(state);
  const action = plain(rng.pick(Dopa.engine.actions(state)));
  const block = rng.pick(board.blocks);
  if (action.type === 'move') return { ...action, id: block.id, to: plain(rng.pick(Dopa.board.reach(board, block.id))) };
  if (action.type === 'tap') return { ...action, id: block.id };
  if (action.type === 'item') {
    const dir = action.item === 'rocket' ? { dir: rng.pick(['row', 'col']) } : {};
    return { ...action, x: rng.int(board.w), y: rng.int(board.h), ...dir };
  }
  return action;
}

module.exports = { data, freeze, plain, randomData, randomAction, drawIds };
