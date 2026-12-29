// かべの自己テスト（docs/backlog.md T-508、docs/api.md 11.3・11.7節）。検査用の1枚 dist/index.test.html にだけ入る。
// かべの場所と数が view のとおりかは、kit.mismatch（selftest-play.js）が、どの見本でも見る。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.testKit;
  var $ = kit.$;
  var $all = kit.$all;
  var need = kit.need;
  var view = kit.view;
  var point = kit.point;
  var fire = kit.fire;
  var NOTE = 'かべは とおれないよ';

  // ---- 道具 ----
  function rect(n) { return n.getBoundingClientRect(); }
  // 島 island の面 stage を始めた形にする
  function open(mode, island, from) {
    ui.app.state = ui.saved.data.runs[mode] = ui.app.createFixed(mode, from, 1, island);
    ui.app.look = null;
    ui.app.still = false;
    ui.show('play');
  }
  function rgb(text) { return text.match(/[\d.]+/g).map(Number); }
  function far(a, b) { return Math.sqrt([0, 1, 2].reduce(function (sum, i) { return sum + (a[i] - b[i]) * (a[i] - b[i]); }, 0)); }
  // 見えているブロックの、盤の中の位置（マス。つかむと少し大きく見せるので、まん中から測る）
  function seenAt(id) {
    var r = rect($('[data-block="' + id + '"]'));
    var o = point(0, 0);
    var b = kit.blockOf(id);
    return { x: ((r.left + r.right) / 2 - o.x) / kit.cellPx() - b.w / 2, y: ((r.top + r.bottom) / 2 - o.y) / kit.cellPx() - b.h / 2 };
  }
  function clear(id, why) {
    var hit = kit.overlap(id);
    need(!hit.length, why + '：ブロック' + id + ' が ' + hit.join('・') + ' に重なった');
  }
  // 手で組んだ盤か、本物の盤を出す。ブロックが出てくる動きは待たない
  async function ready(start) {
    ui.motionOverride = 'reduce';
    start();
    await kit.sleep(20);
    ui.motionOverride = 'normal';
  }
  // 画面が描かれるたびに見る。止まるまで（長くて ms）
  async function watch(ms, look) {
    var end = performance.now() + ms;
    while (performance.now() < end) {
      await new Promise(requestAnimationFrame);
      look();
    }
  }
  // 離したあとの滑る動きを、始めから終わりまで細かくたどって見る（時間は待たない）
  function glide(id, look) {
    var node = $('[data-block="' + id + '"]');
    var move = node && node.dopaAnim;
    if (!move) return;
    move.pause();
    var all = move.effect.getComputedTiming().duration;
    for (var i = 0; i < 24; i++) {
      move.currentTime = (all * i) / 24;
      look();
    }
    move.finish();
    look();
  }

  // ---- 絵 ----
  ui.registerSelfTest('かべ：平たい1色。となりのかべと枠にはすき間なくつながり、ブロック・出口・枠・空きマスとはっきり色が違う（空いた所に見えない）。触れるものではない', function () {
    var walls = view().board.walls;
    var b = view().board;
    var is = function (x, y) { return x < 0 || y < 0 || x >= b.w || y >= b.h || walls.some(function (c) { return c.x === x && c.y === y; }); };
    var others = ['red', 'blue', 'yellow', 'green'].map(function (c) { return '--block-' + c; }).concat('--board-cell', '--board-floor', '--board-wall', '--accent-soft', '--accent').map(function (k) {
      var probe = document.createElement('i');
      probe.style.color = 'var(' + k + ')';
      $('#app').appendChild(probe);
      var c = getComputedStyle(probe).color;
      probe.remove();
      return c;
    });
    var bad = [];
    $all('[data-wall]').forEach(function (n) {
      var x = Number(n.getAttribute('data-x'));
      var y = Number(n.getAttribute('data-y'));
      var name = x + ',' + y + '：';
      var r = rect(n);
      var p = point(x, y);
      var size = kit.cellPx();
      if (Math.abs(r.left - p.x) > 1 || Math.abs(r.top - p.y) > 1 || Math.abs(r.width - size) > 1 || Math.abs(r.height - size) > 1) bad.push(name + '場所か大きさ');
      var c = getComputedStyle(n, '::before');
      if (c.content === 'none' || c.display === 'none' || getComputedStyle(n).visibility !== 'visible') bad.push(name + '見えない');
      if (c.backgroundColor !== getComputedStyle($('[data-wall]'), '::before').backgroundColor) bad.push(name + 'ほかのかべと色が違う ' + c.backgroundColor);
      if (c.backgroundImage !== 'none' || c.boxShadow !== 'none' || parseFloat(c.borderTopWidth) || c.opacity !== '1' || getComputedStyle(n).boxShadow !== 'none' || getComputedStyle(n, '::after').content !== 'none' || n.childNodes.length) bad.push(name + '飾りがある');
      if (others.some(function (o) { return far(rgb(o), rgb(c.backgroundColor)) < 60; })) bad.push(name + 'ほかと色が近い');
      [['top', 0, -1], ['right', 1, 0], ['bottom', 0, 1], ['left', -1, 0]].forEach(function (s) {
        var gap = parseFloat(c[s[0]]);
        if (is(x + s[1], y + s[2]) ? gap !== 0 : !(gap > 0 && gap < size * 0.1)) bad.push(name + s[0] + ' のすき間が ' + gap);
      });
      [['TopLeft', -1, -1], ['TopRight', 1, -1], ['BottomRight', 1, 1], ['BottomLeft', -1, 1]].forEach(function (s) {
        var round = parseFloat(c['border' + s[0] + 'Radius']);
        if ((!is(x + s[1], y) && !is(x, y + s[2])) !== round > 0) bad.push(name + s[0] + ' の丸みが ' + round);
      });
      if (n.matches('button, [data-tap], [data-block], [data-exit]') || n.querySelector('*')) bad.push(name + '触れるものの印がある');
    });
    return bad.join(' / ') || { ok: true, detail: walls.length + 'マス' };
  }, { screen: 'play' });

  // 説明が、あるべき形か。on：出ているはずか
  function wrongNote(on) {
    var list = $all('[data-wall-note]');
    if (!on) return list.length ? '説明が出ている' : '';
    if (list.length !== 1 || list[0].textContent !== NOTE) return '説明がない';
    var r = rect(list[0]);
    var bad = [];
    if (list[0].getClientRects().length !== 1 || r.height > rect($('.streak-row')).height + 1) bad.push('1行でない');
    if (r.left < 4 || r.right > innerWidth - 4) bad.push('はみ出す');
    if ($all('[data-board], .head, .items, [data-streak], .warn, .stuck, .shout').some(function (n) { return kit.crosses(r, rect(n)); })) bad.push('重なる');
    if (parseFloat(getComputedStyle(list[0].firstChild).fontSize) < 12) bad.push('字が小さい');
    if (getComputedStyle(list[0].closest('.streak-row')).pointerEvents !== 'none' || list[0].querySelector('button')) bad.push('押せる');
    return bad.join('・');
  }

  ui.registerSelfTest('かべ：見本 wall・wall-dopa の形。説明は、ステージ2の1面めの、1手めの前だけ', function (ctx) {
    var v = view();
    var preset = ctx.params.preset;
    if (preset === 'wall' && !(v.island === 2 && v.stage === 3 && v.mode === 'normal' && $all('[data-wall]').length >= 3)) return 'ステージ2の3面めでない';
    if (preset === 'wall-dopa' && !(v.island === 2 && v.stage === 1 && v.mode === 'dopa' && $all('[data-wall]').length && $('[data-wall-note]'))) return 'ステージ2の1面めのドパモードでない';
    return wrongNote(v.island === 2 && v.stage === 1 && !v.moves.used) || true;
  }, { screen: 'play' });

  // ---- 引く ----
  var EXITS = [{ color: 'red', side: 'left', at: 0, len: 2 }, { color: 'blue', side: 'right', at: 0, len: 2 }];
  // かべで2つに分かれた盤。どんなに速く向こうへ引いても、こちら側で止まる
  kit.moving('かべ：盤を分けるかべは、1回の大きな動きでも、何度往復しても、こえない。かべの手前で止まり、離しても重ならない', 'play', 'wall', async function () {
    var checks = 0;
    var across = [0, 1, 2, 3, 4].map(function (x) { return [x, 3]; });
    var down = [0, 1, 2, 3, 4, 5].map(function (y) { return [2, y]; });
    // [かべ, ブロック [x, y, w, h], 向こう側の指の行き先（マス）, 居てよい範囲（左・上・右・下）]
    var cases = [
      [down, [0, 3, 1, 1], [4.8, 3.5], [0, 0, 2, 6]], [down, [4, 2, 1, 2], [0.2, 3], [3, 0, 5, 6]], [down, [3, 2, 2, 1], [-0.4, 5.5], [3, 0, 5, 6]],
      [across, [1, 0, 1, 2], [1.5, 5.8], [0, 0, 5, 3]], [across, [3, 5, 1, 1], [3.5, 0.1], [0, 4, 5, 6]], [across, [0, 4, 2, 2], [4.5, -0.4], [0, 4, 5, 6]],
    ];
    for (var i = 0; i < cases.length; i++) {
      for (var steps = 1; steps <= 5; steps += 2) {
        var c = cases[i];
        await ready(function () { kit.startWith('normal', 5, 6, EXITS, [['green', c[1][0], c[1][1], c[1][2], c[1][3]]], c[0]); });
        var from = kit.middle(kit.blockOf(0));
        var name = (i + 1) + '番め・' + steps + '回に分けて';
        var look = function () {
          checks++;
          clear(0, name);
          var s = seenAt(0);
          need(s.x > c[3][0] - 0.1 && s.y > c[3][1] - 0.1 && s.x + c[1][2] < c[3][2] + 0.1 && s.y + c[1][3] < c[3][3] + 0.1, name + '：向こうへ出た ' + s.x.toFixed(2) + ',' + s.y.toFixed(2));
        };
        fire('pointerdown', point(from.x, from.y));
        for (var turn = 0; turn < 7; turn++) { // 向こう → こちら → … → 向こうで終わる
          for (var k = 1; k <= steps; k++) {
            var share = turn % 2 ? 1 - k / steps : k / steps;
            fire('pointermove', point(from.x + (c[2][0] - from.x) * share, from.y + (c[2][1] - from.y) * share));
            look();
          }
          if (turn % 3 === 0) await watch(40, look);
        }
        fire('pointerup', point(c[2][0], c[2][1]));
        look();
        glide(0, look);
        need(!kit.floating() && !kit.mismatch(), name + '：' + kit.floating() + kit.mismatch());
        var b = kit.blockOf(0);
        var along = i < 3 ? b.x + (c[2][0] > from.x ? c[1][2] : 0) : b.y + (c[2][1] > from.y ? c[1][3] : 0);
        need(along === (i < 3 ? (c[2][0] > from.x ? 2 : 3) : c[2][1] > from.y ? 3 : 4), name + '：かべの手前で止まらない ' + b.x + ',' + b.y);
      }
    }
    return { ok: true, detail: cases.length * 3 + '通り、' + checks + '回見た' };
  });

  // 1つの端だけが開いたかべ。向こうへは、端を回り込んで行く（まっすぐ飛ばない）。どこで離しても、かべに重ならない
  kit.moving('かべ：端を回り込めるかべでも、まっすぐ飛びこえず、回り込む。途中で離しても、手を取られても重ならない', 'play', 'wall-dopa', async function () {
    var checks = 0;
    var walls = [0, 1, 2, 3, 4].map(function (y) { return [2, y]; });
    var ends = ['着くまで待つ', 'すぐ離す', '少しあとに離す', 'すぐ取られる'];
    for (var i = 0; i < ends.length * 4; i++) {
      var way = i % ends.length;
      var y = [4, 3, 2, 4][Math.floor(i / ends.length)];
      var name = ends[way] + '（' + y + '段め）';
      await ready(function () { kit.startWith('normal', 5, 6, EXITS, [['green', 0, y, 1, 1]], walls); });
      var look = function () { checks++; clear(0, name + ($('.held') ? '' : '（離したあと）')); };
      fire('pointerdown', point(0.5, y + 0.5));
      fire('pointermove', point(4.5, y + 0.5)); // 1回の動きで、かべの向こうへ
      look();
      need(seenAt(0).x < 3.9, name + '：その場で向こうへ飛んだ');
      if (way === 0) {
        await watch(250, look);
        if (y > 2) need(Math.abs(seenAt(0).x - 4) < 0.1 && Math.abs(seenAt(0).y - y) < 0.1, name + '：回り込まない ' + seenAt(0).x + ',' + seenAt(0).y);
      }
      if (way === 2) await watch(25, look);
      fire(way === 3 ? 'pointercancel' : 'pointerup', point(4.5, y + 0.5));
      glide(0, look);
      need(!kit.floating() && !kit.mismatch(), name + '：' + kit.floating() + kit.mismatch());
    }
    return { ok: true, detail: checks + '回見た' };
  });

  // ステージ2の本物の盤20枚を、大きく速く回す・でたらめに振る・離す
  function spin(mode) {
    return async function () {
      var seed = 11;
      var rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      var checks = 0;
      var moved = 0;
      for (var stage = 1; stage <= view().stages; stage++) {
        await ready(function () { open(mode, 2, { stage: stage, items: {} }); });
        var b = view().board;
        // かべのとなりへ行けるブロックから
        var list = b.blocks.filter(function (k) { return Dopa.board.reach(b, k.id).length > 1; });
        need(b.walls.length && list.length, stage + '面め：かべか、動けるブロックがない');
        for (var t = 0; t < 7; t++) {
          var k = list[Math.floor(rnd() * list.length)];
          if (!kit.blockOf(k.id)) continue;
          var c = kit.middle(kit.blockOf(k.id));
          var home = seenAt(k.id);
          var name = mode + ' ' + stage + '面め';
          var look = function () {
            if (!$('[data-block="' + k.id + '"]')) return;
            checks++;
            clear(k.id, name + ($('.held') ? '' : '（離したあと）'));
          };
          fire('pointerdown', point(c.x, c.y));
          need($('.held'), name + '：つかめない');
          var round = t % 3; // 0・1：盤のまん中を中心に、大きく回す（1周3回か8回の動き）。2：でたらめに振る
          for (var i = 1; i <= 14 && $('.held'); i++) {
            var a = i * (round ? 0.8 : 2.1) + t;
            // 出口の外へは押し出さないように、盤の中に収める
            var x = round < 2 ? b.w / 2 + Math.cos(a) * b.w * 0.6 : rnd() * b.w;
            var y = round < 2 ? b.h / 2 + Math.sin(a) * b.h * 0.6 : rnd() * b.h;
            x = Math.max(k.w / 2, Math.min(b.w - k.w / 2, x));
            y = Math.max(k.h / 2, Math.min(b.h - k.h / 2, y));
            fire('pointermove', point(x, y));
            look();
            if ($('.held') && Math.abs(seenAt(k.id).x - home.x) + Math.abs(seenAt(k.id).y - home.y) > 1) moved++;
            if (i % 5 === 0) await watch(16, look);
          }
          // 1つおきに、離して置く（出口の前なら出る）か、取られて戻る
          fire(t % 2 ? 'pointercancel' : 'pointerup', point(x, y));
          glide(k.id, look);
          need(!kit.mismatch(), name + '：' + kit.mismatch());
          if (view().phase !== 'play') break;
        }
      }
      need(moved > 60, 'ほとんど動いていない ' + moved);
      return { ok: true, detail: checks + '回見た（1マス以上動いていたのは ' + moved + '回）' };
    };
  }
  kit.moving('かべ：ステージ2の盤で、大きく速く回しても、離しても、かべにもブロックにも重ならない（通常の10面）', 'play', 'wall', spin('normal'));
  kit.moving('かべ：ステージ2の盤で、大きく速く回しても、離しても、かべにもブロックにも重ならない（ドパモードの10面）', 'play', 'wall-dopa', spin('dopa'));

  // ---- アイテム ----
  kit.moving('かべ：アイテムのねらいがかかっても壊れず、範囲の印が上に見える。向こうのブロックは壊れる。かべだけなら、使ったことにならない', 'play', 'wall', async function () {
    ui.motionOverride = 'reduce';
    var walls = [[2, 1], [2, 2]];
    var list = [['red', 1, 1, 1, 1], ['blue', 3, 2, 1, 1], ['green', 0, 5, 1, 1], ['yellow', 4, 1, 1, 1]];
    var uses = [ // [アイテム, 押す回数, ねらうマス, 壊れるブロック]
      ['bomb', 1, [2, 2], [0, 1]], ['rocket', 1, [2, 1], [0, 3]], ['rocket', 2, [2, 1], []], ['hammer', 1, [2, 1], []], ['hammer', 1, [1, 1], [0]],
    ];
    for (var i = 0; i < uses.length; i++) {
      var u = uses[i];
      var name = u[0] + ' ' + u[2] + '：';
      kit.startWith('dopa', 5, 6, EXITS.concat({ color: 'yellow', side: 'top', at: 0, len: 1 }, { color: 'green', side: 'bottom', at: 0, len: 1 }), list, walls);
      await kit.sleep(20);
      for (var n = 0; n < u[1]; n++) kit.press(u[0]);
      var p = point(u[2][0] + 0.5, u[2][1] + 0.5);
      var paint = JSON.stringify($all('[data-wall]').map(function (w) { var c = getComputedStyle(w, '::before'); return [c.backgroundColor, c.inset, c.opacity]; }));
      fire('pointerdown', p);
      var aim = $('.aim.on');
      var at = { x: u[2][0], y: u[2][1], dir: u[0] === 'rocket' ? (u[1] > 1 ? 'col' : 'row') : null };
      need(aim && Number(getComputedStyle(aim).zIndex) > (Number(getComputedStyle($('[data-wall]')).zIndex) || 0) && parseFloat(getComputedStyle(aim).borderTopWidth) >= 4, name + '範囲の印が、かべの上に見えない');
      var area = Dopa.board.area(view().board, u[0], at);
      need(Math.abs(rect(aim).width - area.w * kit.cellPx()) < 1 && Math.abs(rect(aim).height - area.h * kit.cellPx()) < 1, name + '範囲がかべで欠けた');
      need(!$('[data-wall].target') && $all('.target').length === u[3].length, name + '光るもの');
      fire('pointerup', p);
      await kit.sleep(ui.timing().fuse[u[0]] + 60);
      var left = view().board.blocks.map(function (b) { return b.id; }).join();
      need(left === [0, 1, 2, 3].filter(function (id) { return u[3].indexOf(id) < 0; }).join(), name + '残ったのが ' + left);
      need(!kit.mismatch() && $all('[data-wall]').length === 2, name + kit.mismatch());
      need(paint === JSON.stringify($all('[data-wall]').map(function (w) { var c = getComputedStyle(w, '::before'); return [c.backgroundColor, c.inset, c.opacity]; })), name + 'かべの見た目が変わった');
    }
    return true;
  });

  // ---- 説明 ----
  kit.moving('かべの説明：ステージ2の1面めだけ、両方のモードで。1手めで消え、盤は動かず、止めず、音も鳴らない。もどすと、また出る', 'play', 'wall-dopa', async function () {
    ui.motionOverride = 'reduce';
    ['normal', 'dopa'].forEach(function (mode) {
      Dopa.config.islands.forEach(function (_, i) {
        for (var stage = 1; stage <= view().stages; stage++) {
          open(mode, i + 1, { stage: stage });
          var bad = wrongNote(i === 1 && stage === 1);
          need(!bad && !kit.mismatch(), mode + ' ステージ' + (i + 1) + 'の' + stage + '面め：' + bad + kit.mismatch());
        }
      });
      var log = [];
      ui.sound.spy = function (name) { log.push(name); };
      open(mode, 2, { stage: 1 });
      need(!log.length, '始めに音が鳴った ' + log.join());
      freeHand(); // すぐ動かせる
      var board = JSON.stringify(rect($('[data-board]')));
      kit.putAside();
      need(view().moves.used === 1 && !wrongNote(false) && JSON.stringify(rect($('[data-board]'))) === board, mode + '：置いても消えないか、盤が動いた');
      if (mode === 'normal') {
        kit.click('[data-undo]');
        need(!view().moves.used && !wrongNote(true), 'もどすと、' + (wrongNote(true) || '1手めの前でない'));
      }
      // 出しても消える。続けて出して、数字が出ても重ならない
      open(mode, 2, { stage: 1 });
      for (var n = 1; n <= 2; n++) {
        var b = view().board;
        var out = b.blocks.filter(function (k) { return !Dopa.board.tap(b, k.id).blocked; })[0];
        if (mode === 'dopa') kit.tapBlock(out.id);
        else fire('pointerup', kit.pushOut(out.id, Dopa.board.reach(b, out.id).filter(function (r) { return r.exit; })[0], 3));
        need(view().blocksLeft === b.blocks.length - 1 && !wrongNote(false) && Boolean($('[data-streak]')) === (n > 1), mode + '：' + n + '個出したところ　' + wrongNote(false));
      }
      // アイテムで壊しても消える
      open(mode, 2, { stage: 1, items: { hammer: 1 } });
      kit.press('hammer');
      need(!wrongNote(true), mode + '：持っただけで消えた');
      kit.tapBlock(view().board.blocks[0].id);
      need(!view().moves.used && !wrongNote(false), mode + '：アイテムを使っても消えない');
      // 閉じて開き直しても、1手めのあとなら出ない
      ui.show('title');
      kit.click('[data-resume]');
      need(ui.app.screen === 'play' && !wrongNote(false), mode + '：続きで、また出た');
    });
    function freeHand() {
      var b = view().board;
      var k = b.blocks.filter(function (x) { return Dopa.board.reach(b, x.id).length > 1; })[0];
      var c = kit.middle(k);
      fire('pointerdown', point(c.x, c.y));
      need($('.held') && !wrongNote(true), 'つかめないか、つかんだだけで消えた');
      fire('pointercancel', point(c.x, c.y));
    }
    return true;
  });
})();
