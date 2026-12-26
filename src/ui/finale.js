// 全部クリアのお祝い（企画書6節。docs/api.md 9節の画面 finale）と、結果のお祝いの飾り。
//
// - 流れ：ため（盤が片付く）→ この回で消した面の数のメダルが、ドレミで1つずつ灯る → ばーん（字・虹・花火・紙ふぶき）→ あと2回の山とスコア → 結果。
//   かけらと記録は、ここへ来る前に入っている（src/ui/saved.js）。ここは何も足さない
// - 描くのは view.result の面の数・評価の並び・スコアだけ。時刻は ui.timing().finale
// - 花火・虹・粒・光は party.js のもの（粒の数と光の回数の上限も同じ）。粒は、字・メダル・スコアの後ろを飛ぶ（z-index は finale.css）
// - かんむり・メダル・紙ふぶきは自作の形
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});
  var kit = ui.kit;
  var el = kit.el;

  // ドパモードは、ひらがなとカタカナだけ
  var WORDS = {
    normal: { all: '面 ぜんぶ 消したよ！', score: 'スコア', more: 'つぎの ステージは つくっているよ', next: 'タップで次へ' },
    dopa: { all: 'めん ぜんぶ けしたよ！', score: 'スコア', more: 'つぎの ステージは つくっているよ', next: 'タップで つぎへ' },
  };
  var CLEAR = 'クリア！';

  var jobs = [];
  function at(ms, fn) { jobs.push(setTimeout(fn, ms)); }

  function svg(cls, box, inside) {
    var node = el('span', { class: cls, 'aria-hidden': 'true' });
    node.innerHTML = '<svg viewBox="0 0 ' + box + '">' + inside + '</svg>';
    return node;
  }
  function crown() {
    return svg('crown', '64 48', '<path class="crown-gold" d="M8 40 4 14l14 10L32 5l14 19 14-10-4 26z"/><path class="crown-band" d="M8 36h48l-1 8H9z"/>' +
      '<circle class="crown-red" cx="32" cy="29" r="4.5"/><circle class="crown-blue" cx="17.5" cy="31" r="3"/><circle class="crown-blue" cx="46.5" cy="31" r="3"/>' +
      '<circle class="crown-tip" cx="4.5" cy="13" r="3.5"/><circle class="crown-tip" cx="32" cy="5" r="4"/><circle class="crown-tip" cx="59.5" cy="13" r="3.5"/>');
  }
  // メダル：二またのリボンと、波形のふちの丸
  var COIN = (function () {
    var d = '';
    for (var i = 0; i < 24; i++) {
      var r = i % 2 ? 25 : 29;
      d += (i ? 'L' : 'M') + (32 + r * Math.cos((i * Math.PI) / 12)).toFixed(1) + ' ' + (30 + r * Math.sin((i * Math.PI) / 12)).toFixed(1);
    }
    return '<path class="coin-tail" d="M17 44 9 70l10-4 6 8 7-22 7 22 6-8 10 4-8-26z"/><path class="coin-rim" d="' + d + 'z"/><circle class="coin-face" cx="32" cy="30" r="20.5"/><path class="coin-shine" d="M17 26a16 16 0 0 1 13-12"/>';
  })();

  function medal(stage, key) {
    var grade = Dopa.config.rating.grades.filter(function (g) { return g.key === key; })[0];
    return el('div', { class: 'fin-medal', 'data-grade': key }, [
      el('span', { class: 'fin-slot', 'aria-hidden': 'true' }),
      el('div', { class: 'fin-coin' }, [svg('coin', '64 76', COIN), el('b', { text: String(stage) }), kit.stars(grade.stars)]),
    ]);
  }

  // ---- お祝い ----
  // 1行めはステージの名前。面の数がいくつでも、メダルは5つずつ並ぶ。
  // o：{ still: 見本, before: いままで出ていた画面, done: 結果へ }
  function enter(root, view, o) {
    var r = view.result;
    var w = WORDS[view.mode];
    var T = ui.timing().finale;
    var first = r.stages - r.grades.length + 1; // 1つめの評価の面（途中の面から始めた回は、1でない）
    var medals = r.grades.map(function (key, i) { return medal(first + i, key); });
    var title = el('h1', { class: 'fin-title', 'aria-label': view.islandLabel + ' ' + CLEAR }, [view.islandLabel, CLEAR].map(function (line) {
      return el('span', { class: 'fin-line', 'data-nowrap': true }, line.split('').map(function (c) { return el('span', { class: c === ' ' ? 'gap' : null, text: c }); }));
    }));
    var number = el('b', { 'data-nowrap': true });
    var openAt = o.still ? 0 : performance.now() + ui.timing().guard; // 札を送った連打が、お祝いを飛ばさないように
    var dom = {
      app: root,
      sky: el('div', { class: 'fin-sky', 'aria-hidden': 'true' }),
      rays: el('div', { class: 'fin-rays', 'aria-hidden': 'true', 'data-allow-overflow': true }, [el('span')]),
      crown: crown(),
      title: title,
      all: el('p', { class: 'fin-all', 'data-nowrap': true, text: r.stages + w.all }),
      row: el('div', { class: 'fin-medals' }, medals),
      medals: medals,
      score: el('p', { class: 'fin-score' }, [el('span', { 'data-nowrap': true, text: w.score }), number]),
      more: view.island === view.islands ? el('p', { class: 'fin-more', 'data-nowrap': true, 'data-more': true, text: w.more }) : null, // いまできている最後のステージ
      next: el('p', { class: 'fin-next', 'data-nowrap': true, text: w.next }),
      count: function (k) {
        var n = Math.round(r.score * k);
        number.textContent = kit.number(n);
        number.setAttribute('data-score', n);
      },
    };
    root.appendChild(el('div', { class: 'screen finale', 'data-finale': view.mode, 'data-mode': view.mode, onclick: function () {
      if (performance.now() >= openAt) o.done();
    } }, [dom.sky, dom.rays, dom.crown, title, dom.all, dom.row, dom.score, dom.more, dom.next]));
    dom.count(1);
    ui.party.enter({ host: root, at: at, still: o.still });
    if (o.still) {
      draw(shoot, 0);
      draw(peak, 0);
      return;
    }
    at(T.end, o.done);
    if (T.bang) play(dom, T, o.before);
    else ui.sound.play('fanfare', { short: true }); // 動きを減らす設定：止まった絵と短い音
  }

  function draw(what, n) { ui.party.show('finale', function (p) { what(p, n); }); }

  function play(dom, T, before) {
    var rise = ui.timing().show.rise;
    // ため：盤が小さくなって消え、お祝いの色が広がる
    if (before && before.matches('.play')) tidy(dom.app, before, T.hush);
    dom.sky.animate([{ opacity: 0 }, { opacity: 1 }], { duration: T.hush, easing: 'ease-in', fill: 'backwards' });
    var late = [dom.rays, dom.crown, dom.title, dom.all, dom.score, dom.more, dom.next].filter(Boolean);
    late.forEach(function (n) { n.style.opacity = 0; });
    var show = function (n, frames, ms, delay) {
      n.style.opacity = '';
      n.animate(frames, { duration: ms, delay: delay || 0, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
    };
    // メダルは、画面のまん中で灯ってから、字に場所をゆずる
    var box = dom.app.getBoundingClientRect();
    var m = dom.row.getBoundingClientRect();
    var middle = 'translateY(' + (box.top + box.height * 0.46 - m.top - m.height / 2).toFixed(1) + 'px) scale(1.05)';
    dom.row.style.transform = middle;
    // 灯るたびに、後ろの光のすじが明るく大きくなる（期待）
    var beam = dom.rays.firstChild;
    dom.rays.animate([{ opacity: 0 }, { opacity: 0.8 }], { duration: T.medals, delay: T.hush });
    beam.animate([{ transform: 'scale(.12)' }, { transform: 'scale(.5) rotate(12deg)' }], { duration: T.medals, delay: T.hush });
    dom.medals.forEach(function (n, i) {
      n.lastChild.style.opacity = 0;
      n.firstChild.animate([{ opacity: 0 }, { opacity: 1 }], { duration: T.hush, delay: T.hush * 0.4, fill: 'backwards' });
      at(T.hush + (T.medals * i) / dom.medals.length, function () { light(dom, n, i, T.pop); });
    });

    // ばーん。花火の玉は少し前に下から上がって、ちょうどここで開く
    at(T.bang - rise, function () { draw(shoot, 0); });
    at(T.bang, function () {
      ui.sound.play('fanfare');
      ui.buzz('finale'); // 3つの山の分を、まとめて渡す（音といっしょに進む）
      draw(peak, 0);
      dom.row.style.transform = '';
      dom.row.animate([{ transform: middle }, { transform: 'translateY(0) scale(.97)', offset: 0.6 }, { transform: 'none' }], { duration: T.pop, easing: 'ease-out' });
      show(dom.rays, [{ opacity: 0.8 }, { opacity: 1 }], T.pop);
      beam.animate([{ transform: 'scale(.5) rotate(12deg)' }, { transform: 'scale(1) rotate(20deg)', offset: 0.1 }, { transform: 'scale(1) rotate(52deg)' }], { duration: T.end - T.bang, fill: 'forwards' });
      show(dom.title, [{ transform: 'scale(.15)', opacity: 0 }, { transform: 'scale(1.16)', opacity: 1, offset: 0.5 }, { transform: 'scale(.97)', opacity: 1, offset: 0.78 }, { transform: 'none', opacity: 1 }], T.pop);
      show(dom.crown, [{ transform: 'translateY(-90px) rotate(-24deg)', opacity: 0 }, { transform: 'translateY(7px) scale(1.1,.86)', opacity: 1, offset: 0.6 }, { transform: 'translateY(-9px) rotate(5deg)', offset: 0.8 }, { transform: 'none', opacity: 1 }], T.pop * 1.5, T.pop * 0.4);
      show(dom.all, [{ transform: 'scaleX(.1)', opacity: 0 }, { transform: 'none', opacity: 1 }], T.pop * 0.7, T.pop);
      wavy(dom.title, T.pop * 1.6);
    });
    T.peaks.forEach(function (ms, i) {
      at(ms - rise, function () { draw(shoot, i + 1); });
      at(ms, function () {
        draw(peak, i + 1);
        dom.medals.forEach(function (n, k) { hop(n, k * 35, -12); });
        wavy(dom.title, 0);
        if (i) hop(dom.crown, 0, -14);
      });
    });

    // スコアが数え上がり、さいごの山で決まる
    var last = T.peaks[T.peaks.length - 1];
    dom.count(0);
    var step = function (ms) {
      dom.count((ms - T.score) / (last - T.score));
      if (ms < last) at(Math.min(T.tick, last - ms), function () { step(Math.min(last, ms + T.tick)); });
    };
    at(T.score, function () {
      show(dom.score, [{ transform: 'scale(.5)', opacity: 0 }, { transform: 'scale(1.06)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }], T.pop * 0.7);
      step(T.score);
    });
    at(last, function () {
      [dom.more, dom.next].filter(Boolean).forEach(function (n) { show(n, [{ opacity: 0 }, { opacity: 1 }], T.pop); });
      dom.score.animate([{ transform: 'none' }, { transform: 'scale(1.14)', offset: 0.35 }, { transform: 'none' }], { duration: T.pop, easing: 'ease-out' });
    });
  }

  function hop(node, delay, up) {
    node.animate([{ transform: 'none' }, { transform: 'translateY(' + up + 'px) scale(1.05)', offset: 0.4 }, { transform: 'none' }], { duration: 340, delay: delay, easing: 'ease-in-out' });
  }
  // 字が、左から順にはねる
  function wavy(title, delay) {
    title.querySelectorAll('.fin-line span').forEach(function (n, i) { hop(n, delay + i * 45, -16); });
  }

  // メダルが1つ灯る：ぽんとはじけて、星が散る
  function light(dom, node, i, ms) {
    var coin = node.lastChild;
    ui.sound.play('medal', { n: i + 1 });
    coin.style.opacity = '';
    coin.animate([{ transform: 'translateY(16px) scale(.2)', opacity: 0 }, { transform: 'translateY(-14px) scale(1.28)', opacity: 1, offset: 0.35 }, { transform: 'translateY(2px) scale(.94)', offset: 0.7 }, { transform: 'none', opacity: 1 }], { duration: ms, easing: 'ease-out' });
    var a = dom.app.getBoundingClientRect();
    var b = coin.firstChild.getBoundingClientRect();
    var at = { x: b.left - a.left + b.width / 2, y: b.top - a.top + b.height * 0.4 };
    ui.party.show('finale', function (p) {
      p.wave(at, 'yellow', b.width * 3, 0.7);
      var list = [];
      for (var k = 0; k < 7; k++) {
        var turn = (k / 7) * Math.PI * 2 + i;
        var x = Math.cos(turn) * b.width;
        var y = Math.sin(turn) * b.width;
        list.push({ kind: 'star', color: k % 2 ? 'yellow' : p.colors[i % 4], size: 17 * p.u, x: at.x, y: at.y, ms: 460, frames: [[0, 0, 0.3, 0, 1, 0, 'ease-out'], [x, y, 1.1, 60, 1, 0.55], [x * 1.15, y * 1.15 + 12, 0.2, 120, 0]] });
      }
      p.scatter(list);
    });
  }

  // いままでの画面が、小さくなって消える（写しなので、押しても何も起きない）
  function tidy(root, before, ms) {
    var copy = before.cloneNode(true);
    [copy].concat(Array.prototype.slice.call(copy.querySelectorAll('*'))).forEach(function (n) {
      ['data-board', 'data-block', 'data-exit', 'data-tap', 'data-item', 'data-moves', 'data-streak', 'data-clear', 'data-score', 'data-primary', 'data-confirm', 'data-go', 'data-stage-stars', 'data-nowrap'].forEach(function (k) { n.removeAttribute(k); });
    });
    var box = el('div', { class: 'fin-before', 'aria-hidden': 'true', 'data-allow-overflow': true }, [copy]);
    root.insertBefore(box, root.firstChild);
    box.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(.72)', opacity: 0 }], { duration: ms, easing: 'ease-in', fill: 'both' });
    at(ms, function () { if (box.parentNode) box.parentNode.removeChild(box); });
  }

  // ---- 山 ----
  // 花火は、画面の下の両はしから上がって、端から端まで開く。山ごとに場所がちがう
  var SKIES = [
    [[0.14, 0.1], [0.86, 0.12], [0.5, 0.04], [0.08, 0.5], [0.93, 0.52]],
    [[0.3, 0.08], [0.94, 0.3], [0.06, 0.28], [0.74, 0.9], [0.24, 0.92]],
    [[0.12, 0.14], [0.88, 0.14], [0.5, 0.05], [0.95, 0.72], [0.05, 0.72]],
  ];
  function shoot(p, n) {
    [0, 1].forEach(function (side) {
      var list = SKIES[n].filter(function (s, i) { return i % 2 === side; });
      p.fireworks({ x: p.size.w * (side ? 0.9 : 0.1), y: p.size.h }, list.length, p.looks.slice(n + side).concat(p.looks), n % 2 ? ['heart', 'star'] : ['star', 'dot'], list, 1.25);
    });
  }
  function peak(p, n) {
    var spot = { x: p.size.w / 2, y: p.size.h * 0.24 };
    p.flash(['rays', 'rainbow', 'rays'][n], spot);
    p.colors.slice(n ? 2 : 0).forEach(function (c, i) { p.wave(spot, c, p.reach(spot) * (2.2 - i * 0.4), 0.55); });
    if (!n) p.bow({ x: p.size.w / 2, y: p.size.h * 0.5 }, Math.max(1.7, (p.size.h * 0.86) / p.size.w), 3000);
    cannon(p, [34, 16, 26][n]);
  }
  // 紙ふぶき：下の両はしから吹き上がって、画面いっぱいに散り、ひらひら落ちる
  function cannon(p, count) {
    var list = [];
    for (var i = 0; i < count; i++) {
      var side = i % 2;
      var from = side ? p.size.w + 8 : -8;
      var to = ((i + p.rnd()) / count) * p.size.w; // 端から端まで
      var top = p.size.h * (0.04 + p.rnd() * 0.72);
      var x = to - from;
      var y = top - p.size.h;
      var turn = 160 + p.rnd() * 200;
      list.push({
        kind: i % 7 === 3 ? 'star' : 'paper', color: p.colors[(i + (i >> 2)) % 4], size: (28 + p.rnd() * 20) * p.u, x: from, y: p.size.h,
        ms: 1900 + p.rnd() * 700,
        frames: [[0, 0, 0.5, 0, 1, 0, 'cubic-bezier(.1,.75,.3,1)'], [x, y, 1.1, turn, 1, 0.3, 'ease-in'], [x + p.swing(40), y + p.size.h * 0.2, 1, turn * 1.8, 1, 0.65, 'linear'], [x + p.swing(60), y + p.size.h * 0.46, 0.8, turn * 2.7, 0]],
      });
    }
    p.scatter(list);
  }

  // ---- 結果のお祝いの飾り ----
  // 光のすじと、止まった紙ふぶき。いつも同じ形で、場所は取らない
  function dress() {
    var seed = 11;
    var rnd = function () { return (seed = (seed * 16807) % 2147483647) / 2147483647; };
    var bits = [];
    for (var i = 0; i < 52; i++) {
      var bit = el('span', { class: i % 6 === 5 ? 'dress-dot' : 'dress-bit', 'data-color': ['red', 'yellow', 'blue', 'green'][i % 4] });
      var x = (i * 38.2 + rnd() * 9) % 97;
      var y = Math.pow(rnd(), 1.5) * (x > 13 && x < 83 ? 5 : 84); // 字のある、まん中には置かない
      bit.style.cssText = 'left:' + x.toFixed(1) + '%;top:' + y.toFixed(1) + '%;transform:rotate(' + Math.round(rnd() * 180) + 'deg) skewX(' + Math.round(rnd() * 30) + 'deg)';
      bits.push(bit);
    }
    return el('div', { class: 'dress', 'aria-hidden': 'true', 'data-allow-overflow': true }, [el('div', { class: 'dress-rays' })].concat(bits));
  }
  // お祝いから結果へ：お祝いの色が、すっと引く
  function fade(root, before) {
    var ms = ui.timing().finale.leave;
    if (!ms || !before || !before.matches('.finale')) return;
    var veil = el('div', { class: 'fin-sky fin-veil', 'aria-hidden': 'true' });
    root.appendChild(veil);
    veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'ease-out', fill: 'both' }).onfinish = function () { if (veil.parentNode) veil.parentNode.removeChild(veil); };
  }

  ui.finale = {
    enter: enter,
    crown: crown,
    dress: dress,
    fade: fade,
    // 画面を離れるとき：予約・演出の層・これから鳴る音を、全部やめる
    leave: function () {
      if (!jobs.length) return;
      jobs.forEach(clearTimeout);
      jobs = [];
      ui.party.clear();
      ui.sound.hush();
    },
  };
})();
