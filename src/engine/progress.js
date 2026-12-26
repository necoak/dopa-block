'use strict';
// 積み上がり：かけらと模型、記録、★とスコアと地図（docs/api.md 8節・11.5節、企画書7節「かけらと模型」「保存」）。Dopa.progress。
//
// progress = { shards, records: { clears, bestStage, bestStreak, bestScore: { normal, dopa } }, stars, scores, shown }。
// shards はこれまでのかけらの合計。記録は通常だけ。bestScore だけは、モードごとに残す。
// stars・scores・shown はどれも { normal, dopa } で、中は島の順に、面ごとの数 [[2, 3, 0, …], …]。0 はまだ。
//   stars はいちばんよかった★（1〜3 ★の数、4 ★3つとかんむり）、scores はいちばんよかったスコア、
//   shown は前にその島をクリアしたときの scores の写し（「上がった面」と新記録をくらべる相手）。
// 模型のでき具合は shards から、開いた島・着いた面・金の旗は stars から、島のスコアは scores から、いつも計算する（別に覚えない）。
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

  // 結果に着いた回を足す。{ progress, gained, steps, beats, island }。steps は、模型の伸びを作る順に並べたもの。
  // beats は、前の記録を超えたものの名前（はじめての記録、つまり前が0のものは入れない）。
  // island は「しまの スコア」（islandResult。前の形の回では null）。
  // 1つの回につき1回だけ呼ぶ（2度足さない守りは画面。docs/api.md 8節）。まだ結果でない回は、足さない
  function addRun(progress, state) {
    const { result, mode, island } = Dopa.engine.view(state);
    if (!result) return { progress, gained: 0, steps: [], beats: [], island: null };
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
    const next = Object.assign({}, progress, { shards, records });
    const scored = island === undefined ? null : islandResult(progress, mode, island, result.cleared);
    if (scored && result.cleared) next.shown = put(cleanScores(progress.shown), mode, island, () => scored.stages.map((s) => s.score));
    return { progress: next, gained: result.shards, steps, beats, island: scored };
  }

  // 図鑑とタイトルが読む形。current は、いま作っている模型の key（全部できていれば null）。
  // scores は、モードごとの、全部の島のスコアの合計
  function view(progress) {
    const models = modelsAt(progress.shards);
    const now = models.find((m) => !m.done);
    const scores = {};
    for (const [mode, list] of Object.entries(cleanScores(progress.scores))) scores[mode] = total(list.map(total));
    return { shards: progress.shards, models, current: now ? now.key : null, records: copyRecords(progress.records), scores };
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
  // ★とスコアと地図（docs/stage-plan.md 3・4節、docs/api.md 11.5節）
  // -------------------------------------------------------------------------
  const fullStars = () => Math.max(...Dopa.config.rating.grades.map((g) => g.stars)); // 1つの面の★の最大
  const crownValue = () => fullStars() + 1; // かんむりの面の、保存の値

  const total = (list) => list.reduce((sum, n) => sum + n, 0);

  // 面ごとの数の表を、いまの島と面の数にそろえる。isOk でないところだけ0にする（島が増えても、前のものは残る）
  function cleanTable(table, isOk) {
    const at = (list, key) => (list !== null && typeof list === 'object' ? list[key] : undefined);
    const out = {};
    for (const mode of Object.keys(Dopa.config.runs)) {
      out[mode] = Dopa.config.islands.map((island, i) =>
        island[mode].map((_, j) => {
          const value = at(at(at(table, mode), i), j);
          return Number.isSafeInteger(value) && value >= 0 && isOk(value) ? value : 0;
        }),
      );
    }
    return out;
  }

  const cleanStars = (stars) => cleanTable(stars, (value) => value <= crownValue());
  const cleanScores = (scores) => cleanTable(scores, () => true);

  // そろえた表 table の、1つの島の並びを edit で変えた写し
  const put = (table, mode, island, edit) =>
    Object.assign({}, table, { [mode]: table[mode].map((list, i) => (i === island - 1 ? edit(list) : list)) });

  // 面を消し切った回 state（clear）の★とスコアを残す。{ progress, stars, crown, better, score, scoreBetter, islandScore }。
  // stars・crown・score は、この面で取ったもの。islandScore は、足したあとの島のスコア。
  // ★とスコアは別々に、前より高いときだけ書きかえる（better・scoreBetter）ので、同じ state で何度呼んでも、残るものは同じ。
  // clear でない回と、前の形の回（島の番号がない）では、何も変えない
  function addStars(progress, state) {
    const { mode, island, stage, clear } = Dopa.engine.view(state);
    if (!clear || island === undefined) return { progress, stars: 0, crown: false, better: false, score: 0, scoreBetter: false, islandScore: 0 };
    const { stars: count, crown, score } = clear;
    const changes = {};
    // 面の数を value に上げる。上がったら、その表だけを変える
    const raise = (key, table, value) => {
      if (value <= table[mode][island - 1][stage - 1]) return false;
      changes[key] = put(table, mode, island, (list) => list.map((n, j) => (j === stage - 1 ? value : n)));
      return true;
    };
    const scores = cleanScores(progress.scores);
    const better = raise('stars', cleanStars(progress.stars), crown ? crownValue() : count);
    const scoreBetter = raise('scores', scores, score);
    return {
      progress: better || scoreBetter ? Object.assign({}, progress, changes) : progress,
      stars: count,
      crown,
      better,
      score,
      scoreBetter,
      islandScore: total((changes.scores || scores)[mode][island - 1]),
    };
  }

  // 保存の★の値 → 見せる形
  const starsOf = (value) => ({ stars: Math.min(value, fullStars()), crown: value > fullStars() });
  const isGold = (values) => values.every((value) => value >= fullStars());

  // 「しまの スコア」（D-069）。面は全部、いま残っている最高（この回で遊んでいない面も）。
  // up（上がった面）と record（島の新記録）は、クリアした回だけ。前にその島をクリアしたとき（shown）とくらべ、はじめてのクリアには付けない
  function islandResult(progress, mode, island, cleared) {
    const at = island - 1;
    const values = cleanStars(progress.stars)[mode][at];
    const scores = cleanScores(progress.scores)[mode][at];
    const shown = cleanScores(progress.shown)[mode][at];
    const score = total(scores);
    const before = total(shown);
    return {
      island,
      label: Dopa.config.islands[at].label,
      cleared,
      stages: values.map((value, j) => Object.assign({ stage: j + 1 }, starsOf(value), { score: scores[j], up: cleared && shown[j] > 0 && scores[j] > shown[j] })),
      score,
      before,
      record: cleared && before > 0 && score > before,
      gold: isGold(values),
    };
  }

  // 地図が読む形（モードごと）。島は、前の島の最後の面が済むと開く。★の数では止めない。
  // 面は、開いた島の1面めと、前の面が済んだ面が開く。通常で始められるのは、その中の、半分の始め（1面めとセーブポイント）だけ
  function map(progress, mode) {
    const isHalfStart = (stage) => Dopa.util.groupStart(stage, Dopa.config.halfStages) === stage;
    const scores = cleanScores(progress.scores)[mode];
    let before = true; // 前の島の最後の面が済んでいるか
    const islands = cleanStars(progress.stars)[mode].map((values, i) => {
      const { key, label } = Dopa.config.islands[i];
      const open = before;
      const cleared = values[values.length - 1] > 0;
      before = open && cleared;
      const stages = values.map((value, j) => {
        const stage = j + 1;
        const canStart = mode === 'dopa' || isHalfStart(stage);
        const reached = open && (j === 0 || values[j - 1] > 0);
        return Object.assign({ stage, open: canStart && reached, cleared: value > 0 }, starsOf(value), {
          save: mode === 'normal' && j > 0 && isHalfStart(stage),
          score: scores[i][j],
        });
      });
      const stars = total(stages.map((s) => s.stars));
      return { island: i + 1, key, label, open, cleared, gold: isGold(values), stars, starsMax: fullStars() * values.length, score: total(scores[i]), stages };
    });
    // 次に遊ぶところ：始められる、いちばん先の面。通常はまだ済んでいない島の中で、ドパモードはまだ済んでいない面の中で
    const rest = islands.flatMap(({ island, cleared, stages }) =>
      stages.filter((s) => s.open && !(mode === 'dopa' ? s.cleared : cleared)).map(({ stage }) => ({ island, stage })),
    );
    return { now: rest.length ? rest[rest.length - 1] : { island: islands.length, stage: 1 }, islands };
  }

  Dopa.progress = { addRun, view, startItems, cleanStars, cleanScores, addStars, map };
})(typeof globalThis !== 'undefined' ? globalThis : this);
