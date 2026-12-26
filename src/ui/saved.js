// 残すもの（かけら・記録・★とスコア・音の設定・始めのアイテムの選び・途中の回）を1か所に持つ（docs/api.md 8節「画面とのつなぎ」・11.6節）。
// 開いているあいだの正は saved.data（メモリの中）で、localStorage はその写し。書けなくても data は進む。
// 途中の回はモードごとに1つ（data.runs）。data.run は前の形で、いつも null。
// かけらを足すのは settle だけ。そのモードの途中の回があるときだけ足し、同時に消すので、同じ回を2度足さない。
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});

  var saved = {
    data: Dopa.save.empty(),
    unsaved: false, // さいごに書こうとして、書けなかった（保存できない端末。閉じると消える）
    news: [], // 新しく始めて閉じた回のかけらでできた模型の key。結果を通らず祝っていないので、タイトルと図鑑が「できたよ」と見せる（H-024。保存はしない）
    newsSeen: false, // タイトルで見せた。次に始めたら消す
    last: null, // 結果に着いた回の addRun の答え { progress, gained, steps, beats }。結果の画面はこれを描く（描くたびに足さない）
  };

  function write() {
    saved.unsaved = !ui.store.write(Dopa.config.storage.key, Dopa.save.serialize(saved.data));
  }

  // 始めのアイテムの選びを、選べる数（can.count）ちょうどにそろえる。足りなければ選べるものの先頭で埋め、多ければ切る
  function picks(can) {
    var items = saved.data.startItems.filter(function (key) { return can.choices.indexOf(key) >= 0; }).slice(0, can.count);
    while (items.length < can.count) items.push(can.choices[0]);
    return items;
  }
  saved.picks = function () { return picks(Dopa.progress.startItems(saved.data.progress)); };

  // 模型ができて、選べるものが増えたら、次の通常の回はそれを持って始まる。数が増えたら、いまのものをもう1つ（D-038(3)）
  function renew(before, after) {
    var fresh = after.choices.filter(function (key) { return before.choices.indexOf(key) < 0; });
    if (!fresh.length && after.count === before.count) return;
    var items = picks(before);
    if (fresh.length) items[0] = fresh[fresh.length - 1];
    while (items.length < after.count) items.push(items[0]);
    saved.data.startItems = items;
  }

  // 結果に着いた回 state のかけらを足して、途中の回を消す
  function settle(state) {
    var added = Dopa.progress.addRun(saved.data.progress, state);
    renew(Dopa.progress.startItems(saved.data.progress), Dopa.progress.startItems(added.progress));
    saved.data.progress = added.progress;
    saved.data.runs[state.mode] = null;
    return added;
  }

  // 起動のときに読む。読むだけで、書かない（読めなかった保存を、遊ぶ前に消さない）
  saved.load = function () {
    saved.data = Dopa.save.parse(ui.store.read(Dopa.config.storage.key)).data;
    saved.last = null;
    saved.unsaved = false;
    saved.news = [];
    var runs = saved.data.runs;
    Object.keys(runs).forEach(function (mode) { if (runs[mode] && runs[mode].phase === 'result') runs[mode] = null; });
    saved.data.run = null;
  };

  // タイトルの「つづきから」の回：最後に遊んだモードのもの。なければ、もう1つのモードのもの。どちらもなければ null
  saved.latest = function () {
    var runs = saved.data.runs;
    return runs[saved.data.mode] || runs.normal || runs.dopa;
  };

  // 新しい回を、at = { island, stage } の面から始める。省くと、地図の次に遊ぶところ（Dopa.progress.map の now）。
  // 同じモードの残っていた回は「おわる」で閉じて、消した分のかけらを足す（もう1つのモードの回には触らない）。書くのは、新しい回といっしょに1回。
  saved.begin = function (seed, mode, at) {
    var data = saved.data;
    var run = data.runs[mode];
    var from = at || Dopa.progress.map(data.progress, mode).now;
    if (saved.newsSeen) saved.news = [];
    saved.newsSeen = false;
    if (run) {
      if (run.phase === 'clear') run = Dopa.engine.apply(run, { type: 'next' }).state; // 評価の分は、もう入っている
      if (run.phase !== 'result') run = Dopa.engine.apply(run, { type: 'giveUp' }).state;
      settle(run).steps.forEach(function (s) { if (s.done) saved.news.push(s.model); });
    }
    data.mode = mode;
    data.runs[mode] = Dopa.engine.create({ seed: seed, mode: mode, island: from.island, stage: from.stage, startItems: saved.picks(), progress: data.progress });
    saved.last = null;
    write();
    return data.runs[mode];
  };

  // 回の状態が変わった（操作1回につき1回。ドパモードの面のやり直しを始めたときも）。
  // 面を消し切ったら、★とスコアを、その回といっしょに1回で書く（あとで失敗しても、ここで閉じても残る）
  saved.note = function (state) {
    var data = saved.data;
    data.mode = state.mode;
    if (state.phase === 'clear') data.progress = Dopa.progress.addStars(data.progress, state).progress;
    if (state.phase !== 'result') data.runs[state.mode] = state;
    else if (data.runs[state.mode]) saved.last = settle(state);
    else return;
    write();
  };

  // 見本の結果：かけらが shards 個、記録が records のところへ、終わった回 state が着いた形
  saved.arrive = function (state, shards, records) {
    var old = saved.data.progress;
    saved.data.progress = Object.assign({}, old, { shards: shards, records: Object.assign({}, old.records, records) });
    saved.data.runs[state.mode] = state;
    saved.note(state);
  };

  // 始めのアイテムの at 番めの枠を、選べるものの次に変える。効くのは、次に始める通常の回から
  saved.pick = function (at) {
    var can = Dopa.progress.startItems(saved.data.progress);
    var items = picks(can);
    items[at] = can.choices[(can.choices.indexOf(items[at]) + 1) % can.choices.length];
    saved.data.startItems = items;
    write();
  };

  saved.setSound = function (on) {
    saved.data.sound = on;
    write();
  };

  ui.saved = saved;
})();
