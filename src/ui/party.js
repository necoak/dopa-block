// 画面全体の演出（ほめ言葉のれんぞく9個めから、面の評価の言葉）。docs/decisions.md D-039・D-041(10)。
//
// - 層 [data-show] は #app いっぱい。出ているあいだだけ作り、指は通す。後ろ（光と虹）・まん中（粒）・手前（大きな字）の3枚で、
//   面の終わりの札（.card）は、まん中と手前のあいだに来る（z-index は play.css）。だから、粒は札の数字にかからない
// - どの演出も、いま出したブロックの出口（spot）から広がる。粒は速く飛んで画面のふちにたまり、盤の上に長くとどまらない
// - 動かすのは transform と opacity だけ。長さ・量・濃さは ui.timing().show（動きを減らす設定では null で、何も出ない）
// - 見本では、いちばん開いた瞬間の形で止める（乱数も固定）
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});
  var doc = globalThis.document;
  var el = ui.kit.el;

  // host：#app、at：予約（play.js。画面を移ると切れる）、still：見本か
  var host = null;
  var at = null;
  var still = false;
  var layer = null; // { root, back, mid, front }
  var S = null; // 長さと量
  var size = { w: 0, h: 0 };
  var lights = []; // 画面全体の明るさが変わった時刻（この1秒の分）
  var said = -1e9; // 前に大きな字が盤に重なった時刻
  var seed = 1;
  var round = 0; // clear のたびに増える。前の演出の予約（あとから開く花火など）が、消したあとに動かないように

  function later(ms, fn) {
    var mine = round;
    at(ms, function () { if (mine === round) fn(); });
  }

  function open(kind) {
    if (!layer) {
      layer = { back: el('div', { class: 'party-back' }), mid: el('div', { class: 'party-mid' }), front: el('div', { class: 'party-front' }) };
      layer.root = el('div', { class: 'party', 'aria-hidden': 'true', 'data-allow-overflow': '' }, [layer.back, layer.mid, layer.front]);
      host.appendChild(layer.root);
      size = { w: layer.root.clientWidth, h: layer.root.clientHeight };
    }
    layer.root.setAttribute('data-show', kind);
  }
  function close() {
    if (layer && layer.root.parentNode) layer.root.parentNode.removeChild(layer.root);
    layer = null;
  }
  function clear() {
    round++;
    close();
  }
  // 終わった分を片付け、何も残っていなければ層ごと消す
  function drop(nodes) {
    nodes.forEach(function (n) { if (n.parentNode) n.parentNode.removeChild(n); });
    if (layer && !layer.back.firstChild && !layer.mid.firstChild && !layer.front.firstChild) close();
  }

  function rnd() {
    if (!still) return Math.random();
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  function swing(n) { return (rnd() - 0.5) * 2 * n; }
  function u() { return size.w / 390; } // 画面の幅に合わせた大きさ

  // 動かす。見本では、rest 番めの形で止める。終わる時刻を返す
  function run(node, frames, opts, rest) {
    if (still) {
      var f = frames[rest];
      node.style.transform = f.transform;
      node.style.opacity = f.opacity;
      return 0;
    }
    node.animate(frames, Object.assign({ fill: 'both' }, opts));
    return opts.duration + (opts.delay || 0);
  }
  function form(x, y, more) { return 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0) ' + more; }

  // ---- 粒 ----
  // 絵は自作（24×24 の中）。puff は「ほっ」の息
  var PATHS = {
    heart: 'M12 20.5C5.4 15.8 3 12.4 3 8.9A4.8 4.8 0 0 1 12 6.7 4.8 4.8 0 0 1 21 8.9C21 12.4 18.6 15.8 12 20.5z',
    star: 'M12 3l2.7 5.9 6.4.7-4.8 4.3 1.4 6.3L12 17l-5.7 3.2 1.4-6.3-4.8-4.3 6.4-.7z',
    puff: 'M7 18.500a4.200 4.200 0 0 1-.6-8.300 5.600 5.600 0 0 1 10.700-1.200 4.800 4.800 0 0 1 .4 9.500z',
    dot: 'M12 5a7 7 0 1 0 0 14 7 7 0 1 0 0-14z',
    paper: 'M4.5 7.5h15v9h-15z', // 紙ふぶき
  };
  var molds = {};
  function mold(kind) {
    if (!molds[kind]) {
      molds[kind] = el('span', { class: 'spark spark-' + kind });
      molds[kind].innerHTML = '<svg viewBox="0 0 24 24"><path d="' + PATHS[kind] + '"/></svg>';
    }
    return molds[kind].cloneNode(true);
  }
  var COLORS = ['red', 'yellow', 'blue', 'green'];

  // ひとまとまりの粒を置く。list：[{ kind, color, size, x, y（始めの中心）, frames(px) → [[dx, dy, scale, rotate, opacity, offset, easing]…], ms, delay }]。
  // 画面全体で S.most 個まで。あふれたら、いちばん古いものから消す
  function scatter(list, rest) {
    var end = 0;
    var bunch = doc.createDocumentFragment();
    var nodes = list.map(function (p) {
      var node = mold(p.kind);
      node.setAttribute('data-color', p.color);
      node.style.cssText = 'left:' + (p.x - p.size / 2).toFixed(1) + 'px;top:' + (p.y - p.size / 2).toFixed(1) + 'px;width:' + p.size.toFixed(1) + 'px;height:' + p.size.toFixed(1) + 'px';
      bunch.appendChild(node);
      end = Math.max(end, run(node, p.frames.map(function (f) {
        var o = { transform: form(f[0], f[1], 'scale(' + f[2].toFixed(2) + ') rotate(' + Math.round(f[3]) + 'deg)' + (p.kind === 'paper' ? ' rotateX(' + Math.round(f[3] * 1.7) + 'deg)' : '')), opacity: f[4] };
        if (f[5]) o.offset = f[5];
        if (f[6]) o.easing = f[6];
        return o;
      }), { duration: p.ms, delay: p.delay || 0 }, rest === undefined ? 1 : rest));
      return node;
    });
    layer.mid.appendChild(bunch);
    while (layer.mid.childNodes.length > S.most) layer.mid.removeChild(layer.mid.firstChild);
    if (!still) later(end, function () { drop(nodes); });
  }

  // 画面のふちの点。k は0〜1（左上から時計回り）
  function rim(k) {
    var d = (((k % 1) + 1) % 1) * 2 * (size.w + size.h);
    if (d < size.w) return { x: d, y: 0 };
    d -= size.w;
    if (d < size.h) return { x: size.w, y: d };
    d -= size.h;
    if (d < size.w) return { x: size.w - d, y: size.h };
    return { x: 0, y: size.h - (d - size.w) };
  }

  // spot から、画面のふちをぐるりと目がけて飛び散る。ふちの近くでふくらんで、外へ抜けて消える
  function spray(spot, count, kinds, colors, big) {
    var list = [];
    for (var i = 0; i < count; i++) {
      var to = rim((i + rnd() * 0.8) / count);
      var px = (20 + rnd() * 18) * u() * big;
      var dx = to.x - spot.x;
      var dy = to.y - spot.y;
      var turn = swing(200);
      var near = 1 - (px * 0.75 + rnd() * 16) / Math.max(60, Math.sqrt(dx * dx + dy * dy)); // ふちの少し手前
      list.push({
        kind: kinds[i % kinds.length], color: colors[i % colors.length], size: px, x: spot.x, y: spot.y,
        ms: S.fly * (0.85 + rnd() * 0.3), delay: rnd() * 60,
        frames: [[0, 0, 0.3, 0, 1, 0, 'cubic-bezier(.1,.75,.3,1)'], [dx * near, dy * near, 1.15, turn, 1, 0.5, 'ease-in'], [dx * near * 1.03, dy * near * 1.03 + 40 * u(), 0.3, turn * 1.5, 0]],
      });
    }
    scatter(list);
  }

  // 花火ひとつ。spot から玉が飛んで、着いた所で輪になって開き、少し落ちて消える
  // grow：大きさの倍率
  function firework(spot, p, order, colors, kinds, grow) {
    var wait = order * S.rocket;
    var r = S.bloom * u() * (grow || 1);
    if (!still) {
      scatter([{
        kind: 'dot', color: colors[0], size: 20 * u(), x: spot.x, y: spot.y, ms: S.rise, delay: wait,
        frames: [[0, 0, 1.2, 0, 1, 0, 'cubic-bezier(.2,.6,.5,1)'], [p.x - spot.x, p.y - spot.y, 0.6, 0, 1, 0.95], [p.x - spot.x, p.y - spot.y, 0, 0, 0]],
      }]);
    }
    var burst = function () {
      open(layer ? layer.root.getAttribute('data-show') : '');
      var list = [];
      for (var i = 0; i < S.petals; i++) {
        var turn = (i / S.petals) * Math.PI * 2 + order;
        var reach = r * (i % 2 ? 1 : 0.62);
        var dx = Math.cos(turn) * reach;
        var dy = Math.sin(turn) * reach;
        list.push({
          kind: kinds[i % 2 % kinds.length], color: colors[i % 2 % colors.length], size: (i % 2 ? 32 : 24) * u() * (grow || 1), x: p.x, y: p.y, ms: S.spark,
          frames: [[0, 0, 0.3, 0, 1, 0, 'cubic-bezier(.1,.8,.4,1)'], [dx, dy, 1.2, 80, 1, 0.5, 'ease-in'], [dx * 1.12, dy * 1.12 + 46 * u(), 0.25, 170, 0]],
        });
      }
      scatter(list);
      wave(p, colors[0], r * 2.6, 0.7);
    };
    if (still) burst();
    else later(wait + S.rise, burst);
  }
  // 画面の上下左右に開く花火の場所（盤と札のまん中は空ける）
  var SKY = [[0.17, 0.12], [0.85, 0.16], [0.12, 0.86], [0.88, 0.84], [0.5, 0.07], [0.06, 0.48], [0.94, 0.52]];
  function fireworks(spot, count, looks, kinds, sky, grow) {
    (sky || SKY).slice(0, count).forEach(function (p, i) {
      firework(spot, { x: p[0] * size.w, y: p[1] * size.h }, i, looks[i % looks.length], kinds, grow);
    });
  }
  var LOOKS = [['yellow', 'red'], ['blue', 'yellow'], ['red', 'yellow'], ['green', 'yellow'], ['yellow', 'blue']];

  // 画面の下（from 1）から上へ浮かぶ、または上（from 0）から下へ降る。左右の端から端まで
  function drift(from, count, kinds, colors, ms) {
    var list = [];
    for (var i = 0; i < count; i++) {
      var k = (i + rnd()) / count;
      var px = (24 + rnd() * 26) * u() * (Math.abs(k - 0.5) < 0.3 ? 0.65 : 1.1); // 盤の上を通るものは小さく
      var far = size.h * (0.55 + rnd() * 0.5) * (from ? -1 : 1);
      var sway = swing(38 * u());
      list.push({
        kind: kinds[i % kinds.length], color: colors[i % colors.length], size: px, x: k * size.w, y: from ? size.h + px * 0.6 : -px * 0.6,
        ms: ms * (0.75 + rnd() * 0.4), delay: rnd() * ms * 0.3,
        frames: [[0, 0, 0.5, 0, 1, 0, 'ease-out'], [sway, far * 0.6, 1.1, sway * 0.5, 1, 0.55, 'ease-in'], [-sway, far, 0.7, -sway * 0.5, 0]],
      });
    }
    scatter(list);
  }

  // ---- 光と虹（後ろの1枚） ----
  // 小さく描いて大きく広げる（大きな絵を持たなくて済む）
  var BASE = 240;
  // p：まん中（なければ、画面いっぱいのまま）
  function glow(cls, color, p, frames, opts, rest) {
    var node = el('span', { class: cls, 'data-color': color });
    if (p) node.style.cssText = 'left:' + (p.x - BASE / 2).toFixed(1) + 'px;top:' + (p.y - BASE / 2).toFixed(1) + 'px';
    layer.back.appendChild(node);
    var end = run(node, frames, opts, rest);
    if (!still) later(end, function () { drop([node]); });
  }
  function reach(p) { // p から、いちばん遠い角まで
    return Math.sqrt(Math.pow(Math.max(p.x, size.w - p.x), 2) + Math.pow(Math.max(p.y, size.h - p.y), 2));
  }
  // 輪がひとつ広がる
  function wave(p, color, wide, strong) {
    glow('wave', color, p, [
      { transform: 'scale(.1)', opacity: strong },
      { transform: 'scale(' + ((wide * 0.75) / BASE).toFixed(2) + ')', opacity: strong * 0.6, offset: 0.5 },
      { transform: 'scale(' + (wide / BASE).toFixed(2) + ')', opacity: 0 },
    ], { duration: S.wave, easing: 'cubic-bezier(.15,.6,.5,1)' }, 1);
  }
  // 画面全体の明るさを変えてよいか（1秒に S.lightMost 回まで、間は gap より詰めない。続けて速く出しても、ちらつかない）
  function mayLight(gap) {
    if (still) return true;
    var now = performance.now();
    lights = lights.filter(function (t) { return now - t < 1000; });
    if (lights.length >= S.lightMost || now - lights[lights.length - 1] < gap) return false;
    lights.push(now);
    return true;
  }
  // 画面全体が、p からやわらかく光る
  function flash(kind, p, gap) {
    if (!mayLight(gap === undefined ? S.lightGap : gap)) return;
    var full = 'scale(' + ((reach(p) * 2.3) / BASE).toFixed(2) + ')';
    glow('flash flash-' + kind, null, p, [
      { transform: 'scale(.3) rotate(0deg)', opacity: 0 },
      { transform: full + ' rotate(12deg)', opacity: S.light, offset: 0.3 },
      { transform: full + ' rotate(24deg)', opacity: 0 },
    ], { duration: S.flash, easing: 'ease-out' }, 1);
  }
  // 札の後ろにかかる虹。wide：直径（画面の幅の何倍か）、ms：長さ
  function bow(p, wide, ms) {
    var k = (size.w * (wide || 1.16)) / BASE;
    glow('bow', null, p, [
      { transform: 'scale(' + (k * 0.3).toFixed(2) + ')', opacity: 0 },
      { transform: 'scale(' + (k * 1.05).toFixed(2) + ')', opacity: 1, offset: 0.14 },
      { transform: 'scale(' + k.toFixed(2) + ')', opacity: 1, offset: 0.2 },
      { transform: 'scale(' + k.toFixed(2) + ')', opacity: 1, offset: 0.8 },
      { transform: 'scale(' + (k * 1.1).toFixed(2) + ')', opacity: 0 },
    ], { duration: ms || S.bow, easing: 'ease-out' }, 2);
  }

  // ---- 大きな字 ----
  // lines：行ごとの字。box：重ねる所（#app の中の { x, y, w, h }）。spot から飛び出して、frames のとおりに動く
  function yell(look, lines, box, frames, opts, rest) {
    hush();
    var most = (box.h * 0.84) / lines.length;
    var node = el('div', { class: 'yell', 'data-yell': look }, lines.map(function (text) {
      var line = el('div', { class: 'yell-line' }, text.split('').map(function (c) { return el('span', { text: c }); }));
      line.style.fontSize = Math.floor(Math.min((size.w - 14 * u()) / text.length, most, 156 * u())) + 'px';
      return line;
    }));
    node.style.cssText = 'top:' + box.y + 'px;height:' + box.h + 'px';
    layer.front.appendChild(node);
    var end = run(node, frames, opts, rest);
    if (!still) later(end, function () { drop([node]); });
  }
  function hush() {
    if (layer && layer.front.firstChild) drop([layer.front.firstChild]);
  }
  function from(spot, box, k) { return 'translate3d(' + (spot.x - size.w / 2) * k + 'px,' + (spot.y - box.y - box.h / 2) * k + 'px,0) '; }

  // ---- ほめ言葉 ----
  // call：ui.callOf の返したもの。o：{ spot, box: 盤, word: 字を大きく出すか, wide: いつもの場所の字だけで、画面の幅いっぱいになっているか }
  // 大きな字が盤に重なっている長さ（ミリ秒）を返す（いつもの場所の字は、そのあとに出る）
  function call(c, o) {
    S = still ? ui.timing(true).show : ui.timing().show;
    if (!S) return 0;
    open(c.look);
    var ms = 0;
    var now = performance.now();
    if (o.word && (c.rank || (!o.wide && now - said >= S.rest))) {
      said = now;
      ms = c.rank ? S.yell : S.yellLight;
      var ink = c.rank ? S.ink : S.inkLight;
      yell(c.look, c.lines, o.box, [
        { transform: from(o.spot, o.box, 0.8) + 'scale(.2)', opacity: 0, easing: 'cubic-bezier(.2,.9,.4,1)' },
        { transform: from(o.spot, o.box, 0) + 'scale(1.06)', opacity: ink, offset: 0.26 },
        { transform: 'translate3d(0,0,0) scale(1)', opacity: ink, offset: 0.72 },
        { transform: 'translate3d(0,' + -o.box.h * 0.45 + 'px,0) scale(.55)', opacity: 0 },
      ], { duration: ms }, 2);
    }
    if (!o.word) light(o.spot, c.n); // 面の最後の1個：すぐあとの評価の演出にゆずる
    else if (c.rank === 2) big(c.n, o.spot);
    else if (c.rank) PEAKS[c.look](o.spot);
    else light(o.spot, c.n);
    return ms;
  }
  // 山と山のあいだは軽く：粒と輪だけで、画面は光らせない
  function light(spot, n) {
    var odd = n % 2;
    spray(spot, S.few, odd ? ['heart', 'star'] : ['star', 'dot'], n % 4 < 2 ? COLORS : ['yellow', 'red', 'yellow', 'blue'], 1);
    wave(spot, COLORS[n % 4], reach(spot) * 1.5, 0.5);
  }
  var PEAKS = {
    heart: function (spot) {
      flash('heart', spot);
      wave(spot, 'red', reach(spot) * 2, S.ring);
      spray(spot, S.some, ['heart'], ['red', 'red', 'yellow'], 1.35);
      drift(1, S.some, ['heart'], ['red', 'red', 'red', 'yellow'], S.float);
    },
    rainbow: function (spot) {
      flash('rainbow', spot);
      COLORS.forEach(function (c, i) { wave(spot, c, reach(spot) * (2.2 - i * 0.35), S.ring); });
      spray(spot, S.many, ['star', 'dot', 'star', 'heart'], COLORS, 1.35);
      drift(0, S.some, ['star', 'dot'], COLORS, S.float);
    },
  };
  // 節目（10・15・20…）：花火が画面の四すみと上下左右で開き、光のすじが画面の端まで伸びる
  function big(n, spot) {
    flash('rays', spot);
    COLORS.slice(0, 3).forEach(function (c, i) { wave(spot, c, reach(spot) * (2.2 - i * 0.4), S.ring); });
    spray(spot, S.some + 6, ['star', 'heart'], COLORS, 1.7);
    fireworks(spot, n > 10 ? 6 : 5, LOOKS, n > 10 ? ['star', 'heart'] : ['star']);
  }

  // ---- 評価の言葉 ----
  // key：評価、lines：評価の言葉、o：{ spot, box: 盤, card: 札のまん中 }。札が出るまでの長さは ui.timing().cardLead[key]
  function grade(key, lines, o) {
    S = still ? ui.timing(true).show : ui.timing().show;
    if (!S) return;
    open(key);
    GRADES[key](o, lines, ui.timing().cardLead[key]);
  }
  // 大きな字が、ばーんと出て、札の頭へ吸いこまれる
  function shoutGrade(key, lines, o, lead) {
    if (still) return;
    yell(key, lines, o.box, [
      { transform: from(o.spot, o.box, 0.8) + 'scale(.2)', opacity: 0, easing: 'cubic-bezier(.2,.9,.4,1)' },
      { transform: from(o.spot, o.box, 0) + 'scale(1.08)', opacity: 1, offset: 0.28 },
      { transform: 'translate3d(0,0,0) scale(1)', opacity: 1, offset: 0.74 },
      { transform: 'translate3d(0,' + -o.box.h * 0.26 + 'px,0) scale(.5)', opacity: 0 },
    ], { duration: lead + 90 });
  }
  var GRADES = {
    best: function (o, lines, lead) {
      flash('rays', o.spot);
      bow(o.card);
      COLORS.forEach(function (c, i) { wave(o.spot, c, reach(o.spot) * (2.2 - i * 0.35), S.ring); });
      spray(o.spot, S.many, ['star', 'heart', 'star', 'dot'], COLORS, 1.5);
      fireworks(o.spot, 7, LOOKS, ['star', 'heart']);
      if (still) return;
      shoutGrade('best', lines, o, lead);
      later(S.encore, function () { // もうひと山
        open('best');
        flash('rainbow', o.card);
        drift(0, S.many, ['star', 'dot', 'heart'], COLORS, S.float);
      });
    },
    great: function (o, lines, lead) {
      flash('heart', o.spot);
      bow(o.card);
      wave(o.spot, 'red', reach(o.spot) * 2, S.ring);
      spray(o.spot, S.some, ['heart', 'star'], ['red', 'yellow'], 1.3);
      fireworks(o.spot, 4, [['red', 'yellow'], ['yellow', 'red']], ['star']);
      shoutGrade('great', lines, o, lead);
    },
    // ドキッ、ドキッとふちが迫って、字がふるえながら縮む → ほっとゆるんで、あたたかい光と息がふわっと広がる
    close: function (o, lines, lead) {
      var relief = function () {
        open('close');
        flash('warm', o.card, 0);
        wave(o.card, 'yellow', reach(o.card) * 2.1, S.ring);
        spray(o.card, S.some, ['dot', 'star'], ['yellow', 'red', 'yellow', 'green'], 1.2);
        drift(1, S.few, ['puff'], ['yellow'], S.float * 1.2);
      };
      if (still) {
        relief();
        return;
      }
      var all = lead + 100;
      var k = function (ms) { return Math.min(1, ms / all); };
      var held = function (s, x) { return 'translate3d(' + x + 'px,0,0) scale(' + s + ')'; };
      if (mayLight(0)) glow('dusk', null, null, [
        { opacity: 0 },
        { opacity: S.dusk, offset: k(lead * 0.2) },
        { opacity: S.dusk, offset: k(lead) },
        { opacity: 0 },
      ], { duration: all });
      yell('close', lines, o.box, [
        { transform: held(0.5, 0), opacity: 0 },
        { transform: held(0.96, 0), opacity: 1, offset: k(lead * 0.16) },
        { transform: held(0.8, -3), opacity: 1, offset: k(lead * 0.36) },
        { transform: held(0.92, 3), opacity: 1, offset: k(lead * 0.54) },
        { transform: held(0.72, -4), opacity: 1, offset: k(lead * 0.74) },
        { transform: held(0.7, 4), opacity: 1, offset: k(lead * 0.92) },
        { transform: held(1.12, 0), opacity: 0 },
      ], { duration: all });
      later(lead, relief);
    },
    good: function (o) {
      wave(o.spot, 'blue', reach(o.spot) * 1.7, 0.7);
      spray(o.spot, S.few, ['star', 'dot'], ['blue', 'yellow'], 1.1);
    },
    plain: function (o) {
      wave(o.spot, 'green', reach(o.spot) * 1.2, 0.5);
      spray(o.spot, S.few / 2, ['dot'], ['green', 'yellow'], 0.9);
    },
  };

  // 全部クリアのお祝い（src/ui/finale.js）が、同じ花火・虹・粒・光の上限で描く口。層を開いて、道具を渡す
  function show(kind, draw) {
    S = still ? ui.timing(true).show : ui.timing().show;
    if (!S) return;
    open(kind);
    draw({ size: size, u: u(), colors: COLORS, looks: LOOKS, rnd: rnd, swing: swing, scatter: scatter, spray: spray, fireworks: fireworks, wave: wave, flash: flash, bow: bow, reach: reach });
  }

  ui.party = {
    // プレイ画面に入ったとき
    enter: function (o) {
      clear();
      host = o.host;
      at = o.at;
      still = o.still;
      seed = 7;
      lights = [];
      said = -1e9;
    },
    wake: function () { still = false; clear(); },
    call: call,
    grade: grade,
    show: show,
    hush: hush, // 大きな字だけ消す（粒はそのまま飛び切る）
    clear: clear, // 全部消し、まだ開いていない花火なども取りやめる
  };
})();
