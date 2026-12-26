// ドパブロックの画面：タイトル・結果と、画面の切り替え・見本・起動。プレイ画面は src/ui/play.js、図鑑は src/ui/album.js、面を選ぶ画面（一覧）は src/ui/map.js。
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
  // clear（面の終わり）は、プレイ画面に札を重ねたもの。遊んでいる途中は play のままで、見本として開いたときだけ clear になる
  var SCREENS = ['title', 'map', 'play', 'clear', 'finale', 'result', 'album'];
  // 前の形（8面・5面）の見本と自己テストに出す盤の id（面の順）。島の回（見本の island）は、いつも島の盤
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
    n159: [[3, 5, 0], [7, 3, 1], [15, 3, 0], [0, 5, 3], [4, 0, 5], [8, 0, 3], [13, 0, 2], [14, 2, 0], [5, 2, 0], [9, 2, 0], [1, 2, 0], [2, 0, 2], [3, 2, 0], [6, 2, 0], [7, 0, 2], [10, 5, 3], [11, 0, 2], [12, 2, 0], [15, 4, 3], [16, 0, 2], [17, 5, 3]],
    n080: [[4, 2, 4], [13, 1, 0], [5, 2, 5], [11, 0, 4], [15, 5, 5], [12, 5, 3], [3, 3, 4], [10, 4, 3], [0, 3, 3], [6, 4, 3], [7, 0, 0], [8, 5, 3], [11, 1, 0], [14, 1, 0], [2, 1, 0], [3, 1, 0], [5, 3, 3], [9, 2, 0], [1, 2, 6], [15, 5, 2]],
    n196: [[0, 5, 2], [4, 4, 2], [17, 4, 4], [18, 5, 4], [2, 0, 6], [9, 5, 6], [12, 0, 5], [20, 0, 0], [22, 5, 5], [13, 5, 5], [15, 5, 5], [8, 5, 5], [16, 0, 5], [17, 0, 7], [18, 0, 7], [3, 4, 5], [7, 4, 5], [10, 5, 5], [11, 0, 7], [19, 5, 5], [21, 5, 5], [0, 1, 6], [1, 1, 0], [4, 1, 0], [5, 0, 0], [6, 1, 0], [14, 0, 7]],
  };

  // 見本：開くたびに同じ見た目になる状態（乱数は固定。時刻や終わらないアニメーションを入れない）
  // series：タイトルの見本でシリーズの見分けを上書きする値（ホスト名を見ない）
  // run：回の作り方。seed と from はエンジンの create へ（island があれば島の回、なければ boards に BOARDS を足す）、ほかは playOut（下）。
  // 評価は、指した手から決まる（画面が決めない）。もらうアイテムの種類は seed で変わる
  var THIRD = { stage: 3, items: { hammer: 1, bomb: 1 } };
  // 1面めから遊んで、3面めは置き直しが2手よけい。clear を見本なしで開いたときも、これ
  var GREAT = { mode: 'normal', solve: 3, detours: { 3: [0, 2] }, moves: 19 };
  // 8面を消し切って、評価がいろいろ（result を見本なしで開いたとき）
  var MIXED = { mode: 'normal', solve: 9, detours: { 2: [0, 2], 3: [0, 10], 4: [12, 2], 6: [0, 2], 7: [10, 8] } };
  // 続きの見本：1つめの島の3面めの途中
  var LEFT = { mode: 'normal', island: 1, from: THIRD, moves: 8 };
  // 一覧の見本の、面ごとの★とスコア（1つめの島の、1面めから）
  var HALFWAY = { stars: [3, 2, 4, 1, 3], scores: [1840, 1520, 2960, 980, 2310] };
  var PRESETS = [
    { screen: 'title', preset: 'series-link', series: 'link' },
    { screen: 'title', preset: 'moved', series: 'moved' },
    // left：残っている途中の回（run と同じ作り方）
    // map：一覧のモード。marks：そのモードの1つめの島の★とスコア。pick：押しておく面
    // saved：積み上げたもの [かけら, 始めのアイテムの選び, 記録]。かけら 340 は、2つめの模型の始めのほう（残りの文がいちばん長い）
    { screen: 'title', preset: 'resume', left: LEFT, saved: [340] },
    // いちばん混む形：続き、始めのアイテム2つ、シリーズのリンク
    { screen: 'title', preset: 'busy', series: 'link', left: LEFT, saved: [12860, ['bomb', 'rocket']] },
    { screen: 'map', preset: 'normal', map: 'normal', marks: HALFWAY, left: { mode: 'normal', island: 1, from: { stage: 6 }, moves: 5 } },
    // 8面めの途中で、上の段の面を押したところ（いちばん字が多い）
    { screen: 'map', preset: 'pick', map: 'normal', marks: { stars: [3, 2, 4, 1, 3, 3, 2], scores: [1840, 1520, 2960, 980, 2310, 2450, 1730] }, left: { mode: 'normal', island: 1, from: { stage: 8 }, moves: 5 }, look: { pick: 3 } },
    { screen: 'map', preset: 'dopa', map: 'dopa', marks: { stars: [4, 4, 3, 4, 4, 3, 4], scores: [2140, 2480, 1960, 2820, 2050, 2390, 3110] } },
    { screen: 'map', preset: 'save', map: 'normal', marks: HALFWAY },
    { screen: 'map', preset: 'full', map: 'normal', marks: { stars: [4, 3, 4, 3, 4, 3, 3, 4, 4, 3], scores: [1980, 2240, 2960, 2410, 2310, 2750, 2620, 3180, 2090, 3940] } },
    { screen: 'play', preset: 'normal', run: { mode: 'normal', from: THIRD } },
    { screen: 'play', preset: 'big', run: { mode: 'normal', from: { stage: 8, items: { hammer: 1, bomb: 1, rocket: 1 } } } },
    // 残り1手、ブロック3個。解き方の24手のあと、1手置き直したところ
    { screen: 'play', preset: 'last', run: { mode: 'normal', from: { stage: 8, movesLeft: 26, items: { hammer: 1 } }, moves: 24, then: [[6, 3, 4]] }, look: { warn: true } },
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
    // れんぞく11個めと、15個めの節目。大きな字が盤に透けて重なり、粒が画面の端まで飛んだ瞬間（下ごしらえ3手のあと、続けて出した。shout は、最後に出した所）
    { screen: 'play', preset: 'call', run: { mode: 'normal', from: THIRD, moves: 14 }, look: { shout: { x: 6, y: 4 } } },
    { screen: 'play', preset: 'call-big', run: { mode: 'normal', from: THIRD, moves: 18 }, look: { shout: { x: 6, y: 5 } } },
    // 持ち手数がなくなったところ（続けて7個出したあと）
    { screen: 'play', preset: 'stuck', run: { mode: 'normal', from: { stage: 3, movesLeft: 10, items: { hammer: 1, bomb: 1 } }, moves: 10 } },
    // 手数の警告。解き方の1手め（下ごしらえ）を置いて、余裕がちょうど5に減ったところ
    { screen: 'play', preset: 'warn', run: { mode: 'normal', from: { stage: 3, movesLeft: 22, items: { hammer: 1, bomb: 1 } }, moves: 1 }, look: { warn: true } },
    // 「ここまで！」。1個を動かして元のマスへ戻し、手数を残したまま届かなくなった。1手もどせる
    { screen: 'play', preset: 'over', run: { mode: 'normal', from: { stage: 3, movesLeft: 20, items: {} }, then: [[6, 4, 6], [6, 4, 5]] } },
    // アイテムを使っても届かなくなった。もどすと、アイテムも返る
    { screen: 'play', preset: 'over-item', run: { mode: 'normal', from: { stage: 3, movesLeft: 12, items: { bomb: 1 } }, moves: 12, use: { item: 'bomb', x: 0, y: 0 } } },
    // 面の終わり。どれも3面め（最短19手、始め30手）を消し切ったところ
    { screen: 'clear', preset: 'great', run: GREAT },
    { screen: 'clear', preset: 'best', run: { mode: 'normal', from: { stage: 3, items: { hammer: 1, bomb: 1, rocket: 1 } }, moves: 19 } },
    { screen: 'clear', preset: 'item', run: { seed: 2, mode: 'normal', from: THIRD, moves: 19 } },
    { screen: 'clear', preset: 'close', run: { mode: 'normal', from: { stage: 3, movesLeft: 19, items: { hammer: 1 } }, moves: 19 } },
    { screen: 'clear', preset: 'good', run: { mode: 'normal', from: THIRD, detours: { 3: [11, 2] }, moves: 19 } }, // 半分で途切れた
    { screen: 'clear', preset: 'plain', run: { mode: 'normal', from: THIRD, detours: { 3: [11, 8] }, moves: 19 } },
    { screen: 'clear', preset: 'dopa', run: { mode: 'dopa', until: 'clear' } },
    { screen: 'finale', preset: 'dopa', run: { mode: 'dopa', until: 'result' } },
    // れんぞくが3桁（出せないものはハンマーで壊して、途切れさせない）
    // had：この回の前までの、かけら（と記録）。模型の伸びは、ふつうに結果に着いたときと同じ道（saved.arrive）で作る
    { screen: 'result', preset: 'clear', run: { mode: 'normal', until: 'result' }, had: [3500, { bestStage: 8, bestStreak: 48, bestScore: { normal: 9000, dopa: 0 } }] },
    // 6面めで手数がなくなって、おわった（残り3個）
    { screen: 'result', preset: 'miss', run: { mode: 'normal', solve: 6, detours: { 2: [0, 8], 4: [12, 6] }, moves: 15, quit: true }, had: [1240, { bestStage: 5, bestStreak: 30, bestScore: { normal: 12000, dopa: 0 } }] },
    { screen: 'result', preset: 'dopa', run: { mode: 'dopa', until: 'result' }, had: [3900] },
    // 3面めで「おわる」。遊び直せる面と、まだ着いていない面
    { screen: 'result', preset: 'dopa-stop', run: { mode: 'dopa', until: 'result', detours: { 2: [6, 2] }, stop: [3, 8] }, had: [0] },
    // この回で「きょうりゅう」ができて、余りが「ロケット」に入った
    { screen: 'result', preset: 'model', run: MIXED, had: [560, { bestStage: 8, bestStreak: 30, bestScore: { normal: 9000, dopa: 0 } }] },
    // 6つともできたあと
    { screen: 'result', preset: 'all', run: MIXED, had: [9100] },
    { screen: 'album', preset: 'empty' },
    { screen: 'album', preset: 'half', saved: [1360, ['bomb'], { clears: 2, bestStage: 8, bestStreak: 64, bestScore: { normal: 12480, dopa: 0 } }] },
    { screen: 'album', preset: 'full', saved: [48260, [], { clears: 128, bestStage: 8, bestStreak: 148, bestScore: { normal: 48650, dopa: 36540 } }] },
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
  // state：いまの回。look：見本の途中の形。map：一覧のモード。still：見本として開いた（動かない）
  var app = { screen: 'title', map: 'normal', seriesKind: undefined, state: null, look: null, still: false, solution: SOLUTION, boards: BOARDS, createFixed: createFixed, createIsland: createIsland, changed: changed };

  // 回の状態が変わった。プレイ画面（src/ui/play.js の setState）と、面のやり直し（replay）が呼ぶ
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

  // 島1の回を始める（盤は面ごとに決まっている）
  function createIsland(mode, from, seed) {
    return Dopa.engine.create({ seed: seed || 1, mode: mode, island: 1, from: from });
  }

  // 見本の回：決まった操作を順に指す。
  // - solve：この面に着くまで、解き方のとおりに消し切る（面の数より大きければ、結果まで）。moves：着いた面の解き方の、始めの何手か（then は、そのあとの手、use は、そのあとに使うアイテム）
  // - detours：{ 面: [何手めのあと, 手数] }。そこで、1個を行ったり来たりさせて手数を使う（れんぞくも途切れる）
  // - until：その局面まで進める（出せるものを出し、出せるものがなくなったら、数を足したハンマーで壊す）。
  //   stop：[面, 手数]。その面でそれだけ指したところで「おわる」
  // - quit：最後に、止まるか、もう消し切れなくなるまで置き直して「おわる」
  function playOut(run) {
    var state = (run.island ? createIsland : createFixed)(run.mode, run.until && run.mode === 'normal' ? { items: { hammer: 99 } } : run.from, run.seed);
    var solve = function (count) {
      var stage = state.stage;
      var way = SOLUTION[state.boards[stage - 1].id].slice(0, count);
      var detour = (run.detours && run.detours[stage]) || [-1, 0];
      way.forEach(function (m, i) {
        if (i === detour[0]) for (var k = 0; k < detour[1]; k++) state = wander(state, k);
        state = act(state, { type: 'move', id: m[0], to: { x: m[1], y: m[2] } });
      });
    };
    var out = function () {
      var b = Dopa.engine.view(state).board;
      for (var i = 0; i < b.blocks.length; i++) {
        var exit = Dopa.board.reach(b, b.blocks[i].id).filter(function (r) { return r.exit; })[0];
        if (exit) return { type: 'move', id: b.blocks[i].id, to: { x: exit.x, y: exit.y } };
      }
      return { type: 'item', item: 'hammer', x: b.blocks[0].x, y: b.blocks[0].y };
    };
    var turns = 0; // この面で何手めか（detours のため。よけいな手は数えない）
    while (run.until && state.phase !== run.until && !(run.stop && state.stage === run.stop[0] && turns === run.stop[1])) {
      var stray = run.detours && run.detours[state.stage];
      if (state.phase === 'clear') {
        state = act(state, { type: 'next' });
        turns = 0;
        continue;
      }
      if (stray && stray[0] === turns) for (var n = 0; n < stray[1]; n++) state = wander(state, n);
      state = act(state, out());
      turns++;
    }
    if (run.stop) return act(state, { type: 'giveUp' });
    while (run.solve && state.phase !== 'result' && state.stage < run.solve) {
      solve();
      state = act(state, { type: 'next' });
    }
    if (run.moves) solve(run.moves);
    (run.then || []).forEach(function (m) { state = act(state, { type: 'move', id: m[0], to: { x: m[1], y: m[2] } }); });
    if (run.use) state = act(state, Object.assign({ type: 'item' }, run.use));
    if (!run.quit) return state;
    for (var k = 0; state.phase === 'play'; k++) state = wander(state, k);
    return act(state, { type: 'giveUp' });
  }

  // 出さずに1手使う。k が偶数なら1個を隣へ動かし、奇数ならその1個を元のマスへ戻す
  var strayed = null;
  function wander(state, k) {
    if (k % 2) return act(state, strayed);
    var b = Dopa.engine.view(state).board;
    for (var i = 0; i < b.blocks.length; i++) {
      var k0 = b.blocks[i];
      var cells = Dopa.board.reach(b, k0.id).filter(function (r) { return !r.exit; });
      var next = cells.filter(function (r) { return r.x !== k0.x || r.y !== k0.y; })[0];
      if (!next || cells.every(function (r) { return r.x !== k0.x || r.y !== k0.y; })) continue; // 出口の前にいるものは、戻すと出てしまう
      strayed = { type: 'move', id: k0.id, to: { x: k0.x, y: k0.y } };
      return act(state, { type: 'move', id: k0.id, to: { x: next.x, y: next.y } });
    }
    throw new Error('見本の回で、置き直せるブロックがない');
  }

  // 見本の状態を作る。知らない見本なら false
  function loadPreset(screen, preset) {
    for (var i = 0; i < PRESETS.length; i++) {
      if (PRESETS[i].screen !== screen || PRESETS[i].preset !== preset) continue;
      if (PRESETS[i].series) app.seriesKind = PRESETS[i].series;
      if (PRESETS[i].run) app.state = playOut(PRESETS[i].run);
      if (PRESETS[i].had) ui.saved.arrive(app.state, PRESETS[i].had[0], PRESETS[i].had[1]);
      if (PRESETS[i].saved) {
        var kept = PRESETS[i].saved;
        var old = ui.saved.data.progress;
        ui.saved.data.progress = Object.assign({}, old, { shards: kept[0], records: Object.assign({}, old.records, kept[2]) });
        ui.saved.data.startItems = kept[1] || [];
      }
      if (PRESETS[i].map) app.map = PRESETS[i].map;
      if (PRESETS[i].marks) mark(app.map, PRESETS[i].marks);
      if (PRESETS[i].left) {
        var left = playOut(PRESETS[i].left);
        ui.saved.data.runs[left.mode] = left;
        ui.saved.data.mode = left.mode;
      }
      app.look = PRESETS[i].look || null;
      return true;
    }
    return false;
  }

  // 1つめの島の★とスコアを入れる（見本だけ）
  function mark(mode, marks) {
    var P = Dopa.progress;
    var one = function (list) { var table = {}; table[mode] = [list]; return table; };
    ui.saved.data.progress = Object.assign({}, ui.saved.data.progress, { stars: P.cleanStars(one(marks.stars)), scores: P.cleanScores(one(marks.scores)) });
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

  // モードのボタン。そのモードの一覧へ行く
  function modeButton(mode, note, primary) {
    return el('button', { type: 'button', 'data-mode': mode, 'data-primary': primary, class: primary ? 'mode primary' : 'mode', onclick: function () {
      app.map = mode;
      app.look = null;
      app.still = false;
      show('map');
      ui.sound.play('pick');
    } }, [
      el('span', { 'data-nowrap': true, text: Dopa.config.runs[mode].label }),
      el('span', { class: 'mode-note', 'data-nowrap': true, text: note }),
    ]);
  }

  // つづきから。どの回の続きか（モードとステージと何面めか）も見せる
  function resumeButton(run) {
    var v = Dopa.engine.view(run);
    return el('button', { type: 'button', 'data-resume': v.mode, 'data-primary': true, class: 'mode primary', onclick: function () { play(run); } }, [
      el('span', { 'data-nowrap': true, text: 'つづきから' }),
      el('span', { class: 'mode-note', 'data-nowrap': true, text: v.modeLabel + '・' + v.islandLabel + '・' + v.stage + 'めんめ' }),
    ]);
  }

  // タイトルのボタンの並び。続きがあれば「つづきから」が主ボタン
  function titleActions() {
    var run = ui.saved.latest();
    if (!run) return el('div', { class: 'actions' }, [modeButton('dopa', MODE_NOTE.dopa, false), modeButton('normal', MODE_NOTE.normal, true)]);
    return el('div', { class: 'actions' }, [el('div', { class: 'pair' }, [modeButton('dopa', 'ステージへ', false), modeButton('normal', 'ステージへ', false)]), resumeButton(run)]);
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
    var picker = ui.album.picker();
    root.appendChild(
      el('div', { class: picker ? 'screen title packed' : 'screen title' }, [
        el('div', { class: 'title-head' }, [
          el('h1', { 'data-nowrap': true, text: 'ドパブロック' }),
          el('p', { class: 'sub', 'data-nowrap': true, text: 'スイスイ出して、ぜんぶ消す' }),
        ]),
        el('div', { class: 'art-box' }, [titleArt()]),
        el('div', { class: 'title-row' }, [el('p', { class: 'ver', text: 'ver ' + Dopa.config.version }), soundButton()]),
        ui.album.card(function () {
          show('album');
          ui.sound.play('pick');
        }),
        seriesNote(),
        picker,
        titleActions(),
      ]),
    );
    ui.saved.newsSeen = true;
  }

  // ---- 面を選ぶ画面 ----
  function renderMap(root) {
    var mode = app.map;
    ui.map.render(root, {
      mode: mode,
      run: ui.saved.data.runs[mode],
      still: app.still,
      pick: app.look && app.look.pick,
      resume: play,
      start: function (at) { start(mode, at); },
      back: function () { show('title'); },
    });
  }

  // ---- 回を始める ----
  // at：{ island, stage }。省くと、一覧の次に遊ぶところから。シードは起動時の引数か時刻（変わるのは、もらうアイテムの種類だけ）
  function start(mode, at) {
    play(ui.saved.begin(ui.params && ui.params.seed ? ui.params.seed : Date.now(), mode, at));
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

  function renderClear(root) {
    if (!app.state) app.state = playOut(GREAT);
    renderPlay(root);
  }

  // ---- 全部クリアのお祝い ----
  // before：いままで出ていた画面（盤が片付くところを見せる）
  function renderFinale(root, before) {
    if (!app.state) app.state = playOut(MIXED);
    ui.finale.enter(root, Dopa.engine.view(app.state), { still: app.still, before: before, done: function () { show('result'); } });
  }

  // ---- 結果 ----
  // ドパモードは、ひらがな・カタカナだけで、手数を出さない（D-018）
  // 前の記録を超えた印。どれを超えたかは addRun の beats が決める
  function beat(name) {
    var last = ui.saved.last;
    return last && last.beats.indexOf(name) >= 0 ? el('span', { class: 'beat', 'data-beat': name, 'data-nowrap': true, text: 'きろく こうしん！' }) : null;
  }
  var RESULT_WORDS = {
    normal: { done: '面クリア！', until: '面まで いけたね！', praise: 'ぜんぶ消せたね、すごーい！', rest: ['面めは、あと', '個だったよ'], score: 'スコア', stage: '面', now: 'ここまで', best: '最高のれんぞく', unit: '個', shards: 'かけら', again: 'もう1回', title: 'タイトルへ' },
    dopa: { done: 'めん クリア！', until: 'めんまで いけたね！', praise: 'ぜんぶ けせたね、すごーい！', rest: ['めんめは、あと', 'こ だったよ'], score: 'スコア', stage: 'めん', now: 'ここまで', best: 'さいこう れんぞく', unit: 'こ', shards: 'かけら', replay: 'すきな めんから もういちど！', again: 'もう1かい', title: 'タイトルへ' },
  };

  // 面の並び。消し切った面には評価、途中で終わった面には「ここまで」、着いていない面は数字だけ。
  // ドパモードは、着いた面がボタンになり、押すとその面から遊び直せる（D-043）
  function stageList(v, w, on) {
    var r = v.result;
    var first = (r.cleared ? r.stages : r.stage - 1) - r.grades.length + 1; // grades の1つめの面（見本は、途中の面から始まることがある）
    var list = [];
    for (var stage = 1; stage <= r.stages; stage++) list.push(stageCell(stage, r.grades[stage - first], stage <= r.stage, r, w, on));
    return el('div', { class: 'stages', 'data-grades': true }, list);
  }
  function stageCell(stage, key, reached, r, w, on) {
    var grade = key && Dopa.config.rating.grades.filter(function (g) { return g.key === key; })[0];
    var again = reached && w.replay;
    var word = grade ? grade.label : reached && !r.cleared && stage === r.stage ? w.now : null;
    return el(again ? 'button' : 'div', {
      type: again ? 'button' : null,
      class: 'stage-cell' + (reached ? '' : ' far'),
      'data-grade': key,
      'data-replay': again ? stage : null,
      onclick: again ? on(function () { replay(stage); }) : null,
    }, [
      el('span', { class: 'stage-name', 'data-nowrap': true }, [again ? kit.icon('again') : null, el('b', { text: String(stage) }), w.stage]),
      word ? el('span', { class: 'stage-word', 'data-nowrap': true, text: word }) : null,
    ]);
  }

  // 着いた面を選んで、そこから遊び直す。盤・残すスコア・かけらは、エンジンが決める
  function replay(stage) {
    var r = Dopa.engine.replay(app.state, stage);
    if (r.events[0].type === 'rejected') return;
    changed(r.state); // やり直しも途中の回として残す（1手も指さずに閉じても、続きから遊べる）
    play(r.state);
  }

  function renderResult(root, before) {
    if (!app.state) {
      app.state = playOut(MIXED);
      ui.saved.arrive(app.state, 1950);
    }
    var last = ui.saved.last; // かけらと記録は、結果に着いたときに1回だけ足してある（src/ui/saved.js）
    var v = Dopa.engine.view(app.state);
    var w = RESULT_WORDS[v.mode];
    var openAt = app.still ? 0 : performance.now() + ui.timing().guard; // 盤の連打が、ボタンに届かないように
    var on = function (fn) {
      return function () { if (performance.now() >= openAt) fn(); };
    };
    var fact = function (cls, label, plus, value, more) {
      return el('p', { class: 'fact ' + cls + (more ? ' beaten' : '') }, [el('span', { 'data-nowrap': true, text: label }), el('span', { 'data-nowrap': true }, [plus, el('b', { text: kit.number(value) }), w.unit]), more]);
    };
    // 1個も消さずに終わったら、かけらは出さない（「＋0」を見せない）
    var shards = v.result.shards ? fact('result-shards', w.shards, '＋', v.result.shards) : null;
    var growth = ui.growth.make(last, { mode: v.mode, still: app.still, from: shards, app: root });
    root.setAttribute('data-phase', v.phase);
    root.appendChild(
      el('div', { class: 'screen result', 'data-mode': v.mode, 'data-cleared': v.result.cleared }, [
        v.result.cleared ? ui.finale.dress() : null,
        el('div', { class: 'result-head' }, [
          el('h1', { 'data-nowrap': true, class: v.result.cleared ? null : 'until', text: v.result.cleared ? v.result.stages + w.done : v.result.stage + w.until }, v.result.cleared ? [ui.finale.crown()] : null),
          el('p', { class: v.result.cleared ? 'result-word result-praise' : 'result-word', 'data-nowrap': true }, v.result.cleared ? [w.praise] : [v.result.stage + w.rest[0] + ' ', el('b', { text: String(v.result.blocksLeft) }), ' ' + w.rest[1]]),
          beat('bestStage'),
        ]),
        el('div', { class: beat('bestScore') ? 'medal beaten' : 'medal' }, [
          el('p', { class: 'medal-label', 'data-nowrap': true, text: w.score }),
          el('p', { class: 'medal-number', 'data-nowrap': true, 'data-score': v.result.score, text: kit.number(v.result.score) }),
          beat('bestScore'),
        ]),
        w.replay ? el('p', { class: 'replay-word', 'data-nowrap': true, text: w.replay }) : null,
        stageList(v, w, on),
        el('div', { class: 'facts' }, [fact('result-streak', w.best, null, v.result.bestStreak, beat('bestStreak')), shards]),
        growth.node,
        el('div', { class: 'actions' }, [
          el('button', { type: 'button', 'data-go': 'title', onclick: on(function () { show('title'); }) }, [el('span', { 'data-nowrap': true, text: w.title })]),
          el('button', { type: 'button', class: 'primary', 'data-primary': true, 'data-go': 'again', onclick: on(function () { start(v.mode, v.result.restart ? { island: v.island, stage: v.result.restart } : null); }) }, [el('span', { 'data-nowrap': true, text: w.again })]),
        ]),
      ]),
    );
    if (v.result.cleared) ui.finale.fade(root, before);
    growth.start();
  }

  // ---- 図鑑 ----
  function renderAlbum(root) {
    ui.album.render(root, function () { show('title'); });
  }

  var RENDER = { title: renderTitle, map: renderMap, play: renderPlay, clear: renderClear, finale: renderFinale, result: renderResult, album: renderAlbum };

  function show(screen) {
    app.screen = screen;
    ui.play.leave();
    ui.growth.stop();
    ui.finale.leave();
    ui.buzz.stop();
    var root = doc.getElementById('app');
    var before = root.firstElementChild;
    root.textContent = '';
    root.setAttribute('data-screen', screen);
    root.removeAttribute('data-screen-unknown');
    root.removeAttribute('data-phase');
    RENDER[screen](root, before);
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
    app.map = 'normal';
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
