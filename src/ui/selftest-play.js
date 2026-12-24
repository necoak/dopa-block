// プレイ画面と結果の自己テスト。検査用の1枚 dist/index.test.html にだけ入る。
// 【動き】の項目は、ページの中でポインターの操作を起こして確かめ、終わったら ui.reopen() で見本の形に戻す。
// 時間を食うので、通常の動きは見本なしの play、ドパモードの動きは play:dopa を開いたときだけ走らせる。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var doc = document;
  var SKIP = { ok: true, detail: 'この見本では走らせない' };

  // ---- 道具 ----
  function $(sel) { return doc.querySelector(sel); }
  function $all(sel) { return Array.prototype.slice.call(doc.querySelectorAll(sel)); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  async function until(fn, ms) {
    var end = performance.now() + (ms || 5000);
    while (performance.now() < end) {
      if (fn()) return true;
      await sleep(10);
    }
    return false;
  }
  function need(ok, why) { if (!ok) throw new Error(why); }
  function view() { return ui.play.view(); }
  function used() { return view().moves.used; }
  function cellPx() { return $('[data-board] .cell').getBoundingClientRect().width; }
  // 盤のマス（小数でよい）→ 画面の点
  function point(x, y) {
    var r = $('[data-board] .cell').getBoundingClientRect();
    return { x: r.left + x * r.width, y: r.top + y * r.width };
  }
  function fire(type, p, id) {
    var target = $('.stage') || doc.body;
    target.dispatchEvent(new PointerEvent(type, { pointerId: id || 1, pointerType: 'touch', isPrimary: !id || id === 1, clientX: p.x, clientY: p.y, bubbles: true, cancelable: true }));
  }
  function blockOf(id) { return view().board.blocks.filter(function (b) { return b.id === id; })[0]; }
  function middle(b) { return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; }
  function tapCell(x, y, id) {
    var p = point(x, y); // 押したことで画面が変わることがあるので、先に測る
    fire('pointerdown', p, id);
    fire('pointerup', p, id);
  }
  function tapBlock(id, pid) { var c = middle(blockOf(id)); tapCell(c.x, c.y, pid); }
  // 指をブロックのまん中に置き、行き先まで steps 回に分けて動かして離す
  function dragTo(id, to, steps) {
    var b = blockOf(id);
    var c = middle(b);
    fire('pointerdown', point(c.x, c.y));
    for (var i = 1; i <= steps; i++) fire('pointermove', point(c.x + ((to.x - b.x) * i) / steps, c.y + ((to.y - b.y) * i) / steps));
    fire('pointerup', point(c.x + to.x - b.x, c.y + to.y - b.y));
  }
  function press(key) { $('[data-item="' + key + '"]').click(); }
  function pressed(key) { return $('[data-item="' + key + '"]').getAttribute('aria-pressed') === 'true'; }

  // 盤の要素が view.board のとおりか。おかしいところの文字列（なければ ''）
  function mismatch() {
    var b = view().board;
    var board = $('[data-board]');
    var bad = [];
    if (board.getAttribute('data-w') !== String(b.w) || board.getAttribute('data-h') !== String(b.h)) bad.push('盤の大きさ');
    var list = $all('[data-block]');
    if (list.length !== b.blocks.length) bad.push('ブロックの数 ' + list.length + '（view は ' + b.blocks.length + '）');
    b.blocks.forEach(function (k) {
      var n = $('[data-block="' + k.id + '"]');
      if (!n) { bad.push('ブロック' + k.id + ' がない'); return; }
      ['color', 'x', 'y', 'w', 'h'].forEach(function (a) { if (n.getAttribute('data-' + a) !== String(k[a])) bad.push('ブロック' + k.id + ' の ' + a); });
    });
    var gates = $all('[data-exit]');
    if (gates.length !== b.exits.length) bad.push('出口の数');
    b.exits.forEach(function (e) {
      var n = $('[data-exit="' + e.color + '"]');
      if (!n || n.getAttribute('data-side') !== e.side || n.getAttribute('data-at') !== String(e.at) || n.getAttribute('data-len') !== String(e.len)) bad.push('出口 ' + e.color);
    });
    return bad.join(' / ');
  }

  // 動きが止まったあと、見えている位置もマスのとおりか（宙に残っていないか）
  function floating() {
    var size = cellPx();
    var bad = [];
    view().board.blocks.forEach(function (k) {
      var r = $('[data-block="' + k.id + '"]').getBoundingClientRect();
      var p = point(k.x, k.y);
      if (Math.abs(r.left - p.x) > 1 || Math.abs(r.top - p.y) > 1 || Math.abs(r.width - k.w * size) > 1 || Math.abs(r.height - k.h * size) > 1) bad.push('ブロック' + k.id + ' が ' + Math.round(r.left - p.x) + ',' + Math.round(r.top - p.y) + 'px ずれている');
    });
    if ($('.held')) bad.push('つかんだままのブロックがある');
    return bad.join(' / ');
  }

  // 引いている最中のブロックが、ほかのブロックに重なっていないか（つかむと3%大きく見せるので、その分は許す）
  function overlap(id) {
    var a = $('[data-block="' + id + '"]').getBoundingClientRect();
    var slack = cellPx() * 0.07;
    return $all('[data-block]').filter(function (n) {
      if (n.getAttribute('data-block') === String(id)) return false;
      var r = n.getBoundingClientRect();
      return Math.min(a.right, r.right) - Math.max(a.left, r.left) > slack && Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top) > slack;
    }).map(function (n) { return n.getAttribute('data-block'); });
  }

  // 動きの項目。開いている見本が preset のときだけ走らせ、終わったら（落ちても）元の形に戻す
  function moving(name, screen, preset, fn) {
    ui.registerSelfTest('【動き】' + name, async function (ctx) {
      if ((ctx.params.preset || null) !== preset) return SKIP;
      try {
        return (await fn(ctx)) || true;
      } finally {
        ui.motionOverride = null;
        ui.sound.spy = null;
        ui.reopen();
      }
    }, { screen: screen });
  }

  // ---- T-105：盤の絵 ----
  ui.registerSelfTest('プレイ：盤が view のとおりに描かれている', function () {
    var bad = mismatch() || floating();
    return bad || { ok: true, detail: view().board.blocks.length + '個と出口' + view().board.exits.length };
  }, { screen: 'play' });

  ui.registerSelfTest('プレイ：ブロックと出口に、色と印の両方がある', function () {
    // 印の形は色ごとに1つ（タイトルの絵の部品と同じ）。4色で全部違う
    var shapes = {};
    var bad = [];
    $all('[data-block], [data-exit]').forEach(function (n) {
      var path = n.querySelector('.mark path');
      var color = n.getAttribute('data-color');
      var d = path && path.getAttribute('d');
      if (!d) bad.push(color + ' に印がない');
      else if (shapes[color] && shapes[color] !== d) bad.push(color + ' の印が2種類ある');
      else shapes[color] = d;
    });
    var kinds = Object.keys(shapes).map(function (k) { return shapes[k]; });
    if (kinds.some(function (d, i) { return kinds.indexOf(d) !== i; })) bad.push('違う色に同じ印');
    return bad.join(' / ') || true;
  }, { screen: 'play' });

  ui.registerSelfTest('プレイ：1マスが44px以上（6×8 の盤・幅320×高さ560 でも）', function () {
    var min = parseFloat(getComputedStyle(doc.documentElement).getPropertyValue('--tap-min'));
    var small = ui.fitBoard({ w: 6, h: 8 }, { width: 320, height: 560 });
    var now = cellPx();
    if (small.cell < min) return '6×8 で ' + small.cell + 'px';
    if (6 * small.cell + 2 * small.wall > 320 || 8 * small.cell + 2 * small.wall > 560) return '6×8 の盤が画面より大きい';
    if (window.innerWidth >= 320 && window.innerHeight >= 560 && now < min) return 'いまの盤で ' + now + 'px';
    return { ok: true, detail: '6×8 で ' + small.cell + 'px、いま ' + now + 'px' };
  }, { screen: 'play' });

  ui.registerSelfTest('プレイ：残りの数・面・手数・アイテムが view のとおり', function (ctx) {
    var v = view();
    var bad = [];
    if ($('.stat-left .stat-value').textContent !== String(v.blocksLeft)) bad.push('残りの数');
    if ($('.stat-stage').textContent.indexOf(v.stage + '/' + v.stages) !== 0) bad.push('面');
    if (v.mode === 'normal' && $('.stat-moves .stat-value').textContent !== String(v.moves.used)) bad.push('手数');
    if (v.mode === 'dopa' && $('.stat-moves')) bad.push('ドパモードに手数がある');
    v.items.forEach(function (i) {
      var n = $('[data-item="' + i.key + '"]');
      if (n.textContent.indexOf(i.label) !== 0) bad.push(i.key + ' の名前');
      if (i.infinite ? !n.querySelector('.icon-infinite') : n.textContent.indexOf('×' + i.left) < 0) bad.push(i.key + ' の数');
    });
    if (ctx.root.querySelector('[data-primary]')) bad.push('主ボタンがある（D-007 では置かない）');
    if (ctx.root.getAttribute('data-phase') !== v.phase) bad.push('data-phase');
    return bad.join(' / ') || true;
  }, { screen: 'play' });

  function noKanji(ctx, mode) {
    if (mode !== 'dopa') return SKIP;
    var text = ctx.root.textContent + ctx.root.innerHTML.replace(/<[^>]*?aria-label="([^"]*)"[^>]*>/g, '$1');
    var m = /[一-鿿々]+/.exec(ctx.root.textContent) || /[一-鿿々]+/.exec(text);
    return m ? '漢字がある: ' + m[0] : true;
  }
  ui.registerSelfTest('プレイ：ドパモードの文字に漢字がない', function (ctx) { return noKanji(ctx, view().mode); }, { screen: 'play' });

  ui.registerSelfTest('プレイ：見本 item・blocked・chain の形', function (ctx) {
    var preset = ctx.params.preset;
    var ids = function (sel) { return $all(sel).map(function (n) { return Number(n.getAttribute('data-block')); }).sort(function (a, b) { return a - b; }).join(); };
    if (preset === 'item') {
      var hits = Dopa.board.targets(view().board, 'bomb', { x: 3, y: 4 });
      if (!pressed('bomb') || !$('.aim.on')) return 'バクダンを持ってねらっていない';
      return hits.length > 0 && ids('.target') === hits.join() || '光っているブロックが targets と違う';
    }
    if (preset === 'blocked') {
      var r = Dopa.board.tap(view().board, 5);
      if (!r.blocked) return '押したブロックに道がある';
      if (ids('[data-blocker]') !== r.blockers.slice().sort(function (a, b) { return a - b; }).join()) return '光っているブロックが blockers と違う';
      return $('[data-block="5"].pressed') && !$('.pressed[data-blocker]') ? true : '押したブロックが分からない';
    }
    if (preset === 'chain') {
      var n = view().chain.stageMax;
      if (n < Dopa.config.rules.bigChain) return '連鎖が小さい: ' + n;
      if ($('.combo').textContent !== n + 'れんさ') return '出ている数が違う: ' + $('.combo').textContent;
      return getComputedStyle($('.combo')).pointerEvents === 'none' || '指を通さない';
    }
    return SKIP;
  }, { screen: 'play' });

  // ---- T-106：通常の操作 ----
  moving('引く：指に付いてきて、離すと1手、元のマスなら0手', 'play', null, async function () {
    ui.start('normal');
    var b = blockOf(0);
    var c = middle(b);
    var node = $('[data-block="0"]');
    await sleep(ui.timing().enter * 3);
    var size = cellPx();
    var home = node.getBoundingClientRect();
    fire('pointerdown', point(c.x, c.y));
    for (var i = 1; i <= 13; i++) fire('pointermove', point(c.x + i / 10, c.y));
    var off = (node.getBoundingClientRect().left + node.getBoundingClientRect().right - home.left - home.right) / 2;
    need(Math.abs(off - 1.3 * size) < 1.5, '指が ' + Math.round(1.3 * size) + 'px 動いたのに、ブロックは ' + Math.round(off) + 'px');
    // 元のマスに戻して離す
    fire('pointermove', point(c.x, c.y));
    fire('pointerup', point(c.x, c.y));
    need(used() === 0, '元のマスで離したのに ' + used() + '手');
    dragTo(0, { x: 2, y: 0 }, 6);
    need(used() === 1, '離しても1手にならない: ' + used());
    need(blockOf(0).x === 2, '行き先が違う');
    // 動かさずに離す：揺れるだけで0手
    tapBlock(1);
    need(used() === 1, 'タップで手数が増えた');
    await sleep(ui.timing().settle + ui.timing().wiggle + 30);
    var bad = mismatch() || floating();
    need(!bad, bad);
  });

  moving('引く：でたらめに引き回しても、ほかのブロックに重ならず、盤の外に出ない', 'play', null, async function () {
    ui.start('normal');
    await sleep(ui.timing().enter * 3);
    var seed = 7;
    var rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    var checks = 0;
    var far = 0;
    for (var stage = 1; stage <= 3; stage++) {
      ui.play.enter((ui.reopen(), $('#app').textContent = '', $('#app')), Dopa.engine.create({ seed: 1, mode: 'normal', from: { stage: stage } }), { still: false });
      ui.motionOverride = 'reduce';
      await sleep(20);
      var board = view().board;
      for (var t = 0; t < 40; t++) {
        var b = board.blocks[Math.floor(rnd() * board.blocks.length)];
        var p = middle(b);
        fire('pointerdown', point(p.x, p.y));
        if (!$('.held')) throw new Error('つかめない: ' + b.id);
        for (var i = 0; i < 12; i++) {
          p = { x: p.x + (rnd() - 0.5) * 3, y: p.y + (rnd() - 0.5) * 3 };
          fire('pointermove', point(p.x, p.y));
          var hit = overlap(b.id);
          need(!hit.length, stage + '面のブロック' + b.id + ' が ' + hit.join() + ' に重なった');
          var r = $('.held').getBoundingClientRect();
          var o = point(0, 0);
          var e = point(board.w, board.h);
          var cell = cellPx();
          need(r.left > o.x - cell / 2 && r.top > o.y - cell / 2 && r.right < e.x + cell / 2 && r.bottom < e.y + cell / 2, 'ブロック' + b.id + ' が盤の外に出た');
          checks++;
          if (Math.abs(r.left - point(b.x, b.y).x) + Math.abs(r.top - point(b.x, b.y).y) > cell) far++;
        }
        fire('pointercancel', point(p.x, p.y));
        var back = $('[data-block="' + b.id + '"]').dopaAnim; // 元へ戻る途中の形と比べないように
        if (back) back.finish();
      }
      need(used() === 0, '中断したのに手数が増えた');
    }
    need(far > 50, 'ほとんど動いていない（' + far + '回）');
    return { ok: true, detail: checks + '回見た（うち1マス以上動いていたのは ' + far + '回）' };
  });

  moving('中断と2本の指で、ブロックが宙に残らない', 'play', null, async function () {
    ui.start('normal');
    var c = middle(blockOf(0));
    var d = middle(blockOf(8));
    fire('pointerdown', point(c.x, c.y));
    fire('pointermove', point(c.x + 1.4, c.y));
    fire('pointerdown', point(d.x, d.y), 2); // 2本目
    fire('pointermove', point(d.x, d.y + 1), 2);
    need($all('.held').length === 1, 'つかんだブロックが ' + $all('.held').length + '個');
    fire('pointercancel', point(c.x + 1.4, c.y));
    fire('pointerup', point(d.x, d.y + 1), 2);
    need(used() === 0, '中断で手数が増えた');
    // 引いている最中に、ほかのアプリへ
    fire('pointerdown', point(c.x, c.y));
    fire('pointermove', point(c.x + 1.4, c.y));
    window.dispatchEvent(new Event('blur'));
    need(!$('.held'), '画面を離れてもつかんだまま');
    fire('pointerup', point(c.x + 1.4, c.y));
    need(used() === 0, '画面を離れたのに手数が増えた');
    await sleep(ui.timing().settle + 400);
    var bad = mismatch() || floating();
    need(!bad, bad);
    dragTo(0, { x: 2, y: 0 }, 3);
    need(used() === 1, '中断のあとに引けない');
  });

  moving('盤の上で指を動かしても、ページが動かない・拡大しない', 'play', null, function () {
    var stage = $('.stage');
    need(getComputedStyle(stage).touchAction === 'none', 'touch-action が none でない');
    ['touchstart', 'touchmove'].forEach(function (type) {
      var e = new Event(type, { bubbles: true, cancelable: true });
      $('[data-block]').dispatchEvent(e);
      need(e.defaultPrevented, type + ' を止めていない');
    });
    dragTo(view().board.blocks[0].id, { x: 0, y: 5 }, 5);
    need(window.scrollY === 0 && doc.documentElement.scrollHeight <= window.innerHeight + 1, 'ページが動く');
  });

  moving('アイテム（通常）：持つ・持ち替える・手を離す・1回で手を離れる', 'play', null, async function () {
    ui.start('normal');
    press('bomb');
    need(pressed('bomb'), '持てない');
    press('hammer');
    need(pressed('hammer') && !pressed('bomb'), '持ち替えられない');
    press('hammer');
    need(!pressed('hammer'), '手を離せない');
    press('hammer');
    tapCell(2.5, 0.5); // 空いたマス
    need(pressed('hammer') && view().items[0].left === 1, '何も壊れないのに使ったことになった');
    var before = view().blocksLeft;
    var c = middle(blockOf(1));
    fire('pointerdown', point(c.x, c.y));
    need($('.aim.on') && $('.target'), 'ねらいが見えない');
    fire('pointerup', point(c.x, c.y));
    need(view().blocksLeft < before && !blockOf(1), '壊れていない');
    need(!ui.play.held() && !pressed('hammer') && $('[data-item="hammer"]').disabled, '1回で手を離れない');
    need(used() === 0, '手数が増えた');
    need(await until(function () { return !ui.play.ghosts(); }), '壊れたブロックが消えない');
    var bad = mismatch();
    need(!bad, bad);
  });

  moving('3面を通す：演出を待たずに次の手が指せ、押さなくても次の面へ進み、結果からもう1回', 'play', null, async function () {
    ui.start('normal');
    var skipped = 0;
    for (var stage = 1; stage <= 3; stage++) {
      need(view().stage === stage, stage + '面にならない');
      ui.app.solution[stage - 1].forEach(function (m, i, all) {
        dragTo(m[0], { x: m[1], y: m[2] }, 4); // 1つも待たない
        if (i === all.length - 1) return;
        if (ui.play.ghosts()) skipped++;
        var bad = mismatch();
        need(!bad, '演出の途中の盤が view と違う: ' + bad);
      });
      need(view().phase === 'clear', stage + '面が消し切れない（残り ' + view().blocksLeft + '）');
      need(await until(function () { return $('.banner'); }, 4000), '「クリア」の合図が出ない');
      if (stage === 2) tapCell(1, 1); // 2面だけ押して進める
      if (stage === 2) need(view().stage === 3, '押しても進まない');
      var next = stage;
      need(await until(function () { return next === 3 ? ui.app.screen === 'result' : view().stage === next + 1; }, 4000), '押さないと進まない');
    }
    need(skipped >= 2, '演出の途中で指せていない（' + skipped + '回）');
    var total = ui.app.solution.reduce(function (n, s) { return n + s.length; }, 0);
    need($('.result-moves b').textContent === String(total), '結果の手数が違う');
    await sleep(ui.timing().guard + 30);
    $('[data-go="again"]').click();
    need(ui.app.screen === 'play' && view().mode === 'normal' && view().stage === 1 && used() === 0, 'もう1回で始まらない');
  });

  // ---- T-106：ドパモードの操作 ----
  moving('ドパモード：タップで塊ごと出る（道のないほうを押しても）。道がなければ揺れて光る。引いても動く', 'play', 'dopa', async function () {
    ui.motionOverride = 'normal';
    ui.start('dopa');
    var b = view().board;
    // 自分には道がないが、仲間に道があるブロック（あれば）。なければ、くっついた塊のあるブロック
    var mate = b.blocks.filter(function (k) {
      return !Dopa.board.tap(b, k.id).blocked && !Dopa.board.reach(b, k.id).some(function (r) { return r.exit; });
    })[0];
    need(mate, '仲間に道があるだけのブロックが、この盤にない');
    var gone = Dopa.board.tap(b, mate.id).steps.filter(function (s) { return s.type === 'blockOut'; });
    need(gone.length > 1, '塊になっていない');
    // 道のない塊
    var stuck = b.blocks.filter(function (k) { return Dopa.board.tap(b, k.id).blocked; })[0];
    tapBlock(stuck.id);
    need(view().blocksLeft === b.blocks.length, '道がないのに消えた');
    var ids = $all('[data-blocker]').map(function (n) { return Number(n.getAttribute('data-block')); }).sort().join();
    need(ids === Dopa.board.tap(b, stuck.id).blockers.slice().sort().join(), 'じゃまなブロックが光らない');
    var shaking = $('[data-block="' + stuck.id + '"]');
    need(shaking.classList.contains('pressed') && shaking.dopaAnim && shaking.dopaAnim.playState === 'running', '揺れない');
    tapBlock(mate.id);
    need(gone.every(function (s) { return !blockOf(s.id) && !$('[data-block="' + s.id + '"]'); }), '塊ごと出ない');
    need(!$('[data-blocker]'), '次の操作をしても光ったまま');
    // 引く
    var v = view().board;
    var free = null;
    v.blocks.some(function (k) {
      var to = Dopa.board.reach(v, k.id).filter(function (r) { return r.steps > 0 && !r.exit; })[0];
      if (to) free = { id: k.id, to: to };
      return free;
    });
    need(free, '引けるブロックがない');
    dragTo(free.id, free.to, 4);
    need(blockOf(free.id).x === free.to.x && blockOf(free.id).y === free.to.y, '引いても動かない');
    need(await until(function () { return !ui.play.ghosts(); }), '出たブロックが残っている');
    await sleep(ui.timing().settle + 30);
    var bad = mismatch() || floating();
    need(!bad, bad);
    return { ok: true, detail: 'ブロック' + mate.id + ' を押して ' + gone.length + '個' };
  });

  moving('ドパモード：連打しても取りこぼさず、結果まで着く', 'play', 'dopa', async function () {
    ui.motionOverride = 'reduce';
    ui.start('dopa');
    for (var stage = 1; stage <= 3; stage++) {
      var left = view().blocksLeft;
      var pid = 0;
      while (view().phase === 'play') {
        var v = view().board;
        var open = v.blocks.filter(function (k) { return !Dopa.board.tap(v, k.id).blocked; });
        // 2本の指を重ねて押す（1本目を離す前に2本目を置く）
        var a = open[0];
        var c = open.filter(function (k) { return k.color !== a.color; })[0];
        var pa = point(middle(a).x, middle(a).y);
        fire('pointerdown', pa, 1);
        if (c) {
          var pc = point(middle(c).x, middle(c).y);
          fire('pointerdown', pc, 2);
          fire('pointerup', pa, 1);
          fire('pointerup', pc, 2);
          need(!blockOf(a.id) && !blockOf(c.id), '2本の指のタップを取りこぼした');
        } else {
          fire('pointerup', pa, 1);
          need(!blockOf(a.id), 'タップを取りこぼした');
        }
        need(view().blocksLeft < left && ++pid < 40, 'タップで減らない');
        left = view().blocksLeft;
        var bad = mismatch();
        need(!bad, bad);
      }
      need(await until(function () { return $('.banner'); }, 4000), '「クリア」の合図が出ない');
      tapCell(1, 1);
    }
    need(ui.app.screen === 'result', '結果に着かない');
  });

  moving('アイテム（ドパモード）：持ったままで続けて使える', 'play', 'dopa', async function () {
    ui.motionOverride = 'normal';
    ui.start('dopa');
    press('bomb');
    for (var i = 0; i < 3 && view().phase === 'play'; i++) {
      var before = view().blocksLeft;
      tapBlock(view().board.blocks[0].id);
      need(view().blocksLeft < before, (i + 1) + '回めで壊れない');
      need(pressed('bomb'), (i + 1) + '回めで手を離れた');
    }
    press('hammer');
    need(pressed('hammer') && !pressed('bomb'), '持ち替えられない');
    press('hammer');
    need(!pressed('hammer'), '手を離せない');
    need(await until(function () { return !ui.play.ghosts(); }), '壊れたブロックが残っている');
  });

  moving('ドパモード：しばらく何も消えないと、アイテムのボタンがはねる（見本でははねない）', 'play', 'dopa', async function () {
    var keep = Dopa.config.hint.idleMs;
    Dopa.config.hint.idleMs = 150;
    try {
      ui.reopen();
      await sleep(260);
      need(!$('.items.hop'), '見本ではねた');
      ui.start('dopa');
      await sleep(90);
      need(!$('.items.hop'), '早すぎる');
      var open = view().board.blocks.filter(function (k) { return !Dopa.board.tap(view().board, k.id).blocked; })[0];
      tapBlock(open.id);
      await sleep(90);
      need(!$('.items.hop'), '消したのに、数え直していない');
      need(await until(function () { return $('.items.hop'); }, 400), 'はねない');
    } finally {
      Dopa.config.hint.idleMs = keep;
    }
  });

  // ---- T-107：演出と音 ----
  ui.registerSelfTest('演出：連鎖の間隔がだんだん短く、15個でも2秒くらいに収まる', function () {
    var keep = ui.motionOverride;
    var bad = [];
    var total = {};
    ['normal', 'reduce'].forEach(function (m) {
      ui.motionOverride = m;
      var T = ui.timing();
      var one = [];
      var many = [];
      for (var i = 0; i < 15; i++) { one.push({ wave: 1 }); many.push({ wave: i + 1 }); }
      var t = ui.chainTimes(one, T);
      for (var k = 2; k < t.length; k++) if (t[k] - t[k - 1] > t[k - 1] - t[k - 2] + 1) bad.push(m + ' で ' + k + '個めの間隔が伸びた');
      total[m] = Math.max(t[14], ui.chainTimes(many, T)[14]) + T.out;
    });
    var shake = [ui.timing().shakePx];
    ui.motionOverride = keep;
    if (total.normal > 2100) bad.push('15個で ' + total.normal + 'ms');
    if (total.reduce >= total.normal / 2) bad.push('動きを減らす設定で短くならない: ' + total.reduce + 'ms');
    if (shake[0] !== 0) bad.push('動きを減らす設定で揺れる');
    return bad.join(' / ') || { ok: true, detail: '15個で ' + total.normal + 'ms、減らす設定で ' + total.reduce + 'ms' };
  }, { screen: 'play' });

  // 通常1面めの12個の連鎖を、決まった動きの設定で見る
  async function watchBig(motion) {
    ui.motionOverride = motion;
    ui.start('normal');
    var log = [];
    ui.sound.spy = function (name, o) { log.push({ name: name, n: o.n, at: performance.now(), ghosts: ui.play.ghosts() }); };
    var shook = false;
    ui.app.solution[0].forEach(function (m) { dragTo(m[0], { x: m[1], y: m[2] }, 3); });
    var start = performance.now();
    need(await until(function () {
      var a = $('[data-board]').dopaAnim;
      if (a) shook = true;
      return $('.combo.done');
    }, 4000), '「○れんさ」が出ない');
    await sleep(40);
    if ($('[data-board]').dopaAnim) shook = true;
    return { log: log, shook: shook, ms: performance.now() - start, combo: $('.combo').textContent };
  }

  moving('演出：1個ずつ順に出て、音が1段ずつ上がる。5個以上で大きな数字と揺れ', 'play', null, async function () {
    var r = await watchBig('normal');
    var pops = r.log.filter(function (x) { return x.name === 'pop'; });
    need(pops.length === 12, '音が ' + pops.length + '回');
    pops.forEach(function (p, i) {
      need(p.n === i + 1, '順が違う: ' + p.n);
      need(p.ghosts === 11 - i, '1個ずつ消えていない');
      if (i) need(ui.sound.chainHz(p.n) > ui.sound.chainHz(p.n - 1), p.n + '個めで音が上がらない');
      if (i) need(p.at > pops[i - 1].at, 'まとめて鳴った');
    });
    need(r.combo === '12れんさ', '数字が違う: ' + r.combo);
    need(r.shook, '揺れない');
    return { ok: true, detail: '12個を ' + Math.round(r.ms) + 'ms' };
  });

  moving('演出：動きを減らす設定では、揺れず、短い', 'play', null, async function () {
    var r = await watchBig('reduce');
    need(!r.shook, '揺れた');
    need(r.combo === '12れんさ', '数字が違う: ' + r.combo);
    need(r.ms < 1000, '長い: ' + Math.round(r.ms) + 'ms');
    return { ok: true, detail: '12個を ' + Math.round(r.ms) + 'ms' };
  });

  moving('音：アイテムは、ためてから破裂する。切ったら鳴らない', 'play', null, async function () {
    ui.motionOverride = 'normal';
    ui.start('normal');
    var log = [];
    ui.sound.spy = function (name) { log.push({ name: name, at: performance.now() }); };
    press('bomb');
    tapBlock(2);
    need(await until(function () { return !ui.play.ghosts(); }), '壊れたブロックが残っている');
    var a = log.filter(function (x) { return x.name === 'charge'; })[0];
    var b = log.filter(function (x) { return x.name === 'bomb'; })[0];
    need(a && b && b.at - a.at > ui.timing().fuse.bomb * 0.8, 'ためがない');
    need($('.fx .bit'), '破片が飛ばない');
    ui.sound.toggle();
    try {
      log.length = 0;
      press('hammer');
      tapBlock(0);
      await sleep(300);
      need(!log.length, '切っても鳴った: ' + log.map(function (x) { return x.name; }).join());
    } finally {
      ui.sound.toggle();
    }
  });

  // ---- タイトル ----
  moving('タイトル：2つのボタンから、それぞれのモードに入れる', 'title', null, function (ctx) {
    need(ctx.root.textContent.indexOf('準備中') < 0, '「準備中」が残っている');
    ['dopa', 'normal'].forEach(function (mode) {
      ui.show('title');
      var b = $('button[data-mode="' + mode + '"]');
      need(b.textContent.indexOf(Dopa.config.runs[mode].label) === 0, mode + ' の名前が違う');
      b.click();
      need($('#app').getAttribute('data-screen') === 'play' && view().mode === mode && view().stage === 1, mode + ' に入れない');
    });
  });

  moving('タイトル：音を切れる（見た目が変わる）', 'title', null, function () {
    var b = $('[data-sound]');
    var on = b.innerHTML;
    need(ui.sound.on && b.getAttribute('aria-pressed') === 'true', '始めから切れている');
    b.click();
    need(!ui.sound.on && b.getAttribute('aria-pressed') === 'false' && b.innerHTML !== on, '切れない');
    b.click();
    need(ui.sound.on && b.innerHTML === on, '戻せない');
  });

  // ---- 結果 ----
  ui.registerSelfTest('結果：数字が view のとおり。ドパモードは漢字も手数もない', function (ctx) {
    var v = Dopa.engine.view(ui.app.state);
    if (v.phase !== 'result' || !v.result.cleared) return '消し切った結果でない';
    if ($('.medal-number b').textContent !== String(v.result.maxChain)) return 'いちばん大きい連鎖が違う';
    if ($('h1').textContent.indexOf(String(v.result.stages)) !== 0) return '面の数が違う';
    if (v.mode === 'dopa') {
      if ($('.result-moves')) return 'ドパモードに手数がある（D-018）';
      return noKanji(ctx, 'dopa');
    }
    return $('.result-moves b').textContent === String(v.result.movesUsed) || '手数が違う';
  }, { screen: 'result' });

  ['clear', 'dopa'].forEach(function (preset) {
    moving('結果：もう1回で同じモードがすぐ始まり、タイトルへも戻れる（' + preset + '）', 'result', preset, function () {
      var mode = Dopa.engine.view(ui.app.state).mode;
      $('[data-go="title"]').click();
      need(ui.app.screen === 'title', 'タイトルへ戻れない');
      ui.reopen();
      need($('[data-go="again"]').hasAttribute('data-primary'), 'もう1回が主ボタンでない');
      $('[data-go="again"]').click();
      need(ui.app.screen === 'play' && view().mode === mode && view().stage === 1, '同じモードで始まらない');
    });
  });
})();
