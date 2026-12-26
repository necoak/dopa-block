// 効果音。Web Audio で作る（音のファイルは使わない）。最初に指で触ったあとから鳴る。
// 入切を覚えるのは src/ui/saved.js。
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});
  var doc = globalThis.document;

  var ctx = null;
  var out = null;
  var noise = null;

  // れんぞくの音：1〜8個めは、ドレミファソラシド。9個めからは、かけ声の字（src/ui/calls.js）といっしょに和音が付く。
  // ファ → ソ → ド と解決して、その先は4つの和音（ド・ラ・ファ・ソ）を回る。いつまで続いても、次を聞きたくなる形で、高くなりすぎない
  var SCALE = [523.25, 587.33, 659.26, 698.46, 783.99, 880, 987.77, 1046.5];
  var ABOVE = [
    { top: 1396.91, chord: [349.23, 440, 523.25] },
    { top: 1567.98, chord: [392, 493.88, 587.33] },
  ];
  var ROUND = [
    { top: 1046.5, chord: [523.25, 659.26, 783.99] },
    { top: 1318.51, chord: [440, 523.25, 659.26] },
    { top: 1396.91, chord: [349.23, 440, 523.25] },
    { top: 1567.98, chord: [392, 493.88, 587.33] },
  ];
  function stepOf(n) { return n <= 10 ? ABOVE[n - 9] : ROUND[(n - 11) % ROUND.length]; }
  function streakHz(n) { return n <= 8 ? SCALE[n - 1] : stepOf(n).top; }
  // ブロックを動かす音の段（ド・レ・ミ・ソ・ラ。れんぞくの音と混ざっても濁らない）
  var STEPS = [523.25, 587.33, 659.26, 783.99, 880, 1046.5, 1174.66, 1318.51];

  var echo = null; // 響き（やまびこ）へ送る口

  // 0.15秒おきに小さくなって返る、軽い響き
  function makeEcho(to) {
    var delay = ctx.createDelay(0.5);
    var again = ctx.createGain();
    var dull = ctx.createBiquadFilter();
    echo = ctx.createGain();
    echo.gain.value = 0.16;
    delay.delayTime.value = 0.15;
    again.gain.value = 0.32;
    dull.type = 'lowpass';
    dull.frequency.value = 3200;
    echo.connect(delay);
    delay.connect(dull);
    dull.connect(again);
    again.connect(delay);
    dull.connect(to);
  }

  // 指で触った合図の中で呼ぶ（スマホのブラウザは、それより前に音を出せない）
  function unlock(e) {
    if (e && e.isTrusted === false) return; // 自己テストの作った操作では鳴らさない
    if (!sound.on) return;
    try {
      if (!ctx) {
        var Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!Ctx) return;
        ctx = new Ctx();
        var limiter = ctx.createDynamicsCompressor();
        out = ctx.createGain();
        out.gain.value = 0.7;
        out.connect(limiter);
        makeEcho(limiter);
        limiter.connect(ctx.destination);
        noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.6), ctx.sampleRate);
        var data = noise.getChannelData(0);
        for (var i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      }
      if (ctx.state !== 'running') {
        var p = ctx.resume();
        if (p && p.catch) p.catch(function () {});
      }
    } catch (err) {
      ctx = null; // 音が使えなくても遊べる
    }
  }

  // 音ひとつ。from → to へ高さが動き、len 秒で消える。soft：これより高い音をけずる、echo：響かせる
  function tone(o) {
    var t = ctx.currentTime + (o.at || 0);
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.from, t);
    osc.frequency.exponentialRampToValueAtTime(o.to || o.from, t + (o.bend || o.len));
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.vol, t + (o.attack || 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.len);
    if (o.soft) {
      var f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.soft;
      osc.connect(f);
      f.connect(g);
    } else osc.connect(g);
    g.connect(out);
    if (o.echo) g.connect(echo);
    osc.start(t);
    osc.stop(t + o.len + 0.02);
  }

  // ざらっとした音（破裂、砕ける）。filter の高さが from → to へ動く
  function hiss(o) {
    var t = ctx.currentTime + (o.at || 0);
    var src = ctx.createBufferSource();
    var f = ctx.createBiquadFilter();
    var g = ctx.createGain();
    src.buffer = noise;
    f.type = o.type || 'lowpass';
    f.frequency.setValueAtTime(o.from, t);
    f.frequency.exponentialRampToValueAtTime(o.to, t + o.len);
    g.gain.setValueAtTime(o.attack ? 0.0001 : o.vol, t);
    if (o.attack) g.gain.exponentialRampToValueAtTime(o.vol, t + o.attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.len);
    src.connect(f);
    f.connect(g);
    g.connect(out);
    src.loop = true;
    src.start(t);
    src.stop(t + o.len);
  }

  // 木琴のような、丸くて歯切れのよい音
  function bell(hz, len, vol, at) {
    tone({ from: hz, len: len, vol: vol, at: at, echo: true });
    tone({ from: hz * 4, len: len * 0.35, vol: vol * 0.28, at: at });
    tone({ from: hz * 2, len: len * 0.6, vol: vol * 0.22, at: at, type: 'triangle' });
  }

  var VOICES = {
    // 1個出た：「ぷにっ」とつぶれて、「ポーン」。n が増えるほど高い。大きいブロックほど、下の「ドン」が太い
    pop: function (o) {
      var hz = streakHz(o.n);
      tone({ from: 260, to: 900, bend: 0.05, len: 0.07, vol: 0.32 });
      bell(hz, 0.34, 0.5, 0.012);
      tone({ from: 210, to: 75, len: 0.09 + 0.02 * o.size, vol: 0.3 + 0.06 * o.size });
      hiss({ type: 'bandpass', from: 1400, to: 4200, len: 0.1, vol: 0.3 });
      if (o.last) [1, 1.5, 2, 3].forEach(function (k, i) { bell(hz * k * 0.5, 0.6, 0.2, 0.05 * i); });
    },
    // れんぞく9個めから：和音が「シャラン」と鳴り、絵に合わせた音が重なる
    call: function (o) {
      var chord = stepOf(o.n).chord;
      chord.forEach(function (hz) {
        tone({ from: hz, len: 0.7, vol: 0.16, type: 'triangle', echo: true });
        tone({ from: hz * 1.004, len: 0.45, vol: 0.05, type: 'sawtooth', soft: 1800 });
      });
      tone({ from: chord[0] / 2, len: 0.4, vol: 0.34 });
      if (o.look === 'heart') {
        // 下から上へ、すくい上げる
        chord.concat(chord.map(function (hz) { return hz * 2; })).forEach(function (hz, i) { bell(hz * 2, 0.26, 0.13, 0.05 + i * 0.045); });
      } else if (o.look === 'firework') {
        // 花火が3つ：「ドン」と、開いたあとの「パラパラ」
        [0.02, 0.15, 0.28].forEach(function (at, k) {
          tone({ from: 150 + k * 25, to: 48, len: 0.26, vol: 0.55, at: at });
          hiss({ from: 3600, to: 300, len: 0.22, vol: 0.5, at: at });
          for (var i = 0; i < 4; i++) bell(chord[(i + k) % 3] * 4, 0.12, 0.07, at + 0.08 + i * 0.035);
        });
      } else {
        // 低い「ドン」と、きらきらが駆け上がって下りる
        tone({ from: 170, to: 46, len: 0.3, vol: 0.5 });
        [0, 1, 2, 3, 4, 3, 5].forEach(function (k, i) { bell(chord[k % 3] * (k < 3 ? 2 : 4), 0.2, 0.1, 0.04 + i * 0.038); });
        hiss({ type: 'highpass', from: 6000, to: 9500, len: 0.4, vol: 0.09, attack: 0.05 });
      }
    },
    big: function () {
      [523.25, 659.26, 783.99, 1046.5, 1318.51].forEach(function (hz, i) { bell(hz, 0.34, 0.22, i * 0.045); });
    },
    // つかむ「ポコッ」、1マスごとの「コロッ」（続けて動かすほど、上がって下りて、玉が転がるように鳴る）、置く「コトッ」
    grab: function () {
      tone({ from: 330, to: 700, bend: 0.045, len: 0.09, vol: 0.34 });
      hiss({ type: 'highpass', from: 3000, to: 5000, len: 0.018, vol: 0.12 });
    },
    slide: function (o) {
      var top = STEPS.length - 1;
      var cells = Math.min(3, o.cells || 1); // 一気に動いたら「コロロッ」
      for (var i = 0; i < cells; i++) {
        var step = Math.max(0, (o.step || 1) - cells + i) % (top * 2);
        var hz = STEPS[step <= top ? step : top * 2 - step];
        var at = i * 0.03;
        tone({ from: hz * 1.5, to: hz, bend: 0.018, len: 0.1, vol: 0.3, at: at, attack: 0.002, echo: true });
        tone({ from: hz * 3.9, len: 0.03, vol: 0.1, at: at, attack: 0.001 });
        hiss({ type: 'bandpass', from: 3400, to: 2600, len: 0.014, vol: 0.3, at: at });
      }
    },
    land: function () {
      tone({ from: 420, to: 190, bend: 0.04, len: 0.11, vol: 0.42 });
      tone({ from: 1050, to: 800, len: 0.04, vol: 0.1, type: 'triangle' });
      hiss({ from: 2400, to: 500, len: 0.03, vol: 0.3 });
    },
    no: function () {
      tone({ from: 190, to: 165, len: 0.09, vol: 0.22, type: 'triangle' });
      tone({ from: 165, to: 140, len: 0.12, vol: 0.22, at: 0.1, type: 'triangle' });
    },
    pick: function () { tone({ from: 520, to: 780, len: 0.08, vol: 0.18 }); },
    charge: function (o) { tone({ from: 180, to: 900, len: o.ms / 1000, vol: 0.2, attack: (o.ms / 1000) * 0.8, type: 'triangle' }); },
    hammer: function () {
      tone({ from: 260, to: 70, len: 0.16, vol: 0.7 });
      hiss({ from: 5000, to: 700, len: 0.16, vol: 0.4 });
    },
    bomb: function () {
      tone({ from: 150, to: 38, len: 0.42, vol: 0.9 });
      hiss({ from: 4200, to: 160, len: 0.5, vol: 0.7 });
    },
    // 噴き出して、列を駆け抜ける
    rocket: function () {
      tone({ from: 170, to: 45, len: 0.3, vol: 0.8 });
      tone({ from: 300, to: 1500, bend: 0.22, len: 0.32, vol: 0.2, type: 'sawtooth', soft: 2400 });
      hiss({ type: 'bandpass', from: 700, to: 5200, len: 0.4, vol: 0.75 });
    },
    // もどす：巻き戻る「シュルッ」
    undo: function () {
      [880, 659.26, 523.25].forEach(function (hz, i) { tone({ from: hz, to: hz * 0.8, len: 0.09, vol: 0.2, at: i * 0.045, type: 'triangle' }); });
    },
    // 消せない手がかさんだ：弱いほうは、低く「ポン、ポン」と下りる。強いほうは、にごった「ブッ、ブッ、ブーッ」
    warn: function (o) {
      if (o.level < 2) {
        [392, 311.13].forEach(function (hz, i) {
          tone({ from: hz, len: 0.17, vol: 0.3, at: 0.08 + i * 0.13, type: 'triangle' });
          tone({ from: hz / 2, len: 0.15, vol: 0.2, at: 0.08 + i * 0.13 });
        });
        return;
      }
      [0, 0.13, 0.26].forEach(function (at, i) {
        var len = i < 2 ? 0.1 : 0.32;
        [311.13, 220].forEach(function (hz) { tone({ from: hz, len: len, vol: 0.17, at: 0.08 + at, type: 'sawtooth', soft: 1500 }); });
        tone({ from: 110, len: len, vol: 0.3, at: 0.08 + at });
      });
    },
    // 持ち手数がなくなった：やわらかく、問いかけるように
    stuck: function () {
      [659.26, 523.25, 587.33].forEach(function (hz, i) { bell(hz, 0.3, 0.2, i * 0.13); });
    },
    // 評価の札が出そろった：「ドン」と鳴ってから、倍率が大きいほど長く駆け上がる。アイテムは、箱が開くように「ポンッ、キラン」
    hit: function (o) {
      tone({ from: 240, to: 80, len: 0.16, vol: 0.5 });
      if (o.item) {
        tone({ from: 420, to: 1300, bend: 0.09, len: 0.12, vol: 0.3, at: 0.05 });
        [1567.98, 2093, 2637.02].forEach(function (hz, i) { bell(hz, 0.4, 0.2, 0.15 + i * 0.07); });
        return;
      }
      var notes = [783.99, 1046.5, 1318.51, 1567.98, 2093, 1567.98, 2093, 2637.02];
      var count = o.big ? notes.length : Math.min(5, o.multiplier + 1);
      for (var i = 0; i < count; i++) bell(notes[i], 0.32, 0.24, i * 0.06);
      if (!o.big) return;
      // big（いちばん上の評価）：花火が3つ開いて、和音が長く響く
      [0.05, 0.3, 0.55].forEach(function (at, k) {
        tone({ from: 160 + k * 25, to: 46, len: 0.3, vol: 0.6, at: at });
        hiss({ from: 3800, to: 260, len: 0.3, vol: 0.45, at: at });
      });
      [523.25, 783.99, 1046.5, 1318.51].forEach(function (hz) { tone({ from: hz, len: 1.3, vol: 0.13, at: 0.48, type: 'triangle', echo: true }); });
      hiss({ type: 'highpass', from: 6000, to: 9500, len: 1, vol: 0.1, at: 0.48, attack: 0.05 });
    },
    // 面を消し切った：駆け上がって、和音で決める。「ギリギリ！」は、「ドキッ、ドキッ」のあと、「ほっ」と下りて、やわらかく決まる
    clear: function (o) {
      if (o.grade === 'close') {
        [0, 0.17].forEach(function (at) {
          tone({ from: 120, to: 52, len: 0.12, vol: 0.8, at: at });
          tone({ from: 95, to: 46, len: 0.1, vol: 0.5, at: at + 0.08 });
        });
        hiss({ type: 'bandpass', from: 1500, to: 500, len: 0.36, vol: 0.22, at: 0.36, attack: 0.06 });
        tone({ from: 783.99, to: 392, bend: 0.22, len: 0.34, vol: 0.2, at: 0.36 });
        [523.25, 659.26, 783.99, 1046.5].forEach(function (hz, i) { bell(hz, 0.4, 0.22, 0.42 + i * 0.07); });
        [261.63, 392, 523.25, 659.26].forEach(function (hz) { tone({ from: hz, len: 1, vol: 0.14, at: 0.62, type: 'triangle', echo: true }); });
        return;
      }
      [523.25, 659.26, 783.99, 1046.5, 1318.51].forEach(function (hz, i) { bell(hz, 0.3, 0.26, i * 0.075); });
      [523.25, 783.99, 1046.5, 1567.98].forEach(function (hz) { tone({ from: hz, len: 0.9, vol: 0.14, at: 0.4, type: 'triangle', echo: true }); });
      hiss({ type: 'highpass', from: 5000, to: 9000, len: 0.7, vol: 0.12, at: 0.4 });
    },
  };

  var sound = {
    on: true,
    spy: null, // 自己テストが、鳴らしたはずの音を数える
    streakHz: streakHz,
    toggle: function (e) {
      sound.on = !sound.on;
      if (sound.on) unlock(e);
      if (!sound.on && ctx && ctx.state === 'running') {
        try { ctx.suspend().catch(function () {}); } catch (e) { /* 止められなくても、次の音は鳴らない */ }
      }
      return sound.on;
    },
    play: function (name, o) {
      if (!sound.on) return;
      if (sound.spy) sound.spy(name, o || {});
      if (!ctx || ctx.state !== 'running') return;
      try {
        VOICES[name](o || {});
      } catch (e) { /* 音が出なくても遊べる */ }
    },
  };
  ui.sound = sound;

  if (doc) {
    ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'].forEach(function (type) {
      doc.addEventListener(type, unlock, { capture: true, passive: true });
    });
  }
})();
