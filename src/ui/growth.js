// 結果の、模型の伸び（企画書7節「かけらと模型」。docs/api.md 8・9節）。
//
// - 描くのは、結果に着いたときの Dopa.ui.saved.last（addRun の答え）と Dopa.progress.view だけ。足し算をし直さない
// - かけらが模型へ飛び、steps の順に、部品と棒が伸びる。できあがったら祝って、ごほうびを見せ、余りが次の模型に入る
// - 伸びているあいだも、ボタンは押せる。離れるとき（stop）は、予約を全部やめる。数は、もう保存してある
// - 言葉はどちらのモードでも、ひらがな・カタカナと数字だけ
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});
  var kit = ui.kit;
  var el = kit.el;

  var jobs = [];
  function at(ms, fn) { jobs.push(setTimeout(fn, ms)); }

  function word(text, cls) { return el('span', { class: cls, 'data-nowrap': true, text: text }); }

  // ---- 部品 ----
  // 次までの残りと棒。set(have) で進む。from：この回の前まで（ここから先が、この回の分として光る）
  function gauge(m, from) {
    var left = el('b');
    // 名前も数も長い模型は、字を小さくして1行に入れる（途中で数の桁が減っても、大きさは変えない）
    var line = el('p', { class: 'grow-next' + (m.label.length + kit.number(m.need).length > 9 ? ' long' : ''), 'data-nowrap': true }, [m.label + 'まで あと ', left, ' こ']);
    var old = el('span', { class: 'bar-old' });
    var gain = el('span', { class: 'bar-new' });
    var bar = el('div', { class: 'bar', 'aria-hidden': 'true' }, [old, gain]);
    var share = function (n) { return (100 * n) / m.need + '%'; };
    old.style.width = share(from);
    return {
      line: line,
      bar: bar,
      set: function (have) {
        left.textContent = kit.number(m.need - have);
        if (have < m.need) line.setAttribute('data-next', m.need - have);
        else line.removeAttribute('data-next');
        gain.style.left = share(from);
        gain.style.width = share(have - from);
        gain.hidden = have <= from;
      },
    };
  }

  // 模型ができると、通常の始めのアイテムがどう変わるか（できるものがなければ null）。中身は Dopa.config.models の unlock
  function gift(key, mode) {
    var got = Dopa.config.models.filter(function (m) { return m.key === key; })[0].unlock;
    if (!got) return null;
    var item = got.choice && Dopa.config.items.filter(function (i) { return i.key === got.choice; })[0];
    return el('p', { class: 'grow-gift', 'data-unlock': got.choice || got.count }, [
      item ? kit.icon(item.key) : el('b', { text: '×' + got.count }),
      el('span', {}, [word(mode === 'normal' ? 'つぎは ' : 'つうじょうは '), word(item ? item.labelKana + 'を ' : 'アイテム' + got.count + 'つ '), word('もって はじまる！')]),
    ]);
  }

  // ---- 場面 ----
  // いま作っている模型が主役。gained：この回のかけら（次の回でできそうなら、そう言う）
  function making(m, from, gained) {
    var pic = ui.models.draw(m);
    var g = gauge(m, from);
    return {
      node: el('div', { class: 'grow making' }, [
        el('div', { class: 'grow-pic' }, [pic]),
        el('div', { class: 'grow-text' }, [m.need - m.have <= gained ? word('もうすこしで できそう！', 'grow-near') : null, g.line, g.bar]),
      ]),
      set: function (have, pop) {
        g.set(have);
        return ui.models.set(pic, have, pop);
      },
    };
  }

  // できあがりが主役。made：この回でできた模型（順に）。next：次に作る模型（なければ null）、have：いまのかけら
  function finished(made, next, shards, mode) {
    var hero = made[made.length - 1];
    var pic = next && ui.models.draw(Object.assign({}, next, { have: 0 }));
    var g = next && gauge(next, 0);
    return {
      node: el('div', { class: 'grow finished' }, [
        el('div', { class: 'grow-pic' }, [ui.models.draw(Object.assign({}, hero, { have: hero.need }))]),
        el('div', { class: 'grow-text' }, [el('p', { class: 'grow-made' }, [word(made.map(function (m) { return m.label; }).join('・') + ' '), word('かんせい！')])]
          .concat(made.map(function (m) { return gift(m.key, mode); }))),
        next ? el('div', { class: 'grow-rest' }, [pic, el('div', {}, [g.line, g.bar])]) : el('p', { class: 'grow-rest grow-total' }, total(shards)),
      ]),
      set: function (have, pop) {
        g.set(have);
        return ui.models.set(pic, have, pop);
      },
    };
  }
  function total(shards) { return [word('もけい ぜんぶ できた！ '), el('span', { 'data-nowrap': true }, ['かけら ', el('b', { 'data-shards': shards, text: kit.number(shards) }), ' こ'])]; }

  // 前からぜんぶできている
  function all(v) {
    return { node: el('div', { class: 'grow all' }, [el('div', { class: 'grow-row' }, v.models.map(ui.models.draw)), el('p', { class: 'grow-total' }, total(v.shards))]) };
  }

  // ---- 伸び ----
  // last：saved.last（なければ、いまの保存のまま）。o：{ mode, still, from: かけらの数の置き場所, app }
  // node を返す。o.still でなく、動きを減らす設定でもなければ、start() で伸びる
  function make(last, o) {
    var v = Dopa.progress.view(last ? last.progress : ui.saved.data.progress);
    var gained = last ? last.gained : 0;
    var steps = last ? last.steps : [];
    var of = function (key) { return v.models.filter(function (m) { return m.key === key; })[0]; };
    var made = steps.filter(function (s) { return s.done; });
    var rest = steps.filter(function (s) { return !s.done; })[0];
    var now = v.current && of(v.current);
    var root = el('div', { class: 'growth' });
    var put = function (scene) {
      root.textContent = '';
      root.appendChild(scene.node);
      return scene;
    };
    // できあがった模型が n 個までの場面。いちばん新しいものが主役で、下に次の模型
    var party = function (n) {
      var next = v.models[v.models.indexOf(of(made[n - 1].model)) + 1] || null;
      var scene = put(finished(made.slice(0, n).map(function (s) { return of(s.model); }), next, v.shards, o.mode));
      if (next) scene.set(0);
      return scene;
    };
    var end = function () { // 伸び終わった形
      root.removeAttribute('data-growing');
      if (made.length) {
        var scene = party(made.length);
        if (now) scene.set(now.have);
      } else if (now) put(making(now, rest ? rest.from : now.have, gained)).set(now.have);
      else put(all(v));
    };

    var T = ui.timing().grow;
    var start = function () {
      if (o.still || !T || !gained) return;
      var length = T.wait + T.fly + made.length * (T.fill + T.done) + (rest ? (made.length ? T.rest : T.fill) : 0);
      var k = Math.min(1, T.most / length);
      var time = (T.wait + T.fly) * k;
      var step = 0;
      root.style.minHeight = root.offsetHeight + 'px'; // 伸び終わった形の高さを先に取っておく（途中で、上のスコアが動かないように）
      root.setAttribute('data-growing', '');
      at(T.wait * k, function () { shower(o.from, root, T.fly * k); });
      // scene の数を from から to へ、ms かけて進める
      var pour = function (scene, from, to, ms) {
        var count = Math.max(4, Math.round(ms / T.tick));
        var go = function (i) {
          if (scene.set(Math.round(from + ((to - from) * i) / count), true)) ui.sound.play('slide', { step: ++step });
          if (i < count) at(ms / count, function () { go(i + 1); });
        };
        hop(scene.node.querySelector('.grow-pic, .grow-rest'));
        ui.sound.play('land');
        go(1);
      };
      var scene;
      if (steps.length) {
        scene = put(making(of(steps[0].model), steps[0].from, gained));
        scene.set(steps[0].from);
      }
      made.forEach(function (s, i) {
        at(time, function () {
          if (i) {
            scene = put(making(of(s.model), s.from, gained));
            scene.set(s.from);
          }
          pour(scene, s.from, s.to, T.fill * k * 0.92);
        });
        time += T.fill * k;
        at(time, function () {
          scene = party(i + 1);
          cheer(scene.node, o.app);
        });
        time += T.done * k;
      });
      if (rest) {
        var ms = (made.length ? T.rest : T.fill) * k;
        at(time, function () { pour(scene, rest.from, rest.to, ms * 0.92); });
        time += ms;
      }
      at(time, end);
    };
    end();
    return { node: root, start: start };
  }

  // ---- 祝い ----
  function middle(node, app) {
    var a = app.getBoundingClientRect();
    var r = node.getBoundingClientRect();
    return { x: r.left - a.left + r.width / 2, y: r.top - a.top + r.height / 2 };
  }
  function hop(node) {
    node.animate([{ transform: 'none' }, { transform: 'scale(1.08,.94)', offset: 0.3 }, { transform: 'translateY(-5px) scale(.98,1.04)', offset: 0.6 }, { transform: 'none' }], { duration: 300, easing: 'ease-out' });
  }
  // できあがり：いちばん上の評価と同じ、画面いっぱいの花火と虹
  function cheer(node, app) {
    var spot = middle(node.querySelector('.grow-pic'), app);
    var card = middle(node, app);
    var high = app.clientWidth * 0.55;
    ui.party.enter({ host: app, at: at, still: false });
    ui.party.grade('best', ['かんせい！'], { spot: spot, box: { x: 0, y: card.y - high / 2, w: app.clientWidth, h: high }, card: card });
    ui.sound.play('hit', { big: true });
    hop(node);
  }
  // かけらが、数の所から模型へ飛ぶ
  function shower(from, root, ms) {
    var target = root.querySelector('.grow-pic');
    if (!target) target = root;
    if (!from) return;
    var a = middle(from, root);
    var b = middle(target, root);
    var bits = el('div', { class: 'grow-bits', 'data-allow-overflow': '', 'aria-hidden': 'true' });
    root.appendChild(bits);
    ['red', 'yellow', 'blue', 'green', 'red', 'yellow', 'blue', 'green'].forEach(function (color, i) {
      var bit = el('span', { class: 'grow-bit', 'data-color': color });
      var x = a.x + ((i % 4) - 1.5) * 16;
      bits.appendChild(bit);
      bit.animate([
        { transform: 'translate(' + x + 'px,' + a.y + 'px) scale(.4)', opacity: 0 },
        { transform: 'translate(' + (x + ((i % 4) - 1.5) * 10) + 'px,' + (a.y - 14) + 'px) scale(1.2)', opacity: 1, offset: 0.3 },
        { transform: 'translate(' + b.x + 'px,' + b.y + 'px) scale(.7) rotate(160deg)', opacity: 1 },
      ], { duration: ms * 0.72, delay: (i * ms * 0.28) / 8, fill: 'both', easing: 'ease-in' });
    });
    at(ms, function () { if (bits.parentNode) bits.parentNode.removeChild(bits); });
  }

  ui.growth = {
    make: make,
    gauge: gauge, // 残りの文・棒・かけらの合計は、タイトルと図鑑（album.js）でも使う
    total: total,
    // 画面を離れるとき
    stop: function () {
      jobs.forEach(clearTimeout);
      jobs = [];
    },
  };
})();
