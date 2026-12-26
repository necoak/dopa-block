// 地図の自己テスト（docs/backlog.md T-503、docs/api.md 11.7節）。検査用の1枚 dist/index.test.html にだけ入る。
// 保存先は、作りもの（selftest-save.js の openWith）。【動き】は、1画面の上限（20秒）に入るように見本に分ける。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.testKit;
  var $ = kit.$;
  var $all = kit.$all;
  var need = kit.need;
  var click = kit.click;
  var view = kit.view;
  var same = kit.same;
  var THIRD = { stage: 3, items: { hammer: 1, bomb: 1 } };
  var STAGES = Dopa.config.islands[0].normal.length;
  var SAVE = Dopa.config.halfStages + 1; // セーブポイントの面

  // ---- 道具 ----
  function attr(n, name) { return n.getAttribute(name); }
  function rect(n) { return n.getBoundingClientRect(); }
  function text(sel) { return $(sel) ? $(sel).textContent : null; }
  function dataMap(mode) { return Dopa.progress.map(ui.saved.data.progress, mode); }
  function stage(n) { return $('[data-island="1"] [data-stage="' + n + '"]'); }
  // 1つめの島の★（とスコア）が list の、残すもの
  function had(mode, list, shards) {
    var d = Dopa.save.empty();
    var table = {};
    table[mode] = [list];
    d.progress.stars = Dopa.progress.cleanStars(table);
    d.progress.scores = Dopa.progress.cleanScores(table);
    d.progress.shards = shards || 0;
    return d;
  }
  function many(n, value) { return Array.apply(null, Array(n)).map(function () { return value === undefined ? 3 : value; }); }
  function toMap(mode) {
    ui.show('title');
    click('[data-mode="' + mode + '"]');
    need(ui.app.screen === 'map' && attr($('[data-map]'), 'data-map') === mode, mode + ' の地図へ行けない');
  }
  function meets(a, b) { // 重なっているか
    var p = rect(a);
    var q = rect(b);
    return p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1;
  }

  // 地図が Dopa.progress.map と途中の回のとおりか。おかしいところの文字列（なければ ''）
  function wrongMap() {
    var mode = attr($('[data-map]'), 'data-map');
    var map = dataMap(mode);
    var run = ui.saved.data.runs[mode];
    var now = run ? { island: run.island, stage: run.stage } : map.now;
    var bad = [];
    var check = function (ok, why) { if (!ok) bad.push(why); };
    check(text('.m-head h1') === Dopa.config.runs[mode].label, 'モードの名前');
    var boxes = $all('[data-island]');
    check(boxes.map(function (n) { return attr(n, 'data-island'); }).join() === map.islands.map(function (i) { return i.island; }).reverse().join(), '島の並び（上が先の島）');
    map.islands.forEach(function (i) {
      var box = $('[data-island="' + i.island + '"]');
      check(box.hasAttribute('data-open') === i.open && box.hasAttribute('data-cleared') === i.cleared && box.hasAttribute('data-gold') === i.gold, '島の印');
      check(box.querySelector('h2').textContent === i.label && box.querySelectorAll('[data-flag]').length === 1, '島の名前か旗');
      var score = box.querySelector('[data-island-score]');
      check(i.score ? score && score.textContent === 'スコア ' + i.score.toLocaleString('en-US') && attr(score, 'data-island-score') === String(i.score) : !score, '島のスコア');
      check(box.querySelectorAll('[data-stage]').length === i.stages.length, '面の数');
      i.stages.forEach(function (s) {
        var n = box.querySelector('[data-stage="' + s.stage + '"]');
        var is = now.island === i.island && now.stage === s.stage;
        var name = s.stage + '面め：';
        check(n.querySelector('b').textContent === String(s.stage), name + '番号');
        check(attr(n, 'data-stars') === String(s.stars + (s.crown ? 1 : 0)), name + '★の値');
        check(n.hasAttribute('data-open') === s.open && n.hasAttribute('data-now') === is, name + '開いた印か、いまの印');
        check(n.matches('button') === (mode === 'dopa' && s.open), name + '押せる形');
        check(n.querySelectorAll('.m-stars').length === (s.cleared ? 1 : 0) && n.querySelectorAll('.m-stars .on').length === s.stars, name + '★の絵');
        check(Boolean(n.querySelector('.crown')) === s.crown, name + 'かんむり');
        var flag = n.querySelector('[data-save]');
        check(Boolean(flag) === s.save && (!flag || flag.hasAttribute('data-saved') === s.open), name + 'セーブの旗');
      });
      var can = i.stages.some(function (s) { return s.save && s.open; });
      check(box.querySelectorAll('[data-start]').length === (mode === 'normal' && i.open ? 1 : 0), '「はじめから」');
      check(box.querySelectorAll('[data-start-save]').length === (can ? 1 : 0), '「セーブポイントから」');
    });
    $all('.m-start').forEach(function (n) { check(n.hasAttribute('data-confirm') === Boolean(run), '2回押しの印'); });
    var main = $all('[data-primary]');
    var spec = map.islands[now.island - 1].stages[now.stage - 1];
    var name = run ? 'つづきから' : spec.save ? 'セーブポイントから' : 'はじめる';
    check(main.length === 1 && main[0].textContent === name + now.stage + 'めんめ' && attr(main[0], 'data-resume') === (run ? mode : null), '主ボタンが「' + (main[0] && main[0].textContent) + '」');
    check($('[data-sea]').firstElementChild.hasAttribute('data-more') && text('[data-more]') === 'つづきの しまは つくっているよ', '続きの島の1行');
    check(!/[一-鿿々]/.test($('[data-map]').textContent.replace(Dopa.config.runs.normal.label, '')), '漢字がある');
    return bad.concat(places()).join(' / ');
  }

  function nameOf(n) { return (attr(n, 'class') || attr(n, 'transform') || n.tagName) + n.textContent; }

  // 並びと場所：いまの面と主ボタンが見えていて、読むものどうしが重ならず、横に動かない
  function places() {
    var bad = [];
    var sea = $('[data-sea]');
    var top = rect($('.m-head')).bottom;
    var bottom = rect($('.m-foot')).top;
    var now = rect($('[data-now]'));
    if (now.top < top || now.bottom > bottom) bad.push('いまの面が見えていない ' + Math.round(now.top) + '〜' + Math.round(now.bottom));
    var main = rect($('[data-primary]'));
    if (main.top < bottom || main.bottom > innerHeight) bad.push('主ボタンが見えていない');
    if (rect($('[data-primary] span')).left < main.left + 48) bad.push('主ボタンの字が、再生の印に重なる');
    if (sea.scrollWidth > sea.clientWidth || getComputedStyle(sea).overflowX !== 'hidden' || document.documentElement.scrollWidth > innerWidth) bad.push('横に動く');
    if (document.documentElement.scrollHeight > innerHeight) bad.push('ページごと縦に動く');
    if (sea.scrollHeight <= sea.clientHeight || getComputedStyle(sea).overflowY !== 'auto' || getComputedStyle(sea).touchAction !== 'pan-y') bad.push('縦に動かせない');
    // 小さな絵は、読むもの・押すものの下に入らない（絵どうしは見ない）
    var read = $all('.m-sign, .m-start, .m-flag .f-cloth, [data-save], .m-ball b, .m-stars, .m-land g[transform], .m-node .crown');
    read.forEach(function (a, i) {
      read.slice(i + 1).forEach(function (b) {
        if (!meets(a, b)) return;
        var one = a.closest('[data-stage]');
        if (one && one === b.closest('[data-stage]') && !a.matches('b') && !b.matches('b')) return; // 同じ面の旗・かんむり・★は、数字にさえ重ならなければよい
        if (a.matches('g') && b.matches('g')) return;
        bad.push('重なり：' + nameOf(a) + ' と ' + nameOf(b));
      });
    });
    var foot = $('.m-foot').parentNode;
    if (rect(foot).bottom > innerHeight + 1) bad.push('画面の下にはみ出す');
    return bad.concat(ui.nowrapProblems($('#app')), ui.fitProblems($('#app')));
  }

  // ---- 見本 ----
  var SPECS = {
    '': function () {
      need(attr(stage(1), 'data-now') === '' && $all('.m-island [data-cleared], .m-island [data-saved]').length === 0, '始めたばかりの形でない');
      need(!$('[data-start-save]') && !$('[data-island-score]') && $('[data-start]') && text('[data-primary]').indexOf('はじめる') === 0, 'ボタンかスコア');
    },
    normal: function () {
      need(attr(stage(6), 'data-now') === '' && $('[data-saved]') && $('[data-resume]') && $('[data-start]') && $('[data-start-save]'), '6面めの途中でない');
      need(dataMap('normal').islands[0].stages.filter(function (s) { return s.cleared; }).length === 5, '★が5面でない');
    },
    dopa: function () {
      need(attr(stage(8), 'data-now') === '' && $all('button[data-stage]').length === 8 && !$('[data-save]') && !$('.m-start'), '8面めの形でない');
    },
    save: function () { need(attr(stage(6), 'data-now') === '' && $('[data-saved]') && text('[data-primary]').indexOf('セーブポイントから') === 0, 'セーブポイントの形でない'); },
    full: function () {
      need($('[data-gold] > [data-flag]') && $('.crown') && $all('.m-stars .on').length === STAGES * 3 && dataMap('normal').islands[0].score > 9999, '全部★3つの形でない');
    },
  };
  ui.registerSelfTest('地図：面・★・旗・スコア・ボタンが Dopa.progress.map のとおりで、重ならず、いまの面が見えている', function (ctx) {
    SPECS[ctx.params.preset || '']();
    return wrongMap() || { ok: true, detail: $all('[data-stage]').length + '面' };
  }, { screen: 'map' });

  ui.registerSelfTest('地図：見本は動かない。動くのは、いまの面の1か所だけ', function () {
    if (document.getAnimations().length) return '見本が動いている';
    var screen = $('.map');
    screen.classList.remove('still');
    var on = $all('#app *').filter(function (n) { return getComputedStyle(n).animationName !== 'none'; });
    screen.classList.add('still');
    return on.length === 1 && on[0].closest('[data-now]') ? true : '動くところが ' + on.length;
  }, { screen: 'map' });

  // ---- 動き ----
  function map(name, preset, fn) {
    kit.moving('地図：' + name, 'map', preset, async function (ctx) {
      ui.motionOverride = 'reduce';
      try {
        return await fn(ctx);
      } finally {
        ui.store.use();
      }
    });
  }
  function openOne() {
    var b = view().board;
    return b.blocks.filter(function (k) { return !Dopa.board.tap(b, k.id).blocked; })[0].id;
  }

  map('タイトルのモードのボタンで、そのモードの地図へ。主ボタンで、その面がすぐ始まる。地図とタイトルの「つづきから」は、閉じる前と同じ', null, function () {
    ['normal', 'dopa'].forEach(function (mode) {
      var disk = kit.openWith(null);
      toMap(mode);
      need(!disk.writes.length && !wrongMap(), mode + '：' + wrongMap());
      click('[data-go="title"]');
      need(ui.app.screen === 'title', 'タイトルへ戻れない');
      toMap(mode);
      click('[data-primary]');
      need(ui.app.screen === 'play' && view().mode === mode && view().stage === 1 && view().stages === STAGES && view().island === 1 && text('.stat-stage').indexOf('1/' + STAGES) === 0, mode + '：始まらない');
      if (mode === 'normal') kit.solve('n004', 4);
      else { kit.tapBlock(openOne()); kit.tapBlock(openOne()); }
      var before = JSON.stringify(ui.app.state);
      for (var i = 0; i < 2; i++) {
        kit.reopen();
        if (i) toMap(mode);
        var bad = i ? wrongMap() : '';
        need(!bad, bad);
        need(attr($('[data-resume]'), 'data-resume') === mode, '「つづきから」がない');
        click('[data-resume]');
        need(ui.app.screen === 'play' && JSON.stringify(ui.app.state) === before && !kit.mismatch() && !kit.wrongNumbers(), mode + (i ? '：地図' : '：タイトル') + 'の続きが、閉じる前と違う');
      }
    });
    return true;
  });

  map('通常の途中でドパモードを遊んで戻っても、通常の続きが残っている。逆も。タイトルの「つづきから」は、最後に遊んだモード', null, function () {
    ['normal', 'dopa'].forEach(function (mode) {
      var other = mode === 'normal' ? 'dopa' : 'normal';
      var disk = kit.openWith(null);
      kit.enter(mode);
      kit.press('hammer');
      kit.tapBlock(view().board.blocks[0].id);
      var before = JSON.stringify(ui.app.state);
      kit.reopen();
      kit.enter(other);
      kit.press('hammer');
      kit.tapBlock(view().board.blocks[0].id);
      need(JSON.stringify(kit.kept(disk).runs[mode]) === before && kit.kept(disk).mode === other, '遊び始めたら、もう1つの続きが変わった');
      kit.reopen();
      need(attr($('[data-resume]'), 'data-resume') === other, 'タイトルが、最後に遊んだモードでない');
      kit.enter(other); // 始め直しても、触らない
      need(kit.kept(disk).progress.shards > 0 && JSON.stringify(kit.kept(disk).runs[mode]) === before, '始め直したら、もう1つの続きが変わった');
      kit.giveUp();
      kit.reopen();
      need(attr($('[data-resume]'), 'data-resume') === mode, '残ったほうの続きが出ない');
      toMap(mode);
      click('[data-resume]');
      need(JSON.stringify(ui.app.state) === before, '続きが違う');
    });
    return true;
  });

  // 続きがあるのに、新しく始める
  map('続きがあるときの「はじめから」と「セーブポイントから」は2回押し。残っていた回のかけらは1回だけ足され、★は減らない', 'normal', async function () {
    var end = function (run) { // 残っていた回を閉じた形（企画書7節）
      if (run.phase === 'clear') run = Dopa.engine.apply(run, { type: 'next' }).state;
      return run.phase === 'result' ? run : Dopa.engine.apply(run, { type: 'giveUp' }).state;
    };
    var cases = [
      ['途中', THIRD, function () { kit.solve('n006', 6); }],
      ['面の終わり', THIRD, function () { kit.solve('n006', 19); }],
      ['最後の面の終わり', { stage: STAGES }, function () { kit.solve('n196', 27); }],
      ['止まったところ', { stage: 3, movesLeft: 10, items: { hammer: 1, bomb: 1 } }, function () { kit.solve('n006', 10); need(view().phase === 'stuck', '止まらない'); }],
      ['「ここまで！」', { stage: 3, movesLeft: 12, items: { bomb: 1 } }, function () { kit.solve('n006', 12); kit.press('bomb'); kit.tapCell(0.5, 0.5); need(view().phase === 'over', '「ここまで！」にならない'); }],
      ['1個も消していない', {}, function () {}],
    ];
    var seen = [];
    cases.forEach(function (c, i) {
      var disk = kit.openWith(ui.app.createIsland('normal', c[1]), had('normal', many(5, 2), 40));
      kit.resume();
      c[2]();
      var want = Dopa.progress.addRun(ui.saved.data.progress, end(ui.app.state));
      need(want.gained > 0 === i < 5, c[0] + '：かけらが ' + want.gained);
      kit.reopen();
      toMap('normal');
      need(!wrongMap(), c[0] + '：' + wrongMap());
      var writes = disk.writes.length;
      var sel = i % 2 ? '[data-start-save="1"]' : '[data-start="1"]';
      var word = text(sel);
      need(word === (i % 2 ? 'セーブポイントから' : 'はじめから') && !$(sel).hasAttribute('data-primary'), c[0] + '：言葉が違う');
      click(sel);
      need(ui.app.screen === 'map' && text(sel) === 'もう1どで はじまる' && disk.writes.length === writes && !places().length, c[0] + '：1回で始まったか、言葉がおかしい ' + places().join());
      click(sel);
      need(ui.app.screen === 'play' && view().stage === (i % 2 ? SAVE : 1) && view().shards.run === 0 && view().streak.now === 0, c[0] + '：始まらない');
      need(disk.writes.length === writes + 1 && same(kit.kept(disk).progress, want.progress), c[0] + '：書いたのが ' + (disk.writes.length - writes) + '回、かけらが ' + kit.kept(disk).progress.shards);
      need(kit.kept(disk).progress.stars.normal[0].every(function (n, k) { return n >= (k < 5 ? 2 : 0); }), c[0] + '：★が減った');
      need(same(kit.kept(disk).runs.normal, ui.app.state), c[0] + '：新しい回が残っていない');
      kit.reopen(); // すぐ閉じて、もう一度始め直しても、増えない
      kit.enter('normal');
      need(kit.kept(disk).progress.shards === want.progress.shards, c[0] + '：2度足された');
      seen.push(c[0] + '＋' + want.gained);
    });
    // 1回押したあと、ほかを触るか、少したつと戻る
    ui.reopen();
    var a = $('[data-start]');
    var b = $('[data-start-save]');
    a.click();
    a.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    need(a.classList.contains('sure'), '同じボタンに触っただけで戻った');
    b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    b.click();
    need(ui.app.screen === 'map' && a.textContent === 'はじめから' && b.classList.contains('sure'), '別々のボタンを1回ずつで始まったか、戻らない');
    need(await kit.until(function () { return !b.classList.contains('sure'); }, ui.timing().confirm + 500), '少したっても戻らない');
    // 面そのものは押せない
    $all('[data-stage]').forEach(function (n) { n.click(); });
    need(ui.app.screen === 'map' && ui.saved.data.runs.normal.stage === 6, '通常で、面を押すと始まった');
    return { ok: true, detail: seen.join('、') };
  });

  map('「セーブポイントから」は6面めから、始めの数のアイテムで始まる。5面めがまだの島には出ない', 'save', function () {
    // 5面めがまだ（とびとびに済んでいても）
    [[], many(4), [3, 3, 3, 3, 0, 3]].forEach(function (list) {
      kit.openWith(null, had('normal', list));
      toMap('normal');
      need(!$('[data-start-save]') && !wrongMap() && text('[data-primary]') === 'はじめる1めんめ', list.length + '面まで済んだ島：' + wrongMap());
    });
    // 主ボタン・島のボタンのどちらでも。クリアした島でも
    [[many(5), '[data-primary]'], [many(5), '[data-start-save]'], [many(8), '[data-primary]'], [many(STAGES), '[data-start-save]']].forEach(function (c) {
      var disk = kit.openWith(null, had('normal', c[0]));
      toMap('normal');
      need(!wrongMap(), wrongMap());
      click(c[1]);
      var fresh = Dopa.engine.create({ seed: 1, mode: 'normal', island: 1, startItems: ui.saved.picks() });
      need(ui.app.screen === 'play' && view().stage === SAVE && same(ui.app.state.items, fresh.items) && view().streak.now === 0 && view().score.run === 0, c[0].length + '面・' + c[1] + '：6面めから始まらない');
      need(disk.writes.length === 1 && same(kit.kept(disk).runs.normal, ui.app.state), '残っていない');
    });
    // クリアした島の「はじめから」は1回で
    kit.openWith(null, had('normal', many(STAGES)));
    toMap('normal');
    need($('[data-gold]') && text('[data-primary]') === 'はじめる1めんめ', 'クリアした島の主ボタン');
    click('[data-start]');
    need(view().stage === 1, '1面めから始まらない');
    return true;
  });

  map('ドパモードは、着いた面がどれでも1回で始まり、まだの面は押しても始まらない。続きがあっても同じ', 'dopa', function () {
    [false, true].forEach(function (left) {
      for (var n = 1; n <= STAGES; n++) {
        var disk = kit.openWith(left ? ui.app.createIsland('dopa', { stage: 2 }) : null, had('dopa', many(7, 4), 5));
        toMap('dopa');
        need(!wrongMap(), wrongMap());
        stage(n).click();
        if (n > 8) {
          need(ui.app.screen === 'map' && !disk.writes.length, n + '面めが始まった');
          continue;
        }
        need(ui.app.screen === 'play' && view().mode === 'dopa' && view().stage === n && disk.writes.length === 1, n + '面めが始まらない');
        need(kit.kept(disk).progress.shards === 5 && same(kit.kept(disk).progress.stars.dopa[0].slice(0, 7), many(7, 4)), '★かかけらが変わった');
      }
    });
    return true;
  });

  map('どの面が「いま」でも、開いたときに見えている。海だけが縦に動き、主ボタンはそのまま', 'full', async function () {
    ['normal', 'dopa'].forEach(function (mode) {
      for (var n = 0; n <= STAGES; n++) {
        kit.openWith(n % 2 ? ui.app.createIsland(mode, { stage: n }) : null, had(mode, many(n, 4)));
        toMap(mode);
        need(!wrongMap(), mode + ' ' + n + '面：' + wrongMap());
      }
    });
    ui.reopen();
    var sea = $('[data-sea]');
    var main = JSON.stringify(rect($('[data-primary]')));
    [0, sea.scrollHeight].forEach(function (to) {
      sea.scrollTop = to;
      need(JSON.stringify(rect($('[data-primary]'))) === main && !document.documentElement.scrollTop && !sea.scrollLeft, '海を動かすと、ほかも動く');
      var end = to ? $('.m-sign') : $('[data-more] p');
      need(rect(end).top >= rect($('.m-head')).bottom - 1 && rect(end).bottom <= rect($('.m-foot')).top + 1, 'はしまで動かしても、' + (to ? '島の名前' : '続きの1行') + 'が見えない');
    });
    return true;
  });

  map('消し切った面の★とスコアは、その回といっしょに1回で残り、閉じても、途中でおわっても、地図に出る。低い★では変わらない', 'full', async function () {
    var disk = kit.openWith(ui.app.createIsland('normal', THIRD), had('normal', [2, 2]));
    kit.resume();
    kit.solve('n006', 19);
    need(view().phase === 'clear', '消し切れない');
    var got = view().clear;
    var at = JSON.parse(disk.writes[18]);
    var before = JSON.parse(disk.writes[17]);
    need(disk.writes.length === 19 && before.runs.normal.phase === 'play' && before.progress.stars.normal[0][2] === 0 && at.runs.normal.phase === 'clear' && at.run === null, '1回で書いていない');
    need(at.progress.stars.normal[0][2] === got.stars + (got.crown ? 1 : 0) && at.progress.scores.normal[0][2] === got.score && at.progress.shards === 0, '★かスコアが違う');
    kit.reopen();
    need(kit.kept(disk).progress.stars.normal[0].join() === [2, 2, at.progress.stars.normal[0][2]].concat(many(7, 0)).join(), '閉じると違う');
    toMap('normal');
    need(!wrongMap(), wrongMap());
    // 前より低い★では変わらない。おわっても減らない
    disk = kit.openWith(Object.assign({}, ui.saved.data.runs.normal, { phase: 'play' }), had('normal', [2, 2, 4]));
    need(!$('[data-resume]'), 'おかしな回が残った');
    disk = kit.openWith(ui.app.createIsland('normal', { stage: 3, movesLeft: 19, items: {} }), had('normal', [2, 2, 4]));
    kit.resume();
    kit.solve('n006', 19);
    need(view().clear && view().clear.stars === 2 && kit.kept(disk).progress.stars.normal[0][2] === 4, '低い★で書きかえた');
    kit.reopen();
    toMap('normal');
    click('[data-start]');
    click('[data-start]');
    kit.giveUp();
    need(kit.kept(disk).progress.stars.normal[0].slice(0, 3).join() === '2,2,4' && kit.kept(disk).runs.normal === null, 'おわったら★が減ったか、続きが残った');
    return true;
  });

  map('通常で失敗したら、「もう1回」は、その半分の始めから。見本や結果で、★とスコアは消えない', 'save', async function () {
    var starts = [];
    [[4, 3], [8, 7], [3, 7], [7, STAGES]].forEach(function (c) { // 失敗した面、前に済んだ面の数（地図の「次」とは違う所からになる形も）
      kit.openWith(ui.app.createIsland('normal', { stage: c[0] }), had('normal', many(c[1], 2)));
      kit.resume();
      kit.giveUp();
      var kept = JSON.stringify(ui.saved.data.progress.stars);
      ui.saved.arrive(ui.app.state, 10);
      need(kept === JSON.stringify(ui.saved.data.progress.stars) && ui.saved.data.progress.scores.normal[0][0] === 2, '★かスコアが消えた');
      ui.app.still = true;
      ui.show('result');
      click('[data-go="again"]');
      need(ui.app.screen === 'play' && view().island === 1, '始まらない');
      starts.push(view().stage);
    });
    need(starts.join() === [1, SAVE, 1, SAVE].join(), '始め直す面が ' + starts.join());
    return true;
  });
})();
