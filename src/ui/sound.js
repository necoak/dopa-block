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

  // れんぞくの音：1個ごとに1段ずつ上がる（5音の音階。どこで切れても濁らない）。
  // 15個めがいちばん高い。その先は、耳に痛くならないように、いちばん上の5段をくり返す
  var SCALE = [0, 2, 4, 7, 9];
  var BASE_HZ = 262;
  var TOP = 15;
  function streakHz(n) {
    var i = n <= TOP ? n - 1 : TOP - 5 + ((n - TOP - 1) % 5);
    return BASE_HZ * Math.pow(2, (Math.floor(i / 5) * 12 + SCALE[i % 5]) / 12);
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
        out.gain.value = 0.5;
        out.connect(limiter);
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

  // 音ひとつ。from → to へ高さが動き、len 秒で消える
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
    osc.connect(g);
    g.connect(out);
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
    g.gain.setValueAtTime(o.vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.len);
    src.connect(f);
    f.connect(g);
    g.connect(out);
    src.start(t);
    src.stop(t + o.len);
  }

  var VOICES = {
    // 1個出た：「ポン」。n が増えるほど高い。大きいブロックほど、下の「ドン」が太い
    pop: function (o) {
      var hz = streakHz(o.n);
      tone({ from: hz * 0.6, to: hz, bend: 0.04, len: 0.24, vol: 0.5 });
      tone({ from: hz * 2, len: 0.12, vol: 0.1, type: 'triangle' });
      tone({ from: 190, to: 80, len: 0.08 + 0.02 * o.size, vol: 0.22 + 0.06 * o.size });
      hiss({ type: 'highpass', from: 2600, to: 6000, len: 0.09, vol: 0.12 });
      if (o.last) {
        [1, 1.25, 1.5, 2].forEach(function (k, i) { tone({ from: hz * k, len: 0.5, vol: 0.16, at: 0.03 * i, type: 'triangle' }); });
      }
    },
    big: function () {
      [523, 659, 784, 1047, 1319].forEach(function (hz, i) { tone({ from: hz, len: 0.32, vol: 0.2, at: i * 0.045, type: 'triangle' }); });
    },
    grab: function () { tone({ from: 300, to: 380, len: 0.05, vol: 0.1 }); },
    slide: function () { tone({ from: 620, to: 520, len: 0.03, vol: 0.06 }); },
    land: function () { tone({ from: 240, to: 150, len: 0.09, vol: 0.32 }); },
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
    clear: function () {
      [523, 659, 784, 1047].forEach(function (hz, i) { tone({ from: hz, len: 0.36, vol: 0.24, at: i * 0.09, type: 'triangle' }); });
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
