// 模型の絵（企画書7節「かけらと模型」。docs/api.md 9節の [data-model]）。結果・タイトル・図鑑で同じものを使う。
//
// 絵は、色ブロックのかけら（部品）の一覧。並びの順に、下から積み上がる。部品はどれも、つやのある丸い角の形（上に突起は付けない）。
// まだの所は影で見える。どこまでできたかは、エンジンの have / need から決める（画面でかけらを足さない）。
//   ui.models.draw(m)       … m は Dopa.progress.view().models の1つ（{ key, label, need, have, done }）。[data-model] の付いた絵を返す
//   ui.models.set(node, have, pop) … 絵の進みを have にする。pop：新しく出た部品が、はねて入る。増えた部品の数を返す
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});
  var el = ui.kit.el;

  // かんらんしゃの輪（まん中 8, 6.95）。どちらも n は上から右回りに45度ずつ。
  // cabin：輪の n の所の、窓のあるゴンドラ。rim：n と次のゴンドラのあいだの、輪のかけら（7つめの数は n）
  var HUB = [8, 6.95];
  function onRim(r, turn) { return [HUB[0] + r * Math.sin((turn * Math.PI) / 4), HUB[1] - r * Math.cos((turn * Math.PI) / 4)]; }
  function cabin(color, n) {
    var c = onRim(5.4, n);
    return [color, round2(c[0] - 1.35), round2(c[1] - 1.25), 2.7, 2.6, 'cabin'];
  }
  // 両はしをどれだけあけるか。先に置いたゴンドラの上へ、のらないように
  function rimCut(n) { return [[5, 6, 7].indexOf(n) < 0 ? 0.2 : n === 7 ? 0.39 : 0.29, n > 2 ? 0.2 : n ? 0.29 : 0.39]; }
  function rim(n) {
    var cut = rimCut(n);
    var ends = [onRim(5.75, n + cut[0]), onRim(5.75, n + 1 - cut[1]), onRim(4.75, n + cut[0]), onRim(4.75, n + 1 - cut[1])];
    var range = function (i) {
      var list = ends.map(function (p) { return p[i]; });
      var low = Math.min.apply(null, list);
      return [round2(low), round2(Math.max.apply(null, list) - low)];
    };
    return ['y', range(0)[0], range(1)[0], range(0)[1], range(1)[1], 'rim', n];
  }

  // 部品：[色, x, y, 幅, 高さ, 形]。16×16 の中。色は r 赤・b 青・y 黄・g 緑。
  // 形：なし＝丸い角の四角、n・s・e・w＝その側が丸い、nw など＝その角だけが丸い、o＝丸、'/'・'\\'＝坂、'^'＝三角、
  //     eye＝目、dot＝黒い点、cheek＝ほっぺ、leanr・leanl＝右・左へかたむいた柱（7つめの数は太さ）、funnel＝上が広いえんとつの口、cabin＝窓のあるゴンドラ、rim＝輪のかけら
  var PARTS = {
    house: [
      ['g', 0.6, 14.3, 4.9, 1.5, 'w'], ['g', 5.5, 14.3, 5, 1.5], ['g', 10.5, 14.3, 4.9, 1.5, 'e'],
      ['y', 2.4, 11.9, 2.1, 2.4], ['y', 4.5, 11.9, 2.1, 2.4], ['y', 9.4, 11.9, 2.1, 2.4], ['y', 11.5, 11.9, 2.1, 2.4],
      ['r', 6.6, 9.9, 2.8, 4.4, 'n'],
      ['y', 2.4, 9.5, 1.5, 2.4], ['b', 3.9, 9.5, 2.7, 2.4], ['b', 9.4, 9.5, 2.7, 2.4], ['y', 12.1, 9.5, 1.5, 2.4],
      ['y', 2.4, 7.5, 3.7, 2], ['y', 6.1, 7.5, 3.8, 2.2], ['y', 9.9, 7.5, 3.7, 2],
      ['b', 10.8, 1.5, 1.9, 4.6],
      ['r', 0.7, 5, 3.3, 2.6, '/'], ['r', 4, 5, 4, 2.6], ['r', 8, 5, 4, 2.6], ['r', 12, 5, 3.3, 2.6, '\\'],
      ['r', 3.7, 2.4, 3.3, 2.6, '/'], ['r', 7, 2.4, 2, 2.6], ['r', 9, 2.4, 3.3, 2.6, '\\'],
      ['r', 6.6, 0.9, 2.8, 1.7, '^'],
    ],
    dinosaur: [
      ['g', 3.7, 12.5, 2.2, 3.3, 's'], ['g', 9, 12.5, 2.2, 3.3, 's'], ['g', 6, 12.1, 1.9, 2.7, 's'],
      ['y', 4.4, 10.5, 2.5, 2.4, 'sw'], ['y', 6.9, 10.5, 2.5, 2.4], ['y', 9.4, 10.5, 2.4, 2.4, 'se'],
      ['g', 2.4, 9.8, 2.2, 2.5, 'sw'], ['g', 0.3, 9.4, 2.3, 2.1, 'sw'], ['g', 0.2, 7.4, 1.5, 2.2, 'n'],
      ['g', 2.9, 7.9, 2.5, 2.6, 'nw'], ['g', 5.4, 7.7, 2.5, 2.8], ['g', 7.9, 7.7, 2.2, 2.8], ['g', 10.1, 7.9, 2.5, 2.6, 'se'],
      ['r', 3.4, 6.2, 1.9, 1.9, '^'], ['r', 5.4, 5.7, 2, 2.2, '^'], ['r', 7.5, 5.9, 1.9, 2, '^'],
      ['g', 10.2, 5.9, 2.4, 2.1], ['g', 10.2, 3.9, 2.4, 2.1],
      ['r', 8.6, 3.9, 1.7, 1.9, '/'],
      ['g', 9.8, 0.6, 3, 3.4, 'nw'], ['g', 12.7, 0.8, 3, 3.2, 'e'],
      ['r', 8.4, 1.4, 1.5, 1.8, '/'],
      ['e', 11.5, 1, 1.7, 1.7, 'eye'], ['r', 11.2, 2.75, 1.3, 0.8, 'cheek'], ['k', 14.5, 1.5, 0.5, 0.5, 'dot'],
    ],
    rocket: [
      ['r', 7, 14.3, 2, 1.6, 'v'], ['y', 5.5, 12.9, 2, 2, 's'], ['y', 8.5, 12.9, 2, 2, 's'], ['r', 7, 12.9, 2, 1.7],
      ['b', 5.5, 11.6, 5, 1.4, 's'],
      ['r', 2, 11.6, 2.8, 2.6, 'sw'], ['r', 11.2, 11.6, 2.8, 2.6, 'se'],
      ['r', 2, 9, 2.8, 2.6, '/'], ['r', 11.2, 9, 2.8, 2.6, '\\'],
      ['y', 4.8, 9.6, 2.2, 2.1, 'sw'], ['y', 7, 9.6, 2, 2.1], ['y', 9, 9.6, 2.2, 2.1, 'se'],
      ['y', 4.5, 7.4, 1.8, 2.2], ['y', 9.7, 7.4, 1.8, 2.2],
      ['y', 4.5, 5.2, 1.8, 2.2], ['y', 9.7, 5.2, 1.8, 2.2],
      ['b', 6, 5.5, 4, 4, 'o'],
      ['g', 4.7, 3.9, 3.3, 1.5], ['g', 8, 3.9, 3.3, 1.5],
      ['r', 4.7, 1.9, 2.1, 2, '/'], ['r', 6.8, 1.9, 2.4, 2], ['r', 9.2, 1.9, 2.1, 2, '\\'],
      ['r', 6.7, 0, 2.6, 2, '^'],
    ],
    castle: [
      ['g', 0.2, 14.4, 5.2, 1.4, 'w'], ['g', 5.4, 14.4, 5.2, 1.4], ['g', 10.6, 14.4, 5.2, 1.4, 'e'],
      ['y', 4.6, 12.1, 1.9, 2.3], ['y', 9.5, 12.1, 1.9, 2.3],
      ['r', 6.5, 10.4, 3, 4, 'n'],
      ['b', 1, 11.8, 3.7, 2.6], ['b', 11.3, 11.8, 3.7, 2.6],
      ['y', 4.6, 9.7, 1.9, 2.4], ['y', 9.5, 9.7, 1.9, 2.4],
      ['b', 1, 9.2, 3.7, 2.6], ['b', 11.3, 9.2, 3.7, 2.6],
      ['y', 5.9, 8.2, 4.2, 2.2],
      ['b', 1, 6.6, 3.7, 2.6], ['b', 11.3, 6.6, 3.7, 2.6],
      ['y', 4.7, 7.1, 1.5, 1.5], ['y', 9.8, 7.1, 1.5, 1.5],
      ['y', 6, 5.9, 4, 2.4],
      ['r', 0.2, 3.3, 5.3, 3.4, '^'], ['r', 10.5, 3.3, 5.3, 3.4, '^'],
      ['r', 5.4, 2.7, 5.2, 3.3, '^'],
      ['y', 1.95, 8, 1.8, 2.3, 'n'], ['y', 12.25, 8, 1.8, 2.3, 'n'],
      ['b', 7.25, 6.3, 1.5, 1.9, 'n'],
      ['g', 7.6, 0.3, 3.2, 1.7, 'flag'],
    ],
    whale: [
      ['g', 0.2, 13.8, 3.9, 1.9, 'n'], ['g', 4.1, 13.8, 3.9, 1.9, 'n'], ['g', 8, 13.8, 3.9, 1.9, 'n'], ['g', 11.9, 13.8, 3.9, 1.9, 'n'],
      ['y', 1.3, 11.6, 2.9, 2.3, 'sw'], ['y', 4.2, 11.6, 2.7, 2.5], ['y', 6.9, 11.6, 2.7, 2.5], ['b', 9.6, 11.2, 2.9, 2.7, 'se'],
      ['b', 0.5, 9, 2.4, 2.7], ['b', 2.9, 9, 2.5, 2.7], ['b', 5.4, 9, 2.5, 2.7], ['b', 7.9, 9, 2.3, 2.7], ['b', 10.2, 8.9, 2.5, 2.5, 'se'],
      ['b', 0.5, 6.3, 2.7, 2.8, 'nw'], ['b', 3.2, 5.9, 2.7, 3.2], ['b', 5.9, 6.3, 2.9, 2.8, 'ne'],
      ['b', 11.6, 7.1, 2.1, 2.7, 'se'], ['b', 11.9, 5.3, 1.8, 2],
      ['b', 9.7, 3.3, 3.1, 2.3, 'leafl'], ['b', 12.7, 3.3, 3.1, 2.3, 'leafr'],
      ['e', 2.2, 8.2, 1.8, 1.8, 'eye'], ['r', 1.5, 10.2, 1.5, 0.9, 'cheek'],
      ['b', 4.1, 3.8, 1.3, 2.2], ['b', 1.6, 1.6, 2.8, 2.4, 'n'], ['b', 5.1, 1.6, 2.8, 2.4, 'n'],
      ['b', 6.4, 10.4, 2.5, 2.3, 's'],
    ],
    robot: [
      ['r', 3.7, 14, 3.6, 1.8, 'n'], ['r', 8.7, 14, 3.6, 1.8, 'n'],
      ['b', 4.7, 12.3, 1.9, 1.8], ['b', 9.4, 12.3, 1.9, 1.8],
      ['y', 4, 10.3, 2.6, 2.1, 'sw'], ['y', 6.6, 10.3, 2.8, 2.1], ['y', 9.4, 10.3, 2.6, 2.1, 'se'],
      ['r', 0.6, 10.5, 2.4, 2.2, 'o'], ['r', 13, 10.5, 2.4, 2.2, 'o'],
      ['b', 0.9, 8.3, 1.8, 2.3], ['b', 13.3, 8.3, 1.8, 2.3],
      ['y', 4, 7.7, 1.8, 2.6], ['g', 5.8, 7.7, 4.4, 2.6], ['y', 10.2, 7.7, 1.8, 2.6],
      ['b', 0.9, 6.9, 3.1, 1.7, 'nw'], ['b', 12, 6.9, 3.1, 1.7, 'ne'],
      ['r', 6.9, 6.5, 2.2, 1.3],
      ['b', 3.2, 4.3, 3.2, 2.4, 'sw'], ['b', 6.4, 4.3, 3.2, 2.4], ['b', 9.6, 4.3, 3.2, 2.4, 'se'],
      ['r', 2, 3.3, 1.3, 2.2, 'w'], ['r', 12.7, 3.3, 1.3, 2.2, 'e'],
      ['b', 3.2, 1.9, 4.8, 2.5, 'nw'], ['b', 8, 1.9, 4.8, 2.5, 'ne'],
      ['e', 4.5, 2.9, 2.4, 2.4, 'eye'], ['e', 9.1, 2.9, 2.4, 2.4, 'eye'],
      ['y', 7.6, 1.1, 0.8, 1], ['y', 7.1, 0, 1.8, 1.5, 'o'],
    ],
    train: [
      ['g', 0.2, 14.6, 5.2, 1.3, 'w'], ['g', 5.4, 14.6, 5.2, 1.3], ['g', 10.6, 14.6, 5.2, 1.3, 'e'],
      ['b', 2.2, 11.8, 2.9, 2.9, 'o'], ['b', 5.6, 10.2, 4.5, 4.5, 'o'], ['b', 10.6, 10.2, 4.5, 4.5, 'o'],
      ['y', 3.05, 12.65, 1.2, 1.2, 'o'], ['y', 7, 11.6, 1.7, 1.7, 'o'], ['y', 12, 11.6, 1.7, 1.7, 'o'],
      ['r', 0, 11, 2.3, 3.2, '/'],
      ['y', 1, 9.6, 4.7, 1.4, 'w'], ['y', 5.7, 9.6, 4.8, 1.4], ['y', 10.5, 9.6, 5, 1.4, 'e'],
      ['r', 1.3, 7.6, 2.8, 2, 'sw'], ['r', 4.1, 7.6, 2.8, 2], ['r', 6.9, 7.6, 2.8, 2],
      ['b', 9.7, 7.1, 2.7, 2.5], ['b', 12.4, 7.1, 2.7, 2.5],
      ['r', 1.3, 5.6, 2.8, 2, 'nw'], ['r', 4.1, 5.6, 2.8, 2], ['r', 6.9, 5.6, 2.8, 2],
      ['b', 9.7, 3.4, 1.4, 3.7], ['b', 13.7, 3.4, 1.4, 3.7], ['y', 11.1, 3.4, 2.6, 3.7],
      ['y', 6, 4.1, 2.3, 1.6, 'n'], ['b', 2.4, 2.4, 2, 3.3],
      ['g', 9, 1.9, 3.4, 1.6, 'nw'], ['g', 12.4, 1.9, 3.4, 1.6, 'ne'],
      ['y', 1.6, 0.6, 3.6, 2, 'funnel'],
    ],
    // 輪とゴンドラは、上の数（45度ずつ）で場所を決める
    wheel: [
      ['g', 1.6, 14.4, 4.3, 1.5, 'w'], ['g', 5.9, 14.4, 4.2, 1.5], ['g', 10.1, 14.4, 4.3, 1.5, 'e'],
      ['b', 3.5, 11, 3.2, 3.5, 'leanr', 1.4], ['b', 9.3, 11, 3.2, 3.5, 'leanl', 1.4],
      rim(3), rim(4), cabin('r', 4),
      ['b', 5.3, 7.2, 3.3, 3.9, 'leanr', 1.4], ['b', 7.4, 7.2, 3.3, 3.9, 'leanl', 1.4],
      cabin('g', 3), cabin('g', 5),
      rim(2), rim(5),
      ['r', 6.6, 5.55, 2.8, 2.8, 'o'],
      ['y', 3.2, 6.5, 3.5, 0.9], ['y', 9.3, 6.5, 3.5, 0.9],
      cabin('b', 2), cabin('b', 6),
      rim(1), rim(6), ['y', 7.55, 2.3, 0.9, 3.4],
      cabin('g', 1), cabin('g', 7),
      rim(0), rim(7), cabin('r', 0),
    ],
  };
  // 影だけに足す四角（部品のすき間から、影に穴があかないように）
  var FILL = {
    house: [2.5, 7, 11, 7.5], dinosaur: [4, 8.5, 7, 3], rocket: [5.5, 4.5, 5, 8.5], castle: [2, 6.5, 12, 8], whale: [1.5, 8, 8, 4.5], robot: [4.5, 3, 7, 9],
    train: [2, 6, 12.5, 5], wheel: [7, 6, 2, 2],
  };
  var COLOR = { r: 'red', b: 'blue', y: 'yellow', g: 'green' };

  // 角の丸みを決めて、四角の道を作る。rs：[左上, 右上, 右下, 左下]
  function box(x, y, w, h, rs) {
    return 'M' + (x + rs[0]) + ' ' + y + 'H' + (x + w - rs[1]) + 'a' + rs[1] + ' ' + rs[1] + ' 0 0 1 ' + rs[1] + ' ' + rs[1] +
      'V' + (y + h - rs[2]) + 'a' + rs[2] + ' ' + rs[2] + ' 0 0 1 ' + -rs[2] + ' ' + rs[2] +
      'H' + (x + rs[3]) + 'a' + rs[3] + ' ' + rs[3] + ' 0 0 1 ' + -rs[3] + ' ' + -rs[3] +
      'V' + (y + rs[0]) + 'a' + rs[0] + ' ' + rs[0] + ' 0 0 1 ' + rs[0] + ' ' + -rs[0] + 'z';
  }
  var CORNERS = { cabin: [2, 3], n: [0, 1], s: [2, 3], e: [1, 2], w: [0, 3], nw: [0], ne: [1], se: [2], sw: [3], o: [0, 1, 2, 3] };
  function round2(n) { return Math.round(n * 100) / 100; }
  // 輪のかけらの道。out・into：外と内の半径、inset：両はしをさらにあける分
  function ringPiece(n, out, into, inset) {
    var cut = rimCut(n);
    var from = n + cut[0] + inset;
    var to = n + 1 - cut[1] - inset;
    var at = function (r, turn) { return onRim(r, turn).map(round2).join(' '); };
    return 'M' + at(out, from) + 'A' + out + ' ' + out + ' 0 0 1 ' + at(out, to) + 'L' + at(into, to) + 'A' + into + ' ' + into + ' 0 0 0 ' + at(into, from) + 'z';
  }
  function outline(p) {
    var x = p[1];
    var y = p[2];
    var w = p[3];
    var h = p[4];
    var points = {
      '/': [[x, y + h], [x + w, y], [x + w, y + h]],
      '\\': [[x, y], [x + w, y + h], [x, y + h]],
      '^': [[x, y + h], [x + w / 2, y], [x + w, y + h]],
      v: [[x, y], [x + w, y], [x + w / 2, y + h]],
      flag: [[x, y], [x + w, y + h * 0.5], [x + 0.5, y + h], [x + 0.5, y + h + 1.3], [x, y + h + 1.3]],
      leafl: [[x, y], [x + w * 0.7, y + h * 0.1], [x + w, y + h], [x + w * 0.3, y + h * 0.9]],
      leafr: [[x + w, y], [x + w * 0.3, y + h * 0.1], [x, y + h], [x + w * 0.7, y + h * 0.9]],
      funnel: [[x, y], [x + w, y], [x + w * 0.74, y + h], [x + w * 0.26, y + h]],
      leanr: [[x, y + h], [x + w - p[6], y], [x + w, y], [x + p[6], y + h]],
      leanl: [[x, y], [x + p[6], y], [x + w, y + h], [x + w - p[6], y + h]],
    }[p[5]];
    if (p[5] === 'rim') return ringPiece(p[6], 5.75, 4.75, 0);
    if (points) return 'M' + points.map(function (q) { return round2(q[0]) + ' ' + round2(q[1]); }).join('L') + 'z';
    var soft = Math.min(0.45, w / 2, h / 2);
    var list = CORNERS[p[5]] || [];
    var big = Math.min(list.length > 1 ? Math.min(w, h) / 2 : Math.min(w, h) * 0.85, 9);
    if (list.length === 2 && 'ns'.indexOf(p[5]) >= 0) big = Math.min(w / 2, h * 0.9);
    if (list.length === 2 && 'ew'.indexOf(p[5]) >= 0) big = Math.min(h / 2, w * 0.9);
    return box(x, y, w, h, [0, 1, 2, 3].map(function (i) { return round2(list.indexOf(i) >= 0 ? big : soft); }));
  }

  // 部品1つの絵。つやは、上のふちの白いすじ
  function part(p, grads) {
    var x = p[1];
    var y = p[2];
    var w = p[3];
    var h = p[4];
    if (p[5] === 'eye') {
      var r = w / 2;
      return '<g class="part"><circle class="eye" cx="' + (x + r) + '" cy="' + (y + r) + '" r="' + r + '"/><circle class="pupil" cx="' + round2(x + r) + '" cy="' + round2(y + r * 1.08) + '" r="' + round2(r * 0.62) + '"/><circle class="glint" cx="' + round2(x + r * 1.25) + '" cy="' + round2(y + r * 0.78) + '" r="' + round2(r * 0.24) + '"/></g>';
    }
    if (p[5] === 'dot') return '<g class="part"><circle class="pupil" cx="' + (x + w / 2) + '" cy="' + (y + h / 2) + '" r="' + w / 2 + '"/></g>';
    if (p[5] === 'cheek') return '<g class="part"><ellipse class="cheek" cx="' + (x + w / 2) + '" cy="' + (y + h / 2) + '" rx="' + w / 2 + '" ry="' + h / 2 + '"/></g>';
    var skin = '<g class="part" data-color="' + COLOR[p[0]] + '"><path class="skin" fill="url(#' + grads + p[0] + ')" d="' + outline(p) + '"/>';
    if (p[5] === 'rim') return skin + '<path class="gloss" d="' + ringPiece(p[6], 5.52, 5.3, 0.1) + '"/></g>';
    if (p[5] === 'cabin') return skin + '<rect class="gloss" x="' + round2(x + 0.5) + '" y="' + round2(y + 0.55) + '" width="' + round2(w - 1) + '" height="0.85" rx="0.25"/></g>';
    var slope = { '/': [0.62, 0.48, 0.25], '^': [0.42, 0.45, 0.16], '\\': [0.15, 0.3, 0.25], v: [0.3, 0.15, 0.4], flag: [0.15, 0.25, 0.3], leafl: [0.22, 0.15, 0.35], leafr: [0.45, 0.15, 0.35], funnel: [0.16, 0.12, 0.6], leanr: [0.62, 0.12, 0.2], leanl: [0.18, 0.12, 0.2] }[p[5]];
    var pad = 'nw,n,w,o,sw'.split(',').indexOf(p[5]) >= 0 && p[5] !== 'sw' ? 0.3 : 0.18;
    var shine = slope || [pad, 0.16, 1 - pad - ('ne,n,e,o'.split(',').indexOf(p[5]) >= 0 ? 0.3 : 0.18)];
    var sh = Math.min(0.42, h * 0.2);
    return skin +
      '<rect class="gloss" x="' + round2(x + w * shine[0]) + '" y="' + round2(y + Math.max(0.28, h * shine[1])) + '" width="' + round2(w * shine[2]) + '" height="' + round2(sh) + '" rx="' + round2(sh / 2) + '"/></g>';
  }

  var count = 0; // 1つのページに何枚あっても、色の名前がぶつからないように
  function draw(m) {
    var name = 'mg' + ++count;
    var list = PARTS[m.key];
    var node = el('div', { class: 'model', 'data-model': m.key, 'data-need': m.need, role: 'img', 'aria-label': m.label });
    node.innerHTML = '<svg viewBox="-0.3 -0.3 16.6 16.6" aria-hidden="true"><defs>' +
      Object.keys(COLOR).map(function (c) {
        return '<linearGradient id="' + name + c + '" x1="0" y1="0" x2="0.25" y2="1" data-color="' + COLOR[c] + '"><stop class="hi" offset="0"/><stop class="mid" offset="0.45"/><stop class="mid" offset="0.75"/><stop class="lo" offset="1.15"/></linearGradient>';
      }).join('') +
      '</defs><path class="shade" d="' + list.filter(function (p) { return COLOR[p[0]] && p[5] !== 'cheek'; }).map(outline).join('') + box.apply(null, FILL[m.key].concat([[0, 0, 0, 0]])) + '"/>' +
      list.map(function (p) { return part(p, name); }).join('') + '</svg>';
    set(node, m.have);
    return node;
  }

  // いくつの部品が見えるか。1つでもかけらがあれば1個は見え、全部そろうのは完成のときだけ
  function shown(total, have, need) {
    if (have <= 0) return 0;
    if (have >= need) return total;
    return Math.max(1, Math.min(total - 1, Math.floor((total * have) / need)));
  }

  function set(node, have, pop) {
    var need = Number(node.getAttribute('data-need'));
    var parts = node.querySelectorAll('.part');
    var n = shown(parts.length, have, need);
    var more = 0;
    for (var i = 0; i < parts.length; i++) {
      var on = i < n;
      if (on && !parts[i].classList.contains('on')) {
        more++;
        parts[i].classList.toggle('pop', Boolean(pop));
      }
      parts[i].classList.toggle('on', on);
    }
    node.setAttribute('data-have', have);
    if (have >= need) node.setAttribute('data-done', '');
    else node.removeAttribute('data-done');
    return more;
  }

  ui.models = { draw: draw, set: set, shown: shown, parts: PARTS };
})();
