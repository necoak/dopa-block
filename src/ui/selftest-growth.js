// 模型の絵と、結果での伸びの自己テスト（docs/backlog.md T-303）。検査用の1枚 dist/index.test.html にだけ入る。
// 1画面の上限（20秒）に入るように、結果の見本に分けて走らせる。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.testKit;
  var $ = kit.$;
  var need = kit.need;
  var MODELS = Dopa.config.models;

  // ---- 道具 ----
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function upTo(key) { // その模型ができるまでの、かけらの合計
    var sum = 0;
    MODELS.some(function (m) { sum += m.need; return m.key === key; });
    return sum;
  }
  var ALL = upTo(MODELS[MODELS.length - 1].key);
  // かけら had 個のところへ、いまの見本の回（か state）が着いた形で、結果を開く
  function arrive(had, records, state) {
    ui.app.state = state || ui.app.state;
    ui.saved.arrive(ui.app.state, had, records);
    ui.app.still = false;
    var T = ui.timing();
    var tally = T.tally;
    T.tally = null; // 面の数え上げは selftest-play.js で見る。ここは、そのあとの伸びから
    try {
      ui.show('result');
    } finally {
      T.tally = tally;
    }
    return ui.saved.last;
  }
  function parts(node) { return all('.part', node).filter(function (n) { return getComputedStyle(n).visibility === 'visible'; }).length; }

  // 伸び終わった形が、保存した数（progress.view）と、この回の答え（saved.last）のとおりか
  function wrong() {
    var last = ui.saved.last;
    var v = Dopa.progress.view(last.progress);
    var of = function (key) { return v.models.filter(function (m) { return m.key === key; })[0]; };
    var now = v.current && of(v.current);
    var made = last.steps.filter(function (s) { return s.done; }).map(function (s) { return s.model; });
    var bad = [];
    var shown = all('.growth [data-model]');
    var keys = shown.map(function (n) { return n.getAttribute('data-model'); });
    var want = now ? made.slice(-1).concat(now.key) : made.length ? made.slice(-1) : v.models.map(function (m) { return m.key; });
    if (keys.join() !== want.join()) bad.push('模型が ' + keys.join() + '（' + want.join() + ' のはず）');
    shown.forEach(function (n) {
      var m = of(n.getAttribute('data-model'));
      if (n.getAttribute('data-have') !== String(m.have) || n.getAttribute('data-need') !== String(m.need) || n.hasAttribute('data-done') !== m.done) bad.push(m.key + ' の数が違う');
      var count = ui.models.parts[m.key].length;
      var p = parts(n);
      if (p !== ui.models.shown(count, m.have, m.need) || (p === count) !== m.done) bad.push(m.key + ' の部品が ' + p);
    });
    var next = $('[data-next]');
    if (now) {
      var left = now.need - now.have;
      if (!next || next.getAttribute('data-next') !== String(left) || next.textContent !== now.label + 'まで あと ' + left.toLocaleString('en-US') + ' こ') bad.push('次までの残り');
      var bar = $('.growth .bar').getBoundingClientRect();
      var gain = $('.bar-new').getBoundingClientRect();
      var step = last.steps.filter(function (s) { return s.model === now.key; })[0];
      if (step ? gain.width < 5 || Math.abs(gain.left - bar.left - (bar.width * step.from) / now.need) > 2 : gain.width) bad.push('棒の、この回の分');
    } else if (next || $('.growth .bar')) bad.push('ぜんぶできたのに、残りか棒がある');
    if (!now && $('[data-shards]').getAttribute('data-shards') !== String(v.shards)) bad.push('かけらの合計');
    var gifts = made.map(function (key) { return MODELS.filter(function (m) { return m.key === key; })[0].unlock; }).filter(Boolean).map(function (u) { return u.choice || u.count; });
    if (all('[data-unlock]').map(function (n) { return n.getAttribute('data-unlock'); }).join() !== gifts.join()) bad.push('もらえるもの');
    if (made.length && $('.grow-made').textContent !== made.map(function (key) { return of(key).label; }).join('・') + ' かんせい！') bad.push('できあがりの言葉');
    if (Boolean($('.result-shards')) !== last.gained > 0 || /＋0|あと 0/.test($('.result').textContent)) bad.push('この回のかけら');
    if (last.gained && $('.result-shards').textContent.indexOf('＋' + last.gained.toLocaleString('en-US')) < 0) bad.push('この回のかけらの数');
    // 印：いちばん先の面は失敗したときだけ、ステージの新記録はクリアしたときだけ。回のスコアの印はない。失敗したときは1か所だけで、題が先（D-077）
    var beats = last.beats.filter(function (k) { return k === 'bestStreak' || (k === 'bestStage' && !last.island.cleared); }).concat(last.island.record ? ['island'] : []);
    if (!last.island.cleared && beats.length > 1) beats = ['bestStage'];
    if (all('[data-beat]').map(function (n) { return n.getAttribute('data-beat'); }).sort().join() !== beats.sort().join()) bad.push('新記録の印');
    if (/[一-鿿々]/.test($('.growth').textContent)) bad.push('漢字がある');
    if ($('[data-growing]')) bad.push('まだ伸びている');
    return bad.join(' / ');
  }
  function onePage() {
    var bad = ui.fitProblems($('#app')).concat(ui.nowrapProblems($('#app')));
    var html = document.documentElement;
    if (html.scrollHeight > innerHeight) bad.push('縦に ' + (html.scrollHeight - innerHeight) + 'px 入りきらない');
    return bad.join(' / ');
  }

  // ---- 絵 ----
  ui.registerSelfTest('模型の絵：どれも部品が20〜30個で、下から順に増え、完成のときだけ全部そろう', function () {
    var bad = [];
    var seen = {};
    MODELS.forEach(function (m) {
      var list = ui.models.parts[m.key];
      if (!list || list.length < 20 || list.length > 30) { bad.push(m.key + ' の部品の数'); return; }
      var count = function (have) { return parts2(ui.models.draw({ key: m.key, label: m.label, need: m.need, have: have })); };
      var before = 0;
      for (var i = 0; i <= 40; i++) {
        var n = count(Math.floor((m.need * i) / 40));
        if (n < before || n - before > 2) bad.push(m.key + ' が ' + before + ' → ' + n);
        before = n;
      }
      if (count(0) !== 0 || count(1) !== 1 || count(m.need - 1) !== list.length - 1 || count(m.need) !== list.length) bad.push(m.key + ' の始めか終わり');
      var level = function (from, to) { var k = list.slice(from, to); return k.reduce(function (a, p) { return a + p[2] + p[4]; }, 0) / k.length; };
      var third = Math.floor(list.length / 3);
      if (level(0, third) < level(third, third * 2) + 1 || level(third, third * 2) < level(third * 2) + 1) bad.push(m.key + ' が下から順でない');
      var node = ui.models.draw({ key: m.key, label: m.label, need: m.need, have: 0 });
      var shade = node.querySelector('.shade').getAttribute('d');
      if (!shade || seen[shade]) bad.push(m.key + ' の影');
      seen[shade] = true;
    });
    return bad.length ? bad.join(' / ') : true;
  }, { screen: 'result' });
  function parts2(node) { return node.querySelectorAll('.part.on').length; }

  // ---- 見本 ----
  ui.registerSelfTest('結果：模型・次までの残り・もらえるもの・新記録の印が、保存した数のとおりで、1画面に収まる', function (ctx) {
    var last = ui.saved.last;
    if (!last) return '結果の数がない';
    var p = ctx.params.preset;
    var done = last.steps.filter(function (s) { return s.done; }).map(function (s) { return s.model; }).join();
    if (done !== (p === 'model' ? 'dinosaur' : '')) return 'この見本でできあがる模型が違う: ' + done;
    if ((p === 'all') !== !Dopa.progress.view(last.progress).current) return 'ぜんぶできた形かどうかが違う';
    return wrong() || onePage() || true;
  }, { screen: 'result' });

  // ---- 伸び ----
  function growing() { return Boolean($('[data-growing]')); }
  // cases：[名前, 前の回までのかけら, できる模型の数, この回のかけら（省くと、見本の回のまま。いまの面では出ない大きな数なので、スコアの場所の数画素のずれは見ない）]
  async function grows(cases) {
    ui.motionOverride = 'normal';
    var seen = [];
    var run = ui.app.state;
    for (var i = 0; i < cases.length; i++) {
      var c = cases[i];
      var sounds = [];
      ui.sound.spy = function (name) { sounds.push(name); };
      var t = performance.now();
      var last = arrive(c[1], null, c[3] ? Object.assign({}, run, { shards: { stage: 0, run: c[3] }, streak: { now: 0, best: 9 } }) : run);
      var first = last.steps[0];
      need(growing() && $('[data-model="' + first.model + '"]').getAttribute('data-have') === String(first.from), c[0] + '：前の回までの所から始まらない');
      var seenMade = 0;
      var high = first.from;
      var bow = false;
      var top = $('.sum').getBoundingClientRect().top;
      while (growing() && performance.now() - t < 4000) {
        var n = $('.growth [data-model="' + first.model + '"]');
        var have = n ? Number(n.getAttribute('data-have')) : high;
        need(have >= high, c[0] + '：伸びが戻った');
        high = have;
        if ($('.finished')) seenMade = Math.max(seenMade, $('.grow-made').textContent.split('・').length);
        if ($('[data-show="best"] .bow')) bow = true;
        if (!c[3]) need(Math.abs($('.sum').getBoundingClientRect().top - top) < 1, c[0] + '：途中でスコアの場所が動いた');
        await kit.sleep(15);
      }
      var ms = Math.round(performance.now() - t);
      need(ms <= 2500, c[0] + '：' + ms + 'ミリ秒かかった');
      need(last.steps.filter(function (s) { return s.done; }).length === c[2] && seenMade === c[2], c[0] + '：できあがりを ' + seenMade + ' 個しか見せていない');
      need(bow === c[2] > 0 && sounds.filter(function (s) { return s === 'hit'; }).length === c[2] && sounds.indexOf('slide') >= 0, c[0] + '：祝いか音が違う');
      need(!wrong() && !onePage(), c[0] + '：' + wrong() + onePage());
      need(Boolean($('[data-shards]')) === (ui.saved.data.progress.shards >= ALL), c[0] + '：ぜんぶできた形かどうかが違う');
      seen.push(c[0] + ms);
    }
    return { ok: true, detail: seen.join('、') };
  }
  kit.moving('模型の伸び：前の回までの所から伸びて、2つできる回でも2.5秒以内。終わった数は保存と同じ', 'result', 'model', function () {
    return grows([
      ['1つの途中', upTo('dinosaur') + 5, 0],
      ['1つできて余りが次へ', upTo('dinosaur') - 40, 1],
      ['2つできて余りが次へ', 270, 2],
      ['ぜんぶできる', ALL - 60, 1],
    ]);
  });
  kit.moving('模型の伸び：6つめのあとに7つめ、8つめと伸びて、終わりは「ぜんぶできた」', 'result', 'gold', function () {
    return grows([
      ['6つめから7つめへ', upTo('robot') - 60, 1],
      ['7つめから8つめへ', upTo('train') - 60, 1],
    ]);
  });
  kit.moving('模型の伸び：6つめから8つめまでの、2つ・3つがまとめてできる回でも、順に見せて2.5秒以内', 'result', 'up', function () {
    return grows([
      ['6つめと7つめ', upTo('robot') - 60, 2, 4000],
      ['7つめと8つめで、ぜんぶ', upTo('train') - 60, 2, 4400],
      ['6つめから8つめまで、ぜんぶ', upTo('robot') - 60, 3, 8000],
    ]);
  });

  kit.moving('模型の伸び：途中でも主ボタンが押せる。離れたら止まり、数は正しい。動きを減らす設定では、すぐ伸びた形', 'result', 'miss', async function () {
    ui.motionOverride = 'normal';
    var had = upTo('dinosaur') - 40;
    var last = arrive(had);
    kit.click('[data-go="again"]');
    need(ui.app.screen === 'result', '着いたばかりの連打で始まった');
    await kit.sleep(ui.timing().guard + 20);
    need(growing(), 'もう伸び終わっている');
    kit.click('[data-go="again"]');
    need(ui.app.screen === 'play', '伸びている途中で主ボタンが押せない');
    need(ui.saved.data.progress.shards === had + last.gained, 'かけらが違う');
    await kit.sleep(1500);
    need(!$('.growth') && !$('.party') && ui.app.screen === 'play', '離れたあとに、結果の演出が動いた');
    ui.reopen();
    ui.motionOverride = 'normal';
    arrive(had);
    await kit.until(function () { return $('.finished'); }, 3000); // 祝いの途中
    kit.click('[data-go="map"]');
    need(ui.app.screen === 'map' && !$('.party'), '祝いの途中で一覧へ行けない');
    ui.reopen();
    ui.motionOverride = 'reduce';
    arrive(had);
    need(!growing() && !$('.party') && !wrong(), '動きを減らす設定で、すぐ伸びた形にならない: ' + wrong());
  });

  kit.moving('模型の伸び：かけらが1個でも、棒と模型が動いて見える。0個なら「＋0」も伸びも出さない', 'result', 'all', async function () {
    ui.motionOverride = 'normal';
    var saw = {};
    kit.begin('normal');
    kit.giveUp();
    var zero = ui.app.state;
    [0, 70, upTo('robot') + 5, ALL + 5].forEach(function (had) {
      need(arrive(had, null, zero).gained === 0 && !growing() && !wrong(), had + '個で、1個も消さなかった回：' + wrong());
    });
    // どの模型でも、いちばん長い残りの文が収まる
    MODELS.forEach(function (m) {
      arrive(upTo(m.key) - m.need, null, zero);
      need(!wrong() && !onePage(), m.key + '：' + wrong() + onePage());
    });
    // 数字は幅がまちまちなので、名前がいちばん長い模型で、細かく見る
    [['dinosaur', 600, 11], ['wheel', 4200, 61]].forEach(function (c) {
      for (var rest = c[1]; rest > 100; rest -= c[2]) {
        arrive(upTo(c[0]) - rest, null, zero);
        var line = $('.grow-next');
        need(!onePage() && line.scrollWidth <= line.clientWidth, c[0] + ' あと ' + rest + ' こ：' + onePage() + line.scrollWidth + '/' + line.clientWidth);
      }
    });
    // 1マスのブロックを1個だけ壊した回
    var state = ui.app.createFixed('normal', { stage: 1 });
    var small = Dopa.engine.view(state).board.blocks.filter(function (b) { return b.w * b.h === 1; })[0];
    state = Dopa.engine.apply(state, { type: 'item', item: 'hammer', x: small.x, y: small.y }).state;
    var one = Dopa.engine.apply(state, { type: 'giveUp' }).state;
    for (var i = 0; i < 2; i++) {
      var had = [upTo('whale') + 1500, 0][i];
      need(arrive(had, null, one).gained === 1, 'かけら1個の回でない');
      need(growing(), 'かけら1個で、伸びが始まらない');
      while (growing()) {
        if ($('.grow-pic').getAnimations().length) saw['はねた' + i] = true;
        if ($('.grow-bit')) saw['飛んだ' + i] = true;
        await kit.sleep(15);
      }
      need(!wrong(), wrong());
      if (!had) need(parts($('.growth [data-model]')) === 1, 'はじめの1個が見えない');
    }
    need(Object.keys(saw).length === 4, 'かけら1個で動いたのは ' + Object.keys(saw).join());
  });

  // ---- ごほうび ----
  kit.moving('ごほうび：できた模型のアイテムを、次の通常の回で本当に持っている。どちらのモードでできても同じ', 'result', null, function () {
    ui.motionOverride = 'reduce';
    var cases = [ // できる模型、いまの選び、次の回の持ち物、選び
      ['house', [], { hammer: 1, bomb: 0, rocket: 0 }, []],
      ['dinosaur', [], { hammer: 0, bomb: 1, rocket: 0 }, ['bomb']],
      ['rocket', ['bomb'], { hammer: 0, bomb: 1, rocket: 0 }, ['bomb']],
      ['castle', ['bomb'], { hammer: 0, bomb: 0, rocket: 1 }, ['rocket']],
      ['whale', ['hammer'], { hammer: 1, bomb: 0, rocket: 0 }, ['hammer']],
      ['robot', ['bomb'], { hammer: 0, bomb: 2, rocket: 0 }, ['bomb', 'bomb']],
      ['robot', [], { hammer: 2, bomb: 0, rocket: 0 }, ['hammer', 'hammer']],
    ];
    ['normal', 'dopa'].forEach(function (mode) {
      cases.forEach(function (c) {
        var name = mode + 'で ' + c[0] + '：';
        ui.saved.data.progress.shards = upTo(c[0]) - 1;
        ui.saved.data.startItems = c[1].slice();
        kit.begin(mode, mode === 'normal' ? { items: { hammer: 1 } } : {});
        kit.press('hammer');
        kit.tapBlock(kit.view().board.blocks[0].id);
        kit.giveUp();
        need(ui.app.screen === 'result' && ui.saved.last.steps[0].done && ui.saved.last.steps[0].model === c[0], name + 'できあがらない');
        need(!wrong(), name + wrong());
        need(JSON.stringify(ui.saved.data.startItems) === JSON.stringify(c[3]), name + '選びが ' + ui.saved.data.startItems.join());
        ui.app.still = true; // 連打の守りを待たない
        ui.show('result');
        if (mode === 'dopa') {
          ui.show('title');
          kit.enter('normal');
        } else kit.click('[data-go="again"]');
        need(kit.view().mode === 'normal' && kit.view().stage === 1, name + '通常が始まらない');
        need(JSON.stringify(ui.app.state.items) === JSON.stringify(c[2]), name + '持ち物が ' + JSON.stringify(ui.app.state.items));
      });
    });
    return { ok: true, detail: cases.length * 2 + '通り' };
  });

  // ---- いちばん混む形 ----
  // 見本の回のまま、かけらと記録を変えて、できあがり・新記録が重なったときも1画面に収まるか
  ['clear', 'up', 'gold', 'miss', 'miss-front', 'dopa'].forEach(function (preset) {
    kit.moving('結果：模型ができて、新記録も重なったとき（' + preset + '）、1画面に収まる', 'result', preset, function (ctx) {
      ui.motionOverride = 'reduce';
      var gain = Dopa.engine.view(ui.app.state).result.shards;
      var low = { bestStage: 1, bestStreak: 1 };
      var ones = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
      var before = { normal: [ones], dopa: [ones] };
      var seen = 0;
      MODELS.map(function (m) { return upTo(m.key) - 1; }).concat(upTo('house') + 1 - Math.max(1, gain - 700), upTo('dinosaur') - gain + 1, ALL + 90000).forEach(function (had) {
        if (had < 0) return;
        ui.saved.data.progress.shown = Dopa.progress.cleanScores(before); // 前のクリアより、どの面も上がっている
        var last = arrive(had, low);
        need(last.island.record === last.island.cleared, 'ステージの新記録でない');
        need(last.beats.length === (Dopa.engine.view(ui.app.state).mode === 'normal' ? 2 : 0), '新記録が ' + last.beats.join());
        var bad = wrong() || onePage() || kit.wrongResult();
        need(!bad, had + '個から：' + bad);
        var kanji = kit.noKanji(ctx, Dopa.engine.view(ui.app.state).mode);
        need(typeof kanji !== 'string', kanji);
        seen++;
      });
      return { ok: true, detail: seen + '通り' };
    });
  });
})();
