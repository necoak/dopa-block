'use strict';
// 積み上がり：かけらと模型、記録（docs/api.md 8節、企画書7節「かけらと模型」「保存」）。Dopa.progress。
//
// progress = { shards, records: { clears, bestStage, bestStreak, bestScore: { normal, dopa } } }。shards はこれまでのかけらの合計。
// 記録は通常だけ。bestScore だけは、モードごとに残す。
// どの模型がどこまでできたかは、いつも shards から計算する（別に覚えない）。
// 純粋な関数：渡された progress を書き換えない。保存の文字列は save.js、読み書きは画面。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const shardsOf = (progress) => (progress ? progress.shards : 0);

  // かけらの合計が shards のときの模型。余りは次の模型に入る
  function modelsAt(shards) {
    let rest = shards;
    return Dopa.config.models.map(({ key, label, need }) => {
      const have = Math.min(rest, need);
      rest -= have;
      return { key, label, need, have, done: have === need };
    });
  }

  const copyRecords = (records) => Object.assign({}, records, { bestScore: Object.assign({}, records.bestScore) });

  // 結果に着いた回を足す。{ progress, gained, steps, beats }。steps は、模型の伸びを作る順に並べたもの。
  // beats は、前の記録を超えたものの名前（はじめての記録、つまり前が0のものは入れない）。
  // 1つの回につき1回だけ呼ぶ（2度足さない守りは画面。docs/api.md 8節）。まだ結果でない回は、足さない
  function addRun(progress, state) {
    const { result, mode } = Dopa.engine.view(state);
    if (!result) return { progress, gained: 0, steps: [], beats: [] };
    const shards = progress.shards + result.shards;
    const records = copyRecords(progress.records);
    const beats = [];
    const keep = (box, key, value, name) => {
      if (value <= box[key]) return;
      if (box[key] > 0) beats.push(name);
      box[key] = value;
    };
    if (mode === 'normal') {
      if (result.cleared) records.clears += 1;
      keep(records, 'bestStage', result.stage, 'bestStage');
      keep(records, 'bestStreak', result.bestStreak, 'bestStreak');
    }
    keep(records.bestScore, mode, result.score, 'bestScore');
    const before = modelsAt(progress.shards);
    const steps = modelsAt(shards)
      .map(({ key, need, have, done }, i) => ({ model: key, from: before[i].have, to: have, need, done }))
      .filter((s) => s.to > s.from);
    return { progress: { shards, records }, gained: result.shards, steps, beats };
  }

  // 図鑑とタイトルが読む形。current は、いま作っている模型の key（全部できていれば null）
  function view(progress) {
    const models = modelsAt(progress.shards);
    const now = models.find((m) => !m.done);
    return { shards: progress.shards, models, current: now ? now.key : null, records: copyRecords(progress.records) };
  }

  // 通常の始めに選べるアイテム。{ count, choices }。choices の中から count 個（同じものを2つでもよい）
  function startItems(progress) {
    const { runs, items, models } = Dopa.config;
    const start = runs.normal.startItems;
    const done = modelsAt(shardsOf(progress)).filter((m) => m.done);
    const unlocks = done.map((m) => Dopa.util.find(models, m.key).unlock).filter(Boolean);
    return {
      count: Math.max(start.length, ...unlocks.map((u) => u.count || 0)),
      choices: items.map((i) => i.key).filter((key) => start.includes(key) || unlocks.some((u) => u.choice === key)),
    };
  }

  Dopa.progress = { addRun, view, startItems };
})(typeof globalThis !== 'undefined' ? globalThis : this);
