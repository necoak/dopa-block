// 効果音。Web Audio で作る（音のファイルは使わない）。最初に指で触ったあとから鳴る。
// 入切は M1 では保存しない（docs/backlog.md T-107 の3）。
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});
  var doc = globalThis.document;

  var ctx = null;
  var out = null;
  var noise = null;

  // れんぞくの音：1〜8個めは、ドレミファソラシド。9個めからはかけ声（src/ui/voice.js）が付き、
  // 音は ファ → ソ → ド と解決して、その先は ド・ミ・ソ・ミ を回る（いつまで続いても濁らず、高くなりすぎない）
  var SCALE = [523.25, 587.33, 659.26, 698.46, 783.99, 880, 987.77, 1046.5];
  var ABOVE = [1396.91, 1567.98];
  var ROUND = [1046.5, 1318.51, 1567.98, 1318.51];
  function streakHz(n) {
    if (n <= 8) return SCALE[n - 1];
    if (n <= 10) return ABOVE[n - 9];
    return ROUND[(n - 11) % 4];
  }
  // かけ声の下で鳴らす和音
  var CHORD = { fire: [349.23, 440, 523.25], thunder: [392, 493.88, 587.33], dopa: [523.25, 659.26, 783.99] };
  // ブロックを動かす音の段（ド・レ・ミ・ソ・ラ。れんぞくの音と混ざっても濁らない）
  var STEPS = [523.25, 587.33, 659.26, 783.99, 880, 1046.5, 1174.66, 1318.51];

  var echo = null; // 響き（やまびこ）へ送る口
  var shouts = {}; // かけ声の波形
  var shouting = null; // 最後の声。次の声が始まるときに引っこめる

  // 声は少し重いので、触られたあとの空き時間に1つずつ作る
  function prepare() {
    ui.voice.calls.forEach(function (c, i) {
      setTimeout(function () {
        try {
          var data = ui.voice.render(c.key, 24000);
          var buffer = ctx.createBuffer(1, data.length, 24000);
          buffer.getChannelData(0).set(data);
          shouts[c.key] = buffer;
        } catch (e) { /* 声がなくても、ほかの音は鳴る */ }
      }, 60 * (i + 1));
    });
  }

  // 前の声が、言葉と分かるところ（HOLD 秒）まで済んでから鳴らす。もう1つ待っているときは鳴らさない（遅れてたまらないように）
  var HOLD = { fire: 0.46, thunder: 0.52, dopa: 0.44 };
  var LATE = 0.7;
  var free = 0; // 次の声を始めてよい時刻
  // 純粋な関数：いま now で、free まで空かないとき、いつ始めるか。鳴らさないなら -1
  function turnOf(now, until) {
    return until - now > LATE ? -1 : Math.max(now, until);
  }
  function shout(key, rate) {
    var t = turnOf(ctx.currentTime, free);
    if (!shouts[key] || t < 0) return;
    free = t + HOLD[key] / rate;
    if (shouting) shouting.gain.setTargetAtTime(0, t, 0.03);
    var src = ctx.createBufferSource();
    var g = ctx.createGain();
    src.buffer = shouts[key];
    src.playbackRate.value = rate;
    g.gain.value = 0.6;
    src.connect(g);
    g.connect(out);
    g.connect(echo);
    src.start(t);
    shouting = g;
  }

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
        out.gain.value = 0.55;
        out.connect(limiter);
        makeEcho(limiter);
        limiter.connect(ctx.destination);
        noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.6), ctx.sampleRate);
        var data = noise.getChannelData(0);
        for (var i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        prepare();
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
      if (o.last) [1, 1.25, 1.5, 2].forEach(function (k, i) { bell(hz * k * 0.5, 0.6, 0.2, 0.05 * i); });
    },
    // れんぞく9個めから：かけ声と、それぞれの効果音
    call: function (o) {
      CHORD[o.key].forEach(function (hz) { tone({ from: hz, len: 0.5, vol: 0.13, type: 'sawtooth', soft: 2600, echo: true }); });
      if (o.key === 'fire') {
        hiss({ type: 'bandpass', from: 300, to: 2400, len: 0.55, vol: 1.5, attack: 0.12 });
        tone({ from: 90, to: 190, len: 0.5, vol: 0.6, attack: 0.1 });
      } else if (o.key === 'thunder') {
        [0, 0.06, 0.15].forEach(function (at, i) { hiss({ type: 'highpass', from: 5200, to: 1200, len: 0.1 + 0.05 * i, vol: 0.9, at: at }); });
        hiss({ from: 1100, to: 90, len: 0.8, vol: 1.4, at: 0.04 });
        tone({ from: 110, to: 34, len: 0.7, vol: 0.7, at: 0.04 });
      } else {
        tone({ from: 170, to: 42, len: 0.4, vol: 0.8 });
        hiss({ from: 5200, to: 260, len: 0.4, vol: 0.45 });
        [1046.5, 1318.51, 1567.98, 2093].forEach(function (hz, i) { bell(hz, 0.22, 0.12, 0.06 + i * 0.04); });
      }
      shout(o.key, o.key === 'dopa' ? [1, 1.06, 1.12, 1.06][(o.n - ui.voice.first - 2) % 4] : 1);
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
    // 面を消し切った：駆け上がって、和音で決める
    clear: function () {
      [523.25, 659.26, 783.99, 1046.5, 1318.51].forEach(function (hz, i) { bell(hz, 0.3, 0.26, i * 0.075); });
      [523.25, 783.99, 1046.5, 1567.98].forEach(function (hz) { tone({ from: hz, len: 0.9, vol: 0.14, at: 0.4, type: 'triangle', echo: true }); });
      hiss({ type: 'highpass', from: 5000, to: 9000, len: 0.7, vol: 0.12, at: 0.4 });
    },
  };

  var sound = {
    on: true,
    spy: null, // 自己テストが、鳴らしたはずの音を数える
    streakHz: streakHz,
    turnOf: turnOf,
    hold: HOLD,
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
