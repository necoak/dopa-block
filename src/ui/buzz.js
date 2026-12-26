// 振動（使える端末だけ）。場面と長さは docs/decisions.md D-058、数は src/ui/timing.js の buzz。
// 音なし・動きを減らす設定・見本では出さない。使えない端末では何も起きない（断りも出さない）。
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});
  var doc = globalThis.document;
  var until = 0; // 出した振動が終わる時刻

  // 場面 key の振動を1回出す
  function buzz(key) {
    var all = ui.timing().buzz;
    if (!all || !buzz.ready || !ui.sound.on || ui.app.still) return;
    until = performance.now() + all[key].reduce(function (sum, ms) { return sum + ms; }, 0);
    buzz.send(all[key]);
  }
  // いまの振動と、これからの分（お祝いの残りの山）をやめる
  buzz.stop = function () {
    if (performance.now() < until) buzz.send(0);
    until = 0;
  };
  // 端末に渡すのは、ここだけ。自己テストが差し替えて数える
  buzz.send = function (pattern) {
    try {
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch (e) { /* 振動しなくても遊べる */ }
  };
  // ページを触ったか（ブラウザは、それより前の振動を断る）。自己テストの作った操作では変わらない
  buzz.ready = false;
  ui.buzz = buzz;

  if (doc) {
    ['pointerup', 'touchend', 'click', 'keydown'].forEach(function (type) {
      doc.addEventListener(type, function (e) { if (e.isTrusted) buzz.ready = true; }, { capture: true, passive: true });
    });
  }
})();
