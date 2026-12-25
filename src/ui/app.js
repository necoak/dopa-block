// ドパブロックの画面：タイトル・結果と、画面の切り替え・見本・起動。プレイ画面は src/ui/play.js。
// UI はゲームのルールを持たない（CLAUDE.md「コードの決まり」）。エンジンから受け取った状態とイベントを描くだけ。
// 画面と見本は Dopa.ui.listScreens()・listPresets() に登録する（docs/api.md 9節）。
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});
  var doc = globalThis.document;
  var kit = ui.kit;
  var el = kit.el;
  var place = kit.place;

  // シリーズの案内（S-09。docs/api.md 9節「タイトルのシリーズの案内」）。文言と見分けの文字はここにだけ書く。
  // 公開先のホスト名の終わりで見分ける。リンク先は相対（スキームもホスト名も入れない）。
  var SERIES = Object.freeze({
    linkSuffix: '.pages.dev', // この終わりのホスト：シリーズの入口へのリンクを出す
    movedSuffix: '.github.io', // この終わりのホスト：新しい場所の案内（リンクにしない文字）を出す
    linkHref: '../',
    linkText: 'ドパシリーズのほかのゲーム',
    movedText: '新しい場所で遊べます：dopa-games.pages.dev（ここで作った模型は引き継がれません）',
  });
  ui.series = SERIES;

  // 純粋な関数：ホスト名 → 'link' / 'moved' / null（終わりが一致するときだけ。pages.dev そのものや xpages.dev は null）
  ui.seriesLinkKind = function (hostname) {
    var h = typeof hostname === 'string' ? hostname.toLowerCase() : '';
    if (h.length > SERIES.linkSuffix.length && h.slice(-SERIES.linkSuffix.length) === SERIES.linkSuffix) return 'link';
    if (h.length > SERIES.movedSuffix.length && h.slice(-SERIES.movedSuffix.length) === SERIES.movedSuffix) return 'moved';
    return null;
  };

  // 画面の一覧（tools/shot.mjs と e2e が読む）
  var SCREENS = ['title', 'play', 'result'];
  // 見本と自己テストに出す盤の id（面の順）。ふだんの回は、シードで盤が変わる
  var BOARDS = {
    normal: ['n004', 'n005', 'n006', 'n079', 'n129', 'n154', 'n080', 'n196'],
    dopa: ['d006', 'd007', 'd008'],
  };
  // 通常の盤の解き方（見本と自己テスト用。node tools/boards.mjs --check が出すもの）。[ブロックの id, x, y]。
  // 盤が変わって合わなくなったら、見本が例外で落ちて気づく
  var SOLUTION = {
    n004: [[10, 2, 3], [2, 0, 1], [7, 2, 0], [8, 4, 3], [9, 3, 5], [12, 2, 0], [13, 2, 0], [0, 3, 0], [1, 3, 3], [3, 2, 0], [4, 0, 1], [5, 2, 0], [6, 3, 0], [10, 4, 3], [11, 0, 3], [14, 2, 0]],
    n005: [[9, 3, 3], [11, 4, 3], [0, 3, 0], [3, 2, 5], [4, 0, 4], [5, 2, 2], [7, 4, 2], [9, 3, 0], [10, 0, 4], [11, 3, 0], [12, 0, 4], [1, 3, 0], [2, 2, 0], [6, 3, 3], [8, 4, 2]],
    n006: [[6, 4, 6], [3, 4, 5], [14, 2, 5], [2, 3, 4], [8, 3, 0], [9, 3, 4], [13, 3, 5], [14, 3, 0], [15, 5, 3], [0, 3, 0], [3, 4, 0], [4, 5, 4], [6, 2, 6], [11, 5, 3], [12, 4, 3], [1, 3, 0], [5, 1, 5], [7, 3, 0], [10, 1, 5]],
    n079: [[5, 3, 0], [14, 5, 4], [4, 4, 6], [10, 3, 5], [13, 2, 5], [0, 0, 4], [3, 0, 3], [11, 0, 3], [13, 5, 4], [15, 4, 3], [0, 4, 3], [1, 3, 3], [7, 0, 3], [10, 0, 3], [12, 5, 5], [4, 0, 3], [6, 3, 5], [8, 3, 5], [9, 3, 6], [2, 5, 3]],
    n129: [[1, 0, 3], [3, 0, 4], [4, 0, 3], [5, 0, 4], [7, 4, 1], [9, 0, 5], [10, 2, 1], [11, 0, 5], [0, 1, 5], [2, 0, 4], [6, 2, 1], [8, 3, 3]],
    n154: [[0, 4, 0], [10, 1, 6], [1, 4, 0], [13, 5, 0], [9, 5, 4], [11, 5, 2], [2, 4, 5], [4, 3, 4], [12, 3, 5], [1, 3, 4], [2, 5, 1], [5, 4, 1], [6, 0, 6], [7, 3, 5], [8, 3, 0], [9, 3, 4], [14, 3, 0], [3, 0, 4]],
    n080: [[4, 2, 4], [13, 1, 0], [5, 2, 5], [11, 0, 4], [15, 5, 5], [12, 5, 3], [3, 3, 4], [10, 4, 3], [0, 3, 3], [6, 4, 3], [7, 0, 0], [8, 5, 3], [11, 1, 0], [14, 1, 0], [2, 1, 0], [3, 1, 0], [5, 3, 3], [9, 2, 0], [1, 2, 6], [15, 5, 2]],
    n196: [[0, 5, 2], [4, 4, 2], [17, 4, 4], [18, 5, 4], [2, 0, 6], [9, 5, 6], [12, 0, 5], [20, 0, 0], [22, 5, 5], [13, 5, 5], [15, 5, 5], [8, 5, 5], [16, 0, 5], [17, 0, 7], [18, 0, 7], [3, 4, 5], [7, 4, 5], [10, 5, 5], [11, 0, 7], [19, 5, 5], [21, 5, 5], [0, 1, 6], [1, 1, 0], [4, 1, 0], [5, 0, 0], [6, 1, 0], [14, 0, 7]],
  };

  // 見本：開くたびに同じ見た目になる状態（乱数は固定。時刻や終わらないアニメーションを入れない）
  // series：タイトルの見本でシリーズの見分けを上書きする値（ホスト名を見ない）
  // run：回の作り方。seed と from はエンジンの create へ（boards は BOARDS を足す）、moves・then・until は playOut（下）。
  // リールの目は、seed を選んで出す（画面が目を決めない）
  var THIRD = { stage: 3, items: { hammer: 1, bomb: 1 } };
  var PRESETS = [
    { screen: 'title', preset: 'series-link', series: 'link' },
    { screen: 'title', preset: 'moved', series: 'moved' },
    // left：残っている途中の回（run と同じ作り方）
    { screen: 'title', preset: 'resume', left: { mode: 'normal', from: THIRD, moves: 8 } },
    { screen: 'play', preset: 'normal', run: { mode: 'normal', from: THIRD } },
    { screen: 'play', preset: 'big', run: { mode: 'normal', from: { stage: 8, items: { hammer: 1, bomb: 1, rocket: 1 } } } },
    // 残り1手、ブロック3個。解き方の24手のあと、1手置き直したところ（5の倍数で4手戻っている）
    { screen: 'play', preset: 'last', run: { mode: 'normal', from: { stage: 8, movesLeft: 22, items: { hammer: 1 } }, moves: 24, then: [[6, 3, 4]] } },
    { screen: 'play', preset: 'item', run: { mode: 'normal', from: THIRD }, look: { held: 'bomb', aim: { x: 3, y: 4 } } },
    { screen: 'play', preset: 'rocket', run: { mode: 'normal', from: { stage: 3, items: { hammer: 1, rocket: 1 } } }, look: { held: 'rocket', aim: { x: 2, y: 3, dir: 'col' } } },
    { screen: 'play', preset: 'dopa', run: { mode: 'dopa' } },
    { screen: 'play', preset: 'blocked', run: { mode: 'dopa' }, look: { blocked: 3 } },
    {
      screen: 'play',
      preset: 'streak',
      // 下ごしらえ3手のあと、続けて5個出したところ
      run: { mode: 'normal', from: THIRD, moves: 8 },
      look: {
        big: true,
        bits: [
          { color: 'red', x: 5.3, y: -0.75, w: 0.3, h: 0.3, tilt: 20 },
          { color: 'red', x: 5.75, y: -0.95, w: 0.24, h: 0.24, tilt: 50 },
          { color: 'red', x: 4.7, y: -0.62, w: 0.2, h: 0.2, tilt: 35 },
          { color: 'red', x: 5.8, y: -0.55, w: 0.2, h: 0.2, tilt: 10 },
        ],
      },
    },
    // れんぞく11個め。かけ声の字と、盤のうしろの光（下ごしらえ3手のあと、続けて11個）
    { screen: 'play', preset: 'call', run: { mode: 'normal', from: THIRD, moves: 14 }, look: { shout: true } },
    // 持ち手数がなくなったところ（続けて7個出したあと）
    { screen: 'play', preset: 'stuck', run: { mode: 'normal', from: { stage: 3, movesLeft: 9, items: { hammer: 1, bomb: 1 } }, moves: 10 } },
    // 面の終わり。リールが止まったところ（×10、バクダン、ドパモードの ×5）
    { screen: 'play', preset: 'reel', run: { seed: 23, mode: 'normal', from: THIRD, moves: 19 } },
    { screen: 'play', preset: 'reel-item', run: { seed: 34, mode: 'normal', from: THIRD, moves: 19 } },
    { screen: 'play', preset: 'reel-dopa', run: { seed: 11, mode: 'dopa', until: 'clear' } },
    { screen: 'result', preset: 'clear', run: { mode: 'normal', until: 'result' } },
    // 6面めで手数がなくなって、おわった（残り3個）
    { screen: 'result', preset: 'miss', run: { mode: 'normal', from: { movesLeft: 60 }, until: 'result', quit: 6 } },
    { screen: 'result', preset: 'dopa', run: { mode: 'dopa', until: 'result' } },
  ];
  ui.listScreens = function () {
    return SCREENS.slice();
  };
  ui.listPresets = function () {
    return PRESETS.map(function (p) {
      return { screen: p.screen, preset: p.preset };
    });
  };

  // seriesKind：見本で上書きしたシリーズの見分け（undefined なら location.hostname で決める）
  // state：いまの回。look：見本の途中の形。still：見本として開いた（動かない）
  var app = { screen: 'title', seriesKind: undefined, state: null, look: null, still: false, solution: SOLUTION, boards: BOARDS, createFixed: createFixed, changed: changed };

  // 回の状態が変わった。プレイ画面（src/ui/play.js の setState）が呼ぶ
  function changed(state) {
    app.state = state;
    ui.saved.note(state);
  }

  function params() {
    try {
      return new globalThis.URLSearchParams(globalThis.location ? globalThis.location.search : '');
    } catch (e) {
      return new globalThis.URLSearchParams('');
    }
  }

  function act(state, action) {
    var r = Dopa.engine.apply(state, action);
    if (r.events[0].type === 'rejected') throw new Error('見本の操作が通らない: ' + JSON.stringify(action) + ' ' + r.events[0].reason);
    return r.state;
  }

  // 見本と自己テストの回を始める。盤は BOARDS で決める
  function createFixed(mode, from, seed) {
    return Dopa.engine.create({ seed: seed || 1, mode: mode, from: Object.assign({ boards: BOARDS[mode] }, from) });
  }

  // 見本の回：決まった操作を順に指す。moves は、その面の解き方の始めの何手か（then は、そのあとの手）。
  // until があれば、その局面まで進める（出せるものを出し、出せるものがなくなったら、数を足したハンマーで壊す）。
  // quit があれば、その面で持ち手数がなくなったときに「おわる」
  function playOut(run) {
    var from = run.until && run.mode === 'normal' ? Object.assign({ items: { hammer: 99 } }, run.from) : run.from;
    var state = createFixed(run.mode, from, run.seed);
    if (!run.until) {
      var way = run.moves ? SOLUTION[BOARDS.normal[Dopa.engine.view(state).stage - 1]].slice(0, run.moves) : [];
      way.concat(run.then || []).forEach(function (m) { state = act(state, { type: 'move', id: m[0], to: { x: m[1], y: m[2] } }); });
      return state;
    }
    var once = function () {
      var b = Dopa.engine.view(state).board;
      if (state.phase === 'stuck' && state.stage === run.quit) return { type: 'giveUp' };
      for (var i = 0; i < b.blocks.length; i++) {
        var out = Dopa.board.reach(b, b.blocks[i].id).filter(function (r) { return r.exit; })[0];
        if (out && state.phase === 'play') return { type: 'move', id: b.blocks[i].id, to: { x: out.x, y: out.y } };
      }
      return { type: 'item', item: 'hammer', x: b.blocks[0].x, y: b.blocks[0].y };
    };
    while (state.phase !== run.until) state = act(state, state.phase === 'clear' ? { type: 'next' } : once());
    return state;
  }

  // 見本の状態を作る。知らない見本なら false
  function loadPreset(screen, preset) {
    for (var i = 0; i < PRESETS.length; i++) {
      if (PRESETS[i].screen !== screen || PRESETS[i].preset !== preset) continue;
      if (PRESETS[i].series) app.seriesKind = PRESETS[i].series;
      if (PRESETS[i].run) app.state = playOut(PRESETS[i].run);
      if (PRESETS[i].left) ui.saved.data.run = playOut(PRESETS[i].left);
      app.look = PRESETS[i].look || null;
      return true;
    }
    return false;
  }

  // ---- 画面 ----
  function currentHostname() {
    try {
      return globalThis.location ? globalThis.location.hostname : '';
    } catch (e) {
      return '';
    }
  }

  // シリーズの案内の1行。null のときは要素を作らない（空の箱も置かない）
  function seriesNote() {
    var kind = app.seriesKind !== undefined ? app.seriesKind : ui.seriesLinkKind(currentHostname());
    if (kind === 'link') {
      return el('p', { class: 'series' }, [el('a', { href: SERIES.linkHref, 'data-series': 'link' }, [el('span', { 'data-nowrap': true, text: SERIES.linkText })])]);
    }
    if (kind === 'moved') return el('p', { class: 'series moved', 'data-series': 'moved' }, movedParts(SERIES.movedText));
    return null;
  }

  // 案内の文を、ホスト名の形の部分（英数字・点・ハイフン）だけ折らない小箱に分ける（文言は SERIES のまま。textContent は変わらない）
  function movedParts(text) {
    var m = /[a-z0-9-]+(?:\.[a-z0-9-]+)+/i.exec(text);
    if (!m) return [text];
    return [text.slice(0, m.index), el('span', { class: 'host', text: m[0] }), text.slice(m.index + m[0].length)];
  }

  // タイトルの絵。遊べる盤ではなく、「赤が次々に出ていく瞬間」の飾り（規則にもエンジンの盤にもつながらない）
  var ART = {
    gates: [
      { color: 'red', side: 'right', x: 5, y: 1, w: 0, h: 2 },
      { color: 'yellow', side: 'top', x: 2, y: 0, w: 1, h: 0 },
      { color: 'green', side: 'left', x: 0, y: 2, w: 0, h: 2 },
      { color: 'blue', side: 'bottom', x: 3, y: 5, w: 2, h: 0 },
    ],
    trails: [
      { color: 'red', x: 0.9, y: 1.18, w: 2.2, h: 0.64 },
      { color: 'red', x: 2.1, y: 2.18, w: 1.4, h: 0.64 },
    ],
    blocks: [
      { color: 'blue', x: 0, y: 0, w: 2, h: 1 },
      { color: 'yellow', x: 2, y: 0, w: 1, h: 1 },
      { color: 'green', x: 3, y: 0, w: 2, h: 1 },
      { color: 'yellow', x: 0, y: 1, w: 1, h: 1 },
      { color: 'green', x: 0, y: 2, w: 1, h: 2 },
      { color: 'blue', x: 1, y: 2, w: 1, h: 1 },
      { color: 'yellow', x: 1, y: 3, w: 2, h: 2 },
      { color: 'blue', x: 3, y: 3, w: 2, h: 1 },
      { color: 'blue', x: 0, y: 4, w: 1, h: 1 },
      { color: 'green', x: 3, y: 4, w: 2, h: 1 },
      { color: 'red', x: 2.3, y: 1, w: 1, h: 1 },
      { color: 'red', x: 3.42, y: 1, w: 2, h: 2 },
      { color: 'red', x: 5.5, y: 0.5, w: 1, h: 1, tilt: 14 },
    ],
    bits: [
      { color: 'red', x: 5.75, y: 1.95, w: 0.34, h: 0.34, tilt: 20 },
      { color: 'red', x: 6.3, y: 1.75, w: 0.2, h: 0.2, tilt: 50 },
      { color: 'red', x: 6.2, y: 0, w: 0.26, h: 0.26, tilt: 35 },
      { color: 'red', x: 5.65, y: 2.8, w: 0.2, h: 0.2, tilt: 10 },
    ],
  };

  function titleArt() {
    var plain = function (cls) {
      return function (b) { return place(el('span', { class: cls, 'data-color': b.color }), b); };
    };
    return el('div', { class: 'art', role: 'img', 'aria-label': '赤いブロックが、次々に出口から飛び出す絵' }, [
      el('div', { class: 'tray' }),
      el('div', { class: 'tray-in' }, [].concat(ART.gates.map(kit.gate), ART.trails.map(plain('trail')), ART.blocks.map(kit.jelly), ART.bits.map(plain('bit')))),
    ]);
  }

  // 遊び方のひとこと（タイトルのボタンの中）。ドパモードは、ひらがなとカタカナだけ
  var MODE_NOTE = { normal: '指で引いて、同じ色の出口へ', dopa: 'タップで どんどん けす' };

  function modeButton(mode, primary) {
    return el('button', { type: 'button', 'data-mode': mode, 'data-primary': primary, class: primary ? 'mode primary' : 'mode', onclick: function () { start(mode); } }, [
      el('span', { 'data-nowrap': true, text: Dopa.config.runs[mode].label }),
      el('span', { class: 'mode-note', 'data-nowrap': true, text: MODE_NOTE[mode] }),
    ]);
  }

  // 続きがあるときの、新しく始めるボタン。残っている回が終わるので2回押し。1回めで言葉が変わり、ほかを触るか少したつと戻る
  function againButton(mode) {
    var timer = 0;
    var name = el('span', { 'data-nowrap': true });
    var note = el('span', { class: 'mode-note', 'data-nowrap': true });
    var node = el('button', { type: 'button', 'data-mode': mode, 'data-confirm': true, class: 'mode', onclick: function () {
      if (timer) {
        node.calm();
        start(mode);
        return;
      }
      timer = setTimeout(node.calm, ui.timing().confirm);
      draw();
      ui.sound.play('pick');
    } }, [name, note]);
    var draw = function () {
      node.classList.toggle('sure', Boolean(timer));
      name.textContent = timer ? 'もう1かい' : Dopa.config.runs[mode].label;
      note.textContent = timer ? 'おすと はじまる' : 'はじめから';
    };
    node.calm = function () {
      clearTimeout(timer);
      timer = 0;
      draw();
    };
    draw();
    return node;
  }

  // つづきから。どの回の続きか（モードと何面めか）も見せる
  function resumeButton(run) {
    var v = Dopa.engine.view(run);
    return el('button', { type: 'button', 'data-resume': v.mode, 'data-primary': true, class: 'mode primary', onclick: function () { play(run); } }, [
      el('span', { 'data-nowrap': true, text: 'つづきから' }),
      el('span', { class: 'mode-note', 'data-nowrap': true, text: v.modeLabel + '・' + v.stage + 'めんめ' }),
    ]);
  }

  // タイトルのボタンの並び。続きがあれば「つづきから」が主ボタン
  function titleActions() {
    var run = ui.saved.data.run;
    if (!run) return el('div', { class: 'actions' }, [modeButton('dopa', false), modeButton('normal', true)]);
    return el('div', { class: 'actions' }, [el('div', { class: 'pair' }, [againButton('dopa'), againButton('normal')]), resumeButton(run)]);
  }

  // 音の入切
  function soundButton() {
    var node = el('button', { type: 'button', class: 'sound', 'data-sound': true });
    var draw = function () {
      node.textContent = '';
      node.setAttribute('aria-pressed', ui.sound.on ? 'true' : 'false');
      node.appendChild(kit.icon(ui.sound.on ? 'soundOn' : 'soundOff'));
      node.appendChild(el('span', { 'data-nowrap': true, text: ui.sound.on ? '音 あり' : '音 なし' }));
    };
    node.addEventListener('click', function (e) {
      ui.saved.setSound(ui.sound.toggle(e));
      draw();
      ui.sound.play('pick');
    });
    draw();
    return node;
  }

  function renderTitle(root) {
    var screen = root.appendChild(
      el('div', { class: 'screen title' }, [
        el('div', { class: 'title-head' }, [
          el('h1', { 'data-nowrap': true, text: 'ドパブロック' }),
          el('p', { class: 'sub', 'data-nowrap': true, text: 'スイスイ出して、ぜんぶ消す' }),
        ]),
        titleArt(),
        el('div', { class: 'title-row' }, [el('p', { class: 'ver', text: 'ver ' + Dopa.config.version }), soundButton()]),
        seriesNote(),
        titleActions(),
      ]),
    );
    screen.addEventListener('pointerdown', function (e) {
      screen.querySelectorAll('[data-confirm]').forEach(function (b) { if (!b.contains(e.target)) b.calm(); });
    }, true);
  }

  // ---- 回を始める ----
  // シードは起動時の引数か時刻。盤はシードで変わる
  function start(mode) {
    play(ui.saved.begin(ui.params && ui.params.seed ? ui.params.seed : Date.now(), mode));
  }

  // 回 state をプレイ画面で遊ぶ（新しい回も、続きの回も）
  function play(state) {
    app.state = state;
    app.look = null;
    app.still = false;
    show('play');
  }

  function renderPlay(root) {
    if (!app.state) app.state = playOut({ mode: 'normal' });
    ui.play.enter(root, app.state, { still: app.still, preset: app.look });
  }

  // ---- 結果 ----
  // ドパモードは、ひらがな・カタカナだけで、手数を出さない（D-018）
  var RESULT_WORDS = {
    normal: { done: '面クリア！', until: '面まで いけたね！', praise: 'ぜんぶ消せたね、すごーい！', rest: ['面めは、あと', '個だったよ'], best: 'いちばん長いれんぞく', unit: '個', shards: 'かけら', moves: 'つかった手数', movesUnit: '手', again: 'もう1回', title: 'タイトルへ' },
    dopa: { done: 'めん クリア！', until: 'めんまで いけたね！', praise: 'ぜんぶ けせたね、すごーい！', rest: ['めんめは、あと', 'こ だったよ'], best: 'いちばん ながい れんぞく', unit: 'こ', shards: 'かけら', again: 'もう1かい', title: 'タイトルへ' },
  };

  function renderResult(root) {
    if (!app.state) app.state = playOut({ mode: 'normal', until: 'result' });
    var v = Dopa.engine.view(app.state);
    var w = RESULT_WORDS[v.mode];
    var openAt = app.still ? 0 : performance.now() + ui.timing().guard; // 盤の連打が、ボタンに届かないように
    var on = function (fn) {
      return function () { if (performance.now() >= openAt) fn(); };
    };
    root.setAttribute('data-phase', v.phase);
    root.appendChild(
      el('div', { class: 'screen result', 'data-mode': v.mode }, [
        el('div', { class: 'result-head' }, [
          el('h1', { 'data-nowrap': true, class: v.result.cleared ? null : 'until', text: v.result.cleared ? v.result.stages + w.done : v.result.stage + w.until }),
          el('p', { class: 'result-word', 'data-nowrap': true }, v.result.cleared ? [w.praise] : [v.result.stage + w.rest[0] + ' ', el('b', { text: String(v.result.blocksLeft) }), ' ' + w.rest[1]]),
        ]),
        el('div', { class: 'medal' }, [
          el('div', { class: 'medal-row' }, Dopa.config.colors.map(function (c) { return kit.jelly({ color: c.key, x: 0, y: 0, w: 1, h: 1 }); })),
          el('p', { class: 'medal-label', 'data-nowrap': true, text: w.best }),
          el('p', { class: 'medal-number', 'data-nowrap': true }, [el('b', { text: String(v.result.bestStreak) }), el('span', { text: w.unit })]),
        ]),
        el('p', { class: 'result-shards', 'data-nowrap': true }, [w.shards + ' ', el('b', { text: String(v.result.shards) }), ' ' + w.unit]),
        w.moves
          ? el('p', { class: 'result-moves', 'data-nowrap': true }, [w.moves + ' ', el('b', { text: String(v.result.movesUsed) }), ' ' + w.movesUnit])
          : null,
        el('div', { class: 'actions' }, [
          el('button', { type: 'button', 'data-go': 'title', onclick: on(function () { show('title'); }) }, [el('span', { 'data-nowrap': true, text: w.title })]),
          el('button', { type: 'button', class: 'primary', 'data-primary': true, 'data-go': 'again', onclick: on(function () { start(v.mode); }) }, [el('span', { 'data-nowrap': true, text: w.again })]),
        ]),
      ]),
    );
  }

  var RENDER = { title: renderTitle, play: renderPlay, result: renderResult };

  function show(screen) {
    app.screen = screen;
    ui.play.leave();
    var root = doc.getElementById('app');
    root.textContent = '';
    root.setAttribute('data-screen', screen);
    root.removeAttribute('data-screen-unknown');
    root.removeAttribute('data-phase');
    RENDER[screen](root);
  }

  // ---- 起動 ----
  // 確認用の URL か（本物の保存を読み書きしない。docs/api.md 9節「URL の引数」）
  ui.isCheckUrl = function (q) {
    return ['seed', 'screen', 'preset', 'selftest'].some(function (k) { return q.has(k); });
  };

  // 保存を読んで、画面を出す。ページを開いたときと同じ形（自己テストは、これで「開き直し」をまねる）
  function open(screen, preset) {
    app.state = null;
    app.look = null;
    app.still = true;
    app.seriesKind = undefined;
    ui.saved.load();
    ui.sound.on = ui.saved.data.sound;
    if (preset && !loadPreset(screen, preset)) throw new Error('知らない見本: ' + screen + ':' + preset);
    show(screen);
  }

  function render() {
    if (!doc) return;
    var root = doc.getElementById('app');
    if (!root) return;
    var html = doc.documentElement;
    var q = params();
    ui.params = { screen: q.get('screen'), preset: q.get('preset'), seed: q.get('seed'), selftest: q.has('selftest') };
    if (ui.isCheckUrl(q)) ui.store.disable();

    var want = ui.params.screen || 'title';
    var known = SCREENS.indexOf(want) >= 0;
    var screen = known ? want : 'title';

    // 開いたときの画面を（もう一度）作る。自己テストも、動かしたあとにこれで見本へ戻す
    ui.reopen = function () { open(screen, ui.params.preset); };

    var failure = null;
    try {
      ui.reopen();
      if (ui.params.preset) html.setAttribute('data-preset', ui.params.preset);
      if (!known) root.setAttribute('data-screen-unknown', want);
      html.setAttribute('data-ready', '1');
    } catch (e) {
      html.setAttribute('data-ready', 'error');
      html.setAttribute('data-error', String(e && e.message ? e.message : e));
      failure = e;
    }
    // 画面の描画で例外が出ても自己テストは走らせ、結果を DOM に残す（src/ui/selftest.js。検査用の1枚にだけ入る）
    if (ui.params.selftest && typeof ui.runSelfTest === 'function') ui.runSelfTest();
    if (failure) throw failure;
  }

  ui.render = render;
  ui.open = open;
  ui.show = show;
  ui.start = start;
  ui.app = app;

  if (doc) {
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', render, { once: true });
    else render();
  }
})();
