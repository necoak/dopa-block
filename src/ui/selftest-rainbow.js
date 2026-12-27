// にじの自己テスト（docs/backlog.md T-515、docs/api.md 11.10節）。検査用の1枚 dist/index.test.html にだけ入る。
// にじの場所・大きさと、印がほかの色と違うことは、selftest-play.js（mismatch と「色と印」）が、どの見本でも見る。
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
  var NOTE = 'にじは どこからでも だせるよ';
  var KEY = Dopa.config.rainbow.key;
  var COLORS = Dopa.config.colors.map(function (c) { return c.key; });
  var WAY = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
  var SIDES = Object.keys(WAY);

  // ---- 道具 ----
  function rect(n) { return n.getBoundingClientRect(); }
  function open(mode, island, from) {
    ui.app.state = ui.saved.data.runs[mode] = ui.app.createFixed(mode, from, 1, island);
    ui.app.look = null;
    ui.app.still = false;
    ui.show('play');
  }
  // 盤を出す。ブロックが出てくる動きは待たない
  function ready(start) {
    ui.motionOverride = 'reduce';
    start();
    $all('[data-block]').forEach(function (n) { if (n.dopaAnim) n.dopaAnim.finish(); });
    ui.motionOverride = 'normal';
  }
  function rainbows() { return view().board.blocks.filter(function (b) { return b.color === KEY; }); }
  // ブロック id がマス cell にいるとき、出られる辺と出口の色 { top: 'red', … }
  function outs(id, cell) {
    var found = {};
    SIDES.forEach(function (side) {
      var e = Dopa.board.exitFrom(view().board, id, cell, side);
      if (e) found[side] = e.exit || kit.blockOf(id).color;
    });
    return found;
  }
  function values(o) { return Object.keys(o).map(function (k) { return o[k]; }); }
  function lit() { return $all('.lit').map(function (n) { return n.getAttribute('data-exit'); }).sort().join(); }
  function colorsOf(sel) {
    return $all(sel).map(function (n) { return n.getAttribute('data-color'); }).filter(function (c, i, all) { return all.indexOf(c) === i; }).sort().join();
  }
  // 出たあとに見えるもの：はねた出口・輪・光の玉の色が color か、かけらが4色か、見送り中のブロックが side の向きへ出ていくか
  function wrongOut(id, side, color) {
    var bad = [];
    if (kit.blockOf(id)) return '出ない';
    var hop = $all('[data-exit]').filter(function (n) { return n.dopaAnim && n.dopaAnim.playState === 'running'; }).map(function (n) { return n.getAttribute('data-exit'); }).join();
    if (hop !== color) bad.push('はねた出口が ' + hop);
    if (colorsOf('.splash') !== color) bad.push('輪が ' + colorsOf('.splash'));
    if (colorsOf('.orb') !== color) bad.push('光の玉が ' + colorsOf('.orb'));
    if (colorsOf('.fx .bit') !== COLORS.slice().sort().join()) bad.push('しずくが ' + colorsOf('.fx .bit'));
    var node = $('[data-ghost="' + id + '"]');
    var move = node && node.dopaAnim;
    if (!move) return bad.concat('飛んでいかない').join('・');
    var all = move.effect.getComputedTiming().duration;
    move.currentTime = all * 0.999;
    var r = rect(node);
    var o = point(0, 0);
    var e = point(view().board.w, view().board.h);
    var gone = { top: r.bottom <= o.y + 6, bottom: r.top >= e.y - 6, left: r.right <= o.x + 6, right: r.left >= e.x - 6 };
    if (SIDES.filter(function (s) { return gone[s]; }).join() !== side) bad.push('出た向きが ' + SIDES.filter(function (s) { return gone[s]; }).join());
    return bad.length ? bad.join('・') + '（' + side + ' の ' + color + ' のはず）' : '';
  }
  // 指でブロックをつかみ、マスを1つずつたどって cell まで引く。ブロックのマスを、指の点に直す関数を返す
  function carry(id, cell) {
    var b = kit.blockOf(id);
    var c = kit.middle(b);
    var at = function (x, y) { return point(c.x + x - b.x, c.y + y - b.y); };
    fire('pointerdown', at(b.x, b.y));
    Dopa.board.path(view().board, id, cell).slice(1).forEach(function (p) { fire('pointermove', at(p.x, p.y)); });
    return at;
  }
  // cell から辺 side の外へ over マス押す
  function push(at, cell, side, over) {
    var p = at(cell.x + WAY[side][0] * over, cell.y + WAY[side][1] * over);
    fire('pointermove', p);
    return p;
  }

  // ---- 絵 ----
  ui.registerSelfTest('にじ：4色が混ざった体・白いふち・白いアーチの印。1×1 でも印が見え、動かない。4色のブロックには混ざらない', function () {
    var probe = function (color) {
      var i = document.createElement('i');
      i.style.color = 'var(--block-' + color + ')';
      $('#app').appendChild(i);
      var c = getComputedStyle(i).color;
      i.remove();
      return c;
    };
    var four = COLORS.map(probe);
    var bad = [];
    $all('[data-block]').forEach(function (n) {
      var c = getComputedStyle(n, '::before');
      var mixed = four.every(function (k) { return c.backgroundImage.indexOf(k) >= 0; });
      var name = 'ブロック' + n.getAttribute('data-block') + '：';
      if (mixed !== (n.getAttribute('data-color') === KEY)) bad.push(name + '体の色');
      if (!mixed) return;
      if (c.borderTopColor !== 'rgb(255, 255, 255)' || parseFloat(c.borderTopWidth) < 1) bad.push(name + '白いふちがない');
      var mark = n.querySelector('.mark');
      var r = rect(mark);
      var box = rect(n);
      if (n.querySelectorAll('.mark').length !== 1 || getComputedStyle(mark.querySelector('path')).fill !== 'rgb(255, 255, 255)') bad.push(name + '印が1つの白い形でない');
      if (r.width < 20 || r.height < 20 || r.left < box.left || r.right > box.right || r.top < box.top || r.bottom > box.bottom) bad.push(name + '印の大きさか場所');
      if ([n, mark].some(function (x) { return getComputedStyle(x).animationName !== 'none'; }) || c.animationName !== 'none' || getComputedStyle(n, '::after').animationName !== 'none') bad.push(name + '動く飾りがある');
    });
    return bad.join(' / ') || { ok: true, detail: rainbows().length + '個' };
  }, { screen: 'play' });

  // ---- 説明 ----
  // 説明が、あるべき形か。on：出ているはずか
  function wrongNote(on) {
    var list = $all('[data-rainbow-note]');
    if (!on) return list.length ? '説明が出ている' : '';
    if (list.length !== 1 || list[0].textContent !== NOTE) return '説明がない';
    var r = rect(list[0]);
    var bad = [];
    if ($('[data-wall-note]')) bad.push('かべの説明と一緒に出た');
    if (list[0].getClientRects().length !== 1 || r.height > rect($('.streak-row')).height + 1) bad.push('1行でない');
    if (r.left < 4 || r.right > innerWidth - 4) bad.push('はみ出す');
    if ($all('[data-board], .head, .items, [data-streak], .warn, .stuck, .shout').some(function (n) { return kit.crosses(r, rect(n)); })) bad.push('重なる');
    if (parseFloat(getComputedStyle(list[0].firstChild).fontSize) < 12) bad.push('字が小さい');
    if (getComputedStyle(list[0].closest('.streak-row')).pointerEvents !== 'none' || list[0].querySelector('button')) bad.push('押せる');
    return bad.join('・');
  }

  ui.registerSelfTest('にじ：見本 rainbow・rainbow-dopa・rainbow-wall の形。説明は、ステージ3の1面めの、1手めの前だけ', function (ctx) {
    var v = view();
    var want = { rainbow: ['normal', 3, false], 'rainbow-dopa': ['dopa', 1, false], 'rainbow-wall': ['normal', 8, true] }[ctx.params.preset];
    if (want && !(v.island === 3 && v.mode === want[0] && v.stage === want[1] && rainbows().length && Boolean($('[data-wall]')) === want[2])) return '見本の面が違う';
    return wrongNote(v.island === 3 && v.stage === 1 && !v.moves.used) || true;
  }, { screen: 'play' });

  // ---- 角 ----
  // 5×6 の盤。1枚で向かい合う2つの角に出口が2つずつ接するので、2枚で4つの角
  var CORNERS = [
    { exits: [{ color: 'red', side: 'top', at: 0, len: 2 }, { color: 'blue', side: 'left', at: 0, len: 2 }, { color: 'yellow', side: 'bottom', at: 3, len: 2 }, { color: 'green', side: 'right', at: 4, len: 2 }], cells: [[0, 0], [1, 1]] },
    { exits: [{ color: 'red', side: 'top', at: 3, len: 2 }, { color: 'blue', side: 'right', at: 0, len: 2 }, { color: 'yellow', side: 'bottom', at: 0, len: 2 }, { color: 'green', side: 'left', at: 4, len: 2 }], cells: [[1, 0], [0, 1]] },
  ];
  // にじ1個（w×h）を、4つの角へ順に。each(id, 角のマス, 出られる辺, 名前)
  function eachCorner(w, h, each) {
    CORNERS.forEach(function (board) {
      board.cells.forEach(function (c) {
        var cell = { x: c[0] * (5 - w), y: c[1] * (6 - h) };
        var start = function (color) {
          ready(function () { kit.startWith('normal', 5, 6, board.exits, [[color || KEY, 2, 2, w, h], ['red', 2, 5, 1, 1]]); });
        };
        start();
        var sides = Object.keys(outs(0, cell));
        need(sides.length === 2, '角でない');
        each(start, cell, sides, w + '×' + h + ' を角 ' + cell.x + ',' + cell.y);
      });
    });
  }

  kit.moving('にじの角：押した辺へ出る。1回の速い動きでも、ゆっくりでも、少し斜めでも、押しかけて離しても。押さずに離したら、エンジンの決めた出口', 'play', 'rainbow', async function () {
    var count = 0;
    [[1, 1], [2, 1], [1, 2]].forEach(function (size) {
      eachCorner(size[0], size[1], function (start, cell, sides, name) {
        sides.forEach(function (side) {
          start();
          var color = outs(0, cell)[side];
          var other = WAY[sides[1 - sides.indexOf(side)]];
          var check = function (why) {
            var bad = wrongOut(0, side, color);
            need(!bad, name + ' から ' + side + '、' + why + '：' + bad);
            count++;
          };
          var b = kit.blockOf(0);
          var c = kit.middle(b);
          // 速い：1回の動きで、盤のまん中から外まで
          fire('pointerdown', point(c.x, c.y));
          fire('pointermove', point(c.x + cell.x + WAY[side][0] * 0.6 - b.x, c.y + cell.y + WAY[side][1] * 0.6 - b.y));
          check('速く');
          // 速く、もう1つの辺へも少しはみ出す
          start();
          fire('pointerdown', point(c.x, c.y));
          fire('pointermove', point(c.x + cell.x + WAY[side][0] * 0.7 + other[0] * 0.4 - b.x, c.y + cell.y + WAY[side][1] * 0.7 + other[1] * 0.4 - b.y));
          check('速く斜めに');
          // ゆっくり：角に着いてから、少しずつ押す。もう1つの辺へも、少しずれる
          start();
          var at = carry(0, cell);
          for (var i = 1; i <= 12 && kit.blockOf(0); i++) {
            var k = i * 0.03;
            fire('pointermove', at(cell.x + WAY[side][0] * k + other[0] * k * 0.5, cell.y + WAY[side][1] * k + other[1] * k * 0.5));
            if (kit.blockOf(0)) need(lit() === color, name + '：' + side + ' へ押しているのに、光っているのは ' + lit());
          }
          check('ゆっくり');
          // 押しかけて（まだ出ないうちに）離す：光っている出口から出る
          start();
          at = carry(0, cell);
          fire('pointerup', push(at, cell, side, 0.15));
          check('押しかけて離す');
        });
        // 押さずに離す：エンジンの決めた出口（side を省いた答え）
        start();
        var free = Dopa.board.exitFrom(view().board, 0, cell);
        fire('pointerup', carry(0, cell)(cell.x, cell.y));
        var bad = wrongOut(0, free.side, free.exit);
        need(!bad, name + '、押さずに離す：' + bad);
        count++;
      });
    });
    return { ok: true, detail: count + '通り' };
  });

  kit.moving('にじの角：着くと出口が2つとも光り、外へ押しているあいだはその辺だけ、戻すとまた2つ。離れると消える。4色のブロックは自分の出口だけ', 'play', 'rainbow', async function () {
    eachCorner(1, 1, function (start, cell, sides, name) {
      start();
      var found = outs(0, cell);
      var both = values(found).sort().join();
      var at = carry(0, cell);
      need(lit() === both, name + '：光っているのは ' + (lit() || 'なし'));
      sides.concat(sides[0]).forEach(function (side) { // 1つめ → 2つめ → 1つめと、離さずに押し替える
        push(at, cell, side, 0.1);
        need(lit() === found[side], name + '：' + side + ' へ押すと、光っているのは ' + lit());
      });
      push(at, cell, sides[0], 0);
      need(lit() === both, name + '：押すのをやめると、光っているのは ' + lit());
      fire('pointermove', at(2, 2));
      need(!lit(), name + '：離れても ' + lit());
      fire('pointercancel', at(2, 2));
      need(!$('.lit') && kit.blockOf(0), name + '：手を取られたあと');
      values(found).forEach(function (color) {
        start(color);
        at = carry(0, cell);
        need(lit() === color, name + '：' + color + ' のブロックで光っているのは ' + lit());
        fire('pointercancel', at(cell.x, cell.y));
      });
    });
    return true;
  });

  // ---- かけら ----
  // にじの演出は、色のほかは、同じ大きさのほかの色と同じ（数・時間・音・振動・れんぞく）
  kit.moving('にじ：出ても壊れても、かけらは4色が順に混ざる。数・時間・音・振動・れんぞくは、同じ大きさのほかの色と同じ', 'play', 'rainbow', async function () {
    var EXITS = [{ color: 'red', side: 'top', at: 0, len: 3 }, { color: 'green', side: 'bottom', at: 0, len: 2 }];
    var buzz = ui.buzz;
    var run = async function (color, how, w, h) {
      var log = [];
      ui.sound.spy = function (name, o) { log.push([name, o && o.n, o && o.size]); };
      ui.buzz = Object.assign(function (name) { log.push(['ぶるぶる', name]); }, buzz);
      ready(function () { kit.startWith(how === 'out' ? 'normal' : 'dopa', 5, 6, EXITS, [[color, 0, 0, w, h], ['red', 4, 5, 1, 1]]); });
      if (how === 'out') fire('pointerup', kit.pushOut(0, { x: 0, y: 0 }, 3));
      else {
        kit.press(how);
        kit.tapBlock(0);
      }
      var bits = [];
      var ends = [];
      var look = function () {
        $all('.fx .bit').forEach(function (n) {
          if (n.seenBit) return;
          n.seenBit = true;
          bits.push(n.getAttribute('data-color'));
        });
      };
      var fly = $('[data-ghost]').dopaAnim.effect.getComputedTiming().duration;
      // 砕けたところと、出口のしずくの両方を見る
      need(await kit.until(function () { look(); return !ui.play.ghosts(); }, 1500), '消えない');
      look();
      ends.push(how === 'out' ? 0 : fly, $all('.splash').length, $all('.orb').length, view().streak.now, view().streak.best);
      return { bits: bits, same: JSON.stringify([bits.length, ends, log]) };
    };
    var sizes = [];
    try {
      var cases = [['out', 1, 1], ['out', 2, 1], ['out', 2, 2], ['hammer', 1, 1], ['hammer', 2, 2], ['bomb', 1, 2], ['rocket', 2, 1]];
      for (var i = 0; i < cases.length; i++) {
        var c = cases[i];
        var name = c.join(' ') + '：';
        var mine = await run(KEY, c[0], c[1], c[2]);
        var red = await run('red', c[0], c[1], c[2]);
        need(mine.same === red.same, name + '赤と違う ' + mine.same + ' ／ ' + red.same);
        var each = COLORS.map(function (k) { return mine.bits.filter(function (b) { return b === k; }).length; });
        need(red.bits.every(function (b) { return b === 'red'; }), name + '赤のかけらに、ほかの色が混ざった');
        // 砕けた分と出口の分の2回に分かれるので、差は2まで
        need(Math.min.apply(null, each) > 0 && Math.max.apply(null, each) - Math.min.apply(null, each) <= 2 && each.reduce(function (a, b) { return a + b; }) === mine.bits.length, name + '4色が同じくらい混ざらない ' + each);
        sizes.push(mine.bits.length);
      }
    } finally {
      ui.buzz = buzz;
    }
    return { ok: true, detail: 'かけらの数 ' + sizes.join('・') };
  });

  // ---- ドパモードのタップ ----
  kit.moving('にじのタップ（ドパモード）：いちばん近い出口へ走って出る。出られなければ、じゃまなブロックが光る', 'play', 'rainbow-dopa', async function () {
    // 右の出口まで1マス、上まで2マス
    var exits = [{ color: 'red', side: 'top', at: 0, len: 5 }, { color: 'blue', side: 'right', at: 0, len: 6 }, { color: 'green', side: 'left', at: 5, len: 1 }];
    ready(function () { kit.startWith('dopa', 5, 6, exits, [[KEY, 3, 2, 1, 1], ['red', 0, 3, 1, 1]]); });
    kit.tapBlock(0);
    need(!kit.blockOf(0) && await kit.until(function () { return $('.splash'); }, 1000), '出ない');
    var bad = wrongOut(0, 'right', 'blue');
    need(!bad, bad);
    // 同じ近さなら、上が先
    ready(function () { kit.startWith('dopa', 5, 6, exits, [[KEY, 4, 0, 1, 1], ['red', 0, 3, 1, 1]]); });
    kit.tapBlock(0);
    need(await kit.until(function () { return $('.splash'); }, 1000), '角で出ない');
    bad = wrongOut(0, 'top', 'red');
    need(!bad, '角：' + bad);
    // 囲まれて出られない
    ready(function () { kit.startWith('dopa', 5, 6, exits, [[KEY, 2, 2, 1, 1], ['red', 2, 1, 1, 1], ['red', 2, 3, 1, 1], ['blue', 1, 2, 1, 1], ['blue', 3, 2, 1, 1]]); });
    var want = Dopa.board.tap(view().board, 0);
    need(want.blocked && want.blockers.length, '確かめる形でない');
    kit.tapBlock(0);
    need($all('[data-blocker]').map(function (n) { return Number(n.getAttribute('data-block')); }).sort().join() === want.blockers.slice().sort().join() && kit.blockOf(0) && $('[data-block="0"].pressed'), 'じゃまなブロックが光らない');
    return true;
  });

  // ---- 説明の出入り ----
  kit.moving('にじの説明：ステージ3の1面めだけ、両方のモードで。1手めで消え、盤は動かず、止めず、音も鳴らない。もどすと、また出る', 'play', 'rainbow-dopa', async function () {
    ui.motionOverride = 'reduce';
    ['normal', 'dopa'].forEach(function (mode) {
      Dopa.config.islands.forEach(function (_, i) {
        for (var stage = 1; stage <= view().stages; stage++) {
          open(mode, i + 1, { stage: stage });
          var bad = wrongNote(i === 2 && stage === 1);
          need(!bad && !kit.mismatch(), mode + ' ステージ' + (i + 1) + 'の' + stage + '面め：' + bad + kit.mismatch());
        }
      });
      var log = [];
      ui.sound.spy = function (name) { log.push(name); };
      open(mode, 3, { stage: 1 });
      need(!log.length, '始めに音が鳴った ' + log.join());
      var board = JSON.stringify(rect($('[data-board]')));
      var b = view().board;
      var free = b.blocks.filter(function (x) { return Dopa.board.reach(b, x.id).length > 1; })[0];
      var c = kit.middle(free);
      fire('pointerdown', point(c.x, c.y)); // すぐつかめる
      need($('.held') && !wrongNote(true), 'つかめないか、つかんだだけで消えた');
      fire('pointercancel', point(c.x, c.y));
      kit.putAside();
      need(view().moves.used === 1 && !wrongNote(false) && JSON.stringify(rect($('[data-board]'))) === board, mode + '：置いても消えないか、盤が動いた');
      if (mode === 'normal') {
        kit.click('[data-undo]');
        need(!view().moves.used && !wrongNote(true), 'もどすと、' + (wrongNote(true) || '1手めの前でない'));
      }
      // 出しても消える。続けて出して、数字が出ても重ならない
      open(mode, 3, { stage: 1 });
      for (var n = 1; n <= 2; n++) {
        b = view().board;
        var out = b.blocks.filter(function (k) { return !Dopa.board.tap(b, k.id).blocked; })[0];
        if (mode === 'dopa') kit.tapBlock(out.id);
        else fire('pointerup', kit.pushOut(out.id, Dopa.board.reach(b, out.id).filter(function (r) { return r.exit; })[0], 3));
        need(view().blocksLeft === b.blocks.length - 1 && !wrongNote(false) && Boolean($('[data-streak]')) === (n > 1), mode + '：' + n + '個出したところ　' + wrongNote(false));
      }
      // アイテムで壊しても消える
      open(mode, 3, { stage: 1, items: { hammer: 1 } });
      kit.press('hammer');
      need(!wrongNote(true), mode + '：持っただけで消えた');
      kit.tapBlock(view().board.blocks[0].id);
      need(!view().moves.used && !wrongNote(false), mode + '：アイテムを使っても消えない');
      // 閉じて開き直しても、1手めのあとなら出ない
      ui.show('title');
      kit.click('[data-resume]');
      need(ui.app.screen === 'play' && !wrongNote(false), mode + '：続きで、また出た');
    });
    return true;
  });

  // ---- 本物の盤 ----
  // にじの行けるどの出口の前からも、その辺へ押し出せる。始めの盤と、ほかのブロックを片付けた盤（出口とかべは同じ。どの色の出口からも）
  function everyExit(mode) {
    return async function () {
      var count = 0;
      var corners = 0;
      var total = {}; // 出口の色ごとの、出た回数
      for (var n = 0; n < 20; n++) {
        var stage = (n >> 1) + 1;
        var name = mode + ' ' + stage + '面め' + (n % 2 ? '（にじだけ）' : '');
        ready(function () { open(mode, 3, { stage: stage, items: {} }); });
        var b = view().board;
        var mine = rainbows();
        need(mine.length, name + '：にじがない');
        var list = b.blocks.filter(function (k) { return !(n % 2) || k.color === KEY; }).map(function (k) { return [k.color, k.x, k.y, k.w, k.h]; });
        var start = function () { ready(function () { kit.startWith(mode, b.w, b.h, b.exits, list, b.walls.map(function (c) { return [c.x, c.y]; })); }); };
        start();
        var used = {};
        b.exits.forEach(function (e) { total[e.color] = total[e.color] || 0; });
        var plan = [];
        rainbows().forEach(function (b) {
          Dopa.board.reach(view().board, b.id).filter(function (r) { return r.exit; }).forEach(function (cell) {
            var found = outs(b.id, cell);
            var sides = Object.keys(found);
            if (sides.length > 1) corners++;
            var both = values(found).sort().join();
            // [ブロック, マス, 出る辺, 出口の色, 着いたとき光る出口, 押し方]。角では、ゆっくり押すのと、離すだけも見る
            sides.forEach(function (side) {
              plan.push([b.id, cell, side, found[side], both, '速く']);
              if (sides.length > 1) plan.push([b.id, cell, side, found[side], both, 'ゆっくり']);
            });
            if (sides.length > 1 && cell.steps) { // 始めのマスで離すのは、引いたことにならない
              var free = Dopa.board.exitFrom(view().board, b.id, cell);
              plan.push([b.id, cell, free.side, free.exit, both, '離すだけ']);
            }
          });
        });
        for (var i = 0; i < plan.length; i++) {
          var p = plan[i];
          start();
          var at = carry(p[0], p[1]);
          need(lit() === p[4], name + '：光っているのは ' + lit() + '（' + p[4] + ' のはず）');
          for (var k = 1; k <= 12 && p[5] === 'ゆっくり' && kit.blockOf(p[0]); k++) push(at, p[1], p[2], k * 0.03);
          fire('pointerup', p[5] === '離すだけ' ? at(p[1].x, p[1].y) : p[5] === '速く' ? push(at, p[1], p[2], 0.4) : at(p[1].x, p[1].y));
          var bad = wrongOut(p[0], p[2], p[3]) || kit.mismatch();
          need(!bad, name + '、' + p[5] + '：' + bad);
          used[p[3]] = true;
          total[p[3]]++;
          count++;
        }
        // 片付けた盤では、幅の収まる出口の全部から出られる（かべのある盤は、かべで届かない出口があってよい）
        var fits = b.exits.filter(function (e) { return mine.some(function (k) { return (WAY[e.side][0] ? k.h : k.w) <= e.len; }); }).map(function (e) { return e.color; });
        if (n % 2 && !b.walls.length) need(fits.length > 1 && fits.every(function (c) { return used[c]; }), name + '：' + fits.join() + ' のうち、出られたのは ' + Object.keys(used).join());
        await kit.sleep(0);
      }
      need(values(total).every(Boolean), '出ていない色の出口がある ' + JSON.stringify(total));
      return { ok: true, detail: count + '通り（うち角 ' + corners + 'か所）' + JSON.stringify(total) };
    };
  }
  kit.moving('にじ：ステージ3の盤で、行けるどの出口からも、押した辺へ出る（通常の10面）', 'play', 'rainbow', everyExit('normal'));
  kit.moving('にじ：ステージ3の盤で、行けるどの出口からも、押した辺へ出る（ドパモードの10面）', 'play', 'rainbow-dopa', everyExit('dopa'));

  // 大きく速く回す・でたらめに振る・離す
  function spin(mode, from, to) {
    return async function () {
      var seed = 11 + from;
      var rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      var checks = 0;
      var moved = 0;
      var out = 0;
      for (var stage = from; stage <= to; stage++) {
        var name = mode + ' ' + stage + '面め';
        for (var t = 0; t < 7; t++) {
          if (!t || view().phase !== 'play') ready(function () { open(mode, 3, { stage: stage, items: {} }); });
          var b = view().board;
          var list = b.blocks.filter(function (k) { return Dopa.board.reach(b, k.id).length > 1; });
          var mine = list.filter(function (k) { return k.color === KEY; });
          if (mine.length && t % 3 < 2) list = mine; // 動けるにじがあれば、3回に2回は、にじ
          need(list.length, name + '：動けるブロックがない');
          var k = list[Math.floor(rnd() * list.length)];
          var c = kit.middle(k);
          var home = rect($('[data-block="' + k.id + '"]'));
          var look = function () {
            var node = $('[data-block="' + k.id + '"]');
            if (!node) return;
            checks++;
            var hit = kit.overlap(k.id);
            need(!hit.length, name + '：ブロック' + k.id + ' が ' + hit.join('・') + ' に重なった' + ($('.held') ? '' : '（離したあと）'));
            var r = rect(node);
            if (Math.abs(r.left - home.left) + Math.abs(r.top - home.top) > kit.cellPx()) moved++;
          };
          fire('pointerdown', point(c.x, c.y));
          need($('.held'), name + '：つかめない');
          var x = c.x;
          var y = c.y;
          for (var i = 1; i <= 14 && $('.held'); i++) {
            var a = i * (t % 3 ? 0.8 : 2.1) + t;
            x = t % 3 < 2 ? b.w / 2 + Math.cos(a) * b.w * 0.6 : rnd() * b.w;
            y = t % 3 < 2 ? b.h / 2 + Math.sin(a) * b.h * 0.6 : rnd() * b.h;
            x = Math.max(k.w / 2, Math.min(b.w - k.w / 2, x)); // 出口の外へは押し出さない
            y = Math.max(k.h / 2, Math.min(b.h - k.h / 2, y));
            fire('pointermove', point(x, y));
            look();
            if (i % 5 === 0) {
              await new Promise(requestAnimationFrame);
              look();
            }
          }
          fire(t % 2 ? 'pointercancel' : 'pointerup', point(x, y));
          var node = $('[data-block="' + k.id + '"]');
          if (!node) out++;
          else if (node.dopaAnim && !b.walls.length) node.dopaAnim.finish(); // かべのない盤は、まっすぐ滑る（前から）
          else if (node.dopaAnim) { // かべのある盤は、滑る途中も細かくたどる
            var all = node.dopaAnim.effect.getComputedTiming().duration;
            node.dopaAnim.pause();
            for (var g = 0; g < 16; g++) {
              node.dopaAnim.currentTime = (all * g) / 16;
              look();
            }
            node.dopaAnim.finish();
          }
          look();
          need(!kit.mismatch() && !$('.held') && !$('.lit'), name + '：' + (kit.mismatch() || 'つかんだまま'));
        }
      }
      need(moved > 20, 'ほとんど動いていない ' + moved);
      return { ok: true, detail: checks + '回見た（1マス以上動いていたのは ' + moved + '回、離して出たのは ' + out + '個）' };
    };
  }
  kit.moving('にじ：ステージ3の盤で、大きく速く回しても、離しても、重ならず、宙に残らない（通常の1〜5面め）', 'play', 'rainbow-wall', spin('normal', 1, 5));
  kit.moving('にじ：ステージ3の盤で、大きく速く回しても、離しても、重ならず、宙に残らない（通常の6〜10面め）', 'play', 'rainbow-wall', spin('normal', 6, 10));
  kit.moving('にじ：ステージ3の盤で、大きく速く回しても、離しても、重ならず、宙に残らない（ドパモードの1〜5面め）', 'play', 'rainbow-wall', spin('dopa', 1, 5));
  kit.moving('にじ：ステージ3の盤で、大きく速く回しても、離しても、重ならず、宙に残らない（ドパモードの6〜10面め）', 'play', 'rainbow-wall', spin('dopa', 6, 10));
})();
