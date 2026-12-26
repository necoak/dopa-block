'use strict';
// 通しプレイの道具（持ち主：qa）。play.test.js（ふだんの回数）と long.js（1万回。node tools/gate.mjs --long）が同じ確かめを使う。
// 期待値は企画書 docs/game-design.md の3〜7節から（変わりうる数は ./design.js が企画書から読む）。呼び方は docs/api.md 3〜7節。
// 盤の形・当たる範囲・手数・連発・評価・スコア・かけらは、このファイルで数える（実装の数え方を写さない）。
// ★（docs/stage-plan.md 4節）と、始め直す面（同 3節。前半は1面め、後半は6面め）も同じ（T-505）。

const assert = require('node:assert/strict');
const D = require('./design.js');
const G = require('./grid.js');
const { solve } = require('./solver.js');

// 始めの盤の解き方（実装と関係のない数え方。./grid.js）。盤ごとに1回だけ解く
const solved = new Map();
function answerOf(data) {
  if (!solved.has(data.id)) {
    const found = G.solve(G.load(data));
    assert.ok(found, `${data.id}：解けない`);
    solved.set(data.id, found);
  }
  return solved.get(data.id);
}

// エンジンを渡して使う（テストファイルごとに読み込んだものを使う）
// lineEvery・needEvery：時間のかかる答え合わせ（「ここまで！」は本当か・need は多すぎないか）を、何回に1回するか。
// ふだんの play.test.js は間引き、long.js は「ここまで！」を毎回確かめる
module.exports = function harness(Dopa, { lineEvery = 1, needEvery = 4 } = {}) {
const B = Dopa.board;
const E = Dopa.engine;

const T = require('./truth.js')(Dopa);
const plain = (v) => structuredClone(v);
const heldOf = (items) => Object.keys(items).filter((k) => items[k] > 0);
// 1回で壊せる数の、決して超えない上限（ハンマー1個、バクダン 3×3、ロケット1列）
const cover = { hammer: () => 1, bomb: () => 9, rocket: (b) => Math.max(b.w, b.h) };
// どう指しても足りないと、数だけで言えるか：残りのブロック ＞ 手数 ＋ アイテムごとの（増える3手 ＋ 壊せる数）
const surelyLost = (board, left, items) =>
  board.blocks.length > heldOf(items).reduce((sum, k) => sum + items[k] * (D.STUCK_MOVES + cover[k](board)), left);
const covers = (k, x, y) => x >= k.x && x < k.x + k.w && y >= k.y && y < k.y + k.h;
const same = (a, b) => a.id === b.id && a.color === b.color && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

// 盤が壊れていないこと：はみ出さない、重ならない、id が重ならない
function checkShape(board, label) {
  const cells = new Set();
  const ids = new Set();
  for (const k of board.blocks) {
    if (ids.has(k.id)) assert.fail(`${label}：id ${k.id} が2つ`);
    ids.add(k.id);
    if (!(k.x >= 0 && k.y >= 0 && k.x + k.w <= board.w && k.y + k.h <= board.h)) assert.fail(`${label}：はみ出し ${k.id}`);
    for (let y = k.y; y < k.y + k.h; y += 1) {
      for (let x = k.x; x < k.x + k.w; x += 1) {
        const c = y * board.w + x;
        if (cells.has(c)) assert.fail(`${label}：重なり ${x},${y}`);
        cells.add(c);
      }
    }
  }
}

// 企画書7節の範囲：ハンマーは選んだブロック1個、バクダンは選んだマスを中心に 3×3、ロケットは選んだマスを通る横1列か縦1列
function hit(board, item, x, y, dir) {
  if (x < 0 || y < 0 || x >= board.w || y >= board.h) return [];
  let x0 = x;
  let x1 = x;
  let y0 = y;
  let y1 = y;
  if (item === 'bomb') [x0, x1, y0, y1] = [x - 1, x + 1, y - 1, y + 1];
  else if (item === 'rocket') {
    if (dir === 'row') [x0, x1] = [0, board.w - 1];
    else if (dir === 'col') [y0, y1] = [0, board.h - 1];
    else return [];
  }
  return Array.from(board.blocks)
    .filter((k) => k.x <= x1 && k.x + k.w - 1 >= x0 && k.y <= y1 && k.y + k.h - 1 >= y0)
    .map((k) => k.id);
}

// 盤の前後で、変わってよいブロックだけが変わったか。moved は動かした id（なければ null）、gone は消えた id
function checkOthers(before, after, moved, gone, label) {
  const left = new Map(Array.from(after.blocks, (k) => [k.id, k]));
  const removed = new Set(gone);
  if (left.size !== before.blocks.length - gone.length) assert.fail(`${label}：ブロックの数が合わない`);
  for (const k of before.blocks) {
    if (removed.has(k.id)) {
      if (left.has(k.id)) assert.fail(`${label}：消えたはずの ${k.id} が残っている`);
      continue;
    }
    const now = left.get(k.id);
    if (!now) assert.fail(`${label}：動かしていない ${k.id} が消えた`);
    if (k.id !== moved && !same(k, now)) assert.fail(`${label}：動かしていない ${k.id} が変わった`);
  }
}

const cellsGone = (board, ids) => Array.from(board.blocks).filter((k) => ids.includes(k.id)).reduce((n, k) => n + k.w * k.h, 0);
const blocksKey = (board) => JSON.stringify(plain(board.blocks).sort((a, b) => a.id - b.id));

const sumOf = (list) => list.reduce((n, r) => n + r.score, 0);
const total = (items) => Object.values(items).reduce((a, b) => a + b, 0);

// 1回の通し。state を持ち、操作のたびに、盤の変わり方と、ここで数え直した数を確かめる。
// 数え直す数は、企画書の文と表（./design.js）だけから作る。state は、面に出た盤の id（最短手数を引くため）だけを読む
function game(state, name, tally) {
  let s = state;
  let v = E.view(s);
  const mode = v.mode;
  const dopa = mode === 'dopa';
  const dataNow = () => Dopa.boards[mode].find((d) => d.id === s.boards[v.stage - 1].id);
  const startNow = () => (dopa ? null : D.startMovesOf(dataNow().par));
  // 面の中だけの数
  const fresh = () => ({ combo: { now: 0, best: 0, outs: 0 }, points: 0, usedItem: false, saved: false, stageShards: 0, done: null, over: false });
  // このファイルで数える数
  const me = {
    streak: 0, // 面をまたいで続く
    best: 0,
    left: v.moves.left,
    used: 0,
    run: 0,
    rated: [], // 消し切った面の { stage, grade, score }
    cleared: false,
    items: Object.fromEntries(v.items.map((i) => [i.key, i.left])),
    ...fresh(),
  };
  let back = null; // 取り消しで戻る先（直前の1手の前か、「ここまで！」になったアイテムの前。D-053）
  let ops = 0;
  const faces = new Map(); // 面 → 始めに出た盤（やり直しで、同じ盤が出ること）
  const faceKey = (board) => JSON.stringify(plain({ w: board.w, h: board.h, exits: board.exits, blocks: board.blocks }));
  faces.set(v.stage, faceKey(v.board));
  checkShape(v.board, name);
  assert.equal(v.moves.start, startNow(), `${name}：面の始めの手数`);

  // 画面が読む数が、数え直した数と同じ
  function checkView(label, ended) {
    const got = [v.streak.now, v.streak.best, v.combo.now, v.combo.best, v.combo.outs, v.moves.left, v.moves.used, v.moves.start];
    const want = [me.streak, me.best, me.combo.now, me.combo.best, me.combo.outs, me.left, me.used, startNow()];
    if (got.join() !== want.join()) assert.fail(`${label}：れんぞく・連発・手数 view ${got}、数えると ${want}`);
    if (v.shards.run !== me.run) assert.fail(`${label}：かけらの合計 view ${v.shards.run}、数えると ${me.run}`);
    if (v.shards.stage !== me.stageShards) assert.fail(`${label}：面のかけら view ${v.shards.stage}、数えると ${me.stageShards}`);
    for (const item of v.items) {
      if (item.left !== me.items[item.key]) assert.fail(`${label}：${item.key} view ${item.left}、数えると ${me.items[item.key]}`);
    }
    if (v.blocksLeft !== v.board.blocks.length) assert.fail(`${label}：残りの数`);
    // 「もう消し切れない」（over）になったかは、なった操作のときに、答えを確かめてある（me.over）
    const phase = ended ? 'result' : !v.blocksLeft ? 'clear' : me.over ? 'over' : !dopa && me.left === 0 ? 'stuck' : 'play';
    if (v.phase !== phase) assert.fail(`${label}：局面 ${v.phase}（こうなるはず ${phase}）`);
    if (v.canUndo !== Boolean(back && ['play', 'stuck', 'over'].includes(v.phase))) assert.fail(`${label}：canUndo ${v.canUndo}`);
    // 6節「手数の警告」：余裕 ＝ 残りの手数 − 残りのブロック。色は2段。消し切ったあとと、回が終わったあとは出さない
    const spare = dopa ? null : me.left - v.blocksLeft;
    const level = dopa || v.phase === 'clear' || v.phase === 'result' ? 0 : D.WARN.filter((most) => spare <= most).length;
    if (v.moves.spare !== spare || v.moves.level !== level) assert.fail(`${label}：余裕・段 view ${v.moves.spare}/${v.moves.level}、数えると ${spare}/${level}`);
    if ((v.phase === 'over') !== (v.moves.need !== null)) assert.fail(`${label}：need ${v.moves.need}（${v.phase}）`);
    for (const item of v.items) if (item.helps && v.phase !== 'stuck') assert.fail(`${label}：止まっていないのに helps`);
    if (me.left !== null && me.left < 0) assert.fail(`${label}：持ち手数が負`);
    for (const item of v.items) {
      if (item.addMoves !== (v.phase === 'stuck' ? D.STUCK_MOVES : 0)) assert.fail(`${label}：addMoves ${item.addMoves}`);
    }
    // 回のスコア ＝ 消し切った面の合計。途中で終わった面は、連発の点だけを足す
    const runScore = sumOf(me.rated) + (ended && !me.cleared ? me.points : 0);
    const stageScore = me.done ? me.done.score : me.points;
    if (v.score.stage !== stageScore || v.score.run !== runScore) {
      assert.fail(`${label}：スコア view ${v.score.stage}/${v.score.run}、数えると ${stageScore}/${runScore}`);
    }
    if (v.phase === 'clear') assert.deepEqual(plain(v.clear), me.done, `${label}：面の終わりの中身`);
    else if (v.clear !== null) assert.fail(`${label}：clear が残っている`);
    if (!ended) {
      if (v.result !== null) assert.fail(`${label}：result が入っている`);
      return;
    }
    assert.deepEqual(
      plain(v.result),
      {
        cleared: me.cleared,
        reason: s.reason,
        stage: v.stage,
        stages: v.stages,
        blocksLeft: v.blocksLeft,
        bestStreak: me.best,
        movesUsed: me.used,
        shards: me.run,
        score: runScore,
        grades: me.rated.map((r) => r.grade),
        // 失敗（通常でクリアしていない）なら、終わった面と同じ半分の始め（stage-plan.md 3節）
        restart: dopa || me.cleared ? null : v.stage > 5 ? 6 : 1,
      },
      `${label}：結果`,
    );
  }

  // 通常の move・item のあと：「もう消し切れない」と言ったら、本当にそうか。数だけで言える不能は、必ずそう言うか。
  // 止まったときに勧めないアイテムは、先に使っても届かないか。答えは ./truth.js（Dopa.judge を使わない）
  function checkJudge(label, events) {
    const lost = events.find((e) => e.type === 'hopeless');
    const stuck = events.find((e) => e.type === 'stuck');
    me.over = v.phase === 'over';
    if (dopa || !v.blocksLeft) {
      if (lost || stuck || me.over) assert.fail(`${label}：ドパモードか、消し切ったのに ${v.phase}`);
      return;
    }
    if (Boolean(lost) !== me.over || Boolean(stuck) !== (v.phase === 'stuck')) assert.fail(`${label}：局面 ${v.phase} と知らせが合わない`);
    if (surelyLost(v.board, me.left, me.items) && !me.over) assert.fail(`${label}：足りないのに ${v.phase}`);
    if (me.over) {
      tally.over = (tally.over || 0) + 1;
      if (tally.over % lineEvery === 0) {
        const line = T.line(v.board, me.left, me.items, 3000);
        if (Array.isArray(line)) assert.fail(`${label}：まだ消し切れるのに終わらせた ${JSON.stringify({ left: me.left, items: me.items, board: plain(v.board), line })}`);
        if (line === false) tally.overChecked = (tally.overChecked || 0) + 1;
      }
      // 知らせの中身。need は、確かに要る手数：残りの手数より多く、本当に要る数（ブロック ＋ 下ごしらえの最少）より多くない
      assert.deepEqual(
        [lost.left, lost.blocksLeft, Array.from(lost.items), lost.canUndo, lost.need],
        [me.left, v.blocksLeft, heldOf(me.items), Boolean(back), v.moves.need],
        `${label}：hopeless`,
      );
      if (!(lost.need >= v.blocksLeft && (lost.need > me.left || heldOf(me.items).length))) assert.fail(`${label}：need ${lost.need}（手数 ${me.left}）`);
      // 本当の数より多くないか。解き直しに時間がかかるので、間引く
      if (lost.need > v.blocksLeft && tally.over % needEvery === 1) {
        tally.needChecked = (tally.needChecked || 0) + 1;
        if (solve(B, v.board, lost.need - v.blocksLeft - 1)) assert.fail(`${label}：need ${lost.need} が、本当に要る数より多い`);
      }
    }
    if (stuck) {
      const helps = Array.from(stuck.helps);
      assert.deepEqual(Array.from(stuck.items), heldOf(me.items), `${label}：stuck の items`);
      assert.deepEqual(Array.from(v.items).filter((i) => i.helps).map((i) => i.key), helps, `${label}：helps`);
      for (const key of heldOf(me.items).filter((k) => !helps.includes(k))) {
        const rest = { ...me.items, [key]: me.items[key] - 1 };
        for (const { action, ids } of T.usesOf(v.board, key)) {
          if (Array.isArray(T.line(T.without(v.board, ids), D.STUCK_MOVES, rest, 1500))) {
            assert.fail(`${label}：使えば届くアイテムを勧めない ${JSON.stringify({ action, items: me.items, board: plain(v.board) })}`);
          }
        }
        tally.notHelp = (tally.notHelp || 0) + 1;
      }
    }
  }

  // 面を消し切った：評価・スコア・かけら・もらうアイテムを、ここで数える
  function clearFace(label, events) {
    const par = dataNow().par;
    const grade = D.gradeOf({ mode, combo: me.combo.best, outs: me.combo.outs, left: me.left, start: startNow(), par, usedItem: me.usedItem, saved: me.saved });
    const moves = dopa ? 0 : me.left * D.PER_MOVE;
    const score = me.points + moves;
    const at = events.map((e) => e.type).indexOf('stageCleared');
    if (at !== events.length - 2 || events[events.length - 1].type !== 'stageRated') assert.fail(`${label}：stageCleared のすぐあとに stageRated`);
    const cleared = events[at];
    assert.deepEqual([cleared.stage, cleared.bestStreak, cleared.shards], [v.stage, me.best, me.stageShards], `${label}：stageCleared`);
    // アイテム：通常で「さいこー！」なら1つ。3つ持っていたら、もらえない
    const given = v.clear.item;
    const expected = !dopa && grade.key === D.ITEM_FOR && total(me.items) < D.MAX_ITEMS;
    if (expected !== (given !== null)) assert.fail(`${label}：もらうアイテム ${given}（${grade.key}、持っている数 ${total(me.items)}）`);
    if (given) {
      if (!Object.hasOwn(me.items, given)) assert.fail(`${label}：知らないアイテム ${given}`);
      me.items[given] += 1;
      tally.prize = (tally.prize || 0) + 1;
      tally[`prize:${given}`] = (tally[`prize:${given}`] || 0) + 1;
    }
    const counts = !dopa;
    const spare = counts ? startNow() - par : 0;
    me.done = {
      stage: v.stage,
      bestStreak: me.best,
      grade: grade.key,
      label: grade.label,
      combo: me.combo.best,
      outs: me.combo.outs,
      comboShare: me.combo.outs ? me.combo.best / me.combo.outs : 0,
      movesLeft: me.left,
      movesStart: startNow(),
      movesShare: counts ? (spare > 0 ? Math.min(1, me.left / spare) : 1) : null,
      points: { combo: me.points, moves },
      score,
      item: given,
      shards: me.stageShards,
      multiplier: grade.multiplier,
      gained: me.stageShards * grade.multiplier,
      ...D.STARS[grade.key],
    };
    assert.deepEqual(plain(events[events.length - 1]), { type: 'stageRated', ...me.done }, `${label}：stageRated`);
    me.run += me.done.gained;
    me.rated.push({ stage: v.stage, grade: grade.key, score });
    back = null;
    tally.clear = (tally.clear || 0) + 1;
    tally[`grade:${grade.key}`] = (tally[`grade:${grade.key}`] || 0) + 1;
    if (me.saved) tally.savedClear = (tally.savedClear || 0) + 1;
  }

  // 一覧からの遊び直し（stage-plan.md 3節「ドパモードは、着いた面なら、どの面からでも遊べる」）。前の形の「やり直し」の代わり。
  // 同じ島を、その面から新しく始める。盤はさっきと同じで、数はみな0から（かけらは新しく消した分だけ）
  function again(stage, seed) {
    const label = `${name} ${ops}番めのあと ${stage}面から`;
    assert.ok(dopa && v.phase === 'result' && stage >= 1 && stage <= v.stage, `${label}：着いた面でない`);
    const moves = null;
    s = E.create({ seed, mode, island: v.island, stage });
    v = E.view(s);
    assert.deepEqual([v.phase, v.stage, v.moves.left, v.result, v.clear], ['play', stage, moves, null, null], label);
    assert.equal(faceKey(v.board), faces.get(stage), `${label}：やり直した面の盤が、さっきと違う`);
    Object.assign(me, fresh(), { streak: 0, best: 0, used: 0, run: 0, cleared: false, rated: [], left: moves, items: Object.fromEntries(v.items.map((i) => [i.key, i.left])) });
    back = null;
    checkShape(v.board, label);
    checkView(label, false);
    tally.again = (tally.again || 0) + 1;
  }

  return {
    get view() {
      return v;
    },
    get state() {
      return s;
    },
    // 保存して読み直した state に差し替える（中身が同じであること）。このあとも、同じ数え方で確かめる
    reload(next) {
      assert.deepEqual(plain(next), plain(s), `${name}：読み直した回が違う`);
      s = next;
      v = E.view(s);
    },
    again,
    act(action) {
      ops += 1;
      const label = `${name} ${ops}番め ${JSON.stringify(action)}`;
      const before = v;
      const prior = s;
      const r = E.apply(s, action);
      const events = Array.from(r.events);
      const types = events.map((e) => e.type);
      const first = types[0];
      tally[first] = (tally[first] || 0) + 1;
      // 企画書6節・7節：局面ごとにできること
      const allowed = before.phase === 'play' ? (dopa ? ['move', 'tap', 'item', 'giveUp'] : ['move', 'item', 'undo', 'giveUp'])
        : before.phase === 'stuck' ? ['item', 'undo', 'giveUp'] : before.phase === 'over' ? ['undo', 'giveUp'] : before.phase === 'clear' ? ['next'] : [];
      if (first === 'rejected' || first === 'tapBlocked') {
        if (r.state !== s) assert.fail(`${label}：断ったのに state が変わった`);
        if (types.length !== 1) assert.fail(`${label}：${types}`);
        if (action.type === 'replay') { // T-505 で消した操作。どの局面でも 'phase' で断る
          assert.deepEqual(plain(events), [{ type: 'rejected', reason: 'phase' }], `${label}：断るはずのやり直し`);
          tally.replayRefused = (tally.replayRefused || 0) + 1;
        }
        if (first === 'rejected' && allowed.includes(action.type) && action.type === 'undo' && back) assert.fail(`${label}：戻せるはずの取り消しを断った`);
        if (first === 'rejected' && action.type === 'giveUp' && allowed.includes('giveUp')) assert.fail(`${label}：おわれない`);
        return types;
      }
      if (!allowed.includes(action.type)) assert.fail(`${label}：${before.phase} では受け付けないはず（${types}）`);
      s = r.state;
      v = E.view(s);
      checkShape(v.board, label);
      const outs = events.filter((e) => e.type === 'blockOut');
      const broken = events.filter((e) => e.type === 'blockBroken').map((e) => e.id);
      const broke = events.find((e) => e.type === 'streakBroken');
      const moved = events.filter((e) => e.type === 'movesChanged').map((e) => [e.reason, e.delta, e.left]);
      const wantMoved = [];
      let ended = false;
      if (action.type === 'move' || action.type === 'tap') {
        if (outs.length > 1 || broken.length) assert.fail(`${label}：1つの操作で消えるのは1個だけ（${types}）`);
        if (outs.length && outs[0].id !== action.id) assert.fail(`${label}：動かしていない ${outs[0].id} が出た`);
        if (action.type === 'tap' && !outs.length) assert.fail(`${label}：タップして出なかったのに tapBlocked でない`);
        checkOthers(before.board, v.board, action.id, outs.map((e) => e.id), label);
        if (action.type === 'move') {
          if (!dopa) {
            back = { board: before.board, streak: me.streak, best: me.best, combo: { ...me.combo }, points: me.points, left: me.left, used: me.used, stageShards: me.stageShards, run: me.run };
          }
          me.used += 1;
        }
        if (outs.length) {
          me.streak += 1;
          me.best = Math.max(me.best, me.streak);
          me.combo = { now: me.combo.now + 1, best: Math.max(me.combo.best, me.combo.now + 1), outs: me.combo.outs + 1 };
          me.points += D.PER_OUT * me.combo.now;
          me.stageShards += cellsGone(before.board, [action.id]);
          const got = [outs[0].n, outs[0].big, outs[0].combo, outs[0].points];
          const want = [me.streak, me.streak % 5 === 0, me.combo.now, D.PER_OUT * me.combo.now];
          if (got.join() !== want.join()) assert.fail(`${label}：blockOut ${got}、数えると ${want}`);
          if (broke) assert.fail(`${label}：出たのに streakBroken`);
          tally.out = (tally.out || 0) + 1;
          if (outs[0].big) tally.big = (tally.big || 0) + 1;
        } else {
          const after = v.board.blocks.find((k) => k.id === action.id);
          assert.deepEqual([after.x, after.y], [action.to.x, action.to.y], `${label}：置いたマスが違う`);
          if (me.streak >= 2) {
            if (!broke || broke.count !== me.streak) assert.fail(`${label}：streakBroken がない（${me.streak}）`);
          } else if (broke) assert.fail(`${label}：${me.streak} で streakBroken`);
          me.streak = 0;
          me.combo = { ...me.combo, now: 0 };
        }
        if (!dopa) {
          me.left -= 1; // 手数は減るだけ。続けて出しても戻らない
          wantMoved.push(['move', -1, me.left]);
        }
      } else if (action.type === 'item') {
        // D-053：このアイテムで「ここまで！」になったら、使う前のすべて（盤・手数・アイテム・印・局面・その前の1手の控え）に戻れる
        const was = { board: before.board, streak: me.streak, best: me.best, combo: { ...me.combo }, points: me.points, left: me.left, used: me.used, stageShards: me.stageShards, run: me.run, items: { ...me.items }, usedItem: me.usedItem, saved: me.saved, itemState: plain(prior), prior: back };
        if (outs.length || broke) assert.fail(`${label}：アイテムで ${types}`);
        const want = hit(before.board, action.item, action.x, action.y, action.dir);
        if (!want.length) assert.fail(`${label}：壊れるものがないのに使えた`);
        assert.deepEqual(broken.sort((a, b) => a - b), want.sort((a, b) => a - b), `${label}：壊れたブロック`);
        checkOthers(before.board, v.board, null, broken, label);
        me.stageShards += cellsGone(before.board, want);
        me.usedItem = true;
        if (!dopa) {
          if (!(me.items[action.item] > 0)) assert.fail(`${label}：持っていないのに使えた`);
          me.items[action.item] -= 1;
          if (before.phase === 'stuck') {
            me.left += D.STUCK_MOVES;
            me.saved = true;
            wantMoved.push(['item', D.STUCK_MOVES, me.left]);
            tally.rescue = (tally.rescue || 0) + 1;
          }
        }
        back = !dopa && v.phase === 'over' ? was : null;
      } else if (action.type === 'undo') {
        if (!back) assert.fail(`${label}：戻せる手がないのに戻った`);
        if (outs.length || broke || first !== 'undone') assert.fail(`${label}：${types}`);
        if (blocksKey(v.board) !== blocksKey(back.board)) assert.fail(`${label}：盤が1手前と違う`);
        wantMoved.push(['undo', back.left - me.left, back.left]);
        const { board, itemState, prior: older, ...rest } = back;
        if (itemState) {
          // アイテムを戻した：state が使う前と1つ残らず同じ（手数・かけら・乱数・アイテム・印・控えのどれも得をしない）
          assert.deepEqual(plain(s), itemState, `${label}：アイテムを戻した state が、使う前と違う`);
          assert.deepEqual(plain(events), [{ type: 'undone' }, { type: 'movesChanged', left: back.left, delta: back.left - me.left, reason: 'undo' }], `${label}：知らせ`);
          assert.equal(back.left - me.left, back.left === 0 ? -D.STUCK_MOVES : 0, `${label}：戻る手数`);
          tally.itemUndone = (tally.itemUndone || 0) + 1;
          if (back.left === 0) tally.itemUndoneToStuck = (tally.itemUndoneToStuck || 0) + 1;
        } else assert.deepEqual(moved[0][1], 1, `${label}：move を戻すと1手返る`);
        Object.assign(me, rest, { over: false });
        if (before.phase === 'over') tally.overUndone = (tally.overUndone || 0) + 1;
        back = older || null;
        tally.undone = (tally.undone || 0) + 1;
      } else if (action.type === 'giveUp') {
        me.run += me.stageShards; // 途中の面の分は等倍
        const end = events[0];
        if (types.join() !== 'runEnded') assert.fail(`${label}：${types}`);
        assert.deepEqual(
          [end.cleared, end.stage, end.shards, end.score, end.reason],
          [false, before.stage, me.run, sumOf(me.rated) + me.points, { stuck: 'noMoves', over: 'hopeless' }[before.phase] || 'giveUp'],
          label,
        );
        back = null;
        ended = true;
      } else {
        // next
        if (outs.length || broke) assert.fail(`${label}：next で ${types}`);
        back = null;
        if (before.stage === before.stages) {
          if (types.join() !== 'runEnded') assert.fail(`${label}：${types}`);
          me.cleared = true;
          assert.deepEqual(
            [events[0].cleared, events[0].stage, events[0].shards, events[0].score, events[0].reason],
            [true, before.stages, me.run, sumOf(me.rated), 'allClear'],
            label,
          );
          ended = true;
        } else {
          assert.equal(v.stage, before.stage + 1, label);
          Object.assign(me, fresh());
          me.left = startNow(); // 面ごと。前の面の残りは持ち越さない
          const save = !dopa && v.stage === 6 ? { save: true } : {}; // セーブポイントに入ったとき（stage-plan.md 3節）
          assert.deepEqual(plain(events), [{ type: 'stageStarted', stage: v.stage, stages: v.stages, moves: me.left, ...save }], `${label}：次の面`);
          faces.set(v.stage, faceKey(v.board));
        }
      }
      assert.deepEqual(moved, wantMoved, `${label}：持ち手数の知らせ`);
      if (action.type === 'move' || action.type === 'tap' || action.type === 'item') checkJudge(label, events);
      // 手数の警告の知らせ（D-050）：出さずに置いて、まだ続けられて（play）、余裕が境目以下の手だけ。movesChanged のすぐあと
      const low = events.filter((e) => e.type === 'movesLow');
      const warns = !dopa && action.type === 'move' && !outs.length && v.phase === 'play' && v.moves.level > 0;
      if (low.length !== (warns ? 1 : 0)) assert.fail(`${label}：movesLow ${low.length}件（出るはず ${warns}）`);
      if (warns) {
        assert.deepEqual(
          plain(low[0]),
          { type: 'movesLow', left: me.left, blocksLeft: v.blocksLeft, spare: me.left - v.blocksLeft, level: v.moves.level },
          `${label}：movesLow`,
        );
        if (types.indexOf('movesLow') !== types.indexOf('movesChanged') + 1) assert.fail(`${label}：movesLow の場所 ${types}`);
        tally[`low${v.moves.level}`] = (tally[`low${v.moves.level}`] || 0) + 1;
      }
      if (types.includes('stageCleared')) {
        if (v.blocksLeft) assert.fail(`${label}：残っているのに stageCleared`);
        clearFace(label, events);
      }
      if (v.phase === 'stuck') tally.stuckNow = (tally.stuckNow || 0) + 1;
      checkView(label, ended);
      return types;
    },
  };
}

// でたらめな1操作。rate は [引く, タップ, アイテム, もどす, おわる（千分率）]（残りは、おかしな操作）
function anyAction(rng, v, rate) {
  const block = v.board.blocks.length ? rng.pick(v.board.blocks) : { id: 0 };
  if (rng.int(1000) < (rate[4] || 0)) return { type: 'giveUp' };
  let r = rng.int(100);
  if (v.phase === 'clear' && r < 90) return { type: 'next' };
  // 「もう消し切れない」なら、できるのは、もどすか、おわる
  if (v.phase === 'over' && r < 90) return { type: v.canUndo && rng.int(2) ? 'undo' : 'giveUp' };
  if (v.phase === 'stuck' && rng.int(100) < 10) return { type: 'giveUp' }; // 止まったまま「おわる」（手数がなくなって終わる）
  // 止まったら、引いても意味がないので、アイテムと取り消しに寄せる
  if (v.phase === 'stuck' && r < 80) r = rate[0] + rate[1] + rng.int(rate[2] + (rate[3] || 0) || 1);
  if (r < rate[0]) {
    const spots = B.reach(v.board, block.id);
    const to = spots.length ? rng.pick(spots) : { x: 0, y: 0 };
    return { type: 'move', id: block.id, to: { x: to.x, y: to.y } };
  }
  if (r < rate[0] + rate[1]) return { type: 'tap', id: block.id };
  if (r < rate[0] + rate[1] + rate[2]) {
    return { type: 'item', item: rng.pick(['hammer', 'bomb', 'rocket']), x: rng.int(v.board.w), y: rng.int(v.board.h), dir: rng.pick(['row', 'col']) };
  }
  if (r < rate[0] + rate[1] + rate[2] + (rate[3] || 0)) return { type: 'undo' };
  return rng.pick([
    { type: 'undo' },
    { type: 'next' },
    { type: 'move', id: 999, to: { x: 0, y: 0 } },
    { type: 'move', id: block.id, to: { x: -1, y: 0 } },
    { type: 'item', item: 'rocket', x: 0, y: 0, dir: 'diagonal' },
    { type: 'item', item: 'bomb', x: -3, y: -3 },
    { type: 'tap', id: String(block.id) },
    { type: 'giveup-unknown' },
    { type: 'replay', stage: v.stage }, // T-505 で消した操作。断られる
  ]);
}

// いま出せるブロックを1つ、出口の前へ引く手（なければ null）
function anyOut(rng, board) {
  for (const k of rng.shuffle(Array.from(board.blocks))) {
    const spot = B.reach(board, k.id).find((p) => p.exit);
    if (spot) return { type: 'move', id: k.id, to: { x: spot.x, y: spot.y } };
  }
  return null;
}

// いまの面に出た盤の、始めからの解き方 [{ id, x, y }]（左右の反転を合わせる）
function scriptFor(state) {
  const plan = state.boards[state.stage - 1];
  const data = Dopa.boards[state.mode].find((d) => d.id === plan.id);
  return answerOf(data).moves.map(([id, x, y]) => ({ id, x: plan.flip ? data.w - x - data.blocks[id][3] : x, y }));
}

// 解き方をなぞる遊び手。noise（%）の割合で、でたらめな操作をはさむ。面の終わりの評価が全部出るようにするため
function follower(rng, noise, rate) {
  let stage = 0;
  let list = [];
  let at = 0;
  return (g) => {
    const v = g.view;
    if (v.phase === 'clear') return { type: 'next' };
    if (v.stage !== stage || (v.moves.used === 0 && at > 0 && v.combo.outs === 0)) {
      stage = v.stage;
      list = scriptFor(g.state);
      at = 0;
    }
    if (v.phase !== 'play' || rng.int(100) < noise) return anyAction(rng, v, rate);
    for (; at < list.length; at += 1) {
      const step = list[at];
      const k = v.board.blocks.find((b) => b.id === step.id);
      if (!k || (k.x === step.x && k.y === step.y && !B.exitFrom(v.board, step.id))) continue;
      at += 1;
      return { type: 'move', id: step.id, to: { x: step.x, y: step.y } };
    }
    return anyOut(rng, v.board) || anyAction(rng, v, rate);
  };
}

// from：その回を始めた面（評価は、始めた面からの分だけ入る。api.md 11.4節）
function checkDone(g, name, stages, from = 1) {
  const v = g.view;
  assert.deepEqual([v.phase, v.result.cleared, v.result.stage, v.result.blocksLeft], ['result', true, stages, 0], name);
  assert.equal(v.result.bestStreak, v.streak.best, name);
  assert.equal(v.result.grades.length, stages - from + 1, name);
  assert.deepEqual(Array.from(E.actions(g.state)), [], name);
}


return { plain, checkShape, hit, checkOthers, game, anyAction, anyOut, checkDone, answerOf, follower };
};
