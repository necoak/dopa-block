// 画面内の自己テスト。URL に ?selftest を付けたときだけ動く（src/ui/boot.js の起動から呼ばれる）。
// 土台はドパ球（dopa-yakyu）の src/ui/selftest.js を移したもの（S-04）。全画面に共通の項目だけを置く。
// 画面ごとの項目は、画面のファイルか src/ui/selftest-*.js で ui.registerSelfTest を呼んで足す（ドパ拳 T-208）。
//
// 結果の書き方（tools/shot.mjs と tests/e2e/support.mjs が読む約束。docs/api.md 9節）
// - 実行中は html[data-selftest="running"]、終わると "pass"（全項目合格）か "fail"（1つでも不合格）
// - pre#selftest-result（hidden 属性付き。なければ body の最後に作る）に JSON を書く:
//   { screen, viewport: {width, height}, passed, failed, results: [{ name, ok, detail }] }
//
// 項目の足し方は src/ui/testapi.js（登録口 ui.registerSelfTest。本番の1枚にも入る）。
// このファイルは検査用の1枚（dist/index.test.html）にだけ入り、登録された項目（ui.selfTests）を走らせる。
//
// 画面側の目印
//   data-primary        : その画面でふつうに進む主ボタン
//   data-confirm        : 2回押しのボタン（「おわる」など取り返せない選択）。いちばん下には置かない（企画書 V1）
//   data-nowrap         : 1行で見せる文字（面の位置、手数、アイテムの名前など）。折れたら不合格
//   data-name           : 人の名前（このゲームには出てこない。検査だけ残す）。"clip" は末尾を「…」で省いてよい小さな枠
//   data-allow-overflow : この要素とその子孫は「はみ出し」の検査から外す（意図した飾りなど）
//   data-allow-scroll   : #app の中にこの属性があれば「縦に1画面に収まる」の検査を外す（図鑑など、縦に長い画面）
//   .scroll             : 中だけが縦に動く箱。箱の中の要素は「縦に1画面に収まる」で比べない（箱そのものは比べる）
//   ui.screenBusy       : 画面が分けて計算している途中なら、終わると解決する Promise を置く。自己テストはそれを待ってから測る
//   ui.screenSettle     : 短い間だけ見た目が変わっている途中なら、落ち着くと解決する Promise を置く。
//                         自己テストは全部終わったあと、結果を書く前にそれを待つ（スクリーンショットを落ち着いた見た目で撮る）
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});

  // 登録された項目（src/ui/testapi.js の ui.registerSelfTest が溜める）
  var tests = (ui.selfTests = ui.selfTests || []);

  // 誤差の許し（サブピクセルの丸め）
  var EPSILON_PX = 1;
  // detail に並べる違反の数の上限
  var MAX_LISTED = 5;

  function describe(node) {
    var s = node.tagName.toLowerCase();
    if (node.id) s += '#' + node.id;
    if (typeof node.className === 'string' && node.className.trim()) {
      s += '.' + node.className.trim().split(/\s+/).join('.');
    }
    var text = (node.textContent || '').replace(/\s+/g, ' ').trim();
    if (text) s += ' "' + (text.length > 16 ? text.slice(0, 16) + '…' : text) + '"';
    return s;
  }

  function isVisible(node) {
    if (node.closest('[hidden]')) return false;
    var style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    var r = node.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function listResult(bad, okDetail) {
    if (bad.length === 0) return { ok: true, detail: okDetail };
    var shown = bad.slice(0, MAX_LISTED).join(' / ');
    if (bad.length > MAX_LISTED) shown += ' ほか' + (bad.length - MAX_LISTED) + '件';
    return { ok: false, detail: shown };
  }

  // タップ領域の最小値は CSS の --tap-min から読む（数値を二か所に書かない）
  function tapMin() {
    var v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tap-min'));
    return isFinite(v) && v > 0 ? v : null;
  }

  // ---- 全画面に共通の項目 ----

  ui.registerSelfTest('起動エラーなし', function () {
    var html = document.documentElement;
    if (html.getAttribute('data-ready') !== 'error') return true;
    return 'data-error=' + html.getAttribute('data-error');
  });

  ui.registerSelfTest('起動が終わった', function () {
    return document.documentElement.getAttribute('data-ready') === '1' || 'html[data-ready] が 1 になっていません';
  });

  ui.registerSelfTest('画面が描かれた', function (ctx) {
    var root = ctx.root;
    if (!root) return '#app がありません';
    var unknown = root.getAttribute('data-screen-unknown');
    if (unknown !== null) return '知らない画面名です: ' + unknown;
    var want = ctx.params && ctx.params.screen;
    var got = root.getAttribute('data-screen');
    if (want && got !== want) return '画面が違います: 求めた ' + want + '、出たのは ' + got;
    if (root.children.length === 0) return '#app が空です';
    return { ok: true, detail: got };
  });

  ui.registerSelfTest('横スクロールなし', function () {
    var sw = document.documentElement.scrollWidth;
    var vw = window.innerWidth;
    return { ok: sw <= vw, detail: 'scrollWidth=' + sw + ' innerWidth=' + vw };
  });

  // 縦に1画面に収まっているかを調べ、問題の一覧を返す。
  // まず html の scrollHeight を表示領域の高さと比べる。画面の入れ物が高さを表示領域に合わせて
  // 中身を切る作り（overflow:hidden）だと、それだけでははみ出しが見えないので、
  // #app の中の要素の上端・下端も、#app の枠（と表示領域）と比べる。
  // .scroll（中だけが動く箱）と [data-allow-overflow] の中の要素は比べない（箱そのものは比べる）
  ui.fitProblems = function (root) {
    var bad = [];
    var html = document.documentElement;
    if (html.scrollHeight > window.innerHeight + EPSILON_PX) {
      bad.push('scrollHeight=' + html.scrollHeight + ' > innerHeight=' + window.innerHeight);
    }
    if (!root) return bad;
    var box = root.getBoundingClientRect();
    var style = getComputedStyle(root);
    var top = Math.max(0, box.top + (parseFloat(style.borderTopWidth) || 0)) - EPSILON_PX;
    var bottom = Math.min(window.innerHeight, box.bottom - (parseFloat(style.borderBottomWidth) || 0)) + EPSILON_PX;
    var nodes = root.querySelectorAll('*');
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (node.parentElement && node.parentElement.closest('.scroll')) continue;
      if (node.closest('[data-allow-overflow]') || !isVisible(node)) continue;
      var r = node.getBoundingClientRect();
      if (r.bottom > bottom || r.top < top) {
        bad.push(describe(node) + ' 縦位置 ' + Math.round(r.top) + '〜' + Math.round(r.bottom) + '（枠 ' + Math.round(top) + '〜' + Math.round(bottom) + '）');
      }
    }
    return bad;
  };

  ui.registerSelfTest('縦に1画面に収まる', function (ctx) {
    var sh = document.documentElement.scrollHeight;
    var vh = window.innerHeight;
    var detail = 'scrollHeight=' + sh + ' innerHeight=' + vh;
    if (ctx.root && ctx.root.querySelector('[data-allow-scroll]')) return { ok: true, detail: detail + '（スクロール許可の画面）' };
    return listResult(ui.fitProblems(ctx.root), detail + '、要素はすべて #app の枠の中');
  });

  ui.registerSelfTest('はみ出しなし', function (ctx) {
    var root = ctx.root;
    var box = root.getBoundingClientRect();
    var left = Math.max(0, box.left) - EPSILON_PX;
    var right = Math.min(window.innerWidth, box.right) + EPSILON_PX;
    var bad = [];
    var nodes = root.querySelectorAll('*');
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (node.closest('[data-allow-overflow]') || !isVisible(node)) continue;
      var r = node.getBoundingClientRect();
      if (r.left < left || r.right > right) {
        bad.push(describe(node) + ' 横位置 ' + Math.round(r.left) + '〜' + Math.round(r.right));
        continue;
      }
      // 中身（文字など）が要素の幅に収まっていない（名前を「…」で省いたものは除く）
      if (node instanceof HTMLElement && node.clientWidth > 0 && node.scrollWidth > node.clientWidth + EPSILON_PX && !nameClipped(node)) {
        bad.push(describe(node) + ' 中身の幅 ' + node.scrollWidth + ' > ' + node.clientWidth);
      }
    }
    return listResult(bad, '枠 ' + Math.round(box.left) + '〜' + Math.round(box.right));
  });

  // 小さな枠の名前（[data-name="clip"]）を末尾の「…」で省いている（入れ物の中に収めている）か。
  // 大きな見出し（fit）は全部を見せる約束なので、省いていたら問題として数える
  function nameClipped(node) {
    if (node.getAttribute('data-name') !== 'clip') return false;
    var cs = getComputedStyle(node);
    return cs.textOverflow === 'ellipsis' && cs.overflowX !== 'visible';
  }

  // 折れているか：行の箱が2つ以上ある（インライン）か、中身の高さ（枠と余白を除く）が1行分（line-height。normal は字の大きさの
  // 1.25倍とみなす）の LINE_SLACK 倍を超える。折れていれば「高さ Npx（1行 Mpx）」、折れていなければ ''
  function broken(node, cs) {
    var line = parseFloat(cs.lineHeight);
    if (!isFinite(line)) line = (parseFloat(cs.fontSize) || 16) * 1.25;
    var inner = node.getBoundingClientRect().height;
    ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].forEach(function (k) { inner -= parseFloat(cs[k]) || 0; });
    var boxes = cs.display === 'inline' ? node.getClientRects().length : 1;
    return boxes > 1 || inner > line * LINE_SLACK + EPSILON_PX ? ' 高さ ' + Math.round(inner) + 'px（1行 ' + Math.round(line) + 'px）' : '';
  }

  // 名前の折れ：[data-name] の要素のうち、2行以上になっているもの・
  // 枠（親の要素）からはみ出しているもの・中身が要素の幅に収まっていないもの（「…」で省いたものは除く）の一覧
  ui.nameFitProblems = function (root) {
    var bad = [];
    var nodes = root ? root.querySelectorAll('[data-name]') : [];
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (!isVisible(node)) continue;
      var cs = getComputedStyle(node);
      var b = broken(node, cs);
      if (b) bad.push(describe(node) + ' 2行' + b);
      var r = node.getBoundingClientRect();
      var box = node.parentElement.getBoundingClientRect();
      if (r.left < box.left - EPSILON_PX || r.right > box.right + EPSILON_PX) bad.push(describe(node) + ' 枠の外');
      else if (cs.display !== 'inline' && node.scrollWidth > node.clientWidth + EPSILON_PX && !nameClipped(node)) {
        bad.push(describe(node) + ' 中身の幅 ' + node.scrollWidth + ' > ' + node.clientWidth);
      }
    }
    return bad;
  };

  ui.registerSelfTest('名前が1行で枠に収まる', function (ctx) {
    var n = ctx.root ? ctx.root.querySelectorAll('[data-name]').length : 0;
    return listResult(ui.nameFitProblems(ctx.root), n + '個');
  });

  // 1行で見せるべき文字（面の位置、手数など。目印は data-nowrap）が折り返していないかを調べ、問題の一覧を返す。
  // 「はみ出しなし」は枠の外に出たものしか見つけられず、狭い枠で1文字ずつ折れた崩れを見逃すので、別に調べる。
  // 折れたかどうかは broken（上）
  var NOWRAP_SELECTOR = '[data-nowrap]';
  var LINE_SLACK = 1.5;
  ui.nowrapProblems = function (root) {
    var bad = [];
    if (!root) return bad;
    var nodes = root.querySelectorAll(NOWRAP_SELECTOR);
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (!isVisible(node)) continue;
      var b = broken(node, getComputedStyle(node));
      if (b) bad.push(describe(node) + b);
    }
    return bad;
  };

  ui.registerSelfTest('1行の文字が折れていない', function (ctx) {
    var count = ctx.root ? ctx.root.querySelectorAll(NOWRAP_SELECTOR).length : 0;
    return listResult(ui.nowrapProblems(ctx.root), count + '個');
  });

  // 企画書 V1：いちばん下のボタンは「2回押しの確かめが要らない、その画面でふつうに進むボタン」。
  // 片手でスマホの下を連打していると最下段を踏むので、そこに「おわる」のような取り返せない行動を置かない。
  //
  // 数え方：いまの画面の、表示領域に入っていて押せるボタンのうち、いちばん下の行にあるものを見る
  // （スクロールする箱の中のカードは、表示領域からはみ出していれば見ない）。それが2回押しのボタン（[data-confirm]）なら問題。
  // ただし、その画面の主ボタン（[data-primary]）自身の確かめは数えない。
  // 2回押しのボタンには必ず [data-confirm] を付ける
  var BTN_SELECTOR = 'button, [role="button"]';
  ui.bottomActionProblems = function (root) {
    var bad = [];
    if (!root) return bad;
    var nodes = root.querySelectorAll(BTN_SELECTOR);
    var lowest = null;
    var list = [];
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (!isVisible(node) || node.disabled || node.getAttribute('aria-disabled') === 'true') continue;
      var r = node.getBoundingClientRect();
      // 画面に出ていない（スクロールする箱の中で切れている）ボタンは、指が届く「いちばん下」ではない
      if (r.bottom > window.innerHeight + EPSILON_PX || r.top < -EPSILON_PX) continue;
      list.push({ node: node, bottom: r.bottom });
      if (lowest === null || r.bottom > lowest) lowest = r.bottom;
    }
    if (lowest === null) return bad;
    list.forEach(function (x) {
      if (x.bottom < lowest - EPSILON_PX) return; // いちばん下の行だけを見る
      if (!x.node.hasAttribute('data-confirm')) return;
      if (x.node.hasAttribute('data-primary')) return; // 主ボタン自身の確かめ
      bad.push('いちばん下が2回押しのボタン: ' + describe(x.node));
    });
    return bad;
  };

  ui.registerSelfTest('いちばん下のボタンが主ボタン（V1）', function (ctx) {
    var problems = ui.bottomActionProblems(ctx.root);
    if (problems.length) return listResult(problems, '');
    var nodes = ctx.root ? ctx.root.querySelectorAll(BTN_SELECTOR) : [];
    var low = null;
    for (var i = 0; i < nodes.length; i++) {
      if (!isVisible(nodes[i]) || nodes[i].disabled) continue;
      var r = nodes[i].getBoundingClientRect();
      if (r.bottom > window.innerHeight + EPSILON_PX || r.top < -EPSILON_PX) continue;
      if (low === null || r.bottom > low.bottom) low = { bottom: r.bottom, node: nodes[i] };
    }
    return { ok: true, detail: low ? 'いちばん下は「' + (low.node.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 20) + '」' : 'ボタンなし' };
  });

  ui.registerSelfTest('タップ領域が最小値以上', function (ctx) {
    var min = tapMin();
    if (min === null) return 'CSS 変数 --tap-min が読めません';
    var sel = 'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [data-tap]';
    var nodes = ctx.root.querySelectorAll(sel);
    var bad = [];
    var count = 0;
    for (var i = 0; i < nodes.length; i++) {
      if (!isVisible(nodes[i])) continue;
      count++;
      var r = nodes[i].getBoundingClientRect();
      if (r.width + EPSILON_PX < min || r.height + EPSILON_PX < min) {
        bad.push(describe(nodes[i]) + ' ' + Math.round(r.width) + '×' + Math.round(r.height));
      }
    }
    return listResult(bad, count + '個、最小 ' + min + 'px');
  });

  // 文字の大きさ（企画書 U6）：最小は CSS の --fs-min（12px）。じかに文字を持つ見えている要素を全部見る
  function fsMin() {
    var v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fs-min'));
    return isFinite(v) && v > 0 ? v : null;
  }

  ui.registerSelfTest('文字が最小の大きさ以上（U6）', function (ctx) {
    var min = fsMin();
    if (min === null) return 'CSS 変数 --fs-min が読めません';
    var nodes = ctx.root.querySelectorAll('*');
    var bad = [];
    var count = 0;
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var hasText = false;
      for (var c = node.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3 && c.nodeValue.trim()) { hasText = true; break; }
      }
      if (!hasText || !isVisible(node)) continue;
      count++;
      var size = parseFloat(getComputedStyle(node).fontSize);
      if (size + 0.01 < min) bad.push(describe(node) + ' ' + size + 'px');
    }
    return listResult(bad, count + '個、最小 ' + min + 'px');
  });

  // ---- 【動き】の項目の時計 ----
  // 画面なしの WebKit は1コマ描くのに0.5〜1.8秒かかることがあり、そのあいだに予定がたまる。たまった予定がまとめて動くと、
  // 「札が出てから 500ms 以内」「メダル → 字の順」のような項目が、画面のテンポではなく、描くのを待った長さを測ってしまう（D-102 の原因B）。
  // そこで【動き】のあいだは、setTimeout・requestAnimationFrame・performance.now・要素の動き（animate）を、1つの時計で進める：
  // - 予定は、決めた時刻の順に1つずつ動かす。そのとき時計は、ちょうどその予定の時刻を指す（描くのを待って遅れた分は数えない）。
  //   確かめる側の待ち（sleep・until）も同じ列に並ぶので、遅れたあとでも、途中の形を1つも飛ばさずに見る
  // - 要素の動きは、予定を動かす前に、始まりから時計で何ミリ秒めかの所へ合わせる
  // - 画面の計算そのものが遅い（1つの処理が長い）ときは、その分だけ時計も進む。時間の上限は、これまでどおり効く
  // 時計が、本当の時刻より先へ進むことはない（早送りはしない）。ブラウザの種類では分けない。
  ui.testClock = (function () {
    var FRAME = 1000 / 60;
    var FIRST_ID = 1e9; // 本物の予約の番号と重ならないように
    // たまった予定は、描くのを挟まずに続けて動かす（1つごとに挟むと、描くのを待つ長さが、予定の数だけかかる）。この長さまで
    var BATCH = 150;
    var HOPS = 40; // 1つ動かしたあと、それを待っていた確かめ（await のつながり）が動き終わるまでの、Promise の段の数
    var real = {
      now: performance.now.bind(performance),
      set: window.setTimeout.bind(window),
      clear: window.clearTimeout.bind(window),
      frame: window.requestAnimationFrame.bind(window),
      unframe: window.cancelAnimationFrame.bind(window),
      animate: Element.prototype.animate,
    };
    var current = Object.getOwnPropertyDescriptor(Animation.prototype, 'currentTime');
    var state = Object.getOwnPropertyDescriptor(Animation.prototype, 'playState');
    var on = false;
    var queue = []; // 予定 { id, at, run }
    var moves = []; // 動いている要素 { anim, from: 始まりの時刻, end: 長さ, over: 時計で動かすのをやめたか }
    var handed = {}; // 時計を止めたあと、本物の予約に渡したもの（番号 → 本物の番号）
    var serial = FIRST_ID;
    var time = 0; // 時計
    var base = 0; // いまの処理が始まった時刻（時計と、本物）
    var mark = 0;
    var inside = false; // 処理の途中か
    var running = false;
    var alarm = 0;
    var called = false; // 次の step を呼んである
    var since = 0; // 続けて動かし始めた本物の時刻
    var channel = new MessageChannel();
    channel.port1.onmessage = function (e) {
      if (e.data === 'end') { inside = false; return; }
      since = real.now();
      called = false;
      step();
    };
    function hop(n) {
      if (n) Promise.resolve(n - 1).then(hop);
      else {
        called = false;
        step();
      }
    }

    function first() { return queue.reduce(function (a, b) { return a && (a.at < b.at || (a.at === b.at && a.id < b.id)) ? a : b; }, null); }
    function now() {
      if (inside) time = Math.max(time, base + real.now() - mark);
      else {
        var next = first();
        time = Math.max(time, next ? Math.min(next.at, real.now()) : real.now());
      }
      return time;
    }
    function begin(at) {
      time = base = Math.max(time, at);
      align();
      mark = real.now();
      inside = true;
    }
    // 次の予定の時刻に起きる（もう過ぎていれば、すぐ）
    function arm() {
      real.clear(alarm);
      var next = on && first();
      if (!next || called) return;
      var wait = next.at - real.now();
      if (wait > 0) alarm = real.set(function () { since = real.now(); step(); }, wait);
      else {
        called = true;
        if (real.now() - since < BATCH) hop(HOPS);
        else channel.port2.postMessage('step');
      }
    }
    function step() {
      var job = on && first();
      if (!job) return;
      if (job.at > real.now()) { arm(); return; }
      queue.splice(queue.indexOf(job), 1);
      begin(job.at);
      channel.port2.postMessage('end');
      running = true;
      try {
        job.run(time);
      } finally {
        running = false;
        now();
        arm();
      }
    }
    function add(run, at) {
      var job = { id: ++serial, at: at, run: run };
      queue.push(job);
      if (!running) arm();
      return job.id;
    }
    function drop(id) {
      if (handed[id]) real.clear(handed[id]);
      queue = queue.filter(function (j) { return j.id !== id; });
    }

    // 要素の動きは、本物の時刻では進めず（pause）、時計の時刻をじかに入れる。動かしたまま時刻だけを合わせると、
    // WebKit は描いたコマの時刻で形を決めることがあり、数ミリ秒の行きもどりが出る
    function align() {
      moves = moves.filter(function (m) {
        if (m.over || !m.anim.effect.target.isConnected) return !m.over && time - m.from < m.end; // もう片付けたものは、見えない
        if (time - m.from < m.end) {
          current.set.call(m.anim, time - m.from);
          return true;
        }
        m.anim.finish();
        return false;
      });
    }
    function watch(anim) {
      var P = Animation.prototype;
      var m = { anim: anim, from: now(), end: anim.effect.getComputedTiming().endTime, over: false };
      // 確かめる側や画面が、動きを自分で止めたり終わらせたりしたら、そこからは時計で動かさない
      ['pause', 'finish', 'cancel'].forEach(function (key) {
        anim[key] = function () {
          m.over = true;
          P[key].call(anim);
        };
      });
      // 外からは、動いているものとして見える
      Object.defineProperty(anim, 'playState', {
        configurable: true,
        get: function () { return m.over ? state.get.call(anim) : now() - m.from < m.end ? 'running' : 'finished'; },
      });
      Object.defineProperty(anim, 'currentTime', {
        configurable: true,
        get: function () { return current.get.call(anim); },
        set: function (ms) {
          m.from = now() - ms;
          current.set.call(anim, ms);
        },
      });
      P.pause.call(anim);
      current.set.call(anim, 0);
      moves.push(m);
    }
    // 時計を止めるとき：残っている動きは、いまの所から本物の時刻で続ける
    function release() {
      moves.forEach(function (m) {
        delete m.anim.playState;
        delete m.anim.currentTime;
        if (!m.over) m.anim.play();
      });
      moves = [];
    }

    return {
      start: function () {
        if (on) return;
        on = true;
        time = 0;
        queue = [];
        moves = [];
        begin(real.now());
        performance.now = now;
        window.setTimeout = function (fn, ms) {
          var more = Array.prototype.slice.call(arguments, 2);
          return add(function () { fn.apply(window, more); }, now() + Math.max(0, Math.floor(ms) || 0));
        };
        window.requestAnimationFrame = function (fn) { return add(fn, (Math.floor(now() / FRAME) + 1) * FRAME); };
        window.clearTimeout = function (id) { if (id > FIRST_ID) drop(id); else real.clear(id); };
        window.cancelAnimationFrame = function (id) { if (id > FIRST_ID) drop(id); else real.unframe(id); };
        Element.prototype.animate = function () {
          var anim = real.animate.apply(this, arguments);
          if (on) watch(anim);
          return anim;
        };
      },
      // 残っている予定は、残りの長さで本物の予約に渡す（取りやめは、前の番号のままで効く）
      stop: function () {
        if (!on) return;
        var at = now();
        on = false;
        real.clear(alarm);
        performance.now = real.now;
        window.setTimeout = real.set;
        window.requestAnimationFrame = real.frame;
        Element.prototype.animate = real.animate;
        queue.forEach(function (j) { handed[j.id] = real.set(function () { delete handed[j.id]; j.run(real.now()); }, j.at - at); });
        queue = [];
        release();
      },
    };
  })();

  // ---- 実行 ----

  // 画面が分けて計算している途中なら（ui.screenBusy に Promise を置く。バランス検証など）、終わるのを待ってから測る。
  // 待つのは BUSY_WAIT_MS まで（それを過ぎたら待たずに測り、画面の自己テストが「終わっていない」と書く）
  var BUSY_WAIT_MS = 8000;
  function waitBusy() {
    var busy = ui.screenBusy;
    if (!busy || typeof busy.then !== 'function') return null;
    return Promise.race([busy, new Promise(function (resolve) { setTimeout(resolve, BUSY_WAIT_MS); })]).then(nextFrame);
  }

  // 終わりの見た目に落ち着くのを待つ（ui.screenSettle：選択のボタンの受け付け待ちなど、短い間だけ見た目が変わるもの）。
  // 自己テストが描き直したあとに待ってから結果を書くので、スクリーンショットは落ち着いた見た目で撮れる。待つのは SETTLE_WAIT_MS まで
  var SETTLE_WAIT_MS = 2000;
  function waitSettle() {
    var settle = ui.screenSettle;
    if (!settle || typeof settle.then !== 'function') return null;
    return Promise.race([settle, new Promise(function (resolve) { setTimeout(resolve, SETTLE_WAIT_MS); })]).then(nextFrame);
  }

  function nextFrame() {
    return new Promise(function (resolve) {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(function () { resolve(); });
      else setTimeout(resolve, 16);
    });
  }

  // 画面を1度消して、全部を描き直す。動かしたあとの絵は、描き直した所の境目の画素が、回によって1段ちがうことがある
  //（H-023。play:rocket の 390×844 で2画素）。全部をいっぺんに描けば、いつも同じ絵になる
  function repaint() {
    var root = document.getElementById('app');
    if (!root) return null;
    root.style.visibility = 'hidden';
    return nextFrame().then(nextFrame).then(function () {
      root.style.visibility = '';
      if (!root.getAttribute('style')) root.removeAttribute('style');
    }).then(nextFrame).then(nextFrame);
  }

  function normalize(value) {
    if (value === true) return { ok: true, detail: '' };
    if (value === false || value === undefined || value === null) return { ok: false, detail: '' };
    if (typeof value === 'string') return { ok: false, detail: value };
    if (typeof value === 'object' && 'ok' in value) {
      return { ok: !!value.ok, detail: value.detail === undefined ? '' : String(value.detail) };
    }
    return { ok: false, detail: '戻り値の形が違います: ' + String(value) };
  }

  function write(state, summary) {
    var html = document.documentElement;
    html.setAttribute('data-selftest', state);
    if (!summary) return;
    var pre = document.getElementById('selftest-result');
    if (!pre) {
      pre = document.createElement('pre');
      pre.id = 'selftest-result';
      pre.hidden = true;
      document.body.appendChild(pre);
    }
    pre.textContent = JSON.stringify(summary);
  }

  ui.runSelfTest = function () {
    write('running');
    var root = document.getElementById('app');
    var ctx = { screen: root ? root.getAttribute('data-screen') : null, root: root, params: ui.params || {} };
    var results = [];

    // 文字の読み込みと配置が落ち着いてから測る
    var ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    return ready
      .then(nextFrame)
      .then(nextFrame)
      .then(waitBusy)
      .then(function () {
        var chain = Promise.resolve();
        tests.forEach(function (t) {
          if (t.screen && t.screen !== ctx.screen) return;
          chain = chain.then(function () {
            return Promise.resolve()
              .then(function () { return t.fn(ctx); })
              .then(normalize, function (e) {
                return { ok: false, detail: '例外: ' + (e && e.message ? e.message : String(e)) };
              })
              .then(function (r) {
                results.push({ name: t.name, ok: r.ok, detail: r.detail });
              });
          });
        });
        return chain;
      })
      .then(waitSettle)
      .then(repaint)
      .then(function () {
        var failed = results.filter(function (r) { return !r.ok; }).length;
        var summary = {
          screen: ctx.screen,
          viewport: { width: window.innerWidth, height: window.innerHeight },
          passed: results.length - failed,
          failed: failed,
          results: results,
        };
        write(failed === 0 && results.length > 0 ? 'pass' : 'fail', summary);
        return summary;
      })
      .catch(function (e) {
        var summary = {
          screen: ctx.screen,
          viewport: { width: window.innerWidth, height: window.innerHeight },
          passed: 0,
          failed: 1,
          results: results.concat([{ name: '自己テストの実行', ok: false, detail: String(e && e.message ? e.message : e) }]),
        };
        write('fail', summary);
        return summary;
      });
  };
})();
