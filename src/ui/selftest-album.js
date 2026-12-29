// 図鑑、タイトルの作りかけの模型、始めのアイテム選びの自己テスト（docs/backlog.md T-304）。検査用の1枚 dist/index.test.html にだけ入る。
// 保存先は、作りもの（selftest-save.js の openWith・saving）。本物の localStorage は使わない。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.testKit;
  var $ = kit.$;
  var $all = kit.$all;
  var need = kit.need;
  var click = kit.click;
  var MODELS = Dopa.config.models;
  var BIG = { clears: 999, bestStage: 10, bestStreak: 999 }; // スコアは、どの面も9999

  // ---- 道具 ----
  function upTo(key) { // その模型ができるまでの、かけらの合計
    var sum = 0;
    MODELS.some(function (m) { sum += m.need; return m.key === key; });
    return sum;
  }
  var ALL = upTo(MODELS[MODELS.length - 1].key);
  // かけら shards 個の、残すもの
  function had(shards, items, records) {
    var d = Dopa.save.empty();
    d.progress.shards = shards;
    if (records) {
      Object.assign(d.progress.records, records);
      var all = [Dopa.config.islands[0].normal.map(function () { return 9999; })];
      d.progress.scores = Dopa.progress.cleanScores({ normal: all, dopa: all });
    }
    d.startItems = items || [];
    return d;
  }
  // ドパモードの回で、出せるものを n 個出す
  function tapSome(n) {
    for (var i = 0; i < n; i++) {
      var b = kit.view().board;
      kit.tapBlock(b.blocks.filter(function (k) { return !Dopa.board.tap(b, k.id).blocked; })[0].id);
    }
  }
  function comma(n) { return n.toLocaleString('en-US'); }
  function now() { return Dopa.progress.view(ui.saved.data.progress); }
  function text(sel) { var n = $(sel); return n ? n.textContent : null; }
  function parts(node) { return $all('.part', node).length && Array.prototype.filter.call(node.querySelectorAll('.part'), function (n) { return getComputedStyle(n).visibility === 'visible'; }).length; }
  function onePage() {
    var html = document.documentElement;
    var bad = ui.fitProblems($('#app')).concat(ui.nowrapProblems($('#app')));
    if (html.scrollHeight > innerHeight || html.scrollWidth > innerWidth) bad.push('1画面に入らない');
    $all('#app button, #app .toy, #app .record, #app .card-text').forEach(function (n) {
      if (n.scrollWidth > n.clientWidth + 1) bad.push(n.className + ' の中身がはみ出す（' + n.scrollWidth + ' > ' + n.clientWidth + '）');
    });
    // 並んだものどうしが重ならない（音のボタンと絵、記録の名前と数も）
    var apart = function (list) {
      list.forEach(function (a, i) {
        list.slice(i + 1).forEach(function (b) {
          var p = a.getBoundingClientRect();
          var q = b.getBoundingClientRect();
          if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) bad.push((a.className || a.tagName) + ' と ' + (b.className || b.tagName) + ' が重なる');
        });
      });
    };
    apart($all('.title-head, .art, .ver, .sound, .album-card, .series, .picker, .title .actions'));
    apart($all('.album h1, .toys, .records, .album .actions'));
    $all('.record, .toy').forEach(function (n) { apart(Array.prototype.slice.call(n.children)); });
    return bad.slice(0, 4).join(' / ');
  }

  // 模型の絵が、progress.view の数のとおりか
  function wrongModel(node, m) {
    if (node.getAttribute('data-have') !== String(m.have) || node.getAttribute('data-need') !== String(m.need) || node.hasAttribute('data-done') !== m.done) return m.label + ' の数が違う';
    return parts(node) === ui.models.shown(ui.models.parts[m.key].length, m.have, m.need) ? '' : m.label + ' の部品の数が違う';
  }

  // ---- 図鑑 ----
  function wrongAlbum() {
    var v = now();
    var r = v.records;
    var bad = [];
    var cells = $all('.toy');
    if (cells.map(function (n) { return n.querySelector('[data-model]').getAttribute('data-model'); }).join() !== MODELS.map(function (m) { return m.key; }).join()) return '模型の並びが違う';
    cells.forEach(function (n, i) {
      var m = v.models[i];
      var state = m.done ? 'done' : m.key === v.current ? 'now' : 'far';
      bad.push(wrongModel(n.querySelector('[data-model]'), m));
      if (n.getAttribute('data-state') !== state) bad.push(m.label + ' が ' + n.getAttribute('data-state'));
      if (n.querySelector('.toy-name').textContent !== m.label) bad.push(m.label + ' の名前');
      var word = n.querySelector('.toy-done, .toy-left').textContent;
      var want = { done: /^できた(よ)?！$/, now: new RegExp('^あと ' + comma(m.need - m.have) + ' こ$'), far: new RegExp('^' + comma(m.need) + ' こ$') }[state];
      if (!want.test(word)) bad.push(m.label + ' の言葉が「' + word + '」');
      var next = n.querySelector('[data-next]');
      if (state === 'now' ? !next || next.getAttribute('data-next') !== String(m.need - m.have) || !n.querySelector('.bar') : next || n.querySelector('.bar')) bad.push(m.label + ' の残り');
      var got = MODELS[i].unlock;
      var gift = n.querySelector('[data-unlock]');
      if (got ? !gift || gift.getAttribute('data-unlock') !== String(got.choice || got.count) : gift) bad.push(m.label + ' でもらえるもの');
      if (got && got.choice && gift.textContent.indexOf(Dopa.config.items.filter(function (x) { return x.key === got.choice; })[0].labelKana) !== 0) bad.push(m.label + ' でもらえるものの名前');
    });
    var place = text('[data-record="bestStage"] dd');
    if (place !== (r.bestStage ? 'ステージ ' + Math.ceil(r.bestStage / 10) + '・' + (((r.bestStage - 1) % 10) + 1) + 'めんめ' : 'まだ')) bad.push('いちばん さき が「' + place + '」');
    var map = function (mode) { return Dopa.progress.map(ui.saved.data.progress, mode).islands.reduce(function (sum, i) { return sum + i.score; }, 0); }; // 一覧に出ているスコアの合計
    var numbers = { clears: r.clears, bestStreak: r.bestStreak, normal: map('normal'), dopa: map('dopa'), shards: v.shards };
    Object.keys(numbers).forEach(function (k) {
      var got = text('[data-record="' + k + '"] dd');
      if (numbers[k] ? got.replace(/ .*$/, '') !== comma(numbers[k]) : got !== 'まだ') bad.push('記録 ' + k + ' が「' + got + '」');
    });
    if ($all('[data-record]').length !== 6) bad.push('記録の数');
    if (/[一-鿿々]/.test($('.album').textContent)) bad.push('漢字がある');
    var last = $all('.album button').pop();
    if (!last.hasAttribute('data-primary') || last.getAttribute('data-go') !== 'title') bad.push('いちばん下が「もどる」でない');
    return bad.filter(Boolean).slice(0, 4).join(' / ');
  }

  // 開いたとき、作っている模型（ぜんぶできたなら、できたばかりの模型）が丸ごと見える。要るより多くは動かない。いちばん下の模型まで動かせて、ほかは動かない
  function wrongList(fresh) {
    var list = $('.toys');
    var see = $('.toy[data-state="now"]') || (fresh && $all('.toy[data-new]').pop());
    var box = list.getBoundingClientRect();
    var bad = [];
    var inside = function (n) {
      var r = n.getBoundingClientRect();
      return r.top >= box.top - 1 && r.bottom <= box.bottom + 1; // 動かせる幅は、画素に丸まる
    };
    var start = list.scrollTop;
    if (see ? !inside(see) : start) bad.push('開いたとき、見せる模型が見えていないか、動いている');
    if (see && start && see.getBoundingClientRect().bottom < box.bottom - 1.5) bad.push('要るより多く動いている');
    var last = $all('.toy').pop();
    var foot = $('.records').getBoundingClientRect().top;
    list.scrollTop = 9999;
    if (!inside(last)) bad.push('いちばん下の模型まで動かせない');
    if ($('.records').getBoundingClientRect().top !== foot || document.documentElement.scrollTop) bad.push('ほかも動く');
    list.scrollTop = 0;
    if (!inside($('.toy'))) bad.push('いちばん上の模型まで動かせない');
    list.scrollTop = start;
    if (list.scrollWidth > list.clientWidth || getComputedStyle(list).overflowX !== 'hidden') bad.push('横に動く');
    if (box.height < $('.toy').offsetHeight * 2) bad.push('2段も見えない');
    if ($all('.scroll').length !== 1) bad.push('中だけが動く所が1つでない');
    return bad.join(' / ');
  }

  ui.registerSelfTest('図鑑：模型・もらえるもの・記録が、保存した数のとおりで、見本の形', function (ctx) {
    var v = now();
    var done = v.models.filter(function (m) { return m.done; }).length;
    if (done !== { half: 2, full: MODELS.length }[ctx.params.preset] && done) return '見本の形でない';
    if (ctx.params.preset === 'half' && !(v.models[2].have > 0)) return '3つめが途中でない';
    return wrongAlbum() || wrongList() || onePage() || true;
  }, { screen: 'album' });

  ui.registerSelfTest('図鑑：できた・つくっているところ・まだが、枠の形で見分けられる', function () {
    var look = {};
    $all('.toy').forEach(function (n) {
      var cs = getComputedStyle(n);
      look[n.getAttribute('data-state')] = [cs.borderStyle, cs.borderWidth, cs.borderColor, cs.backgroundImage].join();
    });
    var kinds = Object.keys(look).map(function (k) { return look[k]; });
    return kinds.every(function (k, i) { return kinds.indexOf(k) === i; }) || '同じ見た目がある';
  }, { screen: 'album' });

  kit.moving('図鑑：どこまでできていても、記録がいちばん長くても、1画面に収まる。「もどる」でタイトルへ', 'album', 'empty', function () {
    var seen = 0;
    MODELS.forEach(function (m) {
      [upTo(m.key) - m.need, upTo(m.key) - m.need + 1, upTo(m.key) - 1].forEach(function (shards) {
        [null, BIG].forEach(function (records) {
          ui.saved.data = had(shards, [], records || undefined);
          ui.show('album');
          var bad = wrongAlbum() || wrongList() || onePage();
          need(!bad, shards + '個：' + bad);
          seen++;
        });
      });
    });
    // ぜんぶできたあと。まだ見ていない模型があれば、それが見える所から
    [[], ['whale'], ['train', 'wheel']].forEach(function (news) {
      ui.saved.data = had(99999, [], BIG);
      ui.saved.news = news;
      ui.show('album');
      need($all('.toy[data-new]').length === news.length, '知らせの数');
      var bad = wrongAlbum() || wrongList(true) || onePage();
      need(!bad, 'ぜんぶ、知らせ ' + news.join() + '：' + bad);
      seen++;
    });
    click('[data-go="title"]');
    need(ui.app.screen === 'title', 'タイトルへ戻らない');
    return { ok: true, detail: seen + '通り' };
  });

  // 結果 → 一覧 → タイトル
  function home() {
    click('[data-go="map"]');
    click('[data-go="title"]');
  }

  // ---- タイトル：作りかけの模型 ----
  function wrongTitle() {
    var v = now();
    var m = v.models.filter(function (x) { return x.key === v.current; })[0];
    var can = Dopa.progress.startItems(ui.saved.data.progress);
    var bad = [];
    if ($all('[data-go="album"]').length !== 1) return '図鑑への入口が ' + $all('[data-go="album"]').length + '個';
    var pics = $all('.album-card [data-model]');
    if ($('.album-card').hasAttribute('data-new')) bad.push('できあがりの知らせが出ている');
    else if (m) {
      if (pics.length !== 1 || pics[0].getAttribute('data-model') !== m.key) bad.push('いま作っている模型でない');
      else bad.push(wrongModel(pics[0], m));
      if (text('[data-next]') !== m.label + 'まで あと ' + comma(m.need - m.have) + ' こ' || $('[data-next]').getAttribute('data-next') !== String(m.need - m.have)) bad.push('残りが「' + text('[data-next]') + '」');
      var bar = $('.album-card .bar').getBoundingClientRect().width;
      if (Math.abs($('.album-card .bar-old').getBoundingClientRect().width - (bar * m.have) / m.need) > 1) bad.push('棒の長さ');
    } else {
      if (pics.length !== v.models.length || $('[data-next]') || $('.album-card .bar')) bad.push('ぜんぶできた形でない');
      if ($('[data-shards]').getAttribute('data-shards') !== String(v.shards)) bad.push('かけらの合計');
    }
    var slots = $all('[data-start-item]');
    var picks = can.choices.length > 1 ? ui.saved.picks() : [];
    if (slots.map(function (n) { return n.getAttribute('data-start-item'); }).join() !== picks.join()) bad.push('始めのアイテムの枠');
    slots.forEach(function (n, i) {
      if (n.textContent !== Dopa.config.items.filter(function (x) { return x.key === picks[i]; })[0].labelKana || !n.querySelector('.icon-' + picks[i])) bad.push('枠の名前か絵');
    });
    if (Boolean($('.card-lost')) !== (ui.saved.unsaved && v.shards > 0)) bad.push('「とじると きえるよ」');
    if (/[一-鿿々]/.test($('.album-card').textContent)) bad.push('漢字がある');
    return bad.filter(Boolean).join(' / ');
  }

  ui.registerSelfTest('タイトル：作りかけの模型・残り・始めのアイテムの枠が、保存した数のとおり', function (ctx) {
    var p = ctx.params.preset;
    var can = Dopa.progress.startItems(ui.saved.data.progress);
    if (p === 'busy' && (can.count !== 2 || can.choices.length !== 3 || now().current)) return 'いちばん混む形でない';
    if (p === 'resume' && (now().current !== MODELS[1].key || !now().models[1].have)) return '2つめの途中でない';
    if (p !== 'busy' && p !== 'resume' && ui.saved.data.progress.shards) return 'はじめての形でない';
    return wrongTitle() || onePage() || true;
  }, { screen: 'title' });

  kit.saving('遊んで戻ると、タイトルの模型が伸びている。そこから図鑑へ行き、もどれる', null, function () {
    var disk = kit.openWith(null, had(upTo('house') - 3));
    var before = parts($('.album-card [data-model]'));
    need(before && !wrongTitle(), wrongTitle());
    kit.enter('dopa');
    tapSome(5);
    kit.giveUp();
    ui.app.still = true;
    ui.show('result');
    home();
    need(now().current === 'dinosaur' && now().models[1].have > 0 && !wrongTitle(), '伸びた形でない: ' + wrongTitle());
    var writes = disk.writes.length;
    click('[data-go="album"]');
    need(ui.app.screen === 'album' && !wrongAlbum(), '図鑑が違う: ' + wrongAlbum());
    click('[data-go="title"]');
    need(ui.app.screen === 'title' && !wrongTitle() && disk.writes.length === writes, '見ただけで書いたか、戻れない');
    return true;
  });

  kit.saving('タイトルは、どこまでできていても、続き・知らせ・シリーズの1行が重なっても、1画面に収まる', 'busy', function () {
    var run = ui.saved.data.runs.normal;
    var seen = 0;
    [[null, false], [null, true], [run, false], [run, true]].forEach(function (c) {
      MODELS.map(function (m) { return upTo(m.key) - m.need; }).concat(1, ALL - 1, ALL, 99999).forEach(function (shards) {
        ['link', 'moved', null].forEach(function (series) {
          ui.saved.data = had(shards, ['rocket', 'bomb']);
          ui.saved.data.runs.normal = c[0];
          ui.saved.unsaved = c[1];
          ui.app.seriesKind = series;
          [[], MODELS.filter(function (m) { return upTo(m.key) <= shards; }).slice(-2).map(function (m) { return m.key; })].forEach(function (news, i) {
            if (i && !news.length) return;
            ui.saved.news = news;
            ui.show('title');
            var bad = (i ? '' : wrongTitle()) || onePage();
            need(!bad, [shards + '個', c[0] ? '続きあり' : '続きなし', c[1] ? '書けない' : '書ける', series, news.join('・')].join('、') + '：' + bad);
            need($('.art').getBoundingClientRect().height > 60, shards + '個：絵が小さすぎる');
            seen++;
          });
        });
      });
    });
    return { ok: true, detail: seen + '通り' };
  });

  // ---- 始めのアイテム選び ----
  kit.saving('始めのアイテムは、1回押すごとに次へ変わり、選んだとおりに持って始まる。「はじめから」と開き直しでも同じ', 'busy', function () {
    var count = function (list) { // 持ち物の形
      var items = {};
      Dopa.config.items.forEach(function (i) { items[i.key] = 0; });
      list.forEach(function (k) { items[k]++; });
      return items;
    };
    var picked = function () { return $all('[data-start-item]').map(function (n) { return n.getAttribute('data-start-item'); }); };
    var goes = function (list, name) { need(kit.view().mode === 'normal' && kit.same(ui.app.state.items, count(list)), name + '：持ち物が ' + JSON.stringify(ui.app.state.items)); };
    // できた模型ごとの、枠の数と選べるもの
    [['house', 0, 1], ['dinosaur', 1, 2], ['rocket', 1, 2], ['castle', 1, 3], ['robot', 2, 3], ['train', 2, 3], ['wheel', 2, 3]].forEach(function (c) {
      var disk = kit.openWith(null, had(upTo(c[0])));
      need(!wrongTitle() && picked().length === c[1], c[0] + '：枠が ' + picked().length + '個。' + wrongTitle());
      for (var at = 0; at < c[1]; at++) {
        var saw = {};
        var other = picked()[1 - at];
        for (var i = 0; i < c[2]; i++) {
          var writes = disk.writes.length;
          $all('[data-start-item]')[at].click();
          saw[picked()[at]] = true;
          need(picked()[1 - at] === other, c[0] + '：もう1つの枠まで変わった');
          need(disk.writes.length === writes + 1 && kit.same(kit.kept(disk).startItems, picked()) && !wrongTitle(), c[0] + '：選びが残らない');
        }
        need(Object.keys(saw).length === c[2], c[0] + '：' + c[2] + '回押して ' + Object.keys(saw).join());
      }
    });
    // 同じものを2つ
    kit.openWith(null, had(ALL, ['hammer', 'rocket']));
    $all('[data-start-item]')[0].click();
    $all('[data-start-item]')[0].click();
    need(picked().join() === 'rocket,rocket', '同じものを2つにできない');
    kit.enter('normal');
    goes(['rocket', 'rocket'], '始めたとき');
    kit.giveUp();
    ui.app.still = true;
    ui.show('result');
    click('[data-go="again"]');
    goes(['rocket', 'rocket'], '「はじめから」');
    kit.giveUp();
    kit.reopen();
    need(picked().join() === 'rocket,rocket', '開き直したら、選びが違う');
    // 続きがあるときに変えても、続きの回は変わらない
    kit.enter('normal');
    kit.reopen();
    $all('[data-start-item]')[1].click();
    need(picked().join() === 'rocket,hammer', '続きがあると変えられない');
    kit.resume();
    goes(['rocket', 'rocket'], '続きの回');
    kit.reopen();
    kit.enter('normal');
    goes(['rocket', 'hammer'], '新しい回');
    return true;
  });

  // ---- 保存できない端末の1行 ----
  kit.saving('「とじると きえるよ」は、じっさいに書けなくて、かけらがあるときだけ', 'busy', function () {
    var lost = function () { return text('.card-lost') === 'ここでは とじると きえるよ'; };
    var play = function (clear) {
      kit.enter('dopa');
      if (clear) tapSome(1);
      kit.giveUp();
      ui.show('title');
    };
    [['write', true], ['read', false], [undefined, false]].forEach(function (c) {
      var disk = kit.makeDisk(null, c[0]);
      ui.store.use(function () { return disk; });
      kit.reopen();
      need(!$('.card-lost'), '開いただけで出た');
      play(false);
      need(!$('.card-lost'), 'かけらが0個なのに出た');
      play(true);
      need(ui.saved.data.progress.shards > 0 && lost() === c[1] && !wrongTitle(), (c[0] || 'ふつう') + '：' + (c[1] ? '出ない' : '出た') + wrongTitle());
      if (!c[1]) return;
      disk.setItem = function (key, value) { disk.text = value; }; // 書けるようになった
      play(false);
      need(!$('.card-lost'), '書けたのに残っている');
    });
    return true;
  });

  // ---- 新しく始めて閉じた回でできた模型（H-024） ----
  kit.saving('続きを閉じて始めた回のかけらで模型ができたら、タイトルと図鑑が「できたよ！」と1回だけ見せる', 'busy', function () {
    var left = function () { // 途中の回（かけらあり）が残っていて、あと1個で「きょうりゅう」ができる
      kit.openWith(ui.app.createFixed('normal', { stage: 3, items: { hammer: 1 } }), had(upTo('dinosaur') - 1));
      kit.resume();
      kit.solve('n006', 6);
      kit.reopen();
      need(!$('[data-new]'), 'できる前から出ている');
      kit.enter('normal');
      need(ui.app.state.items.bomb === 1 && now().models[1].done, 'できていないか、ごほうびがない');
    };
    var end = function () {
      kit.giveUp();
      ui.app.still = true;
      ui.show('result');
    };
    left();
    end();
    click('[data-go="again"]'); // 見ないまま、もう1回遊んでも残る
    end();
    home();
    need($('.album-card[data-new] [data-model="dinosaur"][data-done]') && text('.card-made') === 'きょうりゅうできたよ！' && !onePage(), 'タイトルに出ない: ' + text('.album-card') + onePage());
    click('[data-go="album"]');
    need($all('.toy[data-new]').length === 1 && $('.toy[data-new] [data-model="dinosaur"]') && text('.toy[data-new] .toy-done') === 'できたよ！' && !wrongAlbum() && !onePage(), '図鑑に出ない: ' + wrongAlbum() + onePage());
    click('[data-go="title"]');
    need(!wrongTitle(), '見たのに残っている: ' + wrongTitle());
    // タイトルで見て、そのまま始めたら消える
    left();
    end();
    home();
    need($('.album-card[data-new]'), 'タイトルに出ない');
    kit.enter('dopa');
    end();
    home();
    need(!wrongTitle(), '始めたのに残っている: ' + wrongTitle());
    return true;
  });
})();
