// 面を選ぶ画面（一覧）の自己テスト（docs/backlog.md T-503・T-512、docs/api.md 11.7節）。検査用の1枚 dist/index.test.html にだけ入る。
// できている島の数を決めつけない：島は config.islands のとおり、1つめと、いちばん先の島（LAST）で同じことを確かめる。
// 保存先は、作りもの（selftest-save.js の openWith）。【動き】は、1画面の上限（20秒）に入るように見本に分ける。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.testKit;
  var $ = kit.$;
  var $all = kit.$all;
  var need = kit.need;
  var click = kit.click;
  var view = kit.view;
  var same = kit.same;
  var THIRD = { stage: 3, items: { hammer: 1, bomb: 1 } };
  var STAGES = Dopa.config.islands[0].normal.length;
  var SAVE = Dopa.config.halfStages + 1; // セーブポイントの面
  var LAST = Dopa.config.islands.length; // できている、いちばん先の島
  var ENDS = LAST > 1 ? [1, LAST] : [1];

  // ---- 道具 ----
  function attr(n, name) { return n.getAttribute(name); }
  function rect(n) { return n.getBoundingClientRect(); }
  function text(sel) { return $(sel) ? $(sel).textContent : null; }
  function dataMap(mode) { return Dopa.progress.map(ui.saved.data.progress, mode); }
  function stage(n, island) { return $('[data-island="' + (island || 1) + '"] [data-stage="' + n + '"]'); }
  // 面が見えていなければ、見える所まで、指でするように一覧を動かす
  function see(at) {
    var n = stage(at.stage, at.island);
    if (rect(n).top - 6 < rect($('[data-list]')).top || rect(n).bottom + 6 > rect($('.m-foot')).top) n.scrollIntoView({ block: 'center' });
    return n;
  }
  // 見えている面を押す（輪が移るのは同じ段なので、押したあと、輪も見えるはず）
  function tapStage(at) { see(at).click(); }
  function spot(island, n) { return { island: island, stage: n }; }
  function sameSpot(a, b) { return a.island === b.island && a.stage === b.stage; }
  // 島 done までが済んだときに、次に遊ぶところ（全部済んだら、いちばん先の島の1面め）
  function after(done) { return spot(Math.min(done + 1, LAST), 1); }
  // 島 island より前が全部済んでいて、島 island の★が list
  function upTo(island, list, value) { return many(island - 1, 0).map(function () { return many(STAGES, value); }).concat([list]); }
  function runAt(mode, at) { return at && Dopa.engine.create({ seed: 1, mode: mode, island: at.island, from: { stage: at.stage } }); }
  // 1つめの島の★（とスコア）が list の、残すもの
  function had(mode, list, shards) { return hadAll(mode, [list], shards); }
  function hadAll(mode, lists, shards) { // 島の順に
    var d = Dopa.save.empty();
    var table = {};
    table[mode] = lists;
    d.progress.stars = Dopa.progress.cleanStars(table);
    d.progress.scores = Dopa.progress.cleanScores(table);
    d.progress.shards = shards || 0;
    return d;
  }
  function many(n, value) { return Array.apply(null, Array(n)).map(function () { return value === undefined ? 3 : value; }); }
  function toMap(mode) {
    ui.show('title');
    click('[data-mode="' + mode + '"]');
    need(ui.app.screen === 'map' && attr($('[data-map]'), 'data-map') === mode, mode + ' の一覧へ行けない');
    kit.settleMap();
    need(!wrongStart(), mode + '：' + wrongStart());
  }
  // 開いたときの位置：輪のあるステージが、名前から下の段まで（輪の太さと★も）全部見えている。いちばん上のままで見えるなら、動いていない。
  // 動いていれば、下の段の終わりが一覧の下のはし。ステージ1つが入り切らない低い画面では、見ない（輪の面が見えているかは places）
  function wrongStart() {
    var list = $('[data-list]');
    var box = rect(list);
    var island = $('[data-ring]').closest('[data-island]');
    var name = rect(island.querySelector('h2')).top;
    var last = island.querySelectorAll('[data-half]');
    var end = rect(last[last.length - 1]).bottom;
    if (end - name > box.height) return '';
    var low = Math.max.apply(null, [end].concat([].slice.call(island.querySelectorAll('.m-node, .m-stars')).map(function (n) { return rect(n).bottom + (n.matches('[data-ring]') ? 6 : 0); })));
    var where = '（一覧 ' + Math.round(box.top) + '〜' + Math.round(box.bottom) + '、ステージ ' + Math.round(name) + '〜' + Math.round(low) + '、動いた ' + Math.round(list.scrollTop) + '）';
    if (name < box.top || low > box.bottom + 0.5) return '開いたとき、輪のあるステージが全部は見えていない' + where;
    return list.scrollTop && end < box.bottom - 1.5 ? '開いたとき、要るより多く動いている' + where : '';
  }
  function hue(n) { return getComputedStyle(n).backgroundColor; }
  function shown(n) { // 小さな絵（svg）は、描いた所だけの箱
    var boxes = [].slice.call(n.querySelectorAll('path')).map(rect);
    if (!boxes.length) return rect(n);
    var min = function (k) { return Math.min.apply(null, boxes.map(function (r) { return r[k]; })); };
    var max = function (k) { return Math.max.apply(null, boxes.map(function (r) { return r[k]; })); };
    return { left: min('left'), top: min('top'), right: max('right'), bottom: max('bottom') };
  }
  function light(c) {
    var v = c.match(/[\d.]+/g).slice(0, 3).map(function (x) { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); });
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  }
  function contrast(n) { // 字と、その後ろの色
    var back = n;
    while (/^rgba\(.*, 0\)$/.test(hue(back))) back = back.parentNode;
    var a = light(getComputedStyle(n).color);
    var b = light(hue(back));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }

  // 一覧が Dopa.progress.map と途中の回のとおりか。おかしいところの文字列（なければ ''）。
  // ring：輪があるはずの所（{ island, stage }。数だけなら1つめの島の面。省くと、開いたときの形＝「いま」の面）
  function wrongMap(ring) {
    var mode = attr($('[data-map]'), 'data-map');
    var map = dataMap(mode);
    var run = ui.saved.data.runs[mode];
    var now = run ? { island: run.island, stage: run.stage } : map.now;
    ring = typeof ring === 'number' ? spot(1, ring) : ring || now;
    var bad = [];
    var check = function (ok, why) { if (!ok) bad.push(why); };
    check(text('.m-head h1') === Dopa.config.runs[mode].label, 'モードの名前');
    check($all('.m-list h2').every(function (n, i) { return n.textContent === 'ステージ ' + (i + 1); }), 'ステージの並び（1から順に、上から下へ）');
    check($all('.m-list h2').length === $all('.m-list > *').length, '名前のない行がある');
    check(Dopa.config.islandsSoon.length <= 1, 'まだのステージが2つ以上ある');
    check($all('[data-island]').length === map.islands.length && $all('[data-island-soon]').length === Dopa.config.islandsSoon.length, 'できているステージと、まだのステージの数');
    check($all('.m-list > *').map(function (n) { return attr(n, 'data-island') || 'まだ'; }).join() === map.islands.map(function (i) { return i.island; }).concat(Dopa.config.islandsSoon.map(function () { return 'まだ'; })).join(), 'ステージの番号の並び');
    check($all('[data-stage]').length === map.islands.filter(function (i) { return i.open; }).length * STAGES, '面の数');
    $all('[data-island-soon]').forEach(function (n) { check(!n.querySelector('button, [data-stage]') && !n.matches('button'), 'まだのステージが押せる'); });
    var done = null; // 済んだ面の色は、どのステージでも1つ
    map.islands.forEach(function (i) {
      var box = $('[data-island="' + i.island + '"]');
      check(box.hasAttribute('data-open') === i.open && box.hasAttribute('data-cleared') === i.cleared && box.hasAttribute('data-gold') === i.gold, 'ステージの印');
      check(box.querySelector('h2').textContent === i.label, 'ステージの名前');
      if (!i.open) { // 名前の1行だけ
        check(box.textContent === i.label && box.children.length === 1 && !box.matches('button') && !box.querySelector('button, svg, [data-stage]'), i.label + '：開いていないのに、名前のほかがある');
        return;
      }
      check(box.querySelectorAll('[data-gold-star]').length === (i.gold ? 1 : 0), '金の★');
      var score = box.querySelector('[data-island-score]');
      check(i.score ? score && score.textContent === 'スコア ' + i.score.toLocaleString('en-US') && attr(score, 'data-island-score') === String(i.score) : !score, 'スコア');
      check([].slice.call(box.querySelectorAll('[data-half]')).map(function (h) {
        return attr(h, 'data-half') + ':' + [].slice.call(h.querySelectorAll('[data-stage]')).map(function (n) { return attr(n, 'data-stage'); }).join();
      }).join(' ') === '1:1,2,3,4,5 2:6,7,8,9,10', '段の並び');
      i.stages.forEach(function (s) {
        var n = box.querySelector('[data-stage="' + s.stage + '"]');
        var is = sameSpot(now, spot(i.island, s.stage));
        var ringed = sameSpot(ring, spot(i.island, s.stage));
        var name = i.label + 'の' + s.stage + '面め：';
        check(n.querySelector('b').textContent === String(s.stage), name + '番号');
        check(attr(n, 'data-stars') === String(s.stars + (s.crown ? 1 : 0)), name + '★の値');
        check(n.hasAttribute('data-open') === s.open && n.hasAttribute('data-cleared') === s.cleared && n.hasAttribute('data-now') === is, name + '開いた印か、済んだ印か、いまの印');
        check(n.hasAttribute('data-ring') === ringed, name + '輪の印');
        check(/ 6px/.test(getComputedStyle(n).boxShadow) === ringed, name + '輪の絵');
        check(n.matches('button') === (s.cleared || s.open || is), name + '押せる形');
        check(n.querySelectorAll('.m-stars').length === (s.cleared ? 1 : 0) && n.querySelectorAll('.m-stars .on').length === s.stars, name + '★の絵');
        if (s.cleared && !s.crown) done = done || hue(n);
        check(hue(n) === (s.crown ? 'rgb(255, 198, 26)' : s.cleared ? done : 'rgb(255, 255, 255)'), name + '色');
        var flag = n.querySelector('[data-save]');
        check(Boolean(flag) === s.save && (!flag || flag.hasAttribute('data-saved') === s.open), name + 'セーブの旗');
        if (flag) check((getComputedStyle(flag.querySelector('.f-cloth')).fill === 'rgb(255, 122, 26)') === s.open && rect(flag).width < rect(n).width / 2 && rect(flag).height <= rect(n).height / 2, name + '旗の色か大きさ');
      });
    });
    check(!done || !/^rgb\(255, (255|198)/.test(done), '済んだ面の色');
    check($all('[data-ring]').length === 1 && $all('[data-now]').length === 1, '輪か「いま」が1つでない');
    var main = $all('[data-primary]');
    var resume = Boolean(run) && sameSpot(ring, now);
    var open = map.islands.filter(function (i) { return i.open; });
    var where = (open.length > 1 ? 'ステージ ' + ring.island + '・' : '') + ring.stage + 'めんめ'; // 2つ以上開いているときだけ、ステージも
    var words = resume ? 'つづきから' + where : 'はじめる' + where + (run ? '・つづきは おわるよ' : '');
    check(main.length === 1 && main[0].textContent === words && attr(main[0], 'data-resume') === (resume ? mode : null), '主ボタンが「' + (main[0] && main[0].textContent) + '」');
    check(attr(main[0], 'data-start') === (resume ? null : String(ring.stage)) && attr(main[0], 'data-start-island') === (resume ? null : String(ring.island)) && $all('[data-ends]').length === (run && !resume ? 1 : 0), '主ボタンの目印');
    var more = $all('[data-more]');
    var all = Dopa.config.islandsSoon.length > 0 && map.islands.every(function (i) { return i.cleared; }); // まだのステージがなければ、出る所もない
    check(more.length === (all ? 1 : 0) && (!all || (more[0].textContent === 'つくっているよ' && more[0].parentNode === $('[data-island-soon]'))), '「つくっているよ」');
    check(!$('[data-confirm]') && !/セーブポイントから|はじめから|しま|ちず/.test($('#app').textContent), 'なくしたボタンか言葉がある');
    check(!/[一-鿿々]/.test($('[data-map]').textContent.replace(Dopa.config.runs.normal.label, '')), '漢字がある');
    return bad.concat(places()).join(' / ');
  }

  function nameOf(n) { return attr(n, 'class') + n.textContent; }

  // 並びと場所：輪の面と主ボタンが見えていて、読むものどうしが重ならず、横に動かない
  function places() {
    var bad = [];
    var list = $('[data-list]');
    var top = rect($('.m-head')).bottom;
    var bottom = rect($('.m-foot')).top;
    var ring = rect($('[data-ring]'));
    if (ring.top - 6 < top || ring.bottom + 6 > bottom) bad.push('輪の面が見えていない ' + Math.round(ring.top) + '〜' + Math.round(ring.bottom));
    var main = rect($('[data-primary]'));
    if (main.top < bottom || main.bottom > innerHeight) bad.push('主ボタンが見えていない');
    if ($all('[data-primary] span').some(function (n) { return rect(n).left < main.left + 48; })) bad.push('主ボタンの字が、再生の印に重なる');
    // 上の帯：見出し（字の箱）が、「タイトルへ」の押せる箱から離れていて、画面からも出ない
    var back = rect($('.m-head button'));
    var title = shown($('.m-head h1'));
    if (title.left < back.right + 4) bad.push('見出しが「タイトルへ」に近い ' + Math.round(title.left - back.right));
    if (back.left < 0 || title.right > innerWidth) bad.push('上の帯がはみ出す');
    if (list.scrollWidth > list.clientWidth || getComputedStyle(list).overflowX !== 'hidden' || document.documentElement.scrollWidth > innerWidth) bad.push('横に動く');
    if (document.documentElement.scrollHeight > innerHeight) bad.push('ページごと縦に動く');
    if (getComputedStyle(list).overflowY !== 'auto' || getComputedStyle(list).touchAction !== 'pan-y') bad.push('縦に動かせない');
    // 輪（6px）も入れて、読むもの・押すものどうしが重ならない。旗だけは丸の後ろに入る（番号には届かない）
    var read = $all('.m-list h2, .m-list p, .m-gold, .m-node, .m-stars, .f-cloth').map(function (n) {
      var r = n.matches('.f-cloth') ? rect(n) : shown(n);
      if (n.matches('.m-node')) r = rect(n);
      var more = n.matches('[data-ring]') ? 6 : 0;
      return { n: n, left: r.left - more, right: r.right + more, top: r.top - more, bottom: r.bottom + more };
    });
    read.forEach(function (a, i) {
      if (a.left < 0 || a.right > rect(list).right) bad.push('はみ出し：' + nameOf(a.n));
      read.slice(i + 1).forEach(function (b) {
        if (a.n.contains(b.n) && b.n.matches('.f-cloth')) {
          if (b.right > rect(a.n.querySelector('b')).left) bad.push('旗が番号に重なる');
          return;
        }
        if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) bad.push('重なり：' + nameOf(a.n) + ' と ' + nameOf(b.n));
      });
    });
    $all('.m-list h2, .m-list p, .m-list b, .m-head h1, .m-head button').forEach(function (n) {
      if (contrast(n) < 4.5) bad.push('うすい字：' + n.textContent + ' ' + contrast(n).toFixed(2));
    });
    return bad.concat(ui.nowrapProblems($('#app')), ui.fitProblems($('#app')));
  }

  // ---- 見本 ----
  function cleared() { return $all('[data-stage][data-cleared]').length; }
  function goldOnes() { return $all('[data-island][data-gold]').length; } // 全部★3つのステージの数
  var SPECS = { // [輪の所（数だけなら1つめのステージの面）, 確かめごと]
    '': [1, function () { return !cleared() && !$('[data-island-score]') && !$('[data-saved]') && $('[data-save]'); }],
    normal: [6, function () { return cleared() === 5 && $('[data-stars="4"]') && $('[data-saved]') && $('[data-resume]') && $('[data-island-score]'); }],
    pick: [1, function () { return cleared() === 7 && stage(8).hasAttribute('data-now') && $('[data-ends]'); }],
    dopa: [8, function () { return cleared() === 7 && $all('button[data-stage]').length === 8 && !$('[data-save]') && $('[data-start="8"]'); }],
    save: [6, function () { return cleared() === 5 && $('[data-saved]') && $('[data-start="6"]'); }],
    // 1つめのステージが全部済んで、2つめの3面めの途中
    two: [spot(2, 3), function () { return cleared() === STAGES + 2 && $('[data-resume="normal"]') && $all('[data-island][data-open]').length === 2 && $('[data-island="2"] [data-stage="3"][data-now]') && !$('[data-more]'); }],
    // 入っているステージは全部★3つで、輪は、その次のステージの1面め（全部済んでいれば、いちばん先のステージ）
    full: [function () { return after(goldOnes()); }, function () { return goldOnes() === LAST && cleared() === goldOnes() * STAGES && $('[data-gold] [data-gold-star]') && $('[data-stars="3"]') && $('[data-stars="4"]') && dataMap('normal').islands[0].score > 9999 && !$('[data-more]') === !(goldOnes() === LAST && Dopa.config.islandsSoon.length); }],
  };
  ui.registerSelfTest('一覧：面・★・輪・旗・スコア・主ボタンが Dopa.progress.map のとおりで、重ならず、輪の面が見えている', function (ctx) {
    var spec = SPECS[ctx.params.preset || ''];
    if (!spec[1]()) return '見本の形でない';
    return wrongMap(typeof spec[0] === 'function' ? spec[0]() : spec[0]) || wrongStart() || { ok: true, detail: $all('[data-stage]').length + '面' };
  }, { screen: 'map' });

  // 開いたときの位置では写らないので、下まで動かして見る（H-041）
  ui.registerSelfTest('一覧：全部済んだら、下まで動かすと、まだのステージの「つくっているよ」が主ボタンの上に見える（見本 full）', function (ctx) {
    if (ctx.params.preset !== 'full') return { ok: true, detail: 'この見本では走らせない' };
    var list = $('[data-list]');
    var keep = list.scrollTop;
    list.scrollTop = list.scrollHeight;
    try {
      var n = $('[data-island-soon] [data-more]');
      if (!n) return '「つくっているよ」がない';
      var word = document.createRange();
      word.selectNodeContents(n);
      var r = word.getBoundingClientRect(); // 字そのもの
      var name = rect($('[data-island-soon] h2'));
      var style = getComputedStyle(n);
      if (!r.width || !r.height || style.visibility !== 'visible' || style.color === getComputedStyle($('.m-list')).backgroundColor) return '字が見えない';
      for (var up = n; up; up = up.parentElement) if (Number(getComputedStyle(up).opacity) < 1) return '字がうすい';
      if (kit.crosses(r, name) || r.top < rect(list).top) return 'ステージの名前に重なるか、上に切れる';
      if (r.bottom > Math.min(rect(list).bottom, rect($('.m-foot [data-primary]')).top)) return '主ボタンに隠れる：下のはし ' + Math.round(r.bottom);
      if (r.left < 0 || r.right > window.innerWidth) return '横にはみ出す';
      var top = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
      if (top !== n) return '上に、ほかのものが重なる：' + (top ? nameOf(top) : 'なし');
      return { ok: true, detail: '主ボタンの ' + Math.round(rect($('.m-foot [data-primary]')).top - r.bottom) + 'px 上' };
    } finally {
      list.scrollTop = keep;
    }
  }, { screen: 'map' });

  ui.registerSelfTest('一覧：影・つや・動き・絵を置かない（残すのは★と、小さなセーブの旗だけ）', function () {
    if (document.getAnimations().length) return '動いている';
    var bad = $all('.m-head, .m-head *, .m-list, .m-list *').filter(function (n) {
      var c = getComputedStyle(n);
      var ring = n.matches('.m-node'); // 丸のふちと輪は、ぼかさない box-shadow で描く
      return c.animationName !== 'none' || c.backgroundImage !== 'none' || c.textShadow !== 'none' || c.filter !== 'none' ||
        (c.boxShadow !== 'none' && (!ring || c.boxShadow.replace(/rgb\([^)]*\)/g, '').split(',').some(function (x) { return !/^ ?0px 0px 0px \d+px/.test(x.trim()); })));
    });
    if (bad.length) return '飾りがある：' + nameOf(bad[0]);
    var svgs = $all('.map svg').filter(function (n) { return !n.closest('.m-stars, [data-gold-star], [data-save]'); });
    return !svgs.length || '絵がある';
  }, { screen: 'map' });

  // ---- 動き ----
  function map(name, preset, fn) {
    kit.moving('一覧：' + name, 'map', preset, async function (ctx) {
      ui.motionOverride = 'reduce';
      try {
        return await fn(ctx);
      } finally {
        ui.store.use();
      }
    });
  }
  function openOne() {
    var b = view().board;
    return b.blocks.filter(function (k) { return !Dopa.board.tap(b, k.id).blocked; })[0].id;
  }

  map('タイトルのモードのボタンで、そのモードの一覧へ。主ボタンで、その面がすぐ始まる。一覧とタイトルの「つづきから」は、閉じる前と同じ', null, function () {
    ['normal', 'dopa'].forEach(function (mode) {
      var disk = kit.openWith(null);
      toMap(mode);
      need(!disk.writes.length && !wrongMap(), mode + '：' + wrongMap());
      click('[data-go="title"]');
      need(ui.app.screen === 'title', 'タイトルへ戻れない');
      toMap(mode);
      click('[data-primary]');
      need(ui.app.screen === 'play' && view().mode === mode && view().stage === 1 && view().stages === STAGES && view().island === 1 && text('.stat-stage').indexOf('1/' + STAGES) === 0, mode + '：始まらない');
      if (mode === 'normal') kit.solve('n004', 4);
      else { kit.tapBlock(openOne()); kit.tapBlock(openOne()); }
      var before = JSON.stringify(ui.app.state);
      for (var i = 0; i < 2; i++) {
        kit.reopen();
        if (i) toMap(mode);
        var bad = i ? wrongMap() : '';
        need(!bad, bad);
        need(attr($('[data-resume]'), 'data-resume') === mode, '「つづきから」がない');
        click('[data-resume]');
        need(ui.app.screen === 'play' && JSON.stringify(ui.app.state) === before && !kit.mismatch() && !kit.wrongNumbers(), mode + (i ? '：一覧' : '：タイトル') + 'の続きが、閉じる前と違う');
      }
    });
    return true;
  });

  map('通常の途中でドパモードを遊んで戻っても、通常の続きが残っている。逆も。タイトルの「つづきから」は、最後に遊んだモード', null, function () {
    ['normal', 'dopa'].forEach(function (mode) {
      var other = mode === 'normal' ? 'dopa' : 'normal';
      var disk = kit.openWith(null);
      kit.enter(mode);
      kit.press('hammer');
      kit.tapBlock(view().board.blocks[0].id);
      var before = JSON.stringify(ui.app.state);
      kit.reopen();
      kit.enter(other);
      kit.press('hammer');
      kit.tapBlock(view().board.blocks[0].id);
      need(JSON.stringify(kit.kept(disk).runs[mode]) === before && kit.kept(disk).mode === other, '遊び始めたら、もう1つの続きが変わった');
      kit.reopen();
      need(attr($('[data-resume]'), 'data-resume') === other, 'タイトルが、最後に遊んだモードでない');
      kit.enter(other); // 始め直しても、触らない
      need(kit.kept(disk).progress.shards > 0 && JSON.stringify(kit.kept(disk).runs[mode]) === before, '始め直したら、もう1つの続きが変わった');
      kit.giveUp();
      kit.reopen();
      need(attr($('[data-resume]'), 'data-resume') === mode, '残ったほうの続きが出ない');
      toMap(mode);
      click('[data-resume]');
      need(JSON.stringify(ui.app.state) === before, '続きが違う');
    });
    return true;
  });

  // 続きがあるのに、新しく始める
  map('通常：続きがあるとき、ほかの面を選ぶと、つづきが終わると知らせる。始めると、残っていた回のかけらは1回だけ足され、★は減らない', 'normal', function () {
    var end = function (run) { // 残っていた回を閉じた形（企画書7節）
      if (run.phase === 'clear') run = Dopa.engine.apply(run, { type: 'next' }).state;
      return run.phase === 'result' ? run : Dopa.engine.apply(run, { type: 'giveUp' }).state;
    };
    var cases = [
      ['途中', THIRD, function () { kit.solve('n006', 6); }],
      ['面の終わり', THIRD, function () { kit.solve('n006', 19); }],
      ['最後の面の終わり', { stage: STAGES }, function () { kit.solve('n196', 27); }],
      ['止まったところ', { stage: 3, movesLeft: 10, items: { hammer: 1, bomb: 1 } }, function () { kit.solve('n006', 10); need(view().phase === 'stuck', '止まらない'); }],
      ['「ここまで！」', { stage: 3, movesLeft: 12, items: { bomb: 1 } }, function () { kit.solve('n006', 12); kit.press('bomb'); kit.tapCell(0.5, 0.5); need(view().phase === 'over', '「ここまで！」にならない'); }],
      ['1個も消していない', { stage: 3 }, function () {}],
    ];
    var seen = [];
    cases.forEach(function (c, i) {
      var disk = kit.openWith(ui.app.createFixed('normal', c[1]), had('normal', many(5, 2), 40));
      kit.resume();
      c[2]();
      var want = Dopa.progress.addRun(ui.saved.data.progress, end(ui.app.state));
      need(want.gained > 0 === i < 5, c[0] + '：かけらが ' + want.gained);
      kit.reopen();
      toMap('normal');
      need(!wrongMap(), c[0] + '：' + wrongMap());
      var writes = disk.writes.length;
      var to = i % 2 ? SAVE : 1;
      if (i % 2) click('[data-stage="' + (SAVE - 1) + '"]'); // 上の段を押してから、押し直しても同じ
      click('[data-stage="' + (i % 2 ? SAVE : 2) + '"]');
      need(ui.app.screen === 'map' && disk.writes.length === writes && !wrongMap(to), c[0] + '：押しただけで始まったか、形がおかしい ' + wrongMap(to));
      click('[data-primary]');
      need(ui.app.screen === 'play' && view().island === 1 && view().stage === (i % 2 ? SAVE : 1) && view().shards.run === 0 && view().streak.now === 0, c[0] + '：始まらない');
      need(disk.writes.length === writes + 1 && same(kit.kept(disk).progress, want.progress), c[0] + '：書いたのが ' + (disk.writes.length - writes) + '回、かけらが ' + kit.kept(disk).progress.shards);
      need(kit.kept(disk).progress.stars.normal[0].every(function (n, k) { return n >= (k < 5 ? 2 : 0); }), c[0] + '：★が減った');
      need(same(kit.kept(disk).runs.normal, ui.app.state), c[0] + '：新しい回が残っていない');
      kit.reopen(); // すぐ閉じて、もう一度始め直しても、増えない
      kit.enter('normal');
      need(kit.kept(disk).progress.shards === want.progress.shards, c[0] + '：2度足された');
      seen.push(c[0] + '＋' + want.gained);
    });
    return { ok: true, detail: seen.join('、') };
  });

  // 押す面と、輪が移る面。lists：島の順の★、at：途中の回の所か null
  function picks(n, lists, at) {
    kit.openWith(runAt('normal', at), hadAll('normal', lists));
    toMap('normal');
    need(!wrongMap(), n + '：' + wrongMap());
    var node = $('[data-now]');
    var now = spot(Number(attr(node.closest('[data-island]'), 'data-island')), Number(attr(node, 'data-stage')));
    need(!at || sameSpot(at, now), n + '：「いま」が、途中の回の所でない');
    var saved = JSON.stringify(ui.saved.data);
    ENDS.concat(now.island).filter(function (i, j, all) { return all.indexOf(i) === j && stage(1, i); }).forEach(function (i) {
      var list = lists[i - 1] || [];
      for (var k = 1; k <= STAGES; k++) {
        var can = stage(k, i).matches('button');
        tapStage(spot(i, k));
        if (!can) see(now); // 押せない面を見に行ったあと、輪の所へもどって見る
        var to = !can || sameSpot(now, spot(i, k)) ? now : spot(i, k >= SAVE && list.slice(0, SAVE - 1).every(Boolean) && list.length >= SAVE - 1 ? SAVE : 1);
        need(ui.app.screen === 'map' && !wrongMap(to), n + '：ステージ' + i + 'の' + k + '面めを押したら ' + wrongMap(to));
        tapStage(now); // 元の面を押すと、もどる
        need(!wrongMap(), n + '：もどらない ' + wrongMap());
      }
    });
    $all('[data-island-soon], [data-island]:not([data-open])').forEach(function (x) { x.click(); x.querySelector('h2').click(); });
    need(ui.app.screen === 'map' && !wrongMap() && JSON.stringify(ui.saved.data) === saved, n + '：まだのステージで変わったか、保存が変わった');
    if (sameSpot(now, spot(1, 1))) return;
    tapStage(spot(1, 1));
    toMap('normal');
    need(!wrongMap(), n + '：開き直しても、輪が元にもどらない');
  }
  map('通常：面を押すと、その段の始めに輪が移り、始まらない。元の面を押すか、開き直すと、もどる。まだの面では変わらない', 'pick', function () {
    [['始めたばかり', []], ['5面めがまだ', many(4)], ['とびとび', [3, 3, 3, 3, 0, 3]], ['前半が済んだ', many(5)], ['8面めまで', many(8)], ['全部', many(STAGES)]].forEach(function (c) {
      [null, 1, 3, SAVE, 8].forEach(function (n) { picks(c[0] + (n ? '・' + n + '面めの途中' : ''), [c[1]], n && spot(1, n)); });
    });
    if (LAST === 1) return true;
    // いちばん先のステージまで開いていて、輪がステージのあいだを行き来する
    [[many(4), null], [many(8), null], [many(8), spot(LAST, 3)], [many(8), spot(1, 3)], [many(STAGES), null]].forEach(function (c) {
      picks('ステージ' + LAST + 'の' + c[0].length + '面めまで' + (c[1] ? '・ステージ' + c[1].island + 'の途中' : ''), upTo(LAST, c[0]), c[1]);
    });
    return true;
  });

  map('通常：6面めから、始めの数のアイテムで始まる。5面めがまだなら、6面めからは始められない', 'save', function () {
    ENDS.forEach(function (island) {
      var where = 'ステージ' + island + '：';
      // 5面めがまだ（とびとびに済んでいても）
      [[], many(4), [3, 3, 3, 3, 0, 3]].forEach(function (list) {
        kit.openWith(null, hadAll('normal', upTo(island, list)));
        toMap('normal');
        need(!wrongMap(spot(island, 1)), where + list.length + '面まで済んだところ：' + wrongMap(spot(island, 1)));
        tapStage(spot(island, SAVE));
        need(ui.app.screen === 'map' && !wrongMap(spot(island, 1)), where + '6面めへ輪が移った');
      });
      // [済んだ面の数, 押す面（null は押さない）, 始まる所]
      [[5, null, spot(island, SAVE)], [5, 2, spot(island, 1)], [8, null, spot(island, SAVE)], [8, 7, spot(island, SAVE)], [STAGES, null, after(island)], [STAGES, STAGES, spot(island, SAVE)]].forEach(function (c) {
        var name = where + c.slice(0, 2).join();
        var disk = kit.openWith(null, hadAll('normal', upTo(island, many(c[0]))));
        toMap('normal');
        if (c[1]) tapStage(spot(island, c[1]));
        need(!wrongMap(c[2]) && !disk.writes.length, name + '：' + wrongMap(c[2]));
        click('[data-primary]');
        var fresh = Dopa.engine.create({ seed: 1, mode: 'normal', island: c[2].island, startItems: ui.saved.picks() });
        need(ui.app.screen === 'play' && sameSpot(view(), c[2]) && same(ui.app.state.items, fresh.items) && view().streak.now === 0 && view().score.run === 0, name + '：ステージ' + c[2].island + 'の' + c[2].stage + '面めから始まらない');
        need(disk.writes.length === 1 && same(kit.kept(disk).runs.normal, ui.app.state), '残っていない');
      });
    });
    return true;
  });

  map('ドパモード：着いた面を押すと、1回で始まる。途中の回の面なら続きから、ほかの面なら残っていた回のかけらが1回足される。まだの面では始まらない', 'dopa', function () {
    // ステージ island の面 n を押す。had7：7面めまで済んでいるステージ（その前は全部済んでいる）。left：had7 の2面めの途中の回がある
    var press = function (left, had7, island, n) {
      var name = 'ステージ' + island + 'の' + n + '面め';
      var disk = kit.openWith(left ? runAt('dopa', spot(had7, 2)) : null, hadAll('dopa', upTo(had7, many(7, 4), 4), 5));
      var before = null;
      var add = 0;
      if (left) {
        kit.resume();
        kit.tapBlock(openOne());
        before = JSON.stringify(ui.app.state);
        add = Dopa.progress.addRun(ui.saved.data.progress, Dopa.engine.apply(ui.app.state, { type: 'giveUp' }).state).gained;
        need(add > 0, 'かけらのない回');
        kit.reopen();
      }
      var writes = disk.writes.length;
      toMap('dopa');
      need(!wrongMap(), wrongMap());
      tapStage(spot(island, n));
      if (island === had7 && n > 8) return need(ui.app.screen === 'map' && disk.writes.length === writes && !wrongMap(), name + 'が始まった');
      need(ui.app.screen === 'play' && view().mode === 'dopa' && sameSpot(view(), spot(island, n)), name + 'が始まらない');
      var on = left && island === had7 && n === 2; // 続きから
      need(on ? JSON.stringify(ui.app.state) === before : view().streak.now === 0 && view().shards.run === 0, name + '：続きが始めにもどったか、始めからでない');
      need(disk.writes.length === writes + (on ? 0 : 1) && kit.kept(disk).progress.shards === 5 + (on ? 0 : add), name + '：かけらが ' + kit.kept(disk).progress.shards);
      need(same(kit.kept(disk).progress.stars.dopa[had7 - 1].slice(0, 7), many(7, 4)), '★が変わった');
    };
    [false, true].forEach(function (left) {
      ENDS.forEach(function (had7) {
        for (var n = 1; n <= STAGES; n++) press(left, had7, had7, n);
        if (had7 > 1) [2, STAGES].forEach(function (k) { press(left, had7, 1, k); }); // 前のステージの、同じ番号の面と、最後の面
      });
    });
    return true;
  });

  map('どの面が「いま」でも、開いたときに見えている。一覧の中だけが縦に動き、いちばん下まで見えて、主ボタンはそのまま', 'full', function () {
    ['normal', 'dopa'].forEach(function (mode) {
      Dopa.config.islands.forEach(function (_, i) {
        var island = i + 1;
        for (var n = 0; n <= STAGES; n++) {
          if (island > 1 && island < LAST && n % Dopa.config.halfStages) continue; // あいだのステージは、はしの所だけ
          kit.openWith(n % 2 ? runAt(mode, spot(island, n)) : null, hadAll(mode, upTo(island, many(n, 4), 4)));
          toMap(mode);
          var name = mode + ' ステージ' + island + 'の' + n + '面：';
          need(!wrongMap(), name + wrongMap());
          need(n % 2 || n < STAGES || !wrongMap(after(island)), name + '次のステージに輪がない');
          need($all('[data-island][data-open]').length === Math.min(n === STAGES ? island + 1 : island, LAST), name + '開いたステージの数');
        }
      });
    });
    // いちばん長い一覧（全部済んでいて、1つめのステージの1面めの途中）
    var longest = function () {
      kit.openWith(runAt('normal', spot(1, 1)), hadAll('normal', upTo(LAST, many(STAGES, 4), 4)));
      toMap('normal');
      need(!wrongMap(1), 'いちばん長い一覧：' + wrongMap(1));
    };
    longest();
    need(cleared() === LAST * STAGES && !$('[data-more]') === !Dopa.config.islandsSoon.length, '全部済んだ形でない');
    var list = $('[data-list]');
    need(list.scrollTop === 0, '始めから見えているのに、いちばん上から始まらない');
    var main = JSON.stringify(rect($('[data-primary]')));
    var ends = $all('.m-list h2');
    [0, list.scrollHeight].forEach(function (to) {
      list.scrollTop = to;
      need(JSON.stringify(rect($('[data-primary]'))) === main && !document.documentElement.scrollTop && !list.scrollLeft, '一覧を動かすと、ほかも動く');
      var end = rect(ends[to ? ends.length - 1 : 0]);
      need(end.top >= rect($('.m-head')).bottom - 1 && end.bottom <= rect($('.m-foot')).top + 1, 'はしまで動かしても、' + (to ? 'いちばん下' : 'いちばん上') + 'の名前が見えない');
    });
    // 低い画面をまねる：輪の面が入り切らないときだけ、始めから動いている
    var app = $('#app');
    try {
      app.style.height = '360px';
      longest();
      need($('[data-list]').scrollTop === 0, '1面めなのに動いている');
      kit.openWith(null, had('normal', many(5)));
      ui.show('map');
      list = $('[data-list]');
      var ring = rect($('[data-ring]'));
      need(list.scrollTop > 0 && ring.top >= rect(list).top + 6 && ring.bottom + 6 <= rect(list).bottom, '入り切らない面が見えていない');
    } finally {
      app.style.height = '';
    }
    return true;
  });

  map('開いたとき、輪のあるステージが、名前から下の段まで全部見える：どのステージのどの面に輪があっても、ステージをクリアして結果から来ても、ほかの面を押して開き直しても', null, async function () {
    var modes = ['normal', 'dopa'];
    var seen = 0;
    modes.forEach(function (mode) {
      Dopa.config.islands.forEach(function (_, i) {
        for (var n = 1; n <= STAGES; n++) { // 途中の回が、どの面にあっても（見るのは toMap の中）
          kit.openWith(runAt(mode, spot(i + 1, n)), hadAll(mode, upTo(i + 1, many(n - 1), 3)));
          toMap(mode);
          need(stage(n, i + 1).hasAttribute('data-ring'), '輪の所が違う');
          seen++;
        }
        if (mode === 'normal') { // 前の段を押して、開き直す
          tapStage(spot(1, 2));
          toMap(mode);
          need(stage(STAGES, i + 1).hasAttribute('data-ring'), '輪がもどらない');
        }
      });
    });
    // 最後の面の、最後の1個をハンマーで壊してクリアし、結果の主ボタンで来る（ステージ2 → 3 も、ここで見る）
    for (var k = 0; k < modes.length * LAST; k++) {
      var mode = modes[k % 2];
      var island = Math.floor(k / 2) + 1;
      var name = mode + '：ステージ' + island + 'をクリアしたあと：';
      var run = Dopa.engine.create({ seed: 1, mode: mode, island: island, from: { stage: STAGES, items: { hammer: 99 } } });
      while (run.board.blocks.length > 1) run = Dopa.engine.apply(run, { type: 'item', item: 'hammer', x: run.board.blocks[0].x, y: run.board.blocks[0].y }).state;
      kit.openWith(run, hadAll(mode, upTo(island, many(STAGES - 1), 3)));
      kit.resume();
      kit.press('hammer');
      kit.tapCell(view().board.blocks[0].x + 0.5, view().board.blocks[0].y + 0.5);
      need(await kit.until(function () { return $('.card'); }, 4000), name + '札が出ない');
      await kit.skipCard();
      await kit.sleep(ui.timing().guard + 30); // 結果に着いてすぐの連打の守りが明けてから、本当に押して行く
      click('[data-primary][data-go="map"]');
      need(ui.app.screen === 'map', name + '一覧へ行けない');
      need(!wrongStart() && !wrongMap(after(island)), name + (wrongStart() || wrongMap(after(island))));
    }
    return { ok: true, detail: seen + '通りと、クリアのあと' + k + '通り' };
  });

  // 最後の面をクリアして一覧へ来ると、次のステージが開いて、輪も主ボタンも、その1面めにある
  map('ステージ1をクリアすると、ステージ2が開いて、1面めに輪がある。主ボタン1回で始まり、2面めからは、かべの説明が出ない', 'two', async function () {
    for (var i = 0; i < 2; i++) {
      var mode = ['normal', 'dopa'][i];
      kit.openWith(ui.app.createFixed(mode, { stage: STAGES }), had(mode, many(STAGES - 1, 2)));
      toMap(mode);
      need(!wrongMap() && !$('[data-island="2"]').hasAttribute('data-open') && text('.mode-note') === STAGES + 'めんめ', mode + '：クリアの前の形が違う ' + wrongMap());
      click('[data-resume]');
      if (i) kit.tapOut();
      else kit.solve('n196', 27);
      need(view().phase === 'clear', mode + '：消し切れない');
      await kit.skipCard();
      need(ui.app.screen === 'result' && $('[data-primary][data-go="map"]'), mode + '：結果の主ボタンが、一覧へでない');
      click('[data-primary]');
      kit.settleMap();
      need(!wrongMap(spot(2, 1)) && $('[data-island="2"]').hasAttribute('data-open') && $all('[data-island="2"] [data-half]').length === 2, mode + '：ステージ2が開かない ' + wrongMap(spot(2, 1)));
      need($('[data-primary]').textContent === 'はじめるステージ 2・1めんめ', mode + '：主ボタンが「' + $('[data-primary]').textContent + '」');
      click('[data-primary]');
      need(ui.app.screen === 'play' && sameSpot(view(), spot(2, 1)) && view().mode === mode && $('[data-wall]') && $('[data-wall-note]') && !kit.mismatch(), mode + '：すぐ始まらないか、かべか説明がない');
      if (!i) continue;
      kit.tapOut();
      await kit.skipCard();
      need(view().stage === 2 && $('[data-wall]') && !$('[data-wall-note]') && !kit.mismatch(), '2面めの形が違う ' + kit.mismatch());
    }
    return true;
  });

  map('消し切った面の★とスコアは、その回といっしょに1回で残り、閉じても、途中でおわっても、一覧に出る。低い★では変わらない', 'full', function () {
    var disk = kit.openWith(ui.app.createFixed('normal', THIRD), had('normal', [2, 2]));
    kit.resume();
    kit.solve('n006', 19);
    need(view().phase === 'clear', '消し切れない');
    var got = view().clear;
    var at = JSON.parse(disk.writes[18]);
    var before = JSON.parse(disk.writes[17]);
    need(disk.writes.length === 19 && before.runs.normal.phase === 'play' && before.progress.stars.normal[0][2] === 0 && at.runs.normal.phase === 'clear' && !('run' in at), '1回で書いていない');
    need(at.progress.stars.normal[0][2] === got.stars + (got.crown ? 1 : 0) && at.progress.scores.normal[0][2] === got.score && at.progress.shards === 0, '★かスコアが違う');
    kit.reopen();
    need(kit.kept(disk).progress.stars.normal[0].join() === [2, 2, at.progress.stars.normal[0][2]].concat(many(7, 0)).join(), '閉じると違う');
    toMap('normal');
    need(!wrongMap(), wrongMap());
    // 前より低い★では変わらない。おわっても減らない
    disk = kit.openWith(Object.assign({}, ui.saved.data.runs.normal, { phase: 'play' }), had('normal', [2, 2, 4]));
    need(!$('[data-resume]'), 'おかしな回が残った');
    disk = kit.openWith(ui.app.createFixed('normal', { stage: 3, movesLeft: 19, items: {} }), had('normal', [2, 2, 4]));
    kit.resume();
    kit.solve('n006', 19);
    need(view().clear && view().clear.stars === 2 && kit.kept(disk).progress.stars.normal[0][2] === 4, '低い★で書きかえた');
    kit.reopen();
    toMap('normal');
    click('[data-stage="1"]');
    click('[data-start="1"]');
    kit.giveUp();
    need(kit.kept(disk).progress.stars.normal[0].slice(0, 3).join() === '2,2,4' && kit.kept(disk).runs.normal === null, 'おわったら★が減ったか、続きが残った');
    return true;
  });

  map('通常で失敗したら、「はじめから」「セーブポイントから」で、その半分の始めから。見本や結果で、★とスコアは消えない', 'save', async function () {
    var starts = [];
    [[4, 3], [8, 7], [3, 7], [7, STAGES]].forEach(function (c) { // 失敗した面、前に済んだ面の数（一覧の「次」とは違う所からになる形も）
      kit.openWith(ui.app.createFixed('normal', { stage: c[0] }), had('normal', many(c[1], 2)));
      kit.resume();
      kit.giveUp();
      var kept = JSON.stringify(ui.saved.data.progress.stars);
      ui.saved.arrive(ui.app.state, 10);
      need(kept === JSON.stringify(ui.saved.data.progress.stars) && ui.saved.data.progress.scores.normal[0][0] === 2, '★かスコアが消えた');
      ui.app.still = true;
      ui.show('result');
      need(!kit.wrongResult(), kit.wrongResult());
      click('[data-go="again"]');
      need(ui.app.screen === 'play' && view().island === 1, '始まらない');
      starts.push(view().stage);
    });
    need(starts.join() === [1, SAVE, 1, SAVE].join(), '始め直す面が ' + starts.join());
    return true;
  });

  // プレイ中の「ステージ」：どの局面・どの演出の途中で押しても、1回で一覧へ行き、続きと★が保存のとおり
  map('プレイ中の「ステージ」：演出の途中でも、1回で一覧へ。何も書かず、続きも★も残り、つづきから同じ所で遊べる', 'normal', async function () {
    ui.motionOverride = 'normal';
    var cases = [
      ['始めてすぐ', 'normal', THIRD, function () {}],
      ['置いた直後', 'normal', THIRD, function () { kit.putAside(); }],
      ['飛んでいる途中', 'normal', THIRD, function () { kit.solve('n006', 7); need(ui.play.ghosts(), '飛んでいない'); }],
      ['ほめ言葉の途中', 'normal', THIRD, function () { kit.solve('n006', 14); need($('.shout'), 'ほめ言葉がない'); }],
      ['アイテムの途中', 'normal', THIRD, function () { kit.press('bomb'); kit.tapCell(2.5, 3.5); need(ui.play.ghosts(), '壊れていない'); }],
      ['つかんだまま', 'normal', THIRD, function () { var c = kit.middle(view().board.blocks[0]); kit.fire('pointerdown', kit.point(c.x, c.y)); need($('.held'), 'つかめない'); }],
      ['「ここまで！」が出る前', 'normal', { stage: 3, movesLeft: 20, items: {} }, function () { kit.dragTo(6, { x: 4, y: 6 }, 3); kit.dragTo(6, { x: 4, y: 5 }, 3); need(view().phase === 'over', '「ここまで！」でない'); }],
      ['次の面に入った直後', 'normal', THIRD, async function () { kit.solve('n006', 19); await kit.skipCard(); need(view().stage === 4, '次の面でない'); }],
      ['ドパモード', 'dopa', {}, function () { kit.tapBlock(openOne()); kit.tapBlock(openOne()); }],
      ['ドパモードの次の面', 'dopa', {}, async function () { kit.tapOut(); await kit.skipCard(); need(view().stage === 2, '次の面でない'); }],
    ];
    for (var i = 0; i < cases.length; i++) {
      var c = cases[i];
      var disk = kit.openWith(ui.app.createFixed(c[1], c[2]), had(c[1], [2, 2]));
      kit.resume();
      await c[3]();
      var name = c[0] + '：';
      var writes = disk.writes.length;
      var text = disk.text;
      var before = JSON.stringify(ui.app.state);
      click('.head [data-go="map"]');
      need(ui.app.screen === 'map' && $('[data-map="' + c[1] + '"]') && !wrongMap(), name + '一覧へ行けない ' + wrongMap());
      click('.map [data-primary]');
      need(ui.app.screen === 'map', name + '続けて押した分で始まった');
      await kit.sleep(ui.timing().guard + 30);
      need(disk.writes.length === writes && disk.text === text && !$('[data-show]') && !$('.shout'), name + '書いたか、演出が残った');
      need(same(kit.kept(disk).runs[c[1]], JSON.parse(before)), name + '続きが違う');
      click('.map [data-resume]');
      need(ui.app.screen === 'play' && JSON.stringify(ui.app.state) === before && !kit.mismatch() && !kit.wrongNumbers(), name + '続きから遊べない');
    }
    // 面の終わりでは、先へ進む。そのあいだに★は入っていて、2度は書かない
    disk = kit.openWith(ui.app.createFixed('normal', THIRD), had('normal', [2, 2]));
    kit.resume();
    kit.solve('n006', 19);
    var star = kit.kept(disk).progress.stars.normal[0][2];
    need(star > 0 && star === view().clear.stars + (view().clear.crown ? 1 : 0), '札の前に、★が残っていない');
    click('.head [data-go="map"]');
    need(ui.app.screen === 'play', '最後の1個が飛んでいるあいだに切れた');
    need(await kit.until(function () { if ($('.card')) click('.head [data-go="map"]'); return view().stage === 4; }, 4000) && ui.app.screen === 'play', '次の面へ進まない');
    click('.head [data-go="map"]');
    need(ui.app.screen === 'map' && kit.kept(disk).progress.stars.normal[0][2] === star && kit.kept(disk).progress.shards === 0 && stage(4).hasAttribute('data-now') && !wrongMap(), '次の面から一覧へ行くと、★か続きが違う');
    return { ok: true, detail: cases.length + '通り' };
  });
})();
