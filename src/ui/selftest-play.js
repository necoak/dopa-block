// プレイ画面と結果の自己テスト。検査用の1枚 dist/index.test.html にだけ入る。
// 【動き】の項目は、ページの中でポインターの操作を起こして確かめ、終わったら ui.reopen() で見本の形に戻す。
// 時間を食うので、項目ごとに決めた見本（moving の preset）を開いたときだけ走らせる。
// 1画面の上限は20秒（tools/shot.mjs）なので、重いものは見本に分ける。盤はいつも begin で決める（シードまかせにすると、回すたびに結果が変わる）。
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
  // 盤を決めて始める（ui.start はシードで盤が変わるので、ブロックの id を名指しする項目では使わない）
  var FULL = { items: { hammer: 1, bomb: 1, rocket: 1 } };
  function begin(mode, from) {
    ui.app.state = ui.saved.data.runs[mode] = ui.app.createFixed(mode, from);
    ui.app.look = null;
    ui.app.still = false;
    ui.show('play');
  }
  function solve(id, count, each) {
    ui.app.solution[id].slice(0, count).forEach(function (m) {
      var to = { x: m[1], y: m[2] };
      if (goesOut(m[0], to)) pushOut(m[0], to, 3, 1);
      else dragTo(m[0], to, 3);
      if (each) each();
    });
    fire('pointerup', point(2, 2)); // 押し出したあとの、画面に残っている指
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
  // 引いて、行き先の出口の前から外へ over マス押し込む。指は離さない
  function pushOut(id, to, steps, pid, over) {
    var b = blockOf(id);
    var c = middle(b);
    var way = WAY[Dopa.board.exitFrom(view().board, id, to).side];
    var end = { x: to.x + way[0] * (over || 0.6), y: to.y + way[1] * (over || 0.6) };
    fire('pointerdown', point(c.x, c.y), pid);
    for (var i = 1; i <= steps; i++) fire('pointermove', point(c.x + ((end.x - b.x) * i) / steps, c.y + ((end.y - b.y) * i) / steps), pid);
    return point(c.x + end.x - b.x, c.y + end.y - b.y);
  }
  var WAY = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
  function goesOut(id, to) { return Boolean(Dopa.board.exitFrom(view().board, id, to)); }
  // 手で組んだ盤で始める（見本ではなく、確かめる形を作るため）。list：[色, x, y, w, h]、walls：かべ [x, y]（なければ省く）
  function startWith(mode, w, h, exits, list, walls) {
    var s = Dopa.engine.create({ seed: 1, mode: mode, island: 1 });
    s = Object.assign({}, s, { board: { w: w, h: h, exits: exits, blocks: list.map(function (b, i) { return { id: i, color: b[0], x: b[1], y: b[2], w: b[3], h: b[4] }; }) } });
    if (walls) s.board.walls = walls.map(function (c) { return { x: c[0], y: c[1] }; });
    var root = $('#app');
    root.textContent = '';
    ui.play.enter(root, s, { still: false });
  }
  // 出さずに1手（1個を隣へ置く）
  function putAside() {
    var b = view().board;
    b.blocks.some(function (k) {
      var to = Dopa.board.reach(b, k.id).filter(function (r) { return r.steps && !r.exit; })[0];
      if (to) dragTo(k.id, to, 3);
      return to;
    });
  }
  // 3面めの、手数があと1つの所。残り4個（1・5・7・10）で、そこからは、置いて止まってもハンマー1つで届く
  function nearStop() {
    begin('normal', { stage: 3, movesLeft: 17, items: { hammer: 1 } });
    solve('n006', 15);
    putAside();
    need(view().phase === 'play' && view().moves.left === 1, '残り1手にならない');
  }
  function rectOf(id) { return $('[data-block="' + id + '"]').getBoundingClientRect(); }
  function others(id) { return JSON.stringify(view().board.blocks.filter(function (b) { return b.id !== id; })); }
  function press(key) { $('[data-item="' + key + '"]').click(); }
  function click(sel) { $(sel).click(); }
  // いまの回を、エンジンの「おわる」で閉じて結果へ（画面の「おわる」は、手数がなくなって止まったときだけ出る）
  function giveUp() {
    ui.app.changed(Dopa.engine.apply(ui.app.state, { type: 'giveUp' }).state);
    ui.show('result');
  }
  function facing() { return $('[data-item="rocket"]').getAttribute('data-dir'); }
  function look() { var v = view(); return JSON.stringify({ board: v.board, moves: v.moves, streak: v.streak, shards: v.shards, left: v.blocksLeft }); }
  // 面の終わりを早送りする：1回めで札が出そろい（数が view のとおり）、2回めで次の面（最後の面なら結果）へ
  async function skipCard() {
    var stage = view().stage;
    need(await until(function () { return $('.card'); }, 4000), '評価の札が出ない');
    need(!$('.card.open'), '出たときには、もう出そろっている');
    tapCell(1, 1);
    need(view().phase === 'clear' && $('.card.open'), '1回押しても、出そろわない');
    var bad = wrongCard();
    need(!bad, bad);
    var seen = ui.timing().cardSeen[view().clear.grade];
    tapCell(1, 1);
    need(await until(function () { return ui.app.screen === 'finale' || view().stage === stage + 1; }, seen + 200), '2回押しても進まない');
    if (ui.app.screen === 'finale') await skipFinale();
  }
  // 全部クリアのお祝いを、押して飛ばす
  async function skipFinale() {
    await sleep(ui.timing().guard + 30);
    $('.finale').click();
    need(ui.app.screen === 'result', 'お祝いを押しても、結果へ進まない');
  }
  function crosses(a, b) { return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5; }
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
    var at = function (c) { return c.x + ',' + c.y; };
    var walls = $all('[data-wall]').map(function (n) { return n.getAttribute('data-x') + ',' + n.getAttribute('data-y'); });
    if (walls.join(' ') !== b.walls.map(at).join(' ')) bad.push('かべが ' + (walls.join(' ') || 'ない') + '（view は ' + (b.walls.map(at).join(' ') || 'なし') + '）');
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

  // 引いている最中のブロックが、ほかのブロックやかべに重なっていないか（つかむと3%大きく見せるので、その分は許す）
  function overlap(id) {
    var a = $('[data-block="' + id + '"]').getBoundingClientRect();
    var slack = cellPx() * 0.07;
    return $all('[data-block], [data-wall]').filter(function (n) {
      if (n.getAttribute('data-block') === String(id)) return false;
      var r = n.getBoundingClientRect();
      return Math.min(a.right, r.right) - Math.max(a.left, r.left) > slack && Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top) > slack;
    }).map(function (n) { return n.getAttribute('data-block') || 'かべ' + n.getAttribute('data-x') + ',' + n.getAttribute('data-y'); });
  }

  // 動きの項目。開いている見本が preset のときだけ走らせ、終わったら（落ちても）元の形に戻す
  function moving(name, screen, preset, fn) {
    ui.registerSelfTest('【動き】' + name, async function (ctx) {
      if ((ctx.params.preset || null) !== preset) return SKIP;
      ui.testClock.start(); // 描くのが遅い端末でも、画面のテンポだけを測る（selftest.js）
      try {
        return (await fn(ctx)) || true;
      } finally {
        ui.motionOverride = null;
        ui.sound.spy = null;
        ui.reopen();
        ui.testClock.stop();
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

  // 数字とボタンが view のとおりか。おかしいところの文字列（なければ ''）
  function wrongNumbers() {
    var v = view();
    var bad = [];
    if ($('.stat-left .stat-value').textContent !== String(v.blocksLeft)) bad.push('残りの数');
    if ($('.stat-stage').textContent.indexOf(v.stage + '/' + v.stages) !== 0) bad.push('面');
    var moves = $('[data-moves]');
    if (v.moves.left === null) {
      if (moves) bad.push('数えないのに手数がある');
    } else if (!moves || moves.getAttribute('data-moves') !== String(v.moves.left) || moves.querySelector('.stat-value').textContent !== String(v.moves.left)) bad.push('持ち手数');
    else if (moves.getAttribute('data-level') !== String(v.moves.level)) bad.push('手数の色');
    if ($('[data-over]')) { // 「ここまで！」：アイテムの代わりに、選ぶボタンが並ぶ
      var ways = $all('.items button, .over button');
      if (v.phase !== 'over' || ways.length !== (v.canUndo ? 2 : 1) || Boolean($('[data-undo]')) !== v.canUndo || !ways[ways.length - 1].hasAttribute('data-finish')) bad.push('「ここまで！」のボタン');
      return bad.join(' / ');
    }
    var undo = $('[data-undo]');
    if (v.mode === 'dopa' ? undo : !undo || undo.disabled === v.canUndo) bad.push('もどす');
    v.items.forEach(function (i) {
      var n = $('[data-item="' + i.key + '"]');
      if (n.textContent.indexOf(i.label) !== 0) bad.push(i.key + ' の名前');
      if (i.infinite ? !n.querySelector('.icon-infinite') : n.textContent.indexOf('×' + i.left) < 0) bad.push(i.key + ' の数');
      if (n.disabled !== (!i.infinite && !i.left)) bad.push(i.key + ' が押せるか');
    });
    return bad.join(' / ');
  }
  ui.registerSelfTest('プレイ：残りの数・面・持ち手数・アイテム・もどす・ステージ（止まったら、おわる）が view のとおり', function (ctx) {
    var bad = [wrongNumbers(), wrongHead()].filter(Boolean);
    if (Boolean($('[data-primary]')) !== (view().phase === 'over')) bad.push('主ボタンは「ここまで！」だけ（D-007）');
    if (ctx.root.getAttribute('data-phase') !== view().phase) bad.push('data-phase');
    return bad.join(' / ') || true;
  }, { screen: 'play' });

  // 上の帯：右はしは「ステージ」1つ（1回押し）。手数がなくなって止まったときだけ「おわる」（2回押し）。
  // 字は12px以上で、それぞれの箱に入り、箱どうしは重ならない。面の数は、面の数がいちばん長い「10/10」でも入る
  function wrongHead() {
    var stop = view().phase === 'stuck';
    var end = $all('.head button');
    var bad = [];
    if (end.length !== 1 || end[0].disabled || end[0].textContent !== (stop ? 'おわる' : 'ステージ')) return '右はしのボタンが違う';
    if (end[0].hasAttribute('data-giveup') !== stop || end[0].hasAttribute('data-confirm') !== stop || (end[0].getAttribute('data-go') === 'map') === stop) bad.push('ボタンの目印');
    var number = $('.stat-stage .stat-value');
    var now = number.textContent;
    number.textContent = '10/10';
    var boxes = $all('.head .stat, .head .end span');
    boxes.forEach(function (box, i) {
      var r = box.getBoundingClientRect();
      if (i && r.left < boxes[i - 1].getBoundingClientRect().right + 3) bad.push('くっつく：' + box.textContent);
      if (r.right > window.innerWidth - 4) bad.push('はみ出す：' + box.textContent);
      (box.matches('.stat') ? [].slice.call(box.children) : [box]).forEach(function (n) {
        if (n.matches('.plus')) return;
        var range = doc.createRange();
        range.selectNodeContents(n);
        var t = range.getBoundingClientRect();
        if (t.left < r.left + 2 || t.right > r.right - 2) bad.push('入らない：' + n.textContent + ' ' + Math.round(t.left - r.left) + '・' + Math.round(r.right - t.right));
        if (parseFloat(getComputedStyle(n).fontSize) < 12) bad.push('小さい字：' + n.textContent);
      });
    });
    number.textContent = now;
    return bad.join(' / ');
  }

  function noKanji(ctx, mode) {
    if (mode !== 'dopa') return SKIP;
    var text = ctx.root.textContent + ctx.root.innerHTML.replace(/<[^>]*?aria-label="([^"]*)"[^>]*>/g, '$1');
    var m = /[一-鿿々]+/.exec(ctx.root.textContent) || /[一-鿿々]+/.exec(text);
    return m ? '漢字がある: ' + m[0] : true;
  }
  ui.registerSelfTest('プレイ：ドパモードの文字に漢字がない', function (ctx) { return noKanji(ctx, view().mode); }, { screen: 'play' });

  ui.registerSelfTest('プレイ：見本と自己テストの盤が、名前のとおりの盤', function () {
    var bad = [];
    ['normal', 'dopa'].forEach(function (mode) {
      Dopa.boards.islands.forEach(function (island, k) {
        island[mode].forEach(function (id, i) {
          var data = Dopa.boards[mode].filter(function (d) { return d.id === id; })[0];
          var got = data && Dopa.engine.view(ui.app.createFixed(mode, { stage: i + 1 }, 1, k + 1)).board;
          if (!data) bad.push(id + ' がない');
          else if (JSON.stringify([got.blocks.map(function (b) { return [b.color, b.x, b.y, b.w, b.h]; }), got.walls.map(function (c) { return [c.x, c.y]; })]) !== JSON.stringify([data.blocks, data.walls || []])) bad.push(id);
        });
      });
    });
    return bad.join() || true;
  }, { screen: 'play' });

  ui.registerSelfTest('プレイ：見本 big・save・last・item・rocket・blocked・streak の形', function (ctx) {
    var preset = ctx.params.preset;
    var ids = function (sel) { return $all(sel).map(function (n) { return Number(n.getAttribute('data-block')); }).sort(function (a, b) { return a - b; }).join(); };
    if (preset === 'big') return view().stage === view().stages && view().board.w === 6 && view().board.h === 8 && view().board.exits.length === 4 || '10面めの 6×8・4色でない';
    if (Boolean($('[data-saved-now]')) !== (preset === 'save')) return '「セーブ！」が違う';
    if (preset === 'save') return view().stage === 6 && $('[data-saved-now]').textContent === 'セーブ！' && !inStage($('[data-saved-now]')) || '「セーブ！」の形が違う: ' + inStage($('[data-saved-now]'));
    if (preset === 'last') return view().moves.left === 1 && view().phase === 'play' && $('.stat-moves[data-level="2"]') && $('[data-warn="2"]') && !$('[data-undo]').disabled ? true : '残り1手でない';
    if (preset === 'rocket') {
      var at = { x: 2, y: 3, dir: 'col' };
      if (!pressed('rocket') || facing() !== 'col' || !$('.aim.on')) return 'ロケットを縦に持ってねらっていない';
      var line = Dopa.board.area(view().board, 'rocket', at);
      var box = $('.aim').getBoundingClientRect();
      var top = point(line.x, line.y);
      if (Math.abs(box.left - top.x) > 1 || Math.abs(box.top - top.y) > 1 || Math.abs(box.height - view().board.h * cellPx()) > 1 || Math.abs(box.width - cellPx()) > 1) return 'ねらいの四角が縦1列でない';
      return ids('.target') === Dopa.board.targets(view().board, 'rocket', at).join() || '光っているブロックが targets と違う';
    }
    if (preset === 'item') {
      var hits = Dopa.board.targets(view().board, 'bomb', { x: 3, y: 4 });
      if (!pressed('bomb') || !$('.aim.on')) return 'バクダンを持ってねらっていない';
      var a = Dopa.board.area(view().board, 'bomb', { x: 3, y: 4 });
      var r = $('.aim').getBoundingClientRect();
      var o = point(a.x, a.y);
      var size = cellPx();
      if (Math.abs(r.left - o.x) > 1 || Math.abs(r.top - o.y) > 1 || Math.abs(r.width - a.w * size) > 1 || Math.abs(r.height - a.h * size) > 1) return 'ねらいの四角が area と違う';
      return hits.length > 0 && ids('.target') === hits.join() || '光っているブロックが targets と違う';
    }
    if (preset === 'blocked') {
      var t = Dopa.board.tap(view().board, 3);
      if (!t.blocked) return '押したブロックに道がある';
      if (ids('[data-blocker]') !== t.blockers.slice().sort(function (a, b) { return a - b; }).join()) return '光っているブロックが blockers と違う';
      return $('[data-block="3"].pressed') && $all('.pressed').length === 1 && !$('.pressed[data-blocker]') ? true : '押したブロックが分からない';
    }
    if (preset === 'streak') {
      if (view().streak.now !== Dopa.config.rules.bigEvery) return 'れんぞくが ' + view().streak.now;
      if (!$('.streak.big')) return '大きく出ていない';
    }
    var n = view().streak.now;
    var box = $('[data-streak]');
    if (n < 2) return !box || '2より少ないのに数字が出ている';
    if (!box || box.getAttribute('data-streak') !== String(n) || box.textContent !== n + 'れんぞく') return '出ている数が違う';
    if (box.getBoundingClientRect().bottom > $('[data-board]').getBoundingClientRect().top) return '盤に重なっている';
    return true;
  }, { screen: 'play' });

  // ---- T-110：通常の操作 ----
  moving('引く：指に付いてきて（ずれ0.1マス以内）、離すと1手、元のマスなら0手', 'play', null, async function () {
    // 空いた 5×6 の盤に1個。どこへ動かしても、指とのずれがない
    startWith('normal', 5, 6, [{ color: 'red', side: 'left', at: 0, len: 2 }], [['red', 1, 1, 2, 1], ['red', 4, 5, 1, 1]]);
    await sleep(ui.timing().enter * 3);
    var b = blockOf(0);
    var c = middle(b);
    var size = cellPx();
    var spots = [[0.3, 0], [1.4, 0.5], [1.5, 2.5], [-0.4, 3.6], [-0.9, 0.2], [1.6, -0.8], [0, 2], [0.1, 0.1]];
    var worst = 0;
    fire('pointerdown', point(c.x, c.y));
    var look = function (x, y) {
      fire('pointermove', point(c.x + x, c.y + y));
      var r = rectOf(0);
      var p = point(c.x + x, c.y + y);
      worst = Math.max(worst, Math.abs((r.left + r.right) / 2 - p.x) / size, Math.abs((r.top + r.bottom) / 2 - p.y) / size);
    };
    spots.forEach(function (s, i) {
      var from = i ? spots[i - 1] : [0, 0];
      for (var k = 1; k <= 5; k++) look(from[0] + ((s[0] - from[0]) * k) / 5, from[1] + ((s[1] - from[1]) * k) / 5);
    });
    look(1.9, 2.9); // 一気に飛んでも遅れない
    look(-0.9, 0);
    need(worst <= 0.1, 'ずれが ' + worst.toFixed(2) + 'マス');
    fire('pointermove', point(c.x, c.y));
    fire('pointerup', point(c.x, c.y));
    need(used() === 0, '元のマスで離したのに ' + used() + '手');
    dragTo(0, { x: 2, y: 3 }, 6);
    need(used() === 1 && blockOf(0).x === 2 && blockOf(0).y === 3, '離しても1手にならない');
    tapBlock(1);
    need(used() === 1, 'タップで手数が増えた');
    need($all('.pressed').length === 1 && $('[data-block="1"].pressed'), '通常のタップに反応がない');
    await sleep(ui.timing().settle + ui.timing().nudge + 30);
    var bad = mismatch() || floating();
    need(!bad && !$('.pressed'), bad || 'ふちが消えない');
    return { ok: true, detail: 'ずれは最大 ' + worst.toFixed(3) + 'マス' };
  });

  moving('引く：1マス幅の曲がり道を、指が0.3マスずれたままでも曲がり切る', 'play', null, async function () {
    // 道：(0,0)→(3,0)→(3,3)→(1,3)。ほかは全部ふさがっている
    var open = {};
    [[0, 0], [1, 0], [2, 0], [3, 0], [3, 1], [3, 2], [3, 3], [2, 3], [1, 3]].forEach(function (p) { open[p.join()] = true; });
    var list = [['red', 0, 0, 1, 1]];
    for (var i = 0; i < 25; i++) if (!open[[i % 5, Math.floor(i / 5)].join()]) list.push(['yellow', i % 5, Math.floor(i / 5), 1, 1]);
    var turns = [[0, 0], [3, 0], [3, 3], [1, 3]];
    var worst = 0;
    ui.motionOverride = 'reduce'; // 出てくる動きを待たない
    for (var t = 0; t < 8; t++) {
      startWith('normal', 5, 5, [{ color: 'red', side: 'right', at: 0, len: 2 }, { color: 'yellow', side: 'left', at: 0, len: 2 }], list);
      await sleep(ui.timing().enter * 3);
      var ox = t & 1 ? 0.3 : -0.3;
      var oy = t & 2 ? 0.3 : -0.3;
      if (t & 4) { if (t & 1) ox = 0; else oy = 0; }
      var size = cellPx();
      fire('pointerdown', point(0.5, 0.5));
      for (var k = 1; k < turns.length; k++) {
        var a = turns[k - 1];
        var b = turns[k];
        for (var n = 1; n <= 24; n++) {
          var p = { x: a[0] + ((b[0] - a[0]) * n) / 24, y: a[1] + ((b[1] - a[1]) * n) / 24 };
          fire('pointermove', point(p.x + ox + 0.5, p.y + oy + 0.5));
          var hit = overlap(0);
          need(!hit.length, 'ブロック' + hit.join() + ' に重なった');
          var r = rectOf(0);
          var at = point(p.x, p.y);
          worst = Math.max(worst, Math.abs(r.left - at.x) / size, Math.abs(r.top - at.y) / size);
        }
      }
      fire('pointerup', point(1.5 + ox, 3.5 + oy));
      need(blockOf(0).x === 1 && blockOf(0).y === 3, 'ずれ ' + ox + ',' + oy + ' で曲がり切れない: ' + blockOf(0).x + ',' + blockOf(0).y);
    }
    need(worst < 0.7, '道の途中で ' + worst.toFixed(2) + 'マス離れた');
    return { ok: true, detail: '8通り。道のまん中から最大 ' + worst.toFixed(2) + 'マス' };
  });

  moving('押し出す：指を離す前に出て、音もその場で鳴る。始めから出口の前でも、1回の速い動きでも出る', 'play', null, async function () {
    ui.motionOverride = 'normal';
    var pops = [];
    ui.sound.spy = function (name, o) { if (name === 'pop') pops.push(o); };
    // 2：始めから出口の前。7：出口から離れている。steps 1 は、出口の外まで一気に飛ぶ動き1つ
    var tries = [[2, 5], [2, 1], [7, 6], [7, 1]];
    for (var i = 0; i < tries.length; i++) {
      begin('normal', FULL);
      pops.length = 0;
      var id = tries[i][0];
      var name = 'ブロック' + id + '（動き' + tries[i][1] + '回）';
      var to = Dopa.board.reach(view().board, id).filter(function (r) { return r.exit; })[0];
      var rest = others(id);
      var end = pushOut(id, to, tries[i][1], 1);
      need(!blockOf(id) && !$('[data-block="' + id + '"]'), name + ' が、離す前に出ない');
      need(view().streak.now === 1 && used() === 1, name + ' で、れんぞくか手数が増えない');
      need(pops.length === 1 && pops[0].n === 1, name + ' の音がその場で鳴らない');
      need(!$('.held') && others(id) === rest, name + ' のほかが動いた');
      // その指を動かしても離しても、何も起きない
      fire('pointermove', point(2, 3));
      need(!$('.held'), '出したあとの指が、次のブロックをつかんだ');
      fire('pointerup', end);
      need(used() === 1 && view().blocksLeft === JSON.parse(rest).length, '出したあとの指で、何か起きた');
      var start = performance.now();
      need(await until(function () { return !ui.play.ghosts(); }, 1000), '砕けない');
      need(performance.now() - start < 350, '長い');
    }
  });

  moving('押し出す：指が出口の列から横に離れていたら、引いている途中で急に出ない', 'play', null, async function () {
    // 上の出口は x=1〜2。赤は右上の角へ引かれるが、x=3 がふさがっていて、出口の前（2,0）で止まる
    var exits = [{ color: 'red', side: 'top', at: 1, len: 2 }, { color: 'blue', side: 'right', at: 0, len: 3 }];
    var list = [['red', 2, 3, 1, 1], ['blue', 3, 0, 1, 3], ['blue', 3, 3, 1, 3]];
    var drag = async function (x) {
      startWith('normal', 5, 6, exits, list);
      await sleep(ui.timing().enter * 3);
      fire('pointerdown', point(2.5, 3.5));
      for (var i = 1; i <= 10; i++) fire('pointermove', point(2.5 + ((x - 2.5) * i) / 10, 3.5 - (3.9 * i) / 10));
      await sleep(60);
    };
    await drag(4.5);
    need(blockOf(0) && $('.held'), '指が2マス右にあるのに出た');
    fire('pointercancel', point(4.5, -0.4));
    await drag(3.2);
    need(!blockOf(0), '指が出口のほぼ正面にあるのに出ない');
    fire('pointerup', point(3.2, -0.4));
  });

  moving('タップ：ブロックの外の空きマスを押しても、隣のブロックは出ない。外からつかんで引くことはできる', 'play', null, async function () {
    var exits = [{ color: 'red', side: 'left', at: 0, len: 2 }];
    startWith('dopa', 5, 6, exits, [['red', 1, 1, 1, 1], ['red', 4, 5, 1, 1]]);
    await sleep(ui.timing().enter * 3);
    tapCell(2.2, 1.5);
    need(blockOf(0), '0.2マス外を押したら、隣が出た');
    tapCell(1.95, 1.5);
    need(!blockOf(0), 'ブロックの端を押したのに出ない');
    tapCell(1.95, 1.5);
    need(blockOf(1) && view().blocksLeft === 1, '同じところをもう一度押したら、ほかが出た');
    // となり合う2個の境目のすぐそばを2回押しても、出るのは押した1個だけ
    startWith('dopa', 5, 6, exits, [['red', 1, 0, 1, 1], ['red', 1, 1, 1, 1]]);
    await sleep(ui.timing().enter * 3);
    tapCell(1.5, 0.95);
    tapCell(1.5, 0.95);
    need(!blockOf(0) && blockOf(1), '境目のそばを2回押したら、' + (blockOf(1) ? '押したほうが出ない' : '隣も出た'));
    // 2本目の指でも同じ
    startWith('dopa', 5, 6, exits, [['red', 1, 1, 1, 1], ['red', 4, 5, 1, 1]]);
    await sleep(ui.timing().enter * 3);
    fire('pointerdown', point(4.5, 5.5), 1);
    tapCell(2.2, 1.5, 2);
    need(blockOf(0), '2本目の指で0.2マス外を押したら、隣が出た');
    tapCell(1.5, 1.5, 2);
    need(!blockOf(0), '2本目の指でブロックを押しても出ない');
    fire('pointercancel', point(4.5, 5.5), 1);
    startWith('dopa', 5, 6, exits, [['red', 1, 1, 1, 1], ['red', 4, 5, 1, 1]]);
    await sleep(ui.timing().enter * 3);
    fire('pointerdown', point(2.2, 1.5));
    for (var i = 1; i <= 6; i++) fire('pointermove', point(2.2 + i / 6, 1.5 + i / 3));
    fire('pointerup', point(3.2, 3.5));
    need(blockOf(0).x === 2 && blockOf(0).y === 3, 'ふちの外からつかんで引けない');
  });

  moving('押し出す：見えていた位置から、まっすぐ抜けて、盤の外で砕ける', 'play', null, async function () {
    ui.motionOverride = 'normal';
    begin('normal', FULL);
    await sleep(ui.timing().enter * 3);
    pushOut(2, { x: 0, y: 1 }, 8, 1, 0.3);
    var node = $('[data-ghost="2"]');
    var size = cellPx();
    var home = point(0, 1);
    var first = node.getBoundingClientRect();
    need(Math.abs(first.left - home.x) < size * 0.45, '始まりが、見えていた位置でない');
    var before = first.left + 1;
    var seen = 0;
    while (node.parentNode) {
      var r = node.getBoundingClientRect();
      need(Math.abs((r.top + r.bottom) / 2 - home.y - size / 2) < 1.5, '横へ寄った');
      need(r.left <= before + 1, '戻った');
      before = r.left;
      seen++;
      await sleep(8);
    }
    need(seen >= 3 && before < home.x - size, '出切る前に消えた（' + ((home.x - before) / size).toFixed(2) + 'マス）');
    need($('.fx .bit'), '砕けない');
  });

  moving('離す：出口の前なら出る。離れたところなら残る。始めのマスなら0手。出口は、出られるときだけ光る', 'play', null, async function () {
    begin('normal', FULL);
    var b = blockOf(7); // 上の出口まで1マス
    var c = middle(b);
    fire('pointerdown', point(c.x, c.y));
    need(!$('.lit'), '出口の前でないのに光った');
    fire('pointermove', point(c.x, c.y - 1));
    need($all('.lit').length === 1 && $('.lit').getAttribute('data-exit') === 'blue', '出口の前で光らない');
    fire('pointermove', point(c.x, c.y));
    need(!$('.lit'), '離れても光ったまま');
    fire('pointerup', point(c.x, c.y));
    need(used() === 0 && blockOf(7), '始めのマスで離したのに動いた');
    dragTo(7, { x: b.x, y: b.y - 1 }, 4);
    need(!blockOf(7) && view().streak.now === 1, '出口の前で離しても出ない');
    // 始めから出口の前：触って離すだけ、引いて戻すだけでは出ない
    var d = middle(blockOf(2));
    fire('pointerdown', point(d.x, d.y));
    need($('.lit'), '出口の前にいるのに光らない');
    fire('pointermove', point(d.x + 0.2, d.y));
    fire('pointerup', point(d.x, d.y));
    need(blockOf(2) && used() === 1, '始めのマスで離しただけで出た');
    // 道が空いていても、離れたところでは残る
    var v = view().board;
    var pick = null;
    v.blocks.some(function (k) {
      var way = Dopa.board.reach(v, k.id);
      var stop = way.filter(function (r) { return r.steps > 0 && !r.exit; })[0];
      if (stop && way.some(function (r) { return r.exit; })) pick = { id: k.id, to: stop };
      return pick;
    });
    need(pick, '確かめるブロックがない');
    dragTo(pick.id, pick.to, 4);
    need(blockOf(pick.id) && blockOf(pick.id).x === pick.to.x && blockOf(pick.id).y === pick.to.y, '離れたところで離したのに残らない');
    need(view().streak.now === 0, 'れんぞくが0に戻らない');
  });

  moving('引く：でたらめに引き回しても、ほかのブロックに重ならず、盤の外に出ない', 'play', 'normal', async function () {
    begin('normal', FULL);
    await sleep(ui.timing().enter * 3);
    var seed = 7;
    var rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    var checks = 0;
    var far = 0;
    for (var stage = 1; stage <= 3; stage++) {
      ui.play.enter((ui.reopen(), $('#app').textContent = '', $('#app')), ui.app.createFixed('normal', { stage: stage }), { still: false });
      ui.motionOverride = 'reduce';
      await sleep(20);
      var board = view().board;
      for (var t = 0; t < 40; t++) {
        var b = board.blocks[Math.floor(rnd() * board.blocks.length)];
        var p = middle(b);
        fire('pointerdown', point(p.x, p.y));
        if (!$('.held')) throw new Error('つかめない: ' + b.id);
        for (var i = 0; i < 12; i++) {
          // 出口の外までは行かない（押し出すと出てしまうので、盤の中だけを引き回す）
          var inside = function (v, at, len, size) { return Math.max(at - b[size === 'w' ? 'x' : 'y'], Math.min(len + at - b[size === 'w' ? 'x' : 'y'] - b[size], v)); };
          p = { x: inside(p.x + (rnd() - 0.5) * 3, middle(b).x, board.w, 'w'), y: inside(p.y + (rnd() - 0.5) * 3, middle(b).y, board.h, 'h') };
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
        if (!$('.held')) throw new Error('放り出した: ' + b.id);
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
    begin('normal', FULL);
    var c = middle(blockOf(7));
    var d = middle(blockOf(0));
    fire('pointerdown', point(c.x, c.y));
    fire('pointermove', point(c.x + 1.2, c.y + 1.1));
    fire('pointerdown', point(d.x, d.y), 2); // 2本目
    fire('pointermove', point(d.x, d.y + 1), 2);
    need($all('.held').length === 1, 'つかんだブロックが ' + $all('.held').length + '個');
    fire('pointercancel', point(c.x + 1.2, c.y + 1.1));
    fire('pointerup', point(d.x, d.y + 1), 2);
    // 中断の直後に、印が消えて、元のマスに戻っている（このあとの blur に隠れないように、ここで見る）
    need(!$('.held'), '中断の直後も、つかんだまま');
    need(!$('.landing.on') && !$('.lit'), '中断のあとも、行き先が光っている');
    need(!$('[data-block="7"]').style.transform, '中断の直後に、元のマスに戻っていない');
    need(used() === 0, '中断で手数が増えた');
    // 引いている最中に、ほかのアプリへ
    fire('pointerdown', point(c.x, c.y));
    fire('pointermove', point(c.x + 1.2, c.y + 1.1));
    window.dispatchEvent(new Event('blur'));
    need(!$('.held'), '画面を離れてもつかんだまま');
    fire('pointerup', point(c.x + 1.2, c.y + 1.1));
    need(used() === 0, '画面を離れたのに手数が増えた');
    await sleep(ui.timing().settle + 400);
    var bad = mismatch() || floating();
    need(!bad, bad);
    dragTo(7, { x: 2, y: 0 }, 3);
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
    begin('normal', FULL);
    press('bomb');
    need(pressed('bomb'), '持てない');
    press('hammer');
    need(pressed('hammer') && !pressed('bomb'), '持ち替えられない');
    press('hammer');
    need(!pressed('hammer'), '手を離せない');
    press('hammer');
    tapCell(2.5, 0.5); // 空いたマス（通常の1面め）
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

  moving('3面を続ける：出した直後に別の指で次をつかめ、押さなくても次の面へ進む', 'play', 'normal', async function () {
    ui.motionOverride = 'normal';
    begin('normal', FULL);
    var during = 0;
    var row = 0;
    var longest = 0;
    for (var stage = 1; stage <= 3; stage++) {
      need(view().stage === stage, stage + '面にならない');
      if (stage === 1) await sleep(ui.timing().enter * 3);
      ui.app.solution[Dopa.boards.islands[0].normal[stage - 1]].forEach(function (m, i, all) {
        // 1つも待たない。出すときは押し出して、指を画面に残したまま、次を別の指でつかむ
        var to = { x: m[1], y: m[2] };
        var pid = (i % 5) + 1;
        if (ui.play.ghosts() && stage === 1) {
          var c = middle(blockOf(m[0]));
          var r = rectOf(m[0]);
          fire('pointerdown', point(c.x, c.y), pid);
          need($all('.held').length === 1 && $('.held').getAttribute('data-block') === String(m[0]), '出した直後に、次をつかめない');
          fire('pointermove', point(c.x + 0.1, c.y), pid);
          var moved = Math.abs((rectOf(m[0]).left + rectOf(m[0]).right - r.left - r.right) / 2) / cellPx();
          var room = Dopa.board.reach(view().board, m[0]).some(function (q) { return q.x === blockOf(m[0]).x + 1 && q.y === blockOf(m[0]).y; });
          if (room) need(Math.abs(moved - 0.1) < 0.03, '演出の途中で、指に付いてこない');
          fire('pointercancel', point(c.x, c.y), pid);
          during++;
        }
        if (goesOut(m[0], to)) {
          pushOut(m[0], to, 4, pid);
          need(!blockOf(m[0]), stage + '面のブロック' + m[0] + ' が出ない');
          row++;
        } else {
          dragTo(m[0], to, 4);
          row = 0;
        }
        longest = Math.max(longest, row);
        need(view().streak.now === row, 'れんぞくの数が違う');
        need(!view().board.blocks.length || $all('[data-streak]').length === (row > 1 ? 1 : 0), 'れんぞくの数字');
        if (i === all.length - 1) return;
        var bad = mismatch();
        need(!bad, '演出の途中の盤が view と違う: ' + bad);
      });
      for (var f = 1; f <= 5; f++) { fire('pointermove', point(2, 2), f); fire('pointerup', point(2, 2), f); } // 残っていた指
      need(view().phase === 'clear', stage + '面が消し切れない（残り ' + view().blocksLeft + '）');
      if (stage > 1) await skipCard(); // 1面めは待ち、あとは押して進める
      var next = stage;
      need(await until(function () { return view().stage === next + 1; }, 4000), '押さないと進まない');
    }
    need(during >= 5 && longest >= 5, '演出の途中で指せていない（' + during + '回）');
    return { ok: true, detail: '待たずに続けて最大 ' + longest + '個' };
  });

  moving('10面めを消し切ると、お祝い → 結果。「ステージへ」1回で一覧へ', 'play', 'big', async function () {
    begin('normal', { stage: 10, items: FULL.items });
    var way = ui.app.solution[Dopa.boards.islands[0].normal[9]];
    solve('n196', way.length, function () {
      var bad = mismatch() || wrongNumbers();
      need(!bad, bad);
    });
    var best = view().streak.best;
    need(view().phase === 'clear' && best > 9, '消し切れない');
    var score = view().score.run;
    need(await until(function () { return ui.app.screen === 'finale'; }, 4000), 'お祝いに着かない');
    await skipFinale();
    need(await until(function () { return !$('[data-tally]'); }, 3000), '数え上げが終わらない'); // 動きを減らす設定では、始めから出そろっている
    var r = Dopa.engine.view(ui.app.state).result;
    need(r.movesUsed === way.length && r.score === score && r.bestStreak === best, '結果の数が違う');
    need(!wrongResult(), wrongResult());
    await sleep(ui.timing().guard + 30);
    need(!$('[data-go="again"]') && !$('[data-go="title"]') && $('[data-go="map"]').hasAttribute('data-primary'), '「ステージへ」が主ボタンでない');
    click('[data-go="map"]');
    need(ui.app.screen === 'map' && $('[data-map="normal"]') && !$('.map [data-resume]'), '一覧へ行けない');
  });

  // ---- T-203：残り手数・もどす・おわる・ロケット・古い指 ----
  moving('持ち手数：1手で1減り、れんぞくの5個めでも戻らない。次の面では、その面の始めの手数になる', 'play', 'last', async function () {
    begin('normal', { stage: 3 });
    var start = view().moves.start;
    need(view().moves.left === start && start > 0 && $('.stat-moves[data-level="0"]'), '始めの手数でない');
    solve('n006', 8, function () { need(!$('.plus') && !wrongNumbers(), '手数が違う: ' + wrongNumbers()); });
    need(view().streak.now === 5 && view().moves.left === start - 8, '8手で8減らない');
    // 遊んでいるあいだは、余裕がなくなったら赤い。消し切ったあとは、同じ数でも赤くしない（D-044）
    begin('normal', { stage: 3, movesLeft: 2 });
    need($('.stat-moves[data-level="2"]') && !wrongNumbers(), '少ない印がない');
    // 1手だけ残して消し切ると、次の面は、その面の始めの手数（残りは続かない）
    lastOne('normal', 'plain');
    need(view().moves.left === 2 && $('.stat-moves[data-level="0"]') && !wrongNumbers(), '消し切ったのに、手数が赤い');
    need(await until(function () { return view().stage === 2; }, 4000), '次の面に進まない');
    need(view().moves.left === view().moves.start && view().moves.left > 3 && !$('.plus') && $('.stat-moves[data-level="0"]') && !wrongNumbers(), '次の面の手数が違う');
  });

  moving('もどす：置き直した手も、出した手も、演出の途中で押しても、1手前と同じになる。続けては戻せない', 'play', 'streak', async function () {
    var motions = ['normal', 'reduce'];
    for (var k = 0; k < 2; k++) {
      ui.motionOverride = motions[k];
      begin('normal', { stage: 3 });
      need($('[data-undo]').disabled, '始めから押せる');
      var way = ui.app.solution.n006;
      for (var i = 0; i < 9; i++) {
        var before = look();
        var to = { x: way[i][1], y: way[i][2] };
        var out = goesOut(way[i][0], to);
        var play = function () { if (out) pushOut(way[i][0], to, 3, 1); else dragTo(way[i][0], to, 3); };
        play();
        need(look() !== before && !$('[data-undo]').disabled, (i + 1) + '手めのあとに押せない');
        if (i % 3 === 1) await sleep(40); // 飛んでいる途中・砕けたあとも
        if (i % 3 === 2) await sleep(300);
        click('[data-undo]');
        need(look() === before, (i + 1) + '手めの前に戻らない');
        need($all('[data-ghost="' + way[i][0] + '"]').every(function (g) { return getComputedStyle(g).visibility === 'hidden'; }), '戻したブロックが、まだ飛んでいる');
        var bad = mismatch() || wrongNumbers();
        need(!bad, (i + 1) + '手め：' + bad);
        need($('[data-undo]').disabled, '続けて戻せそうに見える');
        var n = view().streak.now;
        need(n < 2 ? !$('[data-streak]') : $('[data-streak]').getAttribute('data-streak') === String(n) && !$('.shout'), '戻したあとの、れんぞくの数字');
        need(!$('.streak.big') || n % 5 === 0, '戻したあとも、数字が大きい');
        if (i % 4 === 3) {
          await sleep(ui.timing().back + 400);
          bad = floating() || (ui.play.ghosts() ? '飛んでいたブロックが残っている' : '');
          need(!bad, bad);
        }
        play();
      }
      // 途切れた手を戻すと、れんぞくの数も戻る
      var had = view().streak.now;
      var id = view().board.blocks.filter(function (b) { return Dopa.board.reach(view().board, b.id).some(function (r) { return r.steps && !r.exit; }); })[0].id;
      dragTo(id, Dopa.board.reach(view().board, id).filter(function (r) { return r.steps && !r.exit; })[0], 3);
      need(had > 1 && view().streak.now === 0 && !$('[data-streak]'), '途切れない');
      click('[data-undo]');
      need(view().streak.now === had && $('[data-streak]').getAttribute('data-streak') === String(had), '途切れた数が戻らない');
      await sleep(ui.timing().fade + 100);
      need($all('.streak').length === 1 && getComputedStyle($('.streak')).opacity === '1', '戻った数字が薄れて消えた');
      // 引いている途中で押しても、宙に残らない
      dragTo(id, Dopa.board.reach(view().board, id).filter(function (r) { return r.steps && !r.exit; })[0], 3);
      var c = middle(view().board.blocks[0]);
      fire('pointerdown', point(c.x, c.y));
      fire('pointermove', point(c.x + 0.4, c.y));
      click('[data-undo]');
      await sleep(ui.timing().back + ui.timing().settle + 60);
      var rest = mismatch() || floating();
      need(!rest, rest);
    }
  });

  moving('持ち手数が0で止まっても、もどすとアイテムとおわるが効き、例外が出ない', 'play', 'last', async function () {
    ['undo', 'item', 'end'].forEach(function (kind) {
      nearStop();
      putAside();
      need(view().phase === 'stuck' && !wrongNumbers(), '止まらない');
      tapBlock(5);
      dragTo(7, { x: 0, y: 0 }, 3);
      need(view().phase === 'stuck' && !$('.held'), '止まっているのに引ける');
      // 指を離す前（引いている途中）も、持ち上がらず、動かない
      view().board.blocks.forEach(function (b) {
        var c = middle(b);
        var rest = rectOf(b.id);
        fire('pointerdown', point(c.x, c.y));
        [[0.4, 0], [0, 0.4], [-0.4, 0], [0, -0.4], [1, 0], [0, 1], [-1, 0], [0, -1]].forEach(function (d) {
          fire('pointermove', point(c.x + d[0], c.y + d[1]));
          var now = rectOf(b.id);
          need(!$('.held') && Math.abs(now.left - rest.left) < 0.5 && Math.abs(now.top - rest.top) < 0.5, '止まっているのに、引いている途中でブロック' + b.id + ' が動く');
        });
        fire('pointerup', point(c.x, c.y));
      });
      if (kind === 'undo') {
        click('[data-undo]');
        need(view().phase === 'play' && view().moves.left === 1, '戻せない');
      } else if (kind === 'item') {
        press('hammer');
        tapBlock(5);
        need(view().phase === 'play' && view().moves.left === 3 && $('.plus').textContent === '＋3', 'アイテムで続けられない');
      } else {
        click('[data-giveup]');
        click('[data-giveup]');
        need(ui.app.screen === 'result', 'おわれない');
      }
    });
  });

  moving('おわる：手数がなくなって止まったときだけ出る。2回押しで結果へ。1回めで言葉が変わり、ほかを触るか待つと戻る。もどすと「ステージ」', 'play', 'last', async function () {
    nearStop();
    need(!wrongHead() && !$('[data-giveup]'), '始めから「おわる」が出ている: ' + wrongHead());
    putAside();
    need(view().phase === 'stuck' && !wrongHead(), '止まっても「おわる」にならない: ' + wrongHead());
    click('[data-undo]');
    need(view().phase === 'play' && !wrongHead(), 'もどしても「ステージ」にならない');
    putAside();
    var end = $('[data-giveup]');
    var plain = end.textContent;
    var away = function () { return end.textContent !== plain && end.classList.contains('sure'); };
    var r = end.getBoundingClientRect();
    need(r.height >= 44 && r.width >= 44 && r.top >= 0 && r.bottom <= $('.stage').getBoundingClientRect().top, '押すところが ' + r.width + '×' + r.height);
    end.click();
    need(away() && ui.app.screen === 'play', '1回めで言葉が変わらない');
    var wide = end.getBoundingClientRect();
    need(wide.left >= 0 && wide.right <= window.innerWidth && Math.abs(wide.right - r.right) < 1, '確かめの言葉がはみ出した');
    need(end.scrollWidth <= end.clientWidth + 1, '確かめの言葉が入りきらない');
    fire('pointerdown', point(0.5, 0.5));
    need(!away(), '盤を触っても戻らない');
    fire('pointercancel', point(0.5, 0.5));
    end.click();
    $('[data-item="hammer"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true }));
    need(!away(), 'アイテムを触っても戻らない');
    end.click();
    need(away(), 'もう一度押しても変わらない');
    need(await until(function () { return !away(); }, ui.timing().confirm + 500), '待っても戻らない');
    end.click();
    click('[data-undo]'); // 1回押したあとで、もどす：もう終わらない
    need(ui.app.screen === 'play' && !wrongHead(), 'もどしたのに「おわる」のまま');
    putAside();
    click('[data-giveup]');
    need(ui.app.screen === 'play', '前に押した分を数えている');
    click('[data-giveup]');
    need(ui.app.screen === 'result' && !Dopa.engine.view(ui.app.state).result.cleared && !wrongResult(), '2回めで終わらない');
    need($('h1').textContent.indexOf('クリア') < 0, '途中で終わったのに「クリア」');
  });

  // 上の帯の、面の数の箱の中に収まっているか。おかしいところの文字列（なければ ''）
  function inStage(n) {
    var a = n.getBoundingClientRect();
    var b = $('.stat-stage').getBoundingClientRect();
    var word = doc.createRange();
    word.selectNodeContents(n.lastChild);
    var t = word.getBoundingClientRect();
    if (Math.abs(a.left - b.left) + Math.abs(a.right - b.right) + Math.abs(a.top - b.top) + Math.abs(a.bottom - b.bottom) > 1) return '場所';
    if (n.firstChild.getBoundingClientRect().left < a.left + 1 || t.right > a.right - 1 || t.left < n.firstChild.getBoundingClientRect().right) return '字がはみ出す';
    return parseFloat(getComputedStyle(n).fontSize) < 12 ? '小さい字' : '';
  }
  // 帯の箱と、盤・アイテムの場所
  function layoutOf() { return $all('.head > *, .head button, .items, .streak-row').concat($('[data-board]')).map(function (n) { var r = n.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round).join(); }).join('|'); }

  moving('「セーブ！」：5面めの札のあと、6面めに入ったときだけ、面の数の場所に約1.5秒。出ているあいだも、引く・もどす・アイテム・ステージが使える', 'play', 'save', async function () {
    for (var k = 0; k < 2; k++) {
      ui.motionOverride = k ? 'reduce' : 'normal';
      begin('normal', { stage: 5, items: { hammer: 1 } });
      solve('n129', 12);
      need(await until(function () { return $('.card'); }, 2000) && !$('[data-saved-now]'), '札より先に出た');
      tapCell(1, 1);
      need(await until(function () { if (view().stage === 5) tapCell(1, 1); return view().stage === 6; }, 3000), '6面めに進まない');
      var from = performance.now();
      var node = $('[data-saved-now]');
      need(node && !$('.card') && node.textContent === 'セーブ！' && !inStage(node), '出ないか、場所が違う: ' + (node && inStage(node)));
      need(!wrongNumbers() && !wrongHead(), wrongNumbers() + wrongHead());
      var places = layoutOf();
      var count = view().moves.used;
      need(doc.elementFromPoint(node.getBoundingClientRect().left + 9, node.getBoundingClientRect().top + 9) !== node, 'さわれてしまう');
      solve('n159', 2);
      need(view().moves.used === count + 2, '出ているあいだに引けない');
      click('[data-undo]');
      press('hammer');
      need(view().moves.used === count + 1 && pressed('hammer') && $('[data-saved-now]'), '出ているあいだに、もどすかアイテムが使えない');
      need(await until(function () { return !$('[data-saved-now]'); }, 2500), '消えない');
      var ms = performance.now() - from;
      need(ms > 1400 && ms < 1800, '出ていたのは ' + Math.round(ms) + 'ms');
      need(layoutOf() === places && $('.stat-stage').textContent === '6/10面', '消えたら、並びが動いたか、面の数にもどらない');
    }
    // 出ているあいだに「ステージ」
    begin('normal', { stage: 5 });
    solve('n129', 12);
    await skipCard();
    need($('[data-saved-now]'), '出ない');
    click('[data-go="map"]');
    need(ui.app.screen === 'map' && ui.app.state.stage === 6, '出ているあいだに一覧へ行けない');
    // ほかの面・6面めから・つづきから・ドパモードでは出ない
    ui.motionOverride = 'reduce';
    begin('normal', { stage: 4 });
    solve('n154', 18);
    await skipCard();
    need(view().stage === 5 && !$('[data-saved-now]'), '5面めで出た');
    begin('normal', { stage: 6 });
    need(!$('[data-saved-now]'), '6面めから始めたときに出た');
    begin('dopa', { stage: 5 });
    tapOut();
    await skipCard();
    need(view().stage === 6 && !$('[data-saved-now]'), 'ドパモードで出た');
  });

  // 一覧・タイトル・結果のボタンの連打が、アイテムの並びに当たる
  moving('始めた直後の連打で、アイテムやもどすが押されない。ブロックは、すぐ動かせる。少し待てば、アイテムも使える', 'play', 'rocket', async function () {
    var starts = [
      ['一覧の主ボタン', 'normal', function () { ui.app.toMap('normal'); settleMap(); click('.map [data-primary]'); }],
      ['ドパモードの面', 'dopa', function () { ui.app.toMap('dopa'); settleMap(); click('.map [data-stage="1"]'); }],
      ['つづきから', 'normal', function () { begin('normal', { stage: 3, items: FULL.items }); putAside(); ui.show('title'); click('[data-resume]'); }],
      ['結果の「はじめから」', 'normal', function () { begin('normal', { stage: 3 }); giveUp(); ui.app.still = true; ui.show('result'); click('[data-go="again"]'); }],
    ];
    for (var i = 0; i < starts.length; i++) {
      ui.reopen();
      ui.saved.data.runs = { normal: null, dopa: null };
      starts[i][2]();
      var name = starts[i][0] + '：';
      need(ui.app.screen === 'play' && view().mode === starts[i][1], name + '始まらない');
      var before = look();
      $all('.items button').forEach(function (n) { n.click(); n.click(); n.click(); });
      need(!ui.play.held() && !$('[aria-pressed="true"]') && look() === before, name + '連打が、アイテムかもどすに当たった');
      if (view().mode === 'dopa') tapBlock(view().board.blocks.filter(function (k) { return !Dopa.board.tap(view().board, k.id).blocked; })[0].id);
      else putAside();
      need(look() !== before, name + '盤が、すぐ動かない');
      await sleep(ui.timing().guard + 20);
      press('hammer');
      need(pressed('hammer'), name + '待っても、アイテムが使えない');
    }
  });

  moving('ロケット：横 → 縦 → 手を離す。持ち替えて戻ると横から。ねらった列だけが、端から端まで壊れる', 'play', 'rocket', async function () {
    var motions = ['normal', 'reduce'];
    for (var k = 0; k < 2; k++) {
      ui.motionOverride = motions[k];
      begin('normal', { stage: 3, items: { hammer: 1, rocket: 2 } });
      var turn = function () { return $('[data-item="rocket"] .icon').getBoundingClientRect() && getComputedStyle($('[data-item="rocket"] .icon')).transform; };
      var idle = turn();
      press('rocket');
      need(pressed('rocket') && facing() === 'row', '始めが横でない');
      var row = turn();
      press('rocket');
      need(pressed('rocket') && facing() === 'col' && turn() !== row && turn() !== idle, '2回めで縦にならない');
      press('rocket');
      need(!pressed('rocket') && facing() === null && !ui.play.held(), '3回めで手を離れない');
      press('rocket');
      press('rocket');
      press('hammer');
      need(pressed('hammer') && facing() === null, '持ち替えられない');
      press('rocket');
      need(facing() === 'row', '戻ったときに横から始まらない');
      var dirs = ['row', 'col'];
      for (var i = 0; i < 2; i++) {
        if (i) { press('rocket'); press('rocket'); }
        var at = { x: 2, y: 3, dir: dirs[i] };
        var hits = Dopa.board.targets(view().board, 'rocket', at);
        var rest = JSON.stringify(view().board.blocks.filter(function (b) { return hits.indexOf(b.id) < 0; }));
        var log = [];
        ui.sound.spy = function (name) { log.push({ name: name, at: performance.now() }); };
        tapCell(2.5, 3.5);
        need(hits.length > 1 && JSON.stringify(view().board.blocks) === rest, dirs[i] + ' で壊れたものが targets と違う');
        need(!ui.play.held() && facing() === null && view().items[2].left === 1 - i, '使っても手を離れない');
        need(used() === 0, '手数が増えた');
        var bad = mismatch() || wrongNumbers();
        need(!bad, bad);
        need(await until(function () { return log.some(function (x) { return x.name === 'rocket'; }); }, 1000), '音がない');
        need(log[0].name === 'charge' && log[log.length - 1].at - log[0].at > ui.timing().fuse.rocket * 0.8, 'ためがない');
        need(Boolean($('.beam')) === (k === 0), '通ったあとの光');
        need(await until(function () { return !ui.play.ghosts(); }, 1000), '壊れたブロックが残っている');
        need(JSON.stringify(view().board.blocks) === rest, 'あとから、ほかのブロックが動いた');
        need(await until(function () { return !$('.beam') && !$('.tool'); }, 1000), 'ロケットが残っている');
      }
      need($('[data-item="rocket"]').disabled, 'なくなったのに押せる');
    }
  });

  moving('ロケット（ドパモード）：使っても、向きごと持ったまま。面の最後の1個も壊れて進む', 'play', 'rocket', async function () {
    ui.motionOverride = 'normal';
    begin('dopa');
    press('rocket');
    press('rocket');
    for (var i = 0; i < 40 && view().phase === 'play'; i++) {
      var before = view().blocksLeft;
      tapBlock(view().board.blocks[0].id);
      need(view().blocksLeft < before, '壊れない');
      need(pressed('rocket') && facing() === 'col', '向きが変わったか、手を離れた');
      need(!mismatch(), mismatch());
    }
    need(view().phase === 'clear', '消し切れない');
    need(await until(function () { return $('.card'); }, 3000) && !ui.play.ghosts(), '壊し終わる前に札が出た');
    await skipCard();
    need(view().stage === 2 && !ui.play.held(), '次の面に進まない');
  });

  moving('評価の札は、面の最後のブロックが消えてから出る。途中で画面が遅れても、順は変わらない', 'play', 'rocket', async function () {
    ui.motionOverride = 'normal';
    var T = ui.timing();
    var took = [];
    var ways = ['out', 'hammer', 'bomb', 'rocket'];
    for (var i = 0; i < ways.length * 2; i++) {
      var way = ways[i % ways.length];
      var slow = i >= ways.length ? 60 : 0;
      startWith('dopa', 5, 6, [{ color: 'red', side: 'top', at: 0, len: 5 }], [['red', 4, 0, 1, 1]]);
      var at = {};
      ui.sound.spy = function (name) {
        if (name === way || name === 'pop') for (var end = performance.now() + slow; performance.now() < end;); // 重い処理で遅れた
        if (name === 'clear') at.card = { left: ui.play.ghosts(), time: performance.now() };
      };
      var start = performance.now();
      if (way === 'out') pushOut(0, { x: 4, y: 0 }, 2, 1);
      else {
        press(way);
        tapCell(way === 'rocket' ? 0.5 : 4.5, 0.5);
      }
      need(view().phase === 'clear' && ui.play.ghosts() === 1, way + '：面が終わらない');
      // 消えた時刻は、盤から外されるその瞬間に読む（あとから知らせを受けると、外したあとの処理の長さだけ、遅く読んでしまう）
      var box = $('[data-ghost]').parentNode;
      box.removeChild = function (n) {
        if (n.hasAttribute('data-ghost') && !at.gone) at.gone = performance.now();
        return Node.prototype.removeChild.call(this, n);
      };
      need(await until(function () { return at.card; }, 3000), way + '：札が出ない');
      var name = way + (slow ? '（遅れた）' : '');
      need(at.card.left === 0 && at.gone, name + '：最後のブロックが消える前に、札が出た');
      if (slow) need(at.card.time - at.gone > T.clearWait * 0.8, name + '：消えてから札まで ' + Math.round(at.card.time - at.gone) + 'ms');
      var plan = (way === 'out' ? T.lastOut : T.fuse[way] + T.lastBreak + (way === 'rocket' ? 4 * T.sweep : 0)) + T.clearWait;
      need(at.card.time - start > plan - 2, name + '：札が早い');
      if (!slow) took.push(way + ' ' + Math.round(at.card.time - start) + '/' + plan);
    }
    return { ok: true, detail: '札まで（ms、実際/予定） ' + took.join('、') };
  });

  moving('古い指：離した知らせが届かなかった指が残っていても、次に触ればつかめる。2本めの指では捨てない', 'play', 'call', async function () {
    begin('normal', FULL);
    var touch = function (type, b, dx, dy, pid, primary) {
      var p = point(middle(b).x + dx, middle(b).y + dy);
      $('.stage').dispatchEvent(new PointerEvent(type, { pointerId: pid, pointerType: 'touch', isPrimary: primary, clientX: p.x, clientY: p.y, bubbles: true, cancelable: true }));
    };
    var a = blockOf(7);
    var b = blockOf(2);
    touch('pointerdown', a, 0, 0, 11, true);
    touch('pointermove', a, 0.1, -0.9, 11, true);
    need($('.held').getAttribute('data-block') === '7', 'つかめない');
    touch('pointerdown', b, 0, 0, 12, false); // 2本めの指
    need($('.held').getAttribute('data-block') === '7', '2本めの指で、1本めを捨てた');
    touch('pointerup', b, 0, 0, 12, false);
    // 11 の知らせがないまま、新しい指
    touch('pointerdown', b, 0, 0, 13, true);
    need($all('.held').length === 1 && $('.held').getAttribute('data-block') === '2', '新しい指でつかめない');
    need(used() === 0 && blockOf(7), '古い指の分が動いた');
    touch('pointermove', a, 0, -2, 11, true);
    need(blockOf(7) && $('.held').getAttribute('data-block') === '2', '捨てた指が、まだ動かせる');
    touch('pointerup', b, 0, 0, 13, true);
    // アイテムのねらいでも同じ
    press('hammer');
    touch('pointerdown', a, 0, 0, 14, true);
    touch('pointerdown', b, 0, 0, 15, true);
    touch('pointerup', a, 0, 0, 14, true);
    need(blockOf(7), '捨てた指で、アイテムを使った');
    touch('pointerup', b, 0, 0, 15, true);
    need(!blockOf(2), '新しい指で、アイテムを使えない');
  });

  // ---- T-204：止まったとき ----
  ui.registerSelfTest('プレイ：見本 stuck の形', function (ctx) {
    var preset = ctx.params.preset;
    var v = view();
    var board = $('[data-board]').getBoundingClientRect();
    if (preset === 'stuck') {
      var note = $('[data-stuck]');
      if (v.phase !== 'stuck' || v.moves.left !== 0 || !note) return '止まっていない';
      if (crosses(note.getBoundingClientRect(), board) || crosses(note.getBoundingClientRect(), $('.head').getBoundingClientRect())) return '知らせが、盤か帯に重なる';
      if (['アイテム', 'もどす', 'おわる'].some(function (s) { return note.textContent.indexOf(s) < 0; })) return '選べるものが書かれていない';
      var bad = v.items.filter(function (i) {
        var add = $('[data-item="' + i.key + '"] .add');
        return i.helps ? add.hidden || add.textContent !== '＋' + i.addMoves : !add.hidden;
      });
      return bad.length ? '「＋3」が違う: ' + bad[0].key : !$('[data-undo]').disabled || 'もどすが押せない';
    }
    if ($('[data-stuck]') || $all('.add').some(function (n) { return !n.hidden; })) return '止まっていないのに知らせがある';
    return !$('.card') || '遊んでいる途中に、評価の札がある';
  }, { screen: 'play' });

  moving('持ち手数が0：引けない・勝手に終わらない。アイテムで「＋3」が見えて続きを指せる。もどすでも続けられる', 'play', 'stuck', async function () {
    var motions = ['normal', 'reduce'];
    for (var k = 0; k < 2; k++) {
      ui.motionOverride = motions[k];
      nearStop();
      // 残り1手を置いたあと、指を離さずに動かし続ける
      var c = middle(view().board.blocks[0]);
      putAside();
      for (var i = 0; i < 6; i++) { fire('pointermove', point(c.x + i / 3, c.y - i / 3)); fire('pointermove', point(i, i), 2); }
      fire('pointerup', point(c.x, c.y));
      need(view().phase === 'stuck' && $('[data-stuck]'), '止まった知らせが出ない');
      var rest = look();
      tapBlock(view().board.blocks[0].id);
      dragTo(7, { x: 0, y: 0 }, 4);
      need(look() === rest && !$('.held'), '止まっているのに動いた');
      await sleep(1800);
      need(ui.app.screen === 'play' && view().phase === 'stuck' && $('[data-stuck]'), '待っただけで先へ進んだ');
      // 空いたマスでは減らない
      press('hammer');
      var hole = null;
      for (i = 0; i < 42 && !hole; i++) {
        var p = { x: i % 6, y: Math.floor(i / 6) };
        if (!Dopa.board.targets(view().board, 'hammer', p).length) hole = p;
      }
      tapCell(hole.x + 0.5, hole.y + 0.5);
      need(view().phase === 'stuck' && $('[data-stuck]') && view().items[0].left === 1, '何も壊れないのに進んだ');
      if (!ui.play.held()) press('hammer');
      tapBlock(5);
      need(view().phase === 'play' && view().moves.left === 3 && !$('[data-stuck]'), 'アイテムで続けられない');
      need($('[data-moves] .plus').textContent === '＋3' && !$all('.add').some(function (n) { return !n.hidden; }), '「＋3」が見えない');
      need(!mismatch() && !wrongNumbers(), mismatch() || wrongNumbers());
      putAside();
      need(view().moves.left === 2, 'アイテムのあとに引けない');
    }
    // 出して止まったときも、れんぞくの数字と重ならず、もどすで戻る
    begin('normal', { stage: 3, movesLeft: 10, items: { hammer: 1, bomb: 1 } });
    solve('n006', 10);
    need(view().phase === 'stuck' && view().streak.now === 7 && getComputedStyle($('[data-streak]')).visibility === 'hidden', '数字と知らせが重なる');
    click('[data-undo]');
    need(view().phase === 'play' && view().moves.left === 1 && !$('[data-stuck]') && getComputedStyle($('[data-streak]')).visibility === 'visible', '戻せない');
    solve('n006', 0);
    var last = ui.app.solution.n006[9];
    pushOut(last[0], { x: last[1], y: last[2] }, 3, 1);
    need(view().phase === 'stuck', 'もう一度止まらない');
    need(!wrongHead(), wrongHead());
    click('[data-giveup]');
    need(ui.app.screen === 'play', '1回押しただけで終わった');
    click('[data-giveup]');
    var r = Dopa.engine.view(ui.app.state).result;
    need(ui.app.screen === 'result' && r.reason === 'noMoves', '「おわる」で結果に着かない');
    need($('.result-shards b').textContent === String(r.shards), 'かけらが違う');
  });

  // れんぞく9個め以上の手で止まったとき。場所がぶつかる画面では、ほめ言葉 → 知らせの順に出る
  moving('持ち手数が0：ほめ言葉と知らせが重ならず、どちらも読める。先にもどしたら、知らせは出ない', 'play', 'stuck', async function () {
    var seen = function (n) { return Boolean(n) && getComputedStyle(n).visibility === 'visible'; };
    var motions = ['normal', 'reduce'];
    var waits = [];
    var log = [];
    ui.sound.spy = function (name) { log.push(name); };
    var rings = function () { return log.filter(function (n) { return n === 'stuck'; }).length; };
    for (var k = 0; k < 2; k++) {
      ui.motionOverride = motions[k];
      var T = ui.timing();
      log.length = 0;
      begin('normal', { stage: 3, movesLeft: 12, items: { hammer: 1, bomb: 1 } });
      solve('n006', 12);
      var start = performance.now();
      var word = $('.shout');
      need(view().phase === 'stuck' && view().streak.now === 9 && word, '9個めで止まる形にならない');
      var noted = 0;
      while (doc.contains(word) && performance.now() - start < 2500) {
        var note = $('[data-stuck]');
        need(seen(word), 'ほめ言葉が見えない');
        need(seen(note) !== seen($('[data-streak]')), '数字と知らせの、どちらか1つでない');
        need(!seen(note) || !crosses(note.getBoundingClientRect(), word.getBoundingClientRect()), '知らせが、ほめ言葉に重なる');
        if (seen(note) && !noted) noted = performance.now() - start;
        await sleep(20);
      }
      var life = performance.now() - start;
      need(life >= T.shout - 20 && life < T.shout + 400, 'ほめ言葉が ' + Math.round(life) + 'ms で消えた');
      need(seen($('[data-stuck]')) && !seen($('[data-streak]')), 'ほめ言葉のあとに、知らせが出ない');
      need(rings() === 1, '知らせの音が ' + rings() + ' 回鳴った');
      waits.push(Math.round(noted || life));
    }
    // ほめ言葉のあいだに、もどす
    begin('normal', { stage: 3, movesLeft: 12, items: { hammer: 1, bomb: 1 } });
    solve('n006', 12);
    var early = Boolean($('.note-later')); // 低い画面：知らせはまだ出ていない
    log.length = 0;
    click('[data-undo]');
    need(view().phase === 'play' && !$('[data-stuck]') && seen($('[data-streak]')), 'もどしたのに、知らせが残っている');
    need(await until(function () { return !$('.shout'); }, 1600), 'ほめ言葉が消えない');
    need(!$('[data-stuck]') && !$('.note-later') && seen($('[data-streak]')), 'もどしたあとに、知らせが出た');
    need(log.indexOf('undo') >= 0 && rings() === 0, 'もどしたときの音が違う（' + log.join('・') + '）' + (early ? '。知らせを待っていた画面' : ''));
    return { ok: true, detail: '知らせが出るまで ' + waits.join('ms、') + 'ms' };
  });

  // 1面だけの盤（赤1個）を消して、評価の札を見る。それまでの連発と手数を決めて、ねらった評価にする（評価はエンジンが決める）
  var BEFORE = {
    best: { combo: { now: 9, best: 9, outs: 9 }, movesLeft: 99 },
    great: { combo: { now: 9, best: 9, outs: 9 }, movesLeft: 99, usedItem: true },
    close: { combo: { now: 9, best: 9, outs: 9 }, movesLeft: 1 },
    good: { combo: { now: 9, best: 9, outs: 19 }, movesLeft: 99, usedItem: true },
    plain: { combo: { now: 0, best: 1, outs: 9 }, movesLeft: 3 },
  };
  function lastOne(mode, grade, items, more) {
    var s = Dopa.engine.create({ seed: 1, mode: mode, island: 1, from: { items: items } });
    s = Object.assign({}, s, { board: { w: 5, h: 6, exits: [{ color: 'red', side: 'top', at: 0, len: 2 }], blocks: [{ id: 0, color: 'red', x: 0, y: 0, w: 1, h: 1 }] }, streak: { now: 11, best: 11 } }, BEFORE[grade], mode === 'dopa' ? { movesLeft: null } : null, more);
    var root = $('#app');
    ui.play.leave();
    root.textContent = '';
    ui.play.enter(root, s, { still: false });
    pushOut(0, { x: 0, y: 0 }, 2, 1);
    fire('pointerup', point(0, 0));
    need(view().phase === 'clear' && view().clear.grade === grade, '「' + grade + '」にならない');
  }
  var GRADES = ['best', 'great', 'close', 'good', 'plain'];

  // 出そろった札が view.clear のとおりか。おかしいところの文字列（なければ ''）
  function wrongCard() {
    var c = view().clear;
    var box = $('.card[data-grade]');
    var bad = [];
    if (!box || !box.classList.contains('open')) return '出そろった札がない';
    var read = function (attr) { var n = box.querySelector('[' + attr + ']'); return n && n.getAttribute(attr) + '|' + n.textContent; };
    var both = function (n) { return n + '|' + n.toLocaleString('en-US'); };
    var normal = view().mode === 'normal';
    if (box.getAttribute('data-grade') !== c.grade || $('.card-head strong').textContent !== c.label) bad.push('評価の言葉');
    if (read('data-combo') !== both(c.combo)) bad.push('連発 ' + read('data-combo'));
    if (read('data-left') !== (normal ? both(c.movesLeft) : null)) bad.push('残った手数 ' + read('data-left'));
    if (read('data-score') !== both(c.score)) bad.push('スコア ' + read('data-score'));
    if ($('.tile-combo').textContent.indexOf(normal ? 'この面で ' + c.combo + '個 れんぞく' : 'この めんで ' + c.combo + 'こ れんぞく') !== 0) bad.push('「この面で ○個 れんぞく」: ' + $('.tile-combo').textContent);
    var points = $all('.tile-points').map(function (n) { return n.textContent.trim(); }).join();
    var want = ['＋' + c.points.combo.toLocaleString('en-US')].concat(!normal ? [] : c.grade === 'close' && !c.points.moves ? [''] : ['＋' + c.points.moves.toLocaleString('en-US')]).join();
    if (points !== want) bad.push('点 ' + points + '（' + want + ' のはず）');
    // ★は評価の表のとおり。かんむりは「さいこー！」だけ。札の上のふちにあり、評価の言葉や、れんぞくの数字に重ならない
    var rule = { best: 3, great: 3, close: 2, good: 2, plain: 1 }[c.grade];
    var stars = box.querySelector('[data-stage-stars]');
    if (!stars || stars.getAttribute('data-stage-stars') !== String(rule) || stars.querySelectorAll('.stars svg').length !== 3 || stars.querySelectorAll('.stars .on').length !== rule) bad.push('★の数');
    else if (stars.hasAttribute('data-crown') !== (c.grade === 'best') || Boolean(stars.querySelector('.crown')) !== (c.grade === 'best')) bad.push('かんむり');
    else {
      var row = stars.querySelector('.stars').getBoundingClientRect();
      var word = $('.card-head strong').getBoundingClientRect(); // 字の上のはしは、行のまん中から字の大きさの0.44倍
      if (row.bottom > (word.top + word.bottom) / 2 - parseFloat(getComputedStyle($('.card-head strong')).fontSize) * 0.44) bad.push('★が、評価の言葉に重なる');
      if (c.crown && stars.querySelector('.crown').getBoundingClientRect().left < 0) bad.push('かんむりが、はみ出す');
      var now = $('[data-streak]');
      if (now && !now.dopaAnim && row.top < now.getBoundingClientRect().bottom - now.getBoundingClientRect().height * 0.2) bad.push('★が、れんぞくの数字に重なる');
    }
    // 棒は、それぞれの割合のとおりに埋まる
    var share = function (sel) { var n = $(sel + ' .five'); return n ? Number(n.style.getPropertyValue('--share')) : null; };
    if (share('.tile-combo') !== c.comboShare) bad.push('連発の棒 ' + share('.tile-combo'));
    if (normal && share('.tile-moves') !== (c.grade === 'close' ? null : c.movesShare)) bad.push('手数の棒 ' + share('.tile-moves'));
    if ((c.grade === 'close') !== Boolean($('.tile-badge'))) bad.push('「セーフ！」');
    if ($('.card-shards').textContent !== 'かけら ' + c.shards + ' ×' + c.multiplier + ' ＝ ' + c.gained) bad.push('かけらの計算 ' + $('.card-shards').textContent);
    // いちばん下は、一覧と同じ、いまのステージのスコア。回のスコアは出さない
    var kept = Dopa.progress.map(ui.saved.data.progress, view().mode).islands[view().island - 1];
    var total = Dopa.progress.addStars(ui.saved.data.progress, ui.app.state);
    if ($('.card-total').textContent !== 'ステージの スコア ' + total.islandScore.toLocaleString('en-US')) bad.push('ステージのスコア ' + $('.card-total').textContent);
    if (ui.saved.data.runs[view().mode] && kept.score !== total.islandScore) bad.push('札のスコアが、残した数と違う');
    var gift = $('[data-gift]');
    if (c.item ? !gift || gift.getAttribute('data-gift') !== c.item || !gift.querySelector('.icon-' + c.item) || gift.textContent.indexOf(itemOf(c.item).label) !== 0 : gift) bad.push('もらったアイテム');
    if ($all('.card [data-step]').some(function (n) { return getComputedStyle(n).visibility !== 'visible'; })) bad.push('出ていない段がある');
    if (/しっぱい|失敗|ミス|ざんねん|残念|負け|まけ/.test(box.textContent)) bad.push('責める言葉');
    var r = box.getBoundingClientRect();
    var edge = 5; // 札のふち
    var board = $('[data-board]').getBoundingClientRect();
    if (r.top - edge < board.top || r.bottom + edge + 8 > $('.items').getBoundingClientRect().top || r.left - edge < 0 || r.right + edge > window.innerWidth) bad.push('札が盤の上や、アイテムの並びに出た');
    // 字が、札やその中の箱からはみ出していないか（行の幅を字そのもので測る）
    $all('.card [data-nowrap]').forEach(function (n) {
      var range = doc.createRange();
      range.selectNodeContents(n);
      var t = range.getBoundingClientRect();
      var out = (n.closest('.tile') || box).getBoundingClientRect();
      if (t.left < out.left || t.right > out.right) bad.push('「' + n.textContent + '」がはみ出した');
    });
    return bad.join(' / ');
  }
  function itemOf(key) { return view().items.filter(function (i) { return i.key === key; })[0]; }

  ui.registerSelfTest('面の終わり：札・上の帯・アイテムの数が view のとおり', function (ctx) {
    var bad = [wrongCard(), wrongNumbers(), mismatch()].filter(Boolean);
    if (ctx.root.getAttribute('data-phase') !== 'clear') bad.push('data-phase');
    return bad.join(' / ') || { ok: true, detail: view().clear.label + ' ' + view().clear.score };
  }, { screen: 'clear' });

  ui.registerSelfTest('面の終わり：見本が、名前のとおりの形', function (ctx) {
    var preset = ctx.params.preset || 'great';
    var c = view().clear;
    var held = view().items.reduce(function (sum, i) { return sum + i.left; }, 0);
    if (preset === 'dopa') return view().mode === 'dopa' && !$('[data-left]') && !$('[data-moves]') ? noKanji(ctx, 'dopa') : 'ドパモードに手数がある';
    if (c.grade !== (preset === 'item' ? 'best' : preset)) return '評価が違う: ' + c.grade;
    if (preset === 'great' && Dopa.progress.map(ui.saved.data.progress, 'normal').islands[0].score <= c.score) return '合計が、この面だけの点';
    if (preset === 'best' && (c.item || held !== Dopa.config.rules.maxItems || $('.card').textContent.indexOf('まんたん') < 0)) return 'アイテムが3つで、もらえない形でない';
    if (preset === 'item' && !c.item) return 'アイテムをもらっていない';
    if (preset === 'close' && (c.movesLeft !== 0 || $('.stat-moves.low'))) return '残り0手でないか、手数が赤い';
    if (!$('[data-show="' + c.grade + '"] .spark')) return '評価の演出がない';
    if (preset !== 'best' && $('.card').textContent.indexOf('まんたん') >= 0) return 'まんたんでないのに、そう出ている';
    return true;
  }, { screen: 'clear' });

  async function watchCard(grades) {
    ui.motionOverride = 'normal';
    var T = ui.timing();
    var times = [];
    for (var i = 0; i < grades.length; i++) {
      var grade = grades[i];
      var log = [];
      ui.sound.spy = function (name) { log.push(name); };
      lastOne('normal', grade);
      var start = performance.now();
      tapCell(2, 2); // 最後の1個が飛んでいるあいだに押しても、切らない
      need(ui.play.ghosts() === 1 && !$('.card'), '最後の1個が切れた');
      need(!$('.shout') && !$('.yell') && log.indexOf('call') >= 0 && log.indexOf('pop') >= 0, '最後の1個で、ほめ言葉の字が出たか、音がない');
      need(await until(function () { return $('.card'); }, 2000), '札が出ない');
      var shown = performance.now();
      need(!ui.play.ghosts() && shown - start > T.lastOut * 0.9 && shown - start < T.lastOut + 200, '札が出るまで ' + Math.round(shown - start) + 'ms');
      var loud = T.cardLead[grade] > 0; // 評価の言葉が、先に画面いっぱいに出る
      need($('[data-show="' + grade + '"]') && (loud ? $('.yell').textContent === view().clear.label : !$('.yell')), grade + ' の演出が違う');
      need($('.card-head strong').textContent === view().clear.label && getComputedStyle($('.card-head')).visibility === 'visible', '評価の言葉が、始めに出ない');
      var seen = {};
      var up = [];
      while (!$('.card.open') && performance.now() - shown < 2000) {
        need(!$('.shout'), 'ほめ言葉の字が出た');
        ['combo', 'moves', 'score', 'shards'].forEach(function (step) {
          if (!seen[step] && getComputedStyle($('.card [data-step="' + step + '"]')).visibility === 'visible') seen[step] = performance.now() - shown;
        });
        up.push(Number($('.card [data-score]').getAttribute('data-score')));
        await sleep(8);
      }
      var open = performance.now();
      need(open - shown < 1200, '出そろうまで ' + Math.round(open - shown) + 'ms');
      need(seen.combo < 500 && seen.combo < seen.moves && seen.moves < seen.score && seen.score < seen.shards, '出る順が違う: ' + JSON.stringify(seen));
      need(up.some(function (n) { return n > 0 && n < view().clear.score; }) && up.every(function (n, k) { return !k || n >= up[k - 1]; }), 'スコアが数え上がらない');
      var bad = wrongCard();
      need(!bad, bad);
      need(log.indexOf('clear') >= 0 && log.indexOf('hit') > log.indexOf('clear'), '評価の音がない: ' + log.join());
      need(await until(function () { return view().stage === 2; }, 3000), '自動で進まない');
      var dwell = performance.now() - open;
      need(dwell >= 780 && dwell < 1850, '出そろってから ' + Math.round(dwell) + 'ms');
      times.push(grade + ' ' + Math.round(performance.now() - start));
      need(!$('.card') && !$('[data-show]') && !$('.play').hasAttribute('data-clear') && !mismatch() && !wrongNumbers(), '次の面に、札が残っている');
      need(ui.app.screen === 'play' && $('#app').getAttribute('data-screen') === 'play', '次の面が、プレイ画面でない');
    }
    return { ok: true, detail: '最後の1個から次の面まで ' + times.join('ms、') + 'ms' };
  }
  [[null, GRADES.slice(0, 2)], ['great', GRADES.slice(2)]].forEach(function (k) { // 1画面の時間の上限のために、2つに分ける
    moving('評価の札：言葉 → 連発・手数 → スコア → かけら、の順に1.2秒以内に出そろい、押さなくても次の面へ。最後の1個は切らず、ほめ言葉の字は出ない（' + k[1].join('・') + '）', 'clear', k[0], function () { return watchCard(k[1]); });
  });

  moving('評価の札：1回押すと出そろい、もう1回で次の面へ。連打しても、評価とスコアは見える。どこを押してもよい', 'clear', 'good', async function () {
    ui.motionOverride = 'normal';
    var T = ui.timing();
    var ways = [function () { tapCell(2, 2); }, function () { click('[data-item="hammer"]'); }, function () { click('[data-go="map"]'); }];
    var times = [];
    for (var i = 0; i < GRADES.length; i++) {
      var grade = GRADES[i];
      lastOne('normal', grade, { hammer: 1 });
      var begun = performance.now();
      need(await until(function () { return $('.card'); }, 2000), '札が出ない');
      var start = performance.now();
      var seen = 0;
      while (view().stage === 1 && performance.now() - start < 1500) {
        ways[i % 3]();
        if ($('.card.open') && !seen) {
          seen = performance.now();
          var bad = wrongCard();
          need(!bad, bad);
        }
        await sleep(30);
      }
      var now = performance.now();
      need(view().stage === 2 && ui.app.screen === 'play', '進まない');
      need(now - seen >= T.cardSeen[grade] - 20 && now - start < T.cardSeen[grade] + 200, grade + ' が見えたのは ' + Math.round(now - seen) + 'ms');
      times.push(grade + ' ' + Math.round(now - begun));
      need(view().board.blocks.length > 1 && !mismatch() && !wrongNumbers(), '次の面の盤か数が違う');
      await sleep(T.cardOpen + 100); // 早送りした札の予約が、次の面で動かない
      need(view().stage === 2 && !$('.card') && !mismatch() && !wrongNumbers(), '次の面で、前の札の続きが動いた');
    }
    // 見せ終えたあとの2回めのタップは、待たずにその場で次の面へ
    lastOne('normal', 'plain', { hammer: 1 });
    need(await until(function () { return $('.card'); }, 2000), '札が出ない');
    need(!$('.card.open'), '始めから出そろっている');
    tapCell(2, 2);
    need($('.card.open') && !wrongCard(), '1回押しても出そろわない: ' + wrongCard());
    await sleep(T.cardSeen.plain + 60);
    need(view().stage === 1, 'タップする前に進んだ');
    tapCell(2, 2);
    need(view().stage === 2 && !$('.card') && !mismatch(), '見せ終えたあとに押しても、すぐ進まない');
    return { ok: true, detail: '連打で、最後の1個から次の面まで ' + times.join('ms、') + 'ms' };
  });

  moving('評価の札：もらったアイテムは、札に出るまで並びの数を増やさず、次の面でも使える', 'clear', 'item', async function () {
    ui.motionOverride = 'normal';
    lastOne('normal', 'best', {});
    var key = view().clear.item;
    need(key, 'もらえない');
    var node = function () { return $('[data-item="' + key + '"]'); };
    need(await until(function () { return $('.card'); }, 2000), '札が出ない');
    await sleep(100);
    need(node().disabled && node().textContent.indexOf('×0') >= 0 && getComputedStyle($('[data-gift]')).visibility === 'hidden', '札に出る前に、もらったことが分かる');
    tapCell(2, 2);
    need(node().textContent.indexOf('×1') >= 0 && getComputedStyle($('[data-gift]')).visibility === 'visible' && !wrongCard(), '札に出ても数が増えない: ' + wrongCard());
    need(await until(function () { return view().stage === 2; }, 3000), '進まない');
    need(itemOf(key).left === 1 && !node().disabled && !wrongNumbers(), '次の面の並びにない');
    press(key);
    need(pressed(key), '持てない');
  });

  moving('評価の札：止まったところからアイテムで消し切っても、札の数が view と同じ。スコアが6桁でも崩れない', 'clear', 'close', async function () {
    ui.motionOverride = 'normal';
    startWith('normal', 5, 6, [{ color: 'red', side: 'top', at: 0, len: 2 }], [['red', 0, 1, 1, 1], ['red', 3, 3, 1, 1]]);
    var s = Object.assign({}, ui.app.state, { movesLeft: 1, items: { hammer: 1, bomb: 0, rocket: 0 } });
    ui.play.leave();
    $('#app').textContent = '';
    ui.play.enter($('#app'), s, { still: false });
    pushOut(0, { x: 0, y: 0 }, 2, 1);
    need(view().phase === 'stuck', '止まらない');
    press('hammer');
    tapBlock(1);
    need(view().phase === 'clear' && view().clear.grade === 'close' && view().clear.movesLeft === 3 && !$('[data-stuck]'), 'アイテムで消し切れない');
    need(await until(function () { return $('.card.open'); }, 3000), '札が出そろわない');
    var bad = wrongCard() || wrongNumbers();
    need(!bad, bad);
    // いちばん混む形：点も合計も大きく、アイテムももらう
    lastOne('normal', 'best', {}, { movesLeft: 600, combo: { now: 24, best: 24, outs: 24 }, points: 49500, rated: [{ stage: 1, grade: 'best', score: 250000 }] });
    need(await until(function () { return $('.card'); }, 2000), '札が出ない');
    tapCell(1, 1);
    need(view().clear.score > 100000 && view().score.run > 300000, '6桁でない');
    bad = wrongCard();
    need(!bad, bad);
  });

  // 画面の操作だけで、始めから結果まで。面ごとのかけらとスコアを足した数と、結果の数を比べる
  async function wholeRun(mode, stagePlay) {
    begin(mode);
    var shards = 0;
    var score = 0;
    var grades = [];
    var start = performance.now();
    for (var stage = 1; stage <= view().stages; stage++) {
      need(view().stage === stage, stage + '面にならない');
      need(view().moves.left === view().moves.start && !wrongNumbers(), stage + '面の始めの手数が違う');
      stagePlay(stage);
      need(view().phase === 'clear', stage + '面が消し切れない（残り ' + view().blocksLeft + '）');
      shards += view().clear.gained;
      score += view().clear.score;
      grades.push(view().clear.grade);
      await skipCard();
      if (ui.app.screen === 'result') break;
    }
    var r = Dopa.engine.view(ui.app.state).result;
    need(ui.app.screen === 'result' && r.cleared, '結果に着かない');
    need(await until(function () { return !$('[data-tally]'); }, 3000), '数え上げが終わらない');
    need(r.score === score && r.shards === shards && r.grades.join() === grades.join(), '面ごとの数を足したものと、結果が違う');
    var bad = wrongResult();
    need(!bad, bad);
    return { ok: true, detail: 'スコア ' + score + '、かけら ' + shards + '、待ち時間を早送りして ' + ((performance.now() - start) / 1000).toFixed(1) + '秒' };
  }

  moving('通し：通常の10面を、引く操作だけで始めから結果まで', 'clear', 'best', function () {
    ui.motionOverride = 'normal';
    return wholeRun('normal', function (stage) {
      var id = Dopa.boards.islands[0].normal[stage - 1];
      solve(id, ui.app.solution[id].length);
      if ($('[data-moves]').getAttribute('data-moves') !== String(view().moves.left)) throw new Error(stage + '面：持ち手数の表示');
    });
  });

  function tapOut() {
    while (view().phase === 'play') {
      var b = view().board;
      var open = b.blocks.filter(function (k) { return !Dopa.board.tap(b, k.id).blocked; })[0];
      need(open, 'タップで出せるものがない');
      tapBlock(open.id);
    }
  }
  moving('通し：ドパモードの10面を、タップだけで始めから結果まで', 'clear', 'dopa', async function (ctx) {
    ui.motionOverride = 'normal';
    var kanji = [];
    var out = await wholeRun('dopa', function () {
      tapOut();
      if (noKanji(ctx, 'dopa') !== true) kanji.push(noKanji(ctx, 'dopa'));
    });
    need(!kanji.length && noKanji(ctx, 'dopa') === true, '漢字がある');
    return out;
  });

  moving('評価の札：動きを減らす設定では、数え上げず短く、揺れもしずくもない', 'clear', 'plain', async function () {
    ui.motionOverride = 'reduce';
    for (var i = 0; i < 2; i++) {
      lastOne(i ? 'normal' : 'dopa', 'best');
      need(await until(function () { return $('.card'); }, 2000), '札が出ない');
      var start = performance.now();
      need(!$('.card').dopaAnim, '札がはねた');
      need(await until(function () { return $('.card.open'); }, 1000), '出そろわない');
      need(performance.now() - start < 500, '長い');
      need(!$('.stage').dopaAnim && !$('.bit') && !$('.fx').childNodes.length && !$('.sky.turning') && !$('[data-show]') && !$('.card [data-score]').dopaAnim, '揺れか、はじけがある');
      need(!wrongCard(), wrongCard());
      need(await until(function () { return view().stage === 2; }, 2500), '進まない');
    }
  });

  // ---- T-110：ドパモードの操作 ----
  moving('ドパモード：タップで、押した1個だけが走って出る。道がなければ、その1個だけが揺れて、じゃまなブロックが光る', 'play', 'dopa', async function () {
    // 黄0 は黄1・黄2 とくっついている。黄1 は黄0 がじゃま（同じ色）、青3 は黄2 がじゃま
    var exits = [{ color: 'yellow', side: 'left', at: 0, len: 2 }, { color: 'blue', side: 'top', at: 3, len: 2 }];
    var list = [['yellow', 1, 0, 2, 1], ['yellow', 3, 0, 1, 1], ['yellow', 4, 0, 1, 2], ['blue', 4, 2, 1, 1], ['yellow', 0, 1, 4, 1], ['blue', 0, 5, 1, 1]];
    for (var i = 0; i < 2; i++) {
      ui.motionOverride = i ? 'reduce' : 'normal';
      startWith('dopa', 5, 6, exits, list);
      await sleep(ui.timing().enter * 3);
      var cases = [1, 3];
      for (var k = 0; k < 2; k++) {
        var id = cases[k];
        var rest = JSON.stringify(view().board);
        var want = Dopa.board.tap(view().board, id).blockers.slice().sort().join();
        need(want, 'ブロック' + id + ' に道がある');
        var plain = getComputedStyle($('[data-block="' + id + '"]')).boxShadow;
        tapBlock(id);
        need(JSON.stringify(view().board) === rest, '道がないのに盤が変わった');
        var ids = $all('[data-blocker]').map(function (n) { return Number(n.getAttribute('data-block')); }).sort().join();
        need(ids === want, '光ったのは ' + ids + '（' + want + ' のはず）');
        need($all('.pressed').length === 1 && $('[data-block="' + id + '"].pressed'), '押した1個だけに、ふちが付いていない');
        need(getComputedStyle($('[data-block="' + id + '"]')).boxShadow !== plain, 'ふちが見えない');
        var shaking = $all('[data-block]').filter(function (n) { return n.dopaAnim && n.dopaAnim.playState === 'running'; }).map(function (n) { return n.getAttribute('data-block'); }).join();
        need(shaking === (i ? '' : String(id)), '揺れているのは ' + shaking);
        await sleep(ui.timing().wiggle + 30); // 揺れが終わってから次を押す（どれが揺れたかを見るため）
      }
      var stay = others(0);
      tapBlock(0);
      need(!blockOf(0) && others(0) === stay, '押した1個だけが出ていない');
      need(!$('[data-blocker]') && !$('.pressed'), '次の操作をしても光ったまま');
      need(view().streak.now === 1, 'れんぞくが増えない');
      need(await until(function () { return !ui.play.ghosts(); }, 1000), '出たブロックが残っている');
      need(others(0) === stay, 'あとから、ほかのブロックが動いた');
      dragTo(5, { x: 2, y: 4 }, 4);
      need(blockOf(5).x === 2 && blockOf(5).y === 4, '引いても動かない');
      await sleep(ui.timing().settle + 30);
      var bad = mismatch() || floating();
      need(!bad, bad);
    }
  });

  moving('ドパモード：連打しても取りこぼさず、結果まで着く', 'play', 'dopa', async function () {
    ui.motionOverride = 'reduce';
    begin('dopa');
    var stages = view().stages;
    for (var stage = 1; stage <= stages; stage++) {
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
      await skipCard();
    }
    need(ui.app.screen === 'result', '結果に着かない');
  });

  moving('アイテム（ドパモード）：持ったままで続けて使える', 'play', 'dopa', async function () {
    ui.motionOverride = 'normal';
    begin('dopa');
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
      begin('dopa');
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

  // ---- T-111：演出と音 ----
  ui.registerSelfTest('演出：出るのは0.3秒以内。動きを減らす設定では、揺れとはじけがなく、もっと短い', function () {
    var keep = ui.motionOverride;
    ui.motionOverride = 'normal';
    var a = ui.timing();
    ui.motionOverride = 'reduce';
    var b = ui.timing();
    ui.motionOverride = keep;
    if (a.outMax > 300 || a.runMax > 300) return '長い: ' + a.outMax + '・' + a.runMax;
    if (a.lastOut <= a.outMax) return '最後の1個がゆっくりでない';
    if (b.outMax >= a.outMax || b.runMax >= a.runMax || b.lastOut >= a.lastOut) return '減らす設定で短くならない';
    return !(b.shake || b.shakePx || b.wiggle || b.cheer || b.tick || b.bits || b.splash || b.label || b.orb || b.wake || b.show || b.sky) || '減らす設定で、揺れかはじけがある';
  }, { screen: 'play' });

  ui.registerSelfTest('音：れんぞくの1〜8個めはドレミファソラシド。9個めからは、かけ声。その先も高すぎない', function () {
    var hz = ui.sound.streakHz;
    var half = [0, 2, 4, 5, 7, 9, 11, 12]; // ドからの半音の数
    for (var n = 1; n <= 8; n++) {
      var off = 12 * Math.log2(hz(n) / hz(1)) - half[n - 1];
      if (Math.abs(off) > 0.05) return n + '個めが、音階から半音の ' + off.toFixed(2) + '個分ずれている';
      if (ui.callOf(n)) return n + '個めで、もうかけ声が出る';
    }
    for (n = 9; n <= 60; n++) if (hz(n) < hz(8) * 0.99 || hz(n) > 2000) return n + '個めが ' + Math.round(hz(n)) + 'Hz';
    var looks = [9, 10, 11, 12, 45].map(function (k) { return ui.callOf(k).look; }).join();
    if (looks !== 'heart,firework,rainbow,rainbow,rainbow') return 'かけ声の順が違う: ' + looks;
    for (n = 10; n <= 60; n++) if (ui.callOf(n).text === ui.callOf(n - 1).text) return n + '個めで、同じ言葉が続く';
    return true;
  }, { screen: 'play' });

  // 6×8 の盤（いちばん大きい）で、上の出口へ続けて6個出してから、置き直して途切れさせる
  async function watchStreak(motion) {
    ui.motionOverride = motion;
    var list = [];
    for (var i = 0; i < 6; i++) list.push(['red', i % 3, Math.floor(i / 3) + 1, 1, 1]);
    list.push(['red', 5, 7, 1, 1], ['red', 3, 7, 1, 1]);
    startWith('normal', 6, 8, [{ color: 'red', side: 'top', at: 0, len: 3 }], list);
    await sleep(ui.timing().enter * 3);
    var same = function (a, b) { return ['left', 'top', 'width', 'height'].every(function (k) { return Math.abs(a[k] - b[k]) < 0.5; }); };
    var still = $('[data-board]').getBoundingClientRect();
    var log = { pops: [], big: 0, shook: false, swell: 0, still: true, cell: cellPx() };
    ui.sound.spy = function (name, o) {
      if (name === 'pop') log.pops.push(o.n);
      if (name === 'big') log.big++;
    };
    for (i = 0; i < 6; i++) {
      pushOut(i, { x: i % 3, y: 0 }, 3, i + 1);
      var n = i + 1;
      var box = $('[data-streak]');
      need(n < 2 ? !box : box && box.textContent === n + 'れんぞく' && box.getAttribute('data-streak') === String(n), n + '個めの数字が違う');
      need(!box || box.classList.contains('big') === (n % Dopa.config.rules.bigEvery === 0), n + '個めの大きさが違う');
      var end = performance.now() + (n === 5 ? 700 : 60);
      var rest = box && parseFloat(getComputedStyle(box).height); // 変形の入らない、丸めていない高さ
      while (performance.now() < end) {
        if (box) {
          var r = box.getBoundingClientRect();
          var b = $('[data-board]').getBoundingClientRect();
          need(r.bottom <= b.top + 0.5, n + '個めの数字が、盤に ' + (r.bottom - b.top).toFixed(1) + 'px 重なった');
          need(r.left >= 0 && r.right <= window.innerWidth, '数字が画面からはみ出した');
          log.swell = Math.max(log.swell, r.height / rest);
        }
        if ($('.stage').dopaAnim && $('.stage').dopaAnim.playState === 'running') log.shook = true;
        await sleep(8);
      }
    }
    log.still = same($('[data-board]').getBoundingClientRect(), still);
    dragTo(6, { x: 5, y: 5 }, 3);
    need(!$('[data-streak]'), '途切れても、数字が残っている');
    need(!/しっぱい|失敗|ミス/.test($('#app').textContent), '責める言葉');
    need(await until(function () { return !$('.streak'); }, ui.timing().fade + 400), '数字が消えない');
    log.still = log.still && same($('[data-board]').getBoundingClientRect(), still);
    pushOut(7, { x: 2, y: 0 }, 5, 1);
    need(log.pops[6] === 1, '途切れたあと、音が始めに戻らない');
    return log;
  }

  moving('演出：「○ れんぞく」が盤に重ならず、盤が動かない。5で大きくはじけて揺れ、途切れたら薄れる', 'play', null, async function () {
    var log = await watchStreak('normal');
    need(log.pops.join() === '1,2,3,4,5,6,1', '音の段が違う: ' + log.pops.join());
    need(log.big === 1 && log.shook, '5で、祝う音か揺れがない');
    need(log.swell > 1.3, '大きくはじけない');
    need(log.still, '数字が出たり消えたりして、盤が動いた');
    need(window.innerWidth < 320 || window.innerHeight < 560 || log.cell >= 44, '1マス ' + log.cell + 'px');
    return { ok: true, detail: '6×8 で1マス ' + log.cell + 'px、最大 ' + log.swell.toFixed(2) + '倍' };
  });

  // 上の出口へ続けて12個出す。9個めから、かけ声の字・音・うしろの光が、数のとおりに出る
  async function watchCalls(motion, look) {
    ui.motionOverride = motion;
    var list = [];
    for (var i = 0; i < 12; i++) list.push(['red', i % 3, Math.floor(i / 3), 1, 1]);
    list.push(['red', 5, 7, 1, 1]);
    startWith('normal', 6, 8, [{ color: 'red', side: 'top', at: 0, len: 3 }], list);
    await sleep(ui.timing().enter * 3);
    var calls = [];
    ui.sound.spy = function (name, o) { if (name === 'call') calls.push(o.look + o.n); };
    var want = [];
    for (i = 0; i < 12; i++) {
      pushOut(i, { x: i % 3, y: 0 }, 2, 1);
      var call = ui.callOf(i + 1);
      if (call) want.push(call.look + (i + 1));
      need(($('.play').getAttribute('data-call') || '') === (call ? call.look : ''), (i + 1) + '個めの、うしろの光が違う');
      var all = $all('.shout');
      need(call ? all.length === 1 && all[0].textContent === call.text : !all.length, (i + 1) + '個めの、かけ声の字が違う');
      await sleep(70);
      if (call) look($('.shout'), i + 1);
    }
    need(calls.join() === want.join(), 'かけ声の音が違う: ' + calls.join());
    dragTo(12, { x: 5, y: 5 }, 3);
    need(!$('.play').getAttribute('data-call'), '途切れても、うしろが光っている');
    need(await until(function () { return !$('.shout'); }, 1600), 'かけ声が消えない');
  }

  moving('演出：かけ声は、9個めから1個ごとに言葉が変わる。山では大きな字が出て、いつもの場所の字は盤に重ならず、次をすぐつかめる', 'play', 'call', async function () {
    await watchCalls('normal', function (box, n) {
      // 9〜11個めの山は、画面の幅の8割以上の字が、透けて盤に重なる
      var call = ui.callOf(n);
      var yell = $('.yell');
      need($('[data-show]') && $('[data-show]').getAttribute('data-show') === call.look && $('.spark'), n + '個めに、画面全体の演出がない');
      need(!call.rank || (yell && yell.textContent === call.text), n + '個めの、大きな字がない');
      need(getComputedStyle(box).pointerEvents === 'none' && getComputedStyle($('.fx')).pointerEvents === 'none', '演出が指をさえぎる');
      need($('.fx .drop') && $('.fx .label'), 'しずくか、浮かぶ数がない');
      // 字と数字の動きを、同じ時刻から少しずつ進めて、見えている字を始めから終わりまで全部見る。
      // 時計で待って測ると、重いときに動きの別の所を見てしまう（H-035）
      var letters = Array.prototype.slice.call(box.childNodes);
      var streak = $('[data-streak]');
      var anims = letters.map(function (s) { return s.dopaAnim; }).concat(streak.dopaAnim || []);
      need(anims.length >= letters.length && anims.every(Boolean), n + '個めの字が動かない');
      var before = anims.map(function (a) { return a.currentTime; });
      var top = $('[data-board]').getBoundingClientRect().top;
      var bar = $('.head').getBoundingClientRect();
      var last = letters[letters.length - 1].dopaAnim.effect.getComputedTiming();
      var seen = letters.map(function () { return 0; });
      for (var ms = 0; ms <= last.endTime; ms += 10) {
        anims.forEach(function (a) { a.currentTime = ms; });
        var num = $('[data-streak] b').getBoundingClientRect();
        var right = streak.getBoundingClientRect().right;
        letters.forEach(function (s, i) {
          var ink = Number(getComputedStyle(s).opacity);
          if (!ink) return; // まだ出ていない・もう消えた
          var r = s.getBoundingClientRect();
          var at = n + '個めの字（' + ms + 'ms）が、';
          need(r.bottom <= top + 6, at + '盤に ' + (r.bottom - top).toFixed(1) + 'px 重なった');
          need(r.left >= -6 && r.right <= window.innerWidth + 6, at + '画面からはみ出した');
          if ($('.shout-side')) need(r.left >= right, at + '数字に重なった'); // 低い画面：数字の右
          else need(r.bottom <= num.top + num.height * 0.3, at + '数字に重なった');
          var step = s.dopaAnim.effect.getComputedTiming().progress;
          if (step < 0.4 || step > 0.8) return;
          seen[i]++;
          need(!crosses(r, bar), at + '上の帯に重なった'); // 止まって見えているあいだ、残り手数と「＋1」を隠さない
        });
      }
      need(seen.every(function (k) { return k > 5; }), n + '個めの字が、見えている長さが短い');
      anims.forEach(function (a, i) { a.currentTime = before[i]; });
    });
  });

  // ---- T-209：画面全体の演出 ----
  // 上の出口へ、タップで次々に出せる盤（ドパモード。れんぞく8から）
  function manyReds(count, from) {
    var list = [];
    for (var i = 0; i <= count; i++) list.push(['red', i % 6, Math.floor(i / 6), 1, 1]);
    startWith('dopa', 6, Math.ceil((count + 1) / 6), [{ color: 'red', side: 'top', at: 0, len: 6 }], list);
    var s = Object.assign({}, ui.app.state, { streak: { now: from, best: from } });
    ui.play.leave();
    $('#app').textContent = '';
    ui.play.enter($('#app'), s, { still: false });
  }

  ui.registerSelfTest('演出：見本 call・call-big は、字が画面の幅いっぱいで盤が透け、粒が上下左右の端まである', function (ctx) {
    var preset = ctx.params.preset;
    if (preset !== 'call' && preset !== 'call-big') return !$('[data-show]') || '演出の層が出ている';
    var call = ui.callOf(view().streak.now);
    if (view().streak.now !== (preset === 'call' ? 11 : 15) || !$('.shout')) return 'れんぞくの数が違う';
    var app = $('#app').getBoundingClientRect();
    var box = $('.yell');
    var lines = Array.prototype.map.call(box.childNodes, function (n) { return n.getBoundingClientRect(); });
    var wide = Math.max.apply(null, lines.map(function (r) { return r.width; }));
    if (box.textContent !== call.text || wide < app.width * 0.8 || wide > app.width) return '字の幅 ' + Math.round(wide);
    if (Number(getComputedStyle(box).opacity) > 0.6 || Number(getComputedStyle($('.flash')).opacity) > 0.35) return '字か光が濃い';
    if (getComputedStyle($('[data-show]')).pointerEvents !== 'none' || getComputedStyle($('.spark')).pointerEvents !== 'none') return '指をさえぎる';
    var c = $all('.spark').map(function (n) { var r = n.getBoundingClientRect(); return { x: (r.left + r.width / 2 - app.left) / app.width, y: (r.top + r.height / 2 - app.top) / app.height }; });
    var ends = [c.some(function (p) { return p.x < 0.12; }), c.some(function (p) { return p.x > 0.88; }), c.some(function (p) { return p.y < 0.1; }), c.some(function (p) { return p.y > 0.9; })];
    if (ends.indexOf(false) >= 0) return '端まで届いていない: ' + ends.join();
    return c.length <= ui.timing(true).show.most || '粒が多い: ' + c.length;
  }, { screen: 'play' });

  moving('演出：続けて60個出しても、全部通り、粒と層がたまらない。光は1秒に2回まで、大きな字は1回0.4秒・濃さ0.6まで', 'play', 'call-big', async function () {
    ui.motionOverride = 'normal';
    var S = ui.timing().show;
    manyReds(60, 8);
    await sleep(ui.timing().enter * 3);
    var most = 0;
    var ink = 0;
    var dark = 0;
    var flashes = [];
    var known = [];
    var words = [];
    var looking = true;
    var watch = function () {
      if (!looking) return;
      most = Math.max(most, $all('.spark').length);
      $all('.flash').forEach(function (n) {
        dark = Math.max(dark, Number(getComputedStyle(n).opacity));
        if (known.indexOf(n) < 0) { known.push(n); flashes.push(performance.now()); }
      });
      $all('.yell').forEach(function (n, i) {
        if (i) words.push({ long: 1e9 }); // 2つ重なっている
        ink = Math.max(ink, Number(getComputedStyle(n).opacity));
        var w = words.filter(function (k) { return k.node === n; })[0];
        if (!w) words.push(w = { node: n, from: performance.now() });
        w.long = performance.now() - w.from;
      });
      requestAnimationFrame(watch);
    };
    watch();
    for (var i = 0; i < 60; i++) {
      tapBlock(i, 1);
      need(view().streak.now === 9 + i, (i + 1) + '個めが、演出の途中で出せない');
      need($all('.shout').length <= 1, '字が重なった');
      await sleep(i ? 90 : 700); // 1個めは、大きな字が消えるまで見る
    }
    need(await until(function () { return !$('[data-show]') && !$('.shout') && !$('.fx').childNodes.length; }, 4000), '演出が残っている');
    looking = false;
    need(most > 40 && most <= S.most, '粒が ' + most + ' 個');
    need(dark <= 0.35 && ink <= 0.6, '光 ' + dark + '、字 ' + ink);
    var close = flashes.filter(function (t) { return flashes.filter(function (k) { return k >= t && k < t + 980; }).length > 2; });
    need(flashes.length >= 5 && !close.length, '光の回数 ' + flashes.length);
    var long = Math.max.apply(null, words.map(function (w) { return w.long; }));
    need(words.length >= 11 && long > 250 && long <= 440, '大きな字が ' + Math.round(long) + 'ms');
    return { ok: true, detail: '粒は最大 ' + most + '、光 ' + flashes.length + '回、大きな字 ' + words.length + '回（最長 ' + Math.round(long) + 'ms）' };
  });

  moving('演出：もどす・次の面・ステージ・画面の移動で、すぐ消える', 'play', 'call-big', async function () {
    ui.motionOverride = 'normal';
    var ways = [
      function () { click('[data-go="map"]'); return ui.app.screen === 'map'; },
      function () { ui.show('title'); return ui.app.screen === 'title'; },
    ];
    for (var i = 0; i < 2; i++) {
      manyReds(6, 9);
      tapBlock(0);
      need(await until(function () { return $('.yell'); }, 400), '節目の字がない');
      need($('[data-show]') && $('.yell') && $('.spark'), '節目の演出がない');
      need(ways[i]() && !$('[data-show]') && !$('.shout'), '画面を移っても残っている');
      await sleep(400);
      need(!$('[data-show]') && !$('.spark'), '移ったあとに出た');
    }
    begin('normal', { stage: 3 });
    solve('n006', 12);
    need(view().streak.now === 9 && $('[data-show]') && $('.yell'), '9個めの演出がない');
    click('[data-undo]');
    need(!$('[data-show]') && !$('.shout') && view().streak.now === 8, 'もどしても残っている');
    // 節目は、花火があとから順に開く。もどしたあとに、続きが開かない
    for (var k = 0; k < 2; k++) {
      begin('normal', { stage: 3 });
      solve('n006', [13, 18][k]);
      need(view().streak.now === [10, 15][k] && $('[data-show]') && $('.spark'), [10, 15][k] + '個めの演出がない');
      await sleep(120);
      click('[data-undo]');
      need(view().streak.now === [9, 14][k], 'もどせない');
      var end = performance.now() + ui.timing().show.rise + ui.timing().show.rocket * 6 + 200;
      while (performance.now() < end) {
        need(!$('[data-show]') && !$('.spark'), [10, 15][k] + '個めをもどしたあとに、花火が開いた');
        await sleep(20);
      }
    }
    lastOne('normal', 'best', {});
    need(await until(function () { return $('.card'); }, 2000), '札が出ない');
    need($('[data-show="best"] .yell') && $('[data-show] .bow'), '「さいこー！」の演出がない');
    tapCell(1, 1);
    need($('.card.open') && !$('.yell') && getComputedStyle($('.card')).opacity === '1' && !wrongCard(), '早く押したとき、札がすぐ見えない');
    need(await until(function () { return view().stage === 2 || !tapCell(1, 1) && view().stage === 2; }, 1500), '進まない');
    need(!$('[data-show]') && !mismatch(), '次の面に残っている');
    await sleep(1200);
    need(!$('[data-show]'), '次の面で、前の演出の続きが動いた');
  });

  moving('演出：動きを減らす設定でも、かけ声の字は出る。しずくも花火も出ない', 'play', 'call', async function () {
    await watchCalls('reduce', function () {
      need(!$('.fx').childNodes.length && !$('.sky.turning') && !$('[data-show]'), '動く飾りが出た');
    });
  });

  moving('音：ブロックを動かすと、通ったマスの数だけ段が進む', 'play', 'call', async function () {
    startWith('normal', 5, 6, [{ color: 'red', side: 'left', at: 0, len: 2 }], [['red', 1, 5, 1, 1], ['red', 4, 5, 1, 1]]);
    await sleep(ui.timing().enter * 3);
    var log = [];
    ui.sound.spy = function (name, o) { log.push(name + (name === 'slide' ? o.step + ':' + o.cells : '')); };
    dragTo(0, { x: 1, y: 1 }, 40);
    need(log.join() === 'grab,slide1:1,slide2:1,slide3:1,slide4:1,land', '音の並びが違う: ' + log.join());
    log.length = 0;
    dragTo(0, { x: 4, y: 1 }, 1);
    need(log.join() === 'grab,slide3:3,land', '一気に動かしたときの音が違う: ' + log.join());
  });

  moving('演出：動きを減らす設定では、数字は出て、揺れもはじけもない', 'play', null, async function () {
    var log = await watchStreak('reduce');
    need(!log.shook, '揺れた');
    need(log.swell < 1.01, 'はじけた: ' + log.swell.toFixed(3) + '倍');
    need(log.still, '盤が動いた');
  });

  moving('面の最後の1個は、出ても壊れても、一瞬ゆっくり', 'play', null, async function () {
    ui.motionOverride = 'normal';
    var T = ui.timing();
    for (var i = 0; i < 2; i++) {
      startWith('normal', 5, 6, [{ color: 'red', side: 'top', at: 0, len: 2 }], [['red', 0, 0, 1, 1]]);
      var start = performance.now();
      if (i) { press('hammer'); tapBlock(0); } else pushOut(0, { x: 0, y: 0 }, 3, 1);
      need(view().phase === 'clear', '面が終わらない');
      need(await until(function () { return !ui.play.ghosts(); }, 2000), '残っている');
      var ms = performance.now() - start;
      need(ms > (i ? T.fuse.hammer + T.lastBreak : T.lastOut) * 0.9 && ms > T.outMax * 1.5, 'ゆっくりでない: ' + Math.round(ms) + 'ms');
    }
  });

  moving('音：アイテムは、ためてから破裂する。切ったら鳴らない', 'play', null, async function () {
    ui.motionOverride = 'normal';
    begin('normal', FULL);
    var log = [];
    ui.sound.spy = function (name) { log.push({ name: name, at: performance.now() }); };
    press('bomb');
    var hits = Dopa.board.targets(view().board, 'bomb', { x: 2, y: 3 });
    var rest = JSON.stringify(view().board.blocks.filter(function (b) { return hits.indexOf(b.id) < 0; }));
    tapCell(2.5, 3.5);
    need(JSON.stringify(view().board.blocks) === rest, '壊れたもののほかが変わった');
    need(await until(function () { return !ui.play.ghosts(); }), '壊れたブロックが残っている');
    need(JSON.stringify(view().board.blocks) === rest && !mismatch(), 'あとから、ほかのブロックが動いた');
    var a = log.filter(function (x) { return x.name === 'charge'; })[0];
    var b = log.filter(function (x) { return x.name === 'bomb'; })[0];
    need(a && b && b.at - a.at > ui.timing().fuse.bomb * 0.8, 'ためがない');
    need($('.fx .bit'), '破片が飛ばない');
    ui.sound.toggle();
    try {
      log.length = 0;
      press('hammer');
      tapBlock(view().board.blocks[0].id);
      await sleep(300);
      need(!log.length, '切っても鳴った: ' + log.map(function (x) { return x.name; }).join());
    } finally {
      ui.sound.toggle();
    }
  });

  // ---- タイトル ----
  moving('タイトル：2つのボタンから、それぞれのモードの一覧へ行き、主ボタンですぐ始まる。ボタンの連打では始まらない', 'title', null, async function (ctx) {
    need(ctx.root.textContent.indexOf('準備中') < 0, '「準備中」が残っている');
    for (var i = 0; i < 2; i++) {
      var mode = ['dopa', 'normal'][i];
      ui.reopen(); // 続きのないタイトル（続きがあるときは selftest-save.js）
      var b = $('button[data-mode="' + mode + '"]');
      need(b.textContent.indexOf(Dopa.config.runs[mode].label) === 0, mode + ' の名前が違う');
      b.click();
      need($('#app').getAttribute('data-screen') === 'map' && $('[data-map="' + mode + '"]'), mode + ' の一覧へ行けない');
      // 連打の2回めは、主ボタンにも、面にも届かない
      click('.map [data-primary]');
      click('.map [data-stage="1"]');
      need(ui.app.screen === 'map', mode + '：連打で、一覧を飛ばして始まった');
      await sleep(ui.timing().guard + 30);
      click('.map [data-primary]');
      need($('#app').getAttribute('data-screen') === 'play' && view().mode === mode && view().stage === 1, mode + ' に入れない');
    }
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
  function comma(n) { return n.toLocaleString('en-US'); }
  // 印が隠している字（なければ ''）。字の高さは、行の真ん中から字の大きさの半分ずつとみる
  function covers(mark) {
    var m = mark.getBoundingClientRect();
    var walk = document.createTreeWalker($('.result'), NodeFilter.SHOW_TEXT);
    for (var t = walk.nextNode(); t; t = walk.nextNode()) {
      if (mark.contains(t)) continue;
      var range = document.createRange();
      range.selectNodeContents(t);
      var q = range.getBoundingClientRect();
      var half = parseFloat(getComputedStyle(t.parentNode).fontSize) / 2;
      var mid = (q.top + q.bottom) / 2;
      if (q.right > m.left + 1 && q.left < m.right - 1 && mid + half > m.top + 1 && mid - half < m.bottom - 1) return t.data;
    }
    return '';
  }
  // 結果の画面が view.result と、残した数（一覧と同じ Dopa.progress.map）のとおりか。おかしいところの文字列（なければ ''）
  function wrongResult() {
    var v = Dopa.engine.view(ui.app.state);
    var r = v.result;
    var bad = [];
    if ($('[data-tally], .result .wait')) return 'まだ数え上げている';
    var box = $('[data-island-result="' + v.island + '"]');
    if (!box) return '「ステージの スコア」がない';
    var list = Dopa.progress.map(ui.saved.data.progress, v.mode).islands[v.island - 1];
    var score = $('.sum [data-score]');
    if (score.getAttribute('data-score') !== String(list.score) || score.textContent !== comma(list.score) || $('.sum-label').textContent.indexOf('ステージの スコア') !== 0) bad.push('合計');
    var size = parseFloat(getComputedStyle(score).fontSize);
    if ($all('.result *').some(function (n) { return n !== score && parseFloat(getComputedStyle(n).fontSize) >= size; })) bad.push('合計がいちばん大きい字でない');
    if (r.shards ? !$('.result-shards') || $('.result-shards b').textContent !== comma(r.shards) : $('.result-shards')) bad.push('かけら');
    if ($('.result-streak b').textContent !== String(r.bestStreak)) bad.push('最高のれんぞく');
    // 10面分。この回で遊んでいない面も、残っている最高の★とスコア。まだの面は番号だけ
    var cells = $all('[data-result-stage]');
    if (cells.length !== list.stages.length) bad.push('面の数');
    cells.forEach(function (n, i) {
      var s = list.stages[i];
      var want = [i + 1, s.crown ? 4 : s.stars, s.score].join();
      if (['data-result-stage', 'data-stars', 'data-score'].map(function (k) { return n.getAttribute(k); }).join() !== want) bad.push(i + 1 + '面めの数');
      if (n.textContent !== String(i + 1) + (s.stars ? comma(s.score) : '') || n.querySelectorAll('.m-stars .on').length !== s.stars || Boolean(n.querySelector('.m-stars')) !== s.stars > 0) bad.push(i + 1 + '面めの見た目「' + n.textContent + '」★' + n.querySelectorAll('.m-stars .on').length);
      var top = function (x) { return x.getBoundingClientRect().top; };
      if (Math.abs(top(n) - top(cells[i - (i % 5)])) > 1) bad.push('5つずつでない');
      if (s.stars && n.querySelector('.m-stars').getBoundingClientRect().bottom > top(n.querySelector('.r-score')) + 1) bad.push('★とスコアが重なる');
      if (n.hasAttribute('data-up') !== Boolean(n.querySelector('.up'))) bad.push('上がった印');
    });
    if ($('.r-island button')) bad.push('面の並びが押せる');
    if ($('.r-name').textContent !== v.islandLabel || box.hasAttribute('data-gold') !== list.gold || Boolean($('.r-name [data-gold-star]')) !== list.gold) bad.push('名前か、金の★');
    if (box.hasAttribute('data-cleared') !== r.cleared || Boolean($('h1.until')) === r.cleared) bad.push('クリアしたかどうか');
    if (!r.cleared && $('[data-up], [data-beat="island"]')) bad.push('失敗したのに、印がある');
    if (!r.cleared && $all('.beat').length > 1) bad.push('「きろく こうしん！」が2か所にある');
    $all('.beat').forEach(function (n) { if (covers(n)) bad.push('「きろく こうしん！」が「' + covers(n) + '」の字を隠す'); });
    // 失敗（通常）：主ボタンが、始め直す面のとおりの言葉。クリア：主ボタンが「ステージへ」だけ
    var words = $all('.actions button').map(function (n) { return n.getAttribute('data-go') + (n.hasAttribute('data-primary') ? '*' : '') + n.textContent; }).join();
    var want = !r.cleared && v.mode === 'normal' ? 'mapステージへ,again*' + (r.stage > 5 ? 'セーブポイントから' : 'はじめから') : 'map*ステージへ';
    if (words !== want) bad.push('ボタンが ' + words);
    if (/しっぱい|失敗|ミス|ざんねん|残念|負け|まけ|＋0/.test($('#app').textContent)) bad.push('責める言葉か「＋0」');
    if (/しま|ちず/.test($('#app').textContent)) bad.push('使わない言葉');
    if (/手/.test($('#app').textContent)) bad.push('手数がある');
    return bad.concat(ui.fitProblems($('#app')), ui.nowrapProblems($('#app'))).join(' / ');
  }
  // 印のある面の番号と、ステージの新記録の印
  function marks() { return $all('[data-up]').map(function (n) { return n.getAttribute('data-result-stage'); }).concat($('[data-beat="island"]') ? ['新記録'] : []).join(); }
  ui.registerSelfTest('結果：10面の★とスコア・合計・印が、残した数のとおり。ドパモードは漢字も手数もない', function (ctx) {
    var v = Dopa.engine.view(ui.app.state);
    var preset = ctx.params.preset;
    var stopped = /^miss/.test(preset);
    if (v.phase !== 'result' || v.result.cleared === stopped) return '終わり方が違う';
    if (stopped) {
      if ($('h1').textContent.indexOf(String(v.result.stage)) !== 0 || $('.result-word b').textContent !== String(v.result.blocksLeft) || $('h1').textContent.indexOf('クリア') >= 0) return 'どこまで行ったか、残りの数が違う';
      if (v.result.stage !== (preset === 'miss' ? 8 : 3) || v.result.reason === 'giveUp') return '失敗した面が違う: ' + v.result.stage + v.result.reason;
      if ($all('.beat').map(function (n) { return n.getAttribute('data-beat'); }).join() !== (preset === 'miss' ? 'bestStage' : 'bestStreak') || ui.saved.last.beats.indexOf('bestStreak') < 0) return '「きろく こうしん！」が1か所でない';
    }
    if (marks() !== (preset === 'up' ? '3,6,8,新記録' : '')) return '印が ' + marks();
    if (preset === 'gold' && (!$('[data-gold]') || v.result.bestStreak < 100 || Number($('.sum [data-score]').getAttribute('data-score')) < 10000)) return '金の★・3桁のれんぞく・5けたの合計でない';
    if (preset === 'clear' && $('.beat')) return 'はじめてのクリアに印がある';
    var bad = wrongResult();
    if (bad) return bad;
    return v.mode === 'dopa' ? noKanji(ctx, 'dopa') : true;
  }, { screen: 'result' });

  // ---- 「ステージの スコア」の数え上げと、印 ----
  // 10面めまで済んだ回が着いた形で、結果を開く（動きあり）
  function openTally() {
    ui.motionOverride = 'normal';
    ui.app.still = false;
    ui.show('result');
    return performance.now();
  }
  moving('「ステージの スコア」：1面めから順に数え上がり、合計が大きく出て、そのあと模型が伸びる。3秒以内で、音も振動も足さない', 'result', 'up', async function () {
    var sounds = [];
    var t = openTally();
    var text = ui.saved.last && JSON.stringify(ui.saved.data);
    ui.sound.spy = function (name) { sounds.push(name); };
    var last = ui.saved.last.island;
    need($all('.r-stage.wait').length === 10 && !$('.r-stage .up:not(.wait .up)') && getComputedStyle($('.sum')).opacity === '0' && getComputedStyle($('.growth')).opacity === '0', '始めから出ている');
    var top = $('.sum').offsetTop;
    var seen = [];
    var up = 0;
    var rising = false;
    while ($('[data-tally]')) {
      var on = $all('.r-stage').map(function (n) { return n.classList.contains('wait') ? 0 : 1; }).join('');
      need(/^1*0*$/.test(on), '順に出ない ' + on);
      var count = on.indexOf('0') < 0 ? 10 : on.indexOf('0');
      need(count >= up, '出た面が消えた');
      if (count > up) seen.push(up = count);
      if (up) { var n = Number($all('.r-score')[up - 1].textContent.replace(',', '')); if (n > 0 && n < last.stages[up - 1].score) rising = true; }
      if (!$('.sum.wait')) need(up === 10 && $all('.r-score').every(function (x, i) { return x.textContent === comma(last.stages[i].score); }), '合計が、面より先に出た');
      need($('.sum').offsetTop === top && !sounds.length && !$('[data-growing]'), '並びが動いたか、音か伸びが先に来た');
      need(performance.now() - t < 3200, '3秒で終わらない');
      await sleep(10);
    }
    var ms = performance.now() - t;
    need(ms < 3000 && ms > 1500 && rising && seen.length >= 8, Math.round(ms) + 'ms、出た順 ' + seen.join());
    need($('[data-growing]') && getComputedStyle($('.growth')).opacity === '1' && getComputedStyle($('.facts')).opacity === '1', '続けて模型が伸びない');
    need(!wrongResult() && marks() === '3,6,8,新記録' && JSON.stringify(ui.saved.data) === text, wrongResult() + marks());
    click('[data-primary]'); // 出そろったら、すぐ押せる
    need(ui.app.screen === 'map', '一覧へ行けない');
    // 描き直しても、動きを減らす設定でも、同じ数と印。すぐ出そろう
    ui.motionOverride = 'reduce';
    ui.show('result');
    need(!$('[data-tally]') && !wrongResult() && marks() === '3,6,8,新記録' && JSON.stringify(ui.saved.data) === text, '動きを減らす設定で、すぐ出そろわないか、描き直すと違う');
    return { ok: true, detail: Math.round(ms) + 'ms' };
  });

  moving('「ステージの スコア」：途中でどこを押しても、全部がすぐ出そろい、その押しでも連打でも次へ進まない', 'result', 'gold', async function () {
    var spots = ['[data-go="map"]', '.r-stage', '.r-name', '.result', '.growth', '.sum'];
    var T = ui.timing().tally || {};
    for (var i = 0; i < spots.length; i++) {
      var t = openTally();
      T = ui.timing().tally;
      click(spots[i]);
      need($('[data-tally]') && ui.app.screen === 'result', 'お祝いを送った連打で飛んだ');
      var stop = [400, 700, 1100, 1500, T.sum + 60, T.sum + T.pop - 80][i];
      while (performance.now() - t < stop) await sleep(5);
      need($('[data-tally]'), stop + 'ms で、もう終わっている');
      click(spots[i]);
      need(ui.app.screen === 'result' && !wrongResult() && !$('.r-island').getAnimations({ subtree: true }).length && $('[data-growing]'), spots[i] + '：すぐ出そろわない ' + wrongResult());
      click('[data-go="map"]');
      need(ui.app.screen === 'result', '続けて押した分で進んだ');
      await sleep(ui.timing().guard + 20);
      need(!wrongResult(), 'あとから変わった');
      click('[data-go="map"]');
      need(ui.app.screen === 'map', '出そろったのに進まない');
    }
    // 数え上げの途中で離れても、続きが動かない
    openTally();
    await sleep(500);
    var left = $('.result');
    ui.show('title');
    var html = left.innerHTML;
    await sleep(T.sum + T.pop - 300);
    need(ui.app.screen === 'title' && left.innerHTML === html, '離れたあとに動いた');
    return { ok: true, detail: spots.length + 'か所' };
  });

  // 印は、保存から組み立てて確かめる：前にクリアしたとき（shown）とくらべる
  moving('「ステージの スコア」の印：前のクリアより上がった面と新記録だけ。はじめて・同じ・失敗では付かない。開き直しても、2度足さない', 'result', 'dopa', function () {
    ui.motionOverride = 'reduce';
    var P = Dopa.progress;
    var tens = function (n) { return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0].map(function (x, i) { return n + i * 10; }); };
    var with3 = function (list, n) { var out = list.slice(); out[2] = n; return out; };
    var cases = [ // 名前、いまの最高、前のクリアの写し、クリアしたか、印
      ['はじめて', tens(500), [], true, ''],
      ['前と同じ', tens(500), tens(500), true, ''],
      ['3面めだけ上', with3(tens(500), 900), tens(500), true, '3,新記録'],
      ['先に失敗した回で上がった分も', tens(501), tens(500), true, '1,2,3,4,5,6,7,8,9,10,新記録'],
      ['失敗', tens(501), tens(500), false, ''],
    ];
    ['normal', 'dopa'].forEach(function (mode) {
      cases.forEach(function (c) {
        if (mode === 'dopa' && !c[3]) return;
        var table = function (list) { var t = {}; t[mode] = [list]; return t; };
        var data = Dopa.save.empty();
        data.progress.stars = P.cleanStars(table([3, 3, 3, 3, 3, 3, 3, 3, 3, 3]));
        data.progress.scores = P.cleanScores(table(c[1]));
        data.progress.shown = P.cleanScores(table(c[2]));
        var state = ui.app.createFixed(mode, { stage: c[3] ? 10 : 4, items: { hammer: 99 } });
        while (state.phase === 'play' && c[3]) {
          var b = state.board.blocks[0];
          state = Dopa.engine.apply(state, { type: 'item', item: 'hammer', x: b.x, y: b.y }).state;
        }
        state = Dopa.engine.apply(state, { type: c[3] ? 'next' : 'giveUp' }).state;
        ui.saved.data = data;
        data.runs[mode] = state;
        ui.app.changed(state);
        ui.app.still = false;
        ui.show('result');
        var name = mode + '・' + c[0] + '：';
        need(marks() === c[4] && !wrongResult(), name + '印が「' + marks() + '」' + wrongResult());
        var kept = JSON.stringify(data.progress);
        ui.show('result');
        ui.app.changed(state);
        ui.show('result');
        need(marks() === c[4] && JSON.stringify(ui.saved.data.progress) === kept, name + '描き直すと変わった');
        need(JSON.stringify(data.progress.shown[mode][0]) === JSON.stringify(c[3] ? c[1] : c[2]), name + '次にくらべる相手が違う');
      });
    });
    return { ok: true, detail: cases.length * 2 - 1 + '通り' };
  });

  ['clear', 'miss', 'miss-front', 'dopa'].forEach(function (preset) {
    moving('結果：「ステージへ」1回で、そのモードの一覧へ。失敗なら、主ボタン1回で同じ半分の始めの面が、同じ盤・始めのアイテムで始まる（' + preset + '）', 'result', preset, async function () {
      var v = Dopa.engine.view(ui.app.state);
      ui.app.still = false;
      ui.show('result');
      var again = function () { var n = $('[data-go="again"]'); if (n) n.click(); };
      click('[data-go="map"]');
      again();
      need(ui.app.screen === 'result', '着いたばかりの連打で進んだ');
      need(await until(function () { return !$('[data-tally]'); }, 3000), '数え上げが終わらない'); // 数え上げの途中の1回は、出そろうだけ（上の項目）
      await sleep(ui.timing().guard + 30);
      click('[data-go="map"]');
      need(ui.app.screen === 'map' && $('[data-map="' + v.mode + '"]') && !$('.map [data-resume]'), '一覧へ行けない');
      click('.map [data-primary]');
      need(ui.app.screen === 'map', '連打で、一覧を飛ばして始まった');
      if (v.result.cleared) return;
      ui.app.still = true;
      ui.show('result');
      again();
      var from = v.result.stage > 5 ? 6 : 1;
      need(ui.app.screen === 'play' && view().mode === 'normal' && view().stage === from, from + '面めから始まらない');
      need(JSON.stringify(view().board) === JSON.stringify(Dopa.engine.view(ui.app.createFixed('normal', { stage: from })).board), '同じ盤でない');
      var fresh = Dopa.engine.create({ seed: 1, mode: 'normal', island: 1, startItems: ui.saved.picks() });
      need(JSON.stringify(ui.app.state.items) === JSON.stringify(fresh.items) && used() === 0 && view().streak.now === 0 && view().score.run === 0, '始めの形でない');
    });
  });

  moving('途中の面から始めた回でも、お祝いのメダルと結果の並びが、消した面のとおり（通常の6面めから）', 'result', 'all', async function () {
    ui.motionOverride = 'reduce';
    ui.saved.data.progress = Dopa.save.empty().progress;
    // 前の回で、前半の5面を済ませてある
    ui.saved.data.progress.stars = Dopa.progress.cleanStars({ normal: [[1, 2, 3, 4, 1]], dopa: [] });
    ui.saved.data.progress.scores = Dopa.progress.cleanScores({ normal: [[510, 520, 530, 540, 550]], dopa: [] });
    begin('normal', { stage: 6, items: FULL.items });
    for (var stage = 6; stage <= 10; stage++) {
      var id = Dopa.boards.islands[0].normal[stage - 1];
      solve(id, ui.app.solution[id].length);
      if (stage < 10) await skipCard();
    }
    need(await until(function () { return $('.card'); }, 2000), '札が出ない');
    tapCell(1, 1);
    need(await until(function () { return ui.app.screen === 'finale'; }, 3000), 'お祝いが出ない');
    need($all('.fin-medal b').map(function (n) { return n.textContent; }).join() === '6,7,8,9,10', 'メダルの面');
    var total = Dopa.engine.view(ui.app.state).result.score + 2650; // お祝いの数も、10面分
    need(await until(function () { return $('.finale [data-score]').getAttribute('data-score') === String(total); }, 1500), 'お祝いのスコアが、ステージのスコアでない');
    await skipFinale();
    need(!wrongResult() && $all('.r-stage .m-stars').length === 10 && $('.sum [data-score]').getAttribute('data-score') === String(total), '結果の並び: ' + wrongResult());
  });

  moving('途中の面から始めた回でも、お祝いのメダルと結果の並びが、消した面のとおり（ドパモードの9面めから）', 'result', 'model', async function (ctx) {
    ui.motionOverride = 'reduce';
    ui.saved.data.progress = Dopa.save.empty().progress;
    begin('dopa', { stage: 9 });
    tapOut();
    await skipCard();
    tapOut();
    need(await until(function () { return $('.card'); }, 2000), '札が出ない');
    tapCell(1, 1);
    need(await until(function () { return ui.app.screen === 'finale'; }, 3000), 'お祝いが出ない');
    need($all('.fin-medal b').map(function (n) { return n.textContent; }).join() === '9,10', 'メダルの面');
    await skipFinale();
    var kanji = noKanji(ctx, 'dopa');
    need(!wrongResult() && $all('.r-stage .m-stars').length === 2 && kanji === true, '結果の並び: ' + wrongResult() + kanji);
  });

  // 保存の自己テスト（selftest-save.js）も使う道具
  // 一覧を、連打の守りが明けた形にする
  function settleMap() {
    ui.app.still = true;
    ui.show('map');
  }
  // タイトルから一覧へ行き、新しい回を1面めから始める（続きがあれば閉じる）。
  // 1面めの途中は、一覧からは始め直せない（D-075(1)）ので、始める関数をじかに呼ぶ
  function enter(mode) {
    click('[data-mode="' + mode + '"]');
    need($('[data-map="' + mode + '"]'), mode + ' の一覧へ行けない');
    settleMap();
    if (!$('.map [data-resume]')) click('.map [data-primary]');
    else if (ui.saved.data.runs[mode].stage === 1) ui.start(mode, { island: 1, stage: 1 });
    else { click('[data-stage="1"]'); if (mode === 'normal') click('[data-start="1"]'); }
    need(ui.app.screen === 'play', mode + ' が始まらない');
    settlePlay();
  }
  // 始めの連打の守り（アイテムともどす）が明けた形にする
  function settlePlay() { ui.show('play'); }
  ui.testKit = {
    enter: enter, settleMap: settleMap,
    $: $, sleep: sleep, until: until, need: need, view: view, point: point, fire: fire, middle: middle, blockOf: blockOf, tapBlock: tapBlock, solve: solve, tapOut: tapOut,
    press: press, click: click, giveUp: giveUp, settlePlay: settlePlay, wrongHead: wrongHead, startWith: startWith, tapCell: tapCell, skipCard: skipCard, wrongCard: wrongCard, wrongNumbers: wrongNumbers, wrongResult: wrongResult, noKanji: noKanji, begin: begin, mismatch: mismatch, floating: floating, overlap: overlap, pushOut: pushOut, cellPx: cellPx, moving: moving,
    $all: $all, look: look, crosses: crosses, skipFinale: skipFinale, lastOne: lastOne, dragTo: dragTo, putAside: putAside,
  };
})();
