'use strict';
// 企画書から書いたテスト（持ち主：qa）。
//
// 期待値は `docs/game-design.md` の3〜7節の文章だけから決める（盤を手で組み、こうなるはず、を先に書く）。
// 数字は企画書の表から写すか、企画書を読んで使う（config.js から読まない。config と企画書が食い違ったら、ここが落ちて知らせる）。
// 呼び方（関数の名前・引数・イベントの形）は docs/api.md 2.5節・3節・4〜7節。
//
// 範囲は M2 の直し（面ごとの手数、取り消し、止まったときの選択、ロケット、連発・評価・スコア、かけら）と、M5 の10面の形
// （T-505。回は両方のモードとも10面、盤は面ごとに決まっている、面は一覧から選ぶ。docs/stage-plan.md）。
// 7節の後ろ半分（模型・記録・保存の形）はこのファイルの最後。
// 盤の規則は、材料の盤300（tests/helpers/pool.js。ゲームに入る20盤はその一部）の全部で確かめる。
// localStorage の読み書きは M3 で画面とつなぐので、ここでは見ない。

const test = require('./thread.js')(__filename); // 別のスレッドで走る（./thread.js）
const assert = require('node:assert/strict');
const { loadEngine, loadPoolEngine } = require('../helpers/engine.js');
const { loadMaterial } = require('./material.js');
const { keyOf, solve } = require('./solver.js');
const D = require('./design.js');

// 試遊のたびに変わりうる数（手数の倍率・評価の区切り・かけらの倍率・点・模型）は、./design.js が企画書の文と表から読む
const Dopa = loadPoolEngine(); // 盤は材料の300。島の割り当ては、ゲームと同じ
const B = Dopa.board;
const E = Dopa.engine;
const boards = structuredClone(Dopa.boards);
const shipped = structuredClone(loadEngine().boards); // ゲームに入っている盤
const material = loadMaterial(); // 全部の材料の盤（tests/helpers/pool*.js。かべ・にじなどの材料も入る。D-082）
const deal = require('./deal.js')(Dopa);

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
  for (const [mode, stages] of [['normal', 10], ['dopa', 10]]) {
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

test('4節：材料の盤は通常200・ドパモード100（かべ・にじなどの仕掛けの盤の材料は別）。ゲームに入るのはステージごとに通常10・ドパモード10で、どれも材料の盤と同じで、ちょうど1つの面で使う（D-061・D-082）', () => {
  assert.deepEqual([boards.normal.length, boards.dopa.length], [200, 100]);
  const count = shipped.islands.length;
  assert.equal(count, loadEngine().config.islands.length);
  assert.deepEqual([shipped.normal.length, shipped.dopa.length], [10 * count, 10 * count]);
  assert.deepEqual([material.base.normal.length, material.base.dopa.length], [200, 100]);
  for (const mode of ['normal', 'dopa']) {
    assert.equal(new Set(material.all[mode].map((x) => x.id)).size, material.all[mode].length, `${mode}：材料の中で id が重なる（${material.files}）`);
    for (const island of shipped.islands) assert.equal(island[mode].length, 10, mode);
    const used = shipped.islands.flatMap((island) => island[mode]);
    assert.deepEqual(shipped[mode].map((d) => d.id).sort(), [...used].sort(), mode);
    assert.equal(new Set(used).size, 10 * count, `${mode}：2つの面で使う盤`);
    for (const d of shipped[mode]) {
      const from = material.all[mode].filter((x) => x.id === d.id);
      assert.deepEqual(from, [d], `${d.id}：材料の盤とちがう`);
    }
  }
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
const HAND_PAR = 20; // どの倍率でも、手で組んだ面の手数が足りる数

// list は面の順の盤（足りない面は ONE）。par は通常だけ（面の手数の元）。戻り値の D は手で組んだ盤を入れたエンジン
// （盤を足すので、ほかのテストの Dopa とは別に読み込む。id は回ごとに変え、前の回の盤は残す）
const HAND = loadEngine();
let games = 0;
function handRun(mode, list, { from = {}, seed = 1 } = {}) {
  const D = HAND;
  const count = 10; // 島の面の数
  games += 1;
  const made = Array.from({ length: count }, (_, i) => ({
    id: `hand-${games}-${i}`, w: 5, h: 6, setups: 0, par: mode === 'normal' ? HAND_PAR : null, ...(list[i] || ONE),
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
const snapshot = (v) => plain({
  board: v.board, moves: v.moves, streak: v.streak, combo: v.combo, score: v.score, shards: v.shards, items: v.items.map((i) => i.left), phase: v.phase,
});

test('3節「れんぞく」：出すたびに1増え、置き直すと0。断られた操作・元のマス・アイテムでは変わらず、面をまたいで続き、5の倍数で big。5節：連発は面の中だけ', () => {
  const stage1 = { exits: TWO_EXITS, blocks: [...column(4), ['green', 0, 3, 1, 1]] };
  const g = handRun('normal', [stage1, { exits: TWO_EXITS, blocks: column(6) }, { exits: TWO_EXITS, blocks: column(4) }], { from: { items: { hammer: 2 } } });
  assert.deepEqual(plain(g.view.streak), { now: 0, best: 0 });
  assert.deepEqual(plain(g.view.combo), { now: 0, best: 0, outs: 0 });

  const act = (action, want, now, combo) => {
    const events = g.act(action);
    const label = JSON.stringify(action);
    assert.deepEqual(types(events), want, label);
    assert.equal(g.view.streak.now, now, `${label}：れんぞく`);
    assert.deepEqual(Object.values(plain(g.view.combo)), combo, `${label}：連発 [now, best, outs]`);
    return events;
  };
  const refused = (action, now, combo) => {
    const events = g.act(action);
    assert.equal(events[0].type, 'rejected', JSON.stringify(action));
    assert.equal(g.view.streak.now, now);
    assert.deepEqual(Object.values(plain(g.view.combo)), combo);
    return events[0].reason;
  };
  const OUT = ['blockMoved', 'blockOut', 'movesChanged'];
  const CLEAR = ['stageCleared', 'stageRated'];

  let ev = act(MOVE(0, 1, 0), OUT, 1, [1, 1, 1]);
  assert.deepEqual([ev[1].n, ev[1].big, ev[1].combo], [1, false, 1]);
  assert.equal(refused(MOVE(4, 0, 3), 1, [1, 1, 1]), 'samePlace'); // 元のマスに戻した引き
  act(MOVE(4, 0, 4), ['blockMoved', 'movesChanged'], 0, [0, 1, 1]); // れんぞく1で途切れる：知らせは出さない
  act(MOVE(1, 2, 0), OUT, 1, [1, 1, 2]);
  act(MOVE(2, 1, 0), OUT, 2, [2, 2, 3]);
  ev = act(MOVE(4, 0, 3), ['blockMoved', 'streakBroken', 'movesChanged'], 0, [0, 2, 3]);
  assert.equal(ev[1].count, 2);
  act(MOVE(3, 2, 0), OUT, 1, [1, 2, 4]);
  // 断られる操作では変わらない
  assert.equal(refused(MOVE(4, 5, 0), 1, [1, 2, 4]), 'unreachable');
  assert.equal(refused(ITEM('hammer', 4, 5), 1, [1, 2, 4]), 'noTarget');
  assert.equal(refused(ITEM('rocket', 0, 3, 'row'), 1, [1, 2, 4]), 'noItem');
  assert.equal(refused({ type: 'tap', id: 4 }, 1, [1, 2, 4]), 'phase'); // 通常はタップで出さない
  assert.equal(refused({ type: 'next' }, 1, [1, 2, 4]), 'phase');
  assert.equal(g.view.moves.used, 6, '出さずに置いた手も1手。断られた操作は0手');
  // アイテムで壊しても、れんぞくも連発も変わらない（壊した数は出した数に入れない）。手数も動かない
  const left = g.view.moves.left;
  ev = act(ITEM('hammer', 0, 3), ['itemUsed', 'blockBroken', ...CLEAR], 1, [1, 2, 4]);
  assert.equal(ev[1].last, true);
  assert.deepEqual([g.view.moves.used, g.view.moves.left], [6, left]);
  assert.deepEqual([g.view.clear.bestStreak, g.view.clear.combo, g.view.clear.outs, g.view.clear.comboShare], [2, 2, 4, 0.5]);

  // れんぞくは次の面に続く。連発は面が変わると0から
  act({ type: 'next' }, ['stageStarted'], 1, [0, 0, 0]);
  const big = [];
  const stage2 = [[0, 1], [1, 2], [2, 1], [3, 2], [4, 1], [5, 2]];
  stage2.forEach(([id, x], i) => {
    const n = i + 2;
    const events = act(MOVE(id, x, 0), [...OUT, ...(i === 5 ? CLEAR : [])], n, [i + 1, i + 1, i + 1]);
    assert.equal(events[1].n, n);
    if (events[1].big) big.push(n);
  });
  assert.deepEqual([g.view.clear.combo, g.view.clear.outs], [6, 6], '面の中の連発は6（れんぞくは7）');
  act({ type: 'next' }, ['stageStarted'], 7, [0, 0, 0]);
  stage2.slice(0, 4).forEach(([id, x], i) => {
    const n = i + 8;
    const events = act(MOVE(id, x, 0), [...OUT, ...(i === 3 ? CLEAR : [])], n, [i + 1, i + 1, i + 1]);
    if (events[1].big) big.push(n);
  });
  for (let stage = 4; stage <= 10; stage += 1) {
    g.act({ type: 'next' });
    assert.equal(g.view.stage, stage);
    for (const e of g.clearColumn()) if (e.type === 'blockOut' && e.big) big.push(e.n);
  }
  // 最後の面も、まず「面の終わり」。閉じると回が終わる
  const end = g.act({ type: 'next' });
  assert.deepEqual(types(end), ['runEnded']);
  assert.deepEqual([end[0].cleared, end[0].stage, end[0].reason], [true, 10, 'allClear']);
  assert.deepEqual(big, [5, 10, 15], '5の倍数だけが big');
  const v = g.view;
  assert.deepEqual([v.streak.now, v.streak.best], [18, 18]);
  assert.deepEqual(
    [v.phase, v.result.cleared, v.result.stage, v.result.stages, v.result.blocksLeft, v.result.bestStreak, v.result.movesUsed, v.result.grades.length],
    ['result', true, 10, 10, 0, 18, 23, 10],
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
  assert.deepEqual([g.view.streak.now, g.view.combo.now], [2, 2]);
  assert.equal(tap(2)[1].n, 3);
  const events = g.act(MOVE(5, 4, 4));
  assert.deepEqual(types(events), ['blockMoved', 'streakBroken']);
  assert.equal(events[1].count, 3);
  assert.deepEqual([g.view.streak.now, g.view.streak.best, g.view.combo.now, g.view.combo.best], [0, 3, 0, 3]);
  assert.deepEqual([g.view.moves.left, g.view.moves.start, g.view.canUndo], [null, null, false]);
  assert.equal(why(g.act({ type: 'undo' })), 'phase', 'ドパモードに取り消しはない');
});

test('6節：ドパモードは10面とも 5×6・3色。アイテムは3つとも何回使っても減らない。言葉はひらがなとカタカナだけ', () => {
  for (let stage = 1; stage <= 10; stage += 1) {
    const v = E.view(E.create({ seed: 1, mode: 'dopa', from: { stage } }));
    assert.deepEqual([v.board.w, v.board.h, v.board.exits.length, v.stages], [5, 6, 3, 10]);
    assert.equal(v.moves.left, null, '手数を数えない');
    for (const text of [v.modeLabel, ...v.items.map((i) => i.label)]) assert.match(text, /^[ぁ-んァ-ヶー]+$/, text);
  }
  let s = E.create({ seed: 1, mode: 'dopa' });
  for (let i = 0; i < 600 && E.view(s).phase !== 'result'; i += 1) {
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
  assert.deepEqual([E.view(s).phase, E.view(s).result.cleared, E.view(s).result.stage], ['result', true, 10]);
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

// ---- 回の作り方（島1の表・持ち手数） ----
// docs/backlog.md「島1の盤」の表（T-501・D-064）：[盤, 横, 縦, 色の数, 下ごしらえの最少の数]
const FACES = [
  ['n004', 5, 6, 3, 1], ['n005', 5, 6, 4, 2], ['n006', 6, 7, 3, 3], ['n154', 6, 7, 4, 3], ['n129', 5, 6, 3, 0],
  ['n159', 6, 7, 4, 3], ['n066', 6, 7, 3, 3], ['n080', 6, 7, 4, 4], ['n130', 5, 6, 3, 0], ['n196', 6, 8, 4, 4],
];

test(`島1の表：何度始めても、通常の10面は表の盤で、大きさ・色の数・下ごしらえのとおり。同じ盤は2度出ない。面の手数は、その盤の最短手数 × ${D.RATE.text} の切り上げ（300回×10面と、材料の通常200盤）`, () => {
  const data = new Map([...boards.normal, ...boards.dopa].map((d) => [d.id, d]));
  const startOf = (seed, stage, ids) => E.view(E.create({ seed, mode: 'normal', from: { stage, boards: ids } })).moves;
  for (let seed = 0; seed < 300; seed += 1) {
    const s = E.create({ seed, mode: 'normal' });
    const ids = Array.from(s.boards, (b) => b.id);
    assert.deepEqual(ids, FACES.map((f) => f[0]), `seed ${seed}`);
    assert.equal(new Set(ids).size, 10, `seed ${seed}：同じ盤が2度`);
    ids.forEach((id, i) => {
      const d = data.get(id);
      const [, w, h, colors, setups] = FACES[i];
      assert.deepEqual([d.w, d.h, d.exits.length, d.setups], [w, h, colors, setups], `seed ${seed} 面${i + 1} ${id}`);
      const at = startOf(seed, i + 1);
      assert.deepEqual([at.left, at.start], [D.startMovesOf(d.par), D.startMovesOf(d.par)], `seed ${seed} 面${i + 1}：par ${d.par}`);
    });
    const dopa = E.create({ seed, mode: 'dopa' });
    assert.equal(new Set(Array.from(dopa.boards, (b) => b.id)).size, 10, `seed ${seed} dopa`);
  }
  for (const d of boards.normal) {
    const at = startOf(1, 1, [d.id]);
    assert.deepEqual([at.left, at.start], [D.startMovesOf(d.par), D.startMovesOf(d.par)], `${d.id}：par ${d.par}`);
  }
});

test(`6節「持ち手数」：最短手数 × ${D.RATE.text} の切り上げ（割り切れる数と、割り切れない数）`, () => {
  assert.equal(Dopa.config.runs.normal.movesRate, D.RATE.num / D.RATE.den, '企画書の倍率と config が違う');
  // 20・40・60・100 は 1.55 倍で割り切れる（小数のまま掛けて切り上げると1手増えることがある）
  for (const par of [1, 2, 5, 19, 20, 21, 40, 41, 60, 100]) {
    assert.equal(handRun('normal', [{ ...ONE, par }]).view.moves.left, D.startMovesOf(par), `par ${par}`);
  }
});

test('D-061：同じシードなら同じ回。盤は引かず、左右の反転も色の入れ替えもしない（シードがちがっても、盤と出口はデータのまま。両方のモードの10面×50回）', () => {
  for (const mode of ['normal', 'dopa']) {
    for (let seed = 0; seed < 50; seed += 1) {
      const a = E.create({ seed, mode });
      assert.deepEqual(plain(E.create({ seed, mode })), plain(a));
      for (let stage = 1; stage <= 10; stage += 1) {
        const v = E.view(E.create({ seed, mode, from: { stage } }));
        const d = boards[mode].find((x) => x.id === a.boards[stage - 1].id);
        const label = `${mode} seed ${seed} 面${stage} ${d.id}`;
        assert.deepEqual(plain(v.board.blocks).map((k) => [k.id, k.color, k.x, k.y, k.w, k.h]), d.blocks.map((b, i) => [i, ...b]), label);
        assert.deepEqual(plain(v.board.exits).map((e) => [e.color, e.side, e.at, e.len]), d.exits, label);
      }
    }
  }
});

test('6節：手数は減るだけ。続けて出しても戻らない。置き直しても1手。断られた操作は0手', () => {
  const g = handRun('normal', [{ exits: TWO_EXITS, blocks: [...column(11), ['green', 0, 3, 1, 1]] }], { from: { movesLeft: 30, items: {} } });
  for (let i = 0; i < 11; i += 1) {
    const events = g.out(i);
    assert.deepEqual(movesOf(events), [['move', -1, 29 - i]], `${i + 1}個め`);
    assert.equal(g.view.moves.left, 29 - i);
  }
  assert.deepEqual([g.view.moves.left, g.view.moves.used, g.view.streak.now], [19, 11, 11]);
  assert.equal(why(g.act(MOVE(11, 0, 3))), 'samePlace');
  assert.equal(g.view.moves.left, 19);
});

test('6節：手数は面ごと。余っても持ち越さず、足りなくなりそうでも次の面は決まりの数から（from.movesLeft は始めの面の残りだけ）', () => {
  for (const end of [0, 1, 2, 3, 4, 7, 30]) {
    // 4個の列を4手で出し切る
    const g = handRun('normal', [{ exits: TWO_EXITS, blocks: column(4), par: 4 }, { exits: TWO_EXITS, blocks: column(2), par: 20 }], { from: { movesLeft: end + 4 } });
    assert.equal(g.view.moves.start, D.startMovesOf(4), 'start は決まりの数のまま');
    g.clearColumn();
    assert.deepEqual([g.view.phase, g.view.moves.left], ['clear', end], `残り ${end}`);
    const events = g.act({ type: 'next' });
    assert.deepEqual(events, [{ type: 'stageStarted', stage: 2, stages: 10, moves: D.startMovesOf(20) }], `残り ${end}`);
    assert.deepEqual([g.view.moves.left, g.view.moves.start], [D.startMovesOf(20), D.startMovesOf(20)], `残り ${end}`);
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

test('6節：持ち手数0で、まだ届くならブロックが残ると止まる。できるのはアイテム・1手もどす・おわるの3つだけ。勝手に終わらない', () => {
  const { g } = stuckGame();
  assert.deepEqual([g.view.moves.left, g.view.canUndo, g.view.result], [0, true, null]);
  assert.deepEqual(
    plain(g.D.engine.actions(g.state)).map((a) => a.type + (a.item ? `:${a.item}` : '')).sort(),
    ['giveUp', 'item:bomb', 'item:hammer', 'item:rocket', 'undo'],
  );
  assert.equal(why(g.act(MOVE(0, 1, 0))), 'phase', '引けない');
  assert.equal(why(g.act({ type: 'next' })), 'phase');
  assert.ok(g.view.items.every((i) => i.addMoves === D.STUCK_MOVES), 'アイテムに ＋3');
  // アイテムがなければ、もう届かないので「ここまで！」。それでも、もどすと おわる は選べる
  const none = handRun('normal', [STUCK_BOARD], { from: { movesLeft: 1, items: {} } });
  none.act(MOVE(2, 0, 1));
  assert.deepEqual([none.view.phase, none.view.moves.left, none.view.result], ['over', 0, null]);
  assert.deepEqual(plain(none.D.engine.actions(none.state)).map((a) => a.type).sort(), ['giveUp', 'undo'], 'アイテムがなくても選べることがある');
});

// ==========================================================================
// 6節「クリア不能」（D-047・D-048）と「手数の警告」（D-050）
// ==========================================================================
// 赤の列8個＋緑1個＝9個。緑は下の出口へいつでも出せるので、要る手数は9。緑を (0,3) と (0,4) で置き直すのが「出さない手」
const NINE = { exits: TWO_EXITS, blocks: [...column(8), ['green', 0, 4, 1, 1]] };
const WASTE = (n) => MOVE(8, 0, 3 + (n % 2));

test('6節「クリア不能」：手数が残っていても、残りを出し切れなくなった手で終わりにする。わけは数で分かり、もどせば続けられる（何度でも）', () => {
  const g = handRun('normal', [NINE], { from: { movesLeft: 10, items: {} } });
  g.act(WASTE(0));
  assert.deepEqual([g.view.phase, g.view.moves.left, g.view.blocksLeft], ['play', 9, 9], 'ちょうど足りるあいだは終わらせない');
  g.out(0);
  g.out(1);
  for (let again = 0; again < 3; again += 1) {
    const before = snapshot(g.view);
    const events = g.act(WASTE(1));
    assert.deepEqual([g.view.phase, g.view.moves.left, g.view.blocksLeft, g.view.moves.need, g.view.canUndo], ['over', 6, 7, 7, true]);
    assert.deepEqual(events.find((e) => e.type === 'hopeless'), { type: 'hopeless', left: 6, blocksLeft: 7, items: [], canUndo: true, need: 7 });
    assert.ok(!types(events).includes('movesLow'), '「ここまで！」の手では警告を出さない');
    assert.equal(why(g.act(MOVE(2, 1, 0))), 'phase', '続けて指せない');
    assert.equal(why(g.act({ type: 'next' })), 'phase');
    g.act({ type: 'undo' });
    assert.deepEqual(snapshot(g.view), before, 'もどすと、盤・手数・れんぞく・かけら・スコアが1手前と同じ');
  }
  for (const i of [2, 3, 4, 5, 6, 7]) g.out(i);
  const last = g.view.board.blocks[0];
  g.act(MOVE(last.id, 2, 5));
  assert.equal(g.view.phase, 'clear', '手数ちょうどで消し切る');
});

test('6節「クリア不能」：「ここまで！」からの おわる は、途中で終わった回と同じに、消した分のかけらと連発の点が入る', () => {
  const g = handRun('normal', [NINE], { from: { movesLeft: 10, items: {} } });
  g.out(0);
  g.out(1);
  g.act(WASTE(0));
  g.act(WASTE(1));
  assert.equal(g.view.phase, 'over');
  const [end] = g.act({ type: 'giveUp' });
  assert.deepEqual([end.type, end.reason, end.cleared, end.shards, end.score], ['runEnded', 'hopeless', false, 2, 3 * D.PER_OUT]);
});

test('6節「クリア不能」：アイテムを使って届かなくなったら、使う前にもどせて、アイテムも返る（D-053。何度でも）', () => {
  // 手数5で9個。3つのアイテムのどれを使っても、もう届かない
  for (const [name, use] of [['hammer', ITEM('hammer', 1, 3)], ['bomb', ITEM('bomb', 0, 5)], ['rocket', ITEM('rocket', 0, 4, 'row')]]) {
    const g = handRun('normal', [NINE], { from: { movesLeft: 5, items: { [name]: 1 } } });
    const before = plain(g.state);
    for (let again = 0; again < 3; again += 1) {
      const events = g.act(use);
      assert.deepEqual([g.view.phase, g.view.canUndo, types(events).includes('hopeless')], ['over', true, true], name);
      assert.deepEqual(plain(g.D.engine.actions(g.state)).map((a) => a.type).sort(), ['giveUp', 'undo'], name);
      assert.deepEqual(movesOf(g.act({ type: 'undo' })), [['undo', 0, 5]], `${name}：手数は増えも減りもしない`);
      assert.deepEqual(plain(g.state), before, `${name} ${again}回め：使う前と同じ`);
      assert.equal(why(g.act({ type: 'undo' })), 'noUndo', `${name}：その前の手はないので、もどせない`);
    }
  }
});

test('6節「クリア不能」：0手で止まったところでアイテムを使って届かなくなったら、0手の止まった所へもどる。得をせず、その前の1手ももどせる（D-053）', () => {
  // 赤の列7個＋緑2個。下の段の緑だけをバクダンで壊すと、ハンマー（＋3手）が残っていても足りない（8個に、3手＋1個＋3手）
  const PAIR = { exits: TWO_EXITS, blocks: [...column(7), ['green', 0, 3, 1, 1], ['green', 3, 3, 1, 1]] };
  const g = handRun('normal', [PAIR], { from: { movesLeft: 1, items: { bomb: 1, hammer: 1 } } });
  g.act(MOVE(7, 0, 4));
  assert.equal(g.view.phase, 'stuck');
  const stuck = plain(g.state);
  for (let again = 0; again < 3; again += 1) {
    const events = g.act(ITEM('bomb', 0, 5));
    assert.deepEqual([g.view.phase, g.view.moves.left, g.view.canUndo, types(events).includes('hopeless')], ['over', D.STUCK_MOVES, true, true]);
    const back = g.act({ type: 'undo' });
    assert.deepEqual(types(back), ['undone', 'movesChanged'], 'stuck の知らせ（イベント）は出し直さない');
    assert.deepEqual(movesOf(back), [['undo', -D.STUCK_MOVES, 0]]);
    assert.deepEqual(plain(g.state), stuck, 'アイテム・手数・かけら・乱数・印・控えのどれも、使う前と同じ');
  }
  // 続けて、その前の1手ももどせる
  g.act({ type: 'undo' });
  assert.deepEqual([g.view.phase, g.view.moves.left, g.view.canUndo], ['play', 1, false]);
});

test('6節「クリア不能」：over にならなかったアイテムは、その前の1手ごと取り消せない', () => {
  const g = handRun('normal', [NINE], { from: { movesLeft: 16, items: { hammer: 1 } } });
  g.act(WASTE(0));
  assert.equal(g.view.canUndo, true);
  g.act(ITEM('hammer', 1, 3));
  assert.deepEqual([g.view.phase, g.view.canUndo, why(g.act({ type: 'undo' }))], ['play', false, 'noUndo']);
});

test('6節「クリア不能」：アイテムを使えば届くなら終わらせない。使っても届かなければ、アイテムを持っていても終わりにする', () => {
  // 列6個＋緑。バクダンは列の6個をまとめて壊せる（+3手で緑を出せる）。ハンマーは1個だけなので、+3手では足りない
  const SEVEN = { exits: TWO_EXITS, blocks: [...column(6), ['green', 0, 3, 1, 1]] };
  const run = (items) => {
    const g = handRun('normal', [SEVEN], { from: { movesLeft: 1, items } });
    g.act(MOVE(6, 0, 4));
    return g;
  };
  const bomb = run({ bomb: 1 });
  assert.equal(bomb.view.phase, 'stuck');
  assert.deepEqual(bomb.view.items.filter((i) => i.helps).map((i) => i.key).join(), 'bomb');
  bomb.act(ITEM('bomb', 1, 1));
  assert.deepEqual([bomb.view.phase, bomb.view.moves.left, bomb.view.blocksLeft], ['play', 3, 1]);
  const hammer = run({ hammer: 1 });
  assert.deepEqual([hammer.view.phase, hammer.view.items[0].left], ['over', 1]);
});

test('6節「クリア不能」はドパモードにはない（手数を数えない）', () => {
  const g = handRun('dopa', [NINE]);
  for (let i = 0; i < 40; i += 1) {
    const events = g.act(WASTE(i));
    assert.deepEqual(types(events), ['blockMoved']);
  }
  assert.deepEqual([g.view.phase, g.view.moves.left, g.view.moves.spare, g.view.moves.level, g.view.moves.need], ['play', null, null, 0, null]);
});

test('6節「手数の警告」：出さずに置いて、余裕が5以下になった手ごとに知らせ、2以下は強い。出た手では何も出ない', () => {
  assert.deepEqual(D.WARN, [5, 2]);
  const g = handRun('normal', [NINE], { from: { movesLeft: 16, items: { hammer: 1 } } }); // 余裕 16 − 9 ＝ 7
  let outs = 0;
  let wastes = 0;
  const step = (what, spare, level) => {
    const events = what === 'out' ? g.out(outs++) : g.act(WASTE(wastes++));
    const low = events.filter((e) => e.type === 'movesLow');
    assert.equal(g.view.moves.spare, spare, `${what} 余裕`);
    assert.equal(g.view.moves.level, spare <= 2 ? 2 : spare <= 5 ? 1 : 0, `${what} 余裕${spare} の色`);
    assert.deepEqual(low.map((e) => [e.level, e.spare, e.left, e.blocksLeft]), level ? [[level, spare, g.view.moves.left, g.view.blocksLeft]] : [], `${what} 余裕${spare}`);
  };
  step('waste', 6, 0);
  step('waste', 5, 1);
  step('out', 5, 0);
  step('waste', 4, 1);
  step('waste', 3, 1);
  step('waste', 2, 2);
  step('out', 2, 0);
  step('waste', 1, 2);
  // もどす・アイテムでは出ない
  assert.ok(!types(g.act({ type: 'undo' })).includes('movesLow'));
  assert.ok(!types(g.act(ITEM('hammer', 1, 3))).includes('movesLow'));
  assert.equal(g.view.phase, 'play');
});

test('6節：持ち手数0で使ったアイテムは、持ち手数を3つ足して続きを指せる（3つのどれでも。全部壊し切っても足す。外したら足さない）', () => {
  for (const [name, action] of [['hammer', ITEM('hammer', 1, 3)], ['bomb', ITEM('bomb', 1, 3)], ['rocket', ITEM('rocket', 0, 4, 'row')]]) {
    const { g } = stuckGame();
    const events = g.act(action);
    assert.equal(events[0].type, 'itemUsed', name);
    assert.deepEqual(movesOf(events), [['item', D.STUCK_MOVES, D.STUCK_MOVES]], name);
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
  assert.deepEqual([last.view.phase, last.view.clear.movesLeft, last.view.clear.points.moves], ['clear', 3, 3 * D.PER_MOVE], '増えた3手も残りに入る');
  assert.deepEqual(movesOf(last.act({ type: 'next' })), []);
  assert.equal(last.view.moves.left, D.startMovesOf(HAND_PAR));
});

test('6節：止まった面で、続けて2つめのアイテムを使っても、もう止まっていないので増えない', () => {
  const { g } = stuckGame();
  g.act(ITEM('hammer', 1, 3));
  const events = g.act(ITEM('bomb', 4, 2));
  assert.deepEqual(movesOf(events), []);
  assert.equal(g.view.moves.left, 3);
});

test('6節：直前の1手は、手数ごと1回だけ取り消せる。盤・持ち手数・つかった手数・かけら・れんぞく・連発・スコアが1手前と同じ', () => {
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
  check(MOVE(4, 1, 0), '5個めを出す手');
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

// ==========================================================================
// 5節「面の評価とスコア」。区切りちょうどと、1つ外
// ==========================================================================
// 赤の列9個＋緑1個＝10個を出す盤。最短手数 36 なら、始めの手数は 56、下ごしらえの余り（始め−最短）は 20
const TEN = { exits: TWO_EXITS, blocks: [...column(9), ['green', 0, 3, 1, 1]], par: 36 };
// 評価の区切りのテストは、倍率の値を試すものではないので、手で組んだ面の倍率を 1.55 に決めて数える（企画書の倍率は「持ち手数」のテストが見る）。
// こうしておけば、倍率を変えても、ここは直さなくてよい
const SPARE = 20;
const START = 56;
function atFixedRate(name, fn) {
  test(name, () => {
    const rate = HAND.config.runs.normal.movesRate;
    HAND.config.runs.normal.movesRate = 1.55;
    try {
      fn();
    } finally {
      HAND.config.runs.normal.movesRate = rate;
    }
  });
}

// segments は、続けて出す数の並び（合計10）。区切りごとに緑を置き直して、連発を切る。緑は最後に出す
function playSegments(g, segments, { skip = 0 } = {}) {
  let next = 0;
  let green = 3;
  const total = 10 - skip;
  let out = 0;
  segments.forEach((size, i) => {
    for (let k = 0; k < size && out < total; k += 1, out += 1) {
      if (next < 9 - skip) g.out(next++);
      else g.act(MOVE(9, 2, 5));
    }
    if (i < segments.length - 1) {
      green = green === 3 ? 4 : 3;
      assert.equal(types(g.act(MOVE(9, 0, green)))[0], 'blockMoved');
    }
  });
}
// 通常：残りの手数が left で消し切る
function ratedNormal(segments, left, { items = {}, hammerFirst = false } = {}) {
  const used = 10 - (hammerFirst ? 1 : 0) + segments.length - 1;
  const g = handRun('normal', [TEN], { from: { movesLeft: left + used, items } });
  if (hammerFirst) g.act(ITEM('hammer', 1, 4)); // 列の9番めを壊す
  playSegments(g, segments, { skip: hammerFirst ? 1 : 0 });
  assert.deepEqual([g.view.phase, g.view.clear.movesLeft, g.view.clear.movesStart], ['clear', left, START], `${segments} 残り${left}`);
  return g;
}

atFixedRate('5節の評価の表（通常）：区切りちょうどと1つ外。上から順に、はじめに当てはまるもの。かけらは表の倍率', () => {
  const CASES = [
    // [続けて出す数, 残り, 評価, 見るところ]
    [[10], 20, 'さいこー！', '連発100%・手数100%'],
    [[10], 25, 'さいこー！', '余りより多く残っても100%まで'],
    [[10], 19, 'すごーい！', '手数が95%'],
    [[9, 1], 20, 'すごーい！', '連発が90%'],
    [[8, 2], 16, 'すごーい！', '平均ちょうど80%'],
    [[8, 2], 15, 'いいね！', '平均77.5%'],
    [[6, 4], 20, 'すごーい！', '60%と100%で、ちょうど80%'],
    [[10], 12, 'すごーい！', '100%と60%で、ちょうど80%'],
    [[10], 11, 'いいね！', '100%と55%で77.5%'],
    [[5, 5], 10, 'いいね！', '平均ちょうど50%'],
    [[5, 5], 9, 'クリア！', '平均47.5%'],
    [[10], 0, 'ギリギリ！', '残り0手（平均50%でも「いいね！」より先）'],
    [[10], 1, 'ギリギリ！', '残り1手'],
    [[10], 2, 'いいね！', '残り2手は「ギリギリ！」でない'],
    [[5, 5], 1, 'ギリギリ！', '残り1手'],
    [[5, 5], 2, 'クリア！', '残り2手・平均30%'],
    [[3, 3, 3, 1], 0, 'ギリギリ！', '連発が低くても、残り0手'],
  ];
  for (const [segments, left, label, what] of CASES) {
    const g = ratedNormal(segments, left);
    const c = g.view.clear;
    const row = D.GRADES.find((x) => x.label === label);
    const combo = Math.max(...segments);
    assert.deepEqual([c.label, c.grade, c.multiplier], [label, row.key, row.multiplier], `${what}（${segments}、残り${left}）`);
    assert.deepEqual([c.combo, c.outs, c.shards, c.gained], [combo, 10, 10, 10 * row.multiplier], what);
    assert.equal(c.comboShare, combo / 10, what);
    assert.equal(c.movesShare, Math.min(1, left / SPARE), what);
    assert.equal(g.view.shards.run, 10 * row.multiplier, what);
  }
});

atFixedRate('5節：アイテムを使った面は「さいこー！」にならない（壊した数は連発に数えない）', () => {
  const g = ratedNormal([10], 20, { items: { hammer: 1 }, hammerFirst: true });
  const c = g.view.clear;
  assert.deepEqual([c.comboShare, c.movesShare, c.outs], [1, 1, 9], '割合は2つとも100%');
  assert.deepEqual([c.label, c.item], ['すごーい！', null]);
});

test('5節：始めの手数と最短手数が同じなら、手数の割合は100%', () => {
  const rate = HAND.config.runs.normal.movesRate;
  HAND.config.runs.normal.movesRate = 1;
  try {
    const g = handRun('normal', [TEN], { from: { movesLeft: 13, items: {} } });
    playSegments(g, [10]);
    assert.deepEqual([g.view.clear.movesLeft, g.view.clear.movesStart, g.view.clear.movesShare, g.view.clear.grade], [3, 36, 1, 'best']);
  } finally {
    HAND.config.runs.normal.movesRate = rate;
  }
});

atFixedRate('5節「ギリギリ！」：手数が0で止まってから、アイテムで助かって消し切った面（残りの手数が2以上でも）。「すごーい！」以上が先', () => {
  // 8個出したところで手数が尽きる。残りは赤1個と緑。ハンマーで赤を壊すと3手増え、緑を出すと2手残る
  const save = (par, segments) => {
    const list = [{ ...TEN, par }];
    const used = 8 + segments - 1;
    const g = handRun('normal', list, { from: { movesLeft: used, items: { hammer: 1 } } });
    for (let i = 0; i < 8; i += 1) {
      g.out(i);
      if (segments === 2 && i === 3) g.act(MOVE(9, 0, 4));
    }
    assert.equal(g.view.phase, 'stuck');
    g.act(ITEM('hammer', 1, 4));
    g.act(MOVE(9, 2, 5));
    assert.deepEqual([g.view.phase, g.view.clear.movesLeft], ['clear', 2]);
    return g.view.clear;
  };
  const low = save(36, 1);
  assert.deepEqual([low.comboShare, low.movesShare, low.label, low.item], [1, 0.1, 'ギリギリ！', null], '平均55%でも「ギリギリ！」');
  const broken = save(36, 2);
  assert.deepEqual([broken.label, broken.multiplier], ['ギリギリ！', 2]);
  // 最短手数 2 なら、始め 4・余り 2。残り2手は100%なので「すごーい！」以上だが、アイテムを使ったので「さいこー！」にはならない
  assert.deepEqual([save(2, 1).label], ['すごーい！']);
});

test('5節：全部アイテムで壊した面は、連発の割合が0', () => {
  const g = handRun('normal', [TEN], { from: { movesLeft: 40, items: { rocket: 2, hammer: 1 } } });
  g.act(ITEM('rocket', 1, 0, 'col'));
  g.act(ITEM('rocket', 2, 0, 'col'));
  g.act(ITEM('hammer', 0, 3));
  const c = g.view.clear;
  assert.deepEqual([c.outs, c.combo, c.comboShare, c.movesShare, c.label, c.score], [0, 0, 0, 1, 'いいね！', 40 * D.PER_MOVE]);
  const d = handRun('dopa', [TEN]);
  d.act(ITEM('rocket', 1, 0, 'col'));
  d.act(ITEM('rocket', 2, 0, 'col'));
  d.act(ITEM('hammer', 0, 3));
  assert.deepEqual([d.view.clear.comboShare, d.view.clear.label, d.view.clear.score], [0, 'クリア！', 0]);
});

test('5節の評価の表（ドパモード）：連発の割合だけ。「ギリギリ！」はない。アイテムを使っても「さいこー！」になる', () => {
  const CASES = [
    [[10], 'さいこー！'], [[9, 1], 'すごーい！'], [[6, 4], 'すごーい！'], [[5, 5], 'いいね！'],
    [[3, 3, 2, 2], 'いいね！'], [[2, 2, 2, 2, 2], 'クリア！'],
  ];
  for (const [segments, label] of CASES) {
    const g = handRun('dopa', [TEN]);
    playSegments(g, segments);
    const row = D.GRADES.find((x) => x.label === label);
    const c = g.view.clear;
    assert.deepEqual([c.label, c.multiplier, c.gained], [label, row.multiplier, 10 * row.multiplier], `${segments}`);
    assert.deepEqual([c.movesLeft, c.movesStart, c.movesShare, c.points.moves], [null, null, null, 0]);
  }
  const g = handRun('dopa', [TEN]);
  g.act(ITEM('hammer', 1, 4));
  playSegments(g, [9], { skip: 1 });
  assert.deepEqual([g.view.clear.label, g.view.clear.item], ['さいこー！', null]);
});

test('5節「スコア」：盤 n006 を解き方どおりに指すと、連発の点 1,360（10×(1＋…＋16)）＋ 200×残りの手数。「さいこー！」', () => {
  const s = E.create({ seed: 1, mode: 'normal', from: { stage: 3, boards: [null, null, 'n006'] } });
  const d = byId('normal', 'n006');
  const start = D.startMovesOf(d.par);
  let now = s;
  const points = [];
  for (const [id, x, y] of REPORTED.n006) {
    const r = E.apply(now, MOVE(id, x, y));
    now = r.state;
    for (const e of r.events) if (e.type === 'blockOut') points.push(e.points);
  }
  assert.deepEqual(plain(points), Array.from({ length: 16 }, (_, i) => D.PER_OUT * (i + 1)));
  const c = E.view(now).clear;
  const left = start - REPORTED.n006.length;
  assert.deepEqual([c.points.combo, c.points.moves, c.score], [1360, left * D.PER_MOVE, 1360 + left * D.PER_MOVE]);
  assert.deepEqual([c.comboShare, c.movesShare, c.label], [1, 1, 'さいこー！'], '先に下ごしらえ、残りを続けて出すと両方100%');
  assert.equal(E.view(now).score.run, c.score);
});

test('5節「スコア」：回のスコアは面のスコアの合計。途中で終わった面は、連発の点だけ（手数の点は入らない）', () => {
  const g = handRun('normal', [TEN, TEN], { from: { movesLeft: 30, items: {} } });
  playSegments(g, [10]);
  const first = g.view.clear.score;
  assert.equal(first, 550 + (30 - 10) * D.PER_MOVE);
  g.act({ type: 'next' });
  for (let i = 0; i < 4; i += 1) g.out(i);
  const [end] = g.act({ type: 'giveUp' });
  assert.deepEqual([end.score, g.view.result.score], [first + 100, first + 100]);
});

atFixedRate('5節：通常で「さいこー！」なら、ハンマー・バクダン・ロケットのどれかが同じ確率で1つもらえる（2万回で±1ポイント）。3つ持っていたら、もらえない', () => {
  const ready = (items) => {
    const g = handRun('normal', [TEN], { from: { movesLeft: 40, items } });
    for (let i = 0; i < 9; i += 1) g.out(i);
    return g;
  };
  const g = ready({});
  const last = MOVE(9, 2, 5);
  const tally = {};
  let rng = g.state.rng;
  for (let i = 0; i < 20000; i += 1) {
    const r = g.D.engine.apply(Object.assign({}, g.state, { rng }), last);
    const rated = r.events[r.events.length - 1];
    assert.equal(rated.grade, 'best');
    tally[rated.item] = (tally[rated.item] || 0) + 1;
    assert.equal(g.D.engine.view(r.state).items.find((k) => k.key === rated.item).left, 1);
    rng = r.state.rng;
  }
  assert.deepEqual(Object.keys(tally).sort(), ['bomb', 'hammer', 'rocket']);
  for (const [key, n] of Object.entries(tally)) assert.ok(Math.abs(n / 200 - 100 / 3) <= 1, `${key}：${(n / 200).toFixed(2)}%`);

  for (const items of [{ hammer: 1, bomb: 1, rocket: 1 }, { hammer: 3 }]) {
    const full = ready(items);
    const before = full.state.rng;
    full.act(last);
    assert.deepEqual([full.view.clear.grade, full.view.clear.item], ['best', null], JSON.stringify(items));
    assert.equal(full.view.items.reduce((n, i) => n + i.left, 0), 3);
    assert.deepEqual(plain(full.state.rng), plain(before), '種類も引かない');
  }
  const two = ready({ hammer: 2 });
  two.act(last);
  assert.ok(two.view.clear.item, '2つなら、もらえる');
  assert.equal(two.view.items.reduce((n, i) => n + i.left, 0), 3);
});

// ==========================================================================
// 6節「面を選んでやり直す」（D-043）。T-505 からは、結果の画面からの「やり直し」ではなく、一覧で着いた面を選んで
// 始める（docs/stage-plan.md 3節「ドパモードは、着いた面なら、どの面からでも遊べる」）。★とスコアは面ごとに残る（4節）
// ==========================================================================
const comboPoints = (segments) => segments.reduce((sum, n) => sum + (D.PER_OUT * n * (n + 1)) / 2, 0);
const sumOfList = (list) => list.reduce((a, b) => a + b, 0);
// その面を、続けて出し方 segments で消し切り、★とスコアを残す
function dopaFace(g, progress, segments) {
  playSegments(g, segments);
  return plain(HAND.progress.addStars(progress, g.state).progress);
}
// 同じ盤の並びの、stage 面から始める新しい回
const fromFace = (ids, stage, seed) => play(HAND, HAND.engine.create({ seed, mode: 'dopa', stage, from: { boards: ids } }));

test('6節のやり直し：選んだ面から、同じ盤の始めから遊ぶ。前に取った★とスコアは残り、高いほうだけが上書きする。かけらは新しく消した分だけ', () => {
  const plans = [[10], [6, 4], [5, 5], [2, 2, 2, 2, 2], [10], [6, 4], [10], [5, 5], [10], [10]];
  const later = [[10], [10], [5, 5], [10], [6, 4], [10], [2, 2, 2, 2, 2], [10]]; // 3面めから10面め
  const times = { 'さいこー！': 4, 'すごーい！': 3, 'いいね！': 2, 'クリア！': 1 };
  const labelOf = { 1: 'さいこー！', 2: 'すごーい！', 3: 'すごーい！', 4: 'すごーい！', 5: 'いいね！' }; // 続けて出し方の数 → 評価
  const label = (segments) => (segments.length === 5 ? 'クリア！' : segments.length === 1 ? 'さいこー！' : Math.max(...segments) >= 6 ? 'すごーい！' : 'いいね！');
  assert.equal(labelOf[1], label([10]));
  const starValue = (segments) => {
    const key = D.GRADES.find((x) => x.label === label(segments)).key;
    return D.STARS[key].crown ? D.STARS[key].stars + 1 : D.STARS[key].stars;
  };
  const gain = (list) => sumOfList(list.map((s) => 10 * times[label(s)]));

  const first = handRun('dopa', Array(10).fill(TEN));
  const ids = Array.from(first.state.boards, (b) => b.id);
  let progress = newProgress();
  plans.forEach((segments, i) => {
    progress = dopaFace(first, progress, segments);
    assert.equal(first.view.clear.label, label(segments), `${i + 1}面め`);
    first.act({ type: 'next' });
  });
  const r1 = plain(HAND.progress.addRun(progress, first.state));
  assert.deepEqual([first.view.result.score, r1.gained], [sumOfList(plans.map(comboPoints)), gain(plans)]);
  assert.deepEqual(r1.progress.scores.dopa[0], plans.map(comboPoints));
  assert.deepEqual(r1.progress.stars.dopa[0], plans.map(starValue));

  const board3 = plain(fromFace(ids, 3, 1).view.board);
  const g = fromFace(ids, 3, 77);
  const v = g.view;
  assert.deepEqual([v.phase, v.stage, v.stages, v.result, v.clear], ['play', 3, 10, null, null]);
  assert.deepEqual(plain(v.board), board3, '同じ盤の始め');
  assert.deepEqual([v.streak.now, v.streak.best, v.combo.outs, v.moves.used, v.moves.left], [0, 0, 0, 0, null]);
  assert.deepEqual([v.score.stage, v.score.run, v.shards.stage, v.shards.run], [0, 0, 0, 0], '前の回の分は持ちこさない');
  progress = r1.progress;
  later.forEach((segments) => {
    progress = dopaFace(g, progress, segments);
    g.act({ type: 'next' });
  });
  assert.deepEqual([g.view.phase, g.view.result.grades.length], ['result', 8], '評価は、始めた面からの分だけ');
  const r2 = plain(HAND.progress.addRun(progress, g.state));
  assert.equal(r2.progress.shards, gain(plans) + gain(later), '前の分を2度足さない');
  const best = plans.map((s, i) => (i < 2 ? comboPoints(s) : Math.max(comboPoints(s), comboPoints(later[i - 2]))));
  assert.deepEqual(r2.progress.scores.dopa[0], best, '高いほうが残る');
  assert.deepEqual(r2.progress.stars.dopa[0], plans.map((s, i) => (i < 2 ? starValue(s) : Math.max(starValue(s), starValue(later[i - 2])))));
  assert.equal(HAND.progress.view(r2.progress).scores.dopa, sumOfList(best));
  assert.equal(HAND.progress.view(r2.progress).scores.normal, 0, 'モードは混ざらない');
});

test('6節のやり直し：何回でも。途中で「おわる」をしても、着いた面から始められる。着いていない面は一覧で開かない。消した操作の replay は、どの局面でも断る', () => {
  const open = (progress) => plain(HAND.progress.map(progress, 'dopa')).islands[0].stages.filter((s) => s.open).map((s) => s.stage);
  const refused = (g, where) => {
    for (const stage of [0, 1, 2, 3, 5, 10, 11, -1, 1.5, '1', null, undefined]) {
      assert.equal(why(g.act({ type: 'replay', stage })), 'phase', `${where}：面 ${String(stage)}`);
    }
  };
  assert.equal(HAND.engine.replay, undefined);
  const g = handRun('dopa', Array(10).fill(TEN));
  const ids = Array.from(g.state.boards, (b) => b.id);
  refused(g, '遊んでいる途中');
  let progress = newProgress();
  assert.deepEqual(open(progress), [1]);
  progress = dopaFace(g, progress, [10]);
  refused(g, '面の終わり');
  g.act({ type: 'next' });
  g.out(0);
  g.act({ type: 'giveUp' });
  assert.deepEqual([g.view.result.score, g.view.result.shards], [550 + 10, 40 + 1]);
  refused(g, '結果');
  progress = plain(HAND.progress.addRun(progress, g.state).progress);
  assert.deepEqual(open(progress), [1, 2], '着いた面（1面めと、次の2面め）だけ');
  // 着いた面（2面め）から。何回でも。前に取ったスコアは残り、かけらは新しく消した分だけ足される
  for (let round = 0; round < 5; round += 1) {
    const again = fromFace(ids, 2, round);
    assert.deepEqual([again.view.phase, again.view.stage, again.view.score.run, again.view.shards.run], ['play', 2, 0, 0], `${round}回め`);
    again.state = JSON.parse(JSON.stringify(again.state)); // JSON にして戻しても続きが同じ
    again.out(0);
    again.out(1);
    again.act({ type: 'giveUp' });
    assert.deepEqual([again.view.result.score, again.view.result.shards, plain(again.view.result.grades)], [30, 2, []], `${round}回め`);
    const before = progress.shards;
    progress = plain(HAND.progress.addRun(progress, again.state).progress);
    assert.equal(progress.shards, before + 2, `${round}回め`);
    assert.deepEqual(progress.scores.dopa[0], [550, 0, 0, 0, 0, 0, 0, 0, 0, 0], `${round}回め`);
    assert.deepEqual(open(progress), [1, 2], `${round}回め`);
  }
  const normal = handRun('normal', [TEN]);
  refused(normal, '通常の途中');
  normal.act({ type: 'giveUp' });
  refused(normal, '通常の結果');
});

// ---- かけら（7節） ----
const SHARD_BOARD = { exits: TWO_EXITS, blocks: [['red', 1, 0, 2, 2], ['green', 0, 2, 1, 3], ['green', 3, 0, 2, 1], ['red', 3, 3, 1, 2], ['green', 2, 5, 3, 1]] };

test('7節：消したブロックのマスの数がかけら（出ても壊しても同じ）。面の終わりに評価の倍率が掛かる', () => {
  const g = handRun('normal', [SHARD_BOARD], { from: { items: { hammer: 9, bomb: 9 } } });
  g.act(MOVE(0, 1, 0)); // 2×2 を出す：4
  assert.deepEqual(plain(g.view.shards), { stage: 4, run: 0 });
  g.act(MOVE(1, 0, 1)); // 置き直し：0
  g.act(ITEM('hammer', 0, 2)); // 1×3 を壊す：3
  assert.deepEqual(plain(g.view.shards), { stage: 7, run: 0 });
  g.act(ITEM('hammer', 3, 0)); // 2×1：2
  g.act(ITEM('hammer', 3, 3)); // 1×2：2
  const events = g.act(ITEM('hammer', 2, 5)); // 3×1：3
  const cleared = events.find((e) => e.type === 'stageCleared');
  const rated = events.find((e) => e.type === 'stageRated');
  assert.equal(cleared.shards, 14);
  const row = D.GRADES.find((x) => x.key === rated.grade);
  assert.deepEqual([rated.shards, rated.multiplier, rated.gained], [14, row.multiplier, 14 * row.multiplier]);
  assert.equal(g.view.shards.run, 14 * row.multiplier);
});

test('7節：途中で終わっても、消した分のかけらは全部もらえる（終わった面の分は等倍）。runEnded と結果が同じ', () => {
  const two = { exits: TWO_EXITS, blocks: column(2) };
  for (const how of ['giveUp', 'stuck']) {
    for (let seed = 0; seed < 20; seed += 1) {
      const g = handRun('normal', [two, SHARD_BOARD], { seed, from: { movesLeft: 9 } });
      g.clearColumn();
      const first = g.view.clear.gained;
      assert.ok(first >= 2);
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

test('途中の state を JSON にして戻しても、続きが同じになる（乱数・取り消しの控え・面を選んで始め直した回も）', () => {
  const rng = Dopa.rng.create('spec-json');
  let compared = 0;
  let replays = 0;
  for (let seed = 0; seed < 30; seed += 1) {
    const mode = seed % 3 ? 'normal' : 'dopa';
    let a = E.create({ seed, mode, from: mode === 'normal' ? { movesLeft: 40, items: { hammer: 30, bomb: 30, rocket: 30 } } : undefined });
    let b = a;
    for (let i = 0; i < 330; i += 1) { // 10面になったので、結果に着いて始め直すまでの手を増やした（前は220）
      b = JSON.parse(JSON.stringify(b));
      const v = E.view(a);
      let ra;
      let rb;
      if (v.phase === 'result') {
        if (mode !== 'dopa') break;
        a = E.create({ seed: 1000 + i, mode, stage: 1 + rng.int(v.stage) }); // 着いた面から、新しく始める
        b = a;
        replays += 1;
        continue;
      } else {
        const k = v.board.blocks.length ? rng.pick(v.board.blocks) : null;
        let action;
        if (v.phase === 'clear') action = { type: 'next' };
        else if (rng.int(4) === 0) action = { type: 'undo' };
        else if (rng.int(mode === 'dopa' ? 2 : 3) === 0) action = ITEM(rng.pick(['hammer', 'bomb', 'rocket']), k.x, k.y, rng.pick(['row', 'col']));
        else {
          const to = rng.pick(B.reach(v.board, k.id));
          action = MOVE(k.id, to.x, to.y);
        }
        ra = E.apply(a, action);
        rb = E.apply(b, action);
      }
      assert.deepEqual(plain(rb.events), plain(ra.events), `seed ${seed} ${i}手め`);
      assert.deepEqual(plain(E.view(rb.state)), plain(E.view(ra.state)), `seed ${seed} ${i}手め`);
      a = ra.state;
      b = rb.state;
      compared += 1;
    }
  }
  assert.ok(compared > 1500 && replays > 10, `${compared} ${replays}`);
});

// ==========================================================================
// 7節「かけらと模型」「保存」
// ==========================================================================
// 模型の表は企画書から読む（H-017）。[模型, 要るかけら] と、ここまでの合計
const MODELS = D.MODELS.map((m) => [m.label, m.need]);
const SUMS = MODELS.reduce((list, [, need]) => [...list, (list[list.length - 1] || 0) + need], []);
const ALL = SUMS[SUMS.length - 1];
const P = Dopa.progress;
const S = Dopa.save;
const newRecords = (records = {}) => ({ clears: 0, bestStage: 0, bestStreak: 0, ...records });
const newProgress = (shards = 0, records = {}) => ({ shards, records: newRecords(records) });
const haveOf = (shards) => Array.from(P.view(newProgress(shards)).models, (m) => m.have);
const wantHave = (shards) => MODELS.map(([, need], i) => Math.max(0, Math.min(need, shards - (SUMS[i] - need))));
// 途中でおわった回。かけらの合計だけを直に決める（回の中の数え方は、上の「かけら」のテストが見る）
function endedRun(shards, { mode = 'normal' } = {}) {
  const g = handRun(mode, [SHARD_BOARD]);
  g.act({ type: 'giveUp' });
  return { ...plain(g.state), shards: { stage: 0, run: shards } };
}

test(`7節「かけらと模型」：模型は表の順に${D.MODELS.length}つ。名前と要るかけらは企画書の表のとおり。かけらは作りかけの1つに入り、余りは次へ`, () => {
  const v = plain(P.view(newProgress(0)));
  assert.deepEqual(v.models.map((m) => [m.label, m.need]), MODELS);
  assert.deepEqual(D.MODEL_COUNTS, [MODELS.length, MODELS.length], '7節と11節の文の数が、表の行の数と同じ');
  const points = [0, ALL + 1, 99999];
  for (const sum of SUMS) points.push(sum - 1, sum, sum + 1);
  for (const shards of points) assert.deepEqual(haveOf(shards), wantHave(shards), `合計 ${shards}`);
});

test('7節：ちょうどいっぱいになる回、1回で2つ完成する回、全部できたあとの回（合計は数え続ける）', () => {
  const add = (from, gain) => plain(HAND.progress.addRun(newProgress(from), endedRun(gain)));
  const [first, second] = SUMS;
  const exact = add(first - 4, 4);
  assert.equal(exact.progress.shards, first);
  assert.deepEqual(exact.steps.map((x) => [x.from, x.to, x.done]), [[first - 4, first, true]]);
  const two = add(first - 10, second - first + 20);
  assert.equal(two.progress.shards, second + 10);
  assert.deepEqual(two.steps.map((x) => [x.from, x.to, x.done]), [[first - 10, first, true], [0, second - first, true], [0, 10, false]]);
  const after = add(ALL, 77);
  assert.deepEqual([after.gained, after.progress.shards, after.steps], [77, ALL + 77, []]);
});

test('7節：通常の始めのアイテムは、表の「完成すると」のとおりに選べるものが増え、2つになる（同じものを2つでもよい）', () => {
  const at = (shards) => plain(P.startItems(newProgress(shards)));
  const want = (shards) => {
    const done = D.MODELS.filter((_, i) => shards >= SUMS[i]).map((m) => m.gets).filter(Boolean);
    return {
      count: Math.max(1, ...done.map((g) => g.count || 0)),
      choices: ['hammer', 'bomb', 'rocket'].filter((k) => k === 'hammer' || done.some((g) => g.choice === k)),
    };
  };
  for (const sum of [0, ...SUMS]) {
    for (const shards of [sum - 1, sum]) if (shards >= 0) assert.deepEqual(at(shards), want(shards), `合計 ${shards}`);
  }
  assert.deepEqual(at(ALL), { count: 2, choices: ['hammer', 'bomb', 'rocket'] });
  const items = (shards, startItems) => Array.from(E.view(E.create({ seed: 1, mode: 'normal', progress: newProgress(shards), startItems })).items, (i) => i.left);
  assert.deepEqual(items(ALL, ['bomb', 'bomb']), [0, 2, 0]);
  assert.deepEqual(items(SUMS[3], ['rocket']), [0, 0, 1]);
  assert.deepEqual(items(0, ['rocket']), [1, 0, 0], '選べないものは、決まりのハンマー1つ');
  assert.deepEqual(items(ALL, undefined), [1, 0, 0]);
});

test('5節・7節：記録は、通常のクリア回数・最高の面・最高のれんぞく。最高のスコアは、モードごと・面ごとに残る（D-069）。かけらはどの回も入る', () => {
  const zero = () => Array(10).fill(0);
  // 面を順に出し切り、面の終わりごとに★とスコアを残す。scores は、面ごとに数えた値
  const playAll = (g, progress, faces) => {
    let now = progress;
    const scores = zero();
    for (let stage = 1; stage <= faces; stage += 1) {
      g.clearColumn();
      scores[stage - 1] = g.view.clear.score;
      now = plain(HAND.progress.addStars(now, g.state).progress);
      g.act({ type: 'next' });
    }
    return { progress: now, scores };
  };
  const higher = (a, b) => a.map((n, i) => Math.max(n, b[i]));
  const g = handRun('normal', [{ exits: TWO_EXITS, blocks: column(6) }]);
  const one = playAll(g, newProgress(10), 1);
  g.act({ type: 'giveUp' });
  const stopped = plain(HAND.progress.addRun(one.progress, g.state).progress);
  assert.deepEqual(stopped.records, newRecords({ bestStage: 2, bestStreak: 6 }));
  assert.equal(stopped.shards, 10 + g.view.result.shards);
  assert.deepEqual([stopped.scores.normal[0], stopped.scores.dopa[0]], [one.scores, zero()], '途中で終わった回でも、済んだ面のスコアは残る');
  assert.ok(one.scores[0] > 0);

  const full = handRun('normal', []);
  const ten = playAll(full, stopped, 10);
  const after = plain(HAND.progress.addRun(ten.progress, full.state).progress);
  assert.deepEqual(after.records, newRecords({ clears: 1, bestStage: 10, bestStreak: 10 }));
  assert.deepEqual(after.scores.normal[0], higher(one.scores, ten.scores));
  assert.equal(HAND.progress.view(after).scores.normal, sumOfList(higher(one.scores, ten.scores)));

  // ドパモードは、記録（クリア回数・面・れんぞく）を変えない。スコアはドパモードの側にだけ残る
  const dopa = handRun('dopa', []);
  let last = null;
  for (const before of [newProgress(0), after]) {
    const run = handRun('dopa', []);
    const done = playAll(run, before, 10);
    const r = plain(HAND.progress.addRun(done.progress, run.state));
    assert.equal(r.progress.shards, before.shards + run.view.result.shards);
    assert.deepEqual(r.progress.records, before.records);
    assert.equal(HAND.progress.view(r.progress).scores.dopa, sumOfList(done.scores));
    assert.equal(HAND.progress.view(r.progress).scores.normal, HAND.progress.view(before).scores.normal);
    last = { progress: r.progress, scores: done.scores };
  }
  // 低いスコアでは、記録は下がらない
  dopa.out(0);
  dopa.act({ type: 'next' });
  const low = handRun('dopa', [TEN]);
  playSegments(low, [2, 2, 2, 2, 2]);
  assert.ok(low.view.clear.score > 0);
  const big = { ...last.progress, scores: { ...last.progress.scores, dopa: [[9000, ...last.progress.scores.dopa[0].slice(1)]] } };
  assert.equal(HAND.progress.addStars(big, low.state).progress.scores.dopa[0][0], 9000);
  low.act({ type: 'giveUp' });
  assert.deepEqual(plain(HAND.progress.addRun(big, low.state).progress.scores), plain(big.scores));
});

// 保存の形は D-062・docs/api.md 11.6節（format 2。stage-plan.md 8節）。前の版の run と records.bestScore は、T-505 で消した（11.8節）
test('7節「保存」（D-062・D-069・D-071）：キーは dopablock.v1。残すのは、かけら・記録（模型はかけらから計算）・面ごとの★とスコア・前のクリアのスコア・音の設定・始めのアイテム・モードごとの途中の回・最後のモードだけ', () => {
  assert.equal(Dopa.config.storage.key, 'dopablock.v1');
  const run = E.create({ seed: 3, mode: 'normal' });
  const runs = { normal: E.create({ seed: 4, mode: 'normal', island: 1 }), dopa: E.create({ seed: 5, mode: 'dopa', island: 1, stage: 4 }) };
  const stars = { normal: [[4, 3, 2, 1, 0, 0, 0, 0, 0, 0]], dopa: [[3, 3, 3, 3, 3, 3, 3, 3, 3, 4]] };
  const scores = { normal: [[4100, 3000, 2000, 1000, 0, 0, 0, 0, 0, 0]], dopa: [[10, 20, 30, 40, 50, 60, 70, 80, 90, 100]] };
  const shown = { normal: [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0]], dopa: [[10, 20, 30, 40, 50, 60, 70, 80, 90, 95]] };
  const progress = { ...newProgress(1234, { clears: 2, bestStage: 8, bestStreak: 41 }), stars, scores, shown };
  const rest = { sound: false, startItems: ['bomb'], runs, mode: 'dopa' };
  const data = { format: 2, progress, ...rest, extra: '残さないもの' };
  const saved = JSON.parse(S.serialize(data));
  assert.deepEqual(Object.keys(saved).sort(), ['format', 'mode', 'progress', 'runs', 'sound', 'startItems']);
  assert.deepEqual(Object.keys(saved.progress).sort(), ['records', 'scores', 'shards', 'shown', 'stars']);
  assert.deepEqual(Object.keys(saved.progress.records).sort(), ['bestStage', 'bestStreak', 'clears']);
  const back = plain(S.parse(S.serialize(data)));
  assert.equal(back.broken, false);
  assert.deepEqual(back.data, { format: 2, progress: plain(progress), ...plain(rest) });
  // 前の版の format 2 に残っている run と records.bestScore は、読み飛ばす。書き直すと消え、ほかは残る
  const older = { ...saved, run, progress: { ...saved.progress, records: { ...saved.progress.records, bestScore: { normal: 34000, dopa: 2100 } } } };
  const read2 = S.parse(JSON.stringify(older));
  assert.deepEqual([read2.broken, plain(read2.data)], [false, back.data]);
  assert.deepEqual(JSON.parse(S.serialize(read2.data)), saved);
  // 前の保存（format 1）からは、かけら・音・始めのアイテムと、途中の回で消した分のかけら（D-071(3)）。記録・★・途中の回は始めの値。
  // 前の版の回は v が4（ここでは、いまの回の v を4にして、消した数を入れる）。面の途中は 30＋7、面の終わりは、回に入った30だけ。
  // その回の盤はもう入っていないので、盤は見ずに、版・型・数の範囲だけを見る（D-072(1)）。数の上限は、通常8面のマス306 × 4倍＝1224 と、盤のマス48
  const oldSave = (old) => JSON.stringify({ format: 1, progress: { shards: 50, records: { clears: 1, bestStage: 8, bestStreak: 9 } }, sound: false, startItems: ['rocket'], run: old });
  const mid = { ...plain(run), v: 4, shards: { stage: 7, run: 30 } };
  const counts = (stage, total) => ({ ...mid, shards: { stage, run: total } });
  for (const [name, saved1, shards] of [
    ['途中', mid, 87], ['面の終わり', { ...mid, phase: 'clear' }, 80], ['結果に着いた回', { ...mid, phase: 'result' }, 50], ['回なし', null, 50],
    ['盤が読めなくても足す', { ...mid, board: null }, 87], ['数がちょうど上限', counts(48, 1224), 50 + 48 + 1224],
    ['版がちがう', { ...mid, v: 3 }, 50], ['版がない', { ...mid, v: undefined }, 50], ['モードがおかしい', { ...mid, mode: 'x' }, 50],
    ['局面がおかしい', { ...mid, phase: 'x' }, 50], ['かけらがない', { ...mid, shards: null }, 50], ['かけらが文字', counts('7', 30), 50],
    ['かけらが負', counts(-1, 30), 50], ['かけらが小数', counts(7, 1.5), 50], ['面のかけらが上限をこえる', counts(49, 30), 50],
    ['回のかけらが上限をこえる', counts(7, 1225), 50], ['回が文字', 'run', 50], ['回が配列', [mid], 50],
  ]) {
    const old = S.parse(oldSave(saved1));
    assert.equal(old.broken, false, name);
    assert.deepEqual(plain(old.data), { ...plain(S.empty()), progress: { ...plain(S.empty().progress), shards }, sound: false, startItems: ['rocket'] }, name);
    assert.equal(S.parse(S.serialize(old.data)).data.progress.shards, shards, `${name}：書いて読み直しても足さない`);
  }
  const blank = () => ({ normal: [Array(10).fill(0)], dopa: [Array(10).fill(0)] });
  assert.deepEqual(plain(S.empty().progress), { ...newProgress(0), stars: blank(), scores: blank(), shown: blank() });
  // 記録の一部がない形は、ないものだけ0
  const part = S.parse('{"format":2,"progress":{"shards":50,"records":{"clears":1,"bestStage":8,"bestStreak":9}},"sound":true}');
  assert.equal(part.broken, false);
  assert.deepEqual(plain(part.data.progress.records), newRecords({ clears: 1, bestStage: 8, bestStreak: 9 }));
  assert.deepEqual(plain(part.data.startItems), [], '始めのアイテムがない形');
  // 選んだ始めのアイテムがおかしければ、そこだけ捨てる（どちらの版でも）
  for (const format of [1, 2]) {
    for (const bad of ['"bomb"', '["sword"]', '["bomb","bomb","bomb","bomb"]']) {
      const read = S.parse(`{"format":${format},"progress":{"shards":7},"startItems":${bad}}`);
      assert.deepEqual([read.broken, plain(read.data.startItems), read.data.progress.shards], [false, [], 7], `${format} ${bad}`);
    }
  }
  // 知らない版は読まない
  for (const format of [0, 3, '2', null]) {
    const read = S.parse(JSON.stringify({ ...plain(data), format }));
    assert.deepEqual([read.broken, plain(read.data)], [true, plain(S.empty())], `format ${format}`);
  }
});

test('7節「保存」：面の盤の割り当て（盤・向き・色）が決まりとちがう回と、前の版の回は捨てて、かけらと記録は残す（H-016。T-505 からは、色の入れ替えをしない）', () => {
  const run = plain(E.create({ seed: 3, mode: 'normal' }));
  const read = (r) => S.parse(S.serialize({ ...S.empty(), progress: newProgress(99, { clears: 3 }), runs: { normal: r, dopa: null } }));
  assert.ok(read(run).data.runs.normal);
  const same = structuredClone(run);
  same.boards[0].colors = { red: 'red', blue: 'red', yellow: 'red' };
  const missing = structuredClone(run);
  delete missing.boards[0].colors;
  // まだ入っていない面の割り当て（いまの盤の形の確かめには引っかからない）
  const later = structuredClone(run);
  later.boards[1].colors = { red: 'blue', blue: 'red', yellow: 'yellow', green: 'green' };
  const flipped = structuredClone(run);
  flipped.boards[9].flip = true;
  const swapped = structuredClone(run);
  swapped.boards[9].id = 'n002';
  for (const [name, bad] of Object.entries({ same, missing, later, flipped, swapped, old: { ...run, v: run.v - 1 } })) {
    const got = read(bad);
    assert.deepEqual([got.broken, got.data.runs.normal, got.data.progress.shards, got.data.progress.records.clears], [false, null, 99, 3], name);
  }
});

test('7節「続きから」：途中で保存して読み直しても、そのあとの出来事と結果が同じ（かけら・手数・評価・スコア・もらうアイテム）', () => {
  const rng = Dopa.rng.create('spec-save');
  let reloads = 0;
  let clears = 0;
  for (let seed = 0; seed < 12; seed += 1) {
    const mode = seed % 3 ? 'normal' : 'dopa';
    deal.use(`spec save ${seed}`); // 回ごとに、材料の盤から引き直す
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
      if (v.phase === 'clear' || rng.int(4) === 0) {
        const read = S.parse(S.serialize({ ...S.empty(), runs: { normal: null, dopa: null, [mode]: b }, mode }));
        assert.equal(read.broken, false);
        assert.ok(read.data.runs[mode], `seed ${seed} ${i}手め：途中の回が捨てられた（${v.phase}）`);
        b = read.data.runs[mode];
        reloads += 1;
        if (v.phase === 'clear') {
          assert.deepEqual(plain(E.view(b).clear), plain(v.clear), `seed ${seed}：読み直した面の終わり`);
          clears += 1;
        }
      }
      const ra = E.apply(a, action);
      const rb = E.apply(b, action);
      assert.deepEqual(plain(rb.events), plain(ra.events), `seed ${seed} ${i}手め`);
      a = ra.state;
      b = rb.state;
    }
    assert.deepEqual(plain(E.view(b)), plain(E.view(a)), `seed ${seed}`);
  }
  assert.ok(reloads > 200 && clears > 20, `${reloads} ${clears}`);
  deal.use(null);
});
