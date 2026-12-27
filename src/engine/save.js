'use strict';
// 保存の形（docs/api.md 8節・11.6節、企画書7節「保存」）。Dopa.save。
//
// ここは文字列を作る・読むところまで。localStorage には触らない（読み書きは画面の storage.js）。
// data = { format, progress: { shards, records, stars, scores, shown }, sound, startItems, runs: { normal, dopa }, mode }。
// startItems は、タイトルで選んだ始めのアイテムの key（まだ選んでいなければ []）。runs は、途中の回（Dopa.engine の state）か null を
// モードごとに1つ。mode は、最後に遊んだモードか null。
//
// parse は、どんな文字列でも例外を投げない。途中の回だけが読めないときは、その回だけを捨てて、かけらと記録と★とスコアを残す。
// 遊べない形の回を渡すと画面が止まるので、回の中身は、始めの盤と照らして確かめる。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const FORMAT = 2; // 保存の形の版。形を変えたら上げる
  const OLD_FORMAT = 1; // ステージ制の前の形。かけら・音・始めのアイテムだけを引き継ぐ（docs/stage-plan.md 8節。D-062・D-071）
  // その途中の回：state の版（v）、局面、かけらの数の上限（docs/api.md 11.8節）。
  // stage は、いちばん大きい盤のマスの数。run は、全部の面のマスの数の合計 × いちばん大きい倍率4（通常は8面で306マス、ドパモードは5面で150マス）
  const OLD_RUN = {
    v: 4,
    phases: ['play', 'stuck', 'over', 'clear', 'result'],
    most: { normal: { run: 1224, stage: 48 }, dopa: { run: 600, stage: 30 } },
  };

  const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  const isCount = (value) => Number.isSafeInteger(value) && value >= 0;
  const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

  function empty() {
    const records = { clears: 0, bestStage: 0, bestStreak: 0 };
    const { cleanStars, cleanScores } = Dopa.progress;
    const progress = { shards: 0, records, stars: cleanStars(null), scores: cleanScores(null), shown: cleanScores(null) };
    return { format: FORMAT, progress, sound: true, startItems: [], runs: { normal: null, dopa: null }, mode: null };
  }

  function serialize({ progress, sound, startItems, runs, mode }) {
    return JSON.stringify({ format: FORMAT, progress, sound, startItems, runs, mode });
  }

  // -------------------------------------------------------------------------
  // 途中の回を確かめる
  // -------------------------------------------------------------------------
  // like と同じ形か（数は0以上の整数。中の値の意味は見ない）
  function isLike(value, like) {
    if (typeof like === 'number') return isCount(value);
    if (isObject(like)) return isObject(value) && Object.keys(like).every((key) => isLike(value[key], like[key]));
    return like === null ? value === null : typeof value === typeof like;
  }

  // 始めの盤 first から、ブロックが動いたか減っただけの盤か（重ならず、はみ出さない）。かべは、並びも入れて同じ（docs/api.md 11.3節）
  function isBoardFrom(board, first) {
    if (!isObject(board) || !Array.isArray(board.blocks) || board.w !== first.w || board.h !== first.h) return false;
    if (!['exits', 'walls'].every((key) => JSON.stringify(board[key]) === JSON.stringify(first[key]))) return false;
    const ids = new Set();
    const cells = new Set((first.walls || []).map(({ x, y }) => y * board.w + x)); // もう使っているマス
    return board.blocks.every((b) => {
      const was = isObject(b) && first.blocks.find((f) => f.id === b.id);
      if (!was || ids.has(b.id) || b.color !== was.color || b.w !== was.w || b.h !== was.h) return false;
      if (!isCount(b.x) || !isCount(b.y) || b.x + b.w > board.w || b.y + b.h > board.h) return false;
      ids.add(b.id);
      for (let y = b.y; y < b.y + b.h; y += 1) {
        for (let x = b.x; x < b.x + b.w; x += 1) {
          const at = y * board.w + x;
          if (cells.has(at)) return false;
          cells.add(at);
        }
      }
      return true;
    });
  }

  // 消し切った面の評価とスコア。面の順で、いまの面までのもの
  function isRated(rated, stage) {
    const { grades } = Dopa.config.rating;
    let before = 0;
    return (
      Array.isArray(rated) &&
      rated.every((r) => {
        const ok = isObject(r) && isCount(r.stage) && r.stage > before && r.stage <= stage && isCount(r.score) && grades.some((g) => g.key === r.grade);
        if (ok) before = r.stage;
        return ok;
      })
    );
  }

  // 局面と、盤・手数・評価・終わり方が合っているか
  function isPhaseRight({ phase, stage, board, movesLeft, rated, gift, reason }) {
    const left = board.blocks.length;
    const done = rated.some((r) => r.stage === stage);
    if (phase === 'clear') return left === 0 && done && (gift === null || Dopa.config.items.some((item) => item.key === gift));
    if (phase === 'result') return typeof reason === 'string' && done === (reason === 'allClear');
    if (left === 0 || done) return false;
    if (phase === 'over') return movesLeft !== null; // もう消し切れない。通常だけ（本当にそうかは、計算し直さない）
    return phase === 'play' ? movesLeft !== 0 : phase === 'stuck' && movesLeft === 0;
  }

  const isMode = (value) => typeof value === 'string' && has(Dopa.config.runs, value);

  // その面に割り当てた盤 { id, flip, colors } のままか（盤を入れ替えた版で、前の回が合わなくなったら捨てる）
  const isSamePlan = (plan, want) => isObject(plan) && plan.id === want.id && plan.flip === want.flip && plan.colors === want.colors;

  // 続けて遊べる回か
  function isRun(run) {
    if (!isObject(run) || !isMode(run.mode)) return false;
    if (!isCount(run.island) || run.island < 1 || run.island > Dopa.config.islands.length) return false;
    const like = Dopa.engine.create({ seed: 1, mode: run.mode, island: run.island });
    const kept = ['movesUsed', 'movesLeft', 'streak', 'combo', 'points', 'shards'];
    const same = ['seed', 'rng', 'phase', 'stage', 'stages', 'items', 'usedItem', 'saved', ...kept];
    if (run.v !== like.v || !same.every((key) => isLike(run[key], like[key]))) return false;
    if (run.stages !== like.stages || run.stage < 1 || run.stage > run.stages) return false;
    if (!Array.isArray(run.boards) || run.boards.length !== run.stages || !run.boards.every((plan, i) => isSamePlan(plan, like.boards[i]))) return false;
    const plan = like.boards[run.stage - 1];
    const first = Dopa.board.fromData(Dopa.boards[run.mode].find((data) => data.id === plan.id), plan);
    if (!isBoardFrom(run.board, first) || !isRated(run.rated, run.stage) || !isPhaseRight(run)) return false;
    // 取り消しの控え。アイテムで over になった回だけは、使う前の局面と控えも入っている（前の版の回にはない）
    const used = ['items', 'usedItem', 'saved', 'phase'];
    const isItem = (h) => used.concat('history').some((key) => has(h, key));
    const isBefore = (h) =>
      run.phase === 'over' && used.every((key) => isLike(h[key], like[key])) && ['play', 'stuck'].includes(h.phase) &&
      isPhaseRight(Object.assign({}, run, h)) && isHistory(h.history) && !h.history.some(isItem);
    const isHistory = (list) =>
      Array.isArray(list) &&
      list.length <= Dopa.config.rules.undoDepth &&
      list.every((h) => isObject(h) && kept.every((key) => isLike(h[key], like[key])) && isBoardFrom(h.board, first) && (!isItem(h) || isBefore(h)));
    return isHistory(run.history);
  }

  // -------------------------------------------------------------------------
  // 読む
  // -------------------------------------------------------------------------
  function read(text) {
    try {
      return JSON.parse(text);
    } catch (error) {
      return null;
    }
  }

  // 前の形（format 1）の途中の回 run で消した分のかけら（D-071(3)）。前の版の画面が「おわる」で足していた数と同じ：
  // いまの面の分は等倍で入り、消し切った面の分はもう run に入っている。結果に着いた回は、足していなかったので0。
  // その回の盤はもう入っていないので、盤は見ずに、版・型・数の範囲だけを確かめる（おかしければ0。D-072(1)）。
  // 回は残さず、書くときは format 2 になるので、2度は足さない
  function oldRunShards(run) {
    if (!isObject(run) || run.v !== OLD_RUN.v || !isMode(run.mode) || !OLD_RUN.phases.includes(run.phase) || !isObject(run.shards)) return 0;
    const most = OLD_RUN.most[run.mode];
    if (!Object.keys(most).every((key) => isCount(run.shards[key]) && run.shards[key] <= most[key])) return 0;
    if (run.phase === 'result') return 0;
    return run.shards.run + (run.phase === 'clear' ? 0 : run.shards.stage);
  }

  // 選んだ始めのアイテム。いま選べるものかは見ない（画面がそろえる。docs/api.md 8節）
  function isStartItems(list) {
    const { items, rules } = Dopa.config;
    return Array.isArray(list) && list.length <= rules.maxItems && list.every((key) => items.some((item) => item.key === key));
  }

  // 記録を to に写す。読めないものは、始めの0のまま
  function readCounts(to, from) {
    if (!isObject(from)) return;
    for (const key of Object.keys(to)) if (isCount(from[key])) to[key] = from[key];
  }

  // { data, broken }。まだ保存がない（null）なら、broken にしない
  function parse(text) {
    const data = empty();
    if (text === null || text === undefined) return { data, broken: false };
    const saved = read(text);
    if (!isObject(saved) || ![FORMAT, OLD_FORMAT].includes(saved.format) || !isObject(saved.progress) || !isCount(saved.progress.shards)) return { data, broken: true };
    const { shards, records, stars, scores, shown } = saved.progress;
    data.progress.shards = shards;
    if (typeof saved.sound === 'boolean') data.sound = saved.sound;
    if (isStartItems(saved.startItems)) data.startItems = saved.startItems;
    if (saved.format === OLD_FORMAT) {
      const added = shards + oldRunShards(saved.run);
      if (isCount(added)) data.progress.shards = added;
      return { data, broken: false };
    }
    readCounts(data.progress.records, records);
    data.progress.stars = Dopa.progress.cleanStars(stars);
    data.progress.scores = Dopa.progress.cleanScores(scores);
    data.progress.shown = Dopa.progress.cleanScores(shown);
    for (const mode of Object.keys(data.runs)) {
      const run = isObject(saved.runs) ? saved.runs[mode] : null;
      if (isRun(run) && run.mode === mode) data.runs[mode] = run;
    }
    if (isMode(saved.mode)) data.mode = saved.mode;
    return { data, broken: false };
  }

  Dopa.save = { empty, serialize, parse };
})(typeof globalThis !== 'undefined' ? globalThis : this);
