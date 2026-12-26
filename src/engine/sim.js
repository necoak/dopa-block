'use strict';
// 自動プレイ（docs/api.md 9.5節）。Dopa.sim。人の代わりに何百回も遊んで、難しさの目安を測る。
//
// - 使うのは tools/sim.mjs とテスト。盤を「解く」計算はしない（それは tools/boards.mjs）
// - 動ける行き先は Dopa.board、手数・アイテム・評価・スコアは Dopa.engine に任せ、ここでは数え直さない
// - 同じシードなら同じ結果。自動プレイの迷い（同点のくじ）は、回の乱数とは別に引く
//
// 自動プレイ（player）は、出せるブロックがあれば、なくなるまで先に出す（出して損はない。企画書4節）。
// ちがうのは、出せるものがないときに置き直す1手の選び方だけ：
//   greedy  置いたあとに続けて出せるブロックが、いちばん多い手（目先の1手だけ）
//   ahead   それに、もう1手置いて続けて出せる数のいちばん大きいものを足して、いちばん多い手（2手先まで）
//   random  でたらめ。ドパモードでは、出られないブロックも押す

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const MAX_PUTS = 60; // 1面の置き直しの上限（ゲームの数値ではない）。超えたら、あきらめる

  // -------------------------------------------------------------------------
  // 盤を読む
  // -------------------------------------------------------------------------
  const frontOf = (board, id) => Dopa.board.reach(board, id).find((p) => p.exit);
  const withBlocks = (board, blocks) => ({ w: board.w, h: board.h, exits: board.exits, blocks });
  const without = (board, id) => withBlocks(board, board.blocks.filter((b) => b.id !== id));

  const openCount = (board) => board.blocks.filter((b) => frontOf(board, b.id)).length;

  // 出せるものがなくなるまで出したあとの盤
  function outAll(board) {
    let now = board;
    for (let before = null; before !== now; ) {
      before = now;
      for (const { id } of before.blocks) if (frontOf(now, id)) now = without(now, id);
    }
    return now;
  }

  // 盤の形の名前。同じ色・同じ大きさのブロックが入れ替わっただけなら、同じ形
  const shapeOf = (board) => board.blocks.map((b) => b.color + b.x + b.y + b.w + b.h).sort().join();

  // ブロックが (x, y) にいるときのマスを、マスの集まり（24マスずつの2つの整数）に足す
  function addCells(set, board, { w, h }, x, y) {
    for (let cy = y; cy < y + h; cy += 1) {
      for (let cx = x; cx < x + w; cx += 1) {
        const at = cy * board.w + cx;
        set[at < 24 ? 0 : 1] |= 1 << at % 24;
      }
    }
    return set;
  }
  const meets = (a, b) => (a[0] & b[0]) !== 0 || (a[1] & b[1]) !== 0;

  // 行ける範囲を1マス広げた範囲。ここが1マスも空かなければ、行ける範囲は広がらない
  const AROUND = [[0, 0], [0, -1], [1, 0], [0, 1], [-1, 0]];
  function rimOf(board, block, spots) {
    const set = [0, 0];
    for (const p of spots) {
      for (const [dx, dy] of AROUND) {
        const x = p.x + dx;
        const y = p.y + dy;
        if (x >= 0 && y >= 0 && x + block.w <= board.w && y + block.h <= board.h) addCells(set, board, block, x, y);
      }
    }
    return set;
  }

  // 置き直す1手の全部：[{ id, to, placed, after, outs }]。board には出せるブロックがないこと。
  // placed は置いた盤、after はそのあと出せるものを全部出した盤、outs はその数
  function putsOf(board) {
    const views = board.blocks.map((block) => {
      const spots = Dopa.board.reach(board, block.id);
      return { block, spots, rim: rimOf(board, block, spots) };
    });
    const out = [];
    for (const { block, spots } of views) {
      if (spots.length < 2) continue;
      // 置いて出せるようになるのは、まず「このブロックがなければ出せるもの」のどれか
      const left = addCells([0, 0], board, block, block.x, block.y);
      const gone = without(board, block.id);
      const wakes = views.filter((v) => v.block !== block && meets(v.rim, left) && frontOf(gone, v.block.id)).map((v) => v.block.id);
      for (const p of spots) {
        if (!p.steps || p.exit) continue;
        const { id, color, w, h } = block;
        const placed = withBlocks(board, board.blocks.map((b) => (b === block ? { id, color, x: p.x, y: p.y, w, h } : b)));
        const after = wakes.some((other) => frontOf(placed, other)) ? outAll(placed) : placed;
        out.push({ id, to: { x: p.x, y: p.y }, placed, after, outs: board.blocks.length - after.blocks.length });
      }
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // 1手を選ぶ
  // -------------------------------------------------------------------------
  // 点のいちばん高いもの。同点はくじ
  function pickBest(rng, list, scoreOf) {
    const scores = list.map(scoreOf);
    const top = Math.max(...scores);
    return rng.pick(list.filter((_, i) => scores[i] === top));
  }

  const SCORES = {
    random: () => 0,
    greedy: (put) => put.outs,
    // 1手めで消し切れるなら、その手
    ahead: (put) => (put.after.blocks.length ? put.outs + Math.max(0, ...putsOf(put.after).map((next) => next.outs)) : Infinity),
  };

  // 出せるものがない盤で、置き直す1手。seen は、その面で1度なった形（ほかに手があれば選ばない）
  function choosePut(rng, board, player, seen) {
    const all = putsOf(board);
    const fresh = all.filter((put) => !seen.has(shapeOf(put.placed)));
    return pickBest(rng, fresh.length ? fresh : all, SCORES[player]);
  }

  // 次に引く1手 { id, to, out }。動かせるものがなければ null
  function chooseMove(rng, board, player, seen) {
    seen.add(shapeOf(board));
    for (const { id } of board.blocks) {
      const to = frontOf(board, id);
      if (to) return { id, to: { x: to.x, y: to.y }, out: true };
    }
    const put = choosePut(rng, board, player, seen);
    return put && { id: put.id, to: put.to, out: false };
  }

  // アイテムの使いどころ。壊したあとに出せるブロックがいちばん多くなるところ（消し切れるなら、そこ）
  function chooseItem(rng, board, keys) {
    const list = [];
    for (const item of keys) {
      for (const dir of Dopa.util.find(Dopa.config.items, item).dirs || [null]) {
        for (let y = 0; y < board.h; y += 1) {
          for (let x = 0; x < board.w; x += 1) {
            const result = Dopa.board.useItem(board, item, { x, y, dir });
            if (!result.error) list.push({ action: { type: 'item', item, x, y, dir }, board: result.board });
          }
        }
      }
    }
    return pickBest(rng, list, (use) => (use.board.blocks.length ? openCount(use.board) : Infinity)).action;
  }

  // 自動プレイの迷いの乱数。回の乱数（盤と、もらうアイテム）と同じ並びにしない
  const rngOf = (seed) => Dopa.rng.create('player ' + seed);

  // -------------------------------------------------------------------------
  // 遊ぶ
  // -------------------------------------------------------------------------
  // 盤1つを、持ち手数なしで消し切るまで。{ moves, setups, cleared, bestStreak }
  function playBoard({ board, player, seed }) {
    const rng = rngOf(seed);
    const seen = new Set();
    let now = board;
    let [moves, setups, streak, bestStreak] = [0, 0, 0, 0];
    while (now.blocks.length) {
      const move = chooseMove(rng, now, player, seen);
      if (!move || (!move.out && setups >= MAX_PUTS)) break;
      now = Dopa.board.move(now, move.id, move.to).board;
      moves += 1;
      if (!move.out) setups += 1;
      streak = move.out ? streak + 1 : 0;
      bestStreak = Math.max(bestStreak, streak);
    }
    return { moves, setups, cleared: !now.blocks.length, bestStreak };
  }

  // 1回のプレイを、始めから結果まで。必ず Dopa.engine.apply を通す。island は島の番号（省くと前の形の回）、
  // stage は始める面（省くと1）。
  // ended は終わり方（runEnded の reason。置き直しの上限で打ち切ったら 'unfinished'）。
  // log は面ごとの記録：{ stage, setups（置き直した数）, stuck（手数がなくなって止まった回数）,
  // left（残った手数）, grade（評価）, combo（連発）, score（面のスコア） }。うしろの4つは、消し切れなかった面では null
  function playOne({ seed, mode, player, island, stage }) {
    const { engine } = Dopa;
    const rng = rngOf(seed);
    const log = [];
    let state = engine.create({ seed, mode, island, stage });
    let seen;
    let unfinished = false;
    const enter = () => {
      seen = new Set();
      log.push({ stage: state.stage, setups: 0, stuck: 0, left: null, grade: null, combo: null, score: null });
    };
    const act = (action) => {
      const { state: after, events } = engine.apply(state, action);
      state = after;
      const now = log[log.length - 1];
      for (const e of events) {
        if (e.type === 'stuck') now.stuck += 1;
        if (e.type === 'stageRated') Object.assign(now, { left: e.movesLeft, grade: e.grade, combo: e.combo, score: e.score });
      }
      return events;
    };
    const quit = () => {
      unfinished = true;
      act({ type: 'giveUp' });
    };
    enter();
    while (state.phase !== 'result') {
      const { board } = state;
      if (state.phase === 'clear') {
        act({ type: 'next' });
        if (state.phase === 'play') enter();
      } else if (state.phase === 'stuck') {
        const keys = engine.actions(state).filter((a) => a.type === 'item').map((a) => a.item);
        act(keys.length ? chooseItem(rng, board, keys) : { type: 'giveUp' });
      } else if (state.phase === 'over') {
        act({ type: 'giveUp' }); // もう消し切れない。取り消しは使わない
      } else if (mode === 'dopa' && player === 'random') {
        const [event] = act({ type: 'tap', id: rng.pick(board.blocks).id });
        if (event.type === 'tapBlocked' && !openCount(board)) quit(); // どこを押しても出ない（正しい盤では起きない）
      } else {
        const move = chooseMove(rng, board, player, seen);
        const now = log[log.length - 1];
        if (!move || (!move.out && now.setups >= MAX_PUTS)) quit();
        else {
          if (!move.out) now.setups += 1;
          act({ type: 'move', id: move.id, to: move.to });
        }
      }
    }
    const { result, moves } = engine.view(state);
    return {
      seed,
      mode,
      player,
      cleared: result.cleared,
      stage: result.stage,
      movesUsed: result.movesUsed,
      movesLeft: moves.left,
      bestStreak: result.bestStreak,
      score: result.score,
      shards: result.shards,
      ended: unfinished ? 'unfinished' : result.reason,
      log,
    };
  }

  // シード seedFrom から n 回
  function many({ n, mode, player, island, stage, seedFrom = 1 }) {
    return Array.from({ length: n }, (_, i) => playOne({ seed: seedFrom + i, mode, player, island, stage }));
  }

  // まとめ。gradeShares は、評価がそれぞれ何割出たか（消し切った面の全部で数える）
  function stats(rows) {
    const { average } = Dopa.util;
    const grades = rows.flatMap((r) => r.log.map((s) => s.grade)).filter(Boolean);
    const gradeShares = {};
    for (const { key } of Dopa.config.rating.grades) gradeShares[key] = average(grades.map((grade) => (grade === key ? 1 : 0)));
    return {
      n: rows.length,
      clearRate: average(rows.map((r) => (r.cleared ? 1 : 0))),
      bestStreakMean: average(rows.map((r) => r.bestStreak)),
      movesMean: average(rows.map((r) => r.movesUsed)),
      stageMean: average(rows.map((r) => r.stage)),
      scoreMean: average(rows.map((r) => r.score)),
      shardsMean: average(rows.map((r) => r.shards)),
      unfinished: rows.filter((r) => r.ended === 'unfinished').length,
      gradeShares,
    };
  }

  Dopa.sim = { playBoard, playOne, many, stats };
})(typeof globalThis !== 'undefined' ? globalThis : this);
