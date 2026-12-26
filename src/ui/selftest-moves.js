// 手数の警告と「ここまで！」の自己テスト（docs/backlog.md T-307）。検査用の1枚 dist/index.test.html にだけ入る。
// 1画面の上限（20秒）に入るように、見本 warn・over・over-item に分けて走らせる。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.testKit;
  var $ = kit.$;
  var $all = kit.$all;
  var need = kit.need;
  var view = kit.view;
  var click = kit.click;

  // ---- 道具 ----
  function seen(n) { return Boolean(n) && getComputedStyle(n).visibility === 'visible'; }
  function hopping() { var a = $('[data-moves]').dopaAnim; return Boolean(a) && a.playState === 'running'; }
  // 鳴らした音の名前を集める
  function listen() {
    var log = [];
    ui.sound.spy = function (name, o) { log.push(name + (o.level || '')); };
    log.count = function (name) { return log.filter(function (n) { return n === name; }).length; };
    return log;
  }
  // 札の置き場所。盤・帯・画面の端・見えているほかの字に重なっていたら、その名前
  function touching(node) {
    var r = node.getBoundingClientRect();
    var app = $('#app').getBoundingClientRect();
    if (r.left < app.left - 0.5 || r.right > app.right + 0.5) return '画面からはみ出す';
    return ['[data-board]', '.head', '.items', '.over-ways', '.shout', '.streak', '.stuck', '.plus'].filter(function (sel) {
      return $all(sel).some(function (n) { return n !== node && seen(n) && kit.crosses(r, n.getBoundingClientRect()); });
    }).join('・');
  }
  function rested(node) { // 動いている札の、止まったときの場所を見る
    if (node.dopaAnim) node.dopaAnim.finish();
    return touching(node);
  }

  // ---- 見本 ----
  ui.registerSelfTest('手数：見本 warn・last・over・over-item の形', function (ctx) {
    var v = view();
    var preset = ctx.params.preset;
    var node = $('[data-warn]');
    if (preset === 'warn' || preset === 'last') {
      if (!node || node.getAttribute('data-warn') !== String(v.moves.level)) return '警告の言葉がない';
      if (preset === 'warn' && (v.moves.spare !== 5 || v.moves.level !== 1)) return '余裕が ' + v.moves.spare;
      return !touching(node) || '警告が重なる: ' + touching(node);
    }
    if (node) return '警告の言葉が出ている';
    if (preset !== 'over' && preset !== 'over-item') return !$('[data-over]') || '「ここまで！」が出ている';
    var text = $('[data-over]').textContent;
    var has = [v.blocksLeft + '個', v.moves.need + '手', v.moves.left + '手'].filter(function (t) { return text.indexOf(t) < 0; });
    if (v.phase !== 'over' || v.moves.left < 1 || v.moves.need <= v.moves.left || has.length) return 'わけが足りない: ' + has.join();
    if (!v.canUndo || !$('[data-over] [data-undo]')) return '「1手もどす」がない';
    return !touching($('.over-note')) || 'わけが重なる: ' + touching($('.over-note'));
  }, { screen: 'play' });

  ui.registerSelfTest('手数：警告と「ここまで！」の字が、地の色に対して 4.5:1 以上', function () {
    var rgb = function (text) { return (text.match(/[\d.]+/g) || []).map(Number); };
    var light = function (c) {
      return c.slice(0, 3).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce(function (sum, v, i) { return sum + v * [0.2126, 0.7152, 0.0722][i]; }, 0);
    };
    var bad = [];
    $all('.stat-moves *, .warn strong, .over-note *').forEach(function (n) {
      if (!n.textContent) return;
      for (var box = n, back = [0, 0, 0, 0]; box && back[3] === 0; box = box.parentElement) {
        var cs = getComputedStyle(box);
        back = rgb(cs.backgroundColor);
        if (back.length === 3) back.push(1);
        if (back[3] === 0 && cs.backgroundImage !== 'none') back = rgb(cs.backgroundImage).slice(0, 3).concat(1);
      }
      var a = light(rgb(getComputedStyle(n).color));
      var b = light(back);
      var ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (ratio < 4.5) bad.push(n.textContent + ' ' + ratio.toFixed(1));
    });
    return bad.join(' / ') || true;
  }, { screen: 'play' });

  // ---- 警告 ----
  kit.moving('手数の警告：出さずに置くたびに、色・言葉・音・はねる動きがそろう。言葉は1つだけで、どこにも重ならない', 'play', 'warn', async function () {
    var motions = ['normal', 'reduce'];
    var words = [];
    for (var k = 0; k < 2; k++) {
      ui.motionOverride = motions[k];
      kit.begin('normal', { stage: 3, movesLeft: 23, items: { hammer: 20 } });
      need($('[data-moves]').getAttribute('data-level') === '0' && !$('[data-warn]'), '始めから警告が出ている');
      var log = listen();
      for (var spare = 6; spare >= -1; spare--) {
        kit.putAside(); // 前の警告の最中でも、すぐ次が置ける
        need(view().moves.spare === spare && view().phase === 'play', '余裕が ' + view().moves.spare);
        var level = spare > 5 ? 0 : spare > 2 ? 1 : 2;
        var node = $('[data-warn]');
        need($all('[data-warn]').length === (level ? 1 : 0), '余裕' + spare + '：言葉が ' + $all('[data-warn]').length + '個');
        need($('[data-moves]').getAttribute('data-level') === String(level) && !kit.wrongNumbers(), '余裕' + spare + '：色が違う');
        need(log.count('warn1') === Math.max(0, Math.min(3, 6 - spare)) && log.count('warn2') === Math.max(0, 3 - spare), '余裕' + spare + '：音が ' + log.join());
        need(hopping() === (level > 0 && k === 0), '余裕' + spare + '：手数のはね方');
        if (!level) continue;
        need(node.getAttribute('data-warn') === String(level) && seen(node), '余裕' + spare + '：強さが違う');
        // 回数は言わない（その数より早く「ここまで！」になることがある。D-051）
        if (level > 1 && spare > 0) need(node.textContent.indexOf('もう むだにできない！') >= 0 && !/[0-9]/.test(node.textContent), '余裕' + spare + '：' + node.textContent);
        need(!rested(node), '余裕' + spare + '：重なる: ' + rested(node));
        if (spare < 0) need(node.textContent === '0手で アイテム、＋' + Dopa.config.items[0].stuckMoves + '手！', '余裕' + spare + '：' + node.textContent);
        need(node.querySelector('strong').getClientRects().length === 1 && node.querySelector('strong').offsetHeight < 30, '余裕' + spare + '：1行に入らない');
        if (words.indexOf(node.textContent) < 0) words.push(node.textContent);
      }
      var from = performance.now();
      need(await kit.until(function () { return !$('[data-warn]'); }, 2000), '言葉が消えない');
      need(performance.now() - from > 900, '言葉がすぐ消えた');
      // もどすと、すぐ消える。もどしたことでは知らせない
      kit.putAside();
      var rang = log.length;
      need($('[data-warn]'), '出ない');
      click('[data-undo]');
      need(!$('[data-warn]') && !hopping() && log.slice(rang).join() === 'undo', 'もどしても残っているか、また鳴った: ' + log.slice(rang).join());
    }
    return { ok: true, detail: words.join('、') };
  });

  kit.moving('手数の警告：続けて消しているあいだは、残りがいくつでも、言葉も音もはねる動きも出ない。出した瞬間に、前の警告も消える', 'play', 'warn', async function () {
    ui.motionOverride = 'normal';
    kit.begin('normal', { stage: 3, movesLeft: 19, items: {} });
    var log = listen();
    var kinds = [];
    var after = 0;
    kit.solve('n006', 19, function () {
      var v = view();
      if (!v.streak.now) { // 下ごしらえ
        kinds.push(v.moves.spare);
        need($('[data-warn]') && log.count('warn2') + log.count('warn1') === kinds.length, '下ごしらえで知らせない');
        return;
      }
      after++;
      need(!$('[data-warn]') && !hopping(), v.streak.now + '個め（残り' + v.moves.left + '手）で、警告が見える');
      need(log.count('warn1') + log.count('warn2') === kinds.length, v.streak.now + '個めで、警告が鳴った');
      need(!kit.wrongNumbers(), kit.wrongNumbers());
    });
    need(after === 16 && kinds.join() === '2,1,0' && view().phase === 'clear', '最後まで消し切れない（' + kinds.join() + '）');
    need($('[data-moves]').getAttribute('data-level') === '0', '消し切ったのに、手数が赤い');
    await kit.skipCard();
    need(view().stage === 4 && !$('[data-warn]') && log.count('warn1') + log.count('warn2') === 3, '次の面に、警告が残っている');
    return { ok: true, detail: '警告のあと、続けて' + after + '個' };
  });

  kit.moving('手数の警告：ほめ言葉が出ているあいだは、言葉を出さず、手数がはねるだけ。知らせの最中も、つかむ・アイテム・おわるが通る', 'play', 'warn', async function () {
    ui.motionOverride = 'normal';
    kit.begin('normal', { stage: 3, movesLeft: 20, items: { hammer: 1 } });
    kit.solve('n006', 12);
    need($('.shout') && view().streak.now === 9, 'ほめ言葉が出る形にならない');
    var log = listen();
    kit.putAside();
    need($('.shout') && !$('[data-warn]') && hopping() && log.count('warn2') === 1, 'ほめ言葉の最中の警告が違う');
    kit.putAside();
    need(view().phase === 'play' && hopping() && log.count('warn2') === 2, '続けて置けない');
    // ほめ言葉が消えたあとの1手では、言葉が出る。薄れていく数字とも重ならない
    kit.begin('normal', { stage: 3, movesLeft: 20, items: { hammer: 1 } });
    kit.solve('n006', 7);
    need(view().streak.now === 4, 'れんぞくの形にならない');
    kit.putAside();
    var node = $('[data-warn]');
    need(node && !rested(node), '途切れた数字と重なる');
    // つかむ
    var b = view().board.blocks[0];
    var c = kit.middle(b);
    kit.fire('pointerdown', kit.point(c.x, c.y));
    need($('.held') && $('[data-warn]'), '警告の最中に、つかめない');
    kit.fire('pointerup', kit.point(c.x, c.y));
    // アイテムで壊すと、消える
    var left = view().blocksLeft;
    kit.press('hammer');
    kit.tapBlock(b.id);
    need(view().blocksLeft === left - 1 && !$('[data-warn]'), 'アイテムが使えないか、警告が残った');
    kit.putAside();
    click('[data-giveup]');
    click('[data-giveup]');
    need(ui.app.screen === 'result' && !$('[data-warn]'), 'おわれない');
  });

  // ---- 「ここまで！」 ----
  // 3面めで1個を動かして戻し、残り18手で届かなくする（docs/backlog.md の見本の表）
  function lose(items) {
    kit.begin('normal', { stage: 3, movesLeft: 20, items: items || {} });
    kit.dragTo(6, { x: 4, y: 6 }, 3);
    var before = kit.look();
    kit.dragTo(6, { x: 4, y: 5 }, 3);
    need(view().phase === 'over' && view().canUndo, '「ここまで！」にならない');
    return before;
  }
  async function shown(from) {
    need(await kit.until(function () { return $('[data-over]'); }, 1000), '札が出ない');
    var ms = performance.now() - from;
    need(ms <= 700, '札まで ' + Math.round(ms) + 'ms'); // 約束は0.6秒。測るときの遅れを0.1秒みる
    need(!ui.play.ghosts() && !kit.mismatch(), '最後の1手が見え終わる前に札が出た');
    return Math.round(ms);
  }

  kit.moving('「ここまで！」：最後の1手が見えてから出て、盤は見えたまま。選ぶまで待ち、もどせば続きから遊べる', 'play', 'over', async function () {
    var motions = ['normal', 'reduce'];
    var waits = [];
    for (var k = 0; k < 2; k++) {
      ui.motionOverride = motions[k];
      var log = listen();
      var before = lose();
      var from = performance.now();
      need(!$('[data-over]') && !$('[data-warn]') && log.count('warn2') === 0, '1手が止まる前に札が出たか、警告が残った');
      waits.push(await shown(from));
      need(log.count('stuck') === 1, '音が鳴らない');
      var text = $('.over-note').textContent;
      need(text.indexOf('ここまで！') === 0 && text.indexOf('のこり 18手') > 0 && text.indexOf('16個 出すには、あと 19手 いるよ') > 0 && text.indexOf('アイテム') < 0, 'わけが違う: ' + text);
      need(!rested($('.over-note')), 'わけが重なる: ' + rested($('.over-note')));
      need(!kit.wrongNumbers(), kit.wrongNumbers());
      need(seen($('[data-block]')) && $all('[data-block]').length === 16, '盤が見えない');
      // 出た直後の連打は受けない
      click('[data-finish]');
      click('[data-undo]');
      need(ui.app.screen === 'play' && view().phase === 'over', '出た直後の連打で進んだ');
      // 盤は引けない
      var rest = kit.look();
      kit.dragTo(6, { x: 4, y: 6 }, 3);
      kit.tapBlock(3);
      need(kit.look() === rest && !$('.held'), '終わったのに動いた');
      await kit.sleep(k ? ui.timing().over.guard : 2300);
      need(ui.app.screen === 'play' && $('[data-over]'), '選ぶ前に進んだ');
      $all('.over-ways button').forEach(function (n) { var r = n.getBoundingClientRect(); need(r.width >= 44 && r.height >= 44, 'ボタンが小さい'); });
      click('[data-undo]');
      need(!$('[data-over]') && !$('[data-warn]') && kit.look() === before && !kit.mismatch() && !kit.wrongNumbers(), 'もどした盤が違う: ' + kit.wrongNumbers());
      need(!seen($('[data-finish]')) && seen($('[data-giveup]')) && !$('.is-over'), '札が片付かない');
      // また同じ手で終わっても、また札が出て、またもどせる。もどしてから出しても遊べる
      kit.dragTo(6, { x: 4, y: 5 }, 3);
      click('[data-undo]'); // 札が出る前にもどす
      await kit.sleep(500);
      need(view().phase === 'play' && !$('[data-over]') && log.count('stuck') === 1, 'もどしたのに札が出た');
      kit.dragTo(3, { x: 4, y: 5 }, 3);
      need(view().moves.left === 18 || view().phase === 'play', '続きが指せない');
    }
    lose();
    await shown(performance.now());
    await kit.sleep(ui.timing().over.guard + 20);
    click('[data-finish]');
    var r = Dopa.engine.view(ui.app.state).result;
    need(ui.app.screen === 'result' && r.reason === 'hopeless' && !kit.wrongResult(), '結果に着かない');
    return { ok: true, detail: '札まで ' + waits.join('ms、') + 'ms' };
  });

  kit.moving('「ここまで！」：続けて出したあとや、ほめ言葉の最中でも重ならず、もどすと、れんぞくも戻る。アイテムがあれば、使っても届かないと伝える', 'play', 'over', async function () {
    ui.motionOverride = 'normal';
    // アイテムを1つ持ったまま、届かなくなる（11個めまで出してから、置き直す）
    kit.begin('normal', { stage: 3, movesLeft: 16, items: { hammer: 1 } });
    kit.solve('n006', 13);
    need($('.shout') && view().phase === 'play', 'ほめ言葉が出る形にならない');
    var streak = view().streak.now;
    kit.putAside();
    for (var i = 0; i < 3 && view().phase === 'play'; i++) kit.putAside();
    need(view().phase === 'over' && view().items[0].left === 1, 'ハンマーを持ったまま終わる形にならない（' + view().phase + '・残り' + view().moves.left + '手）');
    await shown(performance.now());
    need($('.over-note').textContent.indexOf('アイテムを つかっても とどかないよ') > 0, 'アイテムのことが書かれていない');
    need(!$('.shout') && !rested($('.over-note')), '重なる: ' + rested($('.over-note')));
    await kit.sleep(ui.timing().over.guard + 20);
    click('[data-undo]');
    need(view().phase === 'play' && $('[data-item="hammer"]') && !kit.wrongNumbers(), 'アイテムの並びが戻らない');
    return { ok: true, detail: 'れんぞく ' + streak + ' のあと' };
  });

  kit.moving('「ここまで！」：アイテムのあとも、選ぶまで待つ。もどすと、使う前の盤・手数・アイテム・知らせ・縁どりにもどり、何度でも選び直せる', 'play', 'over-item', async function () {
    var motions = ['normal', 'reduce'];
    var waits = [];
    var edged = function (sel) { return getComputedStyle($(sel)).boxShadow.indexOf('0px 0px 0px 3px') >= 0; };
    // いま見えているもの（盤は mismatch と wrongNumbers が view とくらべる）
    var face = function () {
      return JSON.stringify([kit.look(), $('.items').textContent, $all('.items button').map(function (n) { return n.disabled + n.className; }), $all('.add').map(function (n) { return n.hidden; }),
        $('[data-moves]').getAttribute('data-moves'), $('[data-moves]').getAttribute('data-level'), $('[data-stuck]') && $('[data-stuck]').textContent, $('.play').classList.contains('choosing'), $('#app').getAttribute('data-phase')]);
    };
    // 使って終わり、待っても進まず、もどすと、使う前と同じ
    var useAndBack = async function (key, name) {
      var state = JSON.stringify(ui.app.state);
      var before = face();
      kit.press(key);
      kit.tapCell(0.5, 0.5);
      need(view().phase === 'over' && !$('[data-stuck]') && !$('.play').classList.contains('choosing'), name + '：「ここまで！」にならない（' + view().phase + '）');
      waits.push(await shown(performance.now()));
      need($all('.over-ways button').length === 2 && !kit.wrongNumbers() && !rested($('.over-note')), name + '：札が違う');
      need(!seen($('.streak')) && !$('.play').hasAttribute('data-call'), name + '：れんぞくの数字か光が残っている');
      await kit.sleep(waits.length === 1 ? 2300 : ui.timing().over.guard + 20);
      need(ui.app.screen === 'play' && $('[data-over]'), name + '：選ぶ前に進んだ');
      var log = listen();
      click('[data-undo]');
      need(log.join() === 'undo', name + '：もどすの音だけでない: ' + log.join('・'));
      need(!$('[data-over]') && !$('.is-over') && !$('.plus') && !$('[data-warn]'), name + '：札が片付かない');
      need(JSON.stringify(ui.app.state) === state && face() === before && !kit.mismatch() && !kit.wrongNumbers(), name + '：もどした形が違う: ' + face() + ' / ' + before);
    };
    for (var k = 0; k < 2; k++) {
      ui.motionOverride = motions[k];
      // 止まったところ（stuck）で使ったとき。知らせと縁どりも、もどる
      kit.begin('normal', { stage: 3, movesLeft: 12, items: { bomb: 1 } });
      kit.solve('n006', 12);
      need(view().phase === 'stuck' && edged('[data-item="bomb"]') && edged('[data-undo]') && !$('[data-item="bomb"] .add').hidden, '止まらない');
      for (var i = 0; i < 2; i++) {
        await useAndBack('bomb', '0手');
        need(view().phase === 'stuck' && seen($('[data-stuck]')) && $all('[data-stuck]').length === 1 && !rested($('[data-stuck]')), '知らせがもどらないか、重なる');
        need(edged('[data-item="bomb"]') && edged('[data-undo]') && $('[data-item="bomb"] .count').textContent === '×1' && $('[data-item="bomb"] .add').textContent === '＋3', '縁どりか「＋3」がもどらない');
      }
      // もどしたあとは、その前の1手ももどせる
      click('[data-undo]');
      need(view().phase === 'play' && view().moves.left === 1 && !$('[data-stuck]') && !kit.mismatch() && !kit.wrongNumbers(), 'その前の1手がもどせない');
      // 手数が残っているうち（play）に使ったとき
      kit.begin('normal', { stage: 3, movesLeft: 20, items: { bomb: 1 } });
      for (i = 0; i < 20 && view().moves.spare >= 0; i++) kit.putAside();
      need(view().phase === 'play' && view().moves.spare < 0, '手数が足りない形にならない（' + view().phase + '）');
      var left = view().moves.left;
      await kit.until(function () { return !$('[data-warn]'); }, 2000);
      await useAndBack('bomb', 'とちゅう');
      need(view().phase === 'play' && view().moves.left === left && !$('[data-stuck]'), '手数が違う');
      kit.putAside();
      need(view().moves.left === left - 1, '続きが指せない');
    }
    return { ok: true, detail: '札まで ' + waits.join('ms、') + 'ms' };
  });

  kit.moving('アイテムのすぐあとにもどすと、まだの爆発（音・輪・破片）は出ない。ほかの手をもどしたときは、そのまま爆発する', 'play', 'over', async function () {
    var keys = Object.keys(ui.timing().fuse);
    // [アイテム, 使う前の手数, ねらうブロック]。ハンマーは、この面ではどう使っても「ここまで！」にならない（演出の道は同じ）
    var cases = [['bomb', 12, 7], ['rocket', 13, 7]];
    var log;
    var blasts = function () { return keys.reduce(function (sum, key) { return sum + log.count(key); }, 0); };
    // 止まったところで使って、「ここまで！」になる（アイテムをもどせるのは、このときだけ）
    var use = async function (c) {
      var key = c[0];
      kit.begin('normal', { stage: 3, movesLeft: c[1], items: { [key]: 1 } });
      kit.solve('n006', c[1]);
      need(view().phase === 'stuck' && await kit.until(function () { return !ui.play.ghosts(); }, 1000), key + '：止まらない');
      $all('.fx .bit').forEach(function (n) { n.remove(); }); // 前の手の破片
      var before = JSON.stringify(view().board);
      log = listen();
      kit.press(key);
      kit.tapBlock(c[2]);
      need(view().phase === 'over' && view().canUndo && ui.play.ghosts() > 0 && !blasts(), key + '：「ここまで！」にならない（' + view().phase + '）');
      return before;
    };
    var motions = ['normal', 'reduce'];
    for (var k = 0; k < 2; k++) {
      ui.motionOverride = motions[k];
      for (var i = 0; i < cases.length; i++) {
        var key = cases[i][0];
        var before = await use(cases[i]);
        click('[data-undo]');
        var end = performance.now() + ui.timing().fuse[key] + 250;
        while (performance.now() < end) {
          need(!blasts() && !$('.ring') && !$('.beam') && !$('.fx .tool') && !$('.fx .bit'), key + '：もどしたあとに爆発した（' + log.join('・') + '）');
          need(!ui.play.ghosts() && !$('[data-ghost]'), key + '：もどしたのに、壊れるブロックが残っている');
          await kit.sleep(15);
        }
        need(JSON.stringify(view().board) === before && !kit.mismatch() && !kit.wrongNumbers(), key + '：もどした盤が違う: ' + kit.mismatch());
      }
    }
    // ロケットが飛んでいる途中でもどしても、見送り中の数が合う
    ui.motionOverride = 'normal';
    before = await use(cases[1]);
    need(await kit.until(function () { return blasts(); }, 1000), 'ロケットが飛ばない');
    click('[data-undo]');
    need(!ui.play.ghosts() && !$('[data-ghost]'), '飛んでいる途中でもどすと、壊れるブロックが残る');
    await kit.sleep(400);
    need(!ui.play.ghosts() && blasts() === 1 && JSON.stringify(view().board) === before && !kit.mismatch(), '飛んでいる途中でもどした盤が違う: ' + kit.mismatch());
    // アイテムのあとに1手置いて、その1手をもどした：アイテムの爆発は、取りやめない
    kit.begin('normal', { items: { bomb: 1 } });
    log = listen();
    kit.press('bomb');
    kit.tapCell(2.5, 3.5);
    kit.putAside();
    click('[data-undo]');
    need(log.count('undo') === 1 && !blasts() && ui.play.ghosts() > 0, 'ためのあいだに、もどせない');
    need(await kit.until(function () { return blasts() === 1 && $('.ring') && !ui.play.ghosts(); }, 1000), 'アイテムの爆発まで取りやめた');
    need(!kit.mismatch(), kit.mismatch());
  });

  // どのアイテムが届くかは、エンジンの答え（helps）だけで決まる。答えを差し替えて見る
  kit.moving('持ち手数が0：縁どりと「＋3」は、使えば届くアイテムだけ。ほかも押せる', 'play', 'over-item', function () {
    var real = Dopa.judge.helps;
    try {
      Dopa.judge.helps = function () { return ['bomb']; };
      kit.begin('normal', { stage: 3, movesLeft: 10, items: { hammer: 1, bomb: 1 } });
      kit.solve('n006', 10);
      need(view().phase === 'stuck', '止まらない');
      var edge = function (sel) { return getComputedStyle($(sel)).boxShadow.indexOf('0px 0px 0px 3px') >= 0; };
      need(edge('[data-item="bomb"]') && $('[data-item="bomb"] .add').textContent === '＋3', '届くアイテムに印がない');
      need(!edge('[data-item="hammer"]') && $('[data-item="hammer"] .add').hidden, '届かないアイテムに印がある');
      need(edge('[data-undo]'), 'もどすに印がない');
      need($('[data-stuck]').textContent.indexOf('アイテム') > 0, 'アイテムを勧めていない');
      kit.press('hammer');
      need($('[data-item="hammer"]').getAttribute('aria-pressed') === 'true', '届かないアイテムが押せない');
      Dopa.judge.helps = function () { return []; };
      kit.begin('normal', { stage: 3, movesLeft: 10, items: { hammer: 1, bomb: 1 } });
      kit.solve('n006', 10);
      need($('[data-stuck]').textContent.indexOf('アイテム') < 0, '届くものがないのに、アイテムを勧めている');
    } finally {
      Dopa.judge.helps = real;
    }
  });
})();
