// 振動の自己テスト（docs/backlog.md T-401）。検査用の1枚 dist/index.test.html にだけ入る。
// 端末へ渡す口（ui.buzz.send）か navigator.vibrate を差し替えて数え、本物は呼ばない。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.testKit;
  var $ = kit.$;
  var need = kit.need;
  var view = kit.view;

  // 場面の長さ（D-058）。timing.js の数とは別に、ここにも書いて突き合わせる
  var WANT = { out: '15', big: '20,30,40', last: '35', hammer: '30', bomb: '60', rocket: '40', over: '40', finale: '50,750,50,750,90' };

  // 1画面の上限（20秒）に入るように、軽い見本（play:item・clear:close・clear:item）で走らせる。
  // 音と振動を、出た順に集める。音の1つ1つについて、出るはずの振動（want）を、鳴った時のようすから決める
  async function feel(fn) {
    var keep = [ui.buzz.send, ui.buzz.ready];
    var log = [];
    ui.buzz.ready = true;
    ui.buzz.send = function (p) { log.push({ buzz: String(p), at: performance.now() }); };
    ui.sound.spy = function (name, o) {
      var want = null;
      if (name === 'pop') want = o.last ? 'last' : o.n % 5 === 0 ? 'big' : 'out';
      else if (name === 'stuck') want = $('[data-over]') ? 'over' : null;
      else if (name === 'fanfare') want = 'finale';
      else if (/^(hammer|bomb|rocket)$/.test(name)) want = name;
      log.push({ sound: name, want: want, at: performance.now() });
    };
    log.buzzes = function () { return log.filter(function (x) { return x.buzz; }).map(function (x) { return x.buzz; }).join(' '); };
    log.wants = function () { return log.filter(function (x) { return x.want; }).map(function (x) { return x.want; }); };
    // 振動が、出るはずの音と1つずつ組になり、ほかには1回も出ていないか
    log.check = function () {
      var due = null;
      log.forEach(function (x) {
        if (x.want) {
          need(!due, due && due.sound + ' に振動がない');
          due = x;
        } else if (x.buzz) {
          need(due, 'よけいな振動: ' + x.buzz);
          need(x.buzz === WANT[due.want], due.want + ' の長さが ' + x.buzz);
          need(x.at - due.at <= 30, due.want + ' が、音から ' + Math.round(x.at - due.at) + 'ms おくれた');
          due = null;
        }
      });
      need(!due, due && due.sound + ' に振動がない');
    };
    try {
      return await fn(log);
    } finally {
      ui.buzz.send = keep[0];
      ui.buzz.ready = keep[1];
      ui.sound.spy = null;
    }
  }
  function quiet() { return kit.until(function () { return !ui.play.ghosts(); }, 2000); }
  function third(movesLeft, items) { kit.begin('normal', { stage: 3, movesLeft: movesLeft, items: items || {} }); }

  ui.registerSelfTest('振動：お祝いの長さが、3つの山の時刻に合う。動きを減らす設定には、振動がない', function () {
    var T = ui.timing(true);
    var p = T.buzz.finale;
    var F = T.finale;
    if (F.bang + p[0] + p[1] !== F.peaks[0] || F.peaks[0] + p[2] + p[3] !== F.peaks[1] || p.length !== 5) return '山とずれている';
    return Object.keys(T.buzz).every(function (k) { return String(T.buzz[k]) === WANT[k]; }) || '長さが違う';
  }, { screen: 'finale' });

  kit.moving('振動：1個・5の倍数・最後の1個で1回ずつ、音と同時。つかむ・引く・置く・警告・もどす・出られない・ボタン・札では出ない', 'play', 'item', function () {
    ui.motionOverride = 'normal';
    return feel(async function (log) {
      // 出さない操作だけ
      third(23, { hammer: 20, rocket: 1 });
      for (var i = 0; i < 6; i++) kit.putAside();
      need($('[data-warn]'), '警告が出ていない');
      kit.click('[data-undo]');
      ['hammer', 'rocket', 'rocket', 'rocket'].forEach(kit.press);
      var b = view().board.blocks[0];
      var c = kit.middle(b);
      kit.fire('pointerdown', kit.point(c.x, c.y));
      kit.fire('pointermove', kit.point(c.x + 0.4, c.y));
      kit.fire('pointerup', kit.point(c.x, c.y));
      kit.begin('dopa', {});
      var shut = view().board.blocks.filter(function (k) { return Dopa.board.tap(view().board, k.id).blocked; })[0];
      kit.tapBlock(shut.id);
      await kit.sleep(100);
      kit.click('[data-go="map"]');
      var names = log.map(function (x) { return x.sound; });
      need(['grab', 'land', 'warn', 'undo', 'pick', 'no'].every(function (n) { return names.indexOf(n) >= 0; }), '試していない音がある: ' + names.join());
      need(!log.buzzes(), '出さない場面で震えた: ' + log.buzzes());
      // 引いて、面の最後まで（16個）。札が出て、次の面へ進むまで
      third(23);
      log.length = 0;
      kit.solve('n006', 19);
      await kit.skipCard();
      log.check();
      need(log.wants().join() === 'out,out,out,out,big,out,out,out,out,big,out,out,out,out,big,last', '引いたとき: ' + log.wants().join());
      // タップで、面の最後まで。15個めは最後の1個
      kit.begin('dopa', {});
      log.length = 0;
      kit.tapOut();
      need(await kit.until(function () { return $('.card'); }, 3000), '札が出ない');
      log.check();
      need(log.wants().join() === 'out,out,out,out,big,out,out,out,out,big,out,out,out,out,last', 'タップしたとき: ' + log.wants().join());
    });
  });

  kit.moving('振動：アイテムは壊れるときに1回。もどして取りやめた爆発では出ない。手数0では出ず、「ここまで！」の札で1回', 'play', 'item', function () {
    ui.motionOverride = 'normal';
    return feel(async function (log) {
      for (var key in ui.timing().fuse) {
        third(30, { hammer: 1, bomb: 1, rocket: 1 });
        log.length = 0;
        kit.press(key);
        var from = performance.now();
        kit.tapCell(2.5, 3.5);
        need(!log.buzzes(), key + '：押したときに震えた');
        need(await quiet(), key + '：壊れない');
        log.check();
        need(log.buzzes() === WANT[key], key + '：' + log.buzzes());
        need(log.filter(function (x) { return x.buzz; })[0].at - from >= ui.timing().fuse[key] - 5, key + '：早い');
      }
      // 手数0の知らせ → バクダンで「ここまで！」→ すぐもどす → 使い直して、札まで待つ
      third(12, { bomb: 1 });
      log.length = 0;
      kit.solve('n006', 12);
      need(view().phase === 'stuck' && await quiet(), '止まらない');
      log.check();
      log.length = 0;
      kit.press('bomb');
      kit.tapCell(0.5, 0.5);
      need(view().phase === 'over', '「ここまで！」にならない');
      kit.click('[data-undo]');
      await kit.sleep(ui.timing().fuse.bomb + 500);
      need(!log.buzzes(), 'もどしたのに震えた: ' + log.buzzes());
      kit.press('bomb');
      kit.tapCell(0.5, 0.5);
      need(await kit.until(function () { return $('[data-over]'); }, 1500), '札が出ない');
      await kit.sleep(100);
      log.check();
      need(log.wants().join() === 'bomb,over', log.wants().join());
    });
  });

  kit.moving('振動：音なし・動きを減らす設定・見本・触る前では出ない。音を切るか画面を離れると、その場で止まる', 'play', 'item', function () {
    // 1個出す・アイテム・「ここまで！」・お祝い
    var all = async function () {
      third(30, { hammer: 1 });
      kit.solve('n006', 8);
      kit.press('hammer');
      kit.tapBlock(view().board.blocks[0].id);
      need(await quiet(), '壊れない');
      third(20);
      kit.dragTo(6, { x: 4, y: 6 }, 3);
      kit.dragTo(6, { x: 4, y: 5 }, 3);
      need(await kit.until(function () { return $('[data-over]'); }, 1000), '札が出ない');
      var on = ui.sound.on;
      ui.open('finale', 'dopa'); // 音の入切も、保存のとおりに戻る
      ui.sound.on = on;
      ui.app.still = false;
      ui.show('finale');
      await kit.sleep((ui.timing().finale.bang || 0) + 60);
      ui.open('title');
    };
    return feel(async function (log) {
      ui.motionOverride = 'normal';
      try {
        ui.sound.on = false;
        await all();
        need(!log.length, '音なしで震えた: ' + log.buzzes());
      } finally {
        ui.sound.on = true;
      }
      ui.motionOverride = 'reduce';
      await all();
      need(log.wants().length > 5 && !log.buzzes(), '動きを減らす設定で震えた: ' + log.buzzes());
      ui.motionOverride = 'normal';
      ui.app.still = true;
      ui.buzz('bomb');
      need(!log.buzzes(), '見本で震えた');
      ui.app.still = false;
      ui.buzz.ready = false;
      kit.fire('pointerup', { x: 1, y: 1 });
      ui.buzz('bomb');
      need(!ui.buzz.ready && !log.buzzes(), '触る前に震えた');
      ui.buzz.ready = true;
      ui.buzz.stop();
      need(!log.buzzes(), '震えていないのに、止める合図を出した');
      ui.buzz('bomb');
      ui.sound.toggle();
      ui.sound.toggle();
      ui.buzz('bomb');
      ui.show('title');
      need(log.buzzes() === '60 0 60 0', '止まらない: ' + log.buzzes());
    });
  });

  // 振動が使えない端末：口がない・断られる・例外
  kit.moving('振動：使えない端末でも、通常とドパモードの1面を最後まで遊べて、例外も断りの言葉も出ない', 'clear', 'close', async function () {
    ui.motionOverride = 'normal';
    var own = Object.getOwnPropertyDescriptor(navigator, 'vibrate');
    var ready = ui.buzz.ready;
    var errors = [];
    var calls = 0;
    var note = function (e) { errors.push(String(e.message || e.reason)); };
    var ways = [undefined, function () { calls++; return false; }, function () { calls++; throw new Error('振動できない'); }];
    addEventListener('error', note);
    addEventListener('unhandledrejection', note);
    try {
      ui.buzz.ready = true;
      for (var i = 0; i < ways.length; i++) {
        Object.defineProperty(navigator, 'vibrate', { configurable: true, value: ways[i] });
        for (var k = 0; k < 2; k++) {
          calls = 0;
          if (k) {
            kit.begin('dopa', {});
            kit.tapOut();
          } else {
            third(23);
            kit.solve('n006', 19);
          }
          need(!/振動|バイブ/.test($('#app').textContent), '断りの言葉がある');
          await kit.skipCard();
          need(view().phase === 'play' && !kit.mismatch(), '次の面へ進まない');
          need(calls === (i ? [16, 15][k] : 0), '端末に ' + calls + '回');
        }
      }
      need(!errors.length, errors.join());
    } finally {
      ui.buzz.ready = ready;
      if (own) Object.defineProperty(navigator, 'vibrate', own);
      else delete navigator.vibrate;
      removeEventListener('error', note);
      removeEventListener('unhandledrejection', note);
    }
  });

  kit.moving('振動：お祝いは、ばーんで3つの山の分を1回。途中で飛ばすと、残りの山は来ない。最後まで見たら、止める合図も要らない', 'clear', 'item', function () {
    ui.motionOverride = 'normal';
    var T = ui.timing().finale;
    var go = function () {
      ui.open('finale', 'dopa');
      ui.app.still = false;
      ui.show('finale');
      return performance.now();
    };
    return feel(async function (log) {
      var stops = [T.bang - 300, T.bang + 200, T.peaks[0] + 200];
      for (var i = 0; i < stops.length; i++) {
        log.length = 0;
        var t = go();
        while (performance.now() - t < stops[i]) await kit.sleep(8);
        $('.finale').click();
        need(ui.app.screen === 'result', '飛ばせない');
        await kit.sleep(100);
        need(log.buzzes() === (i ? WANT.finale + ' 0' : ''), stops[i] + 'ms で飛ばしたとき: ' + log.buzzes());
      }
      log.length = 0;
      t = go();
      need(await kit.until(function () { return ui.app.screen === 'result'; }, T.end + 1000), '結果へ進まない');
      log.check();
      need(log.buzzes() === WANT.finale, log.buzzes());
      need(Math.abs(log.filter(function (x) { return x.buzz; })[0].at - t - T.bang) < 200, 'ばーんとずれた');
    });
  });
})();
