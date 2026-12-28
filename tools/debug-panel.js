// デバッグ用の「面をえらぶ」。試遊の1枚にだけ、tools/debug.mjs が差し込む（src/ にも dist/index.html にも入らない。docs/decisions.md D-098）。
// タイトルの音のボタンの横と、一覧の右上に「デバッグ」のボタンを足し、どのステージ・どの面からでも始められるようにする。
// デバッグで遊んでいるあいだの保存は、メモリの中だけ（本物の★・模型・途中の回は変わらない）。「おわる」か開き直しで、もとにもどる。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa && Dopa.ui;
  var doc = globalThis.document;
  if (!ui || !ui.kit || !ui.app || !doc) return;
  var el = ui.kit.el;
  var MANY = 9; // 「アイテムを たくさん」の数
  var on = false; // デバッグで遊んでいる
  var real = false; // 始める前に、本物の保存を使っていたか（確認用の URL では使わない）
  var mode = 'normal';
  var many = false;
  var panel = null;

  function storage() { return globalThis.localStorage; }

  function enter() {
    if (on) return;
    on = true;
    real = ui.store.enabled();
    var kept = {};
    var memory = { getItem: function (key) { return key in kept ? kept[key] : null; }, setItem: function (key, value) { kept[key] = value; } };
    ui.store.use(function () { return memory; });
    openAll();
  }

  // 全部の面を、済んだ形にする（★がなければ1つ）。まだ開いていないステージの途中の回があると、一覧が作れないため
  function openAll() {
    var old = ui.saved.data.progress;
    var stars = Dopa.progress.cleanStars(old.stars);
    Object.keys(stars).forEach(function (key) {
      stars[key] = Dopa.config.islands.map(function (island, i) {
        return island[key].map(function (_, k) { return stars[key][i][k] || 1; });
      });
    });
    ui.saved.data.progress = Object.assign({}, old, { stars: Dopa.progress.cleanStars(stars) });
  }

  function leave() {
    on = false;
    ui.store.use(real ? storage : null);
    close();
    ui.open('title');
  }

  function start(island, stage) {
    enter();
    var data = ui.saved.data;
    var items = {};
    if (many) Dopa.config.items.forEach(function (item) { items[item.key] = MANY; });
    var from = many ? { stage: stage, items: items } : { stage: stage };
    var state = Dopa.engine.create({ seed: Date.now(), mode: mode, island: island, from: from, startItems: ui.saved.picks(), progress: data.progress });
    data.mode = mode;
    data.runs[mode] = state;
    ui.saved.last = null;
    ui.app.map = mode;
    ui.app.state = state;
    ui.app.look = null;
    ui.app.still = false;
    ui.app.fresh = true;
    close();
    ui.show('play');
    ui.app.fresh = false;
  }

  function close() {
    if (panel) panel.remove();
    panel = null;
  }

  function button(text, attrs, tap) {
    return el('button', Object.assign({ type: 'button', onclick: tap }, attrs), [text]);
  }

  function open() {
    close();
    panel = el('div', { class: 'dbg', 'data-debug-panel': mode }, [
      el('div', { class: 'dbg-head' }, [el('h2', { text: 'デバッグ：面をえらぶ' }), button('とじる', { 'data-debug-close': true }, close)]),
      el('div', { class: 'dbg-modes' }, Object.keys(Dopa.config.runs).map(function (key) {
        return button(Dopa.config.runs[key].label, { 'data-debug-mode': key, 'aria-pressed': key === mode ? 'true' : 'false' }, function () { mode = key; open(); });
      })),
      el('div', { class: 'dbg-list' }, Dopa.config.islands.map(function (island, i) {
        return el('section', {}, [
          el('h3', { text: island.label }),
          el('div', { class: 'dbg-grid' }, island[mode].map(function (_, k) {
            return button(String(k + 1), { 'data-debug-start': i + 1 + '-' + (k + 1), 'aria-label': island.label + ' ' + (k + 1) + '面め' }, function () { start(i + 1, k + 1); });
          })),
        ]);
      })),
      mode === 'normal' ? button('アイテムを ' + MANY + 'こずつ：' + (many ? 'あり' : 'なし'), { 'data-debug-many': true, 'aria-pressed': many ? 'true' : 'false' }, function () { many = !many; open(); }) : null,
      el('p', { text: 'デバッグで遊んだ★や記録は残りません' }),
      on ? button('デバッグを おわる', { 'data-debug-end': true }, leave) : null,
    ]);
    doc.body.appendChild(panel);
  }

  // 画面が変わるたびに、タイトルと一覧へボタンを足す
  function place() {
    var row = doc.querySelector('#app .title-row, #app .m-head');
    if (!row || row.querySelector('[data-debug]')) return;
    row.appendChild(button(on ? 'デバッグ中' : 'デバッグ', { class: 'dbg-open', 'data-debug': on ? 'on' : 'off' }, open));
  }

  new globalThis.MutationObserver(place).observe(doc.getElementById('app'), { childList: true });
  place();
})();
