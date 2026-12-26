// 結果の画面（docs/api.md 11.7節「data-island-result」、D-069・D-074）：「ステージの スコア」と、れんぞく・かけら・模型の伸び（growth.js）。
//
// - 並び・★・スコア・合計・印は、addRun の island（ui.saved.last）をそのまま描く。画面で足したり、くらべたりしない
// - ステージをクリアしたときだけ、1面めから順に数え上がり、合計がどんと出て、続けて模型が伸びる。途中で押すと、全部が出そろう
//   （その押しでは、次へ進まない）。時刻は ui.timing().tally。音と振動は足さない
// - ドパモードは、ひらがな・カタカナだけで、手数を出さない（D-018）
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});
  var kit = ui.kit;
  var el = kit.el;

  var WORDS = {
    normal: { until: '面まで いけたね！', rest: ['面めは、あと', '個だったよ'], best: '最高のれんぞく', unit: '個', half: 'セーブポイントから', first: 'はじめから' },
    dopa: { until: 'めんまで いけたね！', rest: ['めんめは、あと', 'こ だったよ'], best: 'さいこう れんぞく', unit: 'こ' },
  };

  var jobs = [];
  function at(ms, fn) { jobs.push(setTimeout(fn, ms)); }
  function stop() {
    jobs.forEach(clearTimeout);
    jobs = [];
  }

  function word(text, cls) { return el('span', { class: cls, 'data-nowrap': true, text: text }); }
  // 前の記録を超えた印
  function beat(name) { return el('span', { class: 'beat', 'data-beat': name, 'data-nowrap': true, text: 'きろく こうしん！' }); }

  // 面1つ：一覧と同じ丸と★、その下にスコア。まだの面は、番号だけを薄く
  function cell(s) {
    var up = s.up ? el('span', { class: 'up', 'aria-hidden': 'true' }) : null;
    if (up) up.innerHTML = '<svg viewBox="0 0 20 20"><path d="M10 4 16 11H12.500V16H7.500V11H4z"/></svg>';
    return el('div', { class: 'r-stage', 'data-result-stage': s.stage, 'data-stars': ui.map.value(s), 'data-score': s.score, 'data-up': s.up }, [
      el('div', { class: 'm-node' }, ui.map.face(s)),
      up,
      el('span', { class: 'r-score', 'data-nowrap': true, text: s.stars ? kit.number(s.score) : '' }),
    ]);
  }

  // 合計。この画面でいちばん目立つ数字
  function sum(island) {
    return el('div', { class: 'sum' }, [
      el('p', { class: 'sum-label' }, [word('ステージの スコア'), island.record ? beat('island') : null]),
      el('p', { class: 'sum-number', 'data-nowrap': true, 'data-score': island.score, text: kit.number(island.score) }),
    ]);
  }

  // o：{ state, last: その回の addRun の答え, still: 見本, before: いままで出ていた画面, toMap(mode), start(mode, { island, stage }) }
  function render(root, o) {
    var v = Dopa.engine.view(o.state);
    var r = v.result;
    var w = WORDS[v.mode];
    var island = o.last.island;
    var openAt = o.still ? 0 : performance.now() + ui.timing().guard; // 盤の連打が、ボタンに届かないように
    var on = function (fn) {
      return function () { if (performance.now() >= openAt) fn(); };
    };
    var fact = function (cls, label, plus, value, more) {
      return el('p', { class: 'fact ' + cls + (more ? ' beaten' : '') }, [word(label), el('span', { 'data-nowrap': true }, [plus, el('b', { text: kit.number(value) }), w.unit]), more]);
    };
    var broke = function (name) { return o.last.beats.indexOf(name) >= 0 ? beat(name) : null; };
    // 失敗したときの印は1か所だけ（D-077）。いちばん先の面の記録があれば題に、なければれんぞくに付ける
    var far = r.cleared ? null : broke('bestStage');
    // 1個も消さずに終わったら、かけらは出さない（「＋0」を見せない）
    var shards = r.shards ? fact('result-shards', 'かけら', '＋', r.shards) : null;
    var growth = ui.growth.make(o.last, { mode: v.mode, still: o.still, from: shards, app: root });
    var cells = island.stages.map(cell);
    var total = sum(island);
    var facts = el('div', { class: 'facts' }, [fact('result-streak', w.best, null, r.bestStreak, far ? null : broke('bestStreak')), shards]);
    var name = el(r.cleared ? 'h1' : 'h2', { class: 'r-name' }, [word(island.label), island.gold ? ui.map.gold() : null]);
    var box = el('section', { class: 'r-island', 'data-island-result': island.island, 'data-cleared': island.cleared, 'data-gold': island.gold }, [name, el('div', { class: 'r-grid' }, cells), total]);
    var back = r.restart; // 失敗した回を、どの面から始め直すか（通常だけ。ほかは null）
    var screen = el('div', { class: 'screen result', 'data-mode': v.mode }, [
      r.cleared ? null : el('div', { class: 'result-head' }, [
        el('h1', { class: 'until', 'data-nowrap': true, text: r.stage + w.until }),
        el('p', { class: 'result-word', 'data-nowrap': true }, [r.stage + w.rest[0] + ' ', el('b', { text: String(r.blocksLeft) }), ' ' + w.rest[1]]),
        far,
      ]),
      box,
      facts,
      growth.node,
      el('div', { class: 'actions' }, [
        el('button', { type: 'button', class: back ? null : 'primary', 'data-primary': !back, 'data-go': 'map', onclick: on(function () { o.toMap(v.mode); }) }, [word('ステージへ')]),
        back ? el('button', { type: 'button', class: 'primary', 'data-primary': true, 'data-go': 'again', onclick: on(function () { o.start(v.mode, { island: v.island, stage: back }); }) }, [word(back > 1 ? w.half : w.first)]) : null,
      ]),
    ]);
    root.setAttribute('data-phase', v.phase);
    root.appendChild(screen);
    if (r.cleared) ui.finale.fade(root, o.before);

    var T = ui.timing().tally;
    if (o.still || !T || !r.cleared) {
      growth.start();
      return;
    }
    tally(T, { screen: screen, stages: island.stages, cells: cells, total: total, after: growth.start, hold: function () {
      if (performance.now() < openAt) return false; // お祝いを送った連打では、飛ばさない
      openAt = performance.now() + ui.timing().guard; // 続けて押した分が、ボタンに届かないように
      return true;
    } });
  }

  // 数え上げ。d：{ screen, stages, cells, total, after: 続けて出すもの, hold(): 押されたとき、受けてよければ true }
  function tally(T, d) {
    var show = function (i, k) { if (d.stages[i].stars) d.cells[i].lastChild.textContent = kit.number(Math.round(d.stages[i].score * k)); };
    var end = function () {
      stop();
      d.screen.removeEventListener('click', press, true);
      d.screen.removeAttribute('data-tally');
      d.cells.concat(d.total).forEach(function (n, i) {
        n.classList.remove('wait');
        if (i < d.cells.length) show(i, 1);
      });
      d.after();
    };
    // どこを押しても、ボタンより先に受ける
    var press = function (e) {
      e.stopPropagation();
      if (!d.hold()) return;
      d.screen.getAnimations({ subtree: true }).forEach(function (a) { a.cancel(); });
      end();
    };
    d.screen.setAttribute('data-tally', '');
    d.screen.addEventListener('click', press, true);
    d.cells.concat(d.total).forEach(function (n) { n.classList.add('wait'); });
    d.cells.forEach(function (n, i) {
      var from = T.first + i * T.step;
      at(from, function () {
        n.classList.remove('wait');
        n.firstChild.animate([{ transform: 'scale(.6)' }, { transform: 'scale(1.16)', offset: 0.45 }, { transform: 'none' }], { duration: T.count, easing: 'ease-out' });
      });
      for (var ms = 0; ms < T.count; ms += T.tick) at(from + ms, show.bind(null, i, ms / T.count));
      at(from + T.count, show.bind(null, i, 1));
    });
    at(T.sum, function () {
      d.total.classList.remove('wait');
      d.total.animate([{ transform: 'scale(1.7)', opacity: 0 }, { transform: 'scale(.93)', opacity: 1, offset: 0.4 }, { transform: 'scale(1.05)', offset: 0.7 }, { transform: 'none' }], { duration: T.pop, easing: 'ease-out' });
    });
    at(T.sum + T.pop, end);
  }

  ui.result = { render: render, leave: stop };
})();
