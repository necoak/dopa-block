// localStorage の読み書き（CLAUDE.md：必ず try/catch で包み、使えなくても遊べるようにする）。
// ?seed・?screen・?preset・?selftest で開いたときは、本物の保存を読み書きしない（docs/api.md 9節「URL の引数」）。
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});

  // 読み書き先を返す関数。端末によっては、localStorage に触っただけで例外になる（枠の中で開いたときなど）ので、使う直前に呼ぶ
  function real() { return globalThis.localStorage; }

  var store = {};
  var source = real;
  var disabled = false; // 確認用の URL で開いたとき

  store.disable = function () {
    disabled = true;
  };
  store.enabled = function () {
    return !disabled;
  };
  // 自己テストだけが使う：作りものの読み書き先に差し替える。省くと「読み書きしない」に戻る（本物にはつながない）
  store.use = function (fake) {
    source = fake || real;
    disabled = !fake;
  };

  store.read = function (key) {
    if (disabled) return null;
    try {
      return source().getItem(key);
    } catch (e) {
      return null;
    }
  };

  store.write = function (key, value) {
    if (disabled) return false;
    try {
      source().setItem(key, value);
      return true;
    } catch (e) {
      return false;
    }
  };

  ui.store = store;
})();
