// 保存とつづきからの自己テスト（docs/api.md 8節「画面とのつなぎ」）。検査用の1枚 dist/index.test.html にだけ入る。
// 本物の localStorage は使わない。作りものの保存先（disk）に差し替え、ui.open('title') で「閉じて開き直した」をまねる。
// 1画面の上限（20秒）に入るように、タイトルの見本4つに分けて走らせる。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.testKit;
  var $ = kit.$;
  var need = kit.need;
  var view = kit.view;
  var click = kit.click;
  var KEY = Dopa.config.storage.key;
  var THIRD = { stage: 3, items: { hammer: 1, bomb: 1 } };

  // ---- 道具 ----
  // 作りものの保存先。text：いまの中身、writes：書いた文字列（順に）。fail：'read'・'write' なら、そこで例外
  function makeDisk(text, fail) {
    var disk = { text: text === undefined ? null : text, writes: [], reads: 0 };
    disk.getItem = function (key) {
      disk.reads++;
      if (fail === 'read') throw new Error('読めない');
      return key === KEY ? disk.text : null;
    };
    disk.setItem = function (key, value) {
      if (fail === 'write') throw new Error('いっぱい');
      need(key === KEY, '知らないキー: ' + key);
      disk.writes.push(value);
      disk.text = value;
    };
    return disk;
  }
  function saving(name, preset, fn) {
    kit.moving('保存：' + name, 'title', preset, async function (ctx) {
      var seed = ui.params.seed;
      ui.params.seed = '7'; // 新しい回の盤を、毎回同じにする
      ui.motionOverride = 'reduce';
      // 出そろった札を見せておく長さを待たない（その長さは selftest-play.js で見る）。1画面の上限の20秒に、余裕を残す
      var T = ui.timing();
      var seen = T.cardSeen;
      T.cardSeen = { plain: 0, good: 0, close: 0, great: 0, best: 0 };
      try {
        return await fn(ctx);
      } finally {
        T.cardSeen = seen;
        ui.params.seed = seed;
        ui.store.use();
      }
    });
  }
  // 閉じて、開き直す
  function reopen() { ui.open('title'); }
  function runsOf(run) { // 途中の回が run だけの形
    var runs = { normal: null, dopa: null };
    if (run) runs[run.mode] = run;
    return runs;
  }
  // 途中の回 run（と、そのほかの残すもの）が入った保存先で開く
  function openWith(run, more) {
    var disk = makeDisk(Dopa.save.serialize(Object.assign(Dopa.save.empty(), more, run ? { runs: runsOf(run), mode: run.mode } : null)));
    ui.store.use(function () { return disk; });
    reopen();
    return disk;
  }
  function resume() {
    need($('[data-resume]'), '「つづきから」が出ない');
    click('[data-resume]');
    need(ui.app.screen === 'play', '「つづきから」で遊べない');
    kit.settlePlay();
  }
  function kept(disk) { return Dopa.save.parse(disk.text).data; }
  function keptRun(disk) { return kept(disk).runs[ui.app.state.mode]; } // いま遊んでいるモードの、残っている回
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function openOne() {
    var b = view().board;
    return b.blocks.filter(function (k) { return !Dopa.board.tap(b, k.id).blocked; })[0].id;
  }
  // 出さずに1手（置き直し）
  function wander() {
    var b = view().board;
    b.blocks.some(function (k) {
      var to = Dopa.board.reach(b, k.id).filter(function (r) { return !r.exit && (r.x !== k.x || r.y !== k.y); })[0];
      if (!to) return false;
      var c = kit.middle(k);
      kit.fire('pointerdown', kit.point(c.x, c.y));
      for (var i = 1; i <= 6; i++) kit.fire('pointermove', kit.point(c.x + ((to.x - k.x) * i) / 6, c.y + ((to.y - k.y) * i) / 6));
      kit.fire('pointerup', kit.point(c.x + to.x - k.x, c.y + to.y - k.y));
      return true;
    });
  }

  // ---- 1. つづきから ----
  var SPOTS = {
    '通常の途中': {
      from: ['normal', THIRD],
      play: function () { kit.solve('n006', 8); },
      then: function () {
        need(!$('[data-undo]').disabled, '「もどす」が使えない');
        var want = Dopa.engine.apply(ui.app.state, { type: 'undo' }).state;
        click('[data-undo]');
        need(same(ui.app.state, want), '「もどす」の先が違う');
      },
    },
    'アイテムを使った直後（もどせない）': {
      from: ['normal', THIRD],
      play: function () { kit.press('hammer'); kit.tapBlock(4); },
      then: function () { need($('[data-undo]').disabled && $('[data-item="hammer"]').disabled, '「もどす」か、使ったハンマーが押せる'); },
    },
    '手数がなくなったところ': {
      from: ['normal', { stage: 3, movesLeft: 10, items: { hammer: 1, bomb: 1 } }],
      play: function () { kit.solve('n006', 10); },
      phase: 'stuck',
      then: function () { need($('[data-stuck]'), '知らせが出ていない'); },
    },
    '「ここまで！」（もどせる）': {
      from: ['normal', { stage: 3, movesLeft: 20, items: {} }],
      play: function () { kit.dragTo(6, { x: 4, y: 6 }, 3); kit.dragTo(6, { x: 4, y: 5 }, 3); },
      phase: 'over',
      then: function () {
        need($('[data-over] [data-undo]') && $('[data-over] [data-finish]'), '札が出ていない');
      },
    },
    'アイテムで「ここまで！」（もどせる）': {
      from: ['normal', { stage: 3, movesLeft: 12, items: { bomb: 1 } }],
      play: function () { kit.solve('n006', 12); kit.press('bomb'); kit.tapCell(0.5, 0.5); },
      phase: 'over',
      then: function () {
        var want = Dopa.engine.apply(ui.app.state, { type: 'undo' }).state;
        need(want.phase === 'stuck' && want.items.bomb === 1 && $('[data-over] [data-undo]'), '「1手もどす」がない');
      },
    },
    'ドパモードの途中': {
      from: ['dopa'],
      play: function () { for (var i = 0; i < 3; i++) kit.tapBlock(openOne()); },
      then: function () { need(!$('[data-moves]') && !$('[data-undo]'), '通常の形になっている'); },
    },
  };
  saving('つづきから：盤・手数・アイテム・れんぞく・かけら・「もどす」が、閉じる前と同じ', null, function () {
    var names = Object.keys(SPOTS);
    names.forEach(function (name) {
      var spot = SPOTS[name];
      openWith(ui.app.createFixed(spot.from[0], spot.from[1]));
      resume();
      spot.play();
      need(view().phase === (spot.phase || 'play'), name + '：ねらった形にならない（' + view().phase + '）');
      var before = JSON.stringify(ui.app.state);
      var seen = JSON.stringify(view());
      reopen();
      need(!ui.app.state, name + '：開き直しのまねで、前の回が残っている');
      var button = $('[data-resume]');
      need(button && button.hasAttribute('data-primary'), name + '：「つづきから」が主ボタンで出ない');
      need(button.getAttribute('data-resume') === spot.from[0] && button.textContent.indexOf(JSON.parse(seen).modeLabel + '・ステージ 1・' + JSON.parse(seen).stage + 'めんめ') > 0, name + '：どの回の続きか違う: ' + button.textContent);
      resume();
      need(JSON.stringify(ui.app.state) === before && JSON.stringify(view()) === seen, name + '：閉じる前と違う');
      var bad = kit.mismatch() || kit.wrongNumbers();
      need(!bad, name + '：' + bad);
      var n = view().streak.now;
      need(n < 2 || $('[data-stuck]') || $('[data-streak="' + n + '"]'), name + '：れんぞくが出ていない');
      spot.then();
    });
    return { ok: true, detail: names.join('、') };
  });

  // 前の版で、アイテムを使って「ここまで！」になった回。取り消しの控えがなく、もどせない（D-053）
  function oldOver() {
    var run = ui.app.solution.n006.slice(0, 12).reduce(function (state, m) {
      return Dopa.engine.apply(state, { type: 'move', id: m[0], to: { x: m[1], y: m[2] } }).state;
    }, ui.app.createFixed('normal', { stage: 3, movesLeft: 12, items: { bomb: 1 } }));
    run = Dopa.engine.apply(run, { type: 'item', item: 'bomb', x: 0, y: 0 }).state;
    need(run.phase === 'over' && run.history.length, '「ここまで！」にならない');
    return Object.assign({}, run, { history: [] });
  }

  saving('つづきから：面の終わりからでも、評価・スコア・もらったアイテム・かけらが同じで、2度もらわない', null, async function () {
    var disk = openWith(ui.app.createFixed('normal', THIRD, 2));
    resume();
    kit.solve('n006', 19);
    var clear = view().clear;
    need(clear && clear.item, 'アイテムをもらう形にならない');
    var before = JSON.stringify(ui.app.state);
    var count = function () { return $('[data-item="' + clear.item + '"] .count').textContent; };
    for (var i = 0; i < 2; i++) { // 面の終わりで2回閉じても同じ
      reopen();
      resume();
      need(view().phase === 'clear' && JSON.stringify(ui.app.state) === before && same(view().clear, clear), '閉じる前と違う');
      var has = view().items.filter(function (k) { return k.key === clear.item; })[0].left;
      need(count() === '×' + (has - 1), '札より先に、もらったアイテムが見えている');
      need(await kit.until(function () { return $('.card.open'); }, 1500), '評価の札が出ない');
      need(!kit.wrongCard(), kit.wrongCard());
      need($('.card').getAttribute('data-grade') === clear.grade && $('.card [data-score]').getAttribute('data-score') === String(clear.score) && $('[data-gift="' + clear.item + '"]'), '札の評価・スコア・アイテムが違う');
      need(count() === '×' + has, '札が出そろっても、アイテムの数が違う');
    }
    kit.tapCell(1, 1);
    need(await kit.until(function () { return view().stage === 4; }, 2500), '次の面へ進まない');
    need(view().shards.run === clear.gained && keptRun(disk).stage === 4 && kept(disk).progress.shards === 0, '次の面のかけらが違う');
    return { ok: true, detail: clear.label + '・' + clear.score + '・' + clear.item };
  });

  // ---- 2. かけらを、なくさない・2度足さない ----
  // 結果に着いたところで：この回の分だけが1回足され、同じ書き込みで run が消えている。描き直しても、開き直しても同じ
  function settledOnce(disk, writes, before, name) {
    var r = Dopa.engine.view(ui.app.state).result;
    var mode = ui.app.state.mode;
    need(ui.app.screen === 'result' && r, name + '：結果に着かない');
    var last = writes ? JSON.parse(disk.writes[writes - 1]).progress : before; // その前の書き込み（消し切った面の★とスコアは、もう入っている）
    need(last.shards === before.shards, name + '：結果の前に、かけらが足されている');
    var want = Dopa.progress.addRun(last, ui.app.state);
    need(disk.writes.length === writes + 1, name + '：結果に着く操作で ' + (disk.writes.length - writes) + '回書いた');
    var at = JSON.parse(disk.writes[disk.writes.length - 1]);
    need(at.runs[mode] === null && !('run' in at), name + '：同じ書き込みで、途中の回が消えていない');
    need(at.progress.shards === before.shards + r.shards, name + '：かけらが ' + at.progress.shards + '（' + before.shards + '＋' + r.shards + ' のはず）');
    need(same(at.progress, want.progress), name + '：記録が違う');
    need($('.sum [data-score]').getAttribute('data-score') === String(Dopa.progress.map(at.progress, mode).islands[0].score) && !kit.wrongResult(), name + '：ステージのスコア ' + kit.wrongResult());
    need(same(ui.saved.last, want), name + '：結果の画面に渡す答えが違う');
    var text = disk.text;
    ui.show('result');
    ui.show('result');
    reopen();
    need(!$('[data-resume]') && $('[data-mode="normal"]').hasAttribute('data-primary'), name + '：終わった回が続きになっている');
    reopen();
    need(disk.text === text && disk.writes.length === writes + 1 && same(ui.saved.data.progress, want.progress), name + '：描き直しか開き直しで変わった');
    return want.progress;
  }

  saving('結果に着くどの道でも、かけらは1回だけ足され、ステージのスコアと印は1回だけ', null, async function () {
    var had = Dopa.save.empty();
    had.progress.shards = 40;
    // 前に1度クリアしている。通常はどの面も低く、ドパモードは超えない数
    var ten = function (n) { return [[n, n, n, n, n, n, n, n, n, n]]; };
    had.progress.stars = Dopa.progress.cleanStars({ normal: ten(1), dopa: ten(4) });
    had.progress.scores = Dopa.progress.cleanScores({ normal: ten(5), dopa: ten(9999) });
    had.progress.shown = had.progress.scores;
    var seen = [];
    var run = async function (name, mode, from, play) {
      var disk = openWith(from.v ? from : ui.app.createFixed(mode, from), had);
      resume();
      need(disk.writes.length === 0, '続きを開いただけで書いた');
      var writes = await play(disk);
      var after = settledOnce(disk, writes, had.progress, name);
      seen.push(name + '＋' + (after.shards - had.progress.shards));
    };
    var quit = function (disk) {
      var writes = disk.writes.length;
      kit.giveUp();
      return writes;
    };
    await run('全部クリア', 'normal', { stage: 10 }, async function (disk) {
      kit.solve('n196', 27);
      need(view().phase === 'clear', '最後の面が終わらない');
      var writes = disk.writes.length;
      await kit.skipCard();
      return writes;
    });
    await run('手数がなくなって', 'normal', { stage: 3, movesLeft: 10, items: { hammer: 1, bomb: 1 } }, function (disk) {
      kit.solve('n006', 10);
      need(view().phase === 'stuck', '止まらない');
      return quit(disk);
    });
    await run('もう届かなくなって', 'normal', { stage: 3, movesLeft: 12, items: { bomb: 1 } }, async function (disk) {
      kit.solve('n006', 12);
      kit.press('bomb');
      kit.tapCell(0.5, 0.5);
      need(view().phase === 'over', '「ここまで！」にならない');
      var writes = disk.writes.length;
      need(await kit.until(function () { return $('[data-over] [data-undo]'); }, 1500), '「1手もどす」が出ない');
      await kit.sleep(ui.timing().over.guard + 20);
      click('[data-finish]');
      return writes;
    });
    // もどせない回：「けっかを見る」だけが出て、押せばすぐ、押さなくても2秒ほどで進む
    for (var k = 0; k < 2; k++) {
      await run('前の版の「ここまで！」' + (k ? '（押す）' : ''), 'normal', oldOver(), async function (disk) {
        var from = performance.now();
        need(!$('[data-undo]') && document.querySelectorAll('.over-ways button').length === 1 && !kit.wrongNumbers(), 'もどせない回の札が違う');
        if (k) {
          await kit.sleep(ui.timing().over.guard + 20);
          click('[data-finish]');
          return 0;
        }
        need(await kit.until(function () { return ui.app.screen === 'result'; }, 3500), '自動で結果へ進まない');
        var ms = performance.now() - from;
        need(ms > 1700 && ms < 2400, '自動で進むまで ' + Math.round(ms) + 'ms');
        return 0;
      });
    }
    await run('途中で', 'normal', THIRD, function (disk) { kit.solve('n006', 6); return quit(disk); });
    await run('何もしないで', 'normal', THIRD, quit);
    await run('ドパモードの全部クリア', 'dopa', { stage: 10 }, async function (disk) {
      kit.tapOut();
      var writes = disk.writes.length;
      await kit.skipCard();
      return writes;
    });
    return { ok: true, detail: seen.join('、') };
  });

  // ---- 3. 始めのアイテム ----（続きがあるのに新しく始めるときは selftest-map.js）
  // 始めのアイテム：選べるものを、選べる数ちょうどで渡す。足りなければハンマーで埋める
  saving('始めのアイテムの選びと音の設定が、遊んでも消えない。選べないものは渡さない', 'resume', function () {
    var all = Dopa.config.models.reduce(function (sum, m) { return sum + m.need; }, 0);
    var had = function (shards, items) {
      var d = Dopa.save.empty();
      d.progress.shards = shards;
      d.startItems = items;
      d.sound = false;
      return d;
    };
    [
      [0, [], { hammer: 1, bomb: 0, rocket: 0 }],
      [0, ['bomb'], { hammer: 1, bomb: 0, rocket: 0 }],
      [all, ['rocket'], { hammer: 1, bomb: 0, rocket: 1 }],
      [all, ['rocket', 'bomb', 'bomb'], { hammer: 0, bomb: 1, rocket: 1 }],
    ].forEach(function (c) {
      var disk = openWith(null, had(c[0], c[1]));
      kit.enter('normal');
      need(same(ui.app.state.items, c[2]), c[1].join() + ' で始めたら ' + JSON.stringify(ui.app.state.items));
      wander();
      need(disk.writes.length === 2 && disk.writes.every(function (t) { var d = JSON.parse(t); return same(d.startItems, c[1]) && d.sound === false; }), '選びか音の設定が消えた');
    });
    return true;
  });

  // ---- 4. 保存できない端末 ----
  var BROKEN = {
    '触ると例外': function () { throw new Error('触れない'); },
    '読むと例外': function () { return makeDisk(null, 'read'); },
    '書くと例外': function () { return makeDisk(null, 'write'); },
    'そもそもない': function () { return null; },
  };
  [null, 'series-link', 'moved', 'resume'].forEach(function (preset, i) {
    var name = Object.keys(BROKEN)[i];
    saving('保存できない端末（' + name + '）でも、始めから結果まで遊べて、かけらが足されていく', preset, async function () {
      ui.store.use(BROKEN[name]);
      reopen();
      need(!$('[data-resume]'), '続きがあることになっている');
      kit.enter('dopa');
      for (var stage = 1; stage <= view().stages && ui.app.screen === 'play'; stage++) {
        kit.tapOut();
        await kit.skipCard();
      }
      need(ui.app.screen === 'result', '結果に着かない');
      var one = Dopa.engine.view(ui.app.state).result.shards;
      need(one > 0 && ui.saved.data.progress.shards === one, 'かけらが足されていない');
      await kit.sleep(ui.timing().guard + 30);
      click('[data-go="map"]');
      kit.settleMap();
      click('.map [data-stage="1"]');
      need(ui.app.screen === 'play' && view().stage === 1, 'もう1度始まらない');
      kit.tapBlock(openOne());
      kit.giveUp();
      var two = Dopa.engine.view(ui.app.state).result.shards;
      need(two > 0 && ui.saved.data.progress.shards === one + two, '2回めのかけらが足されていない');
      await kit.sleep(ui.timing().guard + 30);
      click('[data-go="map"]');
      click('[data-go="title"]');
      click('[data-sound]');
      need(ui.app.screen === 'title' && !ui.sound.on, 'タイトルか音の入切が使えない');
      return { ok: true, detail: 'かけら ' + one + '＋' + two };
    });
  });

  // ---- 5. 壊れた保存 ----
  saving('壊れた保存でもふつうのタイトルが出る。途中の回だけ壊れていれば、かけらは残る。開いただけでは書かない', 'moved', function () {
    var good = Dopa.save.empty();
    good.progress.shards = 1234;
    good.runs.normal = Dopa.engine.create({ seed: 1, mode: 'normal', island: 1 });
    var text = Dopa.save.serialize(good);
    var swap = function (change) { var d = JSON.parse(text); change(d); return JSON.stringify(d); };
    var done = Dopa.engine.apply(good.runs.normal, { type: 'giveUp' }).state;
    var cases = [
      ['まだない', null, 0, false],
      ['空の文字列', '', 0, false],
      ['途中で切れた', text.slice(0, text.length / 2), 0, false],
      ['知らない format', swap(function (d) { d.format = 99; }), 0, false],
      ['別のもの', '[1,2]', 0, false],
      ['ふつう', text, 1234, true],
      ['回の版が違う', swap(function (d) { d.runs.normal.v = 1; }), 1234, false],
      ['回の盤が壊れた', swap(function (d) { d.runs.normal.board.blocks[0].x = 99; }), 1234, false],
      ['回が結果に着いている', swap(function (d) { d.runs.normal = done; }), 1234, false],
    ];
    cases.forEach(function (c) {
      var disk = makeDisk(c[1]);
      ui.store.use(function () { return disk; });
      reopen();
      need(ui.app.screen === 'title' && $('[data-primary]'), c[0] + '：タイトルが出ない');
      need(Boolean($('[data-resume]')) === c[3], c[0] + '：「つづきから」が' + (c[3] ? '出ない' : '出た'));
      need(!('run' in ui.saved.data) && !ui.saved.data.runs.dopa && Boolean(ui.saved.data.runs.normal) === c[3], c[0] + '：途中の回の残り方が違う');
      need(ui.saved.data.progress.shards === c[2], c[0] + '：かけらが ' + ui.saved.data.progress.shards);
      need(disk.reads === 1 && !disk.writes.length && disk.text === c[1], c[0] + '：開いただけで書いたか、何度も読んだ');
      if (c[3]) return;
      kit.enter('normal');
      need(ui.app.screen === 'play' && kept(disk).progress.shards === c[2] && keptRun(disk), c[0] + '：始められない');
    });
    return { ok: true, detail: cases.length + '通り' };
  });

  // ---- 6. 音の設定 ----
  saving('「音 なし」が開き直しても残って鳴らない。戻すと鳴る', 'moved', function () {
    var disk = openWith(null);
    var heard = 0;
    ui.sound.spy = function () { heard++; };
    var shown = function () { return $('[data-sound]').getAttribute('aria-pressed') === 'true'; };
    need(ui.sound.on && shown(), '始めから切れている');
    click('[data-sound]');
    need(!ui.sound.on && kept(disk).sound === false && disk.writes.length === 1, '「音 なし」が残らない');
    ui.sound.on = true; // 開き直しで、保存から読んだことを見る
    reopen();
    need(!ui.sound.on && !shown() && $('[data-sound]').textContent.indexOf('なし') > 0, '開き直したら、音ありに戻った');
    heard = 0;
    kit.enter('dopa');
    kit.tapBlock(openOne());
    need(heard === 0, '「音 なし」なのに鳴った');
    need(kept(disk).sound === false, '遊んだら、音の設定が消えた');
    reopen();
    click('[data-sound]');
    reopen();
    need(ui.sound.on && shown() && kept(disk).runs.dopa, '戻しても残らないか、途中の回が消えた');
    resume();
    heard = 0;
    kit.tapBlock(openOne());
    need(heard > 0, '戻しても鳴らない');
    return true;
  });

  // ---- 7. 書く時機 ----
  saving('書くのは操作1回につき1回。引いている途中や、道のないタップでは書かない', 'series-link', async function () {
    var disk = openWith(ui.app.createFixed('normal', THIRD));
    resume();
    var made = function (what, count, fn) {
      var from = disk.writes.length;
      fn();
      need(disk.writes.length - from === count, what + 'で ' + (disk.writes.length - from) + '回書いた（' + count + '回のはず）');
      need(!count || same(keptRun(disk), view().phase === 'result' ? null : ui.app.state), what + '：書いた回が、いまの回と違う');
    };
    var b = view().board;
    var k = b.blocks.filter(function (x) { return Dopa.board.reach(b, x.id).some(function (r) { return !r.exit && (r.x !== x.x || r.y !== x.y); }); })[0];
    var to = Dopa.board.reach(b, k.id).filter(function (r) { return !r.exit && (r.x !== k.x || r.y !== k.y); })[0];
    var c = kit.middle(k);
    made('引いている途中', 0, function () {
      kit.fire('pointerdown', kit.point(c.x, c.y));
      for (var i = 0; i <= 40; i++) kit.fire('pointermove', kit.point(c.x + ((to.x - k.x) * i) / 40, c.y + ((to.y - k.y) * i) / 40));
    });
    await kit.sleep(60);
    made('引いて止めているあいだ', 0, function () {});
    made('離したとき', 1, function () { kit.fire('pointerup', kit.point(c.x + to.x - k.x, c.y + to.y - k.y)); });
    made('「もどす」', 1, function () { click('[data-undo]'); });
    made('アイテムを持つだけ', 0, function () { kit.press('hammer'); });
    made('アイテムを使ったとき', 1, function () { kit.tapBlock(view().board.blocks[0].id); });
    made('「ステージ」', 0, function () { click('[data-go="map"]'); });
    disk = openWith(ui.app.createFixed('normal', { stage: 3, movesLeft: 10, items: { hammer: 1, bomb: 1 } }));
    resume();
    made('止まるまでの10手', 10, function () { kit.solve('n006', 10); });
    need(view().phase === 'stuck', '止まらない');
    made('「おわる」の1回め', 0, function () { click('[data-giveup]'); });
    made('「おわる」の2回め', 1, function () { click('[data-giveup]'); });
    // ドパモード：道のないタップは、光るだけ
    disk = openWith(ui.app.createFixed('dopa'));
    resume();
    made('道のないタップ', 0, function () {
      kit.tapBlock(3);
      need($('[data-blocker]'), 'ブロック3 に道がある');
    });
    made('タップで出したとき', 1, function () { kit.tapBlock(openOne()); });
    // 1回の大きさと時間（いちばん大きい盤で、もどせる控えも入った形）
    var data = Dopa.save.empty();
    openWith(ui.app.createFixed('normal', { stage: 10 }, 7));
    resume();
    wander();
    data.runs = { normal: ui.app.state, dopa: ui.app.createFixed('dopa', { stage: 10 }) };
    var size = Dopa.save.serialize(data).length;
    var start = performance.now();
    for (var i = 0; i < 200; i++) Dopa.save.serialize(data);
    var each = (performance.now() - start) / 200;
    need(size < 20000 && each < 2, '1回 ' + size + '字・' + each.toFixed(2) + 'ms');
    return { ok: true, detail: '1回 ' + size + '字、文字列にするのに ' + each.toFixed(3) + 'ms' };
  });

  // ---- 8. 確認用の URL ----
  ui.registerSelfTest('保存：確認用の URL では読み書きしない', function () {
    var bad = ['seed=1', 'screen=play', 'preset=resume', 'selftest'].filter(function (q) { return !ui.isCheckUrl(new URLSearchParams(q)); });
    if (bad.length) return '確認用と見ない: ' + bad.join('、');
    if (ui.isCheckUrl(new URLSearchParams('')) || ui.isCheckUrl(new URLSearchParams('utm=1'))) return 'ふつうの URL を確認用と見た';
    if (ui.store.enabled() || ui.store.write(KEY, 'x') || ui.store.read(KEY) !== null) return 'いま開いているページで、読み書きできる';
    return true;
  }, { screen: 'title' });

  // ---- 9. 見本 title:resume ----
  ui.registerSelfTest('タイトル：見本 resume は、いちばん下が「つづきから」で、どの回かが分かり、一覧へ行く2つも見える', function (ctx) {
    var button = $('[data-resume]');
    if (['resume', 'busy'].indexOf(ctx.params.preset) < 0) return !button || '続きがないのに「つづきから」がある';
    var v = Dopa.engine.view(ui.saved.data.runs.normal);
    if (!button || !button.hasAttribute('data-primary') || button.getAttribute('data-resume') !== v.mode) return '「つづきから」が主ボタンでない';
    if (button.textContent !== 'つづきから' + v.modeLabel + '・' + 'ステージ 1・' + v.stage + 'めんめ') return '言葉が違う: ' + button.textContent;
    var others = Array.prototype.slice.call(ctx.root.querySelectorAll('.actions [data-mode]'));
    if (others.map(function (n) { return n.getAttribute('data-mode') + n.textContent; }).join() !== 'dopaドパモードステージへ,normal通常ステージへ' || $('[data-confirm]')) return '一覧へ行く2つがないか、2回押しがある';
    var top = button.getBoundingClientRect().top;
    return others.every(function (n) { return n.getBoundingClientRect().bottom <= top; }) || '「つづきから」がいちばん下でない';
  }, { screen: 'title' });

  // ---- 済んだ面を、一覧から遊び直す（D-066。前の「結果の面のやり直し」に替わるもの） ----
  saving('ドパモードの面を一覧から遊び直す：途中で閉じても続きから遊べ、かけらは前の回と遊び直しの分が1回ずつ、スコアは高いほうが残る', 'series-link', async function () {
    var had = Dopa.save.empty();
    had.progress.stars = Dopa.progress.cleanStars({ dopa: [[4, 4, 4, 4, 4, 4, 4, 4, 4]] });
    // 最後の面を消し切って結果に着く
    var disk = openWith(ui.app.createFixed('dopa', { stage: 10 }), had);
    resume();
    kit.tapOut();
    var writes = disk.writes.length;
    var rated = kept(disk).progress; // ★とスコアは、消し切ったときに入っている
    need(rated.stars.dopa[0][9] > 0 && rated.shards === 0, '★が残っていないか、かけらが早い');
    await kit.skipCard();
    var done = ui.app.state;
    var first = Dopa.progress.addRun(rated, done).progress;
    need(first.shards > 0 && same(kept(disk).progress, first) && disk.writes.length === writes + 1, '1回めの結果が違う');
    var playFrom = async function (stage) {
      await kit.sleep(ui.timing().guard + 30);
      writes = disk.writes.length;
      click('[data-go="map"]');
      kit.settleMap();
      need(disk.writes.length === writes, '一覧へ行っただけで書いた');
      click('.map [data-stage="' + stage + '"]');
      need(ui.app.screen === 'play' && view().stage === stage && view().shards.run === 0, stage + '面から始まらない');
      need(disk.writes.length === writes + 1 && same(keptRun(disk), ui.app.state) && same(kept(disk).progress, ui.saved.data.progress), '遊び直しを始めたことが残っていない');
    };
    // 1手も指さずに閉じても、少し遊んで閉じても、続きから
    await playFrom(3);
    need(same(kept(disk).progress, first), '遊び直しただけで、かけらか記録が変わった');
    for (var i = 0; i < 2; i++) {
      var before = JSON.stringify(ui.app.state);
      reopen();
      need($('[data-resume]').textContent.indexOf('3めんめ') > 0, 'どの面か違う');
      resume();
      need(JSON.stringify(ui.app.state) === before && !kit.mismatch(), '遊び直しの続きが、閉じる前と違う');
      kit.tapBlock(openOne());
    }
    // 途中で終わる：消した分だけ足される。スコアは下がらない
    var second = Dopa.progress.addRun(first, Dopa.engine.apply(ui.app.state, { type: 'giveUp' }).state);
    kit.giveUp();
    need(second.gained > 0 && same(kept(disk).progress, second.progress) && keptRun(disk) === null, '遊び直しの分が、1回だけ足されていない');
    need(same(kept(disk).progress.scores, first.scores) && Dopa.progress.view(first).scores.dopa === Dopa.engine.view(done).result.score, 'スコアが残らない');
    // 何もしないで終わっても、前の回の分を足し直さない
    await playFrom(1);
    kit.giveUp();
    need(kept(disk).progress.shards === second.progress.shards && keptRun(disk) === null && ui.saved.last.gained === 0, '何も消していないのに、かけらが増えた');
    // 遊び直しの途中で閉じて、新しく始める：遊び直しで消した分だけ足される
    await playFrom(1);
    kit.tapBlock(openOne());
    var third = Dopa.progress.addRun(second.progress, Dopa.engine.apply(ui.app.state, { type: 'giveUp' }).state);
    reopen();
    kit.enter('dopa');
    need(third.gained > 0 && same(kept(disk).progress, third.progress) && view().shards.run === 0 && same(keptRun(disk), ui.app.state), '新しく始めたら、遊び直しの分が合わない');
    return { ok: true, detail: 'かけら ' + first.shards + ' → ' + second.progress.shards + ' → ' + third.progress.shards };
  });

  // 図鑑とタイトルの自己テスト（selftest-album.js）も使う道具
  Object.assign(kit, { makeDisk: makeDisk, saving: saving, reopen: reopen, openWith: openWith, resume: resume, kept: kept, same: same });
})();
