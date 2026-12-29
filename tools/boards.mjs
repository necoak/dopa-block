#!/usr/bin/env node
// ドパブロック 盤の道具：盤を作り、機械で解き、条件に合うものを選んで書き出す（docs/api.md 9.5節）。
//
// 盤のファイルは3種類。書き方は同じ（sourceOf）：
//   tests/helpers/pool.js         材料の盤。作った盤の全部。島の盤はここから選び、規則と判定のテストも使う。ゲームには入らない
//   tests/helpers/pool-<島>.js    島2からの盤の材料。pool.js の盤に、仕掛け（かべ・にじ）を混ぜて作る（MADE の1項目が1つ）。これもゲームには入らない
//   src/engine/boards.js          入っている盤。島の面で使う盤だけ
// 島の盤を決める手順：--make で材料を作る → --pick の表を見て選ぶ → src/engine/boards.js の ISLANDS に id を書く →
// --use で、使う盤だけを材料から boards.js に写す → --check
//
//   node tools/boards.mjs --check            入っている全部の盤を、使う面の条件（docs/api.md 2.5節・11.2節）で確かめ、盤ごとに1行出す
//                                            （通常の盤は、いちばん少ない手数の解き方 [[id, x, y], …] も1行）
//       --pool        材料の盤を、作ったときの条件（SETS）で確かめる
//   node tools/boards.mjs --use              src/engine/boards.js を、いまの ISLANDS で使う盤だけに書き直す
//   node tools/boards.mjs --make --only 面 --part k/K --work フォルダ
//                                            1つの面（SETS の name）の盤探しを K 個に分けたうちの k 番めだけを回し、
//                                            候補をフォルダに書く。もう書いてあれば飛ばす。フォルダはリポジトリの外にする
//                                            （--part を省くと、その面の全部。--only も省くと、全部の面を回して --merge まで行う）
//   node tools/boards.mjs --merge --work フォルダ
//                                            候補を集めて面ごとに選び、tests/helpers/pool.js に書き出す
//   --make・--merge・--check に、盤の種類（MADE の名前。--walls かべの盤、--rainbow にじの盤）を付けると、その種類の組と材料のファイルを
//                                            相手に、同じように作る・確かめる（--check は、もとの盤と、1枚だけで自動プレイに遊ばせた数も出す）。
//                                            --use は、付けなくても、全部の材料から探す
//   node tools/boards.mjs --pick --種類 --work フォルダ [--sets 6] [--n 400] [--fix 8=n705,5=d523]
//                                            島1つ分の盤の組を作り、短い自動プレイで測って、選びたい順の表と、ISLANDS に貼れる行を出す
//                                            （どの盤のファイルも書き換えない）。1回は2分以内。「続きがある」と出たら、同じコマンドをもう1度回す
//       --sets N      組の数。--n N は、目先の自動プレイの回数（2手先は、その1割）
//       --fix 面=id   その面の盤を決めうちにする（n はじまりが通常、d はじまりがドパモード）
//       --seed N      乱数のシード（省くと 1）
//       --workers N   並べて回す数（省くと CPU の数）
//       --dry         --merge と --use で、書き出さずに、結果だけを見る
//
// 終了コード: 0 合格・書き出した / 1 条件に合わない盤がある・候補が足りない / 2 使い方の間違い / 3 続きがある（--pick）
//
// - 盤を解く計算は、ここにだけ置く（src/ に入れない。遊んでいる端末では解かない）
// - どこへ動けるか・出口の前かは、必ず Dopa.board に聞く。見つけた解き方は Dopa.board.move で指し直して確かめる
// - 同じシードなら同じファイルになる。i 番めの盤は i だけで決まるので、分け方・並べる数・回す順は結果に関係しない。
//   探すのを打ち切るのは回数で決め、時間では決めない
//
// 下ごしらえ ＝ 出さずに置き直す手（企画書4節「盤の用意」）。いま出せるブロックを出して損をすることはない
// （消えると場所が空くだけ）ので、出せるものは、いつでも先に全部出してよい。
//
// export の関数は、テストと tools/sim.mjs も使う。

import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { availableParallelism, tmpdir } from 'node:os';
import { basename, join, dirname, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const HERE = dirname(fileURLToPath(import.meta.url));
const BOARDS_FILE = join(HERE, '..', 'src', 'engine', 'boards.js');
const helper = createRequire(import.meta.url)('../tests/helpers/engine.js');
const { POOL_FILE, loadMadeEngine, madeFile } = helper;
export const { loadEngine, loadPoolEngine } = helper;

// ---------------------------------------------------------------------------
// 探す手間の数（ゲームの数値ではない。盤の条件の数は config.boardGen と config.islands）
// ---------------------------------------------------------------------------
const LIMIT = 200000; // 下ごしらえを探すとき、調べる盤の数の上限（超えたら、数を答えずに null）
const ROUGH = 4000; // 作った盤をふるいにかけるときの上限（多くの盤を速く見る。超えた盤は捨てる）。SETS の limit で面ごとに変えられる

// ---------------------------------------------------------------------------
// 盤を解く小道具
// ---------------------------------------------------------------------------
// 同じ形の盤を1つにまとめるための名前を作る関数（同じ色・同じ大きさのブロックは入れ替わっても同じ盤）。
// 1回の探索で、始めの盤から1つ作る
function keyMaker({ w, blocks }) {
  const names = blocks.map((b) => b.color + b.w + b.h);
  const kinds = []; // id → 色と大きさの種類の番号
  blocks.forEach((b, i) => (kinds[b.id] = names.indexOf(names[i])));
  return (board) => {
    const codes = new Uint16Array(board.blocks.length);
    let n = 0;
    for (const b of board.blocks) {
      codes[n] = kinds[b.id] * 256 + b.y * w + b.x;
      n += 1;
    }
    return String.fromCharCode.apply(null, codes.sort());
  };
}

const cell = (p) => ({ x: p.x, y: p.y });
// 出口の前まで行けるなら、そのいちばん近いマス
const frontOf = (Dopa, board, id) => Dopa.board.reach(board, id).find((p) => p.exit);
// reach で行けると分かっているところへ動かした盤（道を探し直さないので速い。解き方は、あとで replay で確かめる）
const without = (board, id) => ({ ...board, blocks: board.blocks.filter((b) => b.id !== id) });
const withPlaced = (board, block, p) => ({ ...board, blocks: board.blocks.map((b) => (b === block ? { ...block, x: p.x, y: p.y } : b)) });

// 解き方を規則どおりに指していく。指せなければ null
export function replay(Dopa, board, moves) {
  let now = board;
  for (const m of moves) {
    now = Dopa.board.move(now, m.id, m.to).board;
    if (!now) return null;
  }
  return now;
}

// いま出せるブロック
export function openBlocks(Dopa, board) {
  return board.blocks.filter((b) => frontOf(Dopa, board, b.id)).map((b) => b.id);
}

// 出せるものがなくなるまで出す。{ board, moves }
function outAll(Dopa, board) {
  const moves = [];
  let now = board;
  for (let before = null; before !== now; ) {
    before = now;
    for (const { id } of before.blocks) {
      const to = frontOf(Dopa, now, id);
      if (!to) continue;
      now = without(now, id);
      moves.push({ id, to: cell(to) });
    }
  }
  return { board: now, moves };
}

// 下ごしらえなしで消し切れるか。1つの順で消し切れれば、どの順でも消し切れる
export function clearsAll(Dopa, board) {
  return !outAll(Dopa, board).board.blocks.length;
}

// ブロックが (x, y) にいるときのマスを、マスの集まり（24マスずつの2つの整数）に足す
function addCells(set, board, { w, h }, x, y) {
  for (let cy = y; cy < y + h; cy += 1) {
    for (let cx = x; cx < x + w; cx += 1) {
      const at = cy * board.w + cx;
      set[at < 24 ? 0 : 1] |= 1 << at % 24;
    }
  }
  return set;
}

// 行ける範囲を1マス広げた範囲のマスの集まり。ここが1つも空かなければ、そのブロックの行ける範囲は広がらない
const AROUND = [[0, 0], [0, -1], [1, 0], [0, 1], [-1, 0]];
function rimOf(board, block, spots) {
  const set = [0, 0];
  for (const p of spots) {
    for (const [dx, dy] of AROUND) {
      const x = p.x + dx;
      const y = p.y + dy;
      if (x >= 0 && y >= 0 && x + block.w <= board.w && y + block.h <= board.h) addCells(set, board, block, x, y);
    }
  }
  return set;
}

// 下ごしらえの1手の全部（出口の前でないマスに置き直す）。[{ board, move, wakes, near }]
// - wakes は、その手で出せるようになるかもしれないブロックの id：動かしたブロックが盤になければ出せるもの
//   （board に出せるブロックがないとき、ほかのブロックは出せるようにならない）
// - near は、置いたあとの盤でまた setupMoves を呼ぶときに渡すと、行ける範囲の変わらないブロックを調べ直さない（速さのためだけ）
function setupMoves(Dopa, board, near) {
  const meets = (set, other) => set[0] & other[0] || set[1] & other[1];
  const views = [];
  for (const b of board.blocks) {
    const old = near && near.views[b.id];
    if (old && b.id !== near.id && !meets(old.rim, near.touched)) {
      views[b.id] = old;
      continue;
    }
    const spots = Dopa.board.reach(board, b.id);
    views[b.id] = { spots, rim: rimOf(board, b, spots) };
  }
  const out = [];
  for (const block of board.blocks) {
    const { id } = block;
    const { spots } = views[id];
    if (spots.length < 2) continue;
    const left = addCells([0, 0], board, block, block.x, block.y);
    const gone = without(board, id);
    const wakes = gone.blocks.filter((b) => meets(views[b.id].rim, left) && frontOf(Dopa, gone, b.id)).map((b) => b.id);
    for (const p of spots) {
      if (!p.steps || p.exit) continue;
      const touched = addCells([...left], board, block, p.x, p.y);
      out.push({ board: withPlaced(board, block, p), move: { id, to: cell(p) }, wakes, near: { id, views, touched } });
    }
  }
  return out;
}

function trail(node) {
  const parts = [];
  for (let n = node; n; n = n.from) parts.push(n.moves);
  return parts.reverse().flat();
}

// 下ごしらえの最少の数と、その解き方。{ setups, moves } か null（max 手以内にない、limit で打ち切った）。
// 「出せるものを全部出す → 置き直し1手ずつの幅優先」（docs/api.md 2.5節）。onLimit は、打ち切ったときに呼ぶ
export function findSetups(Dopa, board, { max, limit = LIMIT, onLimit = () => {} }) {
  const start = { ...outAll(Dopa, board), from: null };
  if (!start.board.blocks.length) return { setups: 0, moves: start.moves };
  const keyOf = keyMaker(board);
  const seen = new Set([keyOf(start.board)]);
  let layer = [start];
  for (let setups = 1; setups <= max && layer.length; setups += 1) {
    const found = [];
    for (const from of layer) {
      // from の盤には出せるブロックがないので、置いたあとに出せるのは、まず wakes の中のどれか
      for (const { board: placed, move, wakes, near } of setupMoves(Dopa, from.board, from.near)) {
        if (setups === max && !wakes.length) continue;
        if (setups < max) {
          const key = keyOf(placed);
          if (seen.has(key)) continue;
          if (seen.size >= limit) {
            onLimit();
            return null;
          }
          seen.add(key);
        }
        const opens = wakes.some((id) => frontOf(Dopa, placed, id));
        const rest = opens ? outAll(Dopa, placed) : { board: placed, moves: [] };
        const node = { board: rest.board, moves: [move, ...rest.moves], from, near: opens ? null : near };
        if (!rest.board.blocks.length) return { setups, moves: trail(node) };
        if (setups === max) continue;
        if (opens) {
          const after = keyOf(rest.board);
          if (seen.has(after)) continue;
          seen.add(after);
        }
        found.push(node);
      }
    }
    layer = found;
  }
  return null;
}

// 始めに setups 手だけ続けて置き直せば、残りを途切れずに全部出せる解き方。{ moves } か null
export function findFrontSetups(Dopa, board, setups, { limit = LIMIT } = {}) {
  const keyOf = keyMaker(board);
  const seen = new Set([keyOf(board)]);
  let layer = [{ board, moves: [], from: null }];
  for (let k = 1; k <= setups; k += 1) {
    const found = [];
    for (const from of layer) {
      for (const { board: placed, move, near } of setupMoves(Dopa, from.board, from.near)) {
        const key = keyOf(placed);
        if (seen.has(key)) continue;
        if (seen.size >= limit) return null;
        seen.add(key);
        const node = { board: placed, moves: [move], from, near };
        if (k < setups) found.push(node);
        else if (clearsAll(Dopa, placed)) return { moves: trail(node).concat(outAll(Dopa, placed).moves) };
      }
    }
    layer = found;
  }
  return setups === 0 && clearsAll(Dopa, board) ? { moves: outAll(Dopa, board).moves } : null;
}

// でたらめな順に出して n 回（k 回めのシードは seed + k）。1個出す直前ごとに、1つの場面と数える
export function randomOrders(Dopa, board, { n, seed }) {
  const { manyOpen } = Dopa.config.boardGen.dopa;
  const first = openBlocks(Dopa, board);
  const counts = []; // 場面ごとの、出せるブロックの数
  let cleared = 0;
  for (let k = 0; k < n; k += 1) {
    const rng = Dopa.rng.create(seed + k);
    let now = board;
    let open = first;
    while (open.length) {
      counts.push(open.length);
      now = Dopa.board.tap(now, rng.pick(open)).board;
      // 1度出せるようになったブロックは、ほかが消えても出せるまま。だから、まだのものだけを見直す
      const known = open;
      open = now.blocks.filter((b) => known.includes(b.id) || frontOf(Dopa, now, b.id)).map((b) => b.id);
    }
    if (!now.blocks.length) cleared += 1;
  }
  const many = counts.filter((c) => c >= manyOpen).length;
  return { cleared, manyShare: many / (counts.length || 1), meanOpen: Dopa.util.average(counts) };
}

// ---------------------------------------------------------------------------
// 盤の条件（docs/api.md 2.5節の表。数は config.boardGen と config.islands）
// ---------------------------------------------------------------------------
const wallsOf = (data) => data.walls || []; // かべのない盤のデータには、walls がない
const isRainbow = ([color]) => color === 'rainbow';
const ID_FORM = { normal: /^n\d{3,4}$/, dopa: /^d\d{3,4}$/ };

// 盤に混ぜる仕掛け。1つが1項目で、名前は、数の幅を書く config.islands の行の項目と同じ。並びは、盤に置く順・表に出す順。
//   label    表とまちがいの言葉に出す名前
//   count    盤のデータの中の数
//   put      盤のデータに、range（幅。両端を含む）の数だけ置いたもの。置けなければ null
//   without  外したときの盤のデータ（base は、もとの盤のデータ）。plain は、そのときの下ごしらえの前に書く言葉
//   pack     盤の1行の、うしろに足す組（なければ付けない）。initial は、その色のブロックの頭文字。読むほうは sourceOf が書き出す unpack
// いまある仕掛けの組み合わせは、MADE に書くだけで足せる。新しい仕掛けは、ここのほかに、盤の見分け方（lookOf）・もとの盤の探し方（basesOf）・
// unpack も見直す
export const GIMMICKS = {
  walls: { label: 'かべ', count: (data) => wallsOf(data).length, put: withWalls, without: ({ walls, ...data }) => data, plain: 'かべがないと', pack: (data) => wallsOf(data).flat().join('') },
  rainbow: { label: 'にじ', count: (data) => data.blocks.filter(isRainbow).length, put: withRainbow, without: withoutRainbow, plain: 'もとの色だと', initial: 'n' },
};
const rangeOf = (place, name) => place[name] || [0, 0]; // 面の行や組に項目がなければ、0個

const ordersOf = (Dopa, board) => {
  const { orderRuns: n, orderSeed: seed } = Dopa.config.boardGen.dopa;
  return randomOrders(Dopa, board, { n, seed });
};

const within = (n, [low, high]) => n >= low && n <= high;

// 1×1 のブロックの割合
const tinyShare = (data) => data.blocks.filter((b) => b[3] * b[4] === 1).length / data.blocks.length;

// 盤 id を使っている面の条件（config.islands の1つずつ）
const stagesUsing = (Dopa, kind, id) =>
  Dopa.config.islands.flatMap((island, i) => island[kind].filter((_, j) => Dopa.boards.islands[i][kind][j] === id));

// 盤1つの、条件に合わないところの一覧（なければ空）。kind は 'normal' ／ 'dopa'。
// stages は、置ける面の条件 [{ w, h, colors, setups, walls, rainbow }]（どれか1つに合えばよい。仕掛けの項目がなければ、0個）。
// 省くと、いま使っている面で、ちょうど1つでなければ不合格
export function checkBoard(Dopa, kind, data, stages = null) {
  const shape = [...Dopa.board.problems(data)];
  if (shape.length) return shape; // 形が崩れた盤は、解いてみない
  const out = [];
  const board = Dopa.board.fromData(data);
  const { boardGen } = Dopa.config;
  const places = stages || stagesUsing(Dopa, kind, data.id);
  if (!stages && places.length !== 1) out.push('使っている面が ' + places.length + 'つ（1つ）');
  const sameSize = places.filter((s) => s.w === data.w && s.h === data.h && s.colors === data.exits.length);
  const sameSetups = sameSize.filter((s) => within(data.setups, s.setups));
  if (!sameSize.length) out.push('この大きさと色の数の面がない');
  else if (!sameSetups.length) out.push('下ごしらえ ' + data.setups + '手の面がない');
  let near = sameSetups.length ? sameSetups : sameSize;
  for (const [name, { label, count }] of Object.entries(GIMMICKS)) {
    if (!near.length) break;
    near = near.filter((s) => within(count(data), rangeOf(s, name)));
    if (!near.length) out.push(label + ' ' + count(data) + '個の面がない');
  }
  if (tinyShare(data) > boardGen.maxTinyShare) out.push('1×1 のブロックの割合が ' + tinyShare(data).toFixed(2) + '（' + boardGen.maxTinyShare + '以下）');
  const open = openBlocks(Dopa, board).length;
  if (open < boardGen[kind].minOpen) out.push('始めに出せるブロックが ' + open + '個（' + boardGen[kind].minOpen + '個以上）');
  const found = findSetups(Dopa, board, { max: Number.isInteger(data.setups) ? data.setups : 0 });
  if (!found) out.push('下ごしらえ ' + data.setups + '手では解けない（決めた数まで探して見つからない）');
  else if (found.setups !== data.setups) out.push('setups が ' + data.setups + ' なのに、下ごしらえ ' + found.setups + '手で解ける');
  else {
    const end = replay(Dopa, board, found.moves);
    if (!end || end.blocks.length) out.push('見つけた解き方を指し直しても消し切れない');
  }
  const par = kind === 'normal' ? data.blocks.length + data.setups : null;
  if (data.par !== par) out.push('par が ' + data.par + '（正しくは ' + par + '）');
  if (kind === 'normal') return out;

  const { minBlocks, orderRuns, manyOpen, minManyShare } = boardGen.dopa;
  if (data.blocks.length < minBlocks) out.push('ブロックが ' + data.blocks.length + '個（' + minBlocks + '個以上）');
  const { cleared, manyShare } = ordersOf(Dopa, board);
  if (cleared < orderRuns) out.push('でたらめな順で消し切れたのが ' + cleared + '/' + orderRuns + '回');
  if (manyShare < minManyShare) out.push('出せるブロックが' + manyOpen + '個以上ある場面の割合が ' + manyShare.toFixed(2) + '（' + minManyShare + '以上）');
  return out;
}

// 左右の反転と色の入れ替えで同じになる盤は、同じ名前になる。色は、その色の出口の場所で書く（同じ色の出口は1つ）。
// かべだけがちがう盤は、ちがう名前になる。にじ（出口のない色）は、どの出口の場所ともちがう、色の名前のまま書く
export function lookOf({ w, h, exits, blocks, walls = [] }) {
  const looks = [false, true].map((flip) => {
    const place = {};
    for (const [color, side, at, len] of exits) {
      const upright = side === 'left' || side === 'right';
      const where = flip && upright ? (side === 'left' ? 'right' : 'left') : side;
      place[color] = where + (flip && !upright ? w - at - len : at) + len;
    }
    const list = blocks.map(([color, x, y, bw, bh]) => (place[color] || color) + ':' + (flip ? w - x - bw : x) + y + bw + bh);
    const solid = walls.map(([x, y]) => (flip ? w - 1 - x : x) + '' + y);
    return [Object.values(place), list, solid].map((part) => part.sort().join()).join('|');
  });
  return w + 'x' + h + '|' + looks.sort()[0];
}

// 入っている盤の全部。[{ kind, data, problems }]。problemsOf は盤1つの確かめ方（省くと checkBoard）
export function checkAll(Dopa, boards = Dopa.boards, problemsOf = (kind, data) => checkBoard(Dopa, kind, data)) {
  const rows = [];
  const ids = new Set();
  const looks = new Map();
  for (const kind of ['normal', 'dopa']) {
    for (const data of boards[kind]) {
      const problems = [...problemsOf(kind, data)];
      if (!ID_FORM[kind].test(data.id)) problems.push('id の形が正しくない');
      if (ids.has(data.id)) problems.push('id が重なっている');
      ids.add(data.id);
      const look = lookOf(data);
      if (looks.has(look)) problems.push('左右の反転と色の入れ替えで ' + looks.get(look) + ' と同じ盤');
      else looks.set(look, data.id);
      rows.push({ kind, data, problems });
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// 盤を作る（--make）
// ---------------------------------------------------------------------------
// 作る盤の組。1行が1つの盤の形で、名前（name）は乱数のシードに入る（変えると、別の盤になる）
//   w・h・colors・setups  大きさ・色の数・下ごしらえの最少の数の幅（両端を含む）
//   keep       そのまま残す盤（id も中身も変えない。src/engine/boards.js に入っているもの）
//   count      keep を入れた盤の数
//   fill       マスのうちブロックが占める割合の幅
//   tries      作ってみる盤の数、parts はそれをいくつに分けて回すか（1つが4並列で1分くらい）
//   minBlocks  ブロックの数の下限（docs/backlog.md T-201 の4。始めの盤の感じを保つ）
//   minFlow    出せるブロックが3個以上ある場面の割合の下限。通常は、始めに下ごしらえを全部済ませたあとの割合
//              （済ませれば残りを途切れずに出し切れる盤だけを選ぶ）
//   limit      ふるいの上限（省くと ROUGH）。いちばん大きい盤は、広く探さないと見つからない
const SETS = [
  { name: '通常1', key: 'n1', kind: 'normal', w: 5, h: 6, colors: 3, setups: [1, 1], keep: ['n004'], count: 25, fill: [0.75, 0.9], tries: 1200000, parts: 2, minBlocks: 12, minFlow: 0.75 },
  { name: '通常2', key: 'n2', kind: 'normal', w: 5, h: 6, colors: 4, setups: [2, 2], keep: ['n005'], count: 25, fill: [0.75, 0.9], tries: 6400000, parts: 8, minBlocks: 12, minFlow: 0.75 },
  { name: '通常3', key: 'n3', kind: 'normal', w: 6, h: 7, colors: 3, setups: [3, 3], keep: ['n006'], count: 25, fill: [0.75, 0.9], tries: 540000, parts: 9, minBlocks: 15, minFlow: 0.7 },
  { name: '通常4', key: 'n4', kind: 'normal', w: 6, h: 7, colors: 4, setups: [4, 4], keep: [], count: 50, fill: [0.8, 0.92], tries: 600000, parts: 15, minBlocks: 15, minFlow: 0.5 },
  { name: '通常5', key: 'n5', kind: 'normal', w: 5, h: 6, colors: 3, setups: [0, 0], keep: [], count: 25, fill: [0.75, 0.9], tries: 200000, parts: 1, minBlocks: 12, minFlow: 0.75 },
  { name: '通常6', key: 'n6', kind: 'normal', w: 6, h: 7, colors: 4, setups: [3, 3], keep: [], count: 25, fill: [0.75, 0.9], tries: 200000, parts: 4, minBlocks: 15, minFlow: 0.6 },
  { name: '通常8', key: 'n8', kind: 'normal', w: 6, h: 8, colors: 4, setups: [4, 5], keep: [], count: 25, fill: [0.82, 0.94], tries: 240000, parts: 16, minBlocks: 16, minFlow: 0.5, limit: 8000 },
  { name: 'ドパモード', key: 'd', kind: 'dopa', w: 5, h: 6, colors: 3, setups: [0, 0], keep: ['d006', 'd007', 'd008'], count: 100, fill: [0.75, 0.9], tries: 2000000, parts: 4, minBlocks: 12, minFlow: 0.8 },
];
const FIRST_ID = { normal: 7, dopa: 9 }; // 新しい盤に付ける id の始まり（n007〜・d009〜）。SETS の順に続けて付ける
const CHUNK = 500; // 1回にまとめて回す数（結果には関係しない）
const MISSES = 40; // ブロックを置く場所が続けて見つからなければ、あきらめて作り直す
const STEADY = { runs: 200, margin: 0.02 }; // 選ぶ前に、別のシードで runs 回数え直し、minFlow ＋ margin 以上の盤だけを残す
const ALIKE = 0.5; // 同じ場所に同じ大きさのブロックがある割合がこれを超える2つの盤は、似すぎているので両方は選ばない
const MAX_ONE_COLOR = 0.5; // いちばん多い色のブロックの割合の上限（これを超える新しい盤は選ばない）

const CUT = 2; // もとの盤からはずすブロックの数の上限
const MADE_CHUNK = 50; // 仕掛けの盤で、1回にまとめて回す数（結果には関係しない）
const SOLO = 80; // 盤1枚だけで遊ばせる回数（自動プレイごと。シードは1から）
const SURE = 0.95; // 選ぶとき、2手先まで読む自動プレイの、1枚だけのクリアの割合がこれ以上の盤を先にする
const MAX_PER_BASE = 3; // 1つの組で、同じもとの盤から残す数の上限
const PEEK = 8; // そのうち、盤を解く前に見る回数（SOLO 以下。結果には関係しない）
const PLAYERS = ['greedy', 'ahead']; // 目先の1手だけ・2手先まで

// 盤の種類（島2から。docs/api.md 11.9〜11.11節）。1つが1項目で、名前は、使い方の --<名前> と、乱数のシードの頭。
// はじめからは作らず、材料の盤（もとの盤）のブロックを0〜2個はずし、mix の仕掛けを混ぜる（かべは空いたマスに置き、にじは残ったブロックを替える）。
//   island   どの島の盤か（config.islands の key）。材料のファイルは tests/helpers/pool-<key>.js。もとの盤に使えない盤は、この島より前の
//            全部の島の盤と、そのもとの盤（1つのもとの盤は、1つの面にだけ使う）
//   label    表とファイルの先頭に出す名前（「◯◯の盤」「◯◯のある盤」）
//   mix      混ぜる仕掛け（GIMMICKS の名前）。その島の行にある仕掛けの項目の全部
//   without  外してくらべる仕掛け。外すと同じ下ごしらえの数では解けない盤（その仕掛けが要る盤）を先に選ぶ。空なら、くらべない
//   firstId  id の始まり。材料の盤（n004〜n203）・かべ（301〜）・にじ（501〜744）・テスト用（900〜999）を使っているので、次は 1001 から
//   loader   読み込む関数の名前（ファイルの先頭に書くだけ。省くと loadMadeEngine）
//   sets     盤の組。1行が、同じ形の面（stages）に置ける盤。大きさ・色の数・下ごしらえ・仕掛けの数の幅は、ここに書かず、その面の
//            config.islands の行から取る（面が2つ以上なら、幅を合わせたもの。readFaces）。SETS とちがうのは：
//     count      選ぶ数の上限（足りなければ、あるだけ）
//     minBlocks  もとの盤の下限（SETS）から、はずす2個を引いた数
//     fair       true なら、かたよりのない盤（isFair）を先に選ぶ（面の役目が「ふつう」「難しい」「山場」）
//     clear      先に選ぶ盤の、1枚だけで遊んだときの目先のクリアの割合の幅（足りなければ、外れた盤も選ぶ。ゲームの目標ではない）。省くと全部
//     greedy     1枚だけで遊んだときの目先のクリアの割合の幅。外れた盤は候補に入れない（2手先の自動プレイは時間がかかるので、選ばれない盤を先にはずす）。省くと全部
//     first      始めのにじ：'open' は、始めにすぐ出せるものが1個以上（にじの紹介の1面め）、'shut' は、すぐ出せないものが1個以上（掘り出す）。省くと見ない
export const MADE = {
  walls: {
    island: 'wall',
    label: 'かべ',
    mix: ['walls'],
    without: [],
    firstId: 301, // その手前は空けておく（D-082）
    loader: 'loadWallEngine',
    sets: [
      { name: 'かべ1', key: 'wn1', kind: 'normal', stages: [1], count: 20, tries: 1000, parts: 1, minBlocks: 10, minFlow: 0.7, clear: [0.95, 1] },
      { name: 'かべ2', key: 'wn2', kind: 'normal', stages: [2], count: 20, tries: 2000, parts: 1, minBlocks: 10, minFlow: 0.7, clear: [0.95, 1] },
      { name: 'かべ3', key: 'wn3', kind: 'normal', stages: [3], count: 20, tries: 1500, parts: 2, minBlocks: 13, minFlow: 0.5, fair: true, clear: [0.8, 0.98] },
      { name: 'かべ4', key: 'wn4', kind: 'normal', stages: [4], count: 20, tries: 2500, parts: 2, minBlocks: 13, minFlow: 0.5, fair: true, clear: [0.8, 0.98] },
      { name: 'かべ5', key: 'wn5', kind: 'normal', stages: [5, 9], count: 20, tries: 2000, parts: 1, minBlocks: 10, minFlow: 0.7, clear: [0.95, 1] },
      { name: 'かべ6', key: 'wn6', kind: 'normal', stages: [6], count: 20, tries: 5000, parts: 2, minBlocks: 13, minFlow: 0.5, fair: true, clear: [0.8, 0.98] },
      { name: 'かべ7', key: 'wn7', kind: 'normal', stages: [7], count: 20, tries: 2500, parts: 2, minBlocks: 13, minFlow: 0.5, fair: true, clear: [0.8, 0.98] },
      { name: 'かべ8', key: 'wn8', kind: 'normal', stages: [8], count: 20, tries: 20000, parts: 4, minBlocks: 13, minFlow: 0.45, fair: true, clear: [0.4, 0.75] },
      { name: 'かべ10', key: 'wn10', kind: 'normal', stages: [10], count: 20, tries: 30000, parts: 6, minBlocks: 14, minFlow: 0.45, limit: 8000, fair: true, clear: [0.4, 0.75] },
      { name: 'かべド', key: 'wd', kind: 'dopa', stages: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], count: 40, tries: 4000, parts: 1, minBlocks: 12, minFlow: 0.8 },
    ],
  },
  rainbow: {
    island: 'rainbow',
    label: 'にじ',
    mix: ['walls', 'rainbow'],
    without: ['rainbow'],
    firstId: 501,
    loader: 'loadRainbowEngine',
    sets: [
      { name: 'にじ1', key: 'rn1', kind: 'normal', stages: [1], first: 'open', count: 20, tries: 300, parts: 1, minBlocks: 10, minFlow: 0.7, clear: [0.95, 1] },
      { name: 'にじ2', key: 'rn2', kind: 'normal', stages: [2], first: 'shut', count: 20, tries: 400, parts: 1, minBlocks: 10, minFlow: 0.7, clear: [0.95, 1] },
      { name: 'にじ3', key: 'rn3', kind: 'normal', stages: [3], first: 'shut', count: 30, tries: 600, parts: 1, minBlocks: 13, minFlow: 0.5, fair: true, greedy: [0.7, 0.99], clear: [0.8, 0.95] },
      { name: 'にじ4', key: 'rn4', kind: 'normal', stages: [4], first: 'shut', count: 30, tries: 2000, parts: 2, minBlocks: 13, minFlow: 0.5, fair: true, greedy: [0.7, 0.99], clear: [0.85, 0.97] },
      { name: 'にじ5', key: 'rn5', kind: 'normal', stages: [5, 9], first: 'shut', count: 20, tries: 300, parts: 1, minBlocks: 10, minFlow: 0.7, clear: [0.95, 1] },
      { name: 'にじ6', key: 'rn6', kind: 'normal', stages: [6], first: 'shut', count: 30, tries: 12000, parts: 3, minBlocks: 13, minFlow: 0.5, fair: true, greedy: [0.7, 0.99], clear: [0.8, 0.95] },
      { name: 'にじ7', key: 'rn7', kind: 'normal', stages: [7], first: 'shut', count: 30, tries: 4500, parts: 3, minBlocks: 13, minFlow: 0.5, fair: true, greedy: [0.7, 0.99], clear: [0.8, 0.95] },
      { name: 'にじ8', key: 'rn8', kind: 'normal', stages: [8], first: 'shut', count: 40, tries: 40000, parts: 8, minBlocks: 13, minFlow: 0.45, fair: true, greedy: [0.3, 0.9], clear: [0.4, 0.75] },
      { name: 'にじ10', key: 'rn10', kind: 'normal', stages: [10], first: 'shut', count: 40, tries: 60000, parts: 12, minBlocks: 14, minFlow: 0.45, limit: 8000, fair: true, greedy: [0.3, 0.9], clear: [0.4, 0.75] },
      { name: 'にじド1', key: 'rd1', kind: 'dopa', stages: [1, 2], first: 'open', count: 20, tries: 400, parts: 1, minBlocks: 12, minFlow: 0.8 },
      { name: 'にじド3', key: 'rd3', kind: 'dopa', stages: [3, 4, 5, 6, 7, 8, 9, 10], first: 'shut', count: 40, tries: 800, parts: 1, minBlocks: 12, minFlow: 0.8 },
    ],
  },
};
readFaces(loadEngine().config.islands);

// 盤の種類ごとに、何番めの島か（at。0から）を入れ、組に、面の行から取った数と、種類の名前（made）を足す
function readFaces(islands) {
  for (const [made, item] of Object.entries(MADE)) {
    item.at = islands.findIndex((island) => island.key === item.island);
    if (item.at < 0) fail('config.islands に、--' + made + ' の島（' + item.island + '）がない');
    item.mix = Object.keys(GIMMICKS).filter((name) => item.mix.includes(name)); // 置く順にそろえる
    item.sets = item.sets.map((set) => {
      const faces = set.stages.map((n) => islands[item.at][set.kind][n - 1]);
      const [{ w, h, colors, setups, ...extra }] = faces;
      if (faces.some((s) => s.w !== w || s.h !== h || s.colors !== colors)) fail(set.name + ' の面の、大きさか色の数がそろっていない');
      const unknown = Object.keys(extra).filter((name) => !item.mix.includes(name));
      if (unknown.length) fail(set.name + ' の面にある ' + unknown.join('・') + ' が、--' + made + ' の mix にない');
      const span = (name) => [Math.min(...faces.map((s) => rangeOf(s, name)[0])), Math.max(...faces.map((s) => rangeOf(s, name)[1]))];
      return { ...set, made, w, h, colors, setups: span('setups'), ...Object.fromEntries(item.mix.map((name) => [name, span(name)])) };
    });
  }
}

// 盤のデータを1つ作る（置けなければ null）。出口は、色ごとに別の辺に置く
function makeData(Dopa, rng, { w, h, colors }, fill) {
  const { shapes, boardGen } = Dopa.config;
  const names = Dopa.config.colors.slice(0, colors).map((c) => c.key);
  const sides = rng.shuffle(['top', 'right', 'bottom', 'left']);
  const exits = names.map((color, i) => {
    const len = rng.between(...boardGen.exitLen);
    return [color, sides[i], rng.int((sides[i] === 'top' || sides[i] === 'bottom' ? w : h) - len + 1), len];
  });
  const fits = (exit, bw, bh) => (exit[1] === 'top' || exit[1] === 'bottom' ? bw : bh) <= exit[3];
  const [low, high] = fill.map((rate) => rate * w * h);
  const cells = new Array(w * h).fill(false);
  const blocks = [];
  let area = 0;
  for (let miss = 0; area < low; ) {
    if (miss > MISSES) return null;
    miss += 1;
    const [bw, bh] = rng.pick(shapes);
    const x = rng.int(w - bw + 1);
    const y = rng.int(h - bh + 1);
    let free = area + bw * bh <= high;
    for (let cy = y; free && cy < y + bh; cy += 1) for (let cx = x; cx < x + bw; cx += 1) if (cells[cy * w + cx]) free = false;
    const usable = free ? exits.filter((e) => fits(e, bw, bh)) : [];
    if (!usable.length) continue;
    for (let cy = y; cy < y + bh; cy += 1) for (let cx = x; cx < x + bw; cx += 1) cells[cy * w + cx] = true;
    blocks.push([rng.pick(usable)[0], x, y, bw, bh]);
    area += bw * bh;
    miss = 0;
  }
  return { w, h, exits, blocks };
}

// i 番めの盤を作り、条件に合えば候補にする。盤ごとに別のシードなので、どの順・何並列で回しても同じ
function tryOne(Dopa, set, seed, i) {
  if (set.made) return tryMade(Dopa, set, seed, i);
  const rng = Dopa.rng.create('boards:' + seed + ':' + set.name + ':' + i);
  const data = makeData(Dopa, rng, set, set.fill);
  const found = data && measure(Dopa, set, { i, data });
  return found && set.kind === 'dopa' ? improve(Dopa, set, found) : found;
}

// 材料の盤（1度だけ読む）と、そのうち、もう使っている盤 { 盤の id: 島の番号 }：種類 made の島より前の、全部の島の盤と、そのもとの盤
let materials = null;
const poolBoards = () => (materials = materials || loadPoolEngine().boards);
const taken = {};
function takenBoards(made, kind) {
  const name = made + kind;
  if (!taken[name]) {
    const { boards } = loadEngine();
    taken[name] = {};
    boards.islands.slice(0, MADE[made].at).forEach((island, i) => {
      for (const id of island[kind]) for (const used of [id, ...basesOf(poolBoards(), kind, boards[kind].find((d) => d.id === id))]) taken[name][used] = i + 1;
    });
  }
  return taken[name];
}
const freeBoards = (made, kind) => poolBoards()[kind].filter((d) => !takenBoards(made, kind)[d.id]);

// 出口に接するマス（かべを置けない）
const exitCells = ({ w, h, exits }) =>
  exits.flatMap(([, side, at, len]) =>
    Array.from({ length: len }, (_, k) => (side === 'top' ? [at + k, 0] : side === 'bottom' ? [at + k, h - 1] : side === 'left' ? [0, at + k] : [w - 1, at + k])),
  );

// もとの盤からブロックを0〜2個はずしたデータ。色がなくなるなら null
function cutBlocks(rng, { w, h, exits, blocks: all }) {
  const drop = rng.shuffle(all.map((_, k) => k)).slice(0, rng.int(CUT + 1));
  const blocks = all.filter((_, k) => !drop.includes(k));
  return exits.every(([color]) => blocks.some((b) => b[0] === color)) ? { w, h, exits, blocks } : null;
}

// 盤のデータの空いたマスに、かべを置いたもの。置くマスが足りないなら null
function withWalls(rng, range, data) {
  const full = new Set(exitCells(data).map(String));
  for (const [, x, y, bw, bh] of data.blocks) for (let cy = y; cy < y + bh; cy += 1) for (let cx = x; cx < x + bw; cx += 1) full.add(cx + ',' + cy);
  const free = [];
  for (let y = 0; y < data.h; y += 1) for (let x = 0; x < data.w; x += 1) if (!full.has(x + ',' + y)) free.push([x, y]);
  const n = rng.between(...range);
  if (free.length < n) return null;
  const walls = rng.shuffle(free).slice(0, n).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  return { ...data, ...(n && { walls }) };
}

// 盤のデータのブロックのいくつかを、にじに替えたもの。どの色も、にじでないブロックが1個は残るようにする。残せないなら null
function withRainbow(rng, [low, high], data) {
  const picked = rng.shuffle(data.blocks.map((_, k) => k)).slice(0, rng.between(low, high));
  const blocks = data.blocks.map((b, k) => (picked.includes(k) ? ['rainbow', ...b.slice(1)] : b));
  return data.exits.every(([color]) => blocks.some((b) => b[0] === color)) ? { ...data, blocks } : null;
}

// にじを、もとの盤 base での色にもどしたもの
function withoutRainbow(data, base) {
  const colorAt = (b) => base.blocks.find((v) => same(v.slice(1), b.slice(1)))[0];
  return { ...data, blocks: data.blocks.map((b) => (isRainbow(b) ? [colorAt(b), ...b.slice(1)] : b)) };
}

// 始めのにじが、組の決まり（first）どおりか
function isFirstRight(set, data, open) {
  const rainbows = data.blocks.flatMap((b, id) => (isRainbow(b) ? [id] : []));
  return !set.first || rainbows.some((id) => open.includes(id) === (set.first === 'open'));
}

// 種類 made の without の仕掛けを外した盤の、下ごしらえの最少の数。data の数（setups）までに解けなければ null、
// 調べる盤の数の上限で打ち切ったら undefined
function plainSetups(Dopa, made, data, setups, base, limit, names = MADE[made].without) {
  const plain = names.reduce((now, name) => GIMMICKS[name].without(now, base), data);
  let over = false;
  const found = findSetups(Dopa, Dopa.board.fromData(plain), { max: setups, limit, onLimit: () => (over = true) });
  return over ? undefined : found && found.setups;
}

// i 番めの、仕掛けの盤。条件に合えば候補にする（通常の盤は、1枚だけで遊ばせた数 solo も、without のある種類は、
// その仕掛けが要る盤か needed も付ける：外すと、同じ下ごしらえの数では解けない）
function tryMade(Dopa, set, seed, i) {
  const { made } = set;
  const { mix, without: tested } = MADE[made];
  const rng = Dopa.rng.create(made + ':' + seed + ':' + set.name + ':' + i);
  const base = rng.pick(freeBoards(made, set.kind).filter((d) => d.w === set.w && d.h === set.h && d.exits.length === set.colors));
  const data = mix.reduce((now, name) => now && GIMMICKS[name].put(rng, set[name], now), cutBlocks(rng, base));
  if (!data) return null;
  const open = openBlocks(Dopa, Dopa.board.fromData(data));
  if (open.length < Dopa.config.boardGen[set.kind].minOpen || !isFirstRight(set, data, open)) return null;
  if (set.kind === 'normal' && !worthSolving(Dopa, set, data)) return null;
  const found = measure(Dopa, set, { i, data });
  if (!found) return null;
  const out = { ...found, base: base.id };
  const needed = () => tested.length && { needed: plainSetups(Dopa, made, data, found.setups, base, set.limit || ROUGH) === null };
  if (set.kind === 'dopa') return { ...out, ...needed() };
  const solo = {};
  for (const player of PLAYERS) {
    const { stray, ...rates } = soloPlay(Dopa, set, { ...data, setups: found.setups }, player);
    if (stray || (set[player] && !within(rates.clear, set[player]))) return null;
    solo[player] = rates;
  }
  return { ...out, solo, ...needed() };
}

// 解く前のふるい（速さのためだけ。結果は変わらない）：目先の自動プレイが始めの数回で、上限に着くか、決めた数より少ない下ごしらえで
// 消し切るなら、解いても候補にならない
function worthSolving(Dopa, set, data) {
  const board = Dopa.board.fromData(data);
  return remembering(Dopa, () => {
    for (let seed = 1; seed <= PEEK; seed += 1) {
      const { cleared, setups } = Dopa.sim.playBoard({ board, player: 'greedy', seed });
      if (!cleared || setups < set.setups[0]) return false;
    }
    return true;
  });
}

// 通常の盤1枚だけを、アイテムなし・面と同じ手数で、シード1〜SOLO で遊ばせる。{ clear, high, stray }：
// clear はクリアの割合、high は「すごーい！」以上の割合（消し切った回のうち。tools/sim.mjs の面の表と同じ数え方）、
// stray は置き直しの上限に着いた回数（着くのは、1度まちがうと迷い続ける盤。D-082）。上限は、手数のない回（playBoard）で見る。
// 同じシードなら、どちらも同じ手を指すので、手数のある回で消し切ったシードは、指し直さなくてよい
function soloPlay(Dopa, place, data, player) {
  const rows = soloRows(Dopa, place, data, player, { seeds: seedsTo(SOLO) });
  const done = rows.filter((r) => r.cleared);
  const high = done.filter((r) => ['best', 'great'].includes(r.log[0].grade));
  const board = Dopa.board.fromData(data);
  const stray = remembering(Dopa, () => rows.filter((r) => !r.cleared && !Dopa.sim.playBoard({ board, player, seed: r.seed }).cleared).length);
  return { clear: done.length / SOLO, high: high.length / (done.length || 1), stray };
}

const seedsTo = (n) => Array.from({ length: n }, (_, i) => i + 1);

// その盤1枚だけを、面と同じ手数で、シード seeds で遊ばせた回。items は、始めに持つアイテム。
// 遊ぶあいだだけ、島を、その盤1枚の1面だけのものに差しかえる
function soloRows(Dopa, place, data, player, { seeds, items = [] }) {
  const { config, boards } = Dopa;
  const { normal } = config.runs;
  const { startItems } = normal;
  const id = 'n900';
  const { w, h, colors, setups } = place;
  const face = { w, h, colors, setups, ...Object.fromEntries(MADE[place.made].mix.map((name) => [name, place[name]])) };
  try {
    Dopa.config = { ...config, islands: [{ ...config.islands[0], normal: [face] }] };
    Dopa.boards = { ...boards, normal: [{ ...data, id, par: data.blocks.length + data.setups }], islands: [{ normal: [id], dopa: [] }] };
    normal.startItems = items;
    return remembering(Dopa, () => seeds.flatMap((seed) => Dopa.sim.many({ n: 1, seedFrom: seed, mode: 'normal', player })));
  } finally {
    normal.startItems = startItems;
    Object.assign(Dopa, { config, boards });
  }
}

// play() のあいだ、Dopa.board.reach に、同じ形の盤なら前の答えを返させる（速さのためだけ。1つの盤を何十回も遊ぶと、同じ形が何度も出る）。
// play の中で遊ぶのは、1つの盤から始まる盤だけ（形は、ブロックの id と場所だけで見分ける）
function remembering(Dopa, play) {
  const rules = Dopa.board;
  const byShape = new Map(); // 盤の形 → ブロックの id ごとの答え
  const byBoard = new WeakMap(); // 盤 → その形の答え
  const answersOf = (board) => {
    const shape = String.fromCharCode(...board.blocks.map((b) => (b.id << 6) | (b.y << 3) | b.x));
    if (!byShape.has(shape)) byShape.set(shape, []);
    byBoard.set(board, byShape.get(shape));
    return byShape.get(shape);
  };
  const reach = (board, id) => {
    const answers = byBoard.get(board) || answersOf(board);
    return (answers[id] = answers[id] || rules.reach(board, id));
  };
  Dopa.board = { ...rules, reach };
  try {
    return play();
  } finally {
    Dopa.board = rules;
  }
}

// かたよりのない盤か：「すごーい！」以上の割合が、両方の自動プレイで100%でも、両方で0%でもない（D-082）
const isFair = ({ greedy, ahead }) => greedy.high + ahead.high > 0 && greedy.high + ahead.high < 2;

// 始めに下ごしらえを全部済ませた盤（済ませても途中で途切れるなら null）
function readyBoard(Dopa, board, setups, limit) {
  const front = findFrontSetups(Dopa, board, setups, { limit });
  return front && replay(Dopa, board, front.moves.slice(0, setups));
}

// 条件に合えば、測った数を付けて返す。軽い条件から見る
function measure(Dopa, set, { i, data }) {
  const { boardGen } = Dopa.config;
  if (data.blocks.length < set.minBlocks || tinyShare(data) > boardGen.maxTinyShare || Dopa.board.problems(data).length) return null;
  const board = Dopa.board.fromData(data);
  const open = openBlocks(Dopa, board).length;
  if (open < boardGen[set.kind].minOpen) return null;
  const found = findSetups(Dopa, board, { max: set.setups[1], limit: set.limit || ROUGH });
  if (!found || found.setups < set.setups[0]) return null;
  // 始めに下ごしらえを済ませたところから、でたらめな順に出したときの数（ドパモードは下ごしらえがない）
  // 仕掛けの盤では、ここもふるいの上限で打ち切る（下ごしらえ5手では、途切れる盤だと言い切るまでに1分かかることがある）
  const ready = readyBoard(Dopa, board, found.setups, set.made && set.limit);
  if (!ready) return null;
  const { cleared, manyShare, meanOpen } = ordersOf(Dopa, ready);
  if (manyShare < set.minFlow || cleared < boardGen.dopa.orderRuns) return null;
  return { i, data, setups: found.setups, open, manyShare, meanOpen };
}

// 並べ方：下ごしらえのあと（ドパモードは始めから）の、出せるブロックが3個以上ある場面の割合 → 出せるブロックの数の平均 →
// ブロックの数 → 作った順
const better = (a, b) => b.manyShare - a.manyShare || b.meanOpen - a.meanOpen || b.data.blocks.length - a.data.blocks.length || a.i - b.i;

// 1か所だけ変えた盤の全部：ブロックの色を変える・取る、空いたマスに 1×1 を足す
function variants({ w, h, exits, blocks }) {
  const out = [];
  const colors = exits.map((e) => e[0]);
  const free = new Set(Array.from({ length: w * h }, (_, i) => i));
  blocks.forEach(([color, x, y, bw, bh], i) => {
    for (const c of colors) if (c !== color) out.push(blocks.map((b, j) => (j === i ? [c, x, y, bw, bh] : b)));
    out.push(blocks.filter((_, j) => j !== i));
    for (let cy = y; cy < y + bh; cy += 1) for (let cx = x; cx < x + bw; cx += 1) free.delete(cy * w + cx);
  });
  for (const at of free) for (const c of colors) out.push([...blocks, [c, at % w, Math.floor(at / w), 1, 1]]);
  return out.map((list) => ({ w, h, exits, blocks: list }));
}

// ドパモードの候補を、1か所ずつ、いちばんよくなるように変えていく。よくなるところがなくなったら終わり（乱数は使わない）
function improve(Dopa, set, start) {
  for (let now = start; ; ) {
    let best = now;
    for (const data of variants(now.data)) {
      const c = measure(Dopa, set, { i: now.i, data });
      if (c && better(c, best) < 0) best = c;
    }
    if (best === now) return now;
    now = best;
  }
}

function runJob(Dopa, job) {
  if (job.check && job.check.made) return checkMade(Dopa, job.check.made, job.check.kind, job.check.data);
  if (job.rate) return rateBoard(Dopa, job.rate);
  if (job.play) return playSet(job.play);
  if (job.check) return checkBoard(Dopa, job.check.kind, job.check.data, job.check.stages);
  const out = [];
  for (let i = job.from; i < job.to; i += 1) {
    const found = tryOne(Dopa, job.set, job.seed, i);
    if (found) out.push(found);
  }
  return out;
}

// 仕事を workers 個に分けて回す。返す並びは仕事の順。file は、仕事を受け取る道具（その中で serveJobs を呼んでおく）。
// stop が true を返したら、残りの仕事は始めない（その答えは undefined）
export function runJobs(jobs, workers, file = import.meta.url, stop = () => false) {
  return new Promise((done, fail) => {
    const results = new Array(jobs.length);
    let next = 0;
    let running = 0;
    const start = () => {
      const worker = new Worker(fileURLToPath(file), { workerData: { jobsFor: file } });
      running += 1;
      let current = -1;
      const feed = () => {
        if (next >= jobs.length || stop()) return worker.postMessage(null);
        current = next;
        next += 1;
        return worker.postMessage(jobs[current]);
      };
      worker.on('message', (found) => {
        results[current] = found;
        feed();
      });
      worker.on('error', fail);
      worker.on('exit', () => {
        running -= 1;
        if (!running) done(results);
      });
      feed();
    };
    for (let k = 0; k < Math.min(workers, jobs.length); k += 1) start();
  });
}

// runJobs が並べて動かした側なら、仕事を1つずつ run(Dopa, job) に渡して答えを返す。ふつうに起動されたなら false
export function serveJobs(file, run) {
  if (isMainThread || !workerData || workerData.jobsFor !== file) return false;
  const Dopa = loadEngine();
  parentPort.on('message', (job) => {
    if (job === null) parentPort.close();
    else parentPort.postMessage(run(Dopa, job));
  });
  return true;
}

// 1つの面の盤探しを of 個に分けたうちの part 番め（1から）を回す。work があれば、候補をそこに書く（もう書いてあれば読むだけ）
export async function searchPart({ set, seed, part, of, work, workers }) {
  const from = Math.floor((set.tries * (part - 1)) / of);
  const to = Math.floor((set.tries * part) / of);
  const file = work && join(work, [set.key, part, of].join('-') + '.json');
  const made = file && existsSync(file) && JSON.parse(readFileSync(file, 'utf8'));
  if (made && made.rule === ruleOf(set, seed) && made.from === from && made.to === to) return made;
  const start = Date.now();
  const jobs = [];
  const chunk = set.made ? MADE_CHUNK : CHUNK;
  for (let at = from; at < to; at += chunk) jobs.push({ set, seed, from: at, to: Math.min(at + chunk, to) });
  const list = (await runJobs(jobs, workers)).flat();
  const out = { key: set.key, rule: ruleOf(set, seed), from, to, seconds: (Date.now() - start) / 1000, list };
  if (file) {
    // 書きかけのファイルが残らないように、書き終えてから名前を付ける
    mkdirSync(work, { recursive: true });
    writeFileSync(file + '.tmp', JSON.stringify(out));
    renameSync(file + '.tmp', file);
  }
  return out;
}

// 候補を左右する決まり。作業フォルダの、ちがう決まりで探した候補を混ぜないために書いておく
const ruleOf = (set, seed) => {
  const { name, kind, w, h, colors, setups, fill, first, greedy, minBlocks, minFlow, limit = ROUGH, made } = set;
  const rule = [seed, name, kind, w, h, colors, setups, fill, minBlocks, minFlow, limit];
  if (made) {
    const others = MADE[made].mix.filter((n) => n !== 'walls').map((n) => set[n]);
    rule.push(set.walls, CUT, SOLO, ...others);
    if (others.length || first || greedy) rule.push(first, greedy);
  }
  return JSON.stringify(rule);
};

// 作業フォルダの、その面の候補を集める。{ list, seconds, missing }。missing は、まだ回していない盤の番号
function gather(set, seed, work) {
  const parts = readdirSync(work)
    .filter((name) => name.startsWith(set.key + '-') && name.endsWith('.json'))
    .map((name) => JSON.parse(readFileSync(join(work, name), 'utf8')))
    .filter((p) => p.rule === ruleOf(set, seed))
    .sort((a, b) => a.from - b.from || b.to - a.to);
  const list = [];
  let seconds = 0;
  let next = 0; // ここより前の番号は、集め終わった
  for (const p of parts) {
    if (p.from > next) break;
    if (p.to <= next) continue;
    list.push(...p.list.filter((c) => c.i >= next && c.i < set.tries));
    seconds += p.seconds;
    next = p.to;
  }
  return { list, seconds, missing: next < set.tries ? next + '〜' + (set.tries - 1) : null };
}

// 似ている度合い：同じ場所に同じ大きさのブロックがある割合（色は見ない。左右を反転したほうとも比べる）
function likeness(a, b) {
  if (a.w !== b.w || a.h !== b.h) return 0;
  const spots = new Set(a.blocks.map(([, x, y, w, h]) => [x, y, w, h].join()));
  const same = b.blocks.filter(([, x, y, w, h]) => spots.has([x, y, w, h].join())).length;
  const flipped = b.blocks.filter(([, x, y, w, h]) => spots.has([a.w - x - w, y, w, h].join())).length;
  return Math.max(same, flipped) / Math.min(a.blocks.length, b.blocks.length);
}

const bigCount = (data) => data.blocks.filter((b) => b[3] * b[4] >= 3).length; // 3マス以上のブロックの数
const topColorShare = ({ exits, blocks }) => Math.max(...exits.map(([color]) => blocks.filter((b) => b[0] === color).length)) / blocks.length;

// 候補を選ぶ順。ドパモードは、続けてたくさん出せるように、ブロックの多い盤を先にする（出せる数の割合は minFlow が守る）
const PICK_ORDER = { normal: better, dopa: (a, b) => b.data.blocks.length - a.data.blocks.length || better(a, b) };

// 候補の割合と平均を、別のシードで多めに数え直したものに替える。20回だけの数でよい順に選ぶと、たまたまよかった盤が混ざるため。
// 足りなければ null
function steady(Dopa, set, c) {
  const { orderSeed, orderRuns } = Dopa.config.boardGen.dopa;
  const ready = readyBoard(Dopa, Dopa.board.fromData(c.data), c.setups);
  const { manyShare, meanOpen } = randomOrders(Dopa, ready, { n: STEADY.runs, seed: orderSeed + orderRuns });
  return manyShare < set.minFlow + STEADY.margin ? null : { ...c, manyShare, meanOpen };
}

// 候補から count 個を選ぶ。出せる数だけで選ぶと、小さいブロックばかりで、ほとんど1色の盤に寄るので、
// 3マス以上のブロックの数ごとに分けて、多いほうから順に1つずつ、その中でいちばんよい盤を取っていく。
// 3マス以上が1つもない盤、1色が多すぎる盤と、もう選んだ盤（taken。残した盤も）に似た盤は選ばない
function choose(Dopa, set, list, count, taken) {
  const groups = [];
  for (const c of [...list].sort(PICK_ORDER[set.kind])) {
    if (topColorShare(c.data) <= MAX_ONE_COLOR) (groups[bigCount(c.data)] = groups[bigCount(c.data)] || []).push(c);
  }
  const turns = groups.slice(1).filter(Boolean).reverse();
  const out = [];
  const fresh = (c) => [...taken, ...out.map((o) => o.data)].every((d) => likeness(d, c.data) <= ALIKE);
  while (out.length < count && turns.some((group) => group.length)) {
    for (const group of turns) {
      let found = null;
      while (group.length && !found && out.length < count) {
        const c = group.shift();
        found = fresh(c) && steady(Dopa, set, c);
      }
      if (found) out.push(found);
    }
  }
  return out;
}

// 仕掛けの盤の候補から、count 個まで選ぶ（足りなければ、あるだけ）。あとで面ごとに選べるように、散らして残す：
// 仕掛けの数の組ごとに分けて順に1つずつ取る。かたよりのある盤はいちばん後、その次に、今いちばん使っていない
// もとの盤のもの、よく選ばれそうなもの（isWanted）、仕掛けが要るもの、出せるブロックの多いもの、の順。1つのもとの盤からは MAX_PER_BASE 枚まで
// （同じもとの盤のものは1つしか島に置けないので、選ぶときの控えになるだけ）
function chooseMade(Dopa, set, list, count, taken) {
  const looks = new Set(taken.map(lookOf));
  const used = {};
  const usedOf = (c) => used[c.base] || 0;
  const biased = (c) => (set.fair && !isFair(c.solo) ? 1 : 0);
  const unwanted = (c) => (c.solo && !isWanted(set, c.solo) ? 1 : 0);
  const order = (a, b) => biased(a) - biased(b) || usedOf(a) - usedOf(b) || unwanted(a) - unwanted(b) || (b.needed || 0) - (a.needed || 0) || better(a, b);
  const groups = [];
  for (const c of list) {
    if (topColorShare(c.data) > MAX_ONE_COLOR || !bigCount(c.data)) continue; // choose と同じ
    const n = MADE[set.made].mix.reduceRight((sum, name) => sum * (set[name][1] + 1) + GIMMICKS[name].count(c.data), 0);
    (groups[n] = groups[n] || new Set()).add(c);
  }
  const turns = groups.filter(Boolean);
  const out = [];
  while (out.length < count && turns.some((group) => group.size)) {
    for (const group of turns) {
      let found = null;
      while (group.size && !found && out.length < count) {
        const c = [...group].sort(order)[0];
        group.delete(c);
        found = usedOf(c) < MAX_PER_BASE && !looks.has(lookOf(c.data)) && steady(Dopa, set, c);
      }
      if (!found) continue;
      looks.add(lookOf(found.data));
      used[found.base] = usedOf(found) + 1;
      out.push(found);
    }
  }
  return out;
}

// よく選ばれそうな盤か：1枚だけで遊んだとき、2手先がほとんど消し切り、目先の割合が set.clear の幅に入る
const isWanted = ({ clear: [low, high] = [0, 1] }, { greedy, ahead }) => ahead.clear >= SURE && greedy.clear >= low && greedy.clear <= high;

// 作業フォルダの候補から選んで、材料の盤のファイルの中身を作る。{ source, boards, rows, short }（short は足りない面の説明）。
// sets は SETS の形か、MADE の1つの sets の形（混ぜない）
export function mergeParts(Dopa, { sets, seed, work }) {
  const boards = { normal: [], dopa: [] };
  const [{ made }] = sets; // 盤の種類（SETS なら undefined）
  const next = made ? { normal: MADE[made].firstId, dopa: MADE[made].firstId } : { ...FIRST_ID };
  const rows = [];
  const short = [];
  for (const set of sets) {
    const kept = (set.keep || []).map((id) => Dopa.boards[set.kind].find((d) => d.id === id));
    const { list, seconds, missing } = gather(set, seed, work);
    const chosen = (made ? chooseMade : choose)(Dopa, set, list, set.count - kept.length, [...kept, ...boards.normal, ...boards.dopa]);
    if (missing) short.push(set.name + '：' + missing + ' 番めの盤をまだ回していない');
    if (!made && kept.length + chosen.length < set.count) short.push(set.name + '：' + set.count + '個のうち ' + (kept.length + chosen.length) + '個しか選べない');
    const fresh = chosen.map(({ data: { w, h, exits, blocks, ...extra }, setups }) => {
      const id = set.kind[0] + String(next[set.kind]++).padStart(3, '0');
      return { id, w, h, setups, par: set.kind === 'normal' ? blocks.length + setups : null, exits, blocks, ...extra };
    });
    boards[set.kind].push(...kept, ...fresh);
    rows.push({ set, found: list.length, seconds, kept, fresh, chosen });
  }
  for (const kind of ['normal', 'dopa']) boards[kind].sort(byId);
  return { boards, rows, short, source: sourceOf(boards, 'node tools/boards.mjs --make ' + (made ? '--' + made + ' ' : '') + '--seed ' + seed, made) };
}

const byId = (a, b) => (a.id < b.id ? -1 : 1);

// 材料の盤の全部（pool.js と、MADE の全部のファイル）
export function allMaterials() {
  const all = [loadPoolEngine(), ...Object.values(MADE).map((item) => loadMadeEngine(item.island))].map((Dopa) => Dopa.boards);
  return { normal: all.flatMap((b) => Array.from(b.normal)), dopa: all.flatMap((b) => Array.from(b.dopa)) };
}

// 島の割り当て islands で使う盤だけを、材料 pool から写した boards.js の中身。知らない id は例外
export function useBoards(pool, islands) {
  const boards = { islands };
  for (const kind of ['normal', 'dopa']) {
    const find = (id) => pool[kind].find((d) => d.id === id) || fail('材料（tests/helpers/ の pool.js・' + Object.values(MADE).map(poolNameOf).join('・') + '）に ' + id + ' という盤がない');
    boards[kind] = islands.flatMap((island) => Array.from(island[kind], find)).sort(byId);
  }
  return { boards, source: sourceOf(boards, 'node tools/boards.mjs --use') };
}
function fail(message) {
  throw new Error(message);
}
const poolNameOf = (item) => basename(madeFile(item.island));

function use({ dry }) {
  const Dopa = loadEngine();
  const { boards, source } = useBoards(allMaterials(), Dopa.boards.islands);
  console.log('使う盤：通常 ' + boards.normal.length + '・ドパモード ' + boards.dopa.length);
  if (!dry) save(BOARDS_FILE, source);
  return 0;
}

function save(file, source) {
  writeFileSync(file, source);
  console.log('\n書き出した：' + relative(join(HERE, '..'), file) + '（' + Buffer.byteLength(source) + ' バイト）');
}

const setsNamed = (only, made) => (made ? MADE[made].sets : SETS).filter((s) => !only || only === s.name);

async function make({ seed, workers, dry, only, part, work, made }) {
  const folder = work || mkdtempSync(join(tmpdir(), 'dopa-boards-'));
  for (const set of setsNamed(only, made)) {
    const [from, to, of] = part ? [part[0], part[0], part[1]] : [1, set.parts, set.parts];
    for (let k = from; k <= to; k += 1) {
      const { list, seconds } = await searchPart({ set, seed, part: k, of, work: folder, workers });
      console.log(set.name + ' ' + k + '/' + of + '：候補 ' + list.length + '盤（' + seconds.toFixed(0) + '秒）');
    }
  }
  if (only) return 0;
  return merge({ seed, work: folder, dry, made });
}

function merge({ seed, work, dry, made }) {
  const Dopa = loadEngine();
  const { source, rows, short } = mergeParts(Dopa, { sets: setsNamed(null, made), seed, work });
  console.log(mergeTable(Dopa, rows));
  if (made) for (const row of rows) console.log(madeRow(row.set, row.found, row.chosen));
  for (const why of short) console.log('不合格：' + why);
  if (short.length) return 1;
  if (dry) return 0;
  save(made ? madeFile(MADE[made].island) : POOL_FILE, source);
  return 0;
}

// 面ごとの表。割合と平均は、選んだ盤（残した盤も）の数。「出せる」の2つは、残した盤を入れない
function mergeTable(Dopa, rows) {
  const head = '| 面 | 盤 | 候補 | 秒 | ブロックの数 | 平均 | 1×1 | 3マス以上（1盤） | 始めに出せる | 3個以上の割合 | 出せる数の平均 |';
  const mean = (list, digits) => Dopa.util.average(list).toFixed(digits);
  const lines = rows.map(({ set, found, seconds, kept, fresh, chosen }) => {
    const all = [...kept, ...fresh];
    const sizes = all.map((d) => d.blocks.length);
    const tiny = all.map((d) => tinyShare(d) * 100);
    const big = all.map(bigCount);
    const open = all.map((d) => openBlocks(Dopa, Dopa.board.fromData(d)).length);
    const cells = [set.name, all.length, found, seconds.toFixed(0), Math.min(...sizes) + '〜' + Math.max(...sizes), mean(sizes, 1), mean(tiny, 0) + '%', mean(big, 1), mean(open, 1)];
    return '| ' + [...cells, mean(chosen.map((c) => c.manyShare * 100), 0) + '%', mean(chosen.map((c) => c.meanOpen), 1)].join(' | ') + ' |';
  });
  return [head, head.replace(/[^|]+/g, ' --- '), ...lines].join('\n');
}

// 仕掛けの盤の組1つのまとめ。list は { base, data, solo, needed }（solo はドパモードの盤、needed は without のない種類にはない）
function madeRow(set, found, list) {
  const count = (test) => list.filter(test).length;
  const parts = [list.length + '盤（もとの盤 ' + new Set(list.map((c) => c.base)).size + '）'];
  if (found !== null) parts.push('候補 ' + found);
  const solo = list.map((c) => c.solo).filter(Boolean);
  if (solo.length) {
    const rates = solo.map(({ greedy }) => greedy.clear).sort((a, b) => a - b);
    if (set.fair) {
      const fair = list.filter((c) => isFair(c.solo));
      parts.push('かたよりなし ' + fair.length + '（もとの盤 ' + new Set(fair.map((c) => c.base)).size + '）');
    }
    parts.push('1枚だけの目先のクリア ' + [rates[0], rates[rates.length >> 1], rates[rates.length - 1]].map(percent).join('・') + '（低い・まん中・高い）');
  }
  const byCount = (name, of) => name + ' ' + [...new Set(list.map((c) => of(c.data)))].sort().map((n) => n + '個が' + count((c) => of(c.data) === n)).join('・');
  const { mix, without } = MADE[set.made];
  for (const name of mix) if (set[name][1]) parts.push(byCount(GIMMICKS[name].label, GIMMICKS[name].count));
  if (without.length) parts.push(without.map((name) => GIMMICKS[name].label).join('・') + 'が要る ' + count((c) => c.needed));
  return set.name + '：' + parts.join('、');
}
const percent = (rate) => (rate * 100).toFixed(0) + '%';

// 盤のファイルの中での書き方（1盤1行の短い文字列。書き方の説明はファイルの先頭に書き出す）
const initialOf = (color) => (GIMMICKS[color] ? GIMMICKS[color].initial : color[0]); // にじは n（r は赤）
const initials = (items) => items.map(([color, side, ...rest]) => initialOf(color) + (typeof side === 'string' ? side[0] : side) + rest.join('')).join('');
export const packBoard = (b) => {
  const extra = Object.values(GIMMICKS).map(({ pack }) => pack && pack(b));
  return [b.id, '' + b.w + b.h + b.setups, initials(b.exits), initials(b.blocks), ...extra.filter(Boolean)].join(' ');
};

// 島1つの、ISLANDS での書き方
const idsOf = (ids) => '[' + ids.map((id) => "'" + id + "'").join(', ') + ']';
const islandSource = ({ normal, dopa }) => '    {\n      normal: ' + idsOf(normal) + ',\n      dopa: ' + idsOf(dopa) + ',\n    },\n';

// 盤のファイルの中身。by は書き出したコマンド。島の割り当て（boards.islands）は、入っている盤のファイルにだけある
function sourceOf(boards, by, made) {
  const lines = (kind) => boards[kind].map((b) => "    '" + packBoard(b) + "',\n").join('');
  // 盤を使っている材料のファイル（id の番号で分かる）
  const kindOf = (b) => Object.values(MADE).filter((item) => Number(b.id.slice(1)) >= item.firstId).sort((p, q) => q.firstId - p.firstId)[0];
  const used = new Set([...boards.normal, ...boards.dopa].map(kindOf));
  const files = Object.values(MADE).filter((item) => used.has(item)).map((item) => item.label + 'のある盤は ' + poolNameOf(item)).join('、');
  const islands = (boards.islands || []).map(islandSource).join('');
  return `'use strict';
${
    boards.islands
      ? `// 入っている盤のデータ（docs/api.md 2.5節）。Dopa.boards = { normal, dopa, islands }。どの盤も、島の面のどれか1つで使う。
// 手で書き換えるのは ISLANDS だけ。盤は ${by} が材料（tests/helpers/ の pool.js${files && ' と、' + files}）から写したもの（確かめるのは --check）。`
      : `// ${made ? MADE[made].label + 'の盤の材料' : '材料の盤'}（tools/boards.mjs の先頭）。Dopa.boards = { normal, dopa }。ゲームには入らない。
// 手で書き換えない。${by} が書き出したもの（確かめるのは --check --${made || 'pool'}）。読むのは tests/helpers/engine.js の ${made ? MADE[made].loader || 'loadMadeEngine' : 'loadPoolEngine'}。`
  }
//
// 1行が1つの盤。空白で分けた4つ（かべのある盤は5つ）を並べる：
//   id
//   横・縦・下ごしらえの最少の数（1けたずつ）
//   出口：1つが4文字。色の頭文字・辺の頭文字・始まり・幅
//   ブロック：1つが5文字。色の頭文字（にじは n）・x・y・横・縦（並べた順が、盤の中での id）
//   かべ：1つが2文字。x・y
// 読み込むときに docs/api.md の形へ広げる。par は、通常ではブロックの数 ＋ 下ごしらえ、ドパモードでは null。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const NORMAL = [
${lines('normal')}  ];

  const DOPA = [
${lines('dopa')}  ];
${
    boards.islands
      ? `
  // 島の面ごとの盤（docs/api.md 11.2節）。config.islands と同じ順・同じ数で、同じ盤は2度使わない。
  // ここだけは人が選んで決める（道具は、あるものをそのまま写す）
  const ISLANDS = [
${islands}  ];
`
      : ''
  }
  const SIDES = ['top', 'right', 'bottom', 'left'];
  const colorOf = (initial) => (initial === 'n' ? Dopa.config.rainbow : Dopa.config.colors.find((c) => c.key[0] === initial)).key;

  function unpack(line, hasPar) {
    const [id, size, exits, blocks, walls] = line.split(' ');
    const [w, h, setups] = Array.from(size, Number);
    const list = blocks.match(/.{5}/g).map((b) => [colorOf(b[0]), ...Array.from(b.slice(1), Number)]);
    const board = {
      id,
      w,
      h,
      setups,
      par: hasPar ? list.length + setups : null,
      exits: exits.match(/.{4}/g).map((e) => [colorOf(e[0]), SIDES.find((side) => side[0] === e[1]), Number(e[2]), Number(e[3])]),
      blocks: list,
    };
    if (walls) board.walls = walls.match(/../g).map((at) => Array.from(at, Number));
    return board;
  }

  Dopa.boards = {
    normal: NORMAL.map((line) => unpack(line, true)),
    dopa: DOPA.map((line) => unpack(line, false)),
${boards.islands ? '    islands: ISLANDS,\n' : ''}  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
`;
}

// 材料の盤の、作ったときの条件
export const poolStages = (kind) => SETS.filter((set) => set.kind === kind);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// もとの盤の候補（材料の盤 pool のうち、出口が同じで、data のブロックが全部入っていて、はずした数が CUT までのもの）の id。
// にじのブロックは、色を見ずに、場所と大きさでくらべる。正しい仕掛けの盤なら、ちょうど1つ
export function basesOf(pool, kind, { w, h, exits, blocks }) {
  const isFrom = (b, v) => same(isRainbow(b) ? b.slice(1) : b, isRainbow(b) ? v.slice(1) : v);
  return pool[kind]
    .filter((d) => d.w === w && d.h === h && same(d.exits, exits) && d.blocks.length - blocks.length <= CUT)
    .filter((d) => blocks.every((b) => d.blocks.some((v) => isFrom(b, v))))
    .map((d) => d.id);
}

// 仕掛けの盤1つを、種類 made の盤として確かめる。{ problems, base, solo }：checkBoard のほかに、もとの盤が1つに決まって前の島で使っていないこと、
// 通常では、始めに下ごしらえを済ませれば途切れずに出し切れることと、自動プレイが置き直しの上限に着かないこと（docs/api.md 11.9節）。
// にじを混ぜる種類では、始めのにじが組の決まりどおりかも見て、始めにすぐ出せるにじの数 openRainbows を足す。
// without のある種類では、その仕掛けを外したときの下ごしらえの最少の数 plain（plainSetups）と、同じ数では解けないか needed を足す
export function checkMade(Dopa, made, kind, data) {
  const { mix, without, sets } = MADE[made];
  const problems = checkBoard(Dopa, kind, data, sets.filter((set) => set.kind === kind));
  const bases = basesOf(poolBoards(), kind, data);
  const island = takenBoards(made, kind)[bases[0]];
  if (bases.length !== 1) problems.push('もとの盤が ' + bases.length + 'つ（1つ）');
  else if (island) problems.push('もとの盤 ' + bases[0] + ' は、島' + island + 'で使っている');
  const out = { problems, base: bases.join('・') };
  const sound = !problems.length;
  if (mix.includes('rainbow') && sound) {
    const open = openBlocks(Dopa, Dopa.board.fromData(data));
    if (!placesOf(made, kind, data).some((set) => isFirstRight(set, data, open))) problems.push('始めのにじが、置ける組の決まりに合わない');
    out.openRainbows = open.filter((id) => isRainbow(data.blocks[id])).length;
  }
  if (without.length && sound) {
    out.plain = plainSetups(Dopa, made, data, data.setups, poolBoards()[kind].find((d) => d.id === out.base));
    out.needed = out.plain === null;
  }
  if (kind === 'dopa' || problems.length) return out;
  if (!findFrontSetups(Dopa, Dopa.board.fromData(data), data.setups)) problems.push('始めに下ごしらえを済ませても、途中で途切れる');
  const place = placesOf(made, kind, data)[0];
  out.solo = {};
  for (const player of PLAYERS) {
    const { stray, ...rates } = soloPlay(Dopa, place, data, player);
    out.solo[player] = rates;
    if (stray) problems.push('自動プレイ（' + player + '）が、置き直しの上限に着く（' + stray + '/' + SOLO + '回）');
  }
  return out;
}

// 盤を置ける組（大きさ・色の数・下ごしらえ・仕掛けの数が合うもの）
const placesOf = (made, kind, data) => MADE[made].sets.filter((s) => s.kind === kind && isPlace(s, data));

// 盤を、組か面の行 s の条件（大きさ・色の数・下ごしらえ・仕掛けの数）で置けるか
const isPlace = (s, data) =>
  s.w === data.w && s.h === data.h && s.colors === data.exits.length && within(data.setups, s.setups) &&
  Object.entries(GIMMICKS).every(([name, { count }]) => within(count(data), rangeOf(s, name)));

// --check --<種類> の、盤ごとの行に足すもの。clear と high の数え方は soloPlay
function madeCells(made, kind, data, { base, solo, openRainbows, plain }) {
  const { mix, without, sets } = MADE[made];
  const cells = ['もとの盤 ' + (base || 'なし')];
  const places = placesOf(made, kind, data);
  for (const name of mix) {
    const { label, count } = GIMMICKS[name];
    cells.push(label + ' ' + count(data) + '個' + (name === 'rainbow' ? '（始めに出せる ' + (openRainbows === undefined ? '？' : openRainbows) + '個）' : ''));
  }
  if (without.length) {
    cells.push(without.map((name) => GIMMICKS[name].plain).join('・') + ' ' + (plain === null ? '同じ数で解けない' : plain === undefined ? '調べ切れない' : '下ごしらえ ' + plain));
  }
  if (sets.filter((s) => s.kind === kind).length > 1) cells.push('置ける組 ' + places.map((s) => s.name).join('・'));
  if (!solo) return cells;
  for (const [name, { clear, high }] of [['目先', solo.greedy], ['2手先', solo.ahead]]) cells.push(name + ' クリア ' + percent(clear) + '・すごーい以上 ' + percent(high));
  if (places.some((s) => s.fair) && !isFair(solo)) cells.push('かたよりあり');
  return cells;
}

async function check({ workers, pool, made }) {
  const Dopa = made ? loadMadeEngine(MADE[made].island) : pool ? loadPoolEngine() : loadEngine();
  const jobs = ['normal', 'dopa'].flatMap((kind) => Dopa.boards[kind].map((data) => ({ check: { kind, data, stages: pool ? poolStages(kind) : null, made } })));
  const results = await runJobs(jobs, workers);
  const resultOf = (data) => results[jobs.findIndex((j) => j.check.data === data)];
  const rows = checkAll(Dopa, Dopa.boards, (kind, data) => (made ? resultOf(data).problems : resultOf(data)));
  let fronts = 0;
  for (const { kind, data, problems } of rows) {
    const cells = [data.id, data.w + '×' + data.h, data.exits.length + '色', data.blocks.length + '個', '下ごしらえ ' + data.setups, 'par ' + data.par];
    if (!problems.length) {
      const board = Dopa.board.fromData(data);
      cells.push('始めに出せる ' + openBlocks(Dopa, board).length + '個');
      if (kind === 'dopa') {
        const { manyShare, meanOpen } = ordersOf(Dopa, board);
        cells.push('3個以上 ' + (manyShare * 100).toFixed(1) + '%', '平均 ' + meanOpen.toFixed(2) + '個');
      }
    }
    if (made) cells.push(...madeCells(made, kind, data, resultOf(data)));
    console.log(cells.join('  ') + '  ' + (problems.length ? '不合格：' + problems.join('、') : '合格'));
    if (kind === 'dopa' || problems.length) continue;
    // いちばん少ない手数の解き方。できれば、下ごしらえを先に済ませるもの
    const board = Dopa.board.fromData(data);
    const front = findFrontSetups(Dopa, board, data.setups);
    if (front) fronts += 1;
    const { moves } = front || findSetups(Dopa, board, { max: data.setups });
    console.log('  解き方 ' + JSON.stringify(moves.map((m) => [m.id, m.to.x, m.to.y])));
  }
  console.log('始めに下ごしらえを全部済ませれば、残りを途切れずに出し切れる通常の盤：' + fronts + '/' + Dopa.boards.normal.length);
  if (made) {
    console.log('\n組ごと（2つの組に置ける盤は、両方に数える）');
    for (const set of MADE[made].sets) {
      const fits = Dopa.boards[set.kind].filter((data) => placesOf(made, set.kind, data).includes(set));
      console.log(madeRow(set, null, fits.map((data) => ({ data, ...resultOf(data) }))));
    }
  }
  const passed = rows.filter((r) => !r.problems.length).length;
  console.log('結果: ' + passed + '/' + rows.length + ' 合格');
  return passed === rows.length ? 0 : 1;
}

// ---------------------------------------------------------------------------
// 盤を選ぶ（--pick。docs/api.md 11.11節）
// ---------------------------------------------------------------------------
// 盤の組は、測る数で決め、時間では決めない。順は：材料の盤を1枚ずつ遊ばせる → でたらめに draws 組を引いて、よさそうな順に、
// たがいに differ 枚以上ちがう組を tries × 出す組の数だけ残す → 少ない回数（first）で通しを測って、出す組を決める → 全部の列を測る
const PICK = {
  seconds: 85, // 1回のコマンドで、新しい仕事を始めるのをやめるまでの秒（2分以内に終わらせる。残りは次のコマンドで回すので、結果には関係しない）
  draws: 10000,
  differ: 5, // 通常の盤（決めうちの面が多ければ、決めうちでない面の数まで）
  tries: 4,
  first: 150,
  solo: 240, // 通しの見当のために、盤1枚だけで目先に遊ばせる回数（80回だと、たまたまよかった盤ばかりを選んでしまう）
  needed: 0.7, // 仕掛けが要る盤があれば、この割合で、その中から引く
  shift: 0.09, // 通しの見当は、測った数より平均でこれだけ低く出る（ステージ2・3の48組で見た）ので、足して使う
  lostAhead: 0.3, // 2手先が、1枚だけで遊んで消し切れない割合の、10面の合計の上限（こえると、通しが90%に届かないことがある）
  lean: 0.1, // 難しい面どうしの、終わる割合の見当のちがいの上限（失敗が1つの面にかたよらないように）
};
// 目標（企画書「バランス設計」の I3・I7。測るのは tools/sim.mjs で、そこの数と同じ。best は、I3 の幅の中で先に選ぶ下限。D-083）
export const PICK_GOAL = { greedy: [0.4, 0.6], best: 0.5, ahead: 0.9, hard: [8, 10], easyMost: 0.1 };
const AHEAD_SHARE = 0.1; // 2手先まで読む自動プレイの回数（--n に対する割合。tools/sim.mjs と同じ）
const PLAY_CHUNK = { greedy: 50, ahead: 5 }; // 1つの仕事で遊ぶ回数

const shortHash = (...parts) => parts.reduce((hash, part) => hash.update(part).update('\n'), createHash('sha256')).digest('hex').slice(0, 16);
const linesOf = (list) => list.map((data) => packBoard(data).split(' ').slice(1).join(' ')); // 盤の中身だけ（id は、材料を作り直すと変わる）

// 残した答えを使ってよいかの目印：エンジン・もとの盤・この道具・面の表と仕掛け・前の島の盤のどれかが変わったら、答えを取り直す。
// 盤を足す・島の盤を決めるだけの直し（MADE の試す数、boards.js）では変わらない
function pickBasis(made) {
  const { mix, without, at, sets } = MADE[made];
  const engine = helper.engineFiles().filter((file) => file !== BOARDS_FILE);
  const tool = readFileSync(fileURLToPath(import.meta.url), 'utf8').replace(/\nexport const MADE = \{[\s\S]*?\n\};\n/, '');
  const faces = sets.map(({ count, tries, parts, ...set }) => set);
  return shortHash(tool, ...[...engine, POOL_FILE].map((file) => readFileSync(file, 'utf8')), JSON.stringify([at, mix, without, faces, takenBoards(made, 'normal'), takenBoards(made, 'dopa')]));
}

// 作業フォルダに残す答え。ask([[名前, 仕事], …]) は、まだ答えのない仕事だけを回して残し、足りない数を返す
function openAnswers({ made, work, workers }) {
  const file = join(work, 'pick-' + made + '.json');
  const basis = pickBasis(made);
  const saved = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { basis, answers: {} };
  const { answers } = saved.basis === basis ? saved : { answers: {} };
  const end = Date.now() + PICK.seconds * 1000;
  return {
    renewed: saved.basis !== basis,
    of: (name) => answers[name],
    async ask(asked) {
      const jobs = asked.filter(([name]) => !answers[name]);
      if (!jobs.length) return 0;
      const found = await runJobs(jobs.map(([, job]) => job), workers, import.meta.url, () => Date.now() > end);
      jobs.forEach(([name], i) => found[i] && (answers[name] = found[i]));
      mkdirSync(work, { recursive: true });
      writeFileSync(file + '.tmp', JSON.stringify({ basis, answers }));
      renameSync(file + '.tmp', file);
      return jobs.filter((_, i) => !found[i]).length;
    },
  };
}

// 並べて動かす側：材料の盤1つを、組に入れてよいか（checkMade）と、選ぶのに使う数。needed は、仕掛け（without。なければ mix の全部）を
// 外すと下ごしらえの最少の数が変わる盤。alone は、通しの見当（guessRun）が使う、目先だけの割合：
// clear はアイテムなしのクリア、best は「さいこー！」（アイテムをもらう）、saves は、消し切れなかった回のうち、アイテムが1つあれば
// 助かった割合（アイテムごと。止まるまでは同じ手を指すので、消し切れなかったシードだけを指し直せばよい）
function rateBoard(Dopa, { made, kind, data }) {
  const { mix, without } = MADE[made];
  const { problems, base, solo } = checkMade(Dopa, made, kind, data);
  if (problems.length) return { problems };
  const plain = plainSetups(Dopa, made, data, data.setups, poolBoards()[kind].find((d) => d.id === base), LIMIT, without.length ? without : mix);
  const out = { problems, base, needed: plain !== undefined && plain !== data.setups };
  if (kind === 'dopa') return out;
  const { items, rating } = Dopa.config;
  const place = placesOf(made, kind, data)[0];
  const rows = soloRows(Dopa, place, data, 'greedy', { seeds: seedsTo(PICK.solo) });
  const shareOf = (list, test) => list.filter(test).length / (list.length || 1);
  const seeds = rows.filter((r) => !r.cleared).map((r) => r.seed);
  const saves = items.map(({ key }) => [key, shareOf(soloRows(Dopa, place, data, 'greedy', { seeds, items: [key] }), (r) => r.cleared)]);
  const alone = { clear: shareOf(rows, (r) => r.cleared), best: shareOf(rows, (r) => r.log[0].grade === rating.itemFor), saves: Object.fromEntries(saves) };
  return { ...out, solo, alone };
}

// 並べて動かす側：盤の組 normal（10面の id）を島に置いて、runs のとおりに遊ばせる。{ n, cleared, seen, ended }：seen と ended は、
// 面ごとの、着いた回と、そこで終わった回の数
const worlds = {};
function playSet({ made, normal, runs }) {
  const { island, at } = MADE[made];
  const Dopa = (worlds[made] = worlds[made] || loadMadeEngine(island));
  Dopa.boards.islands[at] = { normal, dopa: [] };
  const rows = Dopa.sim.many({ mode: 'normal', island: at + 1, ...runs });
  const count = (test) => normal.map((_, i) => rows.filter((r) => r.log.some((s) => s.stage === i + 1 && test(s))).length);
  return { n: rows.length, cleared: rows.filter((r) => r.cleared).length, seen: count(() => true), ended: count((s) => s.grade === null) };
}

// 組を作れない理由。code は、道具の終了コード
const refuse = (message, code = 1) => {
  throw Object.assign(new Error(message), { code });
};

// 種類 made の島の面の全部（20）。{ kind, stage, name, set, list, fixed }：set は面の組（MADE）、list は、その面に置ける材料の盤。
// fix（{ normal: { 面: id }, dopa }）の面は、その盤だけ。置けない盤なら例外
export function facesToPick(Dopa, made, fix = { normal: {}, dopa: {} }) {
  const { at, sets } = MADE[made];
  const isRight = (set, data) => isFirstRight(set, data, openBlocks(Dopa, Dopa.board.fromData(data)));
  return ['normal', 'dopa'].flatMap((kind) =>
    Dopa.config.islands[at][kind].map((place, i) => {
      const stage = i + 1;
      const name = (kind === 'dopa' ? 'ドパモードの' : '') + stage + '面め';
      const set = sets.find((s) => s.kind === kind && s.stages.includes(stage));
      const fixed = fix[kind][stage];
      const list = Dopa.boards[kind].filter((data) => (!fixed || data.id === fixed) && isPlace(place, data) && isRight(set, data));
      if (!list.length) refuse(fixed ? '--fix の ' + fixed + ' は、--' + made + ' の材料の、' + name + 'の条件に合う盤ではない' : name + 'の条件に合う盤が、材料にない', fixed ? 2 : 1);
      return { kind, stage, name, set, list, fixed: Boolean(fixed) };
    }),
  );
}

// 1枚ずつ遊ばせた答え rateOf(kind, data) で、組に入れられない盤をはずした面：条件に合わない・もとの盤が前の島と重なる・置き直しの上限に着く
// （checkMade）、「すごーい！」以上がかたよる（isFair）。残した盤に、答えと、始めに出せる数 open を付ける。1つの面に1枚もなければ、例外
function keepGood(Dopa, faces, rateOf) {
  return faces.map((face) => {
    const whyNot = (data) => {
      const { problems, solo } = rateOf(face.kind, data);
      return problems[0] || (face.set.fair && !isFair(solo) && '「すごーい！」以上が、両方の自動プレイで100%か、両方で0%');
    };
    const list = face.list.filter((data) => !whyNot(data)).map((data) => ({ data, open: openBlocks(Dopa, Dopa.board.fromData(data)).length, ...rateOf(face.kind, data) }));
    if (!list.length && face.fixed) refuse('--fix の ' + face.list[0].id + ' は、' + face.name + 'に置けない：' + whyNot(face.list[0]), 2);
    if (!list.length) refuse(face.name + 'に置ける盤が、材料にない');
    return { ...face, list };
  });
}

// ドパモードの、息抜き（5・9面め）は、いちばん多い面（8・10面め）より、ブロックが少なく、始めに出せる数が多い
function isCalm(chosen) {
  const [five, nine, eight, ten] = [5, 9, 8, 10].map((stage) => chosen[stage - 1]);
  return [five, nine].every((calm) => [eight, ten].every((full) => calm.data.blocks.length < full.data.blocks.length && calm.open > full.open));
}

// もとの盤が重ならない10面の並びを、でたらめに1つ引く。途中で置ける盤がなくなれば null
function drawFaces(rng, faces) {
  const used = new Set();
  const chosen = [];
  for (const { stage, list } of [...faces].sort((a, b) => a.list.length - b.list.length || a.stage - b.stage)) {
    const left = list.filter((c) => !used.has(c.base));
    if (!left.length) return null;
    const needed = left.filter((c) => c.needed);
    const c = rng.pick(needed.length && rng.int(100) < PICK.needed * 100 ? needed : left);
    used.add(c.base);
    chosen[stage - 1] = c;
  }
  return chosen;
}

const sumOf = (list, of) => list.reduce((sum, c) => sum + of(c), 0);
const countNeeded = (chosen) => chosen.filter((c) => c.needed).length;

// 目先の自動プレイの通しの見当。1枚だけで遊んだ数（alone）から、面の順に「持っているアイテムの数ごとの割合」を進める：消し切れない回は、
// アイテムを1つずつ使って助かることがあり（もらったアイテムから使うとみなす。種類はどれも同じ確率）、「さいこー！」なら1つ増える。
// { clear, ends }：ends は面ごとの、そこで終わる割合
function guessRun(Dopa, chosen) {
  const { rules, runs, items } = Dopa.config;
  const { startItems } = runs.normal;
  const most = rules.maxItems;
  let have = Array.from({ length: most + 1 }, (_, k) => (k === startItems.length ? 1 : 0));
  const ends = chosen.map(({ alone: { clear, best, saves } }) => {
    const saveOf = (keys) => Dopa.util.average(keys.map((key) => saves[key]));
    const [first, more] = [saveOf(startItems), saveOf(items.map((item) => item.key))];
    const next = have.map(() => 0);
    have.forEach((share, k) => {
      next[Math.min(k + 1, most)] += share * best;
      next[k] += share * (clear - best);
      let lost = share * (1 - clear);
      for (let left = k; left > 0; left -= 1) {
        const save = left > startItems.length ? more : first;
        next[left - 1] += lost * save;
        lost *= 1 - save;
      }
    });
    const [before, after] = [have, next].map((list) => list.reduce((a, b) => a + b, 0));
    have = next;
    return 1 - after / before;
  });
  return { clear: have.reduce((a, b) => a + b, 0) + PICK.shift, ends };
}

// 測る前の見当で、通常の10面が、よさそうか。{ near, flaws, off, needed }：near は通しが50%台か、flaws はほかのよくない所の数、
// off は通しの、50%台のまん中からの遠さ
function rankOf(Dopa, chosen) {
  const { greedy, best, hard, easyMost } = PICK_GOAL;
  const { clear, ends } = guessRun(Dopa, chosen);
  const top = Math.max(...ends.filter((_, i) => !hard.includes(i + 1)));
  const tough = hard.map((stage) => ends[stage - 1]);
  const [least, most] = [Math.min(...tough), Math.max(...tough)];
  const lostAhead = chosen.reduce((sum, c) => sum + 1 - c.solo.ahead.clear, 0);
  const flaws = [top > easyMost, least <= top, most - least > PICK.lean, lostAhead > PICK.lostAhead].filter(Boolean).length;
  return { near: within(clear, [best, greedy[1]]), flaws, off: Math.abs(clear - (best + greedy[1]) / 2), needed: countNeeded(chosen) };
}

// 面 faces（facesToPick）と、1枚ずつ遊ばせた答え rateOf から、組を count 個まで作る。[{ normal, dopa }]：どちらも、面の順の { data, base, solo, needed }。
// 通常は、難しさの見当（rankOf）がよいもの → 仕掛けが要る盤の多いもの、の順に、たがいに differ 枚以上ちがうものを取る
export function makeSets(Dopa, faces, rateOf, { seed, count }) {
  const good = keepGood(Dopa, faces, rateOf);
  const draw = (kind) => {
    const rng = Dopa.rng.create('pick:' + seed + ':' + kind);
    const mine = good.filter((face) => face.kind === kind);
    return Array.from({ length: PICK.draws }, () => drawFaces(rng, mine)).filter(Boolean);
  };
  const dopa = draw('dopa').filter(isCalm).sort((a, b) => countNeeded(b) - countNeeded(a));
  if (!dopa.length) refuse('ドパモードの10面を、もとの盤が重ならず、5・9面めが8・10面めより、ブロックが少なく、始めに出せる数が多いように並べられない（--fix があれば、その盤も見直す）');
  const rows = draw('normal').map((chosen) => ({ chosen, ...rankOf(Dopa, chosen) }));
  rows.sort((a, b) => b.near - a.near || a.flaws - b.flaws || b.needed - a.needed || a.off - b.off);
  const differ = Math.min(PICK.differ, good.filter((face) => face.kind === 'normal' && !face.fixed).length);
  const sets = [];
  for (const { chosen } of rows) {
    if (sets.length >= count) break;
    const isNew = sets.every(({ normal }) => chosen.filter((c) => !normal.some((o) => o.data.id === c.data.id)).length >= Math.max(differ, 1));
    if (isNew) sets.push({ normal: chosen, dopa: dopa[sets.length % dopa.length] });
  }
  if (!sets.length) refuse('通常の10面を、もとの盤が重ならないように並べられない（--fix があれば、その盤どうしも見直す）');
  return sets;
}

// 組の通しの仕事 [[名前, 仕事], …]。シードは1から順（tools/sim.mjs と同じ）。名前は盤の中身で付ける
function playJobs(made, { normal }, { n, player, stage = 1 }) {
  const ids = normal.map((c) => c.data.id);
  const name = shortHash(...linesOf(normal.map((c) => c.data)));
  const jobs = [];
  for (let at = 0; at < n; at += PLAY_CHUNK[player]) {
    const runs = { n: Math.min(PLAY_CHUNK[player], n - at), seedFrom: at + 1, player, stage };
    jobs.push([[name, player, stage, runs.seedFrom, runs.n].join(' '), { play: { made, normal: ids, runs } }]);
  }
  return jobs;
}

// その仕事の答えを足し合わせたもの。{ n, clear, ends }：ends は面ごとの { stage, rate, n }（着いた n 回のうち、そこで終わった割合）
function playedOf(answers, jobs) {
  const rows = jobs.map(([name]) => answers.of(name));
  const n = sumOf(rows, (r) => r.n);
  const ends = rows[0].seen.map((_, i) => {
    const seen = sumOf(rows, (r) => r.seen[i]);
    return { stage: i + 1, rate: sumOf(rows, (r) => r.ended[i]) / (seen || 1), n: seen };
  });
  return { n, clear: sumOf(rows, (r) => r.cleared) / n, ends };
}

// 難しい面のほかで、いちばん多く終わる面
const topEasy = (ends) => ends.filter(({ stage }) => !PICK_GOAL.hard.includes(stage)).reduce((a, b) => (b.rate > a.rate ? b : a));

// 測った組が I3・I7 に合うか。{ fit, why }：fit は 2 合う、1 きわ（合うが、いちばん近い目標まで、測った回数のぶれ1つ分もない）、0 合わない
export function fitOf({ greedy, ahead, top }) {
  const [low, high] = PICK_GOAL.greedy;
  const tests = [
    ['I3 目先が低い', greedy.clear - low, greedy.clear, greedy.n],
    ['I3 目先が高い', high - greedy.clear, greedy.clear, greedy.n],
    ['I3 2手先が低い', ahead.clear - PICK_GOAL.ahead, ahead.clear, ahead.n],
    ['I7 ' + top.stage + '面め', PICK_GOAL.easyMost - top.rate, top.rate, top.n],
  ];
  const bad = tests.filter(([, room]) => room < 0);
  const near = tests.filter(([, room, rate, n]) => room < Math.sqrt((rate * (1 - rate)) / n));
  return { fit: bad.length ? 0 : near.length ? 1 : 2, why: (bad.length ? bad : near).map(([why]) => why).join('・') };
}

async function pick(opts) {
  try {
    return await pickSets(opts);
  } catch (error) {
    if (!Number.isInteger(error.code)) throw error;
    console.error('組を作れない。' + error.message);
    return error.code;
  }
}

async function pickSets({ made, sets: count, n, seed, fix, work, workers }) {
  const Dopa = loadMadeEngine(MADE[made].island);
  const answers = openAnswers({ made, work, workers });
  if (answers.renewed) console.log('エンジン・道具・面の表か、前の島の盤が変わったので、フォルダに残っていた答えは使わない');
  const more = (left, what) => {
    if (left) console.log('続きがある（' + what + '。あと ' + left + '）。同じコマンドを、もう1度回す（残した所から続く）');
    return left;
  };

  const nameOf = (kind, data) => kind + ' ' + linesOf([data])[0];
  const faces = facesToPick(Dopa, made, fix);
  const slowFirst = [...faces].sort((a, b) => b.set.setups[1] - a.set.setups[1]); // 時間のかかるものから回す（並べたときの待ちが少ない）
  const boards = new Map(slowFirst.flatMap(({ kind, list }) => list.map((data) => [nameOf(kind, data), { rate: { made, kind, data } }])));
  if (more(await answers.ask([...boards]), '盤を1枚ずつ遊ばせている')) return 3;

  const greedy = (set, times) => playJobs(made, set, { n: times, player: 'greedy' });
  const tried = makeSets(Dopa, faces, (kind, data) => answers.of(nameOf(kind, data)), { seed, count: count * PICK.tries });
  const first = Math.min(PICK.first, n);
  if (more(await answers.ask(tried.flatMap((set) => greedy(set, first))), '組をしぼっている')) return 3;
  const [low, high] = [PICK_GOAL.best, PICK_GOAL.greedy[1]];
  const middle = (low + high) / 2;
  const rough = tried.map((set) => {
    const { clear, ends } = playedOf(answers, greedy(set, first));
    const ok = within(clear, [low, high]) && topEasy(ends).rate <= PICK_GOAL.easyMost;
    return { set, ok, off: Math.abs(clear - middle) };
  });
  const sets = rough.sort((a, b) => b.ok - a.ok || a.off - b.off).slice(0, count).map(({ set }) => set);

  const jobsOf = (set) => ({
    greedy: greedy(set, n),
    ahead: playJobs(made, set, { n: Math.ceil(n * AHEAD_SHARE), player: 'ahead' }),
    half: playJobs(made, set, { n, player: 'greedy', stage: Dopa.config.halfStages + 1 }),
  });
  if (more(await answers.ask(sets.flatMap((set) => Object.values(jobsOf(set)).flat())), '組を測っている')) return 3;
  const rows = sets.map((set) => {
    const played = Object.fromEntries(Object.entries(jobsOf(set)).map(([name, jobs]) => [name, playedOf(answers, jobs)]));
    const top = topEasy(played.greedy.ends);
    const fit = fitOf({ ...played, top });
    return { set, ...played, top, ...fit, rank: fit.fit && played.greedy.clear < low ? 0.5 : fit.fit };
  });
  // 選びたい順：合う → きわ → 合うが目先が50%より低い → 合わない。同じなら、後半だけの割合が高いほう（D-083）
  rows.sort((a, b) => b.rank - a.rank || b.half.clear - a.half.clear);
  showSets(rows, { made, count, n });
  return 0;
}

const rateText = (rate) => (rate * 100).toFixed(1) + '%';

function showSets(rows, { made, count, n }) {
  const letter = (i) => String.fromCharCode(65 + i);
  const hard = PICK_GOAL.hard;
  const head = ['組', 'I3・I7', '通し 目先', '後半だけ', '通し 2手先', 'ほかで最多', ...hard.map((stage) => stage + '面め'), '要る盤'];
  const cells = rows.map(({ set, fit, why, greedy, ahead, half, top }, i) => [
    letter(i),
    ['合わない', 'きわ', '合う'][fit] + (why && '（' + why + '）'),
    rateText(greedy.clear),
    rateText(half.clear),
    rateText(ahead.clear),
    top.stage + '面め ' + rateText(top.rate),
    ...hard.map((stage) => rateText(greedy.ends[stage - 1].rate)),
    countNeeded(set.normal) + countNeeded(set.dopa) + '/' + (set.normal.length + set.dopa.length),
  ]);
  const width = (text) => Array.from(text).reduce((sum, c) => sum + (c > '\u2e80' ? 2 : 1), 0);
  const widths = head.map((_, k) => Math.max(...[head, ...cells].map((row) => width(row[k]))));
  const line = (row) => '| ' + row.map((text, k) => text + ' '.repeat(widths[k] - width(text))).join(' | ') + ' |';
  const [low, high] = PICK_GOAL.greedy.map(percent);
  const { mix, without } = MADE[made];
  const removed = (without.length ? without : mix).map((name) => GIMMICKS[name].label).join('・');
  console.log(
    '盤の組（--' + made + '。目先 ' + n + '回・後半だけ ' + n + '回・2手先 ' + rows[0].ahead.n + '回）。上ほど、選びたい組\n\n' +
      [line(head), '|' + widths.map((w) => '-'.repeat(w + 2)).join('|') + '|', ...cells.map(line)].join('\n') +
      '\n\n合う：通しの目先が ' + low + '〜' + high + '、2手先が ' + percent(PICK_GOAL.ahead) + '以上（I3）、' + hard.join('・') + '面めのほかは、どの面も ' + percent(PICK_GOAL.easyMost) + '以下（I7）' +
      '\nきわ：合っているが、目標のすぐそばで、全部の回数では外れやすい' +
      '\nほかで最多：' + hard.join('・') + '面めのほかで、いちばん多く終わる面。面の割合は、着いた回のうち、そこで終わった回（目先）' +
      '\n要る盤：' + removed + 'を外すと、下ごしらえの最少の数が変わる盤' +
      '\n数は±5ポイントくらいぶれる。選んだら ISLANDS に貼って --use で写し、合否は tools/sim.mjs の全部の回数で決める\n',
  );
  if (rows.length < count) console.log('注意：条件に合って、たがいに十分ちがう組は、' + rows.length + '個だけ（--sets ' + count + '）\n');
  rows.forEach(({ set }, i) => {
    const needed = [set.normal, set.dopa].map((chosen, k) => chosen.flatMap((c, j) => (c.needed ? [(k ? 'ド' : '') + (j + 1)] : [])).join('・'));
    console.log('組' + letter(i) + '（要る盤の面：' + (needed.filter(Boolean).join('・') || 'なし') + '）');
    console.log(islandSource({ normal: set.normal.map((c) => c.data.id), dopa: set.dopa.map((c) => c.data.id) }));
  });
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------
const USAGE =
  '使い方: node tools/boards.mjs --check [' + ['pool', ...Object.keys(MADE)].map((name) => '--' + name).join(' か ') + '] ／ --use ／ --make [--only 面 [--part k/K]] [--work フォルダ] ／ --merge --work フォルダ\n' +
  '        --pick --種類 --work フォルダ [--sets 組の数] [--n 回数] [--fix 8=n705,10=n720]\n' +
  '        どれにも [--seed N] [--workers N] [--dry]。--make・--merge に ' + Object.entries(MADE).map(([made, { label }]) => '--' + made + ' を付けると、' + label + 'の盤').join('、') + '。\n        面は ' + SETS.map((s) => s.name).join('・') + Object.entries(MADE).map(([made, { sets }]) => '。--' + made + ' では ' + sets.map((s) => s.name).join('・')).join('');

// --fix の書き方 '8=n705,5=d523' を { normal: { 8: 'n705' }, dopa: { 5: 'd523' } } に（id の頭文字でモードが分かる）。書き方が正しくなければ null
function fixOf(text) {
  const out = { normal: {}, dopa: {} };
  for (const part of text.split(',').filter(Boolean)) {
    const [, stage, id, head] = /^([1-9]|10)=(([nd])\d{3,4})$/.exec(part) || [];
    const faces = head && out[head === 'n' ? 'normal' : 'dopa'];
    if (!faces || faces[stage]) return null;
    faces[stage] = id;
  }
  return out;
}

function parseArgs(argv) {
  const out = { mode: null, seed: 1, workers: availableParallelism(), only: null, part: null, work: null, dry: false, pool: false, made: null, sets: null, n: null, fix: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (['--check', '--use', '--make', '--merge', '--pick'].includes(a)) {
      if (out.mode) return null;
      out.mode = a.slice(2);
    } else if (a === '--dry' || a === '--pool') out[a.slice(2)] = true;
    else if (Object.keys(MADE).includes(a.slice(2)) && a.startsWith('--')) {
      if (out.made) return null;
      out.made = a.slice(2);
    }
    else if (['--seed', '--workers', '--sets', '--n'].includes(a)) out[a.slice(2)] = Number(argv[(i += 1)]);
    else if (a === '--fix') out.fix = String(argv[(i += 1)]);
    else if (a === '--part') out.part = String(argv[(i += 1)]).split('/').map(Number);
    else if (a === '--only' || a === '--work') out[a.slice(2)] = argv[(i += 1)] || '';
    else return null;
  }
  const { mode, seed, workers, only, part, work, pool, made } = out;
  if (pool && made) return null;
  if (mode === 'pick') {
    if (!(made && work) || only !== null || part || out.dry) return null;
    for (const [name, usual] of Object.entries({ sets: 6, n: 400, fix: '' })) if (out[name] === null) out[name] = usual;
    out.fix = fixOf(out.fix);
    if (!out.fix || ![out.sets, out.n].every((v) => Number.isInteger(v) && v >= 1) || out.sets > 26) return null; // 組の名前は A〜Z
  } else if (out.sets !== null || out.n !== null || out.fix !== null) return null;
  if (only !== null && !setsNamed(only, made).length) return null;
  if (part && !(only && work && part.length === 2 && part.every(Number.isInteger) && part[0] >= 1 && part[0] <= part[1])) return null;
  if (work === '' || (mode === 'merge' && !(work && existsSync(work)))) return null;
  return mode && Number.isInteger(seed) && seed >= 0 && Number.isInteger(workers) && workers >= 1 ? out : null;
}

if (!serveJobs(import.meta.url, runJob) && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts) {
    console.error(USAGE);
    process.exitCode = 2;
  } else {
    process.exitCode = await { check, use, make, merge, pick }[opts.mode](opts);
  }
}
