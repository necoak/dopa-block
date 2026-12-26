// かけ声。れんぞくが「ドレミファソラシド」を登り切った先（9個めから）で、大きな字でほめる。声はない（docs/decisions.md D-029）。
// 言葉は、ふつうのほめ言葉と自作だけ。呪文の名前や、既存のゲームのかけ声は使わない。
// look：いっしょに出る絵と音（heart ハート、firework 花火、rainbow 虹色のしずくと星）
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});

  var FIRST = 9;
  var CLIMB = [
    { look: 'heart', text: 'いいね！' },
    { look: 'firework', text: 'すごいすごい！' },
    { look: 'rainbow', text: 'とまんなーい！' },
  ];
  // その先は、この順に入れ替わる（同じ言葉が続かない）
  var ROUND = ['さいこー！', 'きらっきら！', 'てんさーい！', 'ドパドパ〜！'].map(function (text) { return { look: 'rainbow', text: text }; });

  // 面の評価 → 評価の言葉（view.clear.label）の下に出る、ひとこと。どちらのモードでも同じ（漢字を入れない）
  var GRADE = { best: 'かんぺき！', great: 'とっても じょうず！', close: 'まにあったー！', good: 'いいかんじ！', plain: 'ぜんぶ けせたね！' };
  ui.gradeCallOf = function (grade) { return GRADE[grade]; };

  // れんぞくの数 → かけ声 { look, text }。まだなら null
  ui.callOf = function (n) {
    if (n < FIRST) return null;
    var i = n - FIRST;
    return i < CLIMB.length ? CLIMB[i] : ROUND[(i - CLIMB.length) % ROUND.length];
  };
})();
