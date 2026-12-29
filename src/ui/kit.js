// 画面の部品。要素を作る小道具と、ブロック・出口の絵（タイトルの絵と盤で同じものを使う）。
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});
  var doc = globalThis.document;

  // ---- 道具 ----
  function el(tag, attrs, children) {
    var node = doc.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'text') node.textContent = v;
        else if (k === 'class') node.className = v;
        else if (k === 'onclick') node.addEventListener('click', v);
        else node.setAttribute(k, v === true ? '' : v);
      });
    }
    (children || []).forEach(function (c) {
      if (c) node.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c);
    });
    return node;
  }

  // ---- ブロックの絵。色と艶は src/styles/blocks.css ----
  // 印の形（24×24 の中）。どの色にどの印かは Dopa.config.colors と rainbow（にじ）が決める。字の形は端末で違うので、字でなく図形で描く
  var MARK_PATHS = {
    '●': 'M12 4.5a7.5 7.5 0 1 0 0 15a7.5 7.5 0 1 0 0-15z',
    '▲': 'M12 4.5L20.5 19H3.5z',
    '★': 'M12 3l2.7 5.9 6.4.7-4.8 4.3 1.4 6.3L12 17l-5.7 3.2 1.4-6.3-4.8-4.3 6.4-.7z',
    '◆': 'M12 3l8 9-8 9-8-9z',
    '∩': 'M2.5 17a9.5 9.5 0 0 1 19 0h-5.5a4 4 0 0 0-8 0z',
  };

  function markOf(color) {
    var c = Dopa.config.colors.concat(Dopa.config.rainbow).filter(function (x) { return x.key === color; })[0];
    var box = doc.createElement('div');
    box.innerHTML = '<svg class="mark" viewBox="0 0 24 24" aria-hidden="true"><path d="' + MARK_PATHS[c.mark] + '"></path></svg>';
    return box.firstChild;
  }

  // x・y・w・h はマスの数。1マスの大きさは CSS の --cell
  function place(node, b) {
    ['x', 'y', 'w', 'h'].forEach(function (k) { node.style.setProperty('--' + k, String(b[k])); });
    if (b.tilt) node.style.setProperty('--tilt', b.tilt + 'deg');
    return node;
  }

  function jelly(b) {
    return place(el('span', { class: 'jelly', 'data-color': b.color }, [markOf(b.color)]), b);
  }

  function gate(g) {
    return place(el('span', { class: 'gate gate-' + g.side, 'data-color': g.color }, [markOf(g.color)]), g);
  }

  // アイテムと音の絵（自作。24×24 の中）
  var ICONS = {
    hammer: '<path d="M4.2 8.6 9.6 3.2l5.6 2.2 3 3-3.4 3.4-2.2-2.2-1.8 1.8L8.4 9 6.6 11z"/><path d="M11.4 11.2 20.6 20.4" stroke-width="3.6" fill="none" stroke="currentColor" stroke-linecap="round"/>',
    bomb: '<circle cx="10.5" cy="14" r="7.5"/><path d="M15.2 8.4 17.4 6.2c1-1 2.4-.6 3.2.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path class="icon-shine" d="M6.4 12.6a4.4 4.4 0 0 1 3-3.2" fill="none" stroke-width="1.8" stroke-linecap="round"/>',
    rocket: '<path d="M12 1.6c3.2 2.6 4.7 5.8 4.7 9.4 0 2.3-.5 4.2-1.3 6H8.6c-.8-1.8-1.3-3.7-1.3-6 0-3.6 1.5-6.8 4.7-9.4z"/><path d="M7.3 11.2 3.8 15v4l4-2.2zM16.7 11.2 20.2 15v4l-4-2.2zM9.6 18.2h4.8L12 23z"/><circle class="icon-hole" cx="12" cy="9.4" r="2.1"/>',
    again: '<path d="M19.5 12a7.5 7.5 0 1 1-2.6-5.7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M18.8 1.800v6.200h-6.200z"/>',
    undo: '<path d="M8 4.5 3.5 9 8 13.5M4 9h9.5a5.5 5.5 0 0 1 0 11H8" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
    soundOn: '<path d="M3 9v6h4l5 4.5v-15L7 9z"/><path d="M15.4 8.8a4.6 4.6 0 0 1 0 6.4M18 6.2a8.2 8.2 0 0 1 0 11.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    // 気をつけて（三角に「！」）。穴は後ろの色が見える
    warn: '<path fill-rule="evenodd" d="M12 2.2a2 2 0 0 1 1.75 1L22.6 18.7a2 2 0 0 1-1.75 3H3.15a2 2 0 0 1-1.75-3L10.25 3.2A2 2 0 0 1 12 2.2zM10.5 8.2l.5 6.6h2l.5-6.6zM12 16.3a1.5 1.5 0 1 0 0 3a1.5 1.5 0 0 0 0-3z"/>',
    soundOff: '<path d="M3 9v6h4l5 4.5v-15L7 9z"/><path d="M15.6 9.2l5.6 5.6M21.2 9.2l-5.6 5.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
    infinite: '<path d="M12 12C10 9.2 8.6 8 6.8 8a4 4 0 0 0 0 8C8.6 16 10 14.8 12 12S15.4 8 17.2 8a4 4 0 0 1 0 8C15.4 16 14 14.8 12 12z" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linejoin="round"/>',
  };

  function icon(name) {
    var box = doc.createElement('div');
    box.innerHTML = '<svg class="icon icon-' + name + '" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[name] + '</svg>';
    return box.firstChild;
  }

  // 5つに分かれた棒。share（0〜1）の分だけ、左から埋まる（途中まででもよい）。--share で変えられる
  function bar(share) {
    var row = function (cls) { return el('div', { class: cls }, [0, 1, 2, 3, 4].map(function () { return el('i'); })); };
    var box = el('div', { class: 'five', 'aria-hidden': 'true' }, [row('five-off'), row('five-on')]);
    box.style.setProperty('--share', share);
    return box;
  }

  // ★3つ（集めるもの）。count 個だけ色がつく
  function stars(count) {
    var node = el('span', { class: 'stars', 'aria-hidden': 'true' });
    node.innerHTML = [0, 1, 2].map(function (i) { return '<svg viewBox="0 0 24 24"' + (i < count ? ' class="on"' : '') + '><path d="' + MARK_PATHS['★'] + '"/></svg>'; }).join('');
    return node;
  }

  // 大きい数の書き方：3桁ごとに点を入れる
  function number(n) { return String(n).replace(/\B(?=(\d{3})+$)/g, ','); }

  ui.kit = { el: el, place: place, jelly: jelly, gate: gate, icon: icon, bar: bar, stars: stars, number: number, star: MARK_PATHS['★'] };
})();
