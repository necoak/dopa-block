'use strict';
// かべのある盤（docs/api.md 11.3節）を作る小道具と、分かれ方を見る小道具。規則と判定は、入っている盤（島2・3の盤）や材料に頼らず、
// いろいろな形で確かめたいので、テストの中で作る。
// 盤の作り方は2通り（docs/backlog.md T-506 の条件2）：
//   solidData  材料の盤のブロックを0〜2個はずし、空いたマスにかべを置いて、アイテムなしで解けるものだけを残す（T-507 の作り方。D-066）
//   wildBoard  でたらめに作った盤に、でたらめにかべを置く（しきりのような1列も）。アイテムがないと解けない形も入る

const { data, randomData } = require('./boards.js');

// ブロック [色, x, y, w, h] のマス
function cellsOf([, x, y, w, h]) {
  const out = [];
  for (let cy = y; cy < y + h; cy += 1) for (let cx = x; cx < x + w; cx += 1) out.push([cx, cy]);
  return out;
}

// 出口に接するマス（かべを置けない）
function exitCells({ w, h, exits }) {
  return exits.flatMap(([, side, at, len]) =>
    Array.from({ length: len }, (_, i) => (side === 'top' ? [at + i, 0] : side === 'bottom' ? [at + i, h - 1] : side === 'left' ? [0, at + i] : [w - 1, at + i])),
  );
}

// 上から下、左から右の順
const inOrder = (walls) => walls.sort((a, b) => a[1] - b[1] || a[0] - b[0]);

// 材料の盤 source から作った、かべのある盤のデータ。かべは1〜most 個。解けるかは見ていない
function drawData(Dopa, rng, source, most) {
  for (;;) {
    const blocks = rng.shuffle(source.blocks).slice(rng.int(3));
    const taken = new Set([...blocks.flatMap(cellsOf), ...exitCells(source)].map(String));
    const open = [];
    for (let y = 0; y < source.h; y += 1) for (let x = 0; x < source.w; x += 1) if (!taken.has(String([x, y]))) open.push([x, y]);
    if (!open.length) continue;
    const walls = inOrder(rng.shuffle(open).slice(0, 1 + rng.int(Math.min(most, open.length))));
    const out = data(source.w, source.h, source.exits, blocks, walls);
    if (!Dopa.board.problems(out).length) return out;
  }
}

// 材料の盤から作った、アイテムなしで解ける盤 { data, board, setups, moves }（moves は、いちばん少ない手数の解き方）。
// findSetups は tools/boards.mjs のもの、sources は材料の盤の一覧。max・limit は、解けるかを探す上限
function solidData(Dopa, findSetups, rng, sources, { most = 6, max = 4, limit = 1000 } = {}) {
  for (;;) {
    const made = drawData(Dopa, rng, rng.pick(sources), most);
    const board = Dopa.board.fromData(made);
    const found = findSetups(Dopa, board, { max, limit });
    if (!found) continue;
    return { data: { ...made, setups: found.setups, par: made.blocks.length + found.setups }, board, ...found };
  }
}

// 盤のデータ made を、エンジン Dopa の島1の stage 面めに置く（テストの中だけで入れ替える）。
// create も保存も、いつもの割り当てと同じに扱う。id は n901〜・d901〜
function placeAt(Dopa, mode, stage, made) {
  const id = mode[0] + (900 + stage);
  Dopa.boards[mode].push({ ...made, id, par: mode === 'dopa' ? null : made.par });
  Dopa.boards.islands[0][mode][stage - 1] = id;
}

// でたらめなかべの形：横か縦の1列（しきり。1マスあけたものや、出口の前だけあいたものも）に2個まで足したものか、ばらばらの1〜8個。
// 出口に接するマスには置かない
function drawWalls(rng, { w, h, exits }) {
  const no = new Set(exitCells({ w, h, exits }).map(String));
  const free = (at) => !no.has(String(at));
  const lines = [];
  for (let y = 1; y < h - 1; y += 1) lines.push(Array.from({ length: w }, (_, x) => [x, y]));
  for (let x = 1; x < w - 1; x += 1) lines.push(Array.from({ length: h }, (_, y) => [x, y]));
  const whole = lines.filter((line) => line.every(free));
  const line = !rng.int(4) ? [] : rng.int(2) && whole.length ? rng.pick(whole) : rng.pick(lines).filter(free);
  const gap = rng.int(3) ? -1 : rng.int(line.length || 1);
  const walls = line.filter((_, i) => i !== gap);
  for (let i = line.length ? rng.int(3) : 1 + rng.int(8); i > 0; i -= 1) {
    const at = [rng.int(w), rng.int(h)];
    if (free(at) && !walls.some((v) => String(v) === String(at))) walls.push(at);
  }
  return inOrder(walls);
}

// でたらめな盤。かべに重なるブロックは除く。半分は、同じ種類のブロックを、かべの向こうにもう1つ置いてみる（出口へ行ける所があれば、そこを先に）
function wildBoard(Dopa, rng) {
  for (;;) {
    const made = randomData(Dopa, rng, { w: 5 + rng.int(2), h: 6 + rng.int(3), colors: 1 + rng.int(4), fill: 0.4 + rng.int(5) / 10 });
    const walls = drawWalls(rng, made);
    const solid = new Set(walls.map(String));
    const blocks = made.blocks.filter((b) => cellsOf(b).every((at) => !solid.has(String(at))));
    if (!walls.length || !blocks.length) continue;
    if (rng.chance(0.5)) {
      const [color, x, y, w, h] = rng.pick(blocks);
      // ほかにブロックがないとき、そこから行けるところ
      const spotsOf = (tx, ty) => Dopa.board.reach(Dopa.board.fromData({ ...made, walls, blocks: [[color, tx, ty, w, h]] }), 0);
      const near = spotsOf(x, y).map((p) => p.x + ',' + p.y);
      const taken = new Set([...walls, ...blocks.flatMap(cellsOf)].map(String));
      const far = [];
      for (let ty = 0; ty + h <= made.h; ty += 1) {
        for (let tx = 0; tx + w <= made.w; tx += 1) {
          const twin = [color, tx, ty, w, h];
          if (!near.includes(tx + ',' + ty) && cellsOf(twin).every((at) => !taken.has(String(at)))) far.push(twin);
        }
      }
      const out = far.filter(([, tx, ty]) => spotsOf(tx, ty).some((p) => p.exit));
      if (far.length) blocks.push(rng.pick(out.length ? out : far));
    }
    return Dopa.board.fromData({ ...made, walls, blocks });
  }
}

// でたらめな盤のうち、アイテムなしで解けるもの。しきりの両側に出口がある形も出る（材料の盤からは、ほとんど出ない）
function solidWild(Dopa, findSetups, rng, { max = 4, limit = 1000 } = {}) {
  for (;;) {
    const board = wildBoard(Dopa, rng);
    if (findSetups(Dopa, board, { max, limit })) return board;
  }
}

// かべでないマスが、いくつに分かれているか（ブロックは見ない）
function partsOf({ w, h, walls = [] }) {
  const seen = new Set(walls.map(({ x, y }) => y * w + x));
  let parts = 0;
  for (let start = 0; start < w * h; start += 1) {
    if (seen.has(start)) continue;
    parts += 1;
    seen.add(start);
    for (const queue = [start]; queue.length; ) {
      const at = queue.pop();
      const x = at % w;
      const next = [at - w, at + w, x > 0 ? at - 1 : -1, x < w - 1 ? at + 1 : -1];
      for (const to of next) {
        if (to < 0 || to >= w * h || seen.has(to)) continue;
        seen.add(to);
        queue.push(to);
      }
    }
  }
  return parts;
}

// 同じ色・同じ大きさの2個で、ほかのブロックがなくても、互いの場所へ行けないものがあるか
function hasFarTwins(Dopa, board) {
  return board.blocks.some((a, i) => {
    const twins = board.blocks.slice(i + 1).filter((b) => b.color === a.color && b.w === a.w && b.h === a.h);
    if (!twins.length) return false;
    const spots = Dopa.board.reach({ ...board, blocks: [a] }, a.id);
    return twins.some((b) => !spots.some((p) => p.x === b.x && p.y === b.y));
  });
}

module.exports = { solidData, placeAt, solidWild, wildBoard, partsOf, hasFarTwins };
