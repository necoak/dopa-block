'use strict';
// 企画書から書いたテスト（持ち主：qa）。
//
// 期待値は `docs/game-design.md` の3・4・6・7節の文章だけから決める（盤を手で組み、こうなるはず、を先に書く）。
// 数字は企画書の表から写す（config.js から読まない。config と企画書が食い違ったら、ここが落ちて知らせる）。
// 呼び方（関数の名前・引数・イベントの形）は docs/api.md 2.5節・3節・5〜7節。
//
// 範囲は M1（通常3面・ドパモード3面、ハンマーとバクダン）。持ち手数・取り消し・ロケット・リール・かけらは M2 で足す。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine } = require('../helpers/engine.js');
const { keyOf, outAll, solve } = require('./solver.js');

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
  for (const mode of ['normal', 'dopa']) {
    for (let stage = 1; stage <= 3; stage += 1) {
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
// 7節「アイテム」（ハンマーとバクダン。ロケットは M2）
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
// 4節「盤の用意」と6節の表（M1 の6面）。tools/boards.mjs を使わずに数え直す
// ==========================================================================
const trialNormal = () => plain(Dopa.config.trial.normal.boards).map((id) => boards.normal.find((d) => d.id === id));
const trialDopa = () => plain(Dopa.config.trial.dopa.boards).map((id) => boards.dopa.find((d) => d.id === id));
const openIds = (b) => Array.from(b.blocks, (k) => k.id).filter((id) => Array.from(B.reach(b, id)).some((p) => p.exit));
const tinyShare = (d) => d.blocks.filter((b) => b[3] === 1 && b[4] === 1).length / d.blocks.length;

// `node tools/boards.mjs --check` が出した解き方（[id, x, y]）。盤を入れ替えたら、ここも写し直す
const REPORTED = {
  n004: [[10,2,3],[2,0,1],[7,2,0],[8,4,3],[9,3,5],[12,2,0],[13,2,0],[0,3,0],[1,3,3],[3,2,0],[4,0,1],[5,2,0],[6,3,0],[10,4,3],[11,0,3],[14,2,0]],
  n005: [[9,3,3],[11,4,3],[0,3,0],[3,2,5],[4,0,4],[5,2,2],[7,4,2],[9,3,0],[10,0,4],[11,3,0],[12,0,4],[1,3,0],[2,2,0],[6,3,3],[8,4,2]],
  n006: [[6,4,6],[3,4,5],[14,2,5],[2,3,4],[8,3,0],[9,3,4],[13,3,5],[14,3,0],[15,5,3],[0,3,0],[3,4,0],[4,5,4],[6,2,6],[11,5,3],[12,4,3],[1,3,0],[5,1,5],[7,3,0],[10,1,5]],
};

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
// 3節「れんぞく」・6節・7節：進行の層。手で組んだ盤を、試作の面の代わりに入れて遊ぶ
// ==========================================================================
function handGame(normal, dopa) {
  const D = loadEngine();
  for (const [mode, list] of [['normal', normal], ['dopa', dopa]]) {
    const made = list.map((d, i) => ({ id: `${mode[0]}-hand${i}`, w: 5, h: 6, setups: 0, par: null, ...d }));
    D.boards[mode].splice(0, D.boards[mode].length, ...made);
    D.config.trial[mode].boards.splice(0, 3, ...made.map((d) => d.id));
  }
  return D.engine;
}
const column = (n) => [[1, 0], [2, 0], [1, 1], [2, 1], [1, 2], [2, 2]].slice(0, n).map(([x, y]) => ['red', x, y, 1, 1]);
const TWO_EXITS = [['red', 'top', 1, 2], ['green', 'bottom', 2, 3]];
const eventTypes = (r) => Array.from(r.events, (e) => e.type);

test('3節「れんぞく」：出すたびに1増え、置き直すと0。断られた操作・元のマス・アイテムでは変わらず、面をまたいで続き、5の倍数で big', () => {
  const H = handGame(
    [
      { exits: TWO_EXITS, blocks: [...column(4), ['green', 0, 3, 1, 1]] },
      { exits: TWO_EXITS, blocks: column(6) },
      { exits: TWO_EXITS, blocks: column(4) },
    ],
    [{ exits: TWO_EXITS, blocks: column(1) }, { exits: TWO_EXITS, blocks: column(1) }, { exits: TWO_EXITS, blocks: column(1) }],
  );
  let s = H.create({ seed: 1, mode: 'normal', from: { stage: 1, items: { hammer: 2 } } });
  assert.deepEqual(plain(H.view(s).streak), { now: 0, best: 0 });

  const act = (action, want, now) => {
    const r = H.apply(s, action);
    const label = JSON.stringify(action);
    assert.deepEqual(eventTypes(r), want, label);
    s = r.state;
    assert.equal(H.view(s).streak.now, now, `${label}：れんぞく`);
    return plain(r.events);
  };
  const move = (id, x, y) => ({ type: 'move', id, to: { x, y } });
  const refused = (action, now) => {
    const r = H.apply(s, action);
    assert.equal(r.events[0].type, 'rejected', JSON.stringify(action));
    assert.equal(r.state, s);
    assert.equal(H.view(s).streak.now, now);
    return r.events[0].reason;
  };
  const OUT = ['blockMoved', 'blockOut'];

  let ev = act(move(0, 1, 0), OUT, 1);
  assert.deepEqual([ev[1].n, ev[1].big], [1, false]);
  assert.equal(refused(move(4, 0, 3), 1), 'samePlace'); // 元のマスに戻した引き
  act(move(4, 0, 4), ['blockMoved'], 0); // れんぞく1で途切れる：知らせは出さない
  act(move(1, 2, 0), OUT, 1);
  act(move(2, 1, 0), OUT, 2);
  ev = act(move(4, 0, 3), ['blockMoved', 'streakBroken'], 0);
  assert.equal(ev[1].count, 2);
  act(move(3, 2, 0), OUT, 1);
  // 断られる操作では変わらない
  assert.equal(refused(move(4, 5, 0), 1), 'unreachable');
  assert.equal(refused({ type: 'item', item: 'hammer', x: 4, y: 5 }, 1), 'noTarget');
  assert.equal(refused({ type: 'item', item: 'rocket', x: 0, y: 3, dir: 'row' }, 1), 'noItem');
  assert.equal(refused({ type: 'tap', id: 4 }, 1), 'phase'); // 通常はタップで出さない
  assert.equal(refused({ type: 'next' }, 1), 'phase');
  assert.equal(H.view(s).moves.used, 6, '出さずに置いた手も1手。断られた操作は0手');
  // アイテムで壊しても、れんぞくは変わらない。手数も増えない
  ev = act({ type: 'item', item: 'hammer', x: 0, y: 3 }, ['itemUsed', 'blockBroken', 'stageCleared'], 1);
  assert.equal(ev[1].last, true);
  assert.equal(H.view(s).moves.used, 6);
  assert.equal(H.view(s).clear.bestStreak, 2);

  // 次の面に続く
  act({ type: 'next' }, ['stageStarted'], 1);
  const big = [];
  const stage2 = [[0, 1], [1, 2], [2, 1], [3, 2], [4, 1], [5, 2]];
  stage2.forEach(([id, x], i) => {
    const events = act(move(id, x, 0), i < 5 ? OUT : [...OUT, 'stageCleared'], i + 2);
    assert.equal(events[1].n, i + 2);
    if (events[1].big) big.push(events[1].n);
  });
  act({ type: 'next' }, ['stageStarted'], 7);
  stage2.slice(0, 4).forEach(([id, x], i) => {
    const events = act(move(id, x, 0), i < 3 ? OUT : [...OUT, 'stageCleared'], i + 8);
    if (events[1].big) big.push(events[1].n);
  });
  // 最後の面も、まず「面の終わり」。閉じると回が終わる（docs/api.md 4節の進み方）
  ev = act({ type: 'next' }, ['runEnded'], 11);
  assert.deepEqual([ev[0].cleared, ev[0].stage, ev[0].reason], [true, 3, 'allClear']);
  assert.deepEqual(big, [5, 10], '5の倍数だけが big');
  const v = H.view(s);
  assert.deepEqual(plain(v.streak), { now: 11, best: 11 });
  assert.deepEqual(
    [v.phase, v.result.cleared, v.result.stage, v.result.stages, v.result.blocksLeft, v.result.bestStreak, v.result.movesUsed],
    ['result', true, 3, 3, 0, 11, 16],
  );
});

test('3節・6節：ドパモードはタップで続く。出られないタップでは変わらず、引いて置き直すと0', () => {
  const exits = [['red', 'top', 1, 2], ['blue', 'right', 2, 2]];
  // 3=(0,5) は青(1,5) と青(0,4) に囲まれて動けない
  const blocks = [['red', 1, 0, 1, 1], ['red', 1, 1, 1, 1], ['blue', 0, 4, 1, 1], ['red', 0, 5, 1, 1], ['blue', 1, 5, 1, 1], ['blue', 4, 5, 1, 1]];
  const one = { exits: TWO_EXITS, blocks: column(1) };
  const H = handGame([one, one, one], [{ exits, blocks }, one, one]);
  let s = H.create({ seed: 1, mode: 'dopa' });
  const tap = (id) => {
    const r = H.apply(s, { type: 'tap', id });
    s = r.state;
    return r;
  };
  assert.deepEqual(eventTypes(tap(0)), ['blockMoved', 'blockOut']);
  assert.ok(H.view(s).board.blocks.some((k) => k.id === 1), 'くっついた同じ色は残る');
  assert.deepEqual(eventTypes(tap(1)), ['blockMoved', 'blockOut']);
  const kept = s;
  assert.deepEqual(eventTypes(tap(3)), ['tapBlocked']);
  assert.equal(s, kept, '出られないタップは何も変えない');
  assert.equal(H.view(s).streak.now, 2);
  assert.equal(tap(2).events[1].n, 3);
  const r = H.apply(s, { type: 'move', id: 5, to: { x: 4, y: 4 } });
  assert.deepEqual(eventTypes(r), ['blockMoved', 'streakBroken']);
  assert.equal(r.events[1].count, 3);
  assert.deepEqual(plain(H.view(r.state).streak), { now: 0, best: 3 });
});

test('6節：ドパモードは 5×6・3色で、アイテムは何回使っても減らない。言葉はひらがなとカタカナだけ', () => {
  for (let stage = 1; stage <= 3; stage += 1) {
    const v = E.view(E.create({ seed: 1, mode: 'dopa', from: { stage } }));
    assert.deepEqual([v.board.w, v.board.h, v.board.exits.length], [5, 6, 3]);
    assert.equal(v.moves.left, null, '手数を数えない');
    for (const text of [v.modeLabel, ...v.items.map((i) => i.label)]) assert.match(text, /^[ぁ-んァ-ヶー]+$/, text);
  }
  let s = E.create({ seed: 1, mode: 'dopa' });
  for (let i = 0; i < 6; i += 1) {
    const [k] = E.view(s).board.blocks;
    s = E.apply(s, { type: 'item', item: i % 2 ? 'bomb' : 'hammer', x: k.x, y: k.y }).state;
    if (E.view(s).phase === 'clear') s = E.apply(s, { type: 'next' }).state;
    assert.ok(E.view(s).items.every((it) => it.infinite && it.left === null && it.usable));
  }
});

test('7節：通常のアイテムは数に限りがあり、使っても手数は増えない。壊れるものがなければ使ったことにしない', () => {
  const s = E.create({ seed: 1, mode: 'normal' });
  // M1 の始まりは、ハンマー1つとバクダン1つ（docs/backlog.md Q-4。企画書7節のハンマー1つは M2）
  assert.deepEqual(plain(E.view(s).items).map((i) => [i.key, i.left, i.infinite]), [['hammer', 1, false], ['bomb', 1, false]]);
  const v = E.view(s);
  const covered = (x, y) => v.board.blocks.some((k) => x >= k.x && x < k.x + k.w && y >= k.y && y < k.y + k.h);
  let empty = null;
  for (let y = 0; y < v.board.h && !empty; y += 1) for (let x = 0; x < v.board.w && !empty; x += 1) if (!covered(x, y)) empty = { x, y };
  const none = E.apply(s, { type: 'item', item: 'hammer', ...empty });
  assert.deepEqual([eventTypes(none), none.state === s], [['rejected'], true]);
  const [k] = v.board.blocks;
  const r = E.apply(s, { type: 'item', item: 'hammer', x: k.x, y: k.y });
  assert.equal(eventTypes(r)[0], 'itemUsed');
  assert.deepEqual([E.view(r.state).moves.used, E.view(r.state).items[0].left], [0, 0]);
  const [next] = E.view(r.state).board.blocks;
  const again = E.apply(r.state, { type: 'item', item: 'hammer', x: next.x, y: next.y });
  assert.deepEqual([eventTypes(again), again.events[0].reason], [['rejected'], 'noItem']);
});
