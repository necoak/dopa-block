'use strict';
// 進行の層。1回のプレイの状態と操作（docs/api.md 3.2節〜7節、企画書2・6・7節）。Dopa.engine。
//
// 知っているのは、モード・面・れんぞく・手数・アイテムの残り・局面。マスの上の規則は必ず Dopa.board を呼ぶ。
// 純粋な関数：DOM、localStorage、Date.now()、Math.random() に触らない。
// apply は渡された state を書き換えず、新しい state とイベントを返す（変わらないところは共有する）。
//
// いまは手ざわりの試作（M1）の範囲：config.trial の盤を順に出す。持ち手数の上限・取り消し・「おわる」・
// ロケット・ドパリール・かけら・保存は M2 から（docs/api.md の【M1】の印のないもの）。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const STATE_VERSION = 2; // state の形の版。形を変えたら上げる（docs/api.md 8節）

  const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

  // いまの回で使えるアイテムの種類（config.items の並び順）。M1 は、試作の通常で持つものだけ
  function itemKinds() {
    const { items, trial } = Dopa.config;
    return items.filter((item) => trial.normal.items.includes(item.key));
  }

  const isInfinite = (state) => Boolean(Dopa.config.runs[state.mode].infiniteItems);

  // 残りの数。無限なら null
  const leftOf = (state, key) => (isInfinite(state) ? null : state.items[key]);

  const canUse = (state, key) => isInfinite(state) || state.items[key] > 0;

  function boardOf(mode, stage) {
    const id = Dopa.config.trial[mode].boards[stage - 1];
    return Dopa.board.fromData(Dopa.boards[mode].find((data) => data.id === id));
  }

  // -------------------------------------------------------------------------
  // 始める
  // -------------------------------------------------------------------------
  // 始めに持つアイテム { hammer: 1, bomb: 1 }。from.items は、見本のために数を直に決める（書かなかったものは 0）
  function startItems(mode, given) {
    const list = Dopa.config.trial[mode].items || [];
    const out = {};
    for (const { key } of itemKinds()) {
      if (!given) out[key] = list.filter((k) => k === key).length;
      else out[key] = Number.isInteger(given[key]) && given[key] > 0 ? given[key] : 0;
    }
    return out;
  }

  // options: { seed, mode, from: { stage, items } }
  function create(options) {
    const { seed, mode: asked, from } = options || {};
    const mode = typeof asked === 'string' && has(Dopa.config.runs, asked) ? asked : 'normal';
    const stages = Dopa.config.trial[mode].boards.length;
    const start = from && Number.isInteger(from.stage) ? from.stage : 1;
    const stage = Dopa.util.clamp(start, 1, stages);
    const number = Dopa.rng.toSeed(seed === undefined ? 1 : seed);
    return {
      v: STATE_VERSION,
      seed: number,
      rng: Dopa.rng.create(number).save(), // M1 では引かない
      mode,
      phase: 'play',
      stage,
      stages,
      board: boardOf(mode, stage),
      items: startItems(mode, from && from.items),
      movesUsed: 0,
      streak: { now: 0, best: 0 }, // れんぞく。面をまたいで続く。best はこの回の最高
      cleared: null, // result で true ／ false
    };
  }

  // -------------------------------------------------------------------------
  // 操作
  // -------------------------------------------------------------------------
  function reject(state, reason) {
    return { state, events: [{ type: 'rejected', reason }] };
  }

  // 盤の規則が返した結果（{ board, steps }）を state に入れる。events は、ここまでに起きたイベント。
  // 決める順は docs/api.md 4節：盤の規則 → 手数 → 消し切ったか
  function settle(state, result, events, changes) {
    const next = Object.assign({}, state, changes, { board: result.board });
    if (!next.board.blocks.length) {
      next.phase = 'clear';
      events.push({ type: 'stageCleared', stage: next.stage, bestStreak: next.streak.best });
    }
    return { state: next, events };
  }

  // 引く・タップの結果に、れんぞくを付ける（docs/api.md 3.2節「れんぞく」の表）。
  // 出たら1増え、出さずに置いたら0に戻る
  function withStreak(state, result) {
    const { now, best } = state.streak;
    const n = result.out ? now + 1 : 0;
    const big = n % Dopa.config.rules.bigEvery === 0;
    const events = Array.from(result.steps, (step) => (step.type === 'blockOut' ? Object.assign({}, step, { n, big }) : step));
    if (!result.out && now >= 2) events.push({ type: 'streakBroken', count: now });
    return { events, streak: { now: n, best: Math.max(best, n) } };
  }

  function doMove(state, action) {
    const result = Dopa.board.move(state.board, action.id, action.to);
    if (result.error) return reject(state, result.error);
    const { events, streak } = withStreak(state, result);
    return settle(state, result, events, { streak, movesUsed: state.movesUsed + 1 });
  }

  function doTap(state, action) {
    const result = Dopa.board.tap(state.board, action.id);
    if (result.error) return reject(state, result.error);
    if (result.blocked) return { state, events: [{ type: 'tapBlocked', id: action.id, blockers: result.blockers }] };
    const { events, streak } = withStreak(state, result);
    return settle(state, result, events, { streak });
  }

  function doItem(state, action) {
    const { item, x, y } = action;
    if (!itemKinds().some((kind) => kind.key === item) || !canUse(state, item)) return reject(state, 'noItem');
    const result = Dopa.board.useItem(state.board, item, { x, y });
    if (result.error) return reject(state, result.error);
    const items = Object.assign({}, state.items);
    if (!isInfinite(state)) items[item] -= 1;
    const left = isInfinite(state) ? null : items[item];
    // dir はロケットの向き（M2）。ほかのアイテムにはない
    const used = { type: 'itemUsed', item, x, y, dir: null, left };
    return settle(state, result, [used].concat(Array.from(result.steps)), { items });
  }

  function doNext(state) {
    if (state.stage < state.stages) {
      const stage = state.stage + 1;
      const next = Object.assign({}, state, { phase: 'play', stage, board: boardOf(state.mode, stage) });
      return { state: next, events: [{ type: 'stageStarted', stage, stages: state.stages }] };
    }
    const next = Object.assign({}, state, { phase: 'result', cleared: true });
    return { state: next, events: [{ type: 'runEnded', cleared: true, stage: state.stage, reason: 'allClear' }] };
  }

  const HANDLERS = { move: doMove, tap: doTap, item: doItem, next: doNext };

  // いまの局面とモードで受け付ける操作の種類（docs/api.md 4節の表）。アイテムの残りは doItem が見る
  function accepts(state) {
    if (state.phase === 'play') return state.mode === 'dopa' ? ['move', 'tap', 'item'] : ['move', 'item'];
    if (state.phase === 'clear') return ['next'];
    return [];
  }

  function apply(state, action) {
    const type = action && action.type;
    if (!accepts(state).includes(type)) return reject(state, 'phase');
    return HANDLERS[type](state, action);
  }

  // いま出せる操作（マスとブロックを選ぶ前の形）
  function actions(state) {
    const out = [];
    for (const type of accepts(state)) {
      if (type !== 'item') out.push({ type });
      else for (const { key } of itemKinds()) if (canUse(state, key)) out.push({ type, item: key });
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // 画面が読む形（docs/api.md 7節）
  // -------------------------------------------------------------------------
  function view(state) {
    const { version, runs, colors } = Dopa.config;
    const { mode, phase, stage, stages, board, streak } = state;
    const markOf = (color) => Dopa.util.find(colors, color).mark;
    const blocksLeft = board.blocks.length;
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
      moves: { used: state.movesUsed, left: null }, // left は M2（M1 は数えない）
      canUndo: false, // M2
      items: itemKinds().map((item) => ({
        key: item.key,
        label: mode === 'dopa' ? item.labelKana : item.label,
        left: leftOf(state, item.key),
        infinite: isInfinite(state),
        usable: phase === 'play' && canUse(state, item.key),
      })),
      streak: { now: streak.now, best: streak.best },
      shards: { stage: 0, run: 0 }, // M2
      clear: phase === 'clear' ? { stage, bestStreak: streak.best } : null,
      result:
        phase === 'result'
          ? { cleared: state.cleared, stage, stages, blocksLeft, bestStreak: streak.best, movesUsed: state.movesUsed }
          : null,
    };
  }

  Dopa.engine = { create, apply, view, actions };
})(typeof globalThis !== 'undefined' ? globalThis : this);
