// 残すもの（かけら・記録・音の設定・始めのアイテムの選び・途中の回）を1か所に持つ（docs/api.md 8節「画面とのつなぎ」）。
// 開いているあいだの正は saved.data（メモリの中）で、localStorage はその写し。書けなくても data は進む。
// かけらを足すのは settle だけ。途中の回（data.run）があるときだけ足し、同時に data.run を消すので、同じ回を2度足さない。
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});

  var saved = {
    data: Dopa.save.empty(),
    last: null, // 結果に着いた回の addRun の答え { progress, gained, steps, beats }。結果の画面はこれを描く（描くたびに足さない）
  };

  function write() {
    ui.store.write(Dopa.config.storage.key, Dopa.save.serialize(saved.data));
  }

  // 結果に着いた回 state のかけらを足して、途中の回を消す
  function settle(state) {
    var added = Dopa.progress.addRun(saved.data.progress, state);
    saved.data.progress = added.progress;
    saved.data.run = null;
    return added;
  }

  // 起動のときに読む。読むだけで、書かない（読めなかった保存を、遊ぶ前に消さない）
  saved.load = function () {
    saved.data = Dopa.save.parse(ui.store.read(Dopa.config.storage.key)).data;
    saved.last = null;
    if (saved.data.run && saved.data.run.phase === 'result') saved.data.run = null;
  };

  // 新しい回を始める。残っていた回は「おわる」で閉じて、消した分のかけらを足す。書くのは、新しい回といっしょに1回。
  // 始めのアイテムは、選べる数ちょうどを渡す（足りなければ選べるものの先頭で埋め、多ければ切る）
  saved.begin = function (seed, mode) {
    var data = saved.data;
    var run = data.run;
    if (run) {
      if (run.phase === 'clear') run = Dopa.engine.apply(run, { type: 'next' }).state; // リールの分は、もう入っている
      if (run.phase !== 'result') run = Dopa.engine.apply(run, { type: 'giveUp' }).state;
      settle(run);
    }
    var can = Dopa.progress.startItems(data.progress);
    var items = data.startItems.filter(function (key) { return can.choices.indexOf(key) >= 0; }).slice(0, can.count);
    while (items.length < can.count) items.push(can.choices[0]);
    data.run = Dopa.engine.create({ seed: seed, mode: mode, startItems: items, progress: data.progress });
    saved.last = null;
    write();
    return data.run;
  };

  // 回の状態が変わった（操作1回につき1回。ドパモードの面のやり直しを始めたときも）
  saved.note = function (state) {
    if (state.phase !== 'result') saved.data.run = state;
    else if (saved.data.run) saved.last = settle(state);
    else return;
    write();
  };

  saved.setSound = function (on) {
    saved.data.sound = on;
    write();
  };

  ui.saved = saved;
})();
