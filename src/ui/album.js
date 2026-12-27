// 積み上げたものを見せる所：図鑑（album）と、タイトルの作りかけの模型・始めのアイテム選び（企画書7・9節。docs/api.md 8・9節）。
//
// - 描くのは Dopa.progress.view・startItems と ui.saved だけ。かけらを足したり、できたかどうかを決めたりしない
// - 言葉はどちらのモードの人も見るので、ひらがな・カタカナと数字だけ（モードのボタンの名前「通常」は、そのまま指す）
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});
  var kit = ui.kit;
  var el = kit.el;

  function word(text, cls) { return el('span', { class: cls, 'data-nowrap': true, text: text }); }
  function itemOf(key) { return Dopa.config.items.filter(function (i) { return i.key === key; })[0]; }

  // ---- タイトル ----
  // 作りかけの模型と、次までの残り。押すと図鑑へ。news：まだ祝っていない、できあがった模型（ui.saved.news）
  function card(go) {
    var v = Dopa.progress.view(ui.saved.data.progress);
    var now = v.models.filter(function (m) { return m.key === v.current; })[0];
    var made = v.models.filter(function (m) { return ui.saved.news.indexOf(m.key) >= 0; });
    var tag = el('span', { class: 'card-tag', 'data-nowrap': true, text: 'ずかん' });
    var pic;
    var lines;
    if (made.length) {
      pic = [ui.models.draw(made[made.length - 1])];
      lines = [
        el('span', { class: 'card-made' }, made.map(function (m, i) { return word((i ? '・' : '') + m.label); }).concat(word('できたよ！', 'card-new'))),
        el('span', { class: 'card-row' }, [word('みてみよう！', 'card-say'), tag]),
      ];
    } else if (now) {
      var g = ui.growth.gauge(now, now.have);
      g.set(now.have);
      pic = [ui.models.draw(now)];
      lines = [v.shards ? null : word('けすと もけいが できるよ', 'card-say'), g.line, el('span', { class: 'card-row' }, [g.bar, tag])];
    } else {
      pic = v.models.map(ui.models.draw);
      lines = [el('span', { class: 'card-row' }, [el('span', { class: 'grow-total' }, ui.growth.total(v.shards)), tag])];
    }
    // 書けない端末では、閉じると消える。じっさいに書けなかったときだけ言う
    if (v.shards && ui.saved.unsaved) lines.push(word('ここでは とじると きえるよ', 'card-lost'));
    return el('button', { type: 'button', class: 'album-card' + (now || made.length ? '' : ' full') + (made.length ? ' made' : ''), 'data-go': 'album', 'data-new': made.length > 0, onclick: go }, [
      el('span', { class: 'card-pic' }, pic),
      el('span', { class: 'card-text' }, lines),
    ]);
  }

  // 通常の始めに持つアイテム。押すたびに、選べるものの次へ。選べるものが1つだけなら作らない
  function picker() {
    var can = Dopa.progress.startItems(ui.saved.data.progress);
    if (can.choices.length < 2) return null;
    var slot = function (at) {
      var node = el('button', { type: 'button', class: 'slot', onclick: function () {
        ui.saved.pick(at);
        draw();
        ui.sound.play('pick');
      } });
      var draw = function () {
        var item = itemOf(ui.saved.picks()[at]);
        node.textContent = '';
        node.setAttribute('data-start-item', item.key);
        [kit.icon(item.key), word(item.labelKana), kit.icon('again')].forEach(function (n) { node.appendChild(n); });
      };
      draw();
      return node;
    };
    var slots = [];
    for (var i = 0; i < can.count; i++) slots.push(slot(i));
    return el('div', { class: 'picker' }, [el('p', {}, [word(Dopa.config.runs.normal.label + 'に'), word('もっていく')])].concat(slots));
  }

  // ---- 図鑑 ----
  // できると、もらえるもの（なければ null）
  function gift(key) {
    var got = Dopa.config.models.filter(function (m) { return m.key === key; })[0].unlock;
    if (!got) return null;
    var item = got.choice && itemOf(got.choice);
    return el('p', { class: 'toy-gift', 'data-unlock': got.choice || got.count }, [
      item ? kit.icon(item.key) : el('b', { text: '×' + got.count }),
      el('span', {}, item ? [word(item.labelKana + 'を'), word('えらべる')] : [word('アイテムを'), word(got.count + 'つ もてる')]),
    ]);
  }

  // 模型1つ。できた・つくっているところ・まだ、で見た目を変える
  function toy(m, state) {
    var g = state === 'now' && ui.growth.gauge(m, m.have);
    if (g) g.set(m.have);
    var fresh = ui.saved.news.indexOf(m.key) >= 0;
    var left = el('p', { class: 'toy-left', 'data-nowrap': true, 'data-next': g ? m.need - m.have : null }, g ? ['あと ', el('b', { text: kit.number(m.need - m.have) }), ' こ'] : [kit.number(m.need) + ' こ']);
    var prize = gift(m.key);
    return el('li', { class: 'toy ' + state + (prize ? '' : ' plain'), 'data-state': state, 'data-new': fresh }, [
      el('div', { class: 'toy-pic' }, [ui.models.draw(m)]),
      el('p', { class: 'toy-name', 'data-nowrap': true, text: m.label }),
      state === 'done' ? el('p', { class: 'toy-done', 'data-nowrap': true, text: fresh ? 'できたよ！' : 'できた！' }) : left,
      g ? g.bar : null,
      prize,
    ]);
  }

  // 記録の1行。0なら「まだ」
  function record(name, label, value, unit) {
    return el('div', { class: 'record', 'data-record': name }, [
      el('dt', { 'data-nowrap': true, text: label }),
      el('dd', { 'data-nowrap': true, class: value ? null : 'none' }, value ? [el('b', { text: typeof value === 'string' ? value : kit.number(value) }), unit] : ['まだ']),
    ]);
  }

  // いちばん先の面（記録は通しの番号）→「ステージ 1・6めんめ」
  function placeOf(n) {
    var island = 0;
    var list = Dopa.config.islands;
    while (island < list.length - 1 && n > list[island].normal.length) n -= list[island++].normal.length;
    return list[island].label + '・' + n + 'めんめ';
  }

  function render(root, back) {
    var v = Dopa.progress.view(ui.saved.data.progress);
    var r = v.records;
    // 模型の並びは、入り切らなければ、中だけが縦に動く（.scroll。1画面の検査では、箱そのものだけを見る）
    var list = el('ol', { class: 'scroll toys' }, v.models.map(function (m) { return toy(m, m.done ? 'done' : m.key === v.current ? 'now' : 'far'); }));
    root.appendChild(el('div', { class: 'screen album' }, [
      el('h1', { 'data-nowrap': true, text: 'もけい ずかん' }),
      list,
      el('div', { class: 'records' }, [
        el('h2', { 'data-nowrap': true, text: 'つうじょうの きろく' }),
        el('dl', {}, [
          record('clears', 'クリア', r.clears, ' かい'),
          record('bestStreak', 'れんぞく', r.bestStreak, ' こ'),
        ]),
        el('dl', { class: 'long' }, [
          record('bestStage', 'いちばん さき', r.bestStage ? placeOf(r.bestStage) : 0, ''),
          record('normal', 'スコア', v.scores.normal, ''),
        ]),
        el('dl', { class: 'wide' }, [
          record('dopa', 'ドパモードの スコア', v.scores.dopa, ''),
          record('shards', 'あつめた かけら', v.shards, ' こ'),
        ]),
      ]),
      el('div', { class: 'actions' }, [
        el('button', { type: 'button', class: 'primary', 'data-primary': true, 'data-go': 'title', onclick: back }, [word('もどる')]),
      ]),
    ]));
    // いま作っている模型（ぜんぶできたなら、できたばかりの模型）が、下まで見える所から始める。始めから見えていれば動かない
    var fresh = list.querySelectorAll('[data-new]');
    var see = list.querySelector('[data-state="now"]') || fresh[fresh.length - 1];
    if (see) list.scrollTop = Math.ceil(see.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom);
    ui.saved.news = []; // 見た
  }

  ui.album = { render: render, card: card, picker: picker };
})();
