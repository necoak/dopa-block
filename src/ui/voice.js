// かけ声。れんぞくが「ドレミファソラシド」を登り切った先（9個めから）で叫ぶ言葉と、その声。
// 声は、録音も音のファイルも使わず、のどの音（ブザー）を口の形（響きの高さ）に通して、その場で作る。
// 言葉は一般の言葉か自作だけ。既存のゲームのかけ声や呪文の名前は使わない（docs/decisions.md D-027）。
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});

  // 9個め、10個め、11個めから先はずっと最後のもの
  var FIRST = 9;
  var CALLS = [
    { key: 'fire', text: 'ファイアー！' },
    { key: 'thunder', text: 'サンダーボルト！' },
    { key: 'dopa', text: 'どぱぁーん！' },
  ];
  // れんぞくの数 → かけ声。まだなら null
  ui.callOf = function (n) {
    return n < FIRST ? null : CALLS[Math.min(n - FIRST, CALLS.length - 1)];
  };

  // ---- 口の形 ----
  // 響きの高さ [F1, F2, F3]（Hz）
  var MOUTH = {
    a: [900, 1450, 2950],
    i: [330, 2750, 3500],
    u: [390, 1300, 2700],
    e: [560, 2250, 3050],
    o: [520, 880, 2800],
    n: [300, 1250, 2600],
    lips: [320, 850, 2400], // くちびるを閉じたところ（b・p・f）
    tongue: [340, 1850, 3000], // 舌を付けたところ（d・t・s・r）
  };
  // 音のつながり：[長さms, 口の形, 声の強さ, 息の強さ, 息の高さHz, 息の幅Hz, 声の高さ（倍）]
  var SCORE = {
    fire: [
      [70, 'lips', 0.05, 0.5, 1700, 2200, 1],
      [90, 'a', 1, 0.04, 2500, 2500, 1.12],
      [110, 'i', 0.85, 0, 0, 0, 1.2],
      [270, 'a', 1, 0.03, 2500, 2500, 1.34],
      [130, 'a', 0.6, 0.05, 2500, 2500, 1.12],
    ],
    thunder: [
      [75, 'tongue', 0, 0.75, 6200, 2600, 1],
      [70, 'a', 1, 0.03, 2500, 2500, 1.05],
      [65, 'n', 0.6, 0, 0, 0, 1.08],
      [22, 'tongue', 0.25, 0, 0, 0, 1.1],
      [10, 'tongue', 0.5, 0.5, 4200, 2500, 1.1],
      [130, 'a', 1, 0, 0, 0, 1.22],
      [28, 'lips', 0.25, 0, 0, 0, 1.25],
      [85, 'o', 1, 0, 0, 0, 1.36],
      [18, 'tongue', 0.35, 0, 0, 0, 1.3],
      [60, 'u', 0.8, 0, 0, 0, 1.25],
      [45, 'tongue', 0, 0, 0, 0, 1.15],
      [12, 'tongue', 0, 0.8, 4600, 2600, 1.1],
      [110, 'o', 0.9, 0.05, 1500, 2000, 1.02],
    ],
    dopa: [
      [30, 'tongue', 0.3, 0, 0, 0, 0.95],
      [10, 'tongue', 0.5, 0.5, 3800, 2500, 1],
      [80, 'o', 1, 0, 0, 0, 1],
      [50, 'lips', 0, 0, 0, 0, 1.2],
      [12, 'lips', 0, 1, 1100, 1800, 1.3],
      [90, 'a', 1, 0.08, 1800, 2500, 1.4],
      [260, 'a', 1, 0.03, 2500, 2500, 1.55],
      [150, 'n', 0.7, 0, 0, 0, 1.25],
    ],
  };
  var PITCH = { fire: 330, thunder: 320, dopa: 330 }; // 声の高さ（Hz）。1.00 のところ
  var GLIDE = 28; // 口の形が次へ移る時間（ms）

  function resonator(rate) {
    var a = 0;
    var b = 0;
    var c = 0;
    var y1 = 0;
    var y2 = 0;
    return {
      set: function (hz, width) {
        var r = Math.exp((-Math.PI * width) / rate);
        c = -r * r;
        b = 2 * r * Math.cos((2 * Math.PI * hz) / rate);
        a = 1 - b - c;
      },
      // 決まった高さだけを通すときの、大きさの調整
      band: function (hz, width) { this.set(hz, width); a = 1 - Math.exp((-Math.PI * width) / rate); },
      run: function (x) {
        var y = a * x + b * y1 + c * y2;
        y2 = y1;
        y1 = y;
        return y;
      },
    };
  }

  // かけ声ひとつの波形（-1〜1）。乱数は種を決めてあり、いつも同じ声になる
  function render(key, rate) {
    var parts = SCORE[key];
    var total = parts.reduce(function (s, p) { return s + p[0]; }, 0);
    var tail = 40;
    var data = new Float32Array(Math.floor(((total + tail) / 1000) * rate));
    var mouth = [resonator(rate), resonator(rate), resonator(rate), resonator(rate)];
    var breath = resonator(rate);
    var now = null; // いまの値（少し遅れて目標を追う）
    var seed = 7;
    var phase = 0;
    var dull = 0;
    var before = 0;
    var index = 0;
    var until = 0;
    var t = 0;
    var peak = 0;
    until = parts[0][0];
    for (var i = 0; i < data.length; i++) {
      t = (i / rate) * 1000;
      while (index < parts.length && t >= until) {
        index++;
        if (index < parts.length) until += parts[index][0];
      }
      var p = parts[Math.min(index, parts.length - 1)];
      var over = index >= parts.length;
      var shape = MOUTH[p[1]];
      var goal = [shape[0], shape[1], shape[2], over ? 0 : p[2], over ? 0 : p[3], p[6]];
      if (!now) now = goal.slice();
      // 口はなめらかに、息と閉じる動きはすばやく、高さはゆっくり
      var slow = 1 - Math.exp(-3000 / (GLIDE * rate));
      var fast = 1 - Math.exp(-3000 / (9 * rate));
      var bend = 1 - Math.exp(-3000 / (90 * rate));
      for (var k = 0; k < 6; k++) now[k] += (goal[k] - now[k]) * (k < 3 ? slow : k < 5 ? fast : bend);
      if (i % 32 === 0) {
        mouth[0].set(now[0], 90);
        mouth[1].set(now[1], 110);
        mouth[2].set(now[2], 170);
        mouth[3].set(4300, 280);
        if (p[4]) breath.band(p[4], p[5]);
      }
      seed = (seed * 16807) % 2147483647;
      var noise = (seed / 2147483647) * 2 - 1;
      // のど：開いて急に閉じる波。語尾にかけて少しふるえる
      var hz = PITCH[key] * now[5] * (1 + 0.012 * Math.sin((t / 1000) * 2 * Math.PI * 6.5));
      phase += hz / rate;
      if (phase >= 1) phase -= 1;
      var open = phase < 0.6 ? 0.5 - 0.5 * Math.cos((Math.PI * phase) / 0.45) : 0;
      if (phase > 0.45 && phase < 0.6) open = Math.cos(((phase - 0.45) / 0.15) * (Math.PI / 2));
      var buzz = open - before; // 口から出るときに高い音が立つ
      before = open;
      dull += (buzz - dull) * 0.75;
      var x = (dull * 6 + noise * 0.03) * now[3];
      for (k = 0; k < 4; k++) x = mouth[k].run(x);
      var y = x + breath.run(noise * now[4]) * 0.5;
      data[i] = y;
      peak = Math.max(peak, Math.abs(y));
    }
    // 大きさをそろえ、少しつぶして前に出す
    for (i = 0; i < data.length; i++) data[i] = Math.tanh((data[i] / peak) * 2.2) * 0.95;
    return data;
  }

  ui.voice = { calls: CALLS, first: FIRST, render: render };
})();
