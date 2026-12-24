// ドパブロックの画面。いまはタイトルだけ（プレイと結果は T-105 で足す）。
// UI はゲームのルールを持たない（CLAUDE.md「コードの決まり」）。エンジンから受け取った状態とイベントを描くだけ。
// 画面と見本は Dopa.ui.listScreens()・listPresets() に登録する（docs/api.md 9節）。
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});
  var doc = globalThis.document;

  // シリーズの案内（S-09。docs/api.md 9節「タイトルのシリーズの案内」）。文言と見分けの文字はここにだけ書く。
  // 公開先のホスト名の終わりで見分ける。リンク先は相対（スキームもホスト名も入れない）。
  var SERIES = Object.freeze({
    linkSuffix: '.pages.dev', // この終わりのホスト：シリーズの入口へのリンクを出す
    movedSuffix: '.github.io', // この終わりのホスト：新しい場所の案内（リンクにしない文字）を出す
    linkHref: '../',
    linkText: 'ドパシリーズのほかのゲーム',
    movedText: '新しい場所で遊べます：dopa-games.pages.dev（ここで作った模型は引き継がれません）',
  });
  ui.series = SERIES;

  // 純粋な関数：ホスト名 → 'link' / 'moved' / null（終わりが一致するときだけ。pages.dev そのものや xpages.dev は null）
  ui.seriesLinkKind = function (hostname) {
    var h = typeof hostname === 'string' ? hostname.toLowerCase() : '';
    if (h.length > SERIES.linkSuffix.length && h.slice(-SERIES.linkSuffix.length) === SERIES.linkSuffix) return 'link';
    if (h.length > SERIES.movedSuffix.length && h.slice(-SERIES.movedSuffix.length) === SERIES.movedSuffix) return 'moved';
    return null;
  };

  // 画面の一覧（tools/shot.mjs と e2e が読む）
  var SCREENS = ['title'];
  // 見本：開くたびに同じ見た目になる状態（乱数は固定。時刻や終わらないアニメーションを入れない）
  // series：タイトルの見本でシリーズの見分けを上書きする値（ホスト名を見ない）
  var PRESETS = [
    { screen: 'title', preset: 'series-link', series: 'link' },
    { screen: 'title', preset: 'moved', series: 'moved' },
  ];
  ui.listScreens = function () {
    return SCREENS.slice();
  };
  ui.listPresets = function () {
    return PRESETS.map(function (p) {
      return { screen: p.screen, preset: p.preset };
    });
  };

  // seriesKind：見本で上書きしたシリーズの見分け（undefined なら location.hostname で決める）
  var app = { screen: 'title', seriesKind: undefined };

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

  function params() {
    try {
      return new globalThis.URLSearchParams(globalThis.location ? globalThis.location.search : '');
    } catch (e) {
      return new globalThis.URLSearchParams('');
    }
  }

  // 見本の状態を作る。知らない見本なら false
  function loadPreset(screen, preset) {
    for (var i = 0; i < PRESETS.length; i++) {
      if (PRESETS[i].screen !== screen || PRESETS[i].preset !== preset) continue;
      if (PRESETS[i].series) app.seriesKind = PRESETS[i].series;
      return true;
    }
    return false;
  }

  // ---- ブロックの絵（タイトルの絵と盤で同じものを使う。色と艶は src/styles/blocks.css） ----
  // 印の形（24×24 の中）。どの色にどの印かは Dopa.config.colors が決める。字の形は端末で違うので、字でなく図形で描く
  var MARK_PATHS = {
    '●': 'M12 4.5a7.5 7.5 0 1 0 0 15a7.5 7.5 0 1 0 0-15z',
    '▲': 'M12 4.5L20.5 19H3.5z',
    '★': 'M12 3l2.7 5.9 6.4.7-4.8 4.3 1.4 6.3L12 17l-5.7 3.2 1.4-6.3-4.8-4.3 6.4-.7z',
    '◆': 'M12 3l8 9-8 9-8-9z',
  };

  function markOf(color) {
    var c = Dopa.config.colors.filter(function (x) { return x.key === color; })[0];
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

  // ---- 画面 ----
  function currentHostname() {
    try {
      return globalThis.location ? globalThis.location.hostname : '';
    } catch (e) {
      return '';
    }
  }

  // シリーズの案内の1行。null のときは要素を作らない（空の箱も置かない）
  function seriesNote() {
    var kind = app.seriesKind !== undefined ? app.seriesKind : ui.seriesLinkKind(currentHostname());
    if (kind === 'link') {
      return el('p', { class: 'series' }, [el('a', { href: SERIES.linkHref, 'data-series': 'link' }, [el('span', { 'data-nowrap': true, text: SERIES.linkText })])]);
    }
    if (kind === 'moved') return el('p', { class: 'series moved', 'data-series': 'moved' }, movedParts(SERIES.movedText));
    return null;
  }

  // 案内の文を、ホスト名の形の部分（英数字・点・ハイフン）だけ折らない小箱に分ける（文言は SERIES のまま。textContent は変わらない）
  function movedParts(text) {
    var m = /[a-z0-9-]+(?:\.[a-z0-9-]+)+/i.exec(text);
    if (!m) return [text];
    return [text.slice(0, m.index), el('span', { class: 'host', text: m[0] }), text.slice(m.index + m[0].length)];
  }

  // タイトルの絵。遊べる盤ではなく、「赤がまとめて出ていく瞬間」の飾り（規則にもエンジンの盤にもつながらない）
  var ART = {
    gates: [
      { color: 'red', side: 'right', x: 5, y: 1, w: 0, h: 2 },
      { color: 'yellow', side: 'top', x: 2, y: 0, w: 1, h: 0 },
      { color: 'green', side: 'left', x: 0, y: 2, w: 0, h: 2 },
      { color: 'blue', side: 'bottom', x: 3, y: 5, w: 2, h: 0 },
    ],
    trails: [
      { color: 'red', x: 0.9, y: 1.18, w: 2.2, h: 0.64 },
      { color: 'red', x: 2.1, y: 2.18, w: 1.4, h: 0.64 },
    ],
    blocks: [
      { color: 'blue', x: 0, y: 0, w: 2, h: 1 },
      { color: 'yellow', x: 2, y: 0, w: 1, h: 1 },
      { color: 'green', x: 3, y: 0, w: 2, h: 1 },
      { color: 'yellow', x: 0, y: 1, w: 1, h: 1 },
      { color: 'green', x: 0, y: 2, w: 1, h: 2 },
      { color: 'blue', x: 1, y: 2, w: 1, h: 1 },
      { color: 'yellow', x: 1, y: 3, w: 2, h: 2 },
      { color: 'blue', x: 3, y: 3, w: 2, h: 1 },
      { color: 'blue', x: 0, y: 4, w: 1, h: 1 },
      { color: 'green', x: 3, y: 4, w: 2, h: 1 },
      { color: 'red', x: 2.3, y: 1, w: 1, h: 1 },
      { color: 'red', x: 3.42, y: 1, w: 2, h: 2 },
      { color: 'red', x: 5.5, y: 0.5, w: 1, h: 1, tilt: 14 },
    ],
    bits: [
      { color: 'red', x: 5.75, y: 1.95, w: 0.34, h: 0.34, tilt: 20 },
      { color: 'red', x: 6.3, y: 1.75, w: 0.2, h: 0.2, tilt: 50 },
      { color: 'red', x: 6.2, y: 0, w: 0.26, h: 0.26, tilt: 35 },
      { color: 'red', x: 5.65, y: 2.8, w: 0.2, h: 0.2, tilt: 10 },
    ],
  };

  function titleArt() {
    var plain = function (cls) {
      return function (b) { return place(el('span', { class: cls, 'data-color': b.color }), b); };
    };
    return el('div', { class: 'art', role: 'img', 'aria-label': '赤いブロックが、まとめて出口から飛び出す絵' }, [
      el('div', { class: 'tray' }),
      el('div', { class: 'tray-in' }, [].concat(ART.gates.map(gate), ART.trails.map(plain('trail')), ART.blocks.map(jelly), ART.bits.map(plain('bit')))),
    ]);
  }

  // モードのボタン。まだ遊べないので押せない（プレイ画面ができる T-105 で外す）
  function modeButton(mode, primary) {
    return el('button', { type: 'button', 'data-mode': mode, 'data-primary': primary, class: primary ? 'primary' : null, disabled: true }, [
      el('span', { 'data-nowrap': true, text: Dopa.config.runs[mode].label }),
      el('span', { class: 'soon', 'data-nowrap': true, text: '準備中' }),
    ]);
  }

  function renderTitle(root) {
    root.appendChild(
      el('div', { class: 'screen title' }, [
        el('div', { class: 'title-head' }, [
          el('h1', { 'data-nowrap': true, text: 'ドパブロック' }),
          el('p', { class: 'sub', 'data-nowrap': true, text: '同じ色をくっつけて、まとめて出す' }),
        ]),
        titleArt(),
        el('p', { class: 'ver', text: 'ver ' + Dopa.config.version }),
        seriesNote(),
        el('div', { class: 'actions' }, [modeButton('dopa', false), modeButton('normal', true)]),
      ]),
    );
  }

  var RENDER = { title: renderTitle };

  function show(screen) {
    app.screen = screen;
    var root = doc.getElementById('app');
    root.textContent = '';
    root.setAttribute('data-screen', screen);
    root.removeAttribute('data-screen-unknown');
    RENDER[screen](root);
  }

  // ---- 起動 ----
  function render() {
    if (!doc) return;
    var root = doc.getElementById('app');
    if (!root) return;
    var html = doc.documentElement;
    var q = params();
    ui.params = { screen: q.get('screen'), preset: q.get('preset'), seed: q.get('seed'), selftest: q.has('selftest') };
    if (q.has('seed') || q.has('screen') || q.has('preset') || q.has('selftest')) ui.store.disable();

    var want = ui.params.screen || 'title';
    var known = SCREENS.indexOf(want) >= 0;
    var screen = known ? want : 'title';

    var failure = null;
    try {
      if (ui.params.preset) {
        if (!loadPreset(screen, ui.params.preset)) throw new Error('知らない見本: ' + screen + ':' + ui.params.preset);
        html.setAttribute('data-preset', ui.params.preset);
      }
      show(screen);
      if (!known) root.setAttribute('data-screen-unknown', want);
      html.setAttribute('data-ready', '1');
    } catch (e) {
      html.setAttribute('data-ready', 'error');
      html.setAttribute('data-error', String(e && e.message ? e.message : e));
      failure = e;
    }
    // 画面の描画で例外が出ても自己テストは走らせ、結果を DOM に残す（src/ui/selftest.js。検査用の1枚にだけ入る）
    if (ui.params.selftest && typeof ui.runSelfTest === 'function') ui.runSelfTest();
    if (failure) throw failure;
  }

  ui.render = render;
  ui.show = show;
  ui.app = app;

  if (doc) {
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', render, { once: true });
    else render();
  }
})();
