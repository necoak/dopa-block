// プレイ画面。盤を描き、引く・タップ・アイテムを受け、エンジンのイベントを見せる。
//
// - 規則は持たない。動ける行き先・道順・出口の前か・当たる範囲は Dopa.board に聞き、結果は Dopa.engine.apply が返したものを描く
// - 操作したら、盤（[data-block]）と数字はその場で view のとおりにする。出ていくブロックは「見送り中」（[data-ghost]）に分けて、
//   1個ずつ勝手に飛ばす。だから、演出の途中でも待たずに次のブロックをつかめる
// - 手ざわりの数（引く・押し出す・演出の長さ）は src/ui/timing.js、色と形は src/styles/blocks.css・play.css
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
  // 画面の並び（px）：余白、上の帯、れんぞくの数字の場所（streak から streakMax まで、空きに合わせて広げる）、盤、盤の影（foot）、アイテムの並び。
  // CSS には --pad などで渡す
  // かけ声の字は、数字の上（場所の下から over のところ）に、画面の幅いっぱい（shout まで）に出す
  // 場所が足りない（shoutGood より小さくなる）ときは、字は shoutMin まで、数字は numberMin まで小さくする。tight は、そのときの字の大きさの上限（画面の幅の割合）。
  // swell は、字が出てくるときにふくらむ分、shoutEdge は、字の下のふちの太さ。wide は「画面の幅いっぱい」とみなす割合
  var LAYOUT = { shout: 92, shoutGood: 54, shoutMin: 40, tight: 0.17, wide: 0.8, over: 0.8, numberMin: 30, swell: 1.25, shoutEdge: 6, pad: 8, gap: 6, head: 36, streak: 42, streakMax: 84, foot: 8, items: 50, wall: 0.42, maxCell: 66, minCell: 24 };

  // 盤の1マスと枠の太さ、れんぞくの数字の場所の高さ。board：マスの数 { w, h }、room：画面の幅と高さ { width, height }。
  // 数字の場所は、数字が出ていなくても空けておく（出ても消えても、盤が動かない）
  ui.fitBoard = function (board, room) {
    var w = room.width - LAYOUT.pad * 2;
    var h = room.height - LAYOUT.pad * 2 - LAYOUT.gap * 3 - LAYOUT.head - LAYOUT.foot - LAYOUT.items; // 盤と、数字の場所
    var cell = Math.floor(Math.min(w / (board.w + LAYOUT.wall * 2), (h - LAYOUT.streak) / (board.h + LAYOUT.wall * 2), LAYOUT.maxCell));
    cell = Math.max(cell, LAYOUT.minCell);
    var wall = Math.floor(cell * LAYOUT.wall);
    var rest = h - board.h * cell - wall * 2;
    return { cell: cell, wall: wall, streak: Math.max(LAYOUT.streak, Math.min(LAYOUT.streakMax, rest)) };
  };

  // ---- いまの画面 ----
  var state = null;
  var view = null;
  var still = false; // 見本：動きも誘いも出さない
  var held = null; // 持っているアイテム
  var dir = null; // その向き（ロケットだけ：'row' ／ 'col'）
  var sure = 0; // 「おわる」を1回押したあとの、元に戻す予約
  var dom = {}; // root・stage・streak・board・inner・fx・items…
  var nodes = {}; // ブロックの id → 要素（view.board と同じもの）
  var ghosts = 0; // 見送り中のブロックの数
  var fit = { cell: 48, wall: 20, streak: 42 };
  var pointers = {}; // 触っている指
  var drag = null; // 引いている（つかんでいる）ブロック。いつも1つまで
  var hintTimer = 0;
  var blockedOff = null;
  var beat = null; // タップで走っている途中の「出た」合図（音と祝い）
  var tapFrom = 0; // この時刻までは、アイテムともどすのボタンを受けない（前の画面の連打が、ここに当たるため）
  var clearing = null; // 評価の札を出す予約（最後のブロックが消えてから入れる）
  var clearAt = 0; // 評価の札を出す時刻（画面が遅れて、ブロックがまだ消えていなければ、もっとあと）
  var blow = null; // いちばん新しい手で使ったアイテムの演出 { tool, targets, jobs }（もどしたら、まだの分をやめる）
  var lastSpot = null; // いちばん新しく出た・壊れた所（盤のマス。評価の演出が、ここから広がる）
  var card = null; // 面の終わりの札 { open: 全部出そろったか, at: そろった時刻, hurry: 押されて次へ進むところか }

  // ---- 予約 ----
  var jobs = [];
  function at(ms, run) {
    var job = { run: run };
    job.timer = setTimeout(function () { fire(job); }, ms);
    jobs.push(job);
    return job;
  }
  // 予約を、いま行う（もう行ったあとなら何もしない）
  function fire(job) {
    var i = jobs.indexOf(job);
    if (i < 0) return;
    clearTimeout(job.timer);
    jobs.splice(i, 1);
    job.run();
  }
  // 予約を取りやめる
  function cancel(job) {
    clearTimeout(job.timer);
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

  // かべ。となりのかべと盤の枠に、すき間なくつなげて、1つの塊に見せる。つながない側だけ、すき間と丸みを付ける
  function drawWall(c, b) {
    var node = place(el('span', { class: 'wall', 'data-wall': true, 'data-x': c.x, 'data-y': c.y }), { x: c.x, y: c.y, w: 1, h: 1 });
    [['top', 0, -1], ['right', 1, 0], ['bottom', 0, 1], ['left', -1, 0]].forEach(function (s) {
      var x = c.x + s[1];
      var y = c.y + s[2];
      var joined = x < 0 || y < 0 || x >= b.w || y >= b.h || b.walls.some(function (k) { return k.x === x && k.y === y; });
      if (joined) node.style.setProperty('--' + s[0], '0');
    });
    return node;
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
    var cells = el('div', { class: 'cells' });
    for (i = 0; i < b.w * b.h; i++) cells.appendChild(place(el('span', { class: 'cell' }), { x: i % b.w, y: Math.floor(i / b.w), w: 1, h: 1 }));
    dom.landing = el('span', { class: 'landing' });
    dom.aim = el('span', { class: 'aim' });
    dom.fx = el('div', { class: 'fx', 'aria-hidden': 'true' });
    dom.inner = el('div', { class: 'tray-in' }, [cells].concat(b.walls.map(function (c) { return drawWall(c, b); }), b.exits.map(function (e) { return drawGate(e, b); }), [dom.landing]));
    b.blocks.forEach(function (k) {
      nodes[k.id] = drawBlock(k);
      dom.inner.appendChild(nodes[k.id]);
    });
    dom.inner.appendChild(dom.aim);
    dom.inner.appendChild(dom.fx);
    dom.board = el('div', { class: 'board', 'data-board': '', 'data-w': b.w, 'data-h': b.h }, [el('div', { class: 'tray' }), dom.inner]);
    dom.stage.textContent = '';
    dom.stage.appendChild(dom.streak);
    dom.stage.appendChild(dom.board);
    dom.card = null;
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
    ['pad', 'gap', 'head', 'foot', 'items'].forEach(function (k) { dom.root.style.setProperty('--' + k, LAYOUT[k] + 'px'); });
    dom.root.style.setProperty('--cell', fit.cell + 'px');
    dom.root.style.setProperty('--wall', fit.wall + 'px');
    dom.root.style.setProperty('--streak', fit.streak + 'px');
    dom.board.style.width = view.board.w * fit.cell + fit.wall * 2 + 'px';
    dom.board.style.height = view.board.h * fit.cell + fit.wall * 2 + 'px';
    if (dom.over) fitNote();
    fitShout();
  }

  // かけ声の字の場所。数字の上に、上の帯まで十分な空きがあれば、そのまま。
  // 足りなければ、かけ声のあいだだけ数字を小さくして場所を作り（tight）、それでも足りなければ、数字の右に並べる（side）
  function fitShout() {
    var all = dom.streak.offsetTop + LAYOUT.gap + fit.streak; // 上の帯から盤の上までの空き
    var low = fit.streak * LAYOUT.over;
    var size = Math.min(LAYOUT.shout, Math.floor((all - low) / LAYOUT.swell));
    var mode = '';
    if (size < LAYOUT.shoutGood) {
      size = Math.min(Math.ceil(dom.root.clientWidth * LAYOUT.tight), Math.floor((all - LAYOUT.numberMin) / LAYOUT.swell));
      mode = size >= LAYOUT.shoutMin ? 'tight' : 'side';
      low = Math.floor(all - size * LAYOUT.swell);
    }
    dom.root.classList.toggle('shout-tight', mode === 'tight');
    dom.root.classList.toggle('shout-side', mode === 'side');
    dom.root.style.setProperty('--shout-max', size + 'px');
    dom.root.style.setProperty('--shout-low', low + 'px');
  }

  function stat(label, value, unit, cls) {
    return el('div', { class: 'stat ' + cls }, [
      label ? el('span', { class: 'stat-label', 'data-nowrap': true, text: label }) : null,
      el('span', { class: 'stat-value', 'data-nowrap': true, text: value }),
      unit ? el('span', { class: 'stat-label', 'data-nowrap': true, text: unit }) : null,
    ]);
  }

  // ドパモードは、ひらがな・カタカナだけ（企画書6節）。画面の言葉はここにまとめる
  var WORDS = {
    normal: { stage: '面', left: 'ブロック', moves: 'あと', unit: '手', undo: 'もどす', list: 'ステージ', end: 'おわる', sure: 'もう1回で おわる', saved: 'セーブ！', here: 'この面で', count: '個', rest: 'あまった手数', safe: 'セーフ！', score: 'スコア', total: 'ステージの スコア', next: 'タップで次へ', streak: 'れんぞく', shards: 'かけら', got: 'を もらったよ！', full: 'アイテムは まんたん！', stuck: '手数がなくなったよ。まだ いけるかも！', or: ' か ', pick: 'を えらんでね', items: 'アイテム',
      warn: '消せない手が ふえてるよ！', // 余裕が少ない（弱い警告）
      warnHard: 'もう むだにできない！', // 強い警告。回数は言わない（下ごしらえが要る盤では、その数より早く終わるので）
      warnNone: 'もう ミスできない！',
      warnItem: ['0手で アイテム、＋', '手！'], // 手数だけでは、もう足りない。増えるのは、0手のときに使ったときだけ（D-053）
      over: 'ここまで！', overLeft: 'のこり ', overNeed: ['個 出すには、あと ', ' いるよ'], overItem: 'アイテムを つかっても とどかないよ', back: '1手もどす', result: 'けっかを見る' },
    dopa: { stage: 'めん', left: 'ブロック', list: 'ステージ', here: 'この めんで', count: 'こ', score: 'スコア', total: 'ステージの スコア', next: 'タップで つぎへ', streak: 'れんぞく', shards: 'かけら' },
  };
  function words() { return WORDS[view.mode]; }

  // 上の帯：面、残りのブロック、持ち手数（数えるモードだけ）、ステージ（一覧へ）
  function drawHead() {
    var w = words();
    calm();
    dom.head.textContent = '';
    dom.head.appendChild(stat(null, view.stage + '/' + view.stages, w.stage, 'stat-stage'));
    dom.head.appendChild(stat(w.left, '', null, 'stat-left'));
    dom.moves = null;
    if (view.moves.left !== null) {
      dom.moves = stat(w.moves, '', w.unit, 'stat-moves');
      dom.head.appendChild(dom.moves);
    }
    dom.end = null;
    dom.endBox = el('div', { class: 'end-box' });
    dom.head.appendChild(dom.endBox);
    syncEnd();
    syncNumbers();
  }

  // 右はし：ふだんは「ステージ」（続きを残して一覧へ。1回押し）。手数がなくなって止まったときだけ「おわる」（結果へ。2回押し）
  function syncEnd() {
    var stop = view.phase === 'stuck';
    if (dom.end && dom.end.hasAttribute('data-giveup') === stop) return;
    calm();
    dom.endBox.textContent = '';
    dom.end = el('button', Object.assign({ type: 'button', class: 'end', onclick: stop ? pressEnd : pressList }, stop ? { 'data-giveup': true, 'data-confirm': true } : { 'data-go': 'map' }), [
      el('span', { 'data-nowrap': true, text: stop ? words().end : words().list }),
    ]);
    dom.endBox.appendChild(dom.end);
  }

  // 6面めに入った：面の数の上に、小さな旗と「セーブ！」を重ねる（帯の並びは動かない。触れない）
  function drawSaved() {
    var flag = el('span', { class: 'saved-flag', 'aria-hidden': 'true' });
    flag.innerHTML = '<svg viewBox="0 0 14 18"><path class="f-pole" d="M1.500 1V18"/><path class="f-cloth" d="M2 1V11L13.500 6z"/></svg>';
    var node = el('div', { class: 'saved', 'data-saved-now': true, role: 'status' }, [flag, el('span', { 'data-nowrap': true, text: words().saved })]);
    dom.head.querySelector('.stat-stage').appendChild(node);
    return node;
  }

  // 新しい仕掛けがはじめて出る面の、1手めを動かすまで：れんぞくの数字の場所に、説明を1行。
  // key は、その仕掛けの数の幅が入っている、面の行の項目（ない行は0個）。はじめての面はそれぞれ違うので、2つが重なることはない。
  // タップとアイテムは手数に数えないので、まだ何も消していないことも見る（数字が出るときは、必ず消えている）
  var NOTES = [
    { key: 'walls', attr: 'data-wall-note', text: 'かべは とおれないよ' },
    { key: 'rainbow', attr: 'data-rainbow-note', text: 'にじは どこからでも だせるよ' },
  ];
  function isFirst(key) {
    var at = null;
    Dopa.config.islands.forEach(function (island, i) {
      island[view.mode].forEach(function (s, k) { if (!at && s[key] && s[key][1]) at = { island: i + 1, stage: k + 1 }; });
    });
    return Boolean(at) && view.island === at.island && view.stage === at.stage;
  }
  function syncNotes() {
    var fresh = view.phase === 'play' && !view.moves.used && !view.shards.stage;
    NOTES.forEach(function (n) {
      var old = dom.streak.querySelector('[' + n.attr + ']');
      var on = fresh && isFirst(n.key);
      if (old && !on) dom.streak.removeChild(old);
      if (!old && on) {
        old = el('div', { class: 'streak' }, [el('span', { 'data-nowrap': true, text: n.text })]);
        old.setAttribute(n.attr, '');
        dom.streak.appendChild(old);
      }
    });
  }

  function drawItems() {
    dom.items.textContent = '';
    view.items.forEach(function (item) {
      var count = item.infinite
        ? el('span', { class: 'count', 'aria-label': 'いくつでも' }, [kit.icon('infinite')])
        : el('span', { class: 'count', 'data-nowrap': true });
      dom.items.appendChild(
        el('button', { type: 'button', 'data-item': item.key, onclick: function () { pressItem(item.key); } }, [
          kit.icon(item.key),
          el('span', { class: 'item-label', 'data-nowrap': true, text: item.label }),
          count,
          el('span', { class: 'add', 'data-nowrap': true }),
        ]),
      );
    });
    dom.undo = null;
    if (words().undo) {
      dom.undo = el('button', { type: 'button', class: 'undo', 'data-undo': true, onclick: pressUndo }, [kit.icon('undo'), el('span', { class: 'item-label', 'data-nowrap': true, text: words().undo })]);
      dom.items.appendChild(dom.undo);
    }
    syncItems();
  }

  function syncNumbers() {
    dom.head.querySelector('.stat-left .stat-value').textContent = String(view.blocksLeft);
    if (!dom.moves) return;
    dom.moves.setAttribute('data-moves', view.moves.left);
    dom.moves.querySelector('.stat-value').textContent = String(view.moves.left);
    dom.moves.setAttribute('data-level', view.moves.level); // 色。消し切ったあとは 0（間に合ったことを責めない。D-044）
  }

  // アイテムで手数が足されたとき、「あと」の場所に「＋3」を出す（数字のすぐ左。ほかの字に重ならない）
  function showPlus(events) {
    events.forEach(function (e) {
      if (e.type !== 'movesChanged' || e.delta <= 0) return;
      var T = ui.timing();
      dom.moves.querySelectorAll('.plus').forEach(function (old) { dom.moves.removeChild(old); });
      var chip = el('span', { class: 'plus', 'data-nowrap': true, text: '＋' + e.delta });
      dom.moves.appendChild(chip);
      if (T.tick) animate(chip, [{ transform: 'scale(.3)' }, { transform: 'scale(1.3)', offset: 0.12 }, { transform: 'scale(1)', offset: 0.24 }, { transform: 'scale(1)' }], { duration: T.plus, easing: 'ease-out' });
      dropLater(chip, T.plus);
    });
  }

  // ---- 手数の警告（出さずに置いた手だけ。D-050） ----
  // 言葉は、れんぞくの数字の場所に出す（出さなかった手なので、数字はもうない）。次の1手で、すぐ消える
  function unwarn() {
    var old = dom.streak.querySelector('[data-warn]');
    if (old) dom.streak.removeChild(old);
    if (dom.moves) stopAnim(dom.moves);
  }
  function warn(low) {
    var T = ui.timing();
    var strong = low.level > 1;
    ui.sound.play('warn', { level: low.level });
    var k = strong ? 1.3 : 1.14;
    animate(dom.moves, [{ transform: 'scale(1)' }, { transform: 'scale(' + k + ')', offset: 0.3 }, { transform: 'scale(.96)', offset: 0.65 }, { transform: 'scale(1)' }], { duration: T.warn.hop[low.level - 1], easing: 'ease-out' });
    if (dom.shout) return; // ほめ言葉がまだ出ている：重ねない
    dom.streak.querySelectorAll('.streak').forEach(function (n) { dom.streak.removeChild(n); }); // 薄れていく途中の数字と重ねない
    var node = drawWarn(low);
    if (!strong) animate(node, [{ transform: 'scale(.8)', opacity: 0 }, { transform: 'scale(1.04)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)' }], { duration: T.banner });
    else animate(node, [{ transform: 'scale(.6)', opacity: 0 }, { transform: 'scale(1.06)', opacity: 1, offset: 0.35 }, { transform: 'translateX(-5px)', offset: 0.55 }, { transform: 'translateX(5px)', offset: 0.75 }, { transform: 'none' }], { duration: T.banner * 1.6 });
    dropLater(node, T.warn.show);
  }
  function drawWarn(low) {
    var w = words();
    var more = Dopa.config.items.map(function (i) { return i.stuckMoves; });
    var text = low.level < 2 ? w.warn : low.spare > 0 ? w.warnHard : low.spare < 0 ? w.warnItem.join(Math.min.apply(null, more)) : w.warnNone;
    var node = el('div', { class: 'warn', 'data-warn': low.level, role: 'status' }, [kit.icon('warn'), el('strong', { 'data-nowrap': true, text: text })]);
    dom.streak.appendChild(node);
    return node;
  }

  function syncItems() {
    view.items.forEach(function (item) {
      var node = dom.items.querySelector('[data-item="' + item.key + '"]');
      var on = held === item.key;
      node.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on && dir) node.setAttribute('data-dir', dir);
      else node.removeAttribute('data-dir');
      // 評価でもらったアイテムは、札に出るまで見せない
      var left = item.left - (card && !card.open && view.clear.item === item.key ? 1 : 0);
      node.disabled = !item.infinite && left === 0;
      if (!item.infinite) node.querySelector('.count').textContent = '×' + left;
      var add = node.querySelector('.add'); // 止まっているとき：使うと増える手数
      add.textContent = item.addMoves && item.helps ? '＋' + item.addMoves : '';
      node.classList.toggle('helps', item.helps);
      add.hidden = !add.textContent;
    });
    if (dom.undo) dom.undo.disabled = !view.canUndo;
    if (held) dom.root.setAttribute('data-held', held);
    else dom.root.removeAttribute('data-held');
  }

  function setState(next) {
    state = next;
    view = Dopa.engine.view(state);
    if (ui.app.state !== state) ui.app.changed(state);
    dom.app.setAttribute('data-phase', view.phase);
  }

  // ---- 操作をエンジンに渡す ----
  // hand：引いた手のようす { from: 見えていた位置, trail: まだ通っていない角, speed: 指の速さ }（引いたブロックだけ）
  function commit(action, hand) {
    var r = Dopa.engine.apply(state, action);
    var first = r.events[0];
    if (first.type === 'rejected') return false;
    if (first.type === 'tapBlocked') {
      showBlocked(first);
      return true;
    }
    if (beat) fire(beat); // 音の順が入れ替わらないように、前の合図を先に済ませる
    clearBlocked();
    unwarn();
    setState(r.state);
    if (view.phase === 'clear') card = { open: false, at: 0, hurry: false };
    var time = perform(r.events, hand || { from: null, trail: [], speed: 0 });
    syncNumbers();
    showPlus(r.events);
    syncOver();
    syncItems();
    syncNotes();
    syncStuck(action.type === 'undo');
    r.events.forEach(function (e) { if (e.type === 'movesLow') warn(e); });
    if (view.phase === 'over') at(time + ui.timing().over.wait, showOver); // 最後の1手が見えてから
    regrab();
    return true;
  }

  // ---- 持ち手数がなくなって止まったとき ----
  // れんぞくの数字の場所に知らせを出し、選べるもの（アイテム・もどす・おわる）を縁どる
  // quiet：もどして止まった所に帰ったとき。音は「もどす」だけにする
  function syncStuck(quiet) {
    var on = view.phase === 'stuck';
    var box = dom.streak.querySelector('[data-stuck]');
    dom.root.classList.toggle('choosing', on);
    syncEnd();
    if (!on) {
      if (box) dom.streak.removeChild(box);
      dom.root.classList.remove('note-later');
      return;
    }
    if (box) return;
    var w = words();
    var ways = [view.items.some(function (i) { return i.helps; }) ? w.items : null, view.canUndo ? w.undo : null, w.end].filter(Boolean);
    box = el('div', { class: 'stuck', 'data-stuck': true, role: 'status' }, [
      el('strong', { 'data-nowrap': true, text: w.stuck }),
      el('span', { 'data-nowrap': true, text: ways.join(w.or) + w.pick }),
    ]);
    dom.streak.appendChild(box);
    if (still) return;
    // 低い画面で、ほめ言葉と場所がぶつかるときは、ほめ言葉が消えてから出す（hush が呼ぶ）
    var later = Boolean(dom.shout) && dom.shout.getBoundingClientRect().bottom + LAYOUT.shoutEdge > box.getBoundingClientRect().top;
    dom.root.classList.toggle('note-later', later);
    if (!later) popStuck(box, quiet);
  }
  function popStuck(box, quiet) {
    animate(box, [{ transform: 'scale(.7)', opacity: 0 }, { transform: 'scale(1.05)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)', opacity: 1 }], { duration: ui.timing().banner });
    if (!quiet) ui.sound.play('stuck');
  }

  // ---- もう消し切れないとき（over）：「ここまで！」 ----
  // 盤は見せたまま、盤の上にわけを、アイテムの並びの場所に「1手もどす」と「けっかを見る」を出す。
  // もどせるときは選ぶまで待つ。もどせないとき（前の版の保存だけ。D-053）は、しばらくで結果へ進む
  function showOver() {
    if (view.phase !== 'over' || dom.over) return;
    var T = ui.timing();
    var w = words();
    calm();
    hush();
    syncSky(0);
    var openAt = still ? 0 : performance.now() + T.over.guard; // 盤の連打が、ボタンに届かないように
    var button = function (more, run, icon, text) {
      return el('button', Object.assign({ type: 'button', onclick: function () { if (performance.now() >= openAt) run(); } }, more), [icon ? kit.icon(icon) : null, el('span', { 'data-nowrap': true, text: text })]);
    };
    var note = el('div', { class: 'over-note', role: 'status' }, [
      el('p', { class: 'over-head' }, [el('strong', { 'data-nowrap': true, text: w.over }), el('span', { 'data-nowrap': true, text: w.overLeft + view.moves.left + w.unit })]),
      el('p', { class: 'over-why', 'data-nowrap': true }, [view.blocksLeft + w.overNeed[0], el('b', { text: view.moves.need + w.unit }), w.overNeed[1]]),
      view.items.some(function (i) { return i.left; }) ? el('p', { 'data-nowrap': true, text: w.overItem }) : null,
    ]);
    dom.over = el('div', { class: 'over', 'data-over': true }, [
      note,
      el('div', { class: 'over-ways' }, [
        view.canUndo ? button({ class: 'over-undo', 'data-undo': true }, pressUndo, 'undo', w.back) : null,
        button({ class: 'primary', 'data-primary': true, 'data-finish': true }, quit, null, w.result),
      ]),
    ]);
    dom.items.textContent = '';
    dom.undo = null;
    dom.root.classList.add('is-over');
    dom.root.appendChild(dom.over);
    fitNote();
    if (still) return;
    popStuck(note);
    ui.buzz('over');
    if (!view.canUndo) at(T.over.auto, quit);
  }
  // わけは、上の帯と盤のあいだに出す。見出しと行（1〜2）が入り、いちばん長い行が幅に収まる、いちばん大きな字にする
  function fitNote() {
    var note = dom.over.firstChild;
    var top = dom.stage.offsetTop + dom.board.offsetTop;
    var room = top - LAYOUT.pad - LAYOUT.head - LAYOUT.gap;
    var lines = (note.childNodes.length - 1) * 1.2;
    var size = Math.min(room / (1.6 + lines), (dom.root.clientWidth - 36) / 19);
    var head = Math.min(size * 2.2, room / 1.2 - size * lines / 1.2);
    var pad = Math.min(8, (room - head * 1.2 - size * lines) / 4);
    note.style.fontSize = size + 'px';
    note.style.bottom = dom.root.clientHeight - top + 3 + pad / 2 + 'px';
    note.style.padding = pad + 'px 12px';
    note.firstChild.firstChild.style.fontSize = head + 'px';
  }
  // もどして続けられるようになった：札を片付け、アイテムの並びを出し直す
  function syncOver() {
    if (!dom.over || view.phase === 'over') return;
    dom.root.removeChild(dom.over);
    dom.over = null;
    dom.root.classList.remove('is-over');
    drawItems();
  }

  // 止まっているのに盤を触った：知らせがはねて、もう一度えらぶことを伝える
  function remind() {
    var T = ui.timing();
    animate(dom.root.querySelector('[data-stuck], .over-note'), [{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: T.tick });
    ui.sound.play('no');
  }

  // 出ていく・壊れるブロックを、盤から見送り中に移す。盤に残すのは view にあるものだけ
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
    // 面の最後のブロックが消えた。評価の札は、必ずこのあと
    if (view.phase === 'clear' && !ghosts) clearing = at(Math.max(ui.timing().clearWait, clearAt - performance.now()), showClear);
  }

  // イベントを見せる。最後の1手が見え終わる（置く・抜ける・壊れる）までの時間を返す
  function perform(events, hand) {
    var of = function (type) { return events.filter(function (e) { return e.type === type; }); };
    var moved = of('blockMoved')[0];
    var out = of('blockOut')[0];
    var used = of('itemUsed')[0];
    var time = 0;
    if (view.phase === 'clear') hush(); // 評価の言葉と紛れないように、前のほめ言葉を片付ける
    if (out) time = launch(out, moved, hand);
    else if (moved) time = land(moved, hand);
    if (of('undone').length) rewind();
    blow = null;
    if (used) time = strike(used, of('blockBroken'));
    if (out || used) armHint();
    syncStreak(out);
    clearAt = performance.now() + time + ui.timing().clearWait;
    return time;
  }

  // マスに吸い付く
  function land(moved, hand) {
    var node = nodes[moved.id];
    var block = view.board.blocks.filter(function (b) { return b.id === moved.id; })[0];
    markPlace(node, block);
    node.style.transform = '';
    var way = hand.from ? homeward(block, hand.from, 0.55) : [shift(0, 0)];
    if (way.length < 2) way[0].easing = 'cubic-bezier(.2,.8,.4,1)';
    animate(node, way.concat([Object.assign({ offset: 0.55 }, shift(0, 0, 'scale(1.04,.96)')), shift(0, 0)]), { duration: ui.timing().settle });
    ui.sound.play('land');
    return ui.timing().settle;
  }

  // もどした手がアイテムだった：まだ見せていない爆発（音・輪・破片）を取りやめる
  function callOff() {
    if (!blow) return;
    blow.jobs.forEach(cancel);
    if (blow.tool.parentNode) blow.tool.parentNode.removeChild(blow.tool);
    blow.targets.forEach(function (t) { if (t.parentNode) gone(t); });
  }

  // 1手もどす：盤を view に合わせる。出たブロックは元のマスにふくらんで帰り、置いたブロックは前のマスへ滑る
  function rewind() {
    var ms = ui.timing().back;
    callOff();
    var box = dom.streak.querySelector('[data-streak]');
    hush();
    ui.party.clear();
    if (box) {
      stopAnim(box);
      box.classList.remove('big');
    }
    dom.fx.querySelectorAll('.label').forEach(function (n) { dom.fx.removeChild(n); });
    if (dom.moves) dom.moves.querySelectorAll('.plus').forEach(function (n) { dom.moves.removeChild(n); }); // もどしたアイテムの「＋3」
    view.board.blocks.forEach(function (b) {
      var node = nodes[b.id];
      if (!node) {
        // まだ飛んでいる途中なら、その姿は消す（砕けさせない）
        dom.inner.querySelectorAll('[data-ghost="' + b.id + '"]').forEach(function (g) { g.classList.add('recalled'); });
        node = nodes[b.id] = drawBlock(b);
        dom.inner.insertBefore(node, dom.aim);
        animate(node, [{ transform: 'scale(.3)', opacity: 0.4 }, { transform: 'scale(1.1)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)' }], { duration: ms, easing: 'ease-out' });
        return;
      }
      var dx = Number(node.getAttribute('data-x')) - b.x;
      var dy = Number(node.getAttribute('data-y')) - b.y;
      if (!dx && !dy) return;
      markPlace(node, b);
      animate(node, [shift(dx, dy), shift(0, 0)], { duration: ms, easing: 'cubic-bezier(.2,.8,.4,1)' });
    });
    ui.sound.play('undo');
  }

  // 出口を抜ける。いま見えている位置から、指の（タップなら走った）勢いのまままっすぐ外へ出て、盤の外で砕ける。
  // 砕けるまでの時間を返す
  var OUTWARD = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
  function launch(e, moved, hand) {
    var T = ui.timing();
    var node = sendOff(e.id);
    var way = OUTWARD[e.side];
    var tapped = moved.by === 'tap';
    var spots = tapped ? moved.path.slice() : hand.trail.slice(); // 出口の前まで
    if (hand.from) {
      if (tapped) spots[0] = hand.from;
      else spots.unshift(hand.from);
    }
    if (!spots.length) spots.push(e);
    // 出口の列（行）から少しずれていたら、進みながら合わせる
    var last = spots[spots.length - 1];
    var ahead = Math.max(0, (last.x - e.x) * way[0] + (last.y - e.y) * way[1]);
    if (Math.abs(way[0] ? last.y - e.y : last.x - e.x) > 0.01) {
      ahead += 0.15;
      spots.push({ x: e.x + way[0] * ahead, y: e.y + way[1] * ahead });
    }
    spots.push(e.out);
    var length = [0];
    for (var i = 1; i < spots.length; i++) length.push(length[i - 1] + far(spots[i - 1], spots[i]));
    var total = length[length.length - 1];
    var inside = total - far(e, e.out); // 出口に着くまで

    var ms = tapped
      ? Math.max(T.outMin, Math.min(T.runMax, total * T.runCell))
      : Math.max(T.outMin, Math.min(T.outMax, (total / Math.max(FEEL.flyMin, Math.min(FEEL.flyMax, hand.speed))) * 1000));
    if (e.last) ms = T.lastOut;
    lastSpot = { x: way[0] ? (way[0] < 0 ? 0 : view.board.w) : e.x + e.w / 2, y: way[1] ? (way[1] < 0 ? 0 : view.board.h) : e.y + e.h / 2 };
    stopAnim(node);
    markPlace(node, e);
    node.style.transform = '';
    node.classList.add('leaving');
    var stretch = way[0] ? 'scale(1.06,.96)' : 'scale(.96,1.06)';
    animate(node, spots.map(function (p, k) {
      return Object.assign({ offset: length[k] / total }, shift(p.x - e.x, p.y - e.y, k ? stretch : 'scale(1.03)'));
    }), { duration: ms, easing: e.last ? 'cubic-bezier(.75,0,.9,.55)' : tapped ? 'cubic-bezier(.45,0,.85,.7)' : 'linear', fill: 'forwards' });

    // 出た合図（音・出口・祝い）。引いて押し出したときは、その場で鳴る
    beat = at(tapped ? (ms * inside) / total : 0, function () {
      beat = null;
      var call = ui.callOf(e.n);
      ui.sound.play('pop', { n: e.n, last: e.last, size: e.w * e.h });
      if (call) ui.sound.play('call', { look: call.look, n: e.n });
      ui.buzz(e.last ? 'last' : e.big ? 'big' : 'out');
      bump(e);
      if (e.big) cheer(!call);
      if (call) shoutOut(call);
    });
    if (!tapped) fire(beat);
    at(ms, function () {
      gone(node);
      if (node.classList.contains('recalled')) return;
      var edge = way[0] ? { x: way[0] < 0 ? -0.35 : view.board.w + 0.35, y: e.y, w: 0, h: e.h } : { x: e.x, y: way[1] < 0 ? -0.35 : view.board.h + 0.35, w: e.w, h: 0 };
      burst(dom.fx, edge, { color: e.color, count: T.bits + e.w * e.h * 2 + Math.min(8, e.n), power: e.last ? 1.8 : 1 + Math.min(8, e.n) * 0.06, way: way });
    });
    return ms;
  }

  // ブロックが抜けた出口がはねて、輪が広がり、しずくが散る。数が浮かび、光の玉がれんぞくの数字へ飛ぶ。
  // 出口・輪・玉は、出た出口の色（にじは、e.exit に付いてくる）
  function bump(e) {
    var T = ui.timing();
    var way = OUTWARD[e.side];
    var color = e.exit || e.color;
    animate(dom.inner.querySelector('[data-exit="' + color + '"]'), [{ transform: 'scale(1)' }, { transform: 'scale(1.18)', filter: 'brightness(1.35)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: T.bump });
    var gate = way[0] ? { x: way[0] < 0 ? 0 : view.board.w, y: e.y, w: 0, h: e.h } : { x: e.x, y: way[1] < 0 ? 0 : view.board.h, w: e.w, h: 0 };
    burst(dom.fx, gate, { color: e.color, count: Math.ceil(T.bits / 2), power: 0.7, way: way });
    var spot = { x: gate.x + gate.w / 2, y: gate.y + gate.h / 2 };
    splash(spot, color, 1.2 + Math.max(e.w, e.h) * 0.6);
    if (e.n > 1) label(spot, e.n, way);
    orbs(spot, color);
  }

  // fx に1つ置いて動かし、終わったら消す
  function flyer(cls, color, b, frames, opts) {
    var node = place(el('span', { class: cls, 'data-color': color }), b);
    dom.fx.appendChild(node);
    animate(node, frames, Object.assign({ fill: 'both' }, opts));
    dropLater(node, opts.duration + (opts.delay || 0));
    return node;
  }

  function splash(p, color, size) {
    var ms = ui.timing().splash;
    if (still || !ms) return;
    var box = { x: p.x - size / 2, y: p.y - size / 2, w: size, h: size };
    flyer('splash', color, box, [{ transform: 'scale(.25)', opacity: 1 }, { transform: 'scale(1.5)', opacity: 0 }], { duration: ms, easing: 'cubic-bezier(.1,.7,.4,1)' });
  }

  // 出たところに「3 れんぞく！」。盤の内側へ少し入れて、画面からはみ出さないようにする
  function label(p, n, way) {
    var ms = ui.timing().label;
    if (still || !ms) return;
    dom.fx.querySelectorAll('.label').forEach(function (old) { dom.fx.removeChild(old); });
    var x = Math.max(1.4, Math.min(view.board.w - 1.4, p.x - way[0] * 1.4));
    var y = Math.max(0.5, Math.min(view.board.h - 0.5, p.y - way[1] * 0.5));
    var node = flyer('label', null, { x: x - 1.4, y: y - 0.4, w: 2.8, h: 0.8 }, [
      Object.assign({ opacity: 1, easing: 'cubic-bezier(.2,1.6,.5,1)' }, shift(0, 0, 'scale(.4)')),
      Object.assign({ opacity: 1, offset: 0.25 }, shift(0, -0.1, 'scale(1.1)')),
      Object.assign({ opacity: 1, offset: 0.7 }, shift(0, -0.35, 'scale(1)')),
      Object.assign({ opacity: 0 }, shift(0, -0.8, 'scale(1)')),
    ], { duration: ms });
    node.appendChild(el('b', { text: String(n) }));
    node.appendChild(doc.createTextNode(words().streak + '！'));
  }

  // 光の玉。れんぞくの数字（盤の上のまん中）へ、弧を描いて吸いこまれる
  function orbs(p, color) {
    var ms = ui.timing().orb;
    if (still || !ms) return;
    var dx = view.board.w / 2 - p.x;
    var dy = -(fit.wall + LAYOUT.gap + fit.streak * 0.4) / fit.cell - p.y;
    var side = p.x < view.board.w / 2 ? -1 : 1;
    [0.62, 0.46, 0.34, 0.24].forEach(function (size, i) {
      flyer('orb', color, { x: p.x - size / 2, y: p.y - size / 2, w: size, h: size }, [
        Object.assign({ opacity: 1 }, shift(0, 0, 'scale(.5)')),
        Object.assign({ opacity: 1, offset: 0.45 }, shift(dx * 0.3 + side * 0.5, dy * 0.5, 'scale(1.2)')),
        Object.assign({ opacity: 0.9 }, shift(dx, dy, 'scale(.7)')),
      ], { duration: ms, delay: i * 28, easing: 'cubic-bezier(.45,.1,.8,.6)' });
    });
  }

  // ---- かけ声（れんぞく9個めから。言葉は src/ui/calls.js、画面全体の演出は src/ui/party.js） ----
  // 山のときは、字が出口から飛び出して盤に一瞬だけ透けて重なり、すぐ、れんぞくの数字の上に落ち着く。操作は止めない。
  // 面の最後の1個では、字は出さない（すぐあとの評価の言葉と紛れる）。飾りと音は出す
  function shoutOut(call) {
    hush();
    var lead = ui.party.call(call, { spot: onScreen(lastSpot), box: boardBox(), word: view.phase !== 'clear', wide: wideEnough(call) });
    if (view.phase !== 'clear') shoutWord(call, lead);
  }
  // いつもの場所の字だけで、画面の幅いっぱいになっているか
  function wideEnough(call) {
    if (dom.root.classList.contains('shout-side')) return false;
    var room = dom.root.clientWidth - LAYOUT.pad * 2;
    return Math.min(parseFloat(dom.root.style.getPropertyValue('--shout-max')) * call.text.length, room) >= room * LAYOUT.wide;
  }
  // 盤のマス → #app の中の点（px）
  function onScreen(p) {
    var r = dom.inner.getBoundingClientRect();
    var o = dom.app.getBoundingClientRect();
    return { x: r.left - o.left + p.x * fit.cell, y: r.top - o.top + p.y * fit.cell };
  }
  function boardBox() {
    var r = dom.board.getBoundingClientRect();
    var o = dom.app.getBoundingClientRect();
    return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height };
  }

  // lead：大きな字が盤に重なっているあいだ、待つ長さ（出ている長さの合計は変わらない）
  function shoutWord(call, lead) {
    var T = ui.timing();
    drawShout(call);
    var letters = dom.shout.childNodes;
    var wait = lead * 0.75;
    for (var i = 0; i < letters.length; i++) {
      animate(letters[i], [
        { transform: 'translateY(60%) scale(.2)', opacity: 0, easing: 'cubic-bezier(.2,1.5,.4,1)' },
        { transform: 'translateY(-12%) scale(1.18)', opacity: 1, offset: 0.24 },
        { transform: 'translateY(0) scale(1)', opacity: 1, offset: 0.4 },
        { transform: 'translateY(0) scale(1)', opacity: 1, offset: 0.8 },
        { transform: 'translateY(-30%) scale(1)', opacity: 0 },
      ], { duration: T.letter ? T.shout - wait : 0, delay: wait + i * T.letter, fill: 'both' });
    }
    var node = dom.shout;
    at(T.shout + letters.length * T.letter, function () { if (dom.shout === node) hush(); });
  }
  function drawShout(call) {
    dom.shout = el('div', { class: 'shout', 'data-shout': call.look, 'aria-hidden': 'true' }, call.text.split('').map(function (c) { return el('span', { text: c }); }));
    dom.shout.style.setProperty('--n', call.text.length);
    dom.streak.appendChild(dom.shout);
  }
  function hush() {
    ui.party.hush();
    if (dom.shout && dom.shout.parentNode) dom.shout.parentNode.removeChild(dom.shout);
    dom.shout = null;
    if (!dom.root.classList.contains('note-later')) return;
    dom.root.classList.remove('note-later');
    if (view.phase === 'stuck') popStuck(dom.streak.querySelector('[data-stuck]')); // 先に「もどす」などで進んでいたら、知らせも音も出さない
  }

  // しずくが飛び散って、落ちる。from：飛び始める範囲（マス）。way があれば出口の外側で、画面の端で切れないように盤の側へはね返す。
  // にじは、ふつうの色を順に使う
  function burst(box, from, o) {
    var T = ui.timing();
    if (still || !T.burst || box.childNodes.length > 150) return;
    var way = o.way || [0, 0];
    var colors = o.color === Dopa.config.rainbow.key ? Dopa.config.colors.map(function (c) { return c.key; }) : [o.color];
    for (var i = 0; i < o.count; i++) {
      var size = 0.16 + Math.random() * Math.random() * 0.34;
      var turn = Math.random() * Math.PI * 2;
      var reach = (0.5 + Math.random() * 1.1) * o.power;
      var dx = Math.cos(turn) * reach * (way[0] ? 0.6 : 1.1) - way[0] * Math.random() * 1.3 * o.power;
      var dy = Math.sin(turn) * reach * 0.7 - way[1] * Math.random() * 0.8 * o.power;
      var lift = (0.3 + Math.random() * 0.8) * o.power; // 跳ね上がってから落ちる
      var bit = place(el('span', { class: 'bit drop', 'data-color': colors[i % colors.length] }), { x: from.x + Math.random() * from.w - size / 2, y: from.y + Math.random() * from.h - size / 2, w: size, h: size });
      box.appendChild(bit);
      animate(bit, [
        Object.assign({ opacity: 1, easing: 'cubic-bezier(.15,.75,.5,1)' }, shift(0, 0, 'scale(1.3)')),
        Object.assign({ opacity: 1, offset: 0.42, easing: 'cubic-bezier(.5,0,.9,.6)' }, shift(dx * 0.7, dy - lift, 'scale(1)')),
        Object.assign({ opacity: 0.9 }, shift(dx, dy + 1.3 * o.power, 'scale(.35)')),
      ], { duration: T.burst * (0.8 + Math.random() * 0.4), fill: 'forwards' });
      dropLater(bit, T.burst * 1.2);
    }
  }
  function dropLater(node, ms) {
    at(ms, function () { if (node.parentNode) node.parentNode.removeChild(node); });
  }

  // アイテム：ためて、破裂する。面の最後の1個は、一瞬ふくらんでからはじける。全部壊れるまでの時間を返す
  function strike(used, broken) {
    var T = ui.timing();
    var ms = T.fuse[used.item];
    lastSpot = { x: used.x + 0.5, y: used.y + 0.5 };
    var node = place(el('span', { class: 'tool tool-' + used.item }, [kit.icon(used.item)]), { x: used.x, y: used.y, w: 1, h: 1 });
    if (used.dir) node.setAttribute('data-dir', used.dir);
    dom.fx.appendChild(node);
    if (used.item === 'hammer') {
      animate(node, [{ transform: 'translate(40%,-40%) rotate(20deg)' }, { transform: 'translate(50%,-60%) rotate(50deg)', offset: 0.55 }, { transform: 'translate(10%,-10%) rotate(-25deg)' }], { duration: ms, fill: 'forwards' });
    } else if (used.item === 'rocket') {
      // 小刻みにふるえながら、ふくらむ
      animate(node, [0, 5, -6, 7, -8, 0].map(function (x, i) { return { transform: 'translate(' + (used.dir === 'col' ? x : 0) + '%,' + (used.dir === 'col' ? 0 : x) + '%) scale(' + (0.7 + i * 0.16) + ')' }; }), { duration: ms, fill: 'forwards' });
    } else {
      animate(node, [{ transform: 'scale(.6)' }, { transform: 'scale(1.5)', offset: 0.7 }, { transform: 'scale(1.2)' }], { duration: ms, fill: 'forwards' });
    }
    dropLater(node, ms);
    var targets = broken.map(function (e) { return sendOff(e.id); });
    var mine = (blow = { tool: node, targets: targets, jobs: [] });
    var then = function (wait, run) { mine.jobs.push(at(wait, run)); };
    targets.forEach(function (t) {
      t.classList.add('leaving');
      animate(t, [{ transform: 'scale(1)' }, { transform: 'scale(.86)' }], { duration: ms, easing: 'ease-out', fill: 'forwards' });
    });
    ui.sound.play('charge', { ms: ms });
    // ロケットは、通ったところから順に壊れる。ほかは一度に壊れる
    var waits = broken.map(function (e) {
      if (used.item !== 'rocket') return 0;
      return (used.dir === 'col' ? gap(used.y, e.y, e.h) : gap(used.x, e.x, e.w)) * T.sweep;
    });
    then(ms, function () {
      ui.sound.play(used.item);
      ui.buzz(used.item);
      if (used.item === 'bomb') blastRing(used);
      if (used.item === 'rocket') blastOff(used);
      broken.forEach(function (e, i) {
        var hit = function () {
          if (!e.last) {
            crack(e, targets[i], 1);
            return;
          }
          animate(targets[i], [{ transform: 'scale(.86)' }, { transform: 'scale(1.25)' }], { duration: T.lastBreak, easing: 'cubic-bezier(.2,.7,.5,1)', fill: 'forwards' });
          at(T.lastBreak, function () { crack(e, targets[i], 1.7); });
        };
        if (waits[i]) then(waits[i], hit);
        else hit();
      });
    });
    return ms + Math.max.apply(null, waits) + (broken.some(function (e) { return e.last; }) ? T.lastBreak : 0);
  }

  // マス at から、start から len マスの範囲まで、何マス離れているか（中なら0）
  function gap(at, start, len) { return Math.max(0, start - at, at - (start + len - 1)); }

  // ロケットが2つに分かれて、列の両端へ抜ける。通ったところが光って消える
  function blastOff(used) {
    var T = ui.timing();
    if (still || !T.sweep) return;
    var col = used.dir === 'col';
    var area = Dopa.board.area(view.board, used.item, used);
    var origin = col ? '50% ' + ((used.y + 0.5) / area.h) * 100 + '%' : ((used.x + 0.5) / area.w) * 100 + '% 50%';
    var thin = function (k, wide) { return { transform: col ? 'scale(' + wide + ',' + k + ')' : 'scale(' + k + ',' + wide + ')' }; };
    var beam = place(el('span', { class: 'beam', 'data-dir': used.dir }), area);
    beam.style.transformOrigin = origin;
    dom.fx.appendChild(beam);
    animate(beam, [Object.assign({ opacity: 1 }, thin(0.1, 0.9)), Object.assign({ opacity: 1, offset: 0.4 }, thin(1, 0.8)), Object.assign({ opacity: 0 }, thin(1, 0.05))], { duration: T.ring, easing: 'ease-out', fill: 'forwards' });
    dropLater(beam, T.ring);
    [-1, 1].forEach(function (way) {
      var cells = way < 0 ? (col ? used.y : used.x) + 0.6 : (col ? area.h - used.y : area.w - used.x) - 0.4; // 枠のところまで
      var node = place(el('span', { class: 'tool tool-rocket', 'data-dir': used.dir, 'data-way': way }, [kit.icon('rocket')]), { x: used.x, y: used.y, w: 1, h: 1 });
      dom.fx.appendChild(node);
      var ms = Math.max(1, cells) * T.sweep;
      animate(node, [Object.assign({ opacity: 1 }, shift(0, 0, 'scale(1.3)')), Object.assign({ opacity: 1, offset: 0.8 }, shift(col ? 0 : way * cells * 0.8, col ? way * cells * 0.8 : 0, 'scale(1.3)')), Object.assign({ opacity: 0 }, shift(col ? 0 : way * cells, col ? way * cells : 0, 'scale(1.1)'))], { duration: ms, easing: 'linear', fill: 'forwards' });
      dropLater(node, ms);
    });
    shake();
  }

  function crack(e, node, power) {
    gone(node);
    burst(dom.fx, e, { color: e.color, count: ui.timing().bits + e.w * e.h * 2, power: power });
  }

  function blastRing(used) {
    var ms = ui.timing().ring;
    if (!ms) return;
    var ring = place(el('span', { class: 'ring' }), { x: used.x, y: used.y, w: 1, h: 1 });
    dom.fx.appendChild(ring);
    animate(ring, [{ transform: 'scale(.6)', opacity: 0.9 }, { transform: 'scale(4.2)', opacity: 0 }], { duration: ms, easing: 'ease-out', fill: 'forwards' });
    dropLater(ring, ms);
    shake();
  }

  // 数字と盤をいっしょに揺らす（盤だけを揺らすと、数字に重なる）
  function shake() { shakeOne(dom.stage); }
  function shakeOne(node) {
    var T = ui.timing();
    var p = T.shakePx;
    if (!p) return;
    animate(node, [0, p, -p, p * 0.6, -p * 0.4, 0].map(function (x, i) { return { transform: 'translate(' + x + 'px,' + (i % 2 ? -x / 2 : x / 2) + 'px)' }; }), { duration: T.shake });
  }

  // ---- 「○ れんぞく」 ----
  // 数は view.streak.now をそのまま出す。out：いま出た blockOut（なければ、数字ははねない）
  function syncStreak(out) {
    var T = ui.timing();
    var n = view.streak.now;
    syncSky(n);
    var box = dom.streak.querySelector('[data-streak]');
    if (n < 2) {
      if (!box) return;
      // 途切れた。静かに薄れる
      box.removeAttribute('data-streak');
      animate(box, [{ opacity: 1 }, { opacity: 0 }], { duration: T.fade, easing: 'ease-out', fill: 'forwards' });
      dropLater(box, T.fade);
      return;
    }
    if (!box) {
      dom.streak.textContent = '';
      box = el('div', { class: 'streak', 'aria-hidden': 'true' }, [el('b', {}), el('span', { 'data-nowrap': true, text: words().streak })]);
      dom.streak.appendChild(box);
    }
    box.setAttribute('data-streak', n);
    box.firstChild.textContent = String(n);
    if (!out) return;
    var big = out.big && !ui.callOf(n); // かけ声があるときは、字に重ならないように、ふくらまない
    box.classList.toggle('big', big);
    if (!big) animate(box, [{ transform: 'scale(1.2)' }, { transform: 'scale(1)' }], { duration: T.tick, easing: 'ease-out' });
  }

  // かけ声が続いているあいだ、盤のうしろが光る
  function syncSky(n) {
    var call = ui.callOf(n);
    if (call) dom.root.setAttribute('data-call', call.look);
    else dom.root.removeAttribute('data-call');
    dom.sky.classList.toggle('turning', Boolean(call) && !still && ui.timing().sky);
  }

  // 5の倍数の祝い。操作は止めない。ring：祝いの音を鳴らし、数字もふくらませる（かけ声があるときは、その字と音にゆずる）
  function cheer(ring) {
    var T = ui.timing();
    var box = dom.streak.querySelector('[data-streak]');
    if (ring) ui.sound.play('big');
    if (!box) return;
    if (ring) animate(box, [{ transform: 'scale(.8)' }, { transform: 'scale(1.45)', offset: 0.3, easing: 'ease-out' }, { transform: 'scale(1.3)', offset: 0.6, easing: 'ease-in' }, { transform: 'scale(1)' }], { duration: T.cheer });
    shake();
    var row = { x: dom.streak.clientWidth / fit.cell / 2 - 1.2, y: 0.3, w: 2.4, h: 0.2 };
    Dopa.config.colors.forEach(function (c) { burst(dom.streak, row, { color: c.key, count: T.bits, power: 1.6, way: [0, -1] }); });
  }

  // ---- 出られないとき ----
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

  // 押したブロックだけが揺れて、ふちが付く。じゃまなブロックが光る
  function showBlocked(e) {
    refuse(e.id, ui.timing().blocked);
    e.blockers.forEach(function (id) { nodes[id].setAttribute('data-blocker', ''); });
  }

  function refuse(id, ms) {
    clearBlocked();
    nodes[id].classList.add('pressed');
    wiggle(nodes[id]);
    ui.sound.play('no');
    blockedOff = setTimeout(still ? function () {} : clearBlocked, ms);
  }

  // ---- 面の終わり ----
  // 評価の札。評価の言葉 → 連発と残った手数の数え上げ → スコア → かけら、の順に出る。
  // 評価・割合・点・もらったアイテムは view.clear が決めたもので、画面は数えて見せるだけ
  var STEPS = ['combo', 'moves', 'score', 'shards'];
  function showClear() {
    var T = ui.timing();
    ui.sound.play('clear', { grade: view.clear.grade });
    var lead = T.cardLead[view.clear.grade];
    drawCard();
    animate(dom.card, [{ transform: 'scale(.6)', opacity: 0 }, { transform: 'scale(1.08)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }], { duration: T.banner, delay: lead, fill: 'backwards' });
    if (T.show) gradeShow();
    STEPS.forEach(function (step) { at(lead + T.cardStep[step], function () { reveal(step); }); });
    at(lead + T.cardOpen, openCard);
  }

  // 評価ごとの演出。評価の言葉が画面いっぱいに出て、札の頭へ吸いこまれる（中身は src/ui/party.js の GRADES）。
  // 早く次の面へ進むと、予約（at）は切られ、goNext が層を消す
  function gradeShow() {
    var c = view.clear;
    var box = boardBox();
    ui.party.grade(c.grade, ui.linesOf(c.label), { spot: onScreen(lastSpot || { x: view.board.w / 2, y: view.board.h / 2 }), box: box, card: { x: box.x + box.w / 2, y: box.y + box.h / 2 } });
    if (still) return;
    if (c.grade === 'best') dom.sky.classList.toggle('turning', ui.timing().sky);
    // 札は揺らさない（数字を読みやすいまま）
    if (c.grade === 'best' || c.grade === 'great') [dom.head, dom.streak, dom.board.firstChild, dom.inner, dom.items].forEach(shakeOne);
  }

  // 数えて見せる数。step：いつ出るか、to：最後の数、mark：目印（data-…）、before：前に付ける字、bar：いっしょに埋まる棒
  function counter(step, to, more) {
    var c = Object.assign({ step: step, to: to, node: el('b', {}) }, more);
    dom.counts.push(c);
    setCount(c, 0);
    return c.node;
  }
  function setCount(c, k) {
    var n = Math.round(c.to * k);
    c.node.textContent = (c.before || '') + kit.number(n);
    if (c.mark) c.node.setAttribute(c.mark, n);
    if (c.bar) c.bar.style.setProperty('--share', c.share * k);
  }

  // 連発・残った手数の1枚：言葉、数、5つに分かれた棒（割合）、点
  function tile(step, o) {
    // badge：棒の代わりに出す言葉（ギリギリでまにあった手数。少なさを棒で見せない。点がなければ「＋0」も見せない）
    var bar = o.badge ? el('p', { class: 'tile-badge', 'data-nowrap': true, text: o.badge }) : kit.bar(0);
    var more = { mark: o.mark, bar: o.badge ? null : bar, share: o.share };
    return el('div', { class: 'tile tile-' + step + (o.share === 1 ? ' full' : ''), 'data-step': step }, [
      el('p', { class: 'tile-name', 'data-nowrap': true, text: o.name }),
      el('p', { class: 'tile-count', 'data-nowrap': true }, [' ', counter(step, o.count, more), o.unit]),
      bar,
      el('p', { class: 'tile-points', 'data-nowrap': true }, [o.badge && !o.points ? '\u00a0' : counter(step, o.points, { before: '＋' })]),
    ]);
  }

  function drawCard() {
    var w = words();
    var c = view.clear;
    dom.counts = [];
    var gift = c.item && view.items.filter(function (i) { return i.key === c.item; })[0];
    var full = !gift && w.full && c.grade === Dopa.config.rating.itemFor; // いっぱいで、もらえなかった
    dom.card = el('div', { class: 'card', 'data-grade': c.grade }, [
      el('div', { class: 'card-stars', 'data-stage-stars': c.stars, 'data-crown': c.crown, role: 'img', 'aria-label': '★' + c.stars }, [kit.stars(c.stars), c.crown ? ui.finale.crown() : null]),
      el('div', { class: 'card-head' }, [
        el('strong', { 'data-nowrap': true, text: c.label }),
        el('p', { 'data-nowrap': true, text: ui.gradeCallOf(c.grade) }),
      ]),
      el('div', { class: 'tiles' }, [
        tile('combo', { name: w.here, count: c.combo, unit: w.count + ' ' + w.streak, mark: 'data-combo', share: c.comboShare, points: c.points.combo }),
        c.movesLeft === null ? null : el('span', { class: 'tiles-plus', 'data-step': 'moves', text: '＋' }),
        c.movesLeft === null ? null : tile('moves', { name: w.rest, count: c.movesLeft, unit: w.unit, mark: 'data-left', share: c.movesShare, points: c.points.moves, badge: c.grade === 'close' ? w.safe : null }),
      ]),
      el('p', { class: 'card-score', 'data-step': 'score', 'data-nowrap': true }, [el('span', { text: w.score }), counter('score', c.score, { mark: 'data-score' })]),
      el('p', { class: 'card-shards', 'data-step': 'shards', 'data-nowrap': true }, [w.shards + ' ' + c.shards + ' ×' + c.multiplier + ' ＝ ', el('b', { text: String(c.gained) })]),
      gift ? el('p', { class: 'card-gift', 'data-step': 'shards', 'data-gift': gift.key, 'data-nowrap': true }, [kit.icon(gift.key), el('span', { text: gift.label + w.got })]) : null,
      full ? el('p', { class: 'card-gift', 'data-step': 'shards', 'data-nowrap': true, text: w.full }) : null,
      el('p', { class: 'card-total', 'data-step': 'shards', 'data-nowrap': true }, [w.total + ' ', el('b', { text: kit.number(Dopa.progress.addStars(ui.saved.data.progress, state).islandScore) })]),
      el('p', { class: 'card-tap', 'data-nowrap': true, text: w.next }),
    ]);
    dom.root.setAttribute('data-clear', c.grade);
    dom.board.appendChild(dom.card);
  }

  // 札の1段を出して、その数を数え上げる
  function reveal(step) {
    if (card.open) return;
    var T = ui.timing();
    show(step);
    var from = performance.now();
    var tick = function () {
      if (card.open) return;
      var k = T.cardCount ? Math.min(1, (performance.now() - from) / T.cardCount) : 1;
      dom.counts.forEach(function (c) { if (c.step === step) setCount(c, k); });
      if (k < 1) at(16, tick);
    };
    tick();
  }
  function show(step) {
    dom.card.querySelectorAll('[data-step="' + step + '"]').forEach(function (n) { n.classList.add('on'); });
  }

  // 全部出そろった：数は最後の数になり、もらったアイテムが並びの数に入る
  function openCard() {
    if (card.open) return;
    var T = ui.timing();
    var c = view.clear;
    card.open = true;
    card.at = performance.now();
    STEPS.forEach(show);
    dom.counts.forEach(function (n) { setCount(n, 1); });
    dom.card.classList.add('open');
    syncItems();
    if (still) return;
    if (dom.card.dopaAnim && dom.card.dopaAnim.playState !== 'finished') { // 早く押された：大きな字の途中でも、札をすぐ見せる
      stopAnim(dom.card);
      ui.party.hush();
    }
    ui.sound.play('hit', { multiplier: c.multiplier, item: c.item, big: c.grade === 'best' });
    if (T.cardPop) animate(dom.card.querySelector('[data-score]'), [{ transform: 'scale(1)' }, { transform: 'scale(1.25)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: T.cardPop, easing: 'ease-out' });
    if (c.item) animate(dom.items.querySelector('[data-item="' + c.item + '"]'), [{ transform: 'translateY(0)' }, { transform: 'translateY(-10px) scale(1.06)', offset: 0.35 }, { transform: 'translateY(0)' }], { duration: T.cardPop * 2 });
    at(T.cardShow[c.grade], goNext);
  }

  // 面の終わりに押した：数え上げの途中なら全部出し、出そろっていれば次の面へ。最後の1個が飛んでいるあいだは、切らずに待つ
  function onClear() {
    if (!dom.card) {
      if (clearing) fire(clearing);
      return;
    }
    if (!card.open) {
      openCard();
      return;
    }
    var wait = card.at + ui.timing().cardSeen[view.clear.grade] - performance.now();
    if (wait <= 0) goNext();
    else if (!card.hurry) {
      card.hurry = true; // 連打でも、評価とスコアは少しだけ見せてから進む
      at(wait, goNext);
    }
  }

  function goNext() {
    if (view.phase !== 'clear') return;
    clearJobs();
    ui.party.clear();
    beat = null;
    clearing = null;
    blow = null;
    card = null;
    ghosts = 0;
    dropPointers();
    held = null;
    dir = null;
    dom.root.removeAttribute('data-clear');
    syncSky(view.streak.now);
    dom.streak.querySelectorAll('.bit, .streak:not([data-streak])').forEach(function (n) { dom.streak.removeChild(n); });
    var r = Dopa.engine.apply(state, { type: 'next' });
    setState(r.state);
    if (view.phase === 'result') {
      ui.show(view.result.cleared ? 'finale' : 'result'); // 全部消し切ったら、お祝いから（かけらと記録は、もう入っている）
      return;
    }
    ui.app.screen = 'play'; // 見本の clear から進んだときも、ここからはプレイ画面
    dom.app.setAttribute('data-screen', 'play');
    drawBoard();
    drawHead();
    drawItems();
    syncNotes();
    if (r.events.some(function (e) { return e.type === 'stageStarted' && e.save; })) dropLater(drawSaved(), ui.timing().saved);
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
    if (view.phase === 'clear') {
      onClear();
      return;
    }
    if (performance.now() < tapFrom) return;
    var item = view.items.filter(function (i) { return i.key === key; })[0];
    if (!item.usable) return;
    dropPointers();
    turnItem(key);
    hideAim();
    syncItems();
    if (held) ui.sound.play('pick');
  }

  // 持つ → 手を離す。向きのあるもの（ロケット）は、手を離す前に、押すたびに次の向きへ。持ち替えたら始めの向きから
  function turnItem(key) {
    var dirs = Dopa.config.items.filter(function (i) { return i.key === key; })[0].dirs || [null];
    var next = held === key ? dirs.indexOf(dir) + 1 : 0;
    held = next < dirs.length ? key : null;
    dir = held ? dirs[next] : null;
  }

  // ねらう操作に、いまの向きを足す
  function aimed(c) { return { x: c.x, y: c.y, dir: dir }; }

  // ---- 1手もどす・ステージ・おわる ----
  function pressUndo() {
    if (!view.canUndo || performance.now() < tapFrom) return;
    dropPointers();
    commit({ type: 'undo' });
  }

  // 一覧へ。回は操作のたびに保存してあるので、何も終わらせない
  function pressList() {
    if (view.phase === 'clear') onClear(); // 面の終わりは、どこを押しても先へ進む
    else ui.app.toMap(view.mode);
  }

  // 「おわる」は2回押し。1回めで言葉が変わり、ほかを触るか少したつと元に戻る
  function pressEnd() {
    if (!sure) {
      dropPointers();
      dom.end.classList.add('sure');
      dom.end.firstChild.textContent = words().sure;
      sure = setTimeout(calm, ui.timing().confirm);
      ui.sound.play('pick');
      return;
    }
    calm();
    quit();
  }
  function quit() {
    setState(Dopa.engine.apply(state, { type: 'giveUp' }).state);
    ui.show('result');
  }
  function calm() {
    if (!sure) return;
    clearTimeout(sure);
    sure = 0;
    dom.end.classList.remove('sure');
    dom.end.firstChild.textContent = words().end;
  }

  // ねらい。当たる範囲も、壊れるブロックも Dopa.board に聞く
  function showAim(c) {
    hideAim();
    place(dom.aim, Dopa.board.area(view.board, held, aimed(c)));
    dom.aim.classList.add('on');
    Dopa.board.targets(view.board, held, aimed(c)).forEach(function (id) { nodes[id].classList.add('target'); });
  }
  function hideAim() {
    dom.aim.classList.remove('on');
    dom.inner.querySelectorAll('.target').forEach(function (n) { n.classList.remove('target'); });
  }

  function useItem(c) {
    var key = held;
    if (!key || !commit(Object.assign({ type: 'item', item: key }, aimed(c)))) {
      if (key) ui.sound.play('no');
      return;
    }
    // 通常は1回で手を離れる。いくらでも使えるモードは、持ったまま
    var item = view.items.filter(function (i) { return i.key === key; })[0];
    if (!item.infinite) {
      held = null;
      dir = null;
    }
    syncItems();
  }

  // ---- 引く ----
  // 考え方：ブロックが居てよいのは、動ける行き先（Dopa.board.reach）のマスと、となり合うマスの「あいだ」。
  // となり合う2マスが両方行けるならその間、4マスとも行けるならその四角の中も、小数の位置で動ける。
  // ブロックは、そのうち指にいちばん近いところに居る。だから、空いているところでは指にぴったり付き、壁では沿って滑り、
  // 角では引っかからず、ほかのブロックに重ならない
  var TINY = 1e-6;
  function openAt(d, p) {
    var xs = [Math.floor(p.x + TINY), Math.ceil(p.x - TINY)];
    var ys = [Math.floor(p.y + TINY), Math.ceil(p.y - TINY)];
    return xs.every(function (x) { return ys.every(function (y) { return d.cells[x + ',' + y]; }); });
  }

  function far(a, b) { return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y)); }

  // a から b へ、まっすぐ動けるか
  function straight(d, a, b) {
    var n = Math.ceil(far(a, b) / 0.06);
    for (var i = 1; i <= n; i++) if (!openAt(d, { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n })) return false;
    return true;
  }

  // a から b への道（a は入れない）。まっすぐ動けなければ、マスの道順を Dopa.board.path に聞く
  function route(d, a, b) {
    if (straight(d, a, b)) return [b];
    var corner = function (p) { return { x: Math.round(p.x), y: Math.round(p.y) }; };
    var way = Dopa.board.path(view.board, d.id, corner(b), corner(a)) || [];
    while (way.length > 1 && straight(d, a, way[1])) way.shift();
    while (way.length > 1 && straight(d, way[way.length - 2], b)) way.pop();
    return way.concat([b]);
  }

  // 離したあと、見えていた位置 from からブロック b のマスへ滑る道（着く手前まで。着くのは share のところ）。
  // ふつうは、まっすぐ。かべのある盤で、まっすぐでは重なるときだけ、かべを通らない道に沿う
  function homeward(b, from, share) {
    var d = { id: b.id, cells: {} };
    var spots = [from];
    if (view.board.walls.length) {
      Dopa.board.reach(view.board, b.id).forEach(function (r) { d.cells[r.x + ',' + r.y] = r; });
      spots = spots.concat(route(d, from, b).slice(0, -1));
    }
    var total = lengthOf(from, spots.concat([b]));
    var run = 0;
    return spots.map(function (p, i) {
      if (i) run += far(spots[i - 1], p);
      return Object.assign({ offset: total ? (share * run) / total : 0 }, shift(p.x - b.x, p.y - b.y));
    });
  }

  function lengthOf(from, way) {
    var sum = 0;
    way.forEach(function (p) { sum += far(from, p); from = p; });
    return sum;
  }

  // goal にいちばん近い、居てよいところ。遠回りになるところは、その分だけ遠いと数える
  function nearest(d, goal) {
    var best = null;
    d.parts
      .map(function (r) {
        var p = { x: Math.max(r.x, Math.min(r.x + r.w, goal.x)), y: Math.max(r.y, Math.min(r.y + r.h, goal.y)) };
        return { at: p, off: far(p, goal) };
      })
      .sort(function (a, b) { return a.off - b.off; })
      .some(function (c) {
        if (best && c.off >= best.cost) return true;
        var way = route(d, d.pos, c.at);
        var cost = c.off + FEEL.detour * (lengthOf(d.pos, way) - far(d.pos, c.at));
        if (!best || cost < best.cost - TINY) best = { at: c.at, way: way, cost: cost };
        return false;
      });
    return best;
  }

  // 通ったマスが、ブロックの色に光って消える
  function wakeOf(b, from) {
    var ms = ui.timing().wake;
    if (still || !ms) return;
    var node = place(el('span', { class: 'wake', 'data-color': b.color }), { x: from.x, y: from.y, w: b.w, h: b.h });
    dom.inner.insertBefore(node, dom.landing);
    animate(node, [{ opacity: 0.75, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.86)' }], { duration: ms, easing: 'ease-out', fill: 'forwards' });
    dropLater(node, ms);
  }

  // 指の位置に合わせる（つかんだ所とのずれは保つ）
  function follow(d, e) {
    var now = performance.now();
    d.raw = { x: d.block.x + (e.clientX - d.sx) / fit.cell, y: d.block.y + (e.clientY - d.sy) / fit.cell };
    d.far = Math.max(d.far, far(d.raw, d.block));
    d.log.push({ x: d.raw.x, y: d.raw.y, t: now });
    while (d.log.length > 2 && now - d.log[1].t > FEEL.recall) d.log.shift();

    var to = nearest(d, {
      x: Math.max(0, Math.min(view.board.w - d.block.w, d.raw.x)),
      y: Math.max(0, Math.min(view.board.h - d.block.h, d.raw.y)),
    });
    d.pos = to.at;
    if (!d.trail.length && to.way.length === 1) d.shown = to.at; // まっすぐ動ける：遅れずに付いていく
    else d.trail = straight(d, d.shown, to.at) ? [to.at] : d.trail.concat(to.way);

    var side = d.press && d.press.side;
    d.press = pressing(d);
    var cell = d.press ? d.press.cell : snap(d);
    if (cell.x !== d.cell.x || cell.y !== d.cell.y) {
      var from = d.cell;
      d.cell = cell;
      var cells = Math.abs(cell.x - from.x) + Math.abs(cell.y - from.y);
      d.steps += cells;
      ui.sound.play('slide', { step: d.steps, cells: cells });
      wakeOf(d.block, from);
      if (cell.x !== d.block.x || cell.y !== d.block.y) d.left = true;
      showLanding(d);
    } else if (side !== (d.press && d.press.side)) lightUp(d);
    chase(d, now);
  }

  // 行き先のマスから出られる出口（exitFrom の答え）の全部。にじは、角で2つある
  function outsOf(d, cell) {
    if (!cell.exit) return [];
    if (!cell.outs) cell.outs = Object.keys(OUTWARD).map(function (side) { return Dopa.board.exitFrom(view.board, d.id, cell, side); }).filter(Boolean);
    return cell.outs;
  }

  // 出口の前で、外へ押しているか。{ cell: 出口の前のマス, side, over: 押した長さ } か null。角では、たくさん押しているほうの辺
  function pressing(d) {
    var best = null;
    [Math.floor(d.pos.x), Math.ceil(d.pos.x)].forEach(function (x) {
      [Math.floor(d.pos.y), Math.ceil(d.pos.y)].forEach(function (y) {
        var cell = d.cells[x + ',' + y];
        if (!cell) return;
        outsOf(d, cell).forEach(function (found) {
          var way = OUTWARD[found.side];
          var over = (d.raw.x - x) * way[0] + (d.raw.y - y) * way[1];
          var off = far(d.pos, cell);
          var stray = Math.abs(way[0] ? d.raw.y - y : d.raw.x - x);
          var closer = !best || off < best.off || (best.cell.x === x && best.cell.y === y && over > best.over);
          if (over > TINY && stray <= FEEL.stray && off <= FEEL.corner && closer) best = { cell: { x: x, y: y }, side: found.side, over: over, off: off };
        });
      });
    });
    return best;
  }

  // 指の速さ（マス/秒）
  function speedOf(d) {
    var a = d.log[0];
    var b = d.log[d.log.length - 1];
    return far(a, b) / (Math.max(8, b.t - a.t) / 1000);
  }

  // 引き終わり：見せているマスで、エンジンに渡す。外へ押していたら、押していた辺も（角では、光っているその出口から出る）
  function finish(d) {
    delete pointers[d.pid];
    release();
    var action = { type: 'move', id: d.id, to: d.cell };
    if (d.press) action.side = d.press.side;
    if (!commit(action, { from: d.seen, trail: d.trail, speed: speedOf(d) })) putBack(d);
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
    place(dom.landing, { x: d.cell.x, y: d.cell.y, w: d.block.w, h: d.block.h });
    dom.landing.classList.toggle('on', d.cell.x !== d.block.x || d.cell.y !== d.block.y);
    lightUp(d);
  }

  // 見せているマスから出られる出口を、全部光らせる。外へ押しているあいだは、その辺の出口だけ
  function lightUp(d) {
    var lit = outsOf(d, d.cells[d.cell.x + ',' + d.cell.y])
      .filter(function (found) { return !d.press || found.side === d.press.side; })
      .map(function (found) { return found.exit || d.block.color; });
    dom.inner.querySelectorAll('[data-exit]').forEach(function (g) {
      g.classList.toggle('lit', lit.indexOf(g.getAttribute('data-exit')) >= 0);
    });
  }

  // 角を回り込むあいだだけ、見せている位置（d.shown）を通り道に沿って追いつかせる
  function chase(d, now) {
    var length = lengthOf(d.shown, d.trail);
    var budget = Math.max(FEEL.speed, length * 25) * Math.min(0.034, Math.max(0.012, (now - d.time) / 1000));
    d.time = now;
    while (d.trail.length && budget > 0) {
      var next = d.trail[0];
      var gap = far(d.shown, next);
      if (gap <= budget) {
        d.shown = next;
        d.trail.shift();
      } else d.shown = { x: d.shown.x + ((next.x - d.shown.x) * budget) / gap, y: d.shown.y + ((next.y - d.shown.y) * budget) / gap };
      budget -= gap;
    }
    draw(d);
    if (d.trail.length && !d.frame) {
      d.frame = requestAnimationFrame(function () {
        d.frame = 0;
        if (drag === d) chase(d, performance.now());
      });
    }
  }

  function draw(d) {
    var p = d.shown;
    // 出口へ押しているあいだは、指に付いたまま外へはみ出し、出口の列（行）に合っていく
    if (d.press && !d.trail.length) {
      var way = OUTWARD[d.press.side];
      var over = Math.min(FEEL.push, d.press.over);
      var keep = 1 - over / FEEL.push;
      p = { x: d.press.cell.x + (p.x - d.press.cell.x) * keep + way[0] * over, y: d.press.cell.y + (p.y - d.press.cell.y) * keep + way[1] * over };
    }
    d.seen = p;
    d.node.style.transform = shift(p.x - d.block.x, p.y - d.block.y, 'scale(1.03)').transform;
  }

  function grab(pid, block, e) {
    var node = nodes[block.id];
    stopAnim(node);
    var home = { x: block.x, y: block.y };
    var now = performance.now();
    // raw 指の位置、pos 居るところ、shown・seen 見せている位置、cell 離したら入るマス、left 始めのマスを離れたか、far 指が動いた長さ
    drag = {
      pid: pid, id: block.id, block: block, node: node, sx: e.clientX, sy: e.clientY,
      raw: home, pos: home, shown: home, seen: home, cell: home, press: null,
      trail: [], left: false, far: 0, steps: 0, log: [{ x: home.x, y: home.y, t: now }], time: now, frame: 0,
    };
    learn(drag);
    node.classList.add('held');
    showLanding(drag);
    draw(drag);
    ui.sound.play('grab');
  }

  function learn(d) {
    d.reach = Dopa.board.reach(view.board, d.id);
    d.cells = {};
    d.reach.forEach(function (r) { d.cells[r.x + ',' + r.y] = r; });
    // 居てよいところを、点・線・四角に分ける
    d.parts = [];
    d.reach.forEach(function (r) {
      var right = Boolean(d.cells[r.x + 1 + ',' + r.y]);
      var down = Boolean(d.cells[r.x + ',' + (r.y + 1)]);
      var part = function (w, h) { d.parts.push({ x: r.x, y: r.y, w: w, h: h }); };
      if (right && down && d.cells[r.x + 1 + ',' + (r.y + 1)]) part(1, 1);
      else {
        if (right) part(1, 0);
        if (down) part(0, 1);
        if (!right && !down) part(0, 0);
      }
    });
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
    if (far(d.seen, d.block) > 0.01) animate(d.node, homeward(d.block, d.seen, 1).concat([shift(0, 0)]), { duration: T.settle, easing: 'cubic-bezier(.2,.8,.4,1)' });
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

  // 指の下のブロック。ふちから gap マス未満なら外でもよく、いちばん近いものを選ぶ
  function blockAt(p, gap) {
    var best = null;
    view.board.blocks.forEach(function (b) {
      var dx = Math.max(b.x - p.x, 0, p.x - b.x - b.w);
      var dy = Math.max(b.y - p.y, 0, p.y - b.y - b.h);
      var g = Math.sqrt(dx * dx + dy * dy);
      if (g < gap) { best = b; gap = g; }
    });
    return best;
  }

  function inside(b, p) {
    return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
  }

  function aimAt(p) {
    var b = view.board;
    if (p.x < -0.5 || p.y < -0.5 || p.x > b.w + 0.5 || p.y > b.h + 0.5) return null;
    return { x: Math.max(0, Math.min(b.w - 1, Math.floor(p.x))), y: Math.max(0, Math.min(b.h - 1, Math.floor(p.y))) };
  }

  function onDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // isPrimary の指が触った＝ほかに触っている指はない。離した知らせが届かなかった古い指が残っていたら、捨てる
    if (e.isPrimary && (drag || Object.keys(pointers).length)) dropPointers();
    if (view.phase === 'clear') {
      onClear();
      return;
    }
    if ((view.phase === 'stuck' && !held) || dom.over) {
      remind();
      return;
    }
    if (view.phase === 'over') return; // 最後の1手が見え終わったら、すぐ「ここまで！」が出る
    try { dom.stage.setPointerCapture(e.pointerId); } catch (err) { /* 使えなくても、document で受ける */ }
    if (held) {
      var c = aimAt(toCell(e));
      if (c) showAim(c);
      pointers[e.pointerId] = { kind: 'item' };
      return;
    }
    var at = toCell(e);
    var block = blockAt(at, FEEL.grab);
    if (!block || (drag && (drag.left || drag.id === block.id))) return;
    if (drag && view.mode !== 'dopa') return; // 引いているあいだの、ほかの指は見ない
    // on：ブロックそのものを押したか。ふちの外からつかんで引けるが、タップでは出さない（隣が勝手に出たように見えるため）
    pointers[e.pointerId] = { kind: 'block', id: block.id, on: inside(block, at) };
    if (!drag) grab(e.pointerId, block, e);
  }

  function onMove(e) {
    var p = pointers[e.pointerId];
    if (!p) return;
    if (p.kind === 'item') {
      var c = held && aimAt(toCell(e));
      if (c) showAim(c);
      else hideAim();
    } else if (drag && drag.pid === e.pointerId) {
      follow(drag, e);
      // 出口の外へ押し込んだら、離すのを待たずに出す。この指の引きはここで終わり（docs/api.md 3.2節）
      if (drag.press && drag.press.over >= FEEL.push) finish(drag);
    }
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
      if (p.on && (!drag || !drag.left)) tap(p.id, null);
      return;
    }
    var d = drag;
    follow(d, e);
    if (d.cell.x !== d.block.x || d.cell.y !== d.block.y || (d.press && d.press.over >= FEEL.push)) {
      finish(d);
      return;
    }
    release();
    putBack(d);
    if (d.left) return;
    // 始めのマスで離した。ほとんど動かしていなければタップ。動けないブロックを引いたときも、タップと同じ返事をする
    if (!p.on) return;
    if (d.far <= FEEL.slop || (d.reach.length === 1 && !d.reach[0].exit)) tap(d.id, d.seen);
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
    if (view.mode === 'dopa') commit({ type: 'tap', id: id }, { from: from, trail: [], speed: 0 });
    else refuse(id, ui.timing().nudge);
  }

  // 見本を人が触ったら、ふつうに動かす
  function wake() {
    still = false;
    ui.party.wake();
    clearBlocked();
    armHint();
  }

  // ---- 入る・出る ----
  // opts.still：見本（動かない）。opts.preset：見本の途中の形 { held, aim, blocked, warn, big, bits, saved }
  // opts.guard：始めの、アイテムともどすを受けない長さ（盤は、すぐ動かせる）
  function enter(root, first, opts) {
    leave();
    still = Boolean(opts.still);
    held = null;
    dir = null;
    dom = { app: root };
    lastSpot = null;
    tapFrom = performance.now() + (opts.guard || 0);
    ui.party.enter({ host: root, at: at, still: still });
    dom.head = el('div', { class: 'head' });
    dom.stage = el('div', { class: 'stage' });
    dom.streak = el('div', { class: 'streak-row' });
    dom.items = el('div', { class: 'items' });
    dom.sky = el('div', { class: 'sky', 'aria-hidden': 'true', 'data-allow-overflow': '' });
    dom.root = el('div', { class: 'screen play', 'aria-live': 'off' }, [dom.sky, dom.head, dom.stage, dom.items]);
    root.appendChild(dom.root);
    setState(first);
    dom.root.setAttribute('data-mode', view.mode);
    if (view.phase === 'clear') card = { open: false, at: 0, hurry: false }; // 面の終わりから始まった。もらったアイテムは、札に出るまで見せない
    drawBoard();
    drawHead();
    drawItems();
    syncStreak();
    syncNotes();
    syncStuck();
    showOver();
    // 見本を人が触ったら動かす。「おわる」を1回押したあと、ほかを触ったら元に戻す
    dom.root.addEventListener('pointerdown', function (e) {
      if (still && e.isTrusted) wake();
      if (!dom.end.contains(e.target)) calm();
    }, true);
    dom.stage.addEventListener('pointerdown', onDown);
    dom.stage.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    // 古い iPhone でも、盤の上でページが動かない・拡大しないように
    ['touchstart', 'touchmove'].forEach(function (type) {
      dom.stage.addEventListener(type, function (e) { if (e.cancelable) e.preventDefault(); }, { passive: false });
    });
    if (card) { // 面の終わりから始まった（見本は、札が出そろった形）
      if (still) {
        drawCard();
        openCard();
        gradeShow();
      } else showClear();
    }
    if (still) freeze(opts.preset || {});
    else {
      enterBlocks();
      armHint();
    }
  }

  function freeze(p) {
    if (p.held) {
      held = p.held;
      dir = p.aim.dir || null;
      syncItems();
      showAim(p.aim);
    }
    if (p.blocked !== undefined) showBlocked(Dopa.engine.apply(state, { type: 'tap', id: p.blocked }).events[0]);
    if (p.warn) drawWarn(view.moves);
    if (p.saved) drawSaved();
    if (p.big) dom.streak.querySelector('[data-streak]').classList.add('big');
    if (p.shout) {
      var call = ui.callOf(view.streak.now);
      drawShout(call);
      ui.party.call(call, { spot: onScreen(p.shout), box: boardBox(), word: true, wide: true });
    }
    (p.bits || []).forEach(function (b) {
      dom.fx.appendChild(place(el('span', { class: 'bit drop', 'data-color': b.color }), b));
    });
  }

  function leave() {
    clearJobs();
    ui.party.clear();
    clearTimeout(hintTimer);
    clearTimeout(blockedOff);
    clearTimeout(sure);
    sure = 0;
    blockedOff = null;
    if (drag && drag.frame) cancelAnimationFrame(drag.frame);
    drag = null;
    pointers = {};
    beat = null;
    clearing = null;
    blow = null;
    card = null;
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
