'use strict';
// 進行の層。1回のプレイの状態と操作（docs/api.md 3.2節〜7節、企画書2・5・6・7節）。Dopa.engine。
//
// 知っているのは、モード・面・れんぞく・持ち手数・アイテムの残り・取り消し・ドパリール・かけら・局面。
// マスの上の規則は必ず Dopa.board を呼ぶ。
// 純粋な関数：DOM、localStorage、Date.now()、Math.random() に触らない。
// apply は渡された state を書き換えず、新しい state とイベントを返す（変わらないところは共有する）。
//
// 乱数を引く順（変えると見本が全部変わる。docs/api.md 3.2節）：
//   create で1面ずつ、盤 → 左右の反転 → 色の入れ替え。そのあとは、面を消し切るたびにドパリール
//   （目 → アイテムの種類。種類は、アイテムがもらえるときだけ）。ほかでは引かない

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const STATE_VERSION = 3; // state の形の版。形を変えたら上げる（docs/api.md 8節）

  const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

  const isInfinite = (state) => Boolean(Dopa.config.runs[state.mode].infiniteItems);

  // 持ち手数を数えるか（ドパモードは数えない。movesLeft が null）
  const countsMoves = (state) => state.movesLeft !== null;

  // 残りの数。無限なら null
  const leftOf = (state, key) => (isInfinite(state) ? null : state.items[key]);

  const canUse = (state, key) => isInfinite(state) || state.items[key] > 0;

  const totalItems = (state) => Dopa.config.items.reduce((sum, { key }) => sum + state.items[key], 0);

  // -------------------------------------------------------------------------
  // 始める
  // -------------------------------------------------------------------------
  const dataOf = (mode, id) => Dopa.boards[mode].find((data) => data.id === id);

  // その面に出せる盤か（企画書6節「通常の8面」の表の条件）
  function fits(data, stage) {
    const [min, max] = stage.setups;
    return data.w === stage.w && data.h === stage.h && data.exits.length === stage.colors && data.setups >= min && data.setups <= max;
  }

  // 面の順に、出す盤 [{ id, flip, colors }]。同じ盤は2度出さない。
  // given は、見本のために直に決めた id（null と足りない分は、ふつうに選ぶ。知らない id は例外。H-013）。
  // 名前を書いた盤はデータのまま出すが、乱数を引く回数は変えない
  function drawBoards(rng, mode, given) {
    const { runs, colors } = Dopa.config;
    const names = Array.from(colors, (c) => c.key);
    const named = runs[mode].stages.map((stage, i) => (given && given[i]) || null);
    for (const id of named) if (id !== null && !dataOf(mode, id)) throw new Error('from.boards：' + mode + ' に ' + id + ' という盤はない');
    const used = named.filter((id) => id !== null);
    return runs[mode].stages.map((stage, i) => {
      const { id } = rng.pick(Dopa.boards[mode].filter((data) => fits(data, stage) && !used.includes(data.id)));
      const flip = rng.int(2) === 1;
      const mixed = rng.shuffle(names);
      if (named[i] !== null) return { id: named[i], flip: false, colors: null };
      used.push(id);
      const swap = {};
      names.forEach((name, k) => {
        swap[name] = mixed[k];
      });
      return { id, flip, colors: swap };
    });
  }

  function boardOf(mode, { id, flip, colors }) {
    return Dopa.board.fromData(dataOf(mode, id), { flip, colors });
  }

  // 始めの持ち手数 ＝ 全部の面の最短手数の合計 × movesRate（切り上げ。企画書6節「持ち手数」）。数えないモードは null
  function startMoves(mode, boards, given) {
    const { movesRate } = Dopa.config.runs[mode];
    if (!movesRate) return null;
    if (Number.isInteger(given) && given >= 1) return given;
    const par = boards.reduce((sum, { id }) => sum + dataOf(mode, id).par, 0);
    return Math.ceil(Dopa.util.round(par * movesRate, 6)); // 小数の誤差で1手増えないように、先に丸める
  }

  // 始めに選んだアイテム ['bomb', …]。選べないもの（できた模型で決まる。Dopa.progress.startItems）や数のちがうものなら、
  // 決まりの始めのアイテム
  function chosenItems(mode, asked, progress) {
    const usual = Dopa.config.runs[mode].startItems || [];
    if (mode !== 'normal' || !Array.isArray(asked)) return usual;
    const { count, choices } = Dopa.progress.startItems(progress);
    return asked.length === count && asked.every((key) => choices.includes(key)) ? asked : usual;
  }

  // 始めに持つアイテムの数 { hammer: 1, bomb: 0, rocket: 0 }。given は、見本のために数を直に決める（書かなかったものは 0）
  function startItems(list, given) {
    const out = {};
    for (const { key } of Dopa.config.items) {
      if (!given) out[key] = list.filter((k) => k === key).length;
      else out[key] = Number.isInteger(given[key]) && given[key] > 0 ? given[key] : 0;
    }
    return out;
  }

  // options: { seed, mode, startItems, progress, from: { stage, movesLeft, items, boards } }
  function create(options) {
    const { seed, mode: asked, from: given, startItems: chosen, progress } = options || {};
    const from = given || {};
    const mode = typeof asked === 'string' && has(Dopa.config.runs, asked) ? asked : 'normal';
    const stages = Dopa.config.runs[mode].stages.length;
    const stage = Dopa.util.clamp(Number.isInteger(from.stage) ? from.stage : 1, 1, stages);
    const number = Dopa.rng.toSeed(seed === undefined ? 1 : seed);
    const rng = Dopa.rng.create(number);
    const boards = drawBoards(rng, mode, from.boards);
    return {
      v: STATE_VERSION,
      seed: number,
      rng: rng.save(),
      mode,
      phase: 'play',
      stage,
      stages,
      boards, // 面ごとの盤の割り当て
      board: boardOf(mode, boards[stage - 1]),
      items: startItems(chosenItems(mode, chosen, progress), from.items),
      movesUsed: 0,
      movesLeft: startMoves(mode, boards, from.movesLeft), // 持ち手数。数えないモードは null
      streak: { now: 0, best: 0, stage: 0 }, // れんぞく。best はこの回の最高、stage はこの面の最高
      shards: { stage: 0, run: 0 }, // かけら。stage はいまの面で消した分（リールの前）、run は回に入った分
      history: [], // 取り消しのための控え（1手前の盤・手数・れんぞく・かけら）。多くても rules.undoDepth 個
      reel: null, // clear のあいだ、ドパリールの結果
      reason: null, // result で終わり方（runEnded の reason）
    };
  }

  // -------------------------------------------------------------------------
  // 操作
  // -------------------------------------------------------------------------
  function reject(state, reason) {
    return { state, events: [{ type: 'rejected', reason }] };
  }

  // next（書き換えてよい新しい state）の持ち手数を delta だけ動かして、知らせる
  function changeMoves(next, events, delta, reason) {
    next.movesLeft += delta;
    events.push({ type: 'movesChanged', left: next.movesLeft, delta, reason });
  }

  // ドパリールを1回まわす（企画書5節）。段は、その面のれんぞくの最高で決まる
  function spinReel(next, events) {
    const { items, rules, dopaReel } = Dopa.config;
    const rng = Dopa.rng.create(next.rng);
    const band = Dopa.util.bandOf(dopaReel.bands, next.streak.stage);
    let symbol = rng.weighted(dopaReel.symbols, (s) => s.percent[band]);
    let item = null;
    if (symbol.key === 'item') {
      if (isInfinite(next) || totalItems(next) >= rules.maxItems) symbol = Dopa.util.find(dopaReel.symbols, dopaReel.itemFallback);
      else item = rng.pick(items).key;
    }
    if (item) next.items = Object.assign({}, next.items, { [item]: next.items[item] + 1 });
    const shards = next.shards.stage * symbol.multiplier;
    next.rng = rng.save();
    next.reel = { symbol: symbol.key, multiplier: symbol.multiplier, item, shards };
    next.shards = { stage: next.shards.stage, run: next.shards.run + shards };
    events.push(Object.assign({ type: 'reelSpun' }, next.reel));
  }

  // 盤の規則が返した steps に、れんぞくの数を付ける（docs/api.md 3.2節「れんぞく」の表）
  function withStreak(steps, n) {
    const big = n % Dopa.config.rules.bigEvery === 0;
    return Array.from(steps, (step) => (step.type === 'blockOut' ? Object.assign({}, step, { n, big }) : step));
  }

  // 盤の規則のあと、手数を決めるまで（next は新しい state）。消したマスの数が、そのままかけらになる
  function advance(state, result, changes) {
    const next = Object.assign({}, state, changes, { board: result.board });
    const cells = result.steps.reduce((sum, s) => (s.type === 'blockOut' || s.type === 'blockBroken' ? sum + s.w * s.h : sum), 0);
    next.shards = { stage: state.shards.stage + cells, run: state.shards.run };
    return next;
  }

  // 手数を決めたあと：消し切ったか → 持ち手数が0か（docs/api.md 4節の順）
  function settle(next, events) {
    if (!next.board.blocks.length) {
      next.phase = 'clear';
      next.history = [];
      const { best, stage } = next.streak;
      events.push({ type: 'stageCleared', stage: next.stage, bestStreak: best, stageStreak: stage, shards: next.shards.stage });
      spinReel(next, events);
    } else if (next.movesLeft === 0) {
      next.phase = 'stuck';
      events.push({ type: 'stuck', items: usableItems(next) });
    }
    return { state: next, events };
  }

  // 引く・タップの結果を state に入れる。出たられんぞくが1増え、出さずに置いたら0に戻る
  function finish(state, result, changes) {
    const { rules } = Dopa.config;
    const { now, best, stage } = state.streak;
    const n = result.out ? now + 1 : 0;
    const events = withStreak(result.steps, n);
    if (!result.out && now >= 2) events.push({ type: 'streakBroken', count: now });
    const streak = { now: n, best: Math.max(best, n), stage: Math.max(stage, n) };
    const next = advance(state, result, Object.assign({ streak }, changes));
    if (countsMoves(state)) {
      changeMoves(next, events, -1, 'move');
      if (result.out && n % rules.bigEvery === 0) changeMoves(next, events, rules.refund, 'streak');
    }
    return settle(next, events);
  }

  function doMove(state, action) {
    const result = Dopa.board.move(state.board, action.id, action.to);
    if (result.error) return reject(state, result.error);
    const changes = { movesUsed: state.movesUsed + 1 };
    if (countsMoves(state)) {
      const { board, movesUsed, movesLeft, streak, shards } = state;
      changes.history = state.history.concat({ board, movesUsed, movesLeft, streak, shards }).slice(-Dopa.config.rules.undoDepth);
    }
    return finish(state, result, changes);
  }

  // タップはドパモードだけ（手数を数えない）
  function doTap(state, action) {
    const result = Dopa.board.tap(state.board, action.id);
    if (result.error) return reject(state, result.error);
    if (result.blocked) return { state, events: [{ type: 'tapBlocked', id: action.id, blockers: result.blockers }] };
    return finish(state, result, {});
  }

  function doItem(state, action) {
    const { item, x, y } = action;
    const kind = Dopa.util.find(Dopa.config.items, item);
    if (!kind || !canUse(state, item)) return reject(state, 'noItem');
    const result = Dopa.board.useItem(state.board, item, { x, y, dir: action.dir });
    if (result.error) return reject(state, result.error);
    const items = Object.assign({}, state.items);
    if (!isInfinite(state)) items[item] -= 1;
    const next = advance(state, result, { items, phase: 'play', history: [] }); // アイテムのあとは取り消せない
    const used = { type: 'itemUsed', item, x, y, dir: kind.dirs ? action.dir : null, left: leftOf(next, item) };
    const events = [used].concat(Array.from(result.steps));
    if (state.phase === 'stuck') changeMoves(next, events, kind.stuckMoves, 'item');
    return settle(next, events);
  }

  // 直前の1手（move）を、手数ごと戻す
  function doUndo(state) {
    if (!state.history.length) return reject(state, 'noUndo');
    const before = state.history[state.history.length - 1];
    const next = Object.assign({}, state, before, { phase: 'play', history: state.history.slice(0, -1) });
    const events = [{ type: 'undone' }];
    const delta = before.movesLeft - state.movesLeft;
    if (delta) events.push({ type: 'movesChanged', left: next.movesLeft, delta, reason: 'undo' }); // 1手戻った手なら、数は変わらない
    return { state: next, events };
  }

  function endRun(state, reason, shards) {
    const next = Object.assign({}, state, { phase: 'result', reason, history: [], reel: null, shards });
    return { state: next, events: [{ type: 'runEnded', cleared: isCleared(next), stage: next.stage, shards: shards.run, reason }] };
  }

  const isCleared = (state) => state.reason === 'allClear';

  // 途中で終わる。その面で消した分のかけらは、リールなしの等倍で入る（企画書7節）
  function doGiveUp(state) {
    const { stage, run } = state.shards;
    return endRun(state, state.phase === 'stuck' ? 'noMoves' : 'giveUp', { stage, run: run + stage });
  }

  function doNext(state) {
    if (state.stage >= state.stages) return endRun(state, 'allClear', state.shards);
    const stage = state.stage + 1;
    const next = Object.assign({}, state, {
      phase: 'play',
      stage,
      board: boardOf(state.mode, state.boards[stage - 1]),
      streak: { now: state.streak.now, best: state.streak.best, stage: 0 },
      shards: { stage: 0, run: state.shards.run },
      reel: null,
    });
    const events = [{ type: 'stageStarted', stage, stages: state.stages }];
    const lack = Dopa.config.rules.minStageMoves - state.movesLeft;
    if (countsMoves(state) && lack > 0) changeMoves(next, events, lack, 'refill');
    return { state: next, events };
  }

  const HANDLERS = { move: doMove, tap: doTap, item: doItem, undo: doUndo, giveUp: doGiveUp, next: doNext };

  // いまの局面とモードで受け付ける操作の種類（docs/api.md 4節の表）。
  // アイテムの残りは doItem、戻せる手があるかは doUndo が見る
  function accepts(state) {
    if (state.phase === 'play') return state.mode === 'dopa' ? ['move', 'tap', 'item', 'giveUp'] : ['move', 'item', 'undo', 'giveUp'];
    if (state.phase === 'stuck') return ['item', 'undo', 'giveUp'];
    if (state.phase === 'clear') return ['next'];
    return [];
  }

  // いま使えるアイテムの key
  function usableItems(state) {
    if (!accepts(state).includes('item')) return [];
    return Dopa.config.items.filter(({ key }) => canUse(state, key)).map(({ key }) => key);
  }

  const canUndo = (state) => accepts(state).includes('undo') && state.history.length > 0;

  function apply(state, action) {
    const type = action && action.type;
    if (!accepts(state).includes(type)) return reject(state, 'phase');
    return HANDLERS[type](state, action);
  }

  // いま出せる操作（マスとブロックを選ぶ前の形）
  function actions(state) {
    const out = [];
    for (const type of accepts(state)) {
      if (type === 'item') for (const item of usableItems(state)) out.push({ type, item });
      else if (type !== 'undo' || canUndo(state)) out.push({ type });
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // 画面が読む形（docs/api.md 7節）
  // -------------------------------------------------------------------------
  function view(state) {
    const { version, runs, colors, items } = Dopa.config;
    const { mode, phase, stage, stages, board, streak, shards, reel } = state;
    const markOf = (color) => Dopa.util.find(colors, color).mark;
    const blocksLeft = board.blocks.length;
    const usable = usableItems(state);
    return {
      phase,
      version,
      mode,
      modeLabel: runs[mode].label,
      stage,
      stages,
      board: {
        w: board.w,
        h: board.h,
        exits: board.exits.map((e) => ({ color: e.color, mark: markOf(e.color), side: e.side, at: e.at, len: e.len })),
        blocks: board.blocks.map((b) => ({ id: b.id, color: b.color, mark: markOf(b.color), x: b.x, y: b.y, w: b.w, h: b.h })),
      },
      blocksLeft,
      moves: { used: state.movesUsed, left: state.movesLeft },
      canUndo: canUndo(state),
      items: items.map((item) => ({
        key: item.key,
        label: mode === 'dopa' ? item.labelKana : item.label,
        left: leftOf(state, item.key),
        infinite: isInfinite(state),
        usable: usable.includes(item.key),
        addMoves: phase === 'stuck' ? item.stuckMoves : 0,
      })),
      streak: { now: streak.now, best: streak.best, stage: streak.stage },
      shards: { stage: shards.stage, run: shards.run },
      clear:
        phase === 'clear'
          ? { stage, bestStreak: streak.best, stageStreak: streak.stage, shards: shards.stage, reel: Object.assign({}, reel) }
          : null,
      result:
        phase === 'result'
          ? {
              cleared: isCleared(state),
              reason: state.reason,
              stage,
              stages,
              blocksLeft,
              bestStreak: streak.best,
              movesUsed: state.movesUsed,
              shards: shards.run,
            }
          : null,
    };
  }

  Dopa.engine = { create, apply, view, actions };
})(typeof globalThis !== 'undefined' ? globalThis : this);
