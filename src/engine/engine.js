'use strict';
// 進行の層。1回のプレイの状態と操作（docs/api.md 3.2節〜7節、企画書2・5・6・7節）。Dopa.engine。
//
// 知っているのは、モード・面・れんぞく・連発・面ごとの手数・アイテムの残り・取り消し・評価とスコア・かけら・局面。
// マスの上の規則は必ず Dopa.board を呼ぶ。
// 純粋な関数：DOM、localStorage、Date.now()、Math.random() に触らない。
// apply は渡された state を書き換えず、新しい state とイベントを返す（変わらないところは共有する）。
//
// 乱数を引く順（変えると見本が全部変わる。docs/api.md 3.2節）：
//   島の回（create({ island })）は、面ごとに盤が決まっているので、create では引かない。
//   island を省いた前の形の回（T-505 で消す）は、create で1面ずつ、盤 → 左右の反転 → 色の入れ替え。
//   そのあとは、評価でアイテムがもらえるときに、その種類を1回だけ。ほかでは引かない（評価に運はない）

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const STATE_VERSION = 5; // state の形の版。形を変えたら上げる（docs/api.md 8節）

  const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

  const isInfinite = (state) => Boolean(Dopa.config.runs[state.mode].infiniteItems);

  // 手数を数えるか（ドパモードは数えない。movesLeft が null）
  const countsMoves = (state) => state.movesLeft !== null;

  // 残りの数。無限なら null
  const leftOf = (state, key) => (isInfinite(state) ? null : state.items[key]);

  const canUse = (state, key) => isInfinite(state) || state.items[key] > 0;

  const totalItems = (state) => Dopa.config.items.reduce((sum, { key }) => sum + state.items[key], 0);

  // -------------------------------------------------------------------------
  // 始める
  // -------------------------------------------------------------------------
  const dataOf = (mode, id) => Dopa.boards[mode].find((data) => data.id === id);

  // 回の面の並び。島の回なら、その島の10面。島の番号がなければ、前の形（8面・5面）
  const stagesOf = (mode, island) => (island === undefined ? Dopa.config.runs[mode].stages : Dopa.config.islands[island - 1][mode]);

  // その面の入っている半分の、始めの面（1か、セーブポイント。docs/api.md 11.1節）
  const halfStart = (stage) => Dopa.util.groupStart(stage, Dopa.config.halfStages);

  // セーブポイントか。通常の島の回の、1面めでない半分の始め
  const isSavePoint = ({ mode, island, stage }) => island !== undefined && mode === 'normal' && stage > 1 && halfStart(stage) === stage;

  // 1〜max の番号。範囲の外は1
  const numberIn = (value, max) => (Number.isInteger(value) && value >= 1 && value <= max ? value : 1);

  // その面に出せる盤か（企画書6節「通常の8面」の表の条件）
  function fits(data, stage) {
    const [min, max] = stage.setups;
    return data.w === stage.w && data.h === stage.h && data.exits.length === stage.colors && data.setups >= min && data.setups <= max;
  }

  // 見本のために直に決めた盤の id を、面の順に count 個（null と足りない分は null。知らない id は例外。H-013）
  function namedBoards(mode, count, given) {
    const named = Array.from({ length: count }, (_, i) => (given && given[i]) || null);
    for (const id of named) if (id !== null && !dataOf(mode, id)) throw new Error('from.boards：' + mode + ' に ' + id + ' という盤はない');
    return named;
  }

  // データのままの盤（反転も色の入れ替えもしない）
  const asIs = (id) => ({ id, flip: false, colors: null });

  // 島の回の盤。面ごとに決まっている（docs/api.md 11.2節）
  function islandBoards(mode, island, given) {
    const ids = Dopa.boards.islands[island - 1][mode];
    return namedBoards(mode, ids.length, given).map((id, i) => asIs(id || ids[i]));
  }

  // 前の形の回で、面の順に出す盤 [{ id, flip, colors }]。同じ盤は2度出さない。
  // 名前を書いた盤（given）はデータのまま出すが、乱数を引く回数は変えない
  function drawBoards(rng, mode, given) {
    const { runs, colors } = Dopa.config;
    const names = Array.from(colors, (c) => c.key);
    const named = namedBoards(mode, runs[mode].stages.length, given);
    const used = named.filter((id) => id !== null);
    return runs[mode].stages.map((stage, i) => {
      const { id } = rng.pick(Dopa.boards[mode].filter((data) => fits(data, stage) && !used.includes(data.id)));
      const flip = rng.int(2) === 1;
      const mixed = rng.shuffle(names);
      if (named[i] !== null) return asIs(named[i]);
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

  // 面の始めの手数 ＝ その盤の最短手数 × movesRate（切り上げ。企画書6節「持ち手数」）。数えないモードは null
  function stageMoves(mode, { id }) {
    const { movesRate } = Dopa.config.runs[mode];
    if (!movesRate) return null;
    return Math.ceil(Dopa.util.round(dataOf(mode, id).par * movesRate, 6)); // 小数の誤差で1手増えないように、先に丸める
  }

  // 面の始めの形。盤と手数は決まりのまま、面の中だけの数は0から
  function enterStage(mode, boards, stage) {
    const plan = boards[stage - 1];
    return {
      phase: 'play',
      stage,
      board: boardOf(mode, plan),
      movesLeft: stageMoves(mode, plan), // この面の残りの手数。数えないモードは null
      combo: { now: 0, best: 0, outs: 0 }, // 連発（この面の中だけ）。outs は出した数
      points: 0, // この面の連発の点
      usedItem: false, // この面でアイテムを使ったか
      saved: false, // この面で、手数が0で止まってからアイテムで助かったか
      gift: null, // clear のあいだ、評価でもらったアイテム
      history: [], // 取り消しのための控え（MOVE_KEEPS か ITEM_KEEPS）。多くても rules.undoDepth 個
    };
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

  // options: { seed, mode, island, stage, startItems, progress, from: { stage, movesLeft, items, boards } }。
  // island は島の番号（省くと前の形の回）。stage は島の回の始める面で、通常は半分の始めだけ（ほかは1面めから）。
  // 着いた島・面かどうかは見ない（docs/api.md 11.4節）
  function create(options) {
    const { seed, mode: asked, from: given, island: islandAsked, stage: stageAsked, startItems: chosen, progress } = options || {};
    const from = given || {};
    const mode = typeof asked === 'string' && has(Dopa.config.runs, asked) ? asked : 'normal';
    const island = islandAsked === undefined ? undefined : numberIn(islandAsked, Dopa.config.islands.length);
    const stages = stagesOf(mode, island).length;
    const wanted = island === undefined ? 1 : numberIn(stageAsked, stages);
    const first = mode === 'dopa' || halfStart(wanted) === wanted ? wanted : 1;
    const stage = Dopa.util.clamp(Number.isInteger(from.stage) ? from.stage : first, 1, stages);
    const number = Dopa.rng.toSeed(seed === undefined ? 1 : seed);
    const rng = Dopa.rng.create(number);
    const boards = island === undefined ? drawBoards(rng, mode, from.boards) : islandBoards(mode, island, from.boards);
    const state = Object.assign(
      {
        v: STATE_VERSION,
        seed: number,
        rng: rng.save(),
        mode,
        stages,
        boards, // 面ごとの盤の割り当て
        items: startItems(chosenItems(mode, chosen, progress), from.items),
        movesUsed: 0,
        streak: { now: 0, best: 0 }, // れんぞく（面をまたいで続く）。best はこの回の最高
        shards: { stage: 0, run: 0 }, // かけら。stage はいまの面で消した分（倍率の前）、run は回に入った分
        rated: [], // 消し切った面の [{ stage, grade, score }]（面の順）
        reason: null, // result で終わり方（runEnded の reason）
      },
      island === undefined ? {} : { island }, // 島の番号。前の形の回にはない
      enterStage(mode, boards, stage),
    );
    if (countsMoves(state) && Number.isInteger(from.movesLeft) && from.movesLeft >= 1) state.movesLeft = from.movesLeft;
    return state;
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

  // その評価の条件 rule に当てはまるか。share は割合（%）
  function meets(rule, share, state) {
    if (!rule || (rule.noItem && state.usedItem)) return false;
    if (rule.min !== undefined) return share >= rule.min;
    if (rule.maxLeft !== undefined) return state.movesLeft <= rule.maxLeft || (Boolean(rule.orStuck) && state.saved);
    return true;
  }

  // 消し切った面の評価とスコア（企画書5節。docs/api.md 3.2節「連発・評価・スコア」の表）
  function rate(state) {
    const { rating, score } = Dopa.config;
    const { mode, stage, combo, movesLeft, points } = state;
    const counts = countsMoves(state);
    const plan = state.boards[stage - 1];
    const movesStart = stageMoves(mode, plan);
    const comboShare = combo.outs ? combo.best / combo.outs : 0;
    let movesShare = null;
    if (counts) {
      const spare = movesStart - dataOf(mode, plan.id).par;
      movesShare = spare > 0 ? Dopa.util.clamp(movesLeft / spare, 0, 1) : 1;
    }
    const share = Dopa.util.round((counts ? (comboShare + movesShare) / 2 : comboShare) * 100, 6); // 境目がずれないように、先に丸める
    const { key, label, multiplier, stars, crown } = rating.grades.find((g) => meets(g[mode], share, state));
    const moves = counts ? movesLeft * score.perMove : 0;
    const shards = state.shards.stage;
    const out = {
      stage,
      bestStreak: state.streak.best,
      grade: key,
      label,
      combo: combo.best,
      outs: combo.outs,
      comboShare,
      movesLeft,
      movesStart,
      movesShare,
      points: { combo: points, moves },
      score: points + moves,
      item: state.gift,
      shards,
      multiplier,
      gained: shards * multiplier,
    };
    return state.island === undefined ? out : Object.assign(out, { stars, crown: Boolean(crown) }); // ★は島の回だけ
  }

  // 面を消し切った（next は書き換えてよい新しい state）。評価でもらうアイテムも、ここで決まる
  function clearStage(next, events) {
    const { items, rules, rating } = Dopa.config;
    next.phase = 'clear';
    next.history = [];
    events.push({ type: 'stageCleared', stage: next.stage, bestStreak: next.streak.best, shards: next.shards.stage });
    const { grade, score, gained } = rate(next);
    if (countsMoves(next) && grade === rating.itemFor && totalItems(next) < rules.maxItems) {
      const rng = Dopa.rng.create(next.rng);
      next.gift = rng.pick(items).key;
      next.rng = rng.save();
      next.items = Object.assign({}, next.items, { [next.gift]: next.items[next.gift] + 1 });
    }
    next.rated = next.rated.concat({ stage: next.stage, grade, score });
    next.shards = { stage: next.shards.stage, run: next.shards.run + gained };
    events.push(Object.assign({ type: 'stageRated' }, rate(next)));
  }

  // 回のスコア。途中で終わった面は、連発の点だけを足す
  function runScore(state) {
    const sum = state.rated.reduce((total, { score }) => total + score, 0);
    return state.phase === 'result' && !isCleared(state) ? sum + state.points : sum;
  }

  // 盤の規則が返した steps に、れんぞくの数 n と、連発の数・点を付ける（docs/api.md 6節の blockOut）
  function withCounts(steps, n, combo, points) {
    const big = n % Dopa.config.rules.bigEvery === 0;
    return Array.from(steps, (step) => (step.type === 'blockOut' ? Object.assign({}, step, { n, big, combo, points }) : step));
  }

  // 盤の規則のあと、手数を決めるまで（next は新しい state）。消したマスの数が、そのままかけらになる
  function advance(state, result, changes) {
    const next = Object.assign({}, state, changes, { board: result.board });
    const cells = result.steps.reduce((sum, s) => (s.type === 'blockOut' || s.type === 'blockBroken' ? sum + s.w * s.h : sum), 0);
    next.shards = { stage: state.shards.stage + cells, run: state.shards.run };
    return next;
  }

  // 手数を決めたあと：消し切ったか → もう消し切れないか → 手数が0か（docs/api.md 4節の順）
  function settle(next, events) {
    const { board, movesLeft, items } = next;
    if (!board.blocks.length) clearStage(next, events);
    else if (countsMoves(next)) {
      // 終わりにするのは、確かに false のときだけ（true も null も、まだできる。D-048）
      if (Dopa.judge.canClear(board, movesLeft, items) === false) {
        next.phase = 'over';
        events.push({ type: 'hopeless', left: movesLeft, blocksLeft: board.blocks.length, items: heldItems(next), canUndo: canUndo(next), need: Dopa.judge.need(board) });
      } else if (movesLeft === 0) {
        next.phase = 'stuck';
        events.push({ type: 'stuck', items: heldItems(next), helps: Dopa.judge.helps(board, items) });
      }
    }
    return { state: next, events };
  }

  // 余裕 ＝ 残りの手数 − 残りのブロック。出した手では変わらず、置き直すと1減る。数えないモードは null
  const spareOf = (state) => (countsMoves(state) ? state.movesLeft - state.board.blocks.length : null);

  // 手数の警告の強さ（0〜2。config.warn）。間に合ったあとと、回が終わったあとは0
  function warnLevel(state) {
    if (!countsMoves(state) || state.phase === 'clear' || state.phase === 'result') return 0;
    return Dopa.config.warn.spare.filter((most) => spareOf(state) <= most).length;
  }

  // 引く・タップの結果を state に入れる。出たられんぞくと連発が1増え、出さずに置いたら0に戻る
  function finish(state, result, changes) {
    const { streak, combo } = state;
    const n = result.out ? streak.now + 1 : 0;
    const c = result.out ? combo.now + 1 : 0;
    const points = Dopa.config.score.perOut * c;
    const events = withCounts(result.steps, n, c, points);
    if (!result.out && streak.now >= 2) events.push({ type: 'streakBroken', count: streak.now });
    const counts = {
      streak: { now: n, best: Math.max(streak.best, n) },
      combo: { now: c, best: Math.max(combo.best, c), outs: combo.outs + (result.out ? 1 : 0) },
      points: state.points + points,
    };
    const next = advance(state, result, Object.assign(counts, changes));
    if (countsMoves(state)) changeMoves(next, events, -1, 'move');
    settle(next, events);
    // 手数の警告は、出さずに置いて、まだ続けられるときだけ（続けて消しているあいだは、何も言わない。D-050）
    const level = result.out || next.phase !== 'play' ? 0 : warnLevel(next);
    if (level) events.push({ type: 'movesLow', left: next.movesLeft, blocksLeft: next.board.blocks.length, spare: spareOf(next), level });
    return { state: next, events };
  }

  // 取り消しの控えに入れるもの。move で変わるものと、over になったアイテムで変わるもの（使う前の控えも、いっしょに戻す）
  const MOVE_KEEPS = ['board', 'movesUsed', 'movesLeft', 'streak', 'combo', 'points', 'shards'];
  const ITEM_KEEPS = MOVE_KEEPS.concat('items', 'usedItem', 'saved', 'phase', 'history');
  const keep = (state, keys) => Object.fromEntries(keys.map((key) => [key, state[key]]));

  function doMove(state, action) {
    const result = Dopa.board.move(state.board, action.id, action.to);
    if (result.error) return reject(state, result.error);
    const changes = { movesUsed: state.movesUsed + 1 };
    if (countsMoves(state)) changes.history = state.history.concat(keep(state, MOVE_KEEPS)).slice(-Dopa.config.rules.undoDepth);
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
    const stuck = state.phase === 'stuck';
    const next = advance(state, result, { items, phase: 'play', history: [keep(state, ITEM_KEEPS)], usedItem: true, saved: state.saved || stuck });
    const used = { type: 'itemUsed', item, x, y, dir: kind.dirs ? action.dir : null, left: leftOf(next, item) };
    const events = [used].concat(Array.from(result.steps));
    if (stuck) changeMoves(next, events, kind.stuckMoves, 'item');
    settle(next, events);
    if (next.phase !== 'over') next.history = []; // アイテムを取り消せるのは、それで「ここまで！」になったときだけ（D-053）
    return { state: next, events };
  }

  // 直前の1手（move）か、over になったアイテムを、手数ごと戻す。アイテムの控えには、使う前の局面と控えも入っている
  function doUndo(state) {
    if (!state.history.length) return reject(state, 'noUndo');
    const before = state.history[state.history.length - 1];
    const next = Object.assign({}, state, { phase: 'play', history: state.history.slice(0, -1) }, before);
    const delta = before.movesLeft - state.movesLeft;
    return { state: next, events: [{ type: 'undone' }, { type: 'movesChanged', left: next.movesLeft, delta, reason: 'undo' }] };
  }

  function endRun(state, reason, shards) {
    const next = Object.assign({}, state, { phase: 'result', reason, history: [], gift: null, shards });
    const event = { type: 'runEnded', cleared: isCleared(next), stage: next.stage, shards: shards.run, score: runScore(next), reason };
    return { state: next, events: [event] };
  }

  const isCleared = (state) => state.reason === 'allClear';

  // 途中で終わる。その面で消した分のかけらは、等倍で入る（企画書7節）
  function doGiveUp(state) {
    const { stage, run } = state.shards;
    const reason = { stuck: 'noMoves', over: 'hopeless' }[state.phase] || 'giveUp';
    return endRun(state, reason, { stage, run: run + stage });
  }

  // stage の面に入る。changes は、面をまたいで変わるもの
  function startStage(state, stage, changes) {
    const next = Object.assign({}, state, enterStage(state.mode, state.boards, stage), changes);
    return { state: next, events: [{ type: 'stageStarted', stage, stages: state.stages, moves: next.movesLeft }] };
  }

  // 次の面へ。手数の残りは持ち越さない。れんぞくは続く
  function doNext(state) {
    if (state.stage >= state.stages) return endRun(state, 'allClear', state.shards);
    const { state: next, events } = startStage(state, state.stage + 1, { shards: { stage: 0, run: state.shards.run } });
    return { state: next, events: isSavePoint(next) ? events.map((e) => Object.assign({}, e, { save: true })) : events };
  }

  // 結果から、着いた面を選んで遊び直す（ドパモードだけ。企画書6節「面を選んでやり直す」。D-043）。
  // 盤は同じ。選んだ面より前の評価とスコアは残し、れんぞく・手数・かけらは、新しい分だけを0から数える
  function replay(state, stage) {
    const reached = Number.isInteger(stage) && stage >= 1 && stage <= state.stage;
    if (state.mode !== 'dopa' || state.phase !== 'result' || !reached) return reject(state, 'phase');
    return startStage(state, stage, {
      movesUsed: 0,
      streak: { now: 0, best: 0 },
      shards: { stage: 0, run: 0 },
      rated: state.rated.filter((r) => r.stage < stage),
      reason: null,
    });
  }

  const HANDLERS = { move: doMove, tap: doTap, item: doItem, undo: doUndo, giveUp: doGiveUp, next: doNext };

  // いまの局面とモードで受け付ける操作の種類（docs/api.md 4節の表）。
  // アイテムの残りは doItem、戻せる手があるかは doUndo が見る
  function accepts(state) {
    if (state.phase === 'play') return state.mode === 'dopa' ? ['move', 'tap', 'item', 'giveUp'] : ['move', 'item', 'undo', 'giveUp'];
    if (state.phase === 'stuck') return ['item', 'undo', 'giveUp'];
    if (state.phase === 'over') return ['undo', 'giveUp'];
    if (state.phase === 'clear') return ['next'];
    return [];
  }

  // 残っているアイテムの key と、そのうち、いまの局面で使えるもの
  const heldItems = (state) => Dopa.config.items.filter(({ key }) => canUse(state, key)).map(({ key }) => key);
  const usableItems = (state) => (accepts(state).includes('item') ? heldItems(state) : []);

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
    const { version, runs, islands, colors, items } = Dopa.config;
    const { mode, island, phase, stage, stages, board, streak, shards, rated } = state;
    const markOf = (color) => Dopa.util.find(colors, color).mark;
    const blocksLeft = board.blocks.length;
    const usable = usableItems(state);
    const helps = phase === 'stuck' ? Dopa.judge.helps(board, state.items) : [];
    const done = rated.find((r) => r.stage === stage); // いまの面を消し切ったあとだけ
    const out = {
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
      moves: {
        used: state.movesUsed,
        left: state.movesLeft,
        start: stageMoves(mode, state.boards[stage - 1]),
        spare: spareOf(state),
        level: warnLevel(state),
        need: phase === 'over' ? Dopa.judge.need(board) : null, // 「ここまで！」のわけ：確かに要る手数
      },
      canUndo: canUndo(state),
      items: items.map((item) => ({
        key: item.key,
        label: mode === 'dopa' ? item.labelKana : item.label,
        left: leftOf(state, item.key),
        infinite: isInfinite(state),
        usable: usable.includes(item.key),
        addMoves: phase === 'stuck' ? item.stuckMoves : 0,
        helps: helps.includes(item.key),
      })),
      streak: { now: streak.now, best: streak.best },
      combo: Object.assign({}, state.combo),
      score: { stage: done ? done.score : state.points, run: runScore(state) },
      shards: { stage: shards.stage, run: shards.run },
      clear: phase === 'clear' ? rate(state) : null,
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
              score: runScore(state),
              grades: rated.map((r) => r.grade),
            }
          : null,
    };
    if (island === undefined) return out;
    // 失敗したとき、始め直す面。失敗のないドパモードと、クリアした回は null
    if (out.result) out.result.restart = mode === 'normal' && !out.result.cleared ? halfStart(stage) : null;
    return Object.assign(out, { island, islandLabel: islands[island - 1].label, islands: islands.length });
  }

  Dopa.engine = { create, apply, view, actions, replay };
})(typeof globalThis !== 'undefined' ? globalThis : this);
