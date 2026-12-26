// かけ声。れんぞくが「ドレミファソラシド」を登り切った先（9個めから）で、大きな字でほめる。声はない（docs/decisions.md D-029）。
// 言葉は、ふつうのほめ言葉と自作だけ。呪文の名前や、既存のゲームのかけ声は使わない。
// look：いっしょに出る絵と音（heart ハート、firework 花火、rainbow 虹色のしずくと星）
// rank：演出の強さ。2 節目（10と、その先の5の倍数）、1 山（9・11個め）、0 あいだ（軽く。ドパモードでは50回以上続くので）
// lines：画面いっぱいに出すときの行の分け方。節目は2行にして、1字を大きくする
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

  // 大きく出すときの、1行めの字の数（ここで分ける）
  var CUT = { 'すごいすごい！': 3, 'さいこー！': 2, 'きらっきら！': 3, 'てんさーい！': 2, 'ドパドパ〜！': 2, 'ギリギリ！': 2 };
  ui.linesOf = function (text) { return CUT[text] ? [text.slice(0, CUT[text]), text.slice(CUT[text])] : [text]; };

  // れんぞくの数 → かけ声 { look, text, n, rank, lines }。まだなら null
  ui.callOf = function (n) {
    if (n < FIRST) return null;
    var i = n - FIRST;
    var c = i < CLIMB.length ? CLIMB[i] : ROUND[(i - CLIMB.length) % ROUND.length];
    var rank = n % Dopa.config.rules.bigEvery === 0 ? 2 : i < CLIMB.length ? 1 : 0;
    return { look: c.look, text: c.text, n: n, rank: rank, lines: rank === 2 ? ui.linesOf(c.text) : [c.text] };
  };
})();
