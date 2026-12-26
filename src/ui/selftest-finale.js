// 全部クリアのお祝いの自己テスト（docs/backlog.md T-308）。検査用の1枚 dist/index.test.html にだけ入る。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.testKit;
  var $ = kit.$;
  var $all = kit.$all;
  var need = kit.need;
  var KEY = Dopa.config.storage.key;

  function result() { return Dopa.engine.view(ui.app.state).result; }
  function comma(n) { return n.toLocaleString('en-US'); }

  // お祝いの画面が view.result のとおりか（動き終わった形）
  function wrong(ctx) {
    var v = Dopa.engine.view(ui.app.state);
    var r = v.result;
    var bad = [];
    var box = $('[data-finale]');
    if (!box || box.getAttribute('data-finale') !== v.mode) return 'お祝いの画面でない';
    if ($('[data-board]') || $('.card') || $('.fin-before')) bad.push('盤か札が残っている');
    if ($('.fin-title').textContent !== v.islandLabel + 'クリア！') bad.push('言葉');
    var more = v.island === v.islands ? 'つぎの ステージは つくっているよ' : null; // いまできている最後のステージ
    if (($('.finale [data-more]') ? $('.finale [data-more]').textContent : null) !== more) bad.push('つぎのステージの一言');
    if (/しま|ちず/.test(box.textContent)) bad.push('使わない言葉');
    if ($all('[data-finale] [data-grade]').map(function (n) { return n.getAttribute('data-grade'); }).join() !== r.grades.join()) bad.push('メダルの並び');
    $all('.fin-medal').forEach(function (n, i) {
      var g = Dopa.config.rating.grades.filter(function (x) { return x.key === r.grades[i]; })[0];
      if (n.textContent !== String(r.stages - r.grades.length + 1 + i) || n.querySelectorAll('.stars .on').length !== g.stars || n.querySelectorAll('.stars svg').length !== 3) bad.push((i + 1) + 'つめのメダル');
      if (Math.abs(n.getBoundingClientRect().top - $all('.fin-medal')[i - (i % 5)].getBoundingClientRect().top) > 1) bad.push('メダルが5つずつでない');
    });
    var score = $('.finale [data-score]');
    var total = Dopa.progress.map(ui.saved.data.progress, v.mode).islands[v.island - 1].score; // 一覧と同じ、ステージのスコア
    if (score.getAttribute('data-score') !== String(total) || score.textContent !== comma(total) || $('.fin-score').textContent !== 'ステージのスコア' + comma(total)) bad.push('スコア');
    // 字が画面の幅いっぱい（8割以上）で、画面からはみ出さない
    var app = $('#app').getBoundingClientRect();
    $all('.fin-line').forEach(function (line) {
      var a = line.firstChild.getBoundingClientRect();
      var b = line.lastChild.getBoundingClientRect();
      if (b.right - a.left < app.width * 0.8 || a.left < app.left || b.right > app.right) bad.push('字の幅 ' + Math.round(b.right - a.left));
    });
    // 粒は、読むものの後ろ
    var z = function (sel) { return Number(getComputedStyle($(sel)).zIndex); };
    if ($('.party-mid') && ['.fin-title', '.fin-medals', '.fin-score', '.fin-all'].some(function (sel) { return !(z(sel) > z('.party-mid')); })) bad.push('粒が、字の前に来る');
    if (/手/.test(box.textContent)) bad.push('手数がある');
    var kanji = kit.noKanji(ctx, v.mode);
    if (typeof kanji === 'string') bad.push(kanji);
    return bad.concat(ui.fitProblems($('#app')), ui.nowrapProblems($('#app'))).join(' / ');
  }

  ui.registerSelfTest('お祝い：見本は、字が幅いっぱい、メダルとスコアが view のとおりで、粒が端から端まである', function (ctx) {
    var bad = wrong(ctx);
    if (bad) return bad;
    if (result().grades.length !== result().stages) return 'メダルが面の数だけない';
    if ($('[data-show]').getAttribute('data-show') !== 'finale' || !$('.bow') || getComputedStyle($('[data-show]')).pointerEvents !== 'none') return '演出の層';
    var app = $('#app').getBoundingClientRect();
    var at = $all('.spark').map(function (n) { var r = n.getBoundingClientRect(); return { x: (r.left + r.width / 2 - app.left) / app.width, y: (r.top + r.height / 2 - app.top) / app.height }; });
    var ends = [at.some(function (p) { return p.x < 0.12; }), at.some(function (p) { return p.x > 0.88; }), at.some(function (p) { return p.y < 0.1; }), at.some(function (p) { return p.y > 0.7; })];
    if (ends.indexOf(false) >= 0) return '端まで届いていない: ' + ends.join();
    return at.length > 60 && at.length <= ui.timing(true).show.most || '粒が ' + at.length;
  }, { screen: 'finale' });

  ui.registerSelfTest('結果：一覧と同じすっきりした形で、かんむり・紙ふぶき・影のある札を置かない', function () {
    return !$('.result .crown, .dress, .medal, .result img') && $all('.r-island *').every(function (n) { return getComputedStyle(n).backgroundImage === 'none'; }) || '飾りがある';
  }, { screen: 'result' });

  // ---- 動き ----
  var disk = null;
  // 最後の面を消し切って、札が出るまで。保存先は作りもの
  async function toCard(mode, first) {
    var writes = [];
    disk = { text: null, writes: writes, getItem: function (k) { return k === KEY ? disk.text : null; }, setItem: function (k, t) { disk.text = t; writes.push(t); } };
    ui.store.use(function () { return disk; });
    if (first) ui.saved.load();
    kit.begin(mode, { stage: 10 });
    if (mode === 'dopa') kit.tapOut();
    else kit.solve('n196', 27);
    need(await kit.until(function () { return $('.card'); }, 4000), '札が出ない');
  }
  function press() { $('.finale').click(); }
  function finale(name, preset, fn) {
    kit.moving('お祝い：' + name, 'finale', preset, async function (ctx) {
      try {
        return await fn(ctx);
      } finally {
        ui.store.use();
      }
    });
  }

  finale('札のあとに自動で出て、メダルがドレミで灯り、山が3回来て、約4.5秒で結果へ。かけらは、その前に1回だけ入っている', null, async function (ctx) {
    ui.motionOverride = 'normal';
    var T = ui.timing().finale;
    var S = ui.timing().show;
    await toCard('normal', true);
    var had = JSON.parse(disk.text).progress.shards;
    var sounds = [];
    ui.sound.spy = function (name, o) { sounds.push({ name: name, n: o.n, at: performance.now() }); };
    need(await kit.until(function () { return ui.app.screen === 'finale'; }, 5000), 'お祝いが出ない');
    var t = performance.now();
    var writes = disk.writes.length;
    var kept = JSON.parse(disk.text);
    need(kept.runs.normal === null && kept.progress.shards === had + result().shards && result().shards > 0, 'お祝いの前に、かけらが入っていない');
    var flashes = [];
    var known = [];
    var most = 0;
    var dark = 0;
    var lit = [];
    var up = 0;
    var bang = 0;
    var scores = [];
    while (ui.app.screen === 'finale' && performance.now() - t < T.end + 1500) {
      var now = performance.now() - t;
      most = Math.max(most, $all('.spark').length);
      $all('.flash').forEach(function (n) {
        dark = Math.max(dark, Number(getComputedStyle(n).opacity));
        if (known.indexOf(n) < 0) { known.push(n); flashes.push(now); }
      });
      var on = $all('.fin-coin').filter(function (n) { return n.style.opacity !== '0'; }).length;
      need(on >= up, 'メダルが消えた');
      if (on > up) lit.push(up = on);
      if (!bang && $('.fin-title').style.opacity !== '0') {
        bang = now;
        need(on === result().grades.length, '字が、メダルより先に出た');
      }
      if (bang) scores.push(Number($('.finale [data-score]').getAttribute('data-score')));
      if (now > T.peaks[1] + T.pop + 60 && now < T.end - 300) {
        var bad = wrong(ctx);
        need(!bad, bad);
      }
      await kit.sleep(12);
    }
    var ms = performance.now() - t;
    need(ui.app.screen === 'result' && Math.abs(ms - T.end) < 500, '結果まで ' + Math.round(ms) + 'ms');
    need(Math.abs(bang - T.bang) < 200, '字が ' + Math.round(bang) + 'ms');
    need(sounds.filter(function (s) { return s.name === 'medal'; }).map(function (s) { return s.n; }).join() === result().grades.map(function (g, i) { return i + 1; }).join(), 'メダルの音');
    need(sounds.filter(function (s) { return s.name === 'fanfare'; }).length === 1, 'ファンファーレ');
    need(scores.every(function (n, i) { return !i || n >= scores[i - 1]; }) && scores.indexOf(0) >= 0, 'スコアが数え上がらない');
    need(most > 60 && most <= S.most, '粒が ' + most);
    need(flashes.length === 3 && dark <= 0.35 && flashes[1] - flashes[0] > S.lightGap && flashes[2] - flashes[1] > S.lightGap, '光 ' + flashes.map(Math.round).join() + '、濃さ ' + dark);
    need(!$('[data-show]') && !$('.spark'), '演出の層が残っている');
    need($('[data-tally]') && await kit.until(function () { return !$('.fin-veil'); }, 800), '数え上げが始まらないか、色が残っている');
    need(await kit.until(function () { return !$('[data-tally]'); }, 3000) && $('[data-growing]'), '続けて、模型の伸びが始まらない');
    need(disk.writes.length === writes && !kit.wrongResult(), 'お祝いのあとで、保存か結果が変わった: ' + kit.wrongResult());
    return { ok: true, detail: '結果まで ' + Math.round(ms) + 'ms、粒は最大 ' + most };
  });

  finale('途中で閉じても、かけらは1回だけで、続きは残らない。メダルの数だけ登る', null, async function () {
    ui.motionOverride = 'normal';
    for (var i = 0; i < 2; i++) {
      var mode = i ? 'dopa' : 'normal';
      ui.open('finale', i ? 'dopa' : null);
      var state = ui.app.state;
      disk = { text: null, writes: [], getItem: function () { return disk.text; }, setItem: function (k, t) { disk.text = t; disk.writes.push(t); } };
      ui.store.use(function () { return disk; });
      ui.saved.load();
      ui.saved.data.runs[mode] = state; // 本物と同じ道（note）で、結果に着かせる
      ui.saved.note(state);
      var seen = [];
      ui.sound.spy = function (name, o) { if (name === 'medal') seen.push(o.n); };
      ui.app.still = false;
      ui.show('finale');
      await kit.sleep(ui.timing().finale.bang - 20);
      need(seen.join() === '1,2,3,4,5,6,7,8,9,10', mode + 'の音の段 ' + seen.join());
      var text = disk.text;
      ui.open('title');
      need(!$('[data-resume]') && ui.saved.data.progress.shards === result2(state).shards && disk.text === text, mode + '：開き直すと、続きがあるか、かけらが違う');
      await kit.sleep(300);
      need(ui.app.screen === 'title' && !$('[data-show]') && seen.length === 10, mode + '：閉じたあとに続きが動いた');
    }
  });
  function result2(state) { return Dopa.engine.view(state).result; }

  finale('出た直後の連打は受けず、そのあとは、いつ押してもすぐ結果へ。演出も音の予約も残らず、「ステージへ」に届かない', 'dopa', async function (ctx) {
    ui.motionOverride = 'normal';
    var T = ui.timing().finale;
    var stops = [ui.timing().guard + 20, T.bang - 60, T.bang + 120, T.peaks[1] + 150];
    for (var i = 0; i < stops.length; i++) {
      ui.open('finale', 'dopa');
      ui.app.still = false;
      ui.show('finale');
      var t = performance.now();
      press();
      await kit.sleep(150);
      press();
      need(ui.app.screen === 'finale', '出た直後の連打で飛んだ');
      while (performance.now() - t < stops[i]) await kit.sleep(8);
      var late = [];
      var hushed = 0;
      var keep = ui.sound.hush;
      ui.sound.hush = function () { hushed++; keep(); };
      try {
        press();
      } finally {
        ui.sound.hush = keep;
      }
      need(ui.app.screen === 'result' && hushed === 1 && !$('[data-show]') && !$('.finale'), stops[i] + 'ms で押しても、すぐ結果へ進まない');
      kit.click('[data-go="map"]'); // 続けて押した分
      need(ui.app.screen === 'result', '「ステージへ」に、連打が届いた');
      ui.sound.spy = function (name) { late.push(name); };
      var end = performance.now() + 500;
      while (performance.now() < end) {
        need(!$('[data-show]') && !$('.spark'), '押したあとに、演出が出た');
        need(late.indexOf('medal') < 0 && late.indexOf('fanfare') < 0, '押したあとに鳴った');
        await kit.sleep(20);
      }
      ui.sound.spy = null;
      kit.click('[data-go="map"]'); // 数え上げの途中：出そろうだけ
      need(ui.app.screen === 'result' && !kit.wrongResult(), '数え上げの途中の1回めで進んだか、出そろわない: ' + kit.wrongResult());
      await kit.sleep(ui.timing().guard + 20);
      kit.click('[data-go="map"]');
      need(ui.app.screen === 'map', '「ステージへ」で一覧へ行けない');
    }
  });

  finale('もう一度最後の面を遊んでも、また出る。途中でおわった回には出ない。動きを減らす設定では、止まった絵で2秒', 'dopa', async function (ctx) {
    ui.motionOverride = 'reduce';
    var T = ui.timing().finale;
    var again = function () { // 結果 → 一覧 → 10面め
      kit.click('[data-go="map"]');
      kit.settleMap();
      kit.click('.map [data-stage="10"]');
      need(ui.app.screen === 'play' && kit.view().stage === 10, '始まらない');
    };
    await toCard('dopa', true);
    kit.tapCell(1, 1);
    for (var i = 0; i < 2; i++) {
      need(await kit.until(function () { return ui.app.screen === 'finale'; }, 3000), (i + 1) + '回めのお祝いが出ない');
      var t = performance.now();
      need(!document.getAnimations().length && !$('[data-show]') && !wrong(ctx), '動いているか、形が違う: ' + wrong(ctx));
      need(JSON.parse(disk.text).runs.dopa === null, '続きが残っている');
      need(await kit.until(function () { return ui.app.screen === 'result'; }, T.end + 500), '進まない');
      need(performance.now() - t > T.end - 100, '早く進んだ');
      if (i) break;
      var shards = JSON.parse(disk.text).progress.shards;
      await kit.sleep(ui.timing().guard + 30);
      again();
      kit.tapOut();
    }
    need(JSON.parse(disk.text).progress.shards === shards + result().shards, '遊び直した分のかけらが違う');
    await kit.sleep(ui.timing().guard + 30);
    again();
    kit.giveUp();
    need(ui.app.screen === 'result' && !$('[data-cleared]'), '途中でおわったのに、お祝いになった');
  });
})();
