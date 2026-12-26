'use strict';
// 保存の形（docs/api.md 8節、企画書7節「保存」）。Dopa.save。
//
// ここは文字列を作る・読むところまで。localStorage には触らない（読み書きは画面の storage.js）。
// data = { format, progress: { shards, records }, sound, startItems, run }。startItems は、タイトルで選んだ始めのアイテムの key
// （まだ選んでいなければ []）。run は、途中の回（Dopa.engine の state）か null。
//
// parse は、どんな文字列でも例外を投げない。途中の回だけが読めないときは、回だけを捨てて、かけらと記録を残す。
// 遊べない形の回を渡すと画面が止まるので、回の中身は、始めの盤と照らして確かめる。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const FORMAT = 1; // 保存の形の版。形を変えたら上げる

  const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  const isCount = (value) => Number.isSafeInteger(value) && value >= 0;
  const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

  function empty() {
    const bestScore = {};
    for (const mode of Object.keys(Dopa.config.runs)) bestScore[mode] = 0;
    const records = { clears: 0, bestStage: 0, bestStreak: 0, bestScore };
    return { format: FORMAT, progress: { shards: 0, records }, sound: true, startItems: [], run: null };
  }

  function serialize({ progress, sound, startItems, run }) {
    return JSON.stringify({ format: FORMAT, progress, sound, startItems, run });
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

  // 面に割り当てた盤 { id, flip, colors }。colors は、全部の色の並べ替えか、null（名前を書いた盤。入れ替えない）
  function isPlan(plan, mode) {
    const names = Array.from(Dopa.config.colors, (c) => c.key);
    if (!isObject(plan) || typeof plan.flip !== 'boolean' || !Dopa.boards[mode].some((data) => data.id === plan.id)) return false;
    const isAll = (list) => list.length === names.length && names.every((name) => list.includes(name));
    return plan.colors === null || (isObject(plan.colors) && isAll(Object.keys(plan.colors)) && isAll(Object.values(plan.colors)));
  }

  // 始めの盤 first から、ブロックが動いたか減っただけの盤か（重ならず、はみ出さない）
  function isBoardFrom(board, first) {
    if (!isObject(board) || !Array.isArray(board.blocks) || board.w !== first.w || board.h !== first.h) return false;
    if (JSON.stringify(board.exits) !== JSON.stringify(first.exits)) return false;
    const ids = new Set();
    const cells = new Set();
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

  // 続けて遊べる回か
  function isRun(run) {
    if (!isObject(run) || typeof run.mode !== 'string' || !has(Dopa.config.runs, run.mode)) return false;
    const like = Dopa.engine.create({ seed: 1, mode: run.mode });
    const kept = ['movesUsed', 'movesLeft', 'streak', 'combo', 'points', 'shards'];
    const same = ['seed', 'rng', 'phase', 'stage', 'stages', 'items', 'usedItem', 'saved', ...kept];
    if (run.v !== like.v || !same.every((key) => isLike(run[key], like[key]))) return false;
    if (run.stages !== like.stages || run.stage < 1 || run.stage > run.stages) return false;
    if (!Array.isArray(run.boards) || run.boards.length !== run.stages || !run.boards.every((plan) => isPlan(plan, run.mode))) return false;
    const plan = run.boards[run.stage - 1];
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

  // 選んだ始めのアイテム。いま選べるものかは見ない（画面がそろえる。docs/api.md 8節）
  function isStartItems(list) {
    const { items, rules } = Dopa.config;
    return Array.isArray(list) && list.length <= rules.maxItems && list.every((key) => items.some((item) => item.key === key));
  }

  // 記録を to に写す。読めないものは、始めの0のまま（bestScore は、中のモードごとに見る）
  function readCounts(to, from) {
    if (!isObject(from)) return;
    for (const key of Object.keys(to)) {
      if (isObject(to[key])) readCounts(to[key], from[key]);
      else if (isCount(from[key])) to[key] = from[key];
    }
  }

  // { data, broken }。まだ保存がない（null）なら、broken にしない
  function parse(text) {
    const data = empty();
    if (text === null || text === undefined) return { data, broken: false };
    const saved = read(text);
    if (!isObject(saved) || saved.format !== FORMAT || !isObject(saved.progress) || !isCount(saved.progress.shards)) return { data, broken: true };
    const { shards, records } = saved.progress;
    data.progress.shards = shards;
    readCounts(data.progress.records, records);
    if (typeof saved.sound === 'boolean') data.sound = saved.sound;
    if (isStartItems(saved.startItems)) data.startItems = saved.startItems;
    if (isRun(saved.run)) data.run = saved.run;
    return { data, broken: false };
  }

  Dopa.save = { empty, serialize, parse };
})(typeof globalThis !== 'undefined' ? globalThis : this);
