'use strict';
// 企画書から書いたテスト（持ち主：qa）。
//
// 期待値は `docs/game-design.md` の3〜7節の文章だけから決める（盤を手で組み、こうなるはず、を先に書く）。
// 数字は企画書の表から写す（config.js から読まない。config と企画書が食い違ったら、ここが落ちて知らせる）。
// 呼び方（関数の名前・引数・イベントの形）は docs/api.md 2.5節・3節・4〜7節。
//
// 範囲は M2（通常8面・ドパモード5面、持ち手数、取り消し、止まったときの選択、ロケット、ドパリール、かけら）。
// 7節の後ろ半分（模型・記録・保存の形。T-205）はこのファイルの最後。localStorage の読み書きは M3 で画面とつなぐので、ここでは見ない。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadEngine } = require('../helpers/engine.js');
const { keyOf, outAll, solve } = require('./solver.js');

// 6節「持ち手数」の倍率は、5回めの試遊の感想でまた変わるかもしれない（D-036）。ここに数を書き直さないで、
// 企画書の文そのものから読む。倍率を変えるときに直すのは、企画書の式と config の movesRate だけ（このファイルは直さない）。
// config から読むのではないので、企画書と実装が食い違えば下のテストが落ちる
const DESIGN = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'game-design.md'), 'utf8');
const RATE = (() => {
  const found = DESIGN.match(/始めの持ち手数 ＝ 8面の最短手数の合計 × (\d+)(?:\.(\d+))?（切り上げ/);
  assert.ok(found, '企画書6節の「始めの持ち手数 ＝ 8面の最短手数の合計 × 倍率（切り上げ…」の行が読めない');
  const [, whole, frac = ''] = found;
  return { text: frac ? `${whole}.${frac}` : whole, num: Number(whole + frac), den: 10 ** frac.length };
})();
// 切り上げは整数で数える（小数のまま掛けると 40×1.1 が 44 をわずかに超えて、1手増える）
const startMovesOf = (par) => Math.floor((par * RATE.num + RATE.den - 1) / RATE.den);

const Dopa = loadEngine();
const B = Dopa.board;
const E = Dopa.engine;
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
const stepTypes = (r) => Array.from(r.steps, (s) => s.type);
const sorted = (list) => Array.from(list).sort((a, b) => a - b);
const leftIds = (r) => sorted(Array.from(r.board.blocks, (b) => b.id));
const cellsOf = (b) => {
  const out = [];
  for (let y = b.y; y < b.y + b.h; y += 1) for (let x = b.x; x < b.x + b.w; x += 1) out.push([x, y]);
  return out;
};
// 動かした・壊した以外のブロックは、色も位置も大きさも、そのまま
function assertOthersSame(before, after, gone, label) {
  const skip = new Set(gone);
  const rest = (list) => plain(list).filter((b) => !skip.has(b.id)).sort((a, b) => a.id - b.id);
  assert.deepEqual(rest(after.blocks), rest(before.blocks), `${label}：動かしていないブロックが変わった`);
}

// 4つの辺の出口：赤は上の x=1〜2、青は右の y=2〜3、黄は左の y=0〜2、緑は下の x=2〜4
const FOUR = [
  ['red', 'top', 1, 2],
  ['blue', 'right', 2, 2],
  ['yellow', 'left', 0, 3],
  ['green', 'bottom', 2, 3],
];

// ==========================================================================
// 3節「盤」
// ==========================================================================
test('3節「盤」：横5〜6・縦6〜8、ブロックは6種の大きさ、出口は1色に1つで幅2〜3。重ならず、はみ出さない（入っている全部の盤）', () => {
  const SIZES = ['1×1', '1×2', '2×1', '2×2', '1×3', '3×1'];
  const COLORS = ['red', 'blue', 'yellow', 'green'];
  for (const d of [...boards.normal, ...boards.dopa]) {
    assert.ok(d.w >= 5 && d.w <= 6 && d.h >= 6 && d.h <= 8, `${d.id}：盤 ${d.w}×${d.h}`);
    const exitColors = d.exits.map((e) => e[0]);
    assert.equal(new Set(exitColors).size, exitColors.length, `${d.id}：同じ色の出口が2つ`);
    for (const [color, side, at, len] of d.exits) {
      assert.ok(COLORS.includes(color), d.id);
      assert.ok(['top', 'right', 'bottom', 'left'].includes(side), d.id);
      assert.ok(len >= 2 && len <= 3, `${d.id}：出口の幅 ${len}`);
      assert.ok(at >= 0 && at + len <= (side === 'top' || side === 'bottom' ? d.w : d.h), `${d.id}：出口がはみ出す`);
    }
    const used = new Set();
    for (const [color, x, y, w, h] of d.blocks) {
      assert.ok(exitColors.includes(color), `${d.id}：出口のない色 ${color}`);
      assert.ok(SIZES.includes(`${w}×${h}`), `${d.id}：大きさ ${w}×${h}`);
      assert.ok(x >= 0 && y >= 0 && x + w <= d.w && y + h <= d.h, `${d.id}：はみ出し`);
      for (const c of cellsOf({ x, y, w, h })) {
        assert.ok(!used.has(String(c)), `${d.id}：重なり ${c}`);
        used.add(String(c));
      }
    }
  }
});

test('3節「盤」：色と印は 赤●・青▲・黄★・緑◆。ブロックと出口の両方に同じ印が付く', () => {
  const MARK = { red: '●', blue: '▲', yellow: '★', green: '◆' };
  for (const [mode, stages] of [['normal', 8], ['dopa', 5]]) {
    for (let stage = 1; stage <= stages; stage += 1) {
      const v = E.view(E.create({ seed: 1, mode, from: { stage } }));
      for (const k of [...v.board.blocks, ...v.board.exits]) assert.equal(k.mark, MARK[k.color], `${mode}${stage} ${k.color}`);
    }
  }
});

// ==========================================================================
// 3節「出口から出す」
// ==========================================================================
// [何を見るか, ブロック, そのマスは出口の前か]。盤にはそのブロックだけを置く（道は空いている）
const FRONT = [
  // 上の出口（赤、x=1〜2）
  ['赤 1×1 が左端の列', ['red', 1, 0], true],
  ['赤 1×1 が右端の列', ['red', 2, 0], true],
  ['範囲の左外', ['red', 0, 0], false],
  ['範囲の右外', ['red', 3, 0], false],
  ['辺に着いていない', ['red', 1, 1], false],
  ['幅2がちょうど', ['red', 1, 0, 2, 1], true],
  ['幅2が左にはみ出す', ['red', 0, 0, 2, 1], false],
  ['幅2が右にはみ出す', ['red', 2, 0, 2, 1], false],
  ['幅3は幅2の出口に収まらない', ['red', 1, 0, 3, 1], false],
  ['2×2', ['red', 1, 0, 2, 2], true],
  ['縦長の 1×3 は幅1', ['red', 2, 0, 1, 3], true],
  ['色が違う（青が赤の出口の前）', ['blue', 1, 0], false],
  ['色が違う（緑が赤の出口の前）', ['green', 2, 0], false],
  ['自分の色でない辺（赤が下の辺）', ['red', 2, 5], false],
  // 右の出口（青、y=2〜3）
  ['青 右の辺', ['blue', 4, 2], true],
  ['青 右の辺の下の段', ['blue', 4, 3], true],
  ['青 範囲の上外', ['blue', 4, 1], false],
  ['青 範囲の下外', ['blue', 4, 4], false],
  ['青 辺に着いていない', ['blue', 3, 2], false],
  ['青 2×1 が右の辺に着く', ['blue', 3, 2, 2, 1], true],
  ['青 高さ2がちょうど', ['blue', 4, 2, 1, 2], true],
  ['青 高さ2がはみ出す', ['blue', 4, 1, 1, 2], false],
  ['青 高さ3は収まらない', ['blue', 4, 2, 1, 3], false],
  // 左の出口（黄、y=0〜2）
  ['黄 左の辺', ['yellow', 0, 0], true],
  ['黄 左の辺の下の段', ['yellow', 0, 2], true],
  ['黄 範囲の外', ['yellow', 0, 3], false],
  ['黄 辺に着いていない', ['yellow', 1, 1], false],
  ['黄 高さ3がちょうど', ['yellow', 0, 0, 1, 3], true],
  ['黄 高さ3がはみ出す', ['yellow', 0, 1, 1, 3], false],
  // 下の出口（緑、x=2〜4）
  ['緑 下の辺', ['green', 2, 5], true],
  ['緑 下の辺の右端', ['green', 4, 5], true],
  ['緑 範囲の外', ['green', 1, 5], false],
  ['緑 辺に着いていない', ['green', 2, 4], false],
  ['緑 幅3がちょうど', ['green', 2, 5, 3, 1], true],
  ['緑 2×2', ['green', 2, 4, 2, 2], true],
];

test('3節「出口の前」：色・幅（高さ）・辺の3つがそろったマスだけ。1つでも欠けると出ない', () => {
  for (const [name, b, front] of FRONT) {
    const start = board(FOUR, [b]);
    const here = plain(B.reach(start, 0)).find((p) => p.steps === 0);
    assert.equal(here.exit, front, `${name}：reach`);
    assert.equal(B.exitFrom(start, 0) !== null, front, `${name}：exitFrom`);
    // 始めから出口の前にいれば、外へ押すと出る（いまのマスへの move）。そうでなければ0手
    const r = B.move(start, 0, { x: b[1], y: b[2] });
    if (front) {
      assert.equal(r.out, true, `${name}：出ない`);
      assert.equal(r.board.blocks.length, 0, name);
      assert.deepEqual(stepTypes(r), ['blockMoved', 'blockOut'], name);
    } else {
      assert.equal(r.error, 'samePlace', name);
    }
  }
});

test('3節「出口から出す」：出口の前へ引くと出る。4つの辺のどれでも、まっすぐ外へ抜ける', () => {
  const cases = [
    ['上', ['red', 3, 3], { x: 1, y: 0 }, 'top', { x: 1, y: -1 }],
    ['右', ['blue', 0, 5], { x: 4, y: 3 }, 'right', { x: 5, y: 3 }],
    ['左', ['yellow', 4, 4], { x: 0, y: 1 }, 'left', { x: -1, y: 1 }],
    ['下', ['green', 0, 0], { x: 3, y: 5 }, 'bottom', { x: 3, y: 6 }],
  ];
  for (const [name, b, to, side, out] of cases) {
    const r = B.move(board(FOUR, [b]), 0, to);
    assert.equal(r.out, true, name);
    assert.equal(r.board.blocks.length, 0, name);
    const gone = plain(r.steps).find((s) => s.type === 'blockOut');
    assert.deepEqual([gone.id, gone.x, gone.y, gone.side, gone.out], [0, to.x, to.y, side, out], name);
  }
});

test('3節：出口から離れたところで離すと、道が空いていても出ない（そのマスに置くだけ）', () => {
  const start = board(FOUR, [['red', 1, 5]]);
  for (const to of [{ x: 1, y: 1 }, { x: 1, y: 3 }, { x: 0, y: 0 }, { x: 3, y: 0 }]) {
    const r = B.move(start, 0, to);
    assert.equal(r.out, false, JSON.stringify(to));
    assert.deepEqual(stepTypes(r), ['blockMoved'], JSON.stringify(to));
    assert.deepEqual([r.board.blocks[0].x, r.board.blocks[0].y], [to.x, to.y]);
  }
});

test('3節「動かす」：空いたマスの上を縦横に（曲がって）進める。ほかのブロックは押せない。盤の外へは行けない', () => {
  const start = board([], [['green', 0, 0], ['blue', 1, 0, 1, 2]]);
  const before = plain(start);
  const reach = plain(B.reach(start, 0));
  const found = new Set(reach.map((p) => p.x + ',' + p.y));
  assert.equal(found.size, 28, '盤の30マスから、青の2マスを除いた全部');
  assert.ok(!found.has('1,0') && !found.has('1,1'), 'ほかのブロックの上には行けない');
  const way = plain(B.path(start, 0, { x: 2, y: 0 }));
  assert.equal(way.length, 7, '青の下を回る');
  way.forEach((p, i) => {
    assert.ok(!(p.x === 1 && p.y < 2), 'ブロックを通り抜けない');
    if (i) assert.equal(Math.abs(p.x - way[i - 1].x) + Math.abs(p.y - way[i - 1].y), 1, '斜めに飛ばない');
  });
  for (const to of [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 5, y: 0 }, { x: 0, y: 6 }]) {
    assert.equal(B.move(start, 0, to).error, 'unreachable', JSON.stringify(to));
  }
  assert.equal(B.move(start, 0, { x: 0, y: 0 }).error, 'samePlace', '元のマスに戻して離したら0手');
  assert.equal(B.move(start, 9, { x: 2, y: 2 }).error, 'unknownBlock');
  assert.deepEqual(plain(start), before, '盤は書き換えない');
});

test('3節「動かす」：大きいブロックは、1マスのすき間を通れない', () => {
  const wall = board([], [['green', 0, 0, 2, 2], ['blue', 2, 0, 1, 2], ['blue', 2, 3, 1, 3]]);
  assert.ok(plain(B.reach(wall, 0)).every((p) => p.x === 0));
});

// ==========================================================================
// 3節「消えるのは、自分が動かしたブロックだけ」（D-020）
// ==========================================================================
test('D-020：道が開いても、ほかのブロックは出ないし動かない', () => {
  // 赤(1,4) の前を緑の 2×1 がふさぎ、緑をどけると赤の道が開く
  const start = board(FOUR, [['red', 1, 4], ['green', 1, 2, 2, 1]]);
  const r = B.move(start, 1, { x: 3, y: 2 });
  assert.equal(r.out, false);
  assert.deepEqual(stepTypes(r), ['blockMoved']);
  assert.deepEqual(leftIds(r), [0, 1]);
  assertOthersSame(start, r.board, [1], '置き直し');
  assert.ok(plain(B.reach(r.board, 0)).some((p) => p.exit), '対照：赤の道は開いている');
});

test('D-020：道をふさいでいたブロックが出ても、後ろのブロックは残る', () => {
  // 赤(1,0) は出口の前。赤(1,3) はその後ろで、同じ列
  const start = board(FOUR, [['red', 1, 0], ['red', 1, 3]]);
  const r = B.move(start, 0, { x: 1, y: 0 });
  assert.deepEqual(stepTypes(r), ['blockMoved', 'blockOut']);
  assert.deepEqual(leftIds(r), [1]);
  assertOthersSame(start, r.board, [0], '出したあと');
});

test('D-020：くっついた同じ色は、出口の前にいても残る（引く・タップ）', () => {
  // 赤 1×1 が4個の塊。0 と 1 は出口の前
  const blocks = [['red', 1, 0], ['red', 2, 0], ['red', 1, 1], ['red', 2, 1]];
  const moved = B.move(board(FOUR, blocks), 0, { x: 1, y: 0 });
  const tapped = B.tap(board(FOUR, blocks), 0);
  for (const [name, r] of [['引く', moved], ['タップ', tapped]]) {
    assert.deepEqual(stepTypes(r), ['blockMoved', 'blockOut'], name);
    assert.deepEqual(leftIds(r), [1, 2, 3], name);
    assertOthersSame(board(FOUR, blocks), r.board, [0], name);
  }
  // 塊の下側を引いて離れたところに置いても、何も出ない
  const put = B.move(board(FOUR, blocks), 3, { x: 4, y: 1 });
  assert.equal(put.out, false);
  assert.deepEqual(leftIds(put), [0, 1, 2, 3]);
});

// ==========================================================================
// 6節「ドパモードの盤とタップ」
// ==========================================================================
test('6節：道があるブロックをタップすると、そのブロックだけが自分で走って出る（曲がる道でもよい）', () => {
  // まっすぐ上は青でふさがれているが、左を回れば赤の出口（x=0〜2）に着ける
  const start = board([['red', 'top', 0, 3], ['blue', 'right', 3, 2]], [['red', 2, 3], ['blue', 2, 1], ['blue', 3, 1]]);
  const r = B.tap(start, 0);
  assert.equal(r.out, true);
  assert.deepEqual(stepTypes(r), ['blockMoved', 'blockOut']);
  assert.deepEqual(leftIds(r), [1, 2]);
  assertOthersSame(start, r.board, [0], 'タップ');
  const way = plain(r.steps[0].path);
  assert.deepEqual(way[0], { x: 2, y: 3 });
  assert.equal(way[way.length - 1].y, 0, '出口のある辺に着いてから出る');
  way.forEach((p, i) => {
    assert.ok(!((p.x === 2 || p.x === 3) && p.y === 1), '走る道は、ほかのブロックを通り抜けない');
    if (i) assert.equal(Math.abs(p.x - way[i - 1].x) + Math.abs(p.y - way[i - 1].y), 1);
  });
});

test('6節：道がなければ出ない。くっついた仲間に道があっても同じ。じゃまなブロックが分かり、何も壊れない', () => {
  // 赤の出口は右の y=0〜1。0=(0,4) は道がある。1=(0,5) は 0 と緑(1,5) に囲まれて道がない
  const start = board([['red', 'right', 0, 2], ['green', 'bottom', 2, 3]], [['red', 0, 4], ['red', 0, 5], ['green', 1, 5]]);
  const before = plain(start);
  const r = B.tap(start, 1);
  assert.equal(r.blocked, true);
  assert.equal(r.board, undefined);
  assert.equal(r.steps, undefined);
  assert.ok(r.blockers.length >= 1 && !plain(r.blockers).includes(1));
  assert.deepEqual(plain(start), before, '盤は変わらない');
});

test('6節：じゃまをしているブロックだけが分かる（同じ色がじゃまなときも）', () => {
  for (const color of ['green', 'red']) {
    // 赤(1,5) の前を 2×1 がふさぐ。ほかの緑2つは道をふさいでいない
    const start = board(FOUR, [['red', 1, 5], [color, 1, 2, 2, 1], ['green', 0, 2], ['green', 3, 2, 2, 1]]);
    // 同じ色の 2×1 は幅2で、赤の出口の列にいる
    const r = B.tap(start, 0);
    assert.equal(r.blocked, true, color);
    assert.deepEqual(plain(r.blockers), [1], color);
  }
});

// ==========================================================================
// 7節「アイテム」（盤の上の効き目）
// ==========================================================================
test('7節：ハンマーは選んだブロック1個を壊す。道が開いても、ほかは出ないし動かない', () => {
  const start = board(FOUR, [['red', 1, 4], ['green', 1, 1, 2, 2], ['red', 1, 0]]);
  const r = B.useItem(start, 'hammer', { x: 2, y: 2 }); // 2×2 の左上でないマス
  assert.deepEqual(stepTypes(r), ['blockBroken']);
  assert.equal(r.steps[0].id, 1);
  assert.deepEqual(leftIds(r), [0, 2]);
  assertOthersSame(start, r.board, [1], 'ハンマー');
});

test('7節：バクダンは選んだマスを中心に 3×3 にかかるブロックを全部壊す（色を問わない）。ほかは何も出ない', () => {
  const start = board(FOUR, [
    ['red', 0, 0, 2, 2], // 0：(1,1) にかかる
    ['blue', 3, 3], // 1：角
    ['yellow', 4, 2], // 2：x=4 は外
    ['green', 1, 4], // 3：y=4 は外
    ['red', 3, 0, 1, 2], // 4：(3,1) にかかる
    ['blue', 0, 2], // 5：x=0 は外
    ['yellow', 2, 2], // 6：中心
  ]);
  const r = B.useItem(start, 'bomb', { x: 2, y: 2 });
  assert.deepEqual(sorted(Array.from(r.steps, (s) => s.id)), [0, 1, 4, 6]);
  assert.ok(stepTypes(r).every((t) => t === 'blockBroken'), '壊すだけ。出ない');
  assert.deepEqual(leftIds(r), [2, 3, 5]);
  assertOthersSame(start, r.board, [0, 1, 4, 6], 'バクダン');
});

test('7節：空いたマスをねらってもよい。壊れるブロックが1つもなければ、使ったことにしない', () => {
  const start = board(FOUR, [['green', 0, 0]]);
  assert.equal(B.useItem(start, 'bomb', { x: 1, y: 1 }).steps[0].type, 'blockBroken', 'まわりに当たれば使える');
  for (const [item, x, y] of [['bomb', 3, 3], ['bomb', 4, 5], ['hammer', 1, 1], ['hammer', -1, 0]]) {
    assert.equal(B.useItem(start, item, { x, y }).error, 'noTarget', `${item} (${x},${y})`);
  }
});

test('7節：光らせる範囲（area・targets）は、ハンマーが1マス・バクダンが 3×3（盤の外は切る）', () => {
  for (const d of [...boards.normal, ...boards.dopa]) {
    const b = freeze(plain(B.fromData(d)));
    for (const [item, half] of [['hammer', 0], ['bomb', 1]]) {
      for (let y = 0; y < b.h; y += 1) {
        for (let x = 0; x < b.w; x += 1) {
          const x0 = Math.max(0, x - half);
          const y0 = Math.max(0, y - half);
          const rect = { x: x0, y: y0, w: Math.min(b.w - 1, x + half) - x0 + 1, h: Math.min(b.h - 1, y + half) - y0 + 1 };
          assert.deepEqual(plain(B.area(b, item, { x, y })), rect, `${d.id} ${item} area (${x},${y})`);
          const want = b.blocks
            .filter((k) => cellsOf(k).some(([cx, cy]) => Math.abs(cx - x) <= half && Math.abs(cy - y) <= half))
            .map((k) => k.id);
          assert.deepEqual(sorted(B.targets(b, item, { x, y })), want, `${d.id} ${item} targets (${x},${y})`);
        }
      }
    }
  }
});

test('7節：ロケットは選んだマスを通る横1列か縦1列にかかるブロックを全部壊す（色を問わない）。ほかは動かない', () => {
  const start = board(FOUR, [
    ['red', 0, 0, 2, 2], // 0：行1・列0〜1
    ['blue', 3, 1, 1, 3], // 1：行1〜3・列3
    ['yellow', 4, 2], // 2：行2・列4
    ['green', 0, 3, 3, 1], // 3：行3・列0〜2
    ['red', 2, 0], // 4：行0・列2
    ['blue', 4, 5], // 5：行5・列4
  ]);
  const cases = [
    ['row', 0, 2, [1, 2]], // 上の行から伸びる 1×3 にもかかる
    ['row', 4, 1, [0, 1]], // 端のマス
    ['row', 0, 4, null], // かかるブロックなし
    ['col', 1, 5, [0, 3]],
    ['col', 4, 0, [2, 5]],
    ['col', 2, 5, [3, 4]],
  ];
  for (const [dir, x, y, gone] of cases) {
    const label = `${dir} (${x},${y})`;
    const r = B.useItem(start, 'rocket', { x, y, dir });
    if (!gone) {
      assert.equal(r.error, 'noTarget', label);
      continue;
    }
    assert.ok(stepTypes(r).every((t) => t === 'blockBroken'), `${label}：壊すだけ`);
    assert.deepEqual(sorted(Array.from(r.steps, (s) => s.id)), gone, label);
    assertOthersSame(start, r.board, gone, label);
    assert.deepEqual(sorted(B.targets(start, 'rocket', { x, y, dir })), gone, label);
    const rect = dir === 'row' ? { x: 0, y, w: 5, h: 1 } : { x, y: 0, w: 1, h: 6 };
    assert.deepEqual(plain(B.area(start, 'rocket', { x, y, dir })), rect, `${label}：範囲は端から端まで`);
  }
  // 向きがなければ使えない・盤の外は使えない
  for (const at of [{ x: 0, y: 0 }, { x: 0, y: 0, dir: 'diagonal' }, { x: -1, y: 0, dir: 'row' }, { x: 0, y: 6, dir: 'col' }]) {
    assert.equal(B.useItem(start, 'rocket', at).error, 'noTarget', JSON.stringify(at));
  }
});

// ==========================================================================
// 4節「詰みがない決まり」
// ==========================================================================
// 小さな盤（4×3）の局面を総当たりする。引ける手は全部（出す手も置き直す手も）
function explore(start) {
  const states = new Map([[keyOf(start), { board: start, next: [] }]]);
  const queue = [keyOf(start)];
  while (queue.length) {
    const node = states.get(queue.pop());
    for (const block of Array.from(node.board.blocks)) {
      for (const p of Array.from(B.reach(node.board, block.id))) {
        if (p.steps === 0 && !p.exit) continue;
        const r = B.move(node.board, block.id, { x: p.x, y: p.y });
        const key = keyOf(r.board);
        node.next.push([key, r.out ? 0 : 1]);
        if (!states.has(key)) {
          states.set(key, { board: r.board, next: [] });
          queue.push(key);
        }
      }
    }
  }
  return states;
}

// 置き直しだけを1と数えた、空の盤までの最短（下ごしらえの最少の数の、定義どおりの総当たり）
function fewestSetups(states, startKey) {
  let now = [startKey];
  const done = new Set();
  for (let cost = 0; now.length; cost += 1) {
    const later = [];
    while (now.length) {
      const key = now.pop();
      if (done.has(key)) continue;
      done.add(key);
      if (key === '') return cost;
      for (const [next, c] of states.get(key).next) (c ? later : now).push(next);
    }
    now = later;
  }
  return null;
}

test('4節：始めに解ける盤は、どう動かしたあとの局面からも解ける。下ごしらえの数え方も総当たりと合う（小さな盤の全局面）', () => {
  const rng = Dopa.rng.create('spec-small');
  const sides = ['top', 'right', 'bottom', 'left'];
  const tally = {};
  let states = 0;
  let checked = 0;
  for (let i = 0; i < 4000 && (checked < 14 || !tally[0] || !((tally[1] || 0) >= 3)); i += 1) {
    const exits = rng.shuffle(sides).slice(0, 3).map((side, n) => {
      const size = side === 'top' || side === 'bottom' ? 4 : 3;
      return [['red', 'blue', 'yellow'][n], side, rng.int(size - 1), 2];
    });
    const used = new Set();
    const blocks = [];
    for (let t = 0; t < 40 && blocks.length < 4; t += 1) {
      const [bw, bh] = rng.pick([[1, 1], [1, 2], [2, 1], [2, 2]]);
      const x = rng.int(4 - bw + 1);
      const y = rng.int(3 - bh + 1);
      const cells = cellsOf({ x, y, w: bw, h: bh }).map(String);
      if (cells.some((c) => used.has(c))) continue;
      cells.forEach((c) => used.add(c));
      blocks.push([exits[rng.int(3)][0], x, y, bw, bh]);
    }
    const start = board(exits, blocks, 4, 3);
    const mine = solve(B, start, 8);
    if (!mine) continue;
    // 下ごしらえ0の盤ばかりにしない
    if (mine.setups === 0 && (tally[0] || 0) >= 5) continue;
    const all = explore(start);
    assert.equal(fewestSetups(all, keyOf(start)), mine.setups, JSON.stringify({ exits, blocks }));
    // 空の盤へ行ける局面を、逆向きに広げる。全部の局面が入れば、詰みがない
    const back = new Map();
    for (const [key, node] of all) for (const [next] of node.next) back.set(next, [...(back.get(next) || []), key]);
    const alive = new Set(['']);
    for (const queue = ['']; queue.length; ) {
      for (const prev of back.get(queue.pop()) || []) {
        if (!alive.has(prev)) {
          alive.add(prev);
          queue.push(prev);
        }
      }
    }
    assert.equal(alive.size, all.size, `解けない局面がある ${JSON.stringify({ exits, blocks })}`);
    tally[mine.setups] = (tally[mine.setups] || 0) + 1;
    states += all.size;
    checked += 1;
  }
  assert.ok(checked >= 14 && tally[0] && tally[1] >= 3 && states > 3000, JSON.stringify({ checked, tally, states }));
});

// ==========================================================================
// 4節「盤の用意」と6節の表。tools/boards.mjs を使わずに数え直す（試作の6面と、5×6 の面の一部。残りは T-206）
// ==========================================================================
const byId = (mode, id) => boards[mode].find((d) => d.id === id);
const trialNormal = () => ['n004', 'n005', 'n006'].map((id) => byId('normal', id));
const trialDopa = () => ['d006', 'd007', 'd008'].map((id) => byId('dopa', id));
const openIds = (b) => Array.from(b.blocks, (k) => k.id).filter((id) => Array.from(B.reach(b, id)).some((p) => p.exit));
const tinyShare = (d) => d.blocks.filter((b) => b[3] === 1 && b[4] === 1).length / d.blocks.length;

// `node tools/boards.mjs --check` が出した解き方（[id, x, y]）。盤を入れ替えたら、ここも写し直す
const REPORTED = {
  n004: [[10,2,3],[2,0,1],[7,2,0],[8,4,3],[9,3,5],[12,2,0],[13,2,0],[0,3,0],[1,3,3],[3,2,0],[4,0,1],[5,2,0],[6,3,0],[10,4,3],[11,0,3],[14,2,0]],
  n005: [[9,3,3],[11,4,3],[0,3,0],[3,2,5],[4,0,4],[5,2,2],[7,4,2],[9,3,0],[10,0,4],[11,3,0],[12,0,4],[1,3,0],[2,2,0],[6,3,3],[8,4,2]],
  n006: [[6,4,6],[3,4,5],[14,2,5],[2,3,4],[8,3,0],[9,3,4],[13,3,5],[14,3,0],[15,5,3],[0,3,0],[3,4,0],[4,5,4],[6,2,6],[11,5,3],[12,4,3],[1,3,0],[5,1,5],[7,3,0],[10,1,5]],
};

test('4節：盤は通常200・ドパモード100', () => {
  assert.deepEqual([boards.normal.length, boards.dopa.length], [200, 100]);
});

test('4節・6節の表：5×6 の面（1・2・5面）の盤は、下ごしらえの最少の数（1・2・0手）が表のとおり（各4盤を数え直す）', () => {
  for (const [face, colors, setups] of [[1, 3, 1], [2, 4, 2], [5, 3, 0]]) {
    const pool = boards.normal.filter((d) => d.w === 5 && d.h === 6 && d.exits.length === colors && d.setups === setups);
    assert.equal(pool.length, 25, `面${face}の盤の数`);
    for (const d of [0, 8, 16, 24].map((i) => pool[i])) {
      const b = B.fromData(d);
      assert.equal(solve(B, b, 6).setups, setups, `${d.id}：下ごしらえの最少の数`);
      assert.equal(d.par, d.blocks.length + setups, `${d.id}：最短手数`);
      assert.ok(openIds(b).length >= 2, `${d.id}：始めに出せるのが2個未満`);
    }
  }
});

test('4節・6節の表：通常の面1〜3は、大きさ・色の数・下ごしらえの最少の数（1・2・3手）が表のとおり', () => {
  const table = [[5, 6, 3, 1], [5, 6, 4, 2], [6, 7, 3, 3]];
  const list = trialNormal();
  assert.equal(list.length, 3);
  list.forEach((d, i) => {
    const [w, h, colors, setups] = table[i];
    const b = B.fromData(d);
    assert.deepEqual([d.w, d.h, d.exits.length], [w, h, colors], d.id);
    assert.equal(solve(B, b, 6).setups, setups, `${d.id}：下ごしらえの最少の数`);
    assert.equal(d.setups, setups, `${d.id}：盤に書いてある数`);
    assert.equal(d.par, d.blocks.length + setups, `${d.id}：最短手数 ＝ ブロックの数 ＋ 下ごしらえ`);
    assert.ok(openIds(b).length >= 2, `${d.id}：始めに出せるのが2個未満`);
    assert.ok(tinyShare(d) <= 0.4, `${d.id}：1×1 が4割を超える`);
  });
});

test('4節：通常の3面は、道具が出した解き方を指すと、最短手数で消し切れる（先に下ごしらえ、そのあとは毎手出る）', () => {
  for (const d of trialNormal()) {
    const moves = REPORTED[d.id];
    assert.ok(moves, `${d.id}：解き方が写されていない（盤が変わった。node tools/boards.mjs --check で出して写す）`);
    assert.equal(moves.length, d.par, `${d.id}：手数`);
    let now = B.fromData(d);
    moves.forEach(([id, x, y], i) => {
      const r = B.move(now, id, { x, y });
      assert.ok(!r.error, `${d.id} ${i + 1}手め：${r.error}`);
      assert.equal(r.out, i >= d.setups, `${d.id} ${i + 1}手め：置く手・出す手の並び`);
      now = r.board;
    });
    assert.equal(now.blocks.length, 0, `${d.id}：消し切れない`);
  }
});

// ドパモードの盤：出せるものを1個ずつ出していく、全部の順を数える。
// 出せるブロックから同じ確率で1つ選んだときに、各局面を通る確率も持つ
function allOrders(start) {
  let layer = new Map([[keyOf(start), { board: start, p: 1 }]]);
  let scenes = 0;
  let many = 0;
  let meanOpen = 0;
  while (layer.size) {
    const next = new Map();
    for (const { board: now, p } of layer.values()) {
      if (!now.blocks.length) continue;
      const open = openIds(now);
      assert.ok(open.length > 0, `どの順でも消し切れる、が崩れる局面：${keyOf(now)}`);
      scenes += p;
      if (open.length >= 3) many += p;
      meanOpen += p * open.length;
      for (const id of open) {
        const spot = Array.from(B.reach(now, id)).find((q) => q.exit);
        const after = B.move(now, id, { x: spot.x, y: spot.y }).board;
        const key = keyOf(after);
        if (!next.has(key)) next.set(key, { board: after, p: 0 });
        next.get(key).p += p / open.length;
      }
    }
    layer = next;
  }
  return { share: many / scenes, meanOpen: meanOpen / scenes };
}

test('4節・6節：ドパモードの3面は 5×6・3色。下ごしらえなしでどの順でも消し切れ、出せるブロックが3個以上の場面が8割以上', () => {
  const list = trialDopa();
  assert.equal(list.length, 3);
  for (const d of list) {
    const b = B.fromData(d);
    assert.deepEqual([d.w, d.h, d.exits.length], [5, 6, 3], d.id);
    assert.deepEqual([d.setups, d.par], [0, null], d.id);
    assert.ok(d.blocks.length >= 12, `${d.id}：ブロックが12個未満`);
    assert.ok(openIds(b).length >= 4, `${d.id}：始めに出せるのが4個未満`);
    assert.ok(tinyShare(d) <= 0.4, `${d.id}：1×1 が4割を超える`);
    // 全部の順（確率つき）で数えた値と、自分でシードを決めた20回の値の、両方で8割以上
    const exact = allOrders(b);
    assert.ok(exact.share >= 0.8, `${d.id}：全部の順の平均 ${exact.share}`);
    const rng = Dopa.rng.create('spec-orders:' + d.id);
    let scenes = 0;
    let many = 0;
    for (let k = 0; k < 20; k += 1) {
      for (let now = b; now.blocks.length; ) {
        const open = openIds(now);
        scenes += 1;
        if (open.length >= 3) many += 1;
        const id = rng.pick(open);
        const spot = Array.from(B.reach(now, id)).find((q) => q.exit);
        now = B.move(now, id, { x: spot.x, y: spot.y }).board;
      }
    }
    assert.ok(many / scenes >= 0.8, `${d.id}：20回の値 ${many / scenes}`);
  }
});

// ==========================================================================
// 進行の層（3節「れんぞく」・5節・6節・7節）。手で組んだ盤を、名前を書いて面に出して遊ぶ
// ==========================================================================
const EXIT_TOP = ['red', 'top', 1, 2];
const TWO_EXITS = [EXIT_TOP, ['green', 'bottom', 2, 3]];
// 赤の出口の下の2列。上の段から順に、(x, 0) へ引けば1個ずつ出る
const column = (n) => Array.from({ length: n }, (_, i) => ['red', 1 + (i % 2), Math.floor(i / 2), 1, 1]);
const ONE = { exits: TWO_EXITS, blocks: column(1) };

// list は面の順の盤（足りない面は ONE）。par は通常だけ（持ち手数の元）。戻り値の D は手で組んだ盤を入れたエンジン
// （盤を足すので、ほかのテストの Dopa とは別に読み込む。id は回ごとに変え、前の回の盤は残す）
const HAND = loadEngine();
let games = 0;
function handRun(mode, list, { from = {}, seed = 1 } = {}) {
  const D = HAND;
  const count = mode === 'normal' ? 8 : 5;
  games += 1;
  const made = Array.from({ length: count }, (_, i) => ({
    id: `hand-${games}-${i}`, w: 5, h: 6, setups: 0, par: mode === 'normal' ? 5 : null, ...(list[i] || ONE),
  }));
  D.boards[mode].push(...made);
  const state = D.engine.create({ seed, mode, from: { boards: made.map((d) => d.id), ...from } });
  return play(D, state);
}

function play(D, first) {
  const H = D.engine;
  const self = {
    D,
    state: first,
    get view() {
      return H.view(self.state);
    },
    // 操作して、イベントを返す。断られたら state は同じものであること
    act(action) {
      const r = H.apply(self.state, action);
      if (r.events[0].type === 'rejected' || r.events[0].type === 'tapBlocked') assert.equal(r.state, self.state);
      self.state = r.state;
      return plain(r.events);
    },
    // 列の盤の i 番めを出す
    out(i) {
      const k = self.view.board.blocks.find((b) => b.id === i);
      return self.act({ type: 'move', id: i, to: { x: k.x, y: 0 } });
    },
    clearColumn() {
      let events = [];
      while (self.view.phase === 'play' || self.view.phase === 'stuck') events = self.out(self.view.board.blocks[0].id);
      return events;
    },
  };
  return self;
}
const types = (events) => events.map((e) => e.type);
const MOVE = (id, x, y) => ({ type: 'move', id, to: { x, y } });
const ITEM = (item, x, y, dir) => ({ type: 'item', item, x, y, dir });
const why = (events) => (events[0].type === 'rejected' ? events[0].reason : types(events));
const movesOf = (events) => events.filter((e) => e.type === 'movesChanged').map((e) => [e.reason, e.delta, e.left]);
// 画面の数のうち、取り消しで1手前に戻るもの
const snapshot = (v) => plain({ board: v.board, moves: v.moves, streak: v.streak, shards: v.shards, items: v.items.map((i) => i.left), phase: v.phase });

test('3節「れんぞく」：出すたびに1増え、置き直すと0。断られた操作・元のマス・アイテムでは変わらず、面をまたいで続き、5の倍数で big', () => {
  const stage1 = { exits: TWO_EXITS, blocks: [...column(4), ['green', 0, 3, 1, 1]] };
  const g = handRun('normal', [stage1, { exits: TWO_EXITS, blocks: column(6) }, { exits: TWO_EXITS, blocks: column(4) }], { from: { items: { hammer: 2 } } });
  assert.deepEqual(plain(g.view.streak), { now: 0, best: 0, stage: 0 });

  const act = (action, want, now) => {
    const events = g.act(action);
    const label = JSON.stringify(action);
    assert.deepEqual(types(events), want, label);
    assert.equal(g.view.streak.now, now, `${label}：れんぞく`);
    return events;
  };
  const refused = (action, now) => {
    const events = g.act(action);
    assert.equal(events[0].type, 'rejected', JSON.stringify(action));
    assert.equal(g.view.streak.now, now);
    return events[0].reason;
  };
  const OUT = ['blockMoved', 'blockOut', 'movesChanged'];
  const CLEAR = ['stageCleared', 'reelSpun'];

  let ev = act(MOVE(0, 1, 0), OUT, 1);
  assert.deepEqual([ev[1].n, ev[1].big], [1, false]);
  assert.equal(refused(MOVE(4, 0, 3), 1), 'samePlace'); // 元のマスに戻した引き
  act(MOVE(4, 0, 4), ['blockMoved', 'movesChanged'], 0); // れんぞく1で途切れる：知らせは出さない
  act(MOVE(1, 2, 0), OUT, 1);
  act(MOVE(2, 1, 0), OUT, 2);
  ev = act(MOVE(4, 0, 3), ['blockMoved', 'streakBroken', 'movesChanged'], 0);
  assert.equal(ev[1].count, 2);
  act(MOVE(3, 2, 0), OUT, 1);
  // 断られる操作では変わらない
  assert.equal(refused(MOVE(4, 5, 0), 1), 'unreachable');
  assert.equal(refused(ITEM('hammer', 4, 5), 1), 'noTarget');
  assert.equal(refused(ITEM('rocket', 0, 3, 'row'), 1), 'noItem');
  assert.equal(refused({ type: 'tap', id: 4 }, 1), 'phase'); // 通常はタップで出さない
  assert.equal(refused({ type: 'next' }, 1), 'phase');
  assert.equal(g.view.moves.used, 6, '出さずに置いた手も1手。断られた操作は0手');
  // アイテムで壊しても、れんぞくは変わらない。手数も動かない
  const left = g.view.moves.left;
  ev = act(ITEM('hammer', 0, 3), ['itemUsed', 'blockBroken', ...CLEAR], 1);
  assert.equal(ev[1].last, true);
  assert.deepEqual([g.view.moves.used, g.view.moves.left], [6, left]);
  assert.deepEqual([g.view.clear.bestStreak, g.view.clear.stageStreak], [2, 2]);

  // 次の面に続く。面のれんぞくは0から
  act({ type: 'next' }, ['stageStarted'], 1);
  assert.equal(g.view.streak.stage, 0);
  const big = [];
  const stage2 = [[0, 1], [1, 2], [2, 1], [3, 2], [4, 1], [5, 2]];
  stage2.forEach(([id, x], i) => {
    const n = i + 2;
    const want = [...OUT, ...(n % 5 === 0 ? ['movesChanged'] : []), ...(i === 5 ? CLEAR : [])];
    const events = act(MOVE(id, x, 0), want, n);
    assert.equal(events[1].n, n);
    if (events[1].big) big.push(n);
  });
  assert.equal(g.view.streak.stage, 7);
  act({ type: 'next' }, ['stageStarted'], 7);
  stage2.slice(0, 4).forEach(([id, x], i) => {
    const n = i + 8;
    const events = act(MOVE(id, x, 0), [...OUT, ...(n % 5 === 0 ? ['movesChanged'] : []), ...(i === 3 ? CLEAR : [])], n);
    if (events[1].big) big.push(n);
  });
  for (let stage = 4; stage <= 8; stage += 1) {
    g.act({ type: 'next' });
    assert.equal(g.view.stage, stage);
    g.clearColumn();
  }
  // 最後の面も、まず「面の終わり」。閉じると回が終わる
  const end = g.act({ type: 'next' });
  assert.deepEqual(types(end), ['runEnded']);
  assert.deepEqual([end[0].cleared, end[0].stage, end[0].reason], [true, 8, 'allClear']);
  assert.deepEqual(big, [5, 10], '5の倍数だけが big');
  const v = g.view;
  assert.deepEqual([v.streak.now, v.streak.best], [16, 16]);
  assert.deepEqual(
    [v.phase, v.result.cleared, v.result.stage, v.result.stages, v.result.blocksLeft, v.result.bestStreak, v.result.movesUsed],
    ['result', true, 8, 8, 0, 16, 21],
  );
});

test('3節・6節：ドパモードはタップで続く。出られないタップでは変わらず、引いて置き直すと0。手数はない', () => {
  const exits = [['red', 'top', 1, 2], ['blue', 'right', 2, 2]];
  // 3=(0,5) は青(1,5) と青(0,4) に囲まれて動けない
  const blocks = [['red', 1, 0, 1, 1], ['red', 1, 1, 1, 1], ['blue', 0, 4, 1, 1], ['red', 0, 5, 1, 1], ['blue', 1, 5, 1, 1], ['blue', 4, 5, 1, 1]];
  const g = handRun('dopa', [{ exits, blocks }]);
  const tap = (id) => g.act({ type: 'tap', id });
  assert.deepEqual(types(tap(0)), ['blockMoved', 'blockOut']);
  assert.ok(g.view.board.blocks.some((k) => k.id === 1), 'くっついた同じ色は残る');
  assert.deepEqual(types(tap(1)), ['blockMoved', 'blockOut']);
  assert.deepEqual(types(tap(3)), ['tapBlocked']);
  assert.equal(g.view.streak.now, 2);
  assert.equal(tap(2)[1].n, 3);
  const events = g.act(MOVE(5, 4, 4));
  assert.deepEqual(types(events), ['blockMoved', 'streakBroken']);
  assert.equal(events[1].count, 3);
  assert.deepEqual([g.view.streak.now, g.view.streak.best], [0, 3]);
  assert.deepEqual([g.view.moves.left, g.view.canUndo], [null, false]);
  assert.equal(why(g.act({ type: 'undo' })), 'phase', 'ドパモードに取り消しはない');
});

test('6節：ドパモードは5面とも 5×6・3色。アイテムは3つとも何回使っても減らない。言葉はひらがなとカタカナだけ', () => {
  for (let stage = 1; stage <= 5; stage += 1) {
    const v = E.view(E.create({ seed: 1, mode: 'dopa', from: { stage } }));
    assert.deepEqual([v.board.w, v.board.h, v.board.exits.length, v.stages], [5, 6, 3, 5]);
    assert.equal(v.moves.left, null, '手数を数えない');
    for (const text of [v.modeLabel, ...v.items.map((i) => i.label)]) assert.match(text, /^[ぁ-んァ-ヶー]+$/, text);
  }
  let s = E.create({ seed: 1, mode: 'dopa' });
  for (let i = 0; i < 300 && E.view(s).phase !== 'result'; i += 1) {
    if (E.view(s).phase === 'clear') {
      s = E.apply(s, { type: 'next' }).state;
      continue;
    }
    const [k] = E.view(s).board.blocks;
    const r = E.apply(s, ITEM(['hammer', 'bomb', 'rocket'][i % 3], k.x, k.y, i % 2 ? 'row' : 'col'));
    assert.equal(r.events[0].type, 'itemUsed', `${i}回め`);
    assert.ok(!r.events.some((e) => e.type === 'movesChanged'), 'ドパモードは手数を知らせない');
    s = r.state;
    assert.ok(E.view(s).items.every((it) => it.infinite && it.left === null));
  }
  assert.deepEqual([E.view(s).phase, E.view(s).result.cleared, E.view(s).result.stage], ['result', true, 5]);
});

test('7節：通常の始めのアイテムはハンマー1つ。数に限りがあり、手数が残っているときに使っても手数は増えない', () => {
  const s = E.create({ seed: 1, mode: 'normal' });
  assert.deepEqual(plain(E.view(s).items).map((i) => [i.key, i.left, i.infinite]), [['hammer', 1, false], ['bomb', 0, false], ['rocket', 0, false]]);
  const v = E.view(s);
  const covered = (x, y) => v.board.blocks.some((k) => x >= k.x && x < k.x + k.w && y >= k.y && y < k.y + k.h);
  let empty = null;
  for (let y = 0; y < v.board.h && !empty; y += 1) for (let x = 0; x < v.board.w && !empty; x += 1) if (!covered(x, y)) empty = { x, y };
  const none = E.apply(s, { type: 'item', item: 'hammer', ...empty });
  assert.deepEqual([types(plain(none.events)), none.state === s], [['rejected'], true]);
  const [k] = v.board.blocks;
  const r = E.apply(s, ITEM('hammer', k.x, k.y));
  assert.equal(r.events[0].type, 'itemUsed');
  assert.deepEqual([E.view(r.state).moves.used, E.view(r.state).moves.left, E.view(r.state).items[0].left], [0, v.moves.left, 0]);
  const [next] = E.view(r.state).board.blocks;
  const again = E.apply(r.state, ITEM('hammer', next.x, next.y));
  assert.equal(why(plain(again.events)), 'noItem');
});

// ---- 回の作り方（6節の表・持ち手数） ----
const FACES = [[5, 6, 3, 1, 1], [5, 6, 4, 2, 2], [6, 7, 3, 3, 3], [6, 7, 4, 4, 4], [5, 6, 3, 0, 0], [6, 7, 4, 3, 3], [6, 7, 4, 4, 4], [6, 8, 4, 4, 5]];

test('6節の表：どの回も、8面の盤が表の大きさ・色の数・下ごしらえのとおりで、同じ盤が2度出ない。持ち手数は最短手数の合計×企画書の倍率の切り上げ（300回）', () => {
  const data = new Map([...boards.normal, ...boards.dopa].map((d) => [d.id, d]));
  const seen = new Set();
  for (let seed = 0; seed < 300; seed += 1) {
    const s = E.create({ seed, mode: 'normal' });
    const ids = Array.from(s.boards, (b) => b.id);
    assert.equal(new Set(ids).size, 8, `seed ${seed}：同じ盤が2度`);
    let par = 0;
    ids.forEach((id, i) => {
      const d = data.get(id);
      const [w, h, colors, lo, hi] = FACES[i];
      assert.deepEqual([d.w, d.h, d.exits.length], [w, h, colors], `seed ${seed} 面${i + 1} ${id}`);
      assert.ok(d.setups >= lo && d.setups <= hi, `seed ${seed} 面${i + 1} ${id}：下ごしらえ ${d.setups}`);
      par += d.par;
      seen.add(id);
    });
    assert.equal(E.view(s).moves.left, startMovesOf(par), `seed ${seed}：par の合計 ${par} × ${RATE.text}`);
    const d = E.create({ seed, mode: 'dopa' });
    assert.equal(new Set(Array.from(d.boards, (b) => b.id)).size, 5, `seed ${seed} dopa`);
  }
  assert.ok(seen.size > 190, `出てくる盤が少ない ${seen.size}`);
});

test(`6節「持ち手数」：最短手数の合計 × ${RATE.text} の切り上げ（割り切れる合計と、割り切れない合計）`, () => {
  assert.equal(Dopa.config.runs.normal.movesRate, RATE.num / RATE.den, '企画書の倍率と config が違う');
  // 40・50 は 1.1 倍で割り切れる（小数のまま掛けて切り上げると1手増える）。41・45 は割り切れない
  for (const total of [40, 41, 45, 50]) {
    const list = Array.from({ length: 8 }, (_, i) => ({ ...ONE, par: i === 7 ? total - 35 : 5 }));
    assert.equal(handRun('normal', list).view.moves.left, startMovesOf(total), `合計 ${total}`);
  }
});

test('6節：同じシードなら同じ回。盤を左右に反転したり色を入れ替えたりしても、ブロックの数・大きさは同じ', () => {
  for (let seed = 0; seed < 50; seed += 1) {
    const a = E.create({ seed, mode: 'normal' });
    const b = E.create({ seed, mode: 'normal' });
    assert.deepEqual(plain(a), plain(b));
    const d = boards.normal.find((x) => x.id === a.boards[0].id);
    const sizes = (list) => list.map(([y, w, h]) => `${y},${w},${h}`).sort();
    assert.deepEqual(sizes(plain(E.view(a).board.blocks).map((k) => [k.y, k.w, k.h])), sizes(plain(d.blocks).map(([, , y, w, h]) => [y, w, h])));
  }
});

test('6節：れんぞくが5の倍数になるたびに持ち手数が1つ戻る。置き直しても1手。断られた操作は0手', () => {
  const g = handRun('normal', [{ exits: TWO_EXITS, blocks: [...column(11), ['green', 0, 3, 1, 1]] }], { from: { movesLeft: 30, items: {} } });
  let want = 30;
  for (let i = 0; i < 11; i += 1) {
    const events = g.out(i);
    want -= 1;
    const moved = [['move', -1, want]];
    if ((i + 1) % 5 === 0) {
      want += 1;
      moved.push(['streak', 1, want]);
    }
    assert.deepEqual(movesOf(events), moved, `${i + 1}個め`);
    assert.equal(g.view.moves.left, want);
  }
  assert.deepEqual([g.view.moves.left, g.view.moves.used], [21, 11]);
  assert.equal(why(g.act(MOVE(11, 0, 3))), 'samePlace');
  assert.equal(g.view.moves.left, 21);
});

test('6節：5個めを最後の1手で出すと、戻った1手が残り、止まらない', () => {
  const g = handRun('normal', [{ exits: TWO_EXITS, blocks: column(6) }], { from: { movesLeft: 5 } });
  for (let i = 0; i < 5; i += 1) g.out(i);
  assert.deepEqual([g.view.moves.left, g.view.phase], [1, 'play']);
});

test('6節：次の面に入るとき、持ち手数が3より少なければ3にする（足したときだけ知らせる）', () => {
  for (const [end, want] of [[0, 3], [1, 3], [2, 3], [3, 3], [4, 4], [7, 7]]) {
    // 4個の列を4手で出し切る
    const g = handRun('normal', [{ exits: TWO_EXITS, blocks: column(4) }], { from: { movesLeft: end + 4 } });
    g.clearColumn();
    assert.deepEqual([g.view.phase, g.view.moves.left], ['clear', end], `残り ${end}`);
    const events = g.act({ type: 'next' });
    assert.deepEqual(movesOf(events), end < 3 ? [['refill', 3 - end, 3]] : [], `残り ${end}`);
    assert.equal(g.view.moves.left, want, `残り ${end}`);
  }
});

const STUCK_BOARD = { exits: TWO_EXITS, blocks: [['red', 1, 3, 1, 1], ['red', 2, 4, 1, 1], ['green', 0, 0, 1, 1], ['green', 4, 2, 1, 2]] };
const stuckGame = (items = { hammer: 1, bomb: 1, rocket: 1 }) => {
  const g = handRun('normal', [STUCK_BOARD], { from: { movesLeft: 1, items } });
  const events = g.act(MOVE(2, 0, 1));
  assert.equal(g.view.phase, 'stuck');
  assert.equal(events[events.length - 1].type, 'stuck');
  return { g, events };
};

test('6節：持ち手数0でブロックが残ると止まる。できるのはアイテム・1手もどす・おわるの3つだけ。勝手に終わらない', () => {
  const { g } = stuckGame();
  assert.deepEqual([g.view.moves.left, g.view.canUndo, g.view.result], [0, true, null]);
  assert.deepEqual(
    plain(g.D.engine.actions(g.state)).map((a) => a.type + (a.item ? `:${a.item}` : '')).sort(),
    ['giveUp', 'item:bomb', 'item:hammer', 'item:rocket', 'undo'],
  );
  assert.equal(why(g.act(MOVE(0, 1, 0))), 'phase', '引けない');
  assert.equal(why(g.act({ type: 'next' })), 'phase');
  assert.ok(g.view.items.every((i) => i.addMoves === 3), 'アイテムに ＋3');
  const none = stuckGame({}).g;
  assert.deepEqual(plain(none.D.engine.actions(none.state)).map((a) => a.type).sort(), ['giveUp', 'undo'], 'アイテムがなくても選べることがある');
});

test('6節：持ち手数0で使ったアイテムは、持ち手数を3つ足して続きを指せる（3つのどれでも。全部壊し切っても足す。外したら足さない）', () => {
  for (const [name, action] of [['hammer', ITEM('hammer', 1, 3)], ['bomb', ITEM('bomb', 1, 3)], ['rocket', ITEM('rocket', 0, 4, 'row')]]) {
    const { g } = stuckGame();
    const events = g.act(action);
    assert.equal(events[0].type, 'itemUsed', name);
    assert.deepEqual(movesOf(events), [['item', 3, 3]], name);
    assert.deepEqual([g.view.phase, g.view.moves.left, g.view.moves.used, g.view.canUndo], ['play', 3, 1, false], name);
    assert.equal(g.view.items.find((i) => i.key === name).left, 0, name);
  }
  const miss = stuckGame().g;
  assert.equal(why(miss.act(ITEM('hammer', 4, 5))), 'noTarget');
  assert.deepEqual([miss.view.phase, miss.view.moves.left, miss.view.items[0].left], ['stuck', 0, 1]);

  // 残り1個を壊して消し切る
  const last = handRun('normal', [{ exits: TWO_EXITS, blocks: [['red', 3, 3, 1, 1]] }], { from: { movesLeft: 1, items: { hammer: 1 } } });
  last.act(MOVE(0, 3, 4));
  const events = last.act(ITEM('hammer', 3, 4));
  assert.deepEqual(movesOf(events), [['item', 3, 3]]);
  assert.equal(last.view.phase, 'clear');
  assert.deepEqual(movesOf(last.act({ type: 'next' })), [], '3手あるので足さない');
  assert.equal(last.view.moves.left, 3);
});

test('6節：止まった面で、続けて2つめのアイテムを使っても、もう止まっていないので増えない', () => {
  const { g } = stuckGame();
  g.act(ITEM('hammer', 1, 3));
  const events = g.act(ITEM('bomb', 4, 2));
  assert.deepEqual(movesOf(events), []);
  assert.equal(g.view.moves.left, 3);
});

test('6節：直前の1手は、手数ごと1回だけ取り消せる。盤・持ち手数・つかった手数・かけら・れんぞくが1手前と同じ', () => {
  const stage = { exits: TWO_EXITS, blocks: [...column(8), ['green', 0, 4, 1, 1]] };
  const g = handRun('normal', [stage], { from: { movesLeft: 20, items: { hammer: 1 } } });
  assert.deepEqual([g.view.canUndo, why(g.act({ type: 'undo' }))], [false, 'noUndo']);
  for (let i = 0; i < 4; i += 1) g.out(i);
  const check = (action, label) => {
    const before = snapshot(g.view);
    g.act(action);
    assert.equal(g.view.canUndo, true, label);
    const events = g.act({ type: 'undo' });
    assert.equal(events[0].type, 'undone', label);
    assert.deepEqual(snapshot(g.view), before, label);
    assert.deepEqual([g.view.canUndo, why(g.act({ type: 'undo' }))], [false, 'noUndo'], `${label}：続けて2手は戻せない`);
    g.act(action); // 同じ手を指し直す
  };
  check(MOVE(4, 1, 0), '5個め（手数が戻る手）');
  check(MOVE(8, 0, 3), '置き直し（れんぞくが途切れる手）');
  check(MOVE(5, 2, 0), '出す手');
  // 次の手を指せば、また使える。アイテムは取り消せない
  g.out(6);
  assert.equal(g.view.canUndo, true);
  g.act(ITEM('hammer', 0, 3));
  assert.deepEqual([g.view.canUndo, why(g.act({ type: 'undo' }))], [false, 'noUndo'], 'アイテムのあと');
  g.out(7);
  assert.equal(g.view.phase, 'clear');
  assert.equal(why(g.act({ type: 'undo' })), 'phase', '面が終わったあと');
  g.act({ type: 'next' });
  assert.deepEqual([g.view.canUndo, why(g.act({ type: 'undo' }))], [false, 'noUndo'], '次の面に入ったあと');
});

test('6節：持ち手数が0になった最後の1手も取り消せて、続きが指せる', () => {
  const { g } = stuckGame();
  g.act({ type: 'undo' });
  assert.deepEqual([g.view.phase, g.view.moves.left, g.view.moves.used], ['play', 1, 0]);
  assert.equal(g.view.board.blocks.find((b) => b.id === 2).y, 0);
  g.act(MOVE(3, 4, 0));
  assert.equal(g.view.phase, 'stuck');
});

// ---- かけら（7節） ----
const SHARD_BOARD = { exits: TWO_EXITS, blocks: [['red', 1, 0, 2, 2], ['green', 0, 2, 1, 3], ['green', 3, 0, 2, 1], ['red', 3, 3, 1, 2], ['green', 2, 5, 3, 1]] };

test('7節：消したブロックのマスの数がかけら（出ても壊しても同じ）。面の終わりに倍率が掛かり、3つの数え方が合う', () => {
  for (let seed = 0; seed < 40; seed += 1) {
    const g = handRun('normal', [SHARD_BOARD], { seed, from: { items: { hammer: 9, bomb: 9 } } });
    g.act(MOVE(0, 1, 0)); // 2×2 を出す：4
    assert.deepEqual(plain(g.view.shards), { stage: 4, run: 0 });
    g.act(MOVE(1, 0, 1)); // 置き直し：0
    g.act(ITEM('hammer', 0, 2)); // 1×3 を壊す：3
    assert.deepEqual(plain(g.view.shards), { stage: 7, run: 0 });
    g.act(ITEM('hammer', 3, 0)); // 2×1：2
    g.act(ITEM('hammer', 3, 3)); // 1×2：2
    const events = g.act(ITEM('hammer', 2, 5)); // 3×1：3
    const cleared = events.find((e) => e.type === 'stageCleared');
    const reel = events.find((e) => e.type === 'reelSpun');
    assert.equal(cleared.shards, 14);
    assert.ok([1, 2, 3, 5, 10].includes(reel.multiplier), `倍率 ${reel.multiplier}`);
    assert.equal(reel.shards, 14 * reel.multiplier);
    assert.equal(g.view.shards.run, reel.shards);
    assert.equal(g.view.clear.reel.shards, reel.shards);
    if (reel.item) assert.equal(reel.multiplier, 1, 'アイテムの目は ×1');
  }
});

test('7節：途中で終わっても、消した分のかけらは全部もらえる（終わった面の分は等倍）。runEnded と結果が同じ', () => {
  const two = { exits: TWO_EXITS, blocks: column(2) };
  for (const how of ['giveUp', 'stuck']) {
    for (let seed = 0; seed < 20; seed += 1) {
      const g = handRun('normal', [two, SHARD_BOARD], { seed, from: { movesLeft: 9 } });
      g.clearColumn();
      const first = g.view.clear.reel.shards;
      g.act({ type: 'next' });
      g.act(MOVE(0, 1, 0)); // 2面で4かけら
      if (how === 'stuck') for (let i = 0; g.view.phase === 'play'; i += 1) g.act(MOVE(1, 0, 1 - (i % 2)));
      const events = g.act({ type: 'giveUp' });
      assert.deepEqual(types(events), ['runEnded']);
      const want = first + 4;
      assert.deepEqual(
        [events[0].shards, g.view.result.shards, events[0].cleared, events[0].stage, events[0].reason],
        [want, want, false, 2, how === 'stuck' ? 'noMoves' : 'giveUp'],
        `${how} seed ${seed}`,
      );
      assert.deepEqual([g.view.result.cleared, g.view.result.blocksLeft, g.view.result.stage], [false, 4, 2]);
    }
  }
});

test('7節：ドパモードも途中で「おわる」でやめられ、かけらはもらえる', () => {
  const g = handRun('dopa', [SHARD_BOARD]);
  g.act({ type: 'tap', id: 0 });
  const events = g.act({ type: 'giveUp' });
  assert.deepEqual([events[0].type, events[0].shards, g.view.result.shards, g.view.result.cleared], ['runEnded', 4, 4, false]);
});

// ---- ドパリール（5節） ----
const REEL = { // [9個以下, 10〜19個, 20個以上] の %
  x1: [50, 35, 15], x2: [30, 33, 35], x3: [10, 15, 23], x5: [3, 6, 12], x10: [1, 2, 5], item: [6, 9, 10],
};
const MULTI = { x1: 1, x2: 2, x3: 3, x5: 5, x10: 10, item: 1 };
// 2列×縦長の列の盤。n 個を上から順に出すと、その面のれんぞくは n（engine は盤の形の条件を確かめない）
const tower = (n) => ({ w: 2, h: 12, exits: [['red', 'top', 0, 2]], blocks: Array.from({ length: n }, (_, i) => ['red', i % 2, Math.floor(i / 2), 1, 1]) });

// 最後の1個を出す直前の形から、乱数を続けて引かせて 20,000回まわす
function spin(g, last, runs = 20000) {
  const tally = {};
  const kinds = {};
  let rng = g.state.rng;
  for (let i = 0; i < runs; i += 1) {
    const r = g.D.engine.apply(Object.assign({}, g.state, { rng }), last);
    const reel = r.events[r.events.length - 1];
    assert.equal(reel.type, 'reelSpun');
    assert.equal(reel.multiplier, MULTI[reel.symbol], reel.symbol);
    tally[reel.symbol] = (tally[reel.symbol] || 0) + 1;
    if (reel.symbol === 'item') kinds[reel.item] = (kinds[reel.item] || 0) + 1;
    else assert.equal(reel.item, null);
    if (reel.item) assert.equal(g.D.engine.view(r.state).items.find((k) => k.key === reel.item).left, g.view.items.find((k) => k.key === reel.item).left + 1);
    rng = r.state.rng;
  }
  return { tally, kinds, runs };
}

function assertTable({ tally, runs }, want, label) {
  for (const [symbol, pct] of Object.entries(want)) {
    const got = (100 * (tally[symbol] || 0)) / runs;
    assert.ok(Math.abs(got - pct) <= 1, `${label} ${symbol}：${got.toFixed(2)}%（表は ${pct}%）`);
  }
}
const column5 = (band) => Object.fromEntries(Object.entries(REEL).map(([k, v]) => [k, v[band]]));

// 高さ12の盤は、下から順に (x, 0) へ引けないので、上の段から順に出して、最後の1個だけ残す
function ready(n, from = {}) {
  const g = handRun('normal', [tower(n)], { from: { movesLeft: 99, items: {}, ...from } });
  for (let i = 0; i < n - 1; i += 1) g.out(i);
  return { g, last: MOVE(n - 1, (n - 1) % 2, 0) };
}

test('5節：確率は、その面のれんぞくの最高が 9個以下・10〜19個・20個以上で、表のとおり（境目の 9・10・19・20、各2万回）', () => {
  for (const [n, band] of [[9, 0], [10, 1], [19, 1], [20, 2]]) {
    const { g, last } = ready(n);
    const got = spin(g, last);
    assertTable(got, column5(band), `れんぞく${n}`);
    for (const key of ['hammer', 'bomb', 'rocket']) {
      const share = (got.kinds[key] || 0) / got.tally.item;
      assert.ok(Math.abs(share - 1 / 3) <= 0.04, `れんぞく${n}：アイテムの ${key} が ${(100 * share).toFixed(1)}%`);
    }
  }
});

test('5節：最高のれんぞくは、前の面から続いた分も入れる（9個の次の面の1個めで10）。前の面の最高は持ち越さない', () => {
  const carried = handRun('normal', [tower(9), ONE], { from: { movesLeft: 99, items: {} } });
  carried.clearColumn();
  carried.act({ type: 'next' });
  assertTable(spin(carried, MOVE(0, 1, 0)), column5(1), '9＋1＝10');

  const reset = handRun('normal', [tower(12), { exits: TWO_EXITS, blocks: [['red', 1, 0, 1, 1], ['green', 0, 3, 1, 1]] }], { from: { movesLeft: 99, items: {} } });
  reset.clearColumn();
  reset.act({ type: 'next' });
  reset.act(MOVE(1, 0, 4)); // 置き直して0に
  assert.equal(reset.view.streak.best, 12);
  reset.act(MOVE(1, 2, 5)); // 緑を下の出口へ（れんぞく1）
  assertTable(spin(reset, MOVE(0, 1, 0)), column5(0), '前の面の12は数えない');
});

test('5節：通常で3つ持っているときと、ドパモードでは、アイテムの目は×3になる（3つを超えない）', () => {
  const full = ready(9, { items: { hammer: 1, bomb: 1, rocket: 1 } });
  const got = spin(full.g, full.last);
  assert.equal(got.tally.item, undefined);
  assertTable(got, { x1: 50, x2: 30, x3: 16, x5: 3, x10: 1 }, '3つ持っている');

  const two = ready(9, { items: { hammer: 2 } });
  assert.ok(spin(two.g, two.last, 2000).tally.item > 0, '2つなら当たる');

  const dopa = handRun('dopa', [tower(20)]);
  for (let i = 0; i < 19; i += 1) dopa.act({ type: 'tap', id: i });
  const tally = {};
  let rng = dopa.state.rng;
  for (let i = 0; i < 20000; i += 1) {
    const r = dopa.D.engine.apply(Object.assign({}, dopa.state, { rng }), { type: 'tap', id: 19 });
    const reel = r.events[r.events.length - 1];
    assert.equal(reel.item, null);
    tally[reel.symbol] = (tally[reel.symbol] || 0) + 1;
    rng = r.state.rng;
  }
  assert.equal(tally.item, undefined);
  assertTable({ tally, runs: 20000 }, { x1: 15, x2: 35, x3: 33, x5: 12, x10: 5 }, 'ドパモード 20個');
});

test('途中の state を JSON にして戻しても、続きが同じになる（乱数・取り消しの控えも）', () => {
  const rng = Dopa.rng.create('spec-json');
  let compared = 0;
  for (let seed = 0; seed < 30; seed += 1) {
    let a = E.create({ seed, mode: 'normal', from: { movesLeft: 40, items: { hammer: 30, bomb: 30, rocket: 30 } } });
    let b = a;
    for (let i = 0; i < 80 && E.view(a).phase !== 'result'; i += 1) {
      b = JSON.parse(JSON.stringify(b));
      const v = E.view(a);
      const k = v.board.blocks.length ? rng.pick(v.board.blocks) : null;
      let action;
      if (v.phase === 'clear') action = { type: 'next' };
      else if (rng.int(4) === 0) action = { type: 'undo' };
      else if (rng.int(3) === 0) action = ITEM(rng.pick(['hammer', 'bomb', 'rocket']), k.x, k.y, rng.pick(['row', 'col']));
      else {
        const to = rng.pick(B.reach(v.board, k.id));
        action = MOVE(k.id, to.x, to.y);
      }
      const ra = E.apply(a, action);
      const rb = E.apply(b, action);
      assert.deepEqual(plain(rb.events), plain(ra.events), `seed ${seed} ${i}手め`);
      assert.deepEqual(plain(E.view(rb.state)), plain(E.view(ra.state)), `seed ${seed} ${i}手め`);
      a = ra.state;
      b = rb.state;
      compared += 1;
    }
  }
  assert.ok(compared > 1500, String(compared));
});

// ==========================================================================
// 7節「かけらと模型」「保存」
// ==========================================================================
// 表の順に [模型, 要るかけら]。ここまでの合計は 300・700・1200・1800・2500・3300
const MODELS = [['いえ', 300], ['きょうりゅう', 400], ['ロケット', 500], ['おしろ', 600], ['くじら', 700], ['ロボット', 800]];
const P = Dopa.progress;
const S = Dopa.save;
const newProgress = (shards = 0, records = {}) => ({ shards, records: { clears: 0, bestStage: 0, bestStreak: 0, ...records } });
const haveOf = (shards) => Array.from(P.view(newProgress(shards)).models, (m) => m.have);
// 途中でおわった回。かけらの合計だけを直に決める（回の中の数え方は、上の「かけら」のテストが見る）
function endedRun(shards, { mode = 'normal' } = {}) {
  const g = handRun(mode, [SHARD_BOARD]);
  g.act({ type: 'giveUp' });
  return { ...plain(g.state), shards: { stage: 0, run: shards } };
}

test('7節「かけらと模型」：模型は表の順に6つ。かけらは、作りかけの1つに入り、いっぱいになると余りは次へ', () => {
  const v = plain(P.view(newProgress(0)));
  assert.deepEqual(v.models.map((m) => [m.label, m.need]), MODELS);
  for (const [shards, want] of [
    [0, [0, 0, 0, 0, 0, 0]], [299, [299, 0, 0, 0, 0, 0]], [300, [300, 0, 0, 0, 0, 0]], [301, [300, 1, 0, 0, 0, 0]],
    [700, [300, 400, 0, 0, 0, 0]], [3299, [300, 400, 500, 600, 700, 799]], [3300, [300, 400, 500, 600, 700, 800]], [99999, [300, 400, 500, 600, 700, 800]],
  ]) assert.deepEqual(haveOf(shards), want, `合計 ${shards}`);
});

test('7節：ちょうどいっぱいになる回、1回で2つ完成する回、全部できたあとの回（合計は数え続ける）', () => {
  const add = (from, gain) => plain(P.addRun(newProgress(from), endedRun(gain)));
  const exact = add(296, 4);
  assert.equal(exact.progress.shards, 300);
  assert.deepEqual(exact.steps.map((x) => [x.model, x.from, x.to, x.done]), [['house', 296, 300, true]]);
  const two = add(290, 420);
  assert.equal(two.progress.shards, 710);
  assert.deepEqual(two.steps.map((x) => [x.model, x.from, x.to, x.done]), [['house', 290, 300, true], ['dinosaur', 0, 400, true], ['rocket', 0, 10, false]]);
  const after = add(3300, 77);
  assert.deepEqual([after.gained, after.progress.shards, after.steps], [77, 3377, []]);
});

test('7節：通常の始めのアイテムは、きょうりゅうでバクダン、おしろでロケットが選べて、ロボットで2つ（同じものを2つでもよい）', () => {
  const at = (shards) => plain(P.startItems(newProgress(shards)));
  assert.deepEqual(at(699), { count: 1, choices: ['hammer'] }, 'きょうりゅうの前');
  assert.deepEqual(at(700), { count: 1, choices: ['hammer', 'bomb'] });
  assert.deepEqual(at(1800), { count: 1, choices: ['hammer', 'bomb', 'rocket'] });
  assert.equal(at(3299).count, 1, 'ロボットの前');
  assert.equal(at(3300).count, 2);
  const items = (shards, startItems) => Array.from(E.view(E.create({ seed: 1, mode: 'normal', progress: newProgress(shards), startItems })).items, (i) => i.left);
  assert.deepEqual(items(3300, ['bomb', 'bomb']), [0, 2, 0]);
  assert.deepEqual(items(1800, ['rocket']), [0, 0, 1]);
  assert.deepEqual(items(0, ['rocket']), [1, 0, 0], '選べないものは、決まりのハンマー1つ');
  assert.deepEqual(items(3300, undefined), [1, 0, 0]);
});

test('7節：記録は通常の回だけ。クリア回数・最高の面・最高のれんぞく。かけらは、途中で終わった回もドパモードの回も入る', () => {
  const g = handRun('normal', [{ exits: TWO_EXITS, blocks: column(6) }]);
  g.clearColumn();
  g.act({ type: 'next' });
  g.act({ type: 'giveUp' });
  const stopped = plain(P.addRun(newProgress(10), g.state).progress);
  assert.deepEqual(stopped, newProgress(10 + g.view.result.shards, { bestStage: 2, bestStreak: 6 }));
  const full = handRun('normal', []);
  for (let stage = 1; stage <= 8; stage += 1) {
    full.clearColumn();
    full.act({ type: 'next' });
  }
  assert.deepEqual(plain(P.addRun(stopped, full.state).progress.records), { clears: 1, bestStage: 8, bestStreak: 8 });
  // ドパモードは、記録がまだ0でも、5面を消し切っても、記録を変えない（かけらだけ入る）
  const dopa = handRun('dopa', []);
  for (let stage = 1; stage <= 5; stage += 1) {
    dopa.clearColumn();
    dopa.act({ type: 'next' });
  }
  assert.equal(dopa.view.result.cleared, true);
  for (const before of [newProgress(0), stopped]) {
    const r = plain(P.addRun(before, dopa.state));
    assert.deepEqual([r.progress.records, r.progress.shards], [before.records, before.shards + dopa.view.result.shards]);
  }
});

test('7節「保存」：キーは dopablock.v1。残すのは、かけら・記録（模型はかけらから計算）・音の設定・途中の回だけ', () => {
  assert.equal(Dopa.config.storage.key, 'dopablock.v1');
  const run = E.create({ seed: 3, mode: 'normal' });
  const data = { format: 1, progress: newProgress(1234, { clears: 2, bestStage: 8, bestStreak: 41 }), sound: false, run, extra: '残さないもの' };
  const saved = JSON.parse(S.serialize(data));
  assert.deepEqual(Object.keys(saved).sort(), ['format', 'progress', 'run', 'sound']);
  assert.deepEqual(Object.keys(saved.progress).sort(), ['records', 'shards']);
  const back = plain(S.parse(S.serialize(data)));
  assert.equal(back.broken, false);
  assert.deepEqual(back.data, { format: 1, progress: plain(data.progress), sound: false, run: plain(run) });
});

test('7節「続きから」：途中で保存して読み直しても、そのあとの出来事と結果が同じ（かけら・手数・リール・模型）', () => {
  const rng = Dopa.rng.create('spec-save');
  let reloads = 0;
  for (let seed = 0; seed < 12; seed += 1) {
    const mode = seed % 3 ? 'normal' : 'dopa';
    let a = E.create({ seed, mode, from: mode === 'normal' ? { movesLeft: 60, items: { hammer: 30, bomb: 30, rocket: 30 } } : undefined });
    let b = a;
    for (let i = 0; i < 200 && a.phase !== 'result'; i += 1) {
      const v = E.view(a);
      const k = v.board.blocks.length ? rng.pick(v.board.blocks) : null;
      const exits = k && Array.from(B.reach(v.board, k.id)).find((p) => p.exit);
      const action = v.phase === 'clear' ? { type: 'next' }
        : v.phase === 'stuck' || rng.int(5) === 0 ? ITEM(rng.pick(['hammer', 'bomb', 'rocket']), k.x, k.y, rng.pick(['row', 'col']))
        : exits ? MOVE(k.id, exits.x, exits.y)
        : ((to) => MOVE(k.id, to.x, to.y))(rng.pick(B.reach(v.board, k.id)));
      if (rng.int(4) === 0) {
        const read = S.parse(S.serialize({ format: 1, progress: newProgress(), sound: true, run: b }));
        assert.equal(read.broken, false);
        assert.ok(read.data.run, `seed ${seed} ${i}手め：途中の回が捨てられた（${v.phase}）`);
        b = read.data.run;
        reloads += 1;
      }
      const ra = E.apply(a, action);
      const rb = E.apply(b, action);
      assert.deepEqual(plain(rb.events), plain(ra.events), `seed ${seed} ${i}手め`);
      a = ra.state;
      b = rb.state;
    }
    assert.deepEqual(plain(E.view(b)), plain(E.view(a)), `seed ${seed}`);
  }
  assert.ok(reloads > 200, String(reloads));
});

test('7節：壊れた保存でも例外が出ない。読めた途中の回は、そのまま遊べる形（どこで切れても、1文字化けても）', () => {
  let state = E.create({ seed: 5, mode: 'normal', from: { movesLeft: 30, items: { hammer: 2 } } });
  for (const id of state.board.blocks.map((b) => b.id)) state = E.apply(state, { type: 'move', id, to: Array.from(B.reach(E.view(state).board, id)).find((p) => p.exit) || { x: 0, y: 0 } }).state;
  const good = S.serialize({ format: 1, progress: newProgress(500), sound: true, run: state });
  assert.ok(S.parse(good).data.run);
  const texts = [];
  for (let n = 0; n < good.length; n += 7) texts.push(good.slice(0, n));
  const rng = Dopa.rng.create('spec-broken');
  const chars = ['0', '9', '-', '"', '{', '}', '[', ']', ',', ':', 'x', 'n'];
  for (let i = 0; i < 1500; i += 1) {
    const at = rng.int(good.length);
    texts.push(good.slice(0, at) + rng.pick(chars) + good.slice(at + 1));
  }
  texts.push('['.repeat(100000), '{"format":1,"progress":{"shards":1},"run":{"mode":"__proto__"}}');
  let played = 0;
  for (const text of texts) {
    const read = S.parse(text);
    assert.ok(Number.isSafeInteger(read.data.progress.shards) && read.data.progress.shards >= 0);
    let now = read.data.run;
    if (!now) continue;
    for (let i = 0; i < 6 && now.phase !== 'result'; i += 1) {
      const actions = E.actions(now);
      const action = plain(rng.pick(actions));
      const v = E.view(now);
      const k = v.board.blocks.length ? rng.pick(v.board.blocks) : null;
      if (action.type === 'move') Object.assign(action, { id: k.id, to: rng.pick(B.reach(v.board, k.id)) });
      if (action.type === 'tap') action.id = k.id;
      if (action.type === 'item') Object.assign(action, { x: k.x, y: k.y, dir: 'row' });
      now = E.apply(now, action).state;
    }
    E.view(now);
    played += 1;
  }
  assert.ok(played > 20, `読めた回 ${played}`);
});

test('H-013：見本の盤の名前を書きまちがえたら、黙って別の盤にしないで例外にする', () => {
  assert.throws(() => E.create({ mode: 'normal', from: { boards: [null, null, 'n06'] } }), /n06/);
  assert.throws(() => E.create({ mode: 'normal', from: { boards: ['d006'] } }), /d006/, 'ほかのモードの盤');
  assert.equal(E.create({ mode: 'normal', from: { boards: [null, null, 'n006'] } }).boards[2].id, 'n006');
});
