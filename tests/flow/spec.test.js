'use strict';
// 企画書から書いたテスト（持ち主：qa）。
//
// 期待値は `docs/game-design.md` の文章だけから決める（盤を手で組み、こうなるはず、を先に書く）。
// 数字は企画書の表から写す（config.js から読まない。config と企画書が食い違ったら、ここが落ちて知らせる）。
// 呼び方（関数の名前・引数・イベントの形）は docs/api.md 2.5節・3.1節・6節。
//
// 前半は規則の層（Dopa.board）と盤のデータ（Dopa.boards）。末尾は進行の層（Dopa.engine）の M1 の範囲
// （面、アイテムの残り、手数の数え方、ドパモードの決まり）。持ち手数・取り消し・リール・かけらは M2 で足す。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine } = require('../helpers/engine.js');

const Dopa = loadEngine();
const B = Dopa.board;
const boards = structuredClone(Dopa.boards);

// ---- 盤を手で組む小道具（規則は持たない） ----
// exits は [色, 辺, 始まり, 幅]、blocks は [色, x, y, w, h]（並び順が id）
function freeze(v) {
  if (v && typeof v === 'object') {
    for (const k of Object.keys(v)) freeze(v[k]);
    Object.freeze(v);
  }
  return v;
}
function board(exits, blocks, w = 5, h = 6) {
  return freeze({
    w,
    h,
    exits: exits.map(([color, side, at, len]) => ({ color, side, at, len })),
    blocks: blocks.map(([color, x, y, bw = 1, bh = 1], id) => ({ id, color, x, y, w: bw, h: bh })),
  });
}
const plain = (v) => structuredClone(v);
const outs = (r) => r.steps.filter((s) => s.type === 'blockOut');
const ids = (list) => plain(list).map((s) => s.id);
const sorted = (list) => [...list].sort((a, b) => a - b);
const leftIds = (r) => sorted(plain(r.board.blocks).map((b) => b.id));
const cellsOf = (b) => {
  const out = [];
  for (let y = b.y; y < b.y + b.h; y += 1) for (let x = b.x; x < b.x + b.w; x += 1) out.push(x + ',' + y);
  return out;
};

// 4つの辺の出口：赤は上の x=1〜2、青は右の y=2〜3、黄は左の y=0〜2、緑は下の x=2〜4
const FOUR = [
  ['red', 'top', 1, 2],
  ['blue', 'right', 2, 2],
  ['yellow', 'left', 0, 3],
  ['green', 'bottom', 2, 3],
];

// ==========================================================================
// 3節「出口から出る」
// ==========================================================================
test('3節：同じ色で、幅が出口に収まり、出口までの道が空いていれば、触らなくても出る（4つの辺）', () => {
  const cases = [
    ['赤は上の出口（幅2の2×1）', ['red', 1, 3, 2, 1]],
    ['青は右の出口（高さ2の1×2）', ['blue', 0, 2, 1, 2]],
    ['青は右の出口（高さ1の2×1）', ['blue', 0, 3, 2, 1]],
    ['黄は左の出口', ['yellow', 4, 1, 1, 1]],
    ['緑は下の出口（2×2）', ['green', 2, 0, 2, 2]],
    ['緑は下の出口（幅3の3×1）', ['green', 2, 0, 3, 1]],
  ];
  for (const [name, b] of cases) {
    const r = B.resolve(board(FOUR, [b]));
    assert.equal(r.chain, 1, name);
    assert.equal(r.board.blocks.length, 0, name);
    assert.equal(outs(r)[0].id, 0, name);
  }
});

test('3節：違う色の出口、収まらない幅・高さ、ふさがれた道のどれか1つでもあると、出ない', () => {
  const stays = (name, blocks) => {
    const before = board(FOUR, blocks);
    const r = B.resolve(before);
    assert.equal(r.chain, 0, name);
    assert.equal(r.board.blocks.length, blocks.length, name);
  };
  // 色（x=1・y=4 は赤の出口の真下で、道は空いている。青の右の出口の高さ y=2〜3 からは外れる）
  stays('青は赤の出口から出ない', [['blue', 1, 4]]);
  // 幅
  stays('上の出口：幅3は幅2に収まらない', [['red', 1, 3, 3, 1]]);
  stays('上の出口：幅2でも、出口の範囲からはみ出すと出ない', [['red', 0, 3, 2, 1]]);
  stays('上の出口：幅2でも、出口の右にはみ出すと出ない', [['red', 2, 3, 2, 1]]);
  stays('右の出口：高さ2でも、範囲（y=2〜3）からはみ出すと出ない', [['blue', 0, 1, 1, 2]]);
  stays('右の出口：高さ3は収まらない', [['blue', 0, 2, 1, 3]]);
  stays('左の出口：範囲（y=0〜2）の外', [['yellow', 4, 3]]);
  stays('下の出口：範囲（x=2〜4）の外', [['green', 1, 0]]);
  // 道（出る色の、横1マス分でも重なれば通れない。緑の下の出口は x=1 にかからない）
  stays('道に違う色がいる', [['red', 1, 4], ['green', 1, 0]]);
  stays('道に、幅の片側だけ違う色がいる', [['red', 1, 4, 2, 1], ['green', 2, 0]]);
  stays('道に同じ色がいる（くっついていない。前の赤は出口の範囲の外にはみ出していて出ない）', [['red', 1, 4], ['red', 0, 1, 2, 1]]);
});

test('3節：ふさいでいたブロックを動かすと、うしろのブロックは自分で出る（自動で出る）', () => {
  const start = board(FOUR, [['red', 1, 4], ['green', 1, 2]]);
  assert.equal(B.resolve(start).chain, 0);
  const r = B.move(start, 1, { x: 0, y: 2 });
  assert.equal(r.chain, 1);
  assert.deepEqual(leftIds(r), [1]);
  assert.equal(outs(r)[0].id, 0);
});

// ==========================================================================
// 3節「動かす」
// ==========================================================================
test('3節「動かす」：空いたマスの上を縦横に（曲がって）進める。ほかのブロック・盤の端は越えない', () => {
  // 出口のない盤（動きだけを見る）
  const start = board([], [['green', 0, 0], ['blue', 1, 0, 1, 2]]);
  const reach = plain(B.reach(start, 0));
  const found = new Set(reach.map((p) => p.x + ',' + p.y));
  // 盤の全部のマスのうち、ブロック1がいる2マスを除いた 28 マスに行ける
  assert.equal(found.size, 28);
  assert.ok(!found.has('1,0') && !found.has('1,1'), 'ほかのブロックの上には行けない');
  assert.ok(reach.every((p) => p.x >= 0 && p.x < 5 && p.y >= 0 && p.y < 6), '盤の外には行かない');
  // (2,0) へは下を回る。道は1マスずつで、ブロックに重ならない
  const way = plain(B.path(start, 0, { x: 2, y: 0 }));
  assert.equal(way.length, 7);
  assert.deepEqual(way[0], { x: 0, y: 0 });
  assert.deepEqual(way[way.length - 1], { x: 2, y: 0 });
  way.forEach((p, i) => {
    assert.ok(!(p.x === 1 && p.y < 2), 'ブロックを通り抜けない');
    if (i) assert.equal(Math.abs(p.x - way[i - 1].x) + Math.abs(p.y - way[i - 1].y), 1, '斜めに飛ばない');
  });
  const r = B.move(start, 0, { x: 2, y: 0 });
  assert.equal(r.chain, 0);
  assert.deepEqual([r.board.blocks[0].x, r.board.blocks[0].y], [2, 0]);
});

test('3節「動かす」：囲まれたブロックは動けない。大きいブロックは、1マスのすき間を通れない', () => {
  const shut = board([], [['green', 0, 0], ['blue', 1, 0], ['blue', 0, 1]]);
  assert.equal(B.reach(shut, 0).length, 1);
  // (2,y) の列に、y=2 の1マスだけすき間がある壁
  const wall = board([], [['green', 0, 0, 2, 2], ['blue', 2, 0, 1, 2], ['blue', 2, 3, 1, 3]]);
  assert.ok(plain(B.reach(wall, 0)).every((p) => p.x === 0), '2×2 は1マスのすき間を抜けない');
});

test('3節「動かす」：元のマス・行けないマス・盤の外は、動かしたことにならない（盤は変わらない）', () => {
  const start = board([], [['green', 0, 0], ['blue', 1, 0]]);
  const before = plain(start);
  assert.ok(B.move(start, 0, { x: 0, y: 0 }).error, '元のマスで離したら0手');
  for (const to of [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 5, y: 0 }, { x: 0, y: 6 }]) {
    assert.ok(B.move(start, 0, to).error, JSON.stringify(to));
  }
  assert.ok(B.move(start, 9, { x: 2, y: 2 }).error, '知らないブロック');
  assert.deepEqual(plain(start), before);
});

// ==========================================================================
// 3節「つれだし」
// ==========================================================================
test('3節「つれだし」：くっついた同じ色は、そのまたくっついた同じ色も、全部出る（道も幅も問わない）', () => {
  // 0 が出口の前。1 は 0 の下、2 は 1 の右の 3×1（幅3は出口の幅2より大きい）。3（青）は自分の出口の範囲の外なので残る
  const start = board(FOUR, [['red', 1, 2], ['red', 1, 3], ['red', 2, 3, 3, 1], ['blue', 4, 1]]);
  const r = B.resolve(start);
  assert.equal(r.chain, 3);
  assert.deepEqual(sorted(ids(outs(r))), [0, 1, 2]);
  assert.deepEqual(leftIds(r), [3]);
  const [first, ...rest] = plain(outs(r));
  assert.equal(first.id, 0);
  assert.ok(rest.every((s) => s.cause === 'carried' && s.lead === 0), 'つれだしは、元が 0');
});

test('3節「つれだし」：斜めはくっついていない。違う色を間にはさむと出ない', () => {
  // 斜め：1 は 0 の左下。x=0 は赤の出口の範囲外なので、自分でも出られない
  const diagonal = B.resolve(board(FOUR, [['red', 1, 2], ['red', 0, 3]]));
  assert.equal(diagonal.chain, 1);
  assert.deepEqual(leftIds(diagonal), [1]);
  // 間に緑。2 の道は緑でふさがれたまま
  const between = B.resolve(board(FOUR, [['red', 1, 2], ['green', 1, 3], ['red', 1, 4]]));
  assert.equal(between.chain, 1);
  assert.deepEqual(leftIds(between), [1, 2]);
});

// 引いた・自動・タップで、「くっついているか」を見る位置が違う（3節・6節）。同じ盤で3つを比べる。
// 赤の出口は右の y=0〜1。0 は押す／引くブロック、1 は 0 のすぐ下、2 は (0,0)（緑にふさがれて自分では出られない）。
// 0 が自分で走ると (0,1) に着いて、2 にくっついてから出る
const RIGHT_RED = [['red', 'right', 0, 2], ['green', 'bottom', 2, 3]];
const three = () => board(RIGHT_RED, [['red', 0, 3], ['red', 0, 4], ['red', 0, 0], ['green', 1, 0]]);

test('3節・6節：引いたときは、指を離したマスでくっついた同じ色を連れていく（始めのマスの仲間は置いていく）', () => {
  const start = three();
  assert.equal(B.resolve(start).chain, 0, '始めは何も出ない');
  const r = B.move(start, 0, { x: 0, y: 1 });
  assert.equal(r.chain, 2);
  assert.deepEqual(sorted(ids(outs(r))), [0, 2]);
  assert.deepEqual(leftIds(r), [1, 3]);
});

test('3節・6節：タップは、押したときのマスでくっついた同じ色を連れていく（走った先で初めて触れる仲間は置いていく）', () => {
  const r = B.tap(three(), 0);
  assert.equal(r.chain, 2);
  assert.deepEqual(sorted(ids(outs(r))), [0, 1]);
  assert.deepEqual(leftIds(r), [2, 3]);
});

test('3節：自動で出るときは、いまのマスでくっついた同じ色を連れていく', () => {
  // ふさいでいた青をどけると、赤(1,2) が出る。そのときいっしょに出るのは、いまくっついている赤だけ
  const start = board(FOUR, [['red', 1, 2], ['red', 0, 2], ['blue', 1, 0], ['red', 0, 4]]);
  const r = B.move(start, 2, { x: 3, y: 0 });
  assert.equal(r.chain, 2);
  assert.deepEqual(sorted(ids(outs(r))), [0, 1]);
  assert.deepEqual(leftIds(r), [2, 3]);
});

// ==========================================================================
// 3節「連鎖」
// ==========================================================================
test('3節「連鎖」：消えて道が開いたら次が出る。出口から消えた個数の合計が連鎖の数', () => {
  // 1（青）を黄（2）がふさぎ、0（赤）を青がふさぐ。黄を下げると、青、次に赤が出る
  const start = board(FOUR, [['red', 1, 4], ['blue', 1, 2], ['yellow', 3, 2]]);
  assert.equal(B.resolve(start).chain, 0);
  const r = B.move(start, 2, { x: 3, y: 4 });
  assert.equal(r.chain, 2);
  const list = plain(outs(r));
  assert.deepEqual(list.map((s) => [s.id, s.n, s.wave]), [[1, 1, 1], [0, 2, 2]]);
  assert.deepEqual(leftIds(r), [2]);
  assert.equal(B.resolve(r.board).chain, 0, '出られるブロックを残さない');
});

test('3節：盤の出口は1色に1つ・幅は2〜3、ブロックは6種の大きさ、盤は横5〜6・縦6〜8。重ならず、はみ出さない（入っている全部の盤）', () => {
  const SIZES = ['1×1', '1×2', '2×1', '2×2', '1×3', '3×1'];
  const COLORS = ['red', 'blue', 'yellow', 'green'];
  for (const d of [...boards.normal, ...boards.dopa]) {
    assert.ok(d.w >= 5 && d.w <= 6 && d.h >= 6 && d.h <= 8, `${d.id}：盤 ${d.w}×${d.h}`);
    const exitColors = d.exits.map((e) => e[0]);
    assert.equal(new Set(exitColors).size, exitColors.length, `${d.id}：同じ色の出口が2つ`);
    for (const [color, side, at, len] of d.exits) {
      assert.ok(COLORS.includes(color), d.id);
      assert.ok(len >= 2 && len <= 3, `${d.id}：出口の幅 ${len}`);
      assert.ok(at >= 0 && at + len <= (side === 'top' || side === 'bottom' ? d.w : d.h), `${d.id}：出口がはみ出す`);
    }
    const used = new Set();
    for (const [color, x, y, w, h] of d.blocks) {
      assert.ok(exitColors.includes(color), `${d.id}：出口のない色 ${color}`);
      assert.ok(SIZES.includes(`${w}×${h}`), `${d.id}：大きさ ${w}×${h}`);
      assert.ok(x >= 0 && y >= 0 && x + w <= d.w && y + h <= d.h, `${d.id}：はみ出し`);
      for (const c of cellsOf({ x, y, w, h })) {
        assert.ok(!used.has(c), `${d.id}：重なり ${c}`);
        used.add(c);
      }
    }
  }
});

test('3節：始めの盤には、触らなくても出られるブロックを置かない（入っている全部の盤。左右反転・色の入れ替えをしても）', () => {
  for (const d of [...boards.normal, ...boards.dopa]) {
    for (const flip of [false, true]) {
      const r = B.resolve(B.fromData(d, { flip, colors: { red: 'blue', blue: 'red' } }));
      assert.equal(r.chain, 0, `${d.id} flip=${flip}`);
    }
  }
});

// ==========================================================================
// 6節「ドパモードの盤とタップ」
// ==========================================================================
test('6節：出口までの道があるブロックをタップすると、自分で走って出る（曲がる道でもよい）', () => {
  // まっすぐ上は緑でふさがれているが、左を回れば出口に着ける（赤の出口は x=0〜2）
  const start = board([['red', 'top', 0, 3], ['blue', 'right', 3, 2]], [['red', 2, 3], ['blue', 2, 1], ['blue', 3, 1]]);
  assert.equal(B.resolve(start).chain, 0, '対照：まっすぐな道はない');
  const r = B.tap(start, 0);
  assert.equal(r.chain, 1);
  assert.deepEqual(leftIds(r), [1, 2]);
  const run = r.steps.find((s) => s.type === 'blockMoved');
  assert.equal(run.id, 0);
  const way = plain(run.path);
  assert.deepEqual(way[0], { x: 2, y: 3 });
  way.forEach((p, i) => {
    assert.ok(!((p.x === 2 || p.x === 3) && p.y === 1), '走る道は、ほかのブロックを通り抜けない');
    if (i) assert.equal(Math.abs(p.x - way[i - 1].x) + Math.abs(p.y - way[i - 1].y), 1);
  });
});

// 赤の出口は右の y=0〜1。0=(0,4) は道があり、1=(0,5) は緑(1,5) と 0 に囲まれて道がない
const pair = () => board(RIGHT_RED, [['red', 0, 4], ['red', 0, 5], ['green', 1, 5]]);

test('6節：押したブロックに道がなくても、くっついた仲間に道があれば、塊ごと出る', () => {
  assert.equal(B.reach(pair(), 1).length, 1, '対照：1 は1マスも動けない');
  for (const pressed of [0, 1]) {
    const r = B.tap(pair(), pressed);
    assert.equal(r.chain, 2, `押したのは ${pressed}`);
    assert.deepEqual(sorted(ids(outs(r))), [0, 1], `押したのは ${pressed}`);
    assert.deepEqual(leftIds(r), [2]);
    assert.equal(r.steps.find((s) => s.type === 'blockMoved').id, 0, '走るのは道のあるほう');
  }
});

test('6節：塊のどれにも道がなければ出ない。じゃまをしているブロックが分かる。タップだけでブロックは壊れない', () => {
  // 赤の出口は上の x=1〜2。緑の 2×1 が (1,2)〜(2,2) で道をふさぐ
  const start = board(FOUR, [['red', 1, 5], ['green', 1, 2, 2, 1], ['green', 0, 2], ['green', 3, 2, 2, 1]]);
  const before = plain(start);
  const r = B.tap(start, 0);
  assert.equal(r.blocked, true);
  // 出口の範囲の列（x=1〜2）を上がる道でじゃまなのは、2×1 の緑（id 1）だけ
  assert.deepEqual(plain(r.blockers), [1], 'じゃまをしているブロックだけを返す');
  assert.deepEqual(plain(start), before, '盤は変わらない');
  assert.equal(r.board, undefined);
  assert.equal(r.steps, undefined, '何も壊れない・出ない');
  // じゃまなブロックだけをどけると、出る
  const gone = new Set(plain(r.blockers));
  const opened = board(FOUR, before.blocks.filter((b) => !gone.has(b.id)).map((b) => [b.color, b.x, b.y, b.w, b.h]));
  assert.ok(B.resolve(opened).chain >= 1 || B.tap(opened, 0).chain >= 1);
});

test('6節：タップは、引いたり壊したりしない（でたらめに作った盤で、blockBroken は1度も出ない。じゃまな塊には必ず blockers がある）', () => {
  const rng = Dopa.rng.create('spec-tap');
  let blocked = 0;
  let out = 0;
  for (let i = 0; i < 300; i += 1) {
    const b = randomBoard(rng);
    for (const block of b.blocks) {
      const r = B.tap(b, block.id);
      if (r.blocked) {
        blocked += 1;
        assert.ok(r.blockers.length >= 1, `blockers が空 ${JSON.stringify(plain(b))} id=${block.id}`);
      } else {
        out += 1;
        assert.ok(r.chain >= 1);
        assert.ok(!r.steps.some((s) => s.type === 'blockBroken'));
      }
    }
  }
  assert.ok(blocked > 100 && out > 100, `両方の場合を通る（出た ${out}、出ない ${blocked}）`);
});

// でたらめな盤（形の条件だけ：出口は色ごとに別の辺、幅2〜3。ブロックは出口に収まる大きさ）
function randomBoard(rng) {
  const sides = rng.shuffle(['top', 'right', 'bottom', 'left']);
  const names = ['red', 'blue', 'yellow'];
  const exits = names.map((color, i) => {
    const len = 2 + rng.int(2);
    const size = sides[i] === 'top' || sides[i] === 'bottom' ? 5 : 6;
    return [color, sides[i], rng.int(size - len + 1), len];
  });
  const used = new Set();
  const blocks = [];
  for (let t = 0; t < 80; t += 1) {
    const [bw, bh] = rng.pick([[1, 1], [1, 2], [2, 1], [2, 2], [1, 3], [3, 1]]);
    const x = rng.int(5 - bw + 1);
    const y = rng.int(6 - bh + 1);
    const color = rng.pick(names);
    const exit = exits.find((e) => e[0] === color);
    const fit = (exit[1] === 'top' || exit[1] === 'bottom' ? bw : bh) <= exit[3];
    const cells = cellsOf({ x, y, w: bw, h: bh });
    if (!fit || cells.some((c) => used.has(c))) continue;
    cells.forEach((c) => used.add(c));
    blocks.push([color, x, y, bw, bh]);
  }
  return board(exits, blocks);
}

// ==========================================================================
// 7節「アイテム」（ハンマーとバクダン。ロケットは M2）
// ==========================================================================
test('7節：ハンマーは選んだブロック1個を壊す。壊して道が開けば連鎖が続く（壊した個数は連鎖に入れない）', () => {
  const start = board(FOUR, [['red', 1, 4], ['green', 1, 1, 2, 2]]);
  // 2×2 の左上でないマスをねらっても、そのブロック
  const r = B.useItem(start, 'hammer', { x: 2, y: 2 });
  assert.deepEqual(plain(r.steps.filter((s) => s.type === 'blockBroken').map((s) => s.id)), [1]);
  assert.equal(r.chain, 1);
  assert.equal(r.board.blocks.length, 0);
  assert.deepEqual(ids(outs(r)), [0]);
});

test('7節：バクダンは選んだマスを中心に 3×3 にかかるブロックを全部壊す（色を問わない。外のものは残る）', () => {
  // 中心 (2,2)。3×3 は x1〜3・y1〜3
  const start = board(
    [],
    [
      ['red', 0, 0, 2, 2], // 0：(1,1) にかかる
      ['blue', 3, 3], // 1：角
      ['yellow', 4, 2], // 2：x=4 は外
      ['green', 1, 4], // 3：y=4 は外
      ['red', 3, 0, 1, 2], // 4：(3,1) にかかる
      ['blue', 0, 2], // 5：x=0 は外
      ['yellow', 2, 2], // 6：中心
    ],
  );
  const r = B.useItem(start, 'bomb', { x: 2, y: 2 });
  assert.deepEqual(sorted(r.steps.filter((s) => s.type === 'blockBroken').map((s) => s.id)), [0, 1, 4, 6]);
  assert.deepEqual(leftIds(r), [2, 3, 5]);
  assert.equal(r.chain, 0);
  // 盤の角では、3×3 は盤の中だけ
  const corner = B.useItem(start, 'bomb', { x: 4, y: 5 });
  assert.ok(corner.error, '角のまわりに何もなければ、使ったことにしない');
});

test('7節：空いたマスをねらってもよい。壊れるブロックが1つもなければ、使ったことにしない', () => {
  const start = board(FOUR, [['green', 0, 0]]);
  const before = plain(start);
  const near = B.useItem(start, 'bomb', { x: 1, y: 1 });
  assert.equal(near.steps[0].type, 'blockBroken', 'バクダン：中心が空いていても、まわりに当たれば使える');
  assert.ok(B.useItem(start, 'bomb', { x: 3, y: 3 }).error);
  assert.ok(B.useItem(start, 'hammer', { x: 1, y: 1 }).error);
  assert.ok(B.useItem(start, 'hammer', { x: -1, y: 0 }).error);
  assert.deepEqual(plain(start), before);
});

test('7節：使う前に光らせる範囲（targets）は、実際に壊れるブロックと同じ（入っている全部の盤の全部のマス）', () => {
  for (const d of [...boards.normal, ...boards.dopa]) {
    const b = freeze(plain(B.fromData(d)));
    for (const item of ['hammer', 'bomb']) {
      for (let y = 0; y < b.h; y += 1) {
        for (let x = 0; x < b.w; x += 1) {
          const half = item === 'bomb' ? 1 : 0;
          // 期待値は企画書の範囲から：選んだマス（バクダンは 3×3）に1マスでもかかるブロック
          const want = b.blocks
            .filter((k) => cellsOf(k).some((c) => {
              const [cx, cy] = c.split(',').map(Number);
              return Math.abs(cx - x) <= half && Math.abs(cy - y) <= half;
            }))
            .map((k) => k.id);
          assert.deepEqual(sorted(plain(B.targets(b, item, { x, y }))), want, `${d.id} ${item} (${x},${y})`);
        }
      }
    }
  }
});

// ==========================================================================
// 4節「盤の用意」と 6節の表（M1 の6面）
// ==========================================================================
test('6節の表：通常の面1〜3は 5×6・3色（最短3〜4手）、5×6・4色（4〜6手）、6×7・3色（5〜7手）。ドパモードは 5×6・3色', () => {
  const table = [[5, 6, 3, 3, 4], [5, 6, 4, 4, 6], [6, 7, 3, 5, 7]];
  table.forEach(([w, h, colors, low, high], i) => {
    const d = boards.normal[i];
    assert.deepEqual([d.w, d.h, d.exits.length], [w, h, colors], `面${i + 1}`);
    assert.ok(d.par >= low && d.par <= high, `面${i + 1} の最短 ${d.par}`);
  });
  assert.ok(boards.dopa.length >= 3);
  for (const d of boards.dopa) assert.deepEqual([d.w, d.h, d.exits.length], [5, 6, 3], d.id);
});

// 4節の「ドパモード」の条件。道具（tools/boards.mjs）の数え方を使わず、ここで自分で押す。
// 企画書は「シードを決めて20回」だが、別の乱数の20回では値がぶれうるので、200回の平均で見る
test('4節：ドパモードの盤は9個以上。でたらめに押して必ず消し切れ、最大の連鎖の平均が4個以上、タップの平均が5回以上', () => {
  for (const d of boards.dopa) {
    assert.ok(d.blocks.length >= 9, d.id);
    const rng = Dopa.rng.create('spec-dopa:' + d.id);
    let chains = 0;
    let taps = 0;
    const RUNS = 200;
    for (let k = 0; k < RUNS; k += 1) {
      let now = B.fromData(d);
      let max = 0;
      for (let guard = 0; now.blocks.length; guard += 1) {
        assert.ok(guard < 5000, `${d.id}：消し切れない`);
        const r = B.tap(now, rng.pick(now.blocks).id);
        if (r.blocked) continue;
        now = r.board;
        taps += 1;
        max = Math.max(max, r.chain);
      }
      chains += max;
    }
    assert.ok(chains / RUNS >= 4, `${d.id} 最大の連鎖の平均 ${chains / RUNS}`);
    assert.ok(taps / RUNS >= 5, `${d.id} タップの平均 ${taps / RUNS}`);
  }
});

// 通常の盤の解き方（つれだしあり）は道具の仕事なので、ここでは「最短より少ない手数では解けない」を、
// Dopa.board だけの総当たりで確かめる（4節：最短の手数を一緒に書く）
test('4節：通常の盤の最短手数より少ない手数では、どう指しても消し切れない（打ち切りなしの総当たり）', () => {
  const key = (b) => b.blocks.map((k) => `${k.color}${k.w}${k.h}@${k.x},${k.y}`).sort().join(';');
  for (const d of boards.normal) {
    let layer = [B.fromData(d)];
    const seen = new Set([key(layer[0])]);
    for (let depth = 1; depth < d.par; depth += 1) {
      const next = [];
      for (const b of layer) {
        for (const block of b.blocks) {
          for (const p of B.reach(b, block.id)) {
            if (p.steps === 0) continue;
            const r = B.move(b, block.id, p);
            assert.ok(r.board.blocks.length > 0, `${d.id}：${depth}手で解けた（par は ${d.par}）`);
            if (depth === d.par - 1) continue;
            const k = key(r.board);
            if (!seen.has(k)) {
              seen.add(k);
              next.push(r.board);
            }
          }
        }
      }
      layer = next;
    }
  }
});

// ==========================================================================
// 6節・7節：進行の層（M1 の範囲）
// ==========================================================================
const E = Dopa.engine;
const types = (r) => plain(r.events).map((e) => e.type);

test('6節：ドパモードは 5×6・3色の盤で、アイテムは何回使っても減らない。文字はひらがなとカタカナだけ', () => {
  for (let stage = 1; stage <= 3; stage += 1) {
    const v = E.view(E.create({ seed: 1, mode: 'dopa', from: { stage } }));
    assert.deepEqual([v.board.w, v.board.h, v.board.exits.length], [5, 6, 3]);
    for (const text of [v.modeLabel, ...v.items.map((i) => i.label)]) assert.match(text, /^[ぁ-んァ-ヶー]+$/, text);
  }
  let s = E.create({ seed: 1, mode: 'dopa' });
  for (let i = 0; i < 3; i += 1) {
    const [k] = E.view(s).board.blocks;
    s = E.apply(s, { type: 'item', item: 'hammer', x: k.x, y: k.y }).state;
    assert.ok(E.view(s).items.every((it) => it.infinite && it.usable));
  }
});

test('D-017：ドパモードの試作は d004 → d005 → d001 の順', () => {
  assert.deepEqual(plain(Dopa.config.trial.dopa.boards), ['d004', 'd005', 'd001']);
});

test('7節：通常のアイテムは数に限りがあり、使っても手数は増えない。壊れるものがなければ使ったことにしない', () => {
  let s = E.create({ seed: 1, mode: 'normal' });
  // M1 の始まりは、ハンマー1つとバクダン1つ（docs/backlog.md Q-4）
  assert.deepEqual(plain(E.view(s).items).map((i) => [i.key, i.left]), [['hammer', 1], ['bomb', 1]]);
  const v = E.view(s);
  const covered = (x, y) => v.board.blocks.some((k) => x >= k.x && x < k.x + k.w && y >= k.y && y < k.y + k.h);
  let empty = null;
  for (let y = 0; y < v.board.h && !empty; y += 1) for (let x = 0; x < v.board.w && !empty; x += 1) if (!covered(x, y)) empty = { x, y };
  const none = E.apply(s, { type: 'item', item: 'hammer', ...empty });
  assert.deepEqual([types(none), none.state === s], [['rejected'], true]);
  const [k] = v.board.blocks;
  const r = E.apply(s, { type: 'item', item: 'hammer', x: k.x, y: k.y });
  assert.equal(types(r)[0], 'itemUsed');
  assert.deepEqual([E.view(r.state).moves.used, E.view(r.state).items[0].left], [0, 0]);
  const [next] = E.view(r.state).board.blocks;
  assert.deepEqual(types(E.apply(r.state, { type: 'item', item: 'hammer', x: next.x, y: next.y })), ['rejected']);
});

test('6節：ドパモードのタップで、塊のどれにも道がなければ出ない（盤は変わらず、じゃまなブロックが分かる）', () => {
  const s = E.create({ seed: 1, mode: 'dopa' });
  let blocked = 0;
  for (const k of E.view(s).board.blocks) {
    const r = E.apply(s, { type: 'tap', id: k.id });
    if (types(r)[0] !== 'tapBlocked') continue;
    blocked += 1;
    assert.equal(r.state, s);
    assert.ok(r.events[0].blockers.length > 0);
  }
  assert.ok(blocked > 0);
});
