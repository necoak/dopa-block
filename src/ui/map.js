// 面を選ぶ画面（コードの名前は map。docs/api.md 11.7節、D-074・D-075）。ステージごとに、番号の丸と★だけの一覧。
//
// - 描くのは Dopa.progress.map と、そのモードの途中の回と、まだ作っていないステージの名前（config.islandsSoon）だけ。
//   開いているか・次はどこか・どこから始められるかを、ここで計算しない
// - 輪（data-ring）は、下の主ボタンで始まる面。開いたときは「いま」の面（data-now）にある
// - 言葉は、ひらがな・カタカナと数字だけ（モードの名前「通常」は、そのまま）
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});
  var kit = ui.kit;
  var el = kit.el;

  function word(text, cls) { return el('span', { class: cls, 'data-nowrap': true, text: text }); }
  function svg(cls, box, inside, attrs) {
    var node = el('span', Object.assign({ class: cls, 'aria-hidden': 'true' }, attrs));
    node.innerHTML = '<svg viewBox="' + box + '">' + inside + '</svg>';
    return node;
  }
  function star(cls, x, y) { return '<path class="' + cls + '" transform="translate(' + x + ' ' + y + ')" d="' + kit.star + '"/>'; }
  function same(a, b) { return a.island === b.island && a.stage === b.stage; }

  // 面1つ。at：{ island, stage }、tap：押したとき（押せない面は null）
  function stageNode(s, at, now, tap) {
    return el(tap ? 'button' : 'div', {
      type: tap ? 'button' : null,
      class: 'm-node',
      'data-stage': s.stage,
      'data-stars': value(s),
      'data-open': s.open,
      'data-cleared': s.cleared,
      'data-now': same(at, now),
      'aria-label': s.stage + 'めんめ',
      onclick: tap,
    }, [
      s.save ? svg('m-save', '0 0 18 26', '<path class="f-pole" d="M16.500 0V26"/><path class="f-cloth" d="M15.800 1.500V14L0 7.800z"/>', { 'data-save': true, 'data-saved': s.open }) : null,
    ].concat(face(s)));
  }
  // 丸の中の番号と、下の小さな★（済んだ面だけ）。結果の「ステージの スコア」でも使う
  function face(s) {
    return [
      el('b', { text: String(s.stage) }),
      s.stars ? svg('m-stars', '0 0 66 26', [0, 1, 2].map(function (i) { return star(i < s.stars ? 'on' : 'off', i * 21, i === 1 ? 3 : 0); }).join('')) : null,
    ];
  }
  function value(s) { return s.crown ? s.stars + 1 : s.stars; } // 保存の値（「さいこー！」は、★3つの次）
  // 10面とも★3つのステージの名前に付く、金の★
  function gold() { return svg('m-gold', '3 2 18 18', star('on', 0, 0), { 'data-gold-star': true }); }

  // o：{ mode, run: そのモードの途中の回か null, resume(run), start({ island, stage }), back(), still, pick: 見本で押しておく面 }
  function render(root, o) {
    var map = Dopa.progress.map(ui.saved.data.progress, o.mode);
    var run = o.run ? Dopa.engine.view(o.run) : null;
    var now = run ? { island: run.island, stage: run.stage } : map.now;
    var ring = null;
    var nodes = [];
    var many = map.islands.filter(function (i) { return i.open; }).length > 1; // 主ボタンに、ステージの名前も入れるか
    var foot = el('div', { class: 'm-foot' });
    var openAt = o.still ? 0 : performance.now() + ui.timing().guard; // タイトルのボタンの連打で、すぐ始まらないように

    function go(at) {
      if (performance.now() < openAt) return;
      if (run && same(at, now)) o.resume(o.run);
      else o.start(at);
    }

    // 輪を面 at に移して、主ボタンをその面のものにする
    function moveRing(at) {
      ring = at;
      nodes.forEach(function (n) { n.node.toggleAttribute('data-ring', same(n.at, at)); });
      var resume = run && same(at, now);
      foot.textContent = '';
      foot.appendChild(el('button', {
        type: 'button',
        class: many && run && !resume ? 'mode primary long' : 'mode primary',
        'data-primary': true,
        'data-resume': resume ? o.mode : null,
        'data-start': resume ? null : at.stage,
        'data-start-island': resume ? null : at.island,
        onclick: function () { go(ring); },
      }, [
        word(resume ? 'つづきから' : 'はじめる'),
        el('span', { class: 'mode-note', 'data-nowrap': true }, [(many ? map.islands[at.island - 1].label + '・' : '') + at.stage + 'めんめ', run && !resume ? el('span', { 'data-ends': true, text: '・つづきは おわるよ' }) : null]),
      ]));
    }

    // 通常で面 s を押したとき：「いま」の面なら輪がもどり、ほかは、そこより前のいちばん近い、始められる面へ
    function pick(island, s) {
      var at = { island: island.island, stage: s.stage };
      if (!same(at, now)) at.stage = island.stages.filter(function (x) { return x.open && x.stage <= s.stage; }).pop().stage;
      moveRing(at);
    }

    function islandNode(island) {
      var attrs = { class: 'm-island', 'data-island': island.island, 'data-open': island.open, 'data-cleared': island.cleared, 'data-gold': island.gold };
      var name = el('h2', { 'data-nowrap': true, text: island.label });
      if (!island.open) return el('section', attrs, [name]);
      var size = Dopa.config.halfStages;
      var halves = [];
      island.stages.forEach(function (s, i) {
        var at = { island: island.island, stage: s.stage };
        var can = s.cleared || s.open || same(at, now);
        var node = stageNode(s, at, now, !can ? null : o.mode === 'dopa' ? function () { go(at); } : function () {
          pick(island, s);
          ui.sound.play('pick');
        });
        nodes.push({ at: at, node: node });
        if (i % size === 0) halves.push(el('div', { class: 'm-half', 'data-half': halves.length + 1 }));
        halves[halves.length - 1].appendChild(node);
      });
      return el('section', attrs, [
        el('div', { class: 'm-name' }, [
          name,
          island.gold ? gold() : null,
          island.score ? el('p', { 'data-nowrap': true, 'data-island-score': island.score }, ['スコア ', el('b', { text: kit.number(island.score) })]) : null,
        ]),
      ].concat(halves));
    }

    var done = map.islands.every(function (i) { return i.cleared; });
    var list = el('div', { class: 'scroll m-list', 'data-allow-scroll': true, 'data-list': true }, map.islands.map(islandNode).concat(Dopa.config.islandsSoon.map(function (label, i) {
      return el('section', { class: 'm-island', 'data-island-soon': true }, [
        el('h2', { 'data-nowrap': true, text: label }),
        done && i === 0 ? el('p', { 'data-more': true, 'data-nowrap': true, text: 'つくっているよ' }) : null,
      ]);
    })));
    moveRing(now);
    if (o.pick) nodes[o.pick - 1].node.click();
    root.appendChild(el('div', { class: 'screen map', 'data-map': o.mode }, [
      el('div', { class: 'm-head' }, [
        el('button', { type: 'button', 'data-go': 'title', onclick: o.back }, [word('タイトルへ')]),
        el('h1', { 'data-nowrap': true, text: Dopa.config.runs[o.mode].label }),
      ]),
      list,
      foot,
    ]));
    // 輪のあるステージが、名前から下の段まで見える所から始める。いちばん上のままで見えれば、動かない（scrollTop は0より上へは行かない）。
    // ステージ1つが入り切らない低い画面では、輪のある段の終わりまで
    var half = list.querySelector('[data-ring]').parentNode;
    var box = list.getBoundingClientRect();
    var end = half.parentNode.lastChild.getBoundingClientRect().bottom;
    if (end - half.parentNode.firstChild.getBoundingClientRect().top > box.height) end = half.getBoundingClientRect().bottom;
    list.scrollTop = Math.ceil(end - box.bottom);
  }

  ui.map = { render: render, face: face, value: value, gold: gold };
})();
