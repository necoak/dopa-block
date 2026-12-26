'use strict';
// 積み上がり：かけらと模型、記録、★と地図（docs/api.md 8節・11.5節、企画書7節「かけらと模型」「保存」）。Dopa.progress。
//
// progress = { shards, records: { clears, bestStage, bestStreak, bestScore: { normal, dopa } }, stars: { normal, dopa } }。
// shards はこれまでのかけらの合計。記録は通常だけ。bestScore だけは、モードごとに残す。
// stars は、島の順に、面ごとのいちばんよかった★ [[2, 3, 0, …], …]。0 まだ、1〜3 ★の数、4 ★3つとかんむり。
// 模型のでき具合は shards から、開いた島・着いた面・金の旗は stars から、いつも計算する（別に覚えない）。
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

  // その島より前の島の、面の数の合計（最高の面は、島をまたいだ通しの番号で残す）。前の形の回（島の番号がない）は0
  const stagesBefore = (mode, island = 1) => Dopa.config.islands.slice(0, island - 1).reduce((sum, i) => sum + i[mode].length, 0);

  // 結果に着いた回を足す。{ progress, gained, steps, beats }。steps は、模型の伸びを作る順に並べたもの。
  // beats は、前の記録を超えたものの名前（はじめての記録、つまり前が0のものは入れない）。
  // 1つの回につき1回だけ呼ぶ（2度足さない守りは画面。docs/api.md 8節）。まだ結果でない回は、足さない
  function addRun(progress, state) {
    const { result, mode, island } = Dopa.engine.view(state);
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
      keep(records, 'bestStage', stagesBefore(mode, island) + result.stage, 'bestStage');
      keep(records, 'bestStreak', result.bestStreak, 'bestStreak');
    }
    keep(records.bestScore, mode, result.score, 'bestScore');
    const before = modelsAt(progress.shards);
    const steps = modelsAt(shards)
      .map(({ key, need, have, done }, i) => ({ model: key, from: before[i].have, to: have, need, done }))
      .filter((s) => s.to > s.from);
    return { progress: Object.assign({}, progress, { shards, records }), gained: result.shards, steps, beats };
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

  // -------------------------------------------------------------------------
  // ★と地図（docs/stage-plan.md 3・4節、docs/api.md 11.5節）
  // -------------------------------------------------------------------------
  const fullStars = () => Math.max(...Dopa.config.rating.grades.map((g) => g.stars)); // 1つの面の★の最大
  const crownValue = () => fullStars() + 1; // かんむりの面の、保存の値

  // stars を、いまの島と面の数にそろえる。読めないところだけ0にする（島が増えても、前の★は残る）
  function cleanStars(stars) {
    const at = (list, key) => (list !== null && typeof list === 'object' ? list[key] : undefined);
    const out = {};
    for (const mode of Object.keys(Dopa.config.runs)) {
      out[mode] = Dopa.config.islands.map((island, i) =>
        island[mode].map((_, j) => {
          const value = at(at(at(stars, mode), i), j);
          return Number.isInteger(value) && value >= 0 && value <= crownValue() ? value : 0;
        }),
      );
    }
    return out;
  }

  // 面を消し切った回 state（clear）の★を残す。{ progress, stars, crown, better }。stars・crown は、この面で取ったもの。
  // 前より高いときだけ書きかえる（better）ので、同じ state で何度呼んでも、残る★は同じ。
  // clear でない回と、前の形の回（島の番号がない）では、何も変えない
  function addStars(progress, state) {
    const { mode, island, stage, clear } = Dopa.engine.view(state);
    if (!clear || island === undefined) return { progress, stars: 0, crown: false, better: false };
    const { stars: count, crown } = clear;
    const value = crown ? crownValue() : count;
    const stars = cleanStars(progress.stars);
    const better = value > stars[mode][island - 1][stage - 1];
    if (better) stars[mode][island - 1][stage - 1] = value;
    return { progress: better ? Object.assign({}, progress, { stars }) : progress, stars: count, crown, better };
  }

  // 地図が読む形（モードごと）。島は、前の島の最後の面が済むと開く。★の数では止めない。
  // 面は、ドパモードなら前の面が済むと開く。通常で始められるのは、開いた島の1面めだけ
  function map(progress, mode) {
    const full = fullStars();
    let before = true; // 前の島の最後の面が済んでいるか
    const islands = cleanStars(progress.stars)[mode].map((values, i) => {
      const { key, label } = Dopa.config.islands[i];
      const open = before;
      const cleared = values[values.length - 1] > 0;
      before = open && cleared;
      const stages = values.map((value, j) => ({
        stage: j + 1,
        open: open && (j === 0 || (mode === 'dopa' && values[j - 1] > 0)),
        cleared: value > 0,
        stars: Math.min(value, full),
        crown: value > full,
      }));
      const stars = stages.reduce((sum, s) => sum + s.stars, 0);
      return { island: i + 1, key, label, open, cleared, gold: values.every((value) => value >= full), stars, starsMax: full * values.length, stages };
    });
    // 次に遊ぶところ：通常は、まだ済んでいない島の1面め。ドパモードは、まだ済んでいない、いちばん先の面
    const rest = islands.flatMap(({ island, open, cleared, stages }) =>
      (mode === 'dopa' ? stages.filter((s) => s.open && !s.cleared) : stages.slice(0, open && !cleared ? 1 : 0)).map(({ stage }) => ({ island, stage })),
    );
    return { now: rest.length ? rest[rest.length - 1] : { island: islands.length, stage: 1 }, islands };
  }

  Dopa.progress = { addRun, view, startItems, cleanStars, addStars, map };
})(typeof globalThis !== 'undefined' ? globalThis : this);
