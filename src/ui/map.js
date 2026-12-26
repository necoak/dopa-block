// 地図（docs/api.md 11.7節、docs/stage-plan.md 3・7節）。海に浮かぶ島の1本道を、下から上へ進む。
//
// - 描くのは Dopa.progress.map と、そのモードの途中の回だけ。開いているか・次はどこかを、ここで計算しない
// - 済んだ面と、歩いた道には、ブロックの色がつく。まだの所は、白く薄い（先に道があることは見える）
// - 島が増えたら：色は map.css の [data-theme]、小さな絵は下の SCENES と PICS に足す。足さなければ、1つめの島と同じ絵になる
// - 言葉は、ひらがな・カタカナと数字だけ（モードの名前「通常」は、そのまま）
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});
  var kit = ui.kit;
  var el = kit.el;

  // ---- 絵の寸法。島の幅を 360 とした長さで、y は島の下のふちから上へ（画面の幅に合わせて、全部がいっしょに伸び縮みする） ----
  var WIDE = 360;
  var FOOT = 136; // 島の下のふちから、1面めまで（あいだに、島の名前の札）
  var HEAD = 104; // 最後の面から、島の上のふちまで
  // 半分（5面）の道の形。1つめの面が左のはしで、右に「はじめから」のボタンが入る。HALF 進むと、同じ形をくり返す
  var ROAD = [[82, 0], [156, 84], [236, 126], [298, 192], [212, 240]];
  var HALF = 336;
  var COLORS = ['red', 'yellow', 'blue', 'green'];

  // 小さな絵。足もとが (0, 0)
  var PICS = {
    tree: '<ellipse class="p-shade" cx="3" cy="1" rx="17" ry="5"/><path class="p-trunk" d="M-4 1V-14H4V1z"/><circle class="p-leaf" cy="-27" r="17"/><ellipse class="p-shine" cx="-6" cy="-35" rx="6" ry="4" transform="rotate(-28 -6 -35)"/>',
    bush: '<ellipse class="p-shade" cx="2" cy="1" rx="20" ry="4"/><path class="p-leaf" d="M-19 1a9 9 0 0 1 5-15a11 11 0 0 1 20-3a10 10 0 0 1 13 11a5 5 0 0 1-2 7z"/><ellipse class="p-shine" cx="-3" cy="-15" rx="5" ry="2.500"/>',
    flower: '<path class="p-stem" d="M0 0V-9"/><g class="p-petal"><circle cx="0" cy="-17" r="4"/><circle cx="-4.500" cy="-13" r="4"/><circle cx="4.500" cy="-13" r="4"/><circle cx="-2.500" cy="-8.500" r="4"/><circle cx="2.500" cy="-8.500" r="4"/></g><circle class="p-heart" cy="-12.500" r="3"/>',
    pond: '<ellipse class="p-bank" cx="0" cy="0" rx="36" ry="22"/><ellipse class="p-pond" cx="0" cy="2" rx="30" ry="17"/><path class="p-ripple" d="M-16 1q5-5 10 0t10 0M0 10q4-4 8 0t8 0"/>',
  };
  // 島ごとの、絵の置き場所：[絵, x, y, 大きさ]。面・道・札・ボタンに重ならない所
  var SCENES = {
    start: [
      ['pond', 82, 312, 1], ['tree', 42, 258, 1], ['flower', 128, 334, 1], ['flower', 146, 322, 0.8], ['tree', 36, 374, 0.85],
      ['bush', 310, 398, 1], ['flower', 276, 418, 0.9],
      ['tree', 318, 556, 0.8], ['bush', 60, 586, 1], ['flower', 100, 580, 0.9], ['flower', 150, 650, 0.9], ['tree', 282, 737, 1.05], ['tree', 62, 704, 1.05], ['flower', 104, 694, 1], ['bush', 130, 742, 0.9],
    ],
  };

  // ---- 部品 ----
  function word(text, cls) { return el('span', { class: cls, 'data-nowrap': true, text: text }); }
  function svg(cls, box, inside, attrs) {
    var node = el('span', Object.assign({ class: cls, 'aria-hidden': 'true' }, attrs));
    node.innerHTML = '<svg viewBox="' + box + '">' + inside + '</svg>';
    return node;
  }
  function round(n) { return Math.round(n * 10) / 10; }

  function spot(stage) { // 面の場所
    var k = stage - 1;
    var at = ROAD[k % ROAD.length];
    return { x: at[0], y: FOOT + Math.floor(k / ROAD.length) * HALF + at[1] };
  }

  // 点をなめらかにつなぐ（点ごとに、前後の点の向きに合わせる）。区切りごとの線の並びを返す
  function curve(points, closed) {
    var n = points.length;
    var at = function (i) { return points[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))]; };
    var parts = [];
    for (var i = 0; i < (closed ? n : n - 1); i++) {
      var a = at(i - 1);
      var b = at(i);
      var c = at(i + 1);
      var d = at(i + 2);
      parts.push({ from: 'M' + round(b.x) + ' ' + round(b.y), to: 'C' + [b.x + (c.x - a.x) / 6, b.y + (c.y - a.y) / 6, c.x - (d.x - b.x) / 6, c.y - (d.y - b.y) / 6, c.x, c.y].map(round).join(' ') });
    }
    return parts;
  }

  // 島の形：両はしが丸く、横のふちは、半分ごとに入り江ができる
  function coast(tall) {
    var left = [];
    var right = [];
    var END = 74; // 丸くなり始める所まで
    for (var i = 0; i <= 20; i++) {
      var y = 14 + ((tall - 40) * i) / 20;
      var end = Math.max(0, 1 - Math.min(y - 14, tall - 26 - y) / END);
      var bow = (1 - Math.sqrt(1 - end * end)) * 0.62;
      var wave = Math.cos((2 * Math.PI * (y - FOOT)) / HALF);
      var l = 20 - 8 * wave;
      var r = WIDE - 24 - 14 * wave;
      var mid = (l + r) / 2;
      left.unshift({ x: l + (mid - l) * bow, y: tall - y });
      right.push({ x: r + (mid - r) * bow, y: tall - y });
    }
    var line = curve(left.concat(right), true);
    return line[0].from + line.map(function (p) { return p.to; }).join('') + 'z';
  }

  // 島の絵：海の波、砂と草、道、小さな絵
  function land(island, tall) {
    var shape = coast(tall);
    var use = function (cls, more) { return '<path class="' + cls + '" d="' + shape + '"' + (more || '') + '/>'; };
    var points = island.stages.map(function (s) { var p = spot(s.stage); return { x: p.x, y: tall - p.y }; });
    var road = curve(points);
    var line = function (list) { return list.map(function (p) { return p.from + p.to; }).join(''); };
    var all = road.length ? line(road) : '';
    var walked = line(road.filter(function (p, i) { return island.stages[i].cleared; }));
    var pics = (SCENES[island.key] || SCENES.start).filter(function (p) { return p[2] < tall - 40; }).sort(function (a, b) { return b[2] - a[2]; }).map(function (p) {
      return '<g transform="translate(' + p[1] + ' ' + (tall - p[2]) + ') scale(' + p[3] + ')">' + PICS[p[0]] + '</g>';
    }).join('');
    return svg('m-land', '0 0 ' + WIDE + ' ' + tall,
      use('l-foam', ' transform="translate(0 12)"') + use('l-side', ' transform="translate(0 12)"') + use('l-sand') + use('l-grass') +
      '<path class="r-edge" d="' + all + '"/><path class="r-road" d="' + all + '"/><path class="r-walked" d="' + walked + '"/><path class="r-dots" d="' + all + '"/>' + pics,
      { 'data-allow-overflow': true });
  }

  // ★3つ（取った数だけ光る）
  function stars(count) {
    return svg('m-stars', '0 0 66 26', [0, 1, 2].map(function (i) {
      return '<path class="' + (i < count ? 'on' : 'off') + '" transform="translate(' + i * 21 + ' ' + (i === 1 ? 3 : 0) + ')" d="' + kit.star + '"/>';
    }).join(''));
  }

  function place(node, x, y, tall) {
    node.style.left = round((x / WIDE) * 100) + '%';
    node.style.top = round(((tall - y) / tall) * 1000) / 10 + '%';
    return node;
  }

  // 面1つ。押せるのは、ドパモードの着いた面だけ
  function stageNode(s, o) {
    var tap = o.mode === 'dopa' && s.open;
    var at = spot(s.stage);
    return place(el(tap ? 'button' : 'div', {
      type: tap ? 'button' : null,
      class: 'm-node',
      'data-stage': s.stage,
      'data-stars': s.crown ? s.stars + 1 : s.stars, // 保存の値（かんむりは、★3つの次）
      'data-open': s.open,
      'data-cleared': s.cleared,
      'data-now': o.now === s.stage,
      'data-color': COLORS[(s.stage - 1) % COLORS.length],
      'aria-label': s.stage + 'めんめ',
      onclick: tap ? function () { o.start(s.stage); } : null,
    }, [
      s.save ? svg('m-save', '0 0 30 46', '<path class="f-pole" d="M27 3V44"/><path class="f-cloth" d="M26 4 2 14 26 24z"/>', { 'data-save': true, 'data-saved': s.open }) : null,
      el('span', { class: 'm-ball' }, [
        el('b', { text: String(s.stage) }),
        s.crown ? ui.finale.crown() : null,
        s.cleared ? stars(s.stars) : null,
      ]),
    ]), at.x, at.y, o.tall);
  }

  // 島の中のボタン（「はじめから」など）。途中の回が残っていれば、それが終わるので2回押し。
  // 1回めで言葉が変わり、ほかを触るか少したつと戻る
  function startButton(name, attrs, sure, go) {
    var timer = 0;
    var label = word(name);
    var node = el('button', Object.assign({ type: 'button', class: 'm-start', 'data-confirm': sure, onclick: function () {
      if (!sure || timer) {
        node.calm();
        go();
        return;
      }
      timer = setTimeout(node.calm, ui.timing().confirm);
      draw();
      ui.sound.play('pick');
    } }, attrs), [label]);
    var draw = function () {
      node.classList.toggle('sure', Boolean(timer));
      label.textContent = timer ? 'もう1どで はじまる' : name;
    };
    node.calm = function () {
      clearTimeout(timer);
      timer = 0;
      draw();
    };
    return node;
  }

  function islandNode(island, o) {
    var last = spot(island.stages.length);
    var tall = last.y + HEAD;
    var kids = [land(island, tall)];
    var beside = function (stage, node) { kids.push(place(node, 126, spot(stage).y, tall)); };
    var go = function (stage) { return function () { o.start({ island: island.island, stage: stage }); }; };
    kids.push(place(svg('m-flag', '0 0 76 96', '<ellipse class="f-hill" cx="22" cy="88" rx="22" ry="7"/><path class="f-pole" d="M22 8V88"/><path class="f-cloth" d="M24 12q13-8 25 0t24 0v34q-12 8-24 0t-25 0z"/><path class="f-star" transform="translate(33.500 15) scale(1.200)" d="' + kit.star + '"/><circle class="f-top" cx="22" cy="7" r="5"/>', { 'data-flag': true }), 277, FOOT + 34, tall)); // 名前の札の近く。始めたときも、ぜんぶ済んで1面めにいるときも見える
    island.stages.forEach(function (s) {
      kids.push(stageNode(s, { mode: o.mode, now: o.now.island === island.island ? o.now.stage : null, tall: tall, start: function (stage) { go(stage)(); } }));
    });
    if (o.mode === 'normal' && island.open) {
      beside(1, startButton('はじめから', { 'data-start': island.island }, Boolean(o.run), go(1)));
      island.stages.forEach(function (s) {
        if (s.save && s.open) beside(s.stage, startButton('セーブポイントから', { 'data-start-save': island.island }, Boolean(o.run), go(s.stage)));
      });
    }
    kids.push(place(el('div', { class: 'm-sign' }, [
      el('h2', { 'data-nowrap': true, text: island.label }),
      island.score ? el('p', { 'data-nowrap': true, 'data-island-score': island.score }, ['スコア ', el('b', { text: kit.number(island.score) })]) : null,
    ]), WIDE / 2, 58, tall));
    var node = el('section', {
      class: 'm-island',
      'data-island': island.island,
      'data-theme': island.key,
      'data-open': island.open,
      'data-cleared': island.cleared,
      'data-gold': island.gold,
    }, kids);
    node.style.aspectRatio = WIDE + ' / ' + tall;
    return node;
  }

  // できている最後の島の先：かすんだ島の影と、雲
  function more() {
    return el('div', { class: 'm-more', 'data-more': true }, [
      svg('m-mist', '0 0 360 130', '<path class="x-road" d="M212 130Q200 112 184 100"/><path class="x-land" d="M84 96q-8-44 40-52q18-30 58-26q44-8 62 26q46 8 36 52z"/>' +
        '<path class="x-cloud" d="M36 126a17 17 0 0 1 4-33a24 24 0 0 1 42-9a28 28 0 0 1 48-3a26 26 0 0 1 44 3a28 28 0 0 1 48-2a26 26 0 0 1 44 4a23 23 0 0 1 40 9a16 16 0 0 1 14 31z"/>', { 'data-allow-overflow': true }),
      el('p', { 'data-nowrap': true, text: 'つづきの しまは つくっているよ' }),
    ]);
  }

  // いちばん下の主ボタン
  function mainButton(name, stage, attrs, go) {
    return el('button', Object.assign({ type: 'button', class: 'mode primary', 'data-primary': true, onclick: go }, attrs), [word(name), word(stage + 'めんめ', 'mode-note')]);
  }

  // o：{ mode, run: そのモードの途中の回か null, resume(run), start({ island, stage }), back() }
  function render(root, o) {
    var map = Dopa.progress.map(ui.saved.data.progress, o.mode);
    var run = o.run ? Dopa.engine.view(o.run) : null;
    var now = run ? { island: run.island, stage: run.stage } : map.now;
    var spec = map.islands[now.island - 1].stages[now.stage - 1];
    var share = { mode: o.mode, run: o.run, now: now, start: o.start };
    var sea = el('div', { class: 'scroll m-sea', 'data-allow-scroll': true, 'data-sea': true }, [more()].concat(map.islands.map(function (i) { return islandNode(i, share); }).reverse()));
    var screen = el('div', { class: 'screen map' + (o.still ? ' still' : ''), 'data-map': o.mode }, [
      el('div', { class: 'm-head' }, [
        el('button', { type: 'button', 'data-go': 'title', onclick: o.back }, [word('タイトルへ')]),
        el('h1', { 'data-nowrap': true, text: Dopa.config.runs[o.mode].label }),
      ]),
      sea,
      el('div', { class: 'm-foot' }, [
        run
          ? mainButton('つづきから', now.stage, { 'data-resume': o.mode }, function () { o.resume(o.run); })
          : mainButton(spec.save ? 'セーブポイントから' : 'はじめる', now.stage, null, function () { o.start(now); }),
      ]),
    ]);
    screen.addEventListener('pointerdown', function (e) {
      screen.querySelectorAll('[data-confirm]').forEach(function (b) { if (!b.contains(e.target)) b.calm(); });
    }, true);
    root.appendChild(screen);
    // いまいる面を、見える所のまん中あたりに
    var node = sea.querySelector('[data-now]').getBoundingClientRect();
    var box = sea.getBoundingClientRect();
    sea.scrollTop += node.top + node.height / 2 - box.top - box.height * 0.5;
  }

  ui.map = { render: render };
})();
