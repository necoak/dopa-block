// プレイ画面。盤を描き、引く・タップ・アイテムを受け、エンジンのイベントを順に見せる。
//
// - 規則は持たない。動ける行き先・道順・出口・壊れるブロックは Dopa.board に聞き、結果は Dopa.engine.apply が返したものを描く
// - 操作したら、盤（[data-block]）はその場で view のとおりにする。出ていくブロックは「見送り中」（[data-ghost]）に分けて、
//   あとから順に見せる。だから、演出の途中でも次の操作ができる（次の操作が来たら、残りの演出を早送りする）
// - 演出の間隔と長さは src/ui/timing.js、色と形は src/styles/blocks.css・play.css
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});
  var doc = globalThis.document;
  var kit = ui.kit;
  var el = kit.el;
  var place = kit.place;
  var FEEL = ui.dragFeel;

  // ---- 大きさ ----
  // 画面の並び（px）：余白、上の帯、盤、アイテムの並び。CSS には --pad などで渡す
  var LAYOUT = { pad: 8, gap: 8, head: 52, items: 60, wall: 0.42, maxCell: 66, minCell: 24 };

  // 盤の1マスと枠の太さ。board：マスの数 { w, h }、room：画面の幅と高さ { width, height }
  ui.fitBoard = function (board, room) {
    var w = room.width - LAYOUT.pad * 2;
    var h = room.height - LAYOUT.pad * 2 - LAYOUT.gap * 2 - LAYOUT.head - LAYOUT.items;
    var cell = Math.floor(Math.min(w / (board.w + LAYOUT.wall * 2), h / (board.h + LAYOUT.wall * 2), LAYOUT.maxCell));
    cell = Math.max(cell, LAYOUT.minCell);
    return { cell: cell, wall: Math.floor(cell * LAYOUT.wall) };
  };

  // ---- いまの画面 ----
  var state = null;
  var view = null;
  var still = false; // 見本：動きも誘いも出さない
  var held = null; // 持っているアイテム
  var dom = {}; // root・stage・board・inner・fx・combo・items…
  var nodes = {}; // ブロックの id → 要素（view.board と同じもの）
  var ghosts = 0; // 見送り中のブロックの数
  var fit = { cell: 48, wall: 20 };
  var pointers = {}; // 触っている指
  var drag = null; // 引いている（つかんでいる）ブロック。いつも1つまで
  var banner = null;
  var hintTimer = 0;
  var blockedOff = null;

  // ---- 予約（順に見せるための時刻表） ----
  var jobs = [];
  function at(ms, run, calm) {
    var job = { due: performance.now() + ms, run: run, calm: calm };
    job.timer = setTimeout(function () { fire(job); }, ms);
    jobs.push(job);
    return job;
  }
  function fire(job) {
    var i = jobs.indexOf(job);
    if (i < 0) return;
    jobs.splice(i, 1);
    job.run();
  }
  // 残りの演出を、順番のまま縮める（calm は、縮めないもの）
  function hurry() {
    var now = performance.now();
    jobs
      .filter(function (j) { return !j.calm; })
      .sort(function (a, b) { return a.due - b.due; })
      .forEach(function (j, i) {
        var due = Math.min(j.due, now + i * ui.timing().hurryGap);
        clearTimeout(j.timer);
        j.due = due;
        j.timer = setTimeout(function () { fire(j); }, Math.max(0, due - now));
      });
  }
  function cancelJob(job) {
    if (job) clearTimeout(job.timer);
    jobs = jobs.filter(function (j) { return j !== job; });
  }
  function clearJobs() {
    jobs.forEach(function (j) { clearTimeout(j.timer); });
    jobs = [];
  }

  // 動き。要素に1つだけ走らせる（前の動きは止める）。終わったら元の形に戻るので、置き場所は --x・--y が正
  function animate(node, frames, opts) {
    if (still || !node.animate || !opts.duration) return null;
    if (node.dopaAnim) node.dopaAnim.cancel();
    node.dopaAnim = node.animate(frames, opts);
    return node.dopaAnim;
  }
  function stopAnim(node) {
    if (node.dopaAnim) node.dopaAnim.cancel();
    node.dopaAnim = null;
  }
  function shift(dx, dy, more) {
    return { transform: 'translate3d(' + dx * fit.cell + 'px,' + dy * fit.cell + 'px,0)' + (more ? ' ' + more : '') };
  }

  // ---- 描く ----
  function exitCells(e, b) {
    if (e.side === 'top') return { x: e.at, y: 0, w: e.len, h: 0 };
    if (e.side === 'bottom') return { x: e.at, y: b.h, w: e.len, h: 0 };
    if (e.side === 'left') return { x: 0, y: e.at, w: 0, h: e.len };
    return { x: b.w, y: e.at, w: 0, h: e.len };
  }

  function drawGate(e, b) {
    var node = kit.gate(Object.assign({ color: e.color, side: e.side }, exitCells(e, b)));
    node.setAttribute('data-exit', e.color);
    node.setAttribute('data-side', e.side);
    node.setAttribute('data-at', e.at);
    node.setAttribute('data-len', e.len);
    return node;
  }

  function markPlace(node, b) {
    place(node, b);
    ['x', 'y', 'w', 'h'].forEach(function (k) { node.setAttribute('data-' + k, b[k]); });
  }

  function drawBlock(b) {
    var node = kit.jelly(b);
    node.setAttribute('data-block', b.id);
    node.setAttribute('data-tap', '');
    markPlace(node, b);
    return node;
  }

  function drawBoard() {
    var b = view.board;
    var i;
    nodes = {};
    ghosts = 0;
    var cells = el('div', { class: 'cells' });
    for (i = 0; i < b.w * b.h; i++) cells.appendChild(place(el('span', { class: 'cell' }), { x: i % b.w, y: Math.floor(i / b.w), w: 1, h: 1 }));
    dom.landing = el('span', { class: 'landing' });
    dom.aim = el('span', { class: 'aim' });
    dom.fx = el('div', { class: 'fx', 'aria-hidden': 'true' });
    dom.inner = el('div', { class: 'tray-in' }, [cells].concat(b.exits.map(function (e) { return drawGate(e, b); }), [dom.landing]));
    b.blocks.forEach(function (k) {
      nodes[k.id] = drawBlock(k);
      dom.inner.appendChild(nodes[k.id]);
    });
    dom.inner.appendChild(dom.aim);
    dom.inner.appendChild(dom.fx);
    dom.board = el('div', { class: 'board', 'data-board': '', 'data-w': b.w, 'data-h': b.h }, [el('div', { class: 'tray' }), dom.inner]);
    dom.stage.textContent = '';
    dom.stage.appendChild(dom.board);
    banner = null;
    layout();
  }

  function layout() {
    if (!dom.root) return;
    var box = dom.app.getBoundingClientRect();
    var cs = getComputedStyle(dom.app);
    var px = function (k) { return parseFloat(cs[k]) || 0; };
    fit = ui.fitBoard(view.board, {
      width: box.width - px('paddingLeft') - px('paddingRight'),
      height: box.height - px('paddingTop') - px('paddingBottom'),
    });
    ['pad', 'gap', 'head', 'items'].forEach(function (k) { dom.root.style.setProperty('--' + k, LAYOUT[k] + 'px'); });
    dom.root.style.setProperty('--cell', fit.cell + 'px');
    dom.root.style.setProperty('--wall', fit.wall + 'px');
    dom.board.style.width = view.board.w * fit.cell + fit.wall * 2 + 'px';
    dom.board.style.height = view.board.h * fit.cell + fit.wall * 2 + 'px';
  }

  function stat(label, value, cls) {
    return el('div', { class: 'stat ' + cls }, [
      label ? el('span', { class: 'stat-label', 'data-nowrap': true, text: label }) : null,
      el('span', { class: 'stat-value', 'data-nowrap': true, text: value }),
    ]);
  }

  // ドパモードは、ひらがな・カタカナだけ（企画書6節）。画面の言葉はここにまとめる
  var WORDS = {
    normal: { stage: '面', left: 'のこり', moves: 'つかった手数', clear: 'クリア！', next: 'タップで次へ', combo: 'れんさ' },
    dopa: { stage: 'めん', left: 'のこり', clear: 'クリア！', next: 'タップで つぎへ', combo: 'れんさ' },
  };
  function words() { return WORDS[view.mode]; }

  function drawHead() {
    var w = words();
    dom.head.textContent = '';
    dom.head.appendChild(stat(null, view.stage + '/' + view.stages + w.stage, 'stat-stage'));
    dom.head.appendChild(stat(w.left, String(view.blocksLeft + ghosts), 'stat-left'));
    if (w.moves) dom.head.appendChild(stat(w.moves, String(view.moves.used), 'stat-moves'));
    dom.left = dom.head.querySelector('.stat-left .stat-value');
    dom.moves = dom.head.querySelector('.stat-moves .stat-value');
  }

  function drawItems() {
    dom.items.textContent = '';
    view.items.forEach(function (item) {
      var count = item.infinite
        ? el('span', { class: 'count', 'aria-label': 'いくつでも' }, [kit.icon('infinite')])
        : el('span', { class: 'count', 'data-nowrap': true, text: '×' + item.left });
      dom.items.appendChild(
        el('button', {
          type: 'button',
          'data-item': item.key,
          'aria-pressed': held === item.key ? 'true' : 'false',
          disabled: !item.infinite && item.left === 0,
          onclick: function () { pressItem(item.key); },
        }, [kit.icon(item.key), el('span', { class: 'item-label', 'data-nowrap': true, text: item.label }), count]),
      );
    });
  }

  function syncNumbers() {
    dom.left.textContent = String(view.blocksLeft + ghosts);
    if (dom.moves) dom.moves.textContent = String(view.moves.used);
  }

  function syncItems() {
    view.items.forEach(function (item) {
      var node = dom.items.querySelector('[data-item="' + item.key + '"]');
      node.setAttribute('aria-pressed', held === item.key ? 'true' : 'false');
      node.disabled = !item.infinite && item.left === 0;
      if (!item.infinite) node.querySelector('.count').textContent = '×' + item.left;
    });
    if (held) dom.root.setAttribute('data-held', held);
    else dom.root.removeAttribute('data-held');
  }

  function setState(next) {
    state = next;
    view = Dopa.engine.view(state);
    ui.app.state = state;
    dom.app.setAttribute('data-phase', view.phase);
  }

  // ---- 操作をエンジンに渡す ----
  // from：離したときに見せていた位置（マスの小数。引いたブロックだけ）
  function commit(action, from) {
    var r = Dopa.engine.apply(state, action);
    var first = r.events[0];
    if (first.type === 'rejected') return false;
    if (first.type === 'tapBlocked') {
      showBlocked(first);
      return true;
    }
    hurry();
    clearBlocked();
    setState(r.state);
    perform(r.events, from);
    syncNumbers();
    syncItems();
    regrab();
    return true;
  }

  // 出ていくブロックを、盤から見送り中に移す。盤に残すのは view にあるものだけ
  function sendOff(id) {
    var node = nodes[id];
    delete nodes[id];
    node.removeAttribute('data-block');
    node.removeAttribute('data-tap');
    node.setAttribute('data-ghost', id);
    ghosts++;
    return node;
  }

  function gone(node) {
    if (node.parentNode) node.parentNode.removeChild(node);
    ghosts--;
    dom.left.textContent = String(view.blocksLeft + ghosts);
  }

  // イベントを、時刻表に並べる
  function perform(events, from) {
    var T = ui.timing();
    var time = 0;
    var outs = events.filter(function (e) { return e.type === 'blockOut'; });
    var broken = events.filter(function (e) { return e.type === 'blockBroken'; });
    var used = events.filter(function (e) { return e.type === 'itemUsed'; })[0];
    var chain = events.filter(function (e) { return e.type === 'chainEnded'; })[0];
    var moved = events.filter(function (e) { return e.type === 'blockMoved'; })[0];
    var leaving = {};
    outs.concat(broken).forEach(function (e) { leaving[e.id] = sendOff(e.id); });

    if (moved) {
      var node = leaving[moved.id] || nodes[moved.id];
      var end = moved.path[moved.path.length - 1];
      if (moved.by === 'tap') time = run(node, moved.path, from, T);
      else if (leaving[moved.id]) node.dopaFrom = from ? { x: from.x - end.x, y: from.y - end.y } : null;
      else land(node, from, view.board.blocks.filter(function (b) { return b.id === moved.id; })[0]);
    }

    if (used) {
      time += T.fuse[used.item];
      charge(used, broken.map(function (e) { return leaving[e.id]; }), T);
      at(time, function () { blast(used, broken, leaving); });
      time += T.afterBlast;
    }

    if (outs.length) {
      var times = ui.chainTimes(outs, T);
      outs.forEach(function (e, i) {
        at(time + times[i], function () { launch(e, leaving[e.id], chain); });
      });
      // つれだしの仲間が、いっしょに行くことを見せる
      outs.forEach(function (e) {
        if (e.cause === 'carried' && e.wave === 1) animate(leaving[e.id], [{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: T.wiggle / 2 });
      });
      time += times[times.length - 1] + (outs[outs.length - 1].last ? T.lastOut : T.out);
    }
    if (outs.length || broken.length) armHint();
    if (view.phase === 'clear') at(time + T.clearWait, showClear);
  }

  // タップで走る。かかる時間を返す
  function run(node, path, from, T) {
    var start = path[0];
    var frames = path.map(function (p) { return shift(p.x - start.x, p.y - start.y); });
    if (from) frames[0] = shift(from.x - start.x, from.y - start.y);
    var ms = Math.min(T.runMax, (path.length - 1) * T.runCell);
    if (ms) animate(node, frames, { duration: ms, easing: 'ease-in', fill: 'forwards' });
    else if (from) node.dopaFrom = { x: from.x - start.x, y: from.y - start.y };
    return ms;
  }

  // マスに吸い付く
  function land(node, from, block) {
    markPlace(node, block);
    node.style.transform = '';
    var T = ui.timing();
    var off = from ? shift(from.x - block.x, from.y - block.y) : shift(0, 0);
    animate(node, [Object.assign({ easing: 'cubic-bezier(.2,.8,.4,1)' }, off), Object.assign({ offset: 0.55 }, shift(0, 0, 'scale(1.05,.95)')), shift(0, 0)], { duration: T.settle });
    ui.sound.play('land');
  }

  // 1個が出口に吸い込まれて砕ける
  function launch(e, node, chain) {
    var T = ui.timing();
    var from = node.dopaFrom || { x: 0, y: 0 };
    var exit = view.board.exits.filter(function (k) { return k.color === e.color; })[0];
    var g = exitCells(exit, view.board);
    var c = { x: e.x + e.w / 2, y: e.y + e.h / 2 };
    var goal = { x: g.x + g.w / 2, y: g.y + g.h / 2 };
    // まっすぐ出るものは、いまの列（行）のまま出る。つれだしは、出口のまん中に吸い込まれる
    if (e.out) {
      if (g.h) goal.y = c.y;
      else goal.x = c.x;
    }
    stopAnim(node);
    markPlace(node, e);
    node.style.transform = '';
    node.classList.add('leaving');
    var ms = e.last ? T.lastOut : T.out;
    var wide = g.h ? 'scale(.5,.3)' : 'scale(.3,.5)';
    animate(node, [
      Object.assign({ easing: e.last ? 'cubic-bezier(.7,0,.8,.4)' : 'cubic-bezier(.5,0,.9,.6)' }, shift(from.x, from.y, e.last ? 'scale(1.12)' : '')),
      shift(goal.x - c.x, goal.y - c.y, wide),
    ], { duration: ms, fill: 'forwards' });
    at(ms, function () {
      gone(node);
      ui.sound.play('pop', { n: e.n, last: e.last });
      burst(goal, e.color, e.last ? 3 : 1, e.side);
      bump(e.color);
      if (chain.big && e.n === chain.chain) celebrate(e.n);
      else if (chain.big && e.n >= Dopa.config.rules.bigChain) showCombo(e.n);
    });
  }

  function bump(color) {
    var node = dom.inner.querySelector('[data-exit="' + color + '"]');
    animate(node, [{ transform: 'scale(1)' }, { transform: 'scale(1.16)' }, { transform: 'scale(1)' }], { duration: 140 });
  }

  // かけらが飛ぶ。side があれば、その外へ向かって飛ぶ
  var OUTWARD = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
  function burst(c, color, power, side) {
    var T = ui.timing();
    if (still || dom.fx.childNodes.length > 90) return;
    var way = OUTWARD[side] || [0, 0];
    for (var i = 0; i < T.bits * power; i++) {
      var size = 0.14 + Math.random() * 0.2;
      var turn = Math.random() * Math.PI * 2;
      var far = (0.5 + Math.random() * 1.1) * (power > 1 ? 1.7 : 1);
      var dx = Math.cos(turn) * far + way[0] * 0.5;
      var dy = Math.sin(turn) * far + way[1] * 0.5;
      var bit = place(el('span', { class: 'bit', 'data-color': color }), { x: c.x - size / 2, y: c.y - size / 2, w: size, h: size });
      dom.fx.appendChild(bit);
      animate(bit, [
        Object.assign({ opacity: 1, easing: 'cubic-bezier(.1,.7,.4,1)' }, shift(0, 0, 'rotate(0deg)')),
        Object.assign({ opacity: 1, offset: 0.6, easing: 'ease-in' }, shift(dx, dy, 'rotate(160deg)')),
        Object.assign({ opacity: 0 }, shift(dx * 1.1, dy + 0.7, 'rotate(260deg) scale(.4)')),
      ], { duration: T.burst * (0.8 + Math.random() * 0.4), fill: 'forwards' });
      dropLater(bit, T.burst * 1.2);
    }
  }
  function dropLater(node, ms) {
    at(ms, function () { if (node.parentNode) node.parentNode.removeChild(node); }, true);
  }

  // アイテム：ためて、破裂する
  function charge(used, targets, T) {
    var ms = T.fuse[used.item];
    var node = place(el('span', { class: 'tool tool-' + used.item }, [kit.icon(used.item)]), { x: used.x, y: used.y, w: 1, h: 1 });
    dom.fx.appendChild(node);
    if (used.item === 'hammer') {
      animate(node, [{ transform: 'translate(40%,-40%) rotate(20deg)' }, { transform: 'translate(50%,-60%) rotate(50deg)', offset: 0.55 }, { transform: 'translate(10%,-10%) rotate(-25deg)' }], { duration: ms, fill: 'forwards' });
    } else {
      animate(node, [{ transform: 'scale(.6)' }, { transform: 'scale(1.5)', offset: 0.7 }, { transform: 'scale(1.2)' }], { duration: ms, fill: 'forwards' });
    }
    dropLater(node, ms);
    targets.forEach(function (t) {
      animate(t, [{ transform: 'scale(1)' }, { transform: 'scale(.86)' }], { duration: ms, easing: 'ease-out', fill: 'forwards' });
    });
    ui.sound.play('charge', { ms: ms });
  }

  function blast(used, broken, leaving) {
    ui.sound.play(used.item);
    if (used.item === 'bomb') {
      var ring = place(el('span', { class: 'ring' }), { x: used.x, y: used.y, w: 1, h: 1 });
      dom.fx.appendChild(ring);
      animate(ring, [{ transform: 'scale(.6)', opacity: 0.9 }, { transform: 'scale(4.2)', opacity: 0 }], { duration: 320, easing: 'ease-out', fill: 'forwards' });
      dropLater(ring, 320);
      shake();
    }
    broken.forEach(function (e) {
      gone(leaving[e.id]);
      burst({ x: e.x + e.w / 2, y: e.y + e.h / 2 }, e.color, e.w * e.h > 1 || e.last ? 2 : 1, null);
    });
  }

  function shake() {
    var T = ui.timing();
    var p = T.shakePx;
    if (!p) return;
    animate(dom.board, [0, p, -p, p * 0.6, -p * 0.4, 0].map(function (x, i) { return { transform: 'translate(' + x + 'px,' + (i % 2 ? -x / 2 : x / 2) + 'px)' }; }), { duration: T.shake });
  }

  // 「○れんさ」。盤の上に重ねるが、指は通す
  function showCombo(n) {
    if (!dom.combo || !dom.combo.parentNode) {
      dom.combo = el('div', { class: 'combo', 'aria-hidden': 'true' }, [el('b', {}), el('span', { text: words().combo })]);
      dom.stage.appendChild(dom.combo);
    }
    dom.combo.firstChild.textContent = String(n);
    dom.combo.classList.remove('done');
    cancelJob(dom.comboOff);
    var box = dom.combo;
    dom.comboOff = at(ui.timing().combo, function () { if (box.parentNode) box.parentNode.removeChild(box); }, true);
    animate(box, [{ transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 110, easing: 'ease-out' });
  }

  function celebrate(n) {
    showCombo(n);
    dom.combo.classList.add('done');
    animate(dom.combo, [{ transform: 'scale(.9)' }, { transform: 'scale(1.35)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 280, easing: 'ease-out' });
    shake();
    ui.sound.play('big');
  }

  // ---- 出られないとき ----
  // 押したブロックの塊。くっつき方の規則は Dopa.board にしかないので、同じ色だけを残した盤で押してみて、
  // いっしょに出る仲間（1段めに出るもの）を読む。読めなければ、押したブロックだけ
  function clumpOf(id) {
    var b = view.board;
    var color = b.blocks.filter(function (k) { return k.id === id; })[0].color;
    var r = Dopa.board.tap({ w: b.w, h: b.h, exits: b.exits, blocks: b.blocks.filter(function (k) { return k.color === color; }) }, id);
    if (!r.steps) return [id];
    return r.steps.filter(function (s) { return s.type === 'blockOut' && s.wave === 1; }).map(function (s) { return s.id; });
  }

  function wiggle(node) {
    animate(node, [0, 7, -7, 5, -3, 0].map(function (p) { return { transform: 'translateX(' + p + '%)' }; }), { duration: ui.timing().wiggle });
  }

  function clearBlocked() {
    if (!blockedOff) return;
    clearTimeout(blockedOff);
    blockedOff = null;
    dom.inner.querySelectorAll('.pressed, [data-blocker]').forEach(function (n) {
      n.classList.remove('pressed');
      n.removeAttribute('data-blocker');
    });
  }

  function showBlocked(e) {
    clearBlocked();
    clumpOf(e.id).forEach(function (id) {
      nodes[id].classList.add('pressed');
      wiggle(nodes[id]);
    });
    e.blockers.forEach(function (id) { nodes[id].setAttribute('data-blocker', ''); });
    ui.sound.play('no');
    blockedOff = setTimeout(still ? function () {} : clearBlocked, ui.timing().blocked);
  }

  // ---- 面の終わり ----
  function showClear() {
    var w = words();
    ui.sound.play('clear');
    banner = el('div', { class: 'banner' }, [
      el('strong', { 'data-nowrap': true, text: w.clear }),
      el('span', { 'data-nowrap': true, text: w.next }),
    ]);
    dom.stage.appendChild(banner);
    animate(banner, [{ transform: 'scale(.6)', opacity: 0 }, { transform: 'scale(1.08)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }], { duration: 220 });
    at(ui.timing().clearHold, goNext, true);
  }

  function goNext() {
    if (view.phase !== 'clear') return;
    clearJobs();
    dropPointers();
    held = null;
    setState(Dopa.engine.apply(state, { type: 'next' }).state);
    if (view.phase === 'result') {
      ui.show('result');
      return;
    }
    drawBoard();
    drawHead();
    drawItems();
    syncItems();
    enterBlocks();
    armHint();
  }

  function enterBlocks() {
    var ms = ui.timing().enter;
    view.board.blocks.forEach(function (b) {
      animate(nodes[b.id], [{ transform: 'scale(0)' }, { transform: 'scale(1.1)', offset: 0.75 }, { transform: 'scale(1)' }], { duration: ms, delay: (b.x + b.y) * (ms / 14), fill: 'backwards', easing: 'ease-out' });
    });
  }

  // ---- ドパモードの誘い（しばらく何も消えないとき） ----
  function armHint() {
    clearTimeout(hintTimer);
    if (still || view.mode !== 'dopa' || view.phase !== 'play') return;
    hintTimer = setTimeout(function () {
      dom.items.classList.add('hop');
      hintTimer = setTimeout(function () {
        dom.items.classList.remove('hop');
        armHint();
      }, ui.timing().hop);
    }, Dopa.config.hint.idleMs);
    dom.items.classList.remove('hop');
  }

  // ---- アイテム ----
  function pressItem(key) {
    var item = view.items.filter(function (i) { return i.key === key; })[0];
    if (!item.usable) return;
    dropPointers();
    held = held === key ? null : key;
    hideAim();
    syncItems();
    if (held) ui.sound.play('pick');
  }

  // ねらい。壊れるブロックは Dopa.board.targets に聞く
  function showAim(c) {
    var size = Dopa.config.items.filter(function (i) { return i.key === held; })[0].size || 1;
    var side = (size - 1) / 2;
    hideAim();
    place(dom.aim, { x: c.x - side, y: c.y - side, w: size, h: size });
    dom.aim.classList.add('on');
    Dopa.board.targets(view.board, held, c).forEach(function (id) { nodes[id].classList.add('target'); });
  }
  function hideAim() {
    dom.aim.classList.remove('on');
    dom.inner.querySelectorAll('.target').forEach(function (n) { n.classList.remove('target'); });
  }

  function useItem(c) {
    var key = held;
    if (!key || !commit({ type: 'item', item: key, x: c.x, y: c.y })) {
      if (key) ui.sound.play('no');
      return;
    }
    // 通常は1回で手を離れる。いくらでも使えるモードは、持ったまま
    var item = view.items.filter(function (i) { return i.key === key; })[0];
    if (!item.infinite) held = null;
    syncItems();
  }

  // ---- 引く ----
  // 考え方：動ける行き先（reach）のマスの上だけを、小数の位置で滑る。
  // となり合う2マスが両方行けるなら、その間も行ける。4マスとも行けるなら、その四角の中も行ける。
  // だから、ほかのブロックに重なることがない。
  function openAt(d, x, y) {
    var xs = [Math.floor(x), Math.ceil(x)];
    var ys = [Math.floor(y), Math.ceil(y)];
    return xs.every(function (cx) { return ys.every(function (cy) { return d.cells[cx + ',' + cy]; }); });
  }

  // d.pos から (tx, ty) へ、壁に沿って滑る。通った角を d.trail に足す
  function slide(d, tx, ty) {
    var p = d.pos;
    var put = function (x, y) { p.x = x; p.y = y; d.trail.push({ x: x, y: y }); };
    for (var i = 0; i < 60; i++) {
      var rx = tx - p.x;
      var ry = ty - p.y;
      var order = Math.abs(rx) >= Math.abs(ry) ? ['x', 'y'] : ['y', 'x'];
      var ok = false;
      for (var k = 0; k < 2 && !ok; k++) ok = glide(order[k], rx, ry);
      if (!ok) return;
    }
    function glide(axis, rx, ry) {
      var rem = axis === 'x' ? rx : ry;
      if (Math.abs(rem) < 1e-6) return false;
      var a = axis === 'x' ? p.x : p.y; // 進む向き
      var b = axis === 'x' ? p.y : p.x; // 横の向き
      var want = axis === 'x' ? ty : tx;
      var edge = rem > 0 ? Math.floor(a) + 1 : Math.ceil(a) - 1; // 次のマスの境
      var to = rem > 0 ? Math.min(a + rem, edge) : Math.max(a + rem, edge);
      var mid = (a + edge) / 2;
      var open = function (v) { return axis === 'x' ? openAt(d, mid, v) : openAt(d, v, mid); };
      if (open(b)) {
        if (axis === 'x') put(to, b);
        else put(b, to);
        return true;
      }
      // 細い道の入口で少しずれているだけなら、道に合わせてやる
      if (Math.abs(rem) > 0.12 && b !== Math.floor(b)) {
        var lanes = [Math.round(b), Math.round(b) === Math.floor(b) ? Math.ceil(b) : Math.floor(b)];
        for (var j = 0; j < 2; j++) {
          if (Math.abs(want - lanes[j]) <= FEEL.corner && open(lanes[j])) {
            if (axis === 'x') put(a, lanes[j]);
            else put(lanes[j], a);
            return true;
          }
        }
      }
      return false;
    }
  }

  function far(a, b) { return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y)); }

  // 指の位置に合わせる（e は指。つかんだ所とのずれは保つ）
  function follow(d, e) {
    var raw = { x: d.block.x + (e.clientX - d.sx) / fit.cell, y: d.block.y + (e.clientY - d.sy) / fit.cell };
    var goal = {
      x: Math.max(0, Math.min(view.board.w - d.block.w, raw.x)),
      y: Math.max(0, Math.min(view.board.h - d.block.h, raw.y)),
    };
    d.raw = raw;
    slide(d, goal.x, goal.y);
    // 引っかかって指から離れたとき、指の下のマスへ回り道があれば、そこを通って追いつく
    if (far(d.pos, goal) > FEEL.turn) {
      var best = null;
      d.reach.forEach(function (r) { if (!best || far(r, goal) < far(best, goal)) best = r; });
      if (far(best, goal) < 0.6 && far(best, goal) < far(d.pos, goal) - 0.4) {
        var here = { x: Math.round(d.pos.x), y: Math.round(d.pos.y) };
        (Dopa.board.path(view.board, d.id, best, here) || []).forEach(function (p) { d.trail.push({ x: p.x, y: p.y }); });
        d.pos = { x: best.x, y: best.y };
        slide(d, goal.x, goal.y);
      }
    }
    var cell = snap(d);
    if (cell.x !== d.cell.x || cell.y !== d.cell.y) {
      d.cell = cell;
      ui.sound.play('slide');
      if (cell.x !== d.block.x || cell.y !== d.block.y) d.left = true;
      showLanding(d);
    }
    chase(d);
  }

  // 離したら入るマス。始めのマスから見て、次のマスに FEEL.snap だけ入っていれば次のマス
  function snap(d) {
    var pick = function (v, start) {
      var low = Math.floor(v);
      if (v === low) return v;
      return v - low > (v > start ? FEEL.snap : 1 - FEEL.snap) ? low + 1 : low;
    };
    return { x: pick(d.pos.x, d.block.x), y: pick(d.pos.y, d.block.y) };
  }

  function showLanding(d) {
    var home = d.cell.x === d.block.x && d.cell.y === d.block.y;
    place(dom.landing, { x: d.cell.x, y: d.cell.y, w: d.block.w, h: d.block.h });
    dom.landing.classList.toggle('on', !home);
    var exit = !home && d.cells[d.cell.x + ',' + d.cell.y].exit;
    dom.inner.querySelectorAll('[data-exit]').forEach(function (g) {
      g.classList.toggle('lit', Boolean(exit) && g.getAttribute('data-exit') === d.block.color);
    });
  }

  // 見せている位置（d.shown）を、通り道に沿って追いつかせる。ふつうの速さの引きなら、その場で追いつく
  function chase(d) {
    var now = performance.now();
    var length = 0;
    var prev = d.shown;
    d.trail.forEach(function (p) { length += far(prev, p); prev = p; });
    var budget = Math.max(FEEL.speed, length * 14) * Math.min(0.034, Math.max(0.012, (now - d.time) / 1000));
    d.time = now;
    while (d.trail.length && budget > 0) {
      var next = d.trail[0];
      var gap = far(d.shown, next);
      if (gap <= budget) {
        d.shown = { x: next.x, y: next.y };
        d.trail.shift();
        budget -= gap;
      } else {
        d.shown = { x: d.shown.x + ((next.x - d.shown.x) * budget) / gap, y: d.shown.y + ((next.y - d.shown.y) * budget) / gap };
        budget = 0;
      }
    }
    draw(d);
    if (d.trail.length && !d.frame) {
      d.frame = requestAnimationFrame(function () {
        d.frame = 0;
        if (drag === d) chase(d);
      });
    }
  }

  function draw(d) {
    var x = d.shown.x;
    var y = d.shown.y;
    // 出口の前では、出口の外へ少しはみ出せる（離すまでは出ない）
    var way = !d.trail.length && Dopa.board.exitFrom(view.board, d.id, d.cell);
    if (way) {
      var over = function (v) { return Math.min(FEEL.overhang, Math.max(0, v) * 0.7); };
      if (way.side === 'left' && x === 0) x -= over(-d.raw.x);
      if (way.side === 'top' && y === 0) y -= over(-d.raw.y);
      if (way.side === 'right' && x === view.board.w - d.block.w) x += over(d.raw.x - x);
      if (way.side === 'bottom' && y === view.board.h - d.block.h) y += over(d.raw.y - y);
    }
    d.seen = { x: x, y: y };
    d.node.style.transform = shift(x - d.block.x, y - d.block.y, 'scale(1.03)').transform;
  }

  function grab(pid, block, e) {
    var node = nodes[block.id];
    stopAnim(node);
    drag = {
      pid: pid, id: block.id, block: block, node: node, sx: e.clientX, sy: e.clientY,
      pos: { x: block.x, y: block.y }, shown: { x: block.x, y: block.y }, seen: { x: block.x, y: block.y }, cell: { x: block.x, y: block.y },
      raw: { x: block.x, y: block.y }, trail: [], left: false, time: performance.now(), frame: 0,
    };
    learn(drag);
    node.classList.add('held');
    draw(drag);
    ui.sound.play('grab');
  }

  function learn(d) {
    d.reach = Dopa.board.reach(view.board, d.id);
    d.cells = {};
    d.reach.forEach(function (r) { d.cells[r.x + ',' + r.y] = r; });
  }

  // つかんでいるあいだに盤が変わったとき（ほかの指のタップ）：なくなったら手を離し、あれば行き先を聞き直す
  function regrab() {
    if (!drag) return;
    if (nodes[drag.id]) learn(drag);
    else {
      delete pointers[drag.pid];
      release();
    }
  }

  function release() {
    var d = drag;
    drag = null;
    if (!d) return null;
    if (d.frame) cancelAnimationFrame(d.frame);
    d.node.classList.remove('held');
    d.node.style.transform = '';
    dom.landing.classList.remove('on');
    dom.inner.querySelectorAll('.lit').forEach(function (g) { g.classList.remove('lit'); });
    return d;
  }

  // 元のマスへ戻す（中断、始めのマスで離した）
  function putBack(d) {
    var T = ui.timing();
    if (far(d.seen, d.block) > 0.01) animate(d.node, [shift(d.seen.x - d.block.x, d.seen.y - d.block.y), shift(0, 0)], { duration: T.settle, easing: 'cubic-bezier(.2,.8,.4,1)' });
  }

  function dropPointers() {
    var d = release();
    if (d) putBack(d);
    pointers = {};
    if (dom.aim) hideAim();
  }

  // ---- 指 ----
  function toCell(e) {
    var r = dom.inner.getBoundingClientRect();
    return { x: (e.clientX - r.left) / fit.cell, y: (e.clientY - r.top) / fit.cell };
  }

  // 指の下のブロック。すき間や、ふちの少し外でも、いちばん近いものを選ぶ
  function blockAt(p) {
    var best = null;
    var gap = FEEL.grab;
    view.board.blocks.forEach(function (b) {
      var dx = Math.max(b.x - p.x, 0, p.x - b.x - b.w);
      var dy = Math.max(b.y - p.y, 0, p.y - b.y - b.h);
      var g = Math.sqrt(dx * dx + dy * dy);
      if (g < gap) { best = b; gap = g; }
    });
    return best;
  }

  function aimAt(p) {
    var b = view.board;
    if (p.x < -0.5 || p.y < -0.5 || p.x > b.w + 0.5 || p.y > b.h + 0.5) return null;
    return { x: Math.max(0, Math.min(b.w - 1, Math.floor(p.x))), y: Math.max(0, Math.min(b.h - 1, Math.floor(p.y))) };
  }

  function onDown(e) {
    if (still && e.isTrusted) wake();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (banner) {
      goNext();
      return;
    }
    if (view.phase !== 'play') {
      hurry();
      return;
    }
    try { dom.stage.setPointerCapture(e.pointerId); } catch (err) { /* 使えなくても、document で受ける */ }
    if (held) {
      var c = aimAt(toCell(e));
      if (c) showAim(c);
      pointers[e.pointerId] = { kind: 'item' };
      return;
    }
    var block = blockAt(toCell(e));
    if (!block || (drag && (drag.left || drag.id === block.id))) return;
    if (drag && view.mode !== 'dopa') return; // 引いているあいだの、ほかの指は見ない
    pointers[e.pointerId] = { kind: 'block', id: block.id };
    if (!drag) grab(e.pointerId, block, e);
  }

  function onMove(e) {
    var p = pointers[e.pointerId];
    if (!p) return;
    if (p.kind === 'item') {
      var c = held && aimAt(toCell(e));
      if (c) showAim(c);
      else hideAim();
    } else if (drag && drag.pid === e.pointerId) follow(drag, e);
  }

  function onUp(e) {
    var p = pointers[e.pointerId];
    if (!p) return;
    delete pointers[e.pointerId];
    if (p.kind === 'item') {
      hideAim();
      var c = held && aimAt(toCell(e));
      if (c) useItem(c);
      return;
    }
    if (!drag || drag.pid !== e.pointerId) {
      if (!drag || !drag.left) tap(p.id, null);
      return;
    }
    follow(drag, e);
    var d = release();
    if (d.cell.x !== d.block.x || d.cell.y !== d.block.y) {
      if (!commit({ type: 'move', id: d.id, to: d.cell }, d.seen)) putBack(d);
    } else {
      putBack(d);
      if (!d.left) tap(d.id, d.seen);
    }
  }

  function onCancel(e) {
    if (!pointers[e.pointerId]) return;
    delete pointers[e.pointerId];
    hideAim();
    if (drag && drag.pid === e.pointerId) putBack(release());
  }

  // 動かさずに離した。ドパモードは出す、通常は小さく揺らすだけ
  function tap(id, from) {
    if (!nodes[id]) return;
    if (view.mode === 'dopa') commit({ type: 'tap', id: id }, from);
    else {
      wiggle(nodes[id]);
      ui.sound.play('no');
    }
  }

  // 見本を人が触ったら、ふつうに動かす
  function wake() {
    still = false;
    clearBlocked();
    armHint();
  }

  // ---- 入る・出る ----
  // opts.still：見本（動かない）。opts.preset：見本の途中の形 { held, aim, blocked, combo }
  function enter(root, first, opts) {
    leave();
    still = Boolean(opts.still);
    held = null;
    dom = { app: root };
    dom.head = el('div', { class: 'head' });
    dom.stage = el('div', { class: 'stage' });
    dom.items = el('div', { class: 'items' });
    dom.root = el('div', { class: 'screen play', 'aria-live': 'off' }, [dom.head, dom.stage, dom.items]);
    root.appendChild(dom.root);
    setState(first);
    dom.root.setAttribute('data-mode', view.mode);
    drawBoard();
    drawHead();
    drawItems();
    syncItems();
    dom.stage.addEventListener('pointerdown', onDown);
    dom.stage.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    // 古い iPhone でも、盤の上でページが動かない・拡大しないように
    ['touchstart', 'touchmove'].forEach(function (type) {
      dom.stage.addEventListener(type, function (e) { if (e.cancelable) e.preventDefault(); }, { passive: false });
    });
    if (still) freeze(opts.preset || {});
    else {
      enterBlocks();
      armHint();
    }
  }

  function freeze(p) {
    if (p.held) {
      held = p.held;
      syncItems();
      showAim(p.aim);
    }
    if (p.blocked !== undefined) showBlocked(Dopa.engine.apply(state, { type: 'tap', id: p.blocked }).events[0]);
    if (p.combo) {
      dom.combo = el('div', { class: 'combo done', 'aria-hidden': 'true' }, [el('b', { text: String(p.combo) }), el('span', { text: words().combo })]);
      dom.stage.appendChild(dom.combo);
      (p.bits || []).forEach(function (b) {
        dom.fx.appendChild(place(el('span', { class: 'bit', 'data-color': b.color }), b));
      });
    }
  }

  function leave() {
    clearJobs();
    clearTimeout(hintTimer);
    clearTimeout(blockedOff);
    blockedOff = null;
    if (drag && drag.frame) cancelAnimationFrame(drag.frame);
    drag = null;
    pointers = {};
    banner = null;
    ghosts = 0;
    nodes = {};
    dom = {};
  }

  if (doc) {
    doc.addEventListener('pointermove', onMove);
    doc.addEventListener('pointerup', onUp);
    doc.addEventListener('pointercancel', onCancel);
    doc.addEventListener('visibilitychange', function () { if (doc.hidden && dom.root) dropPointers(); });
    globalThis.addEventListener('blur', function () { if (dom.root) dropPointers(); });
    globalThis.addEventListener('resize', function () {
      if (!dom.root) return;
      dropPointers();
      layout();
    });
    doc.addEventListener('gesturestart', function (e) { if (dom.root) e.preventDefault(); });
  }

  ui.play = {
    enter: enter,
    leave: leave,
    // 自己テストが読む
    view: function () { return view; },
    busy: function () { return jobs.length > 0 || Boolean(drag); },
    ghosts: function () { return ghosts; },
    held: function () { return held; },
  };
})();
