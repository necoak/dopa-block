'use strict';
// 規則の層。盤1つの上の規則だけを持つ（docs/api.md 3.1節、企画書3・4節と7節のアイテム）。Dopa.board。
//
// 知っているのは、盤・ブロック・出口・動ける行き先・出口の前か・じゃまなブロック・アイテムの当たる範囲。
// モード・れんぞく・手数・アイテムの残り・乱数・面は知らない（それは進行の層 Dopa.engine）。
//
// - 1つの操作で盤から変わるのは、引いた・押したブロック1個か、アイテムで壊したブロックだけ（企画書3節、D-020）
// - 盤は素の値 { w, h, exits: [{ color, side, at, len }], blocks: [{ id, color, x, y, w, h }] }。
//   かべのある盤だけ walls: [{ x, y }] が付く（docs/api.md 11.2・11.3節）。かべは動かず、壊れず、1手で変わらない
// - どの出口から出られるかは exitsFor と frontOf だけが決める。にじ（色が config.rainbow.key。11.10節）は、盤の出口の全部
// - 引数の盤は書き換えない。返す盤は、変わらなかったブロックを引数の盤と共有する
// - 同じ盤と同じ操作なら、いつも同じ steps を同じ順に返す（並べ方は docs/api.md 3.1節の表）
//
// モジュールではなく普通のスクリプト。globalThis.Dopa に登録する（docs/dev-plan.md 8節）。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  // 1マスの動き。上 → 右 → 下 → 左の順（同じ長さの道は、この順に先に見つけたものを使う）
  const DX = [0, 1, 0, -1];
  const DY = [-1, 0, 1, 0];

  const SIDES = ['top', 'right', 'bottom', 'left'];
  const FLIPPED = { top: 'top', right: 'left', bottom: 'bottom', left: 'right' };

  const isInt = Number.isInteger;

  // -------------------------------------------------------------------------
  // 盤を読む小道具
  // -------------------------------------------------------------------------
  function blockOf(board, id) {
    for (const b of board.blocks) if (b.id === id) return b;
    return null;
  }

  const isRainbow = (color) => color === Dopa.config.rainbow.key;

  // その色のブロックが出られる出口（なければ空）。にじは全部で、上 → 右 → 下 → 左の順。ほかは、同じ色の1つだけ
  function exitsFor(board, color) {
    if (isRainbow(color)) return SIDES.flatMap((side) => board.exits.filter((e) => e.side === side));
    return board.exits.filter((e) => e.color === color).slice(0, 1);
  }

  // 上下の辺の出口か（「幅」は、上下の辺では横、左右の辺では縦のマス数）
  function isVertical(side) {
    return side === 'top' || side === 'bottom';
  }

  // マスの集まりの中の、かべのしるし。空いていない（null でない）ので、置けず、通れない
  const WALL = {};

  // マスごとに、いるブロック（いなければ null。かべのマスは WALL）。except のブロックは、いないものとして扱う
  function gridOf(board, except) {
    const w = board.w;
    const grid = [];
    for (let i = w * board.h; i > 0; i -= 1) grid.push(null);
    for (const { x, y } of board.walls || []) grid[y * w + x] = WALL;
    for (const b of board.blocks) {
      if (b === except) continue;
      for (let y = b.y; y < b.y + b.h; y += 1) {
        for (let x = b.x; x < b.x + b.w; x += 1) grid[y * w + x] = b;
      }
    }
    return grid;
  }

  // (x, y) から w × h のマスが盤の中にあり、全部空いているか
  function isFree(board, grid, x, y, w, h) {
    if (x < 0 || y < 0 || x + w > board.w || y + h > board.h) return false;
    for (let cy = y; cy < y + h; cy += 1) {
      for (let cx = x; cx < x + w; cx += 1) if (grid[cy * board.w + cx] !== null) return false;
    }
    return true;
  }

  // 大きさ w × h のブロックが (x, y) にいるとき、出口の範囲に収まっているか（辺に着いているかは見ない）
  function inRange(exit, x, y, w, h) {
    const from = isVertical(exit.side) ? x : y;
    const size = isVertical(exit.side) ? w : h;
    return from >= exit.at && from + size <= exit.at + exit.len;
  }

  // (x, y) から、その出口をまっすぐ出切った位置
  function outOf(board, exit, x, y, w, h) {
    if (exit.side === 'top') return { x, y: -h };
    if (exit.side === 'bottom') return { x, y: board.h };
    if (exit.side === 'left') return { x: -w, y };
    return { x: board.w, y };
  }

  // 出口の前か：出口のある辺に着いていて、幅（左右の辺の出口なら高さ）が出口の範囲に収まっている（企画書3節）
  function isFront(board, exit, x, y, w, h) {
    if (!inRange(exit, x, y, w, h)) return false;
    if (exit.side === 'top') return y === 0;
    if (exit.side === 'bottom') return y + h === board.h;
    if (exit.side === 'left') return x === 0;
    return x + w === board.w;
  }

  // block が (x, y) にいるとき、前にある出口（なければ undefined）。exits は exitsFor の答え。
  // 角では、にじが2つの出口の前にいることがある。side を渡せばその辺の出口、省けば exits の並びで先のもの
  const frontOf = (board, exits, { w, h }, { x, y }, side) => exits.find((e) => (!side || e.side === side) && isFront(board, e, x, y, w, h));

  // 盤の形（かべも）はそのままで、ブロックだけを入れ替えた盤。かべのない盤には、walls を付けない
  function withBlocks({ w, h, exits, walls }, blocks) {
    return walls && walls.length ? { w, h, exits, blocks, walls } : { w, h, exits, blocks };
  }

  // -------------------------------------------------------------------------
  // 動ける行き先と道順
  // -------------------------------------------------------------------------
  // from から1マスずつの幅優先。[{ x, y, steps, prev }]（見つけた順。prev は1つ前の番号）
  function flood(board, grid, block, from) {
    const seen = [];
    const found = [{ x: from.x, y: from.y, steps: 0, prev: -1 }];
    seen[from.y * board.w + from.x] = true;
    for (let i = 0; i < found.length; i += 1) {
      const at = found[i];
      for (let d = 0; d < 4; d += 1) {
        const x = at.x + DX[d];
        const y = at.y + DY[d];
        if (!isFree(board, grid, x, y, block.w, block.h) || seen[y * board.w + x]) continue;
        seen[y * board.w + x] = true;
        found.push({ x, y, steps: at.steps + 1, prev: i });
      }
    }
    return found;
  }

  function reach(board, id) {
    const block = blockOf(board, id);
    if (!block) return [];
    const grid = gridOf(board, block);
    const exits = exitsFor(board, block.color);
    return flood(board, grid, block, block).map((p) => ({
      x: p.x,
      y: p.y,
      steps: p.steps,
      exit: Boolean(frontOf(board, exits, block, p)),
    }));
  }

  function path(board, id, to, from) {
    const block = blockOf(board, id);
    if (!block || !to) return null;
    const grid = gridOf(board, block);
    const start = from || block;
    if (!isFree(board, grid, start.x, start.y, block.w, block.h)) return null;
    const found = flood(board, grid, block, start);
    let at = found.find((p) => p.x === to.x && p.y === to.y);
    if (!at) return null;
    const out = [];
    for (; at; at = found[at.prev]) out.push({ x: at.x, y: at.y });
    return out.reverse();
  }

  // 出切るところ { side, out }。にじだけ、出る出口の色 exit も付く
  function wayOut(board, exit, { color, w, h }, { x, y }) {
    const found = { side: exit.side, out: outOf(board, exit, x, y, w, h) };
    return isRainbow(color) ? Object.assign(found, { exit: exit.color }) : found;
  }

  // side は、出たい辺（省いてよい。docs/api.md 11.10節）
  function exitFrom(board, id, at, side) {
    const block = blockOf(board, id);
    if (!block) return null;
    const p = at || block;
    if (!isFree(board, gridOf(board, block), p.x, p.y, block.w, block.h)) return null;
    const exit = frontOf(board, exitsFor(board, block.color), block, p, side);
    return exit ? wayOut(board, exit, block, p) : null;
  }

  // -------------------------------------------------------------------------
  // 引く・タップする（変わるのは、引いた・押したブロック1個だけ）
  // -------------------------------------------------------------------------
  const without = (board, ids) => withBlocks(board, board.blocks.filter((b) => !ids.includes(b.id)));

  // 出口の前まで動いて、found（exitFrom の答え）の出口から出た。way は始めのマスからの道順
  function goOut(board, block, way, found, by) {
    const { id, color, w, h } = block;
    const { x, y } = way[way.length - 1];
    const after = without(board, [id]);
    const steps = [
      { type: 'blockMoved', id, path: way, by },
      Object.assign({ type: 'blockOut', id, color, x, y, w, h }, found, { last: !after.blocks.length }),
    ];
    return { board: after, steps, out: true };
  }

  // side は、角で2つの出口の前にいるときに、押した辺（省いてよい）。その辺の出口の前でなければ、行けない
  function move(board, id, to, side) {
    const block = blockOf(board, id);
    if (!block) return { error: 'unknownBlock' };
    const way = path(board, id, to);
    if (!way) return { error: 'unreachable' };
    const found = exitFrom(board, id, to, side);
    if (found) return goOut(board, block, way, found, 'drag');
    if (side) return { error: 'unreachable' };
    if (way.length === 1) return { error: 'samePlace' };
    const { color, w, h } = block;
    const placed = { id, color, x: to.x, y: to.y, w, h };
    const after = withBlocks(board, board.blocks.map((b) => (b === block ? placed : b)));
    return { board: after, steps: [{ type: 'blockMoved', id, path: way, by: 'drag' }], out: false };
  }

  function tap(board, id) {
    const block = blockOf(board, id);
    if (!block) return { error: 'unknownBlock' };
    const goals = reach(board, id).filter((p) => p.exit); // steps の少ない順に並んでいる
    if (!goals.length) return { blocked: true, blockers: blockersOf(board, block) };
    // いちばん近いマス。にじで、同じ近さのマスがいくつもあれば、出る辺が上 → 右 → 下 → 左の順で先のもの（それも同じなら、先に見つけたもの）
    const near = goals.filter((p) => p.steps === goals[0].steps).map((goal) => ({ goal, found: exitFrom(board, id, goal) }));
    const [{ goal, found }] = near.sort((a, b) => SIDES.indexOf(a.found.side) - SIDES.indexOf(b.found.side));
    return goOut(board, block, path(board, id, goal), found, 'tap');
  }

  // -------------------------------------------------------------------------
  // じゃまなブロック（docs/api.md 3.1節の表「じゃまなブロック」）
  // -------------------------------------------------------------------------
  // block が、ほかのブロックを通り抜けて出口の前まで行く道のうち、重なるブロックの数が少ない → 短い →
  // 上右下左の順でいちばんよい1本を探し、その道で重なるブロックを、通る順（同じときは id の小さい順）に返す。
  // かべは、盤の外と同じに通れない。出口に収まらない・かべで届かないなど、道が考えられなければ空
  function blockersOf(board, block) {
    const exits = exitsFor(board, block.color);
    const grid = gridOf(board, block);
    // そのマスに置いたときに重なるブロックの id。かべに重なるなら null
    const under = (x, y) => {
      const out = [];
      for (let cy = y; cy < y + block.h; cy += 1) {
        for (let cx = x; cx < x + block.w; cx += 1) {
          const b = grid[cy * board.w + cx];
          if (b === WALL) return null;
          if (b && !out.includes(b.id)) out.push(b.id);
        }
      }
      return out.sort((a, b) => a - b);
    };
    // 道の途中：いまのマス、そこまでに重なったブロック hits、向きの番号を並べた way（同じ長さの道は、この文字の順に比べる）。
    // よい順に取り出すので、queue[重なった数][長さ] に分けて入れる。1歩で長さは1増え、重なった数は減らない
    const queue = [];
    const put = (p) => {
      const row = (queue[p.hits.length] = queue[p.hits.length] || []);
      (row[p.way.length] = row[p.way.length] || []).push(p);
    };
    const seen = {}; // マスごとの、取り出した道
    // 同じマスに、重なりが全部入っていて、長くも後でもない道で来ていたら、こちらの道からよいものは出ない
    const beaten = (p, q) =>
      (q.way.length < p.way.length || (q.way.length === p.way.length && q.way <= p.way)) && q.hits.every((id) => p.hits.includes(id));
    put({ x: block.x, y: block.y, hits: [], way: '' });
    for (let n = 0; n < queue.length; n += 1) {
      for (let len = 0; queue[n] && len < queue[n].length; len += 1) {
        for (const p of (queue[n][len] || []).sort((a, b) => (a.way < b.way ? -1 : 1))) {
          if (frontOf(board, exits, block, p)) return p.hits;
          const here = (seen[p.y * board.w + p.x] = seen[p.y * board.w + p.x] || []);
          if (here.some((q) => beaten(p, q))) continue;
          here.push(p);
          for (let d = 0; d < 4; d += 1) {
            const x = p.x + DX[d];
            const y = p.y + DY[d];
            if (x < 0 || y < 0 || x + block.w > board.w || y + block.h > board.h) continue;
            const more = under(x, y);
            if (more) put({ x, y, hits: p.hits.concat(more.filter((id) => !p.hits.includes(id))), way: p.way + d });
          }
        }
      }
    }
    return [];
  }

  // -------------------------------------------------------------------------
  // アイテム（企画書7節「アイテム」）
  // -------------------------------------------------------------------------
  // 当たる範囲。盤の外にはみ出す分は切る。知らないアイテム、盤の外のマス、ロケットの向きの間違いなら null
  function area(board, item, at) {
    const kind = Dopa.util.find(Dopa.config.items, item);
    if (!kind || !at || !isInt(at.x) || !isInt(at.y)) return null;
    if (at.x < 0 || at.y < 0 || at.x >= board.w || at.y >= board.h) return null;
    if (kind.dirs) {
      if (!kind.dirs.includes(at.dir)) return null;
      return at.dir === 'row' ? { x: 0, y: at.y, w: board.w, h: 1 } : { x: at.x, y: 0, w: 1, h: board.h };
    }
    const arm = ((kind.size || 1) - 1) / 2; // 選んだマスから端まで（ハンマーは選んだマスだけ）
    const x = Math.max(0, at.x - arm);
    const y = Math.max(0, at.y - arm);
    return { x, y, w: Math.min(board.w, at.x + arm + 1) - x, h: Math.min(board.h, at.y + arm + 1) - y };
  }

  function targets(board, item, at) {
    const hit = area(board, item, at);
    if (!hit) return [];
    return board.blocks
      .filter((b) => b.x < hit.x + hit.w && hit.x < b.x + b.w && b.y < hit.y + hit.h && hit.y < b.y + b.h)
      .map((b) => b.id)
      .sort((a, b) => a - b);
  }

  // 壊すだけ。ほかのブロックは出ない・動かない
  function useItem(board, item, at) {
    if (!Dopa.util.find(Dopa.config.items, item)) return { error: 'noItem' };
    const ids = targets(board, item, at);
    if (!ids.length) return { error: 'noTarget' };
    const after = without(board, ids);
    const steps = ids.map((id, i) => {
      const { color, x, y, w, h } = blockOf(board, id);
      return { type: 'blockBroken', id, color, x, y, w, h, last: !after.blocks.length && i === ids.length - 1 };
    });
    return { board: after, steps };
  }

  // -------------------------------------------------------------------------
  // 盤のデータ（docs/api.md 2.5節）
  // -------------------------------------------------------------------------
  function fromData(data, options) {
    const flip = Boolean(options && options.flip);
    const swap = (options && options.colors) || {};
    const colorOf = (color) => swap[color] || color;
    const exits = data.exits.map(([color, side, at, len]) => ({
      color: colorOf(color),
      side: flip ? FLIPPED[side] : side,
      at: flip && isVertical(side) ? data.w - at - len : at,
      len,
    }));
    const blocks = data.blocks.map(([color, x, y, w, h], id) => ({
      id,
      color: colorOf(color),
      x: flip ? data.w - x - w : x,
      y,
      w,
      h,
    }));
    const walls = (data.walls || []).map(([x, y]) => ({ x: flip ? data.w - x - 1 : x, y }));
    return withBlocks({ w: data.w, h: data.h, exits, walls }, blocks);
  }

  // 「形が正しい」に反するところ（docs/api.md 2.5節の条件の表の1行目。かべは11.3節）
  function problems(data) {
    if (!data || !isInt(data.w) || !isInt(data.h) || data.w < 1 || data.h < 1) return ['盤の大きさ（w・h）が正しくない'];
    if (!Array.isArray(data.exits) || !Array.isArray(data.blocks)) return ['出口（exits）かブロック（blocks）の一覧がない'];
    const { colors, shapes, boardGen } = Dopa.config;
    const [minLen, maxLen] = boardGen.exitLen;
    const out = [];
    const known = (color) => colors.some((c) => c.key === color);

    const exits = [];
    data.exits.forEach((item, i) => {
      const name = '出口' + i;
      if (!Array.isArray(item)) return out.push(name + '：[色, 辺, 始まり, 幅] の形でない');
      const [color, side, at, len] = item;
      if (!known(color)) out.push(name + '：知らない色 ' + color);
      if (exits.some((e) => e.color === color)) out.push(name + '：' + color + ' の出口が2つある');
      if (!SIDES.includes(side)) return out.push(name + '：知らない辺 ' + side);
      if (!isInt(at) || !isInt(len)) return out.push(name + '：始まりか幅が整数でない');
      if (len < minLen || len > maxLen) out.push(name + '：幅 ' + len + ' が ' + minLen + '〜' + maxLen + ' でない');
      if (at < 0 || at + len > (isVertical(side) ? data.w : data.h)) out.push(name + '：辺からはみ出している');
      if (exits.some((e) => e.side === side && at < e.at + e.len && e.at < at + len)) out.push(name + '：同じ辺の出口と重なっている');
      return exits.push({ color, side, at, len });
    });

    const used = [];
    data.blocks.forEach((item, i) => {
      const name = 'ブロック' + i;
      if (!Array.isArray(item)) return out.push(name + '：[色, x, y, w, h] の形でない');
      const [color, x, y, w, h] = item;
      if (![x, y, w, h].every(isInt)) return out.push(name + '：位置か大きさが整数でない');
      if (!shapes.some((s) => s[0] === w && s[1] === h)) return out.push(name + '：大きさ ' + w + '×' + h + ' は使えない');
      if (x < 0 || y < 0 || x + w > data.w || y + h > data.h) out.push(name + '：盤からはみ出している');
      used.forEach((b) => {
        if (x < b.x + b.w && b.x < x + w && y < b.y + b.h && b.y < y + h) out.push(name + '：ブロック' + b.i + ' と重なっている');
      });
      const doors = exitsFor({ exits }, color);
      const fits = doors.some((e) => (isVertical(e.side) ? w : h) <= e.len);
      if (!doors.length) out.push(name + '：' + color + ' の出口がない');
      else if (!fits) out.push(name + '：' + (isRainbow(color) ? 'どの出口にも' : color + ' の出口に') + '収まらない大きさ');
      return used.push({ i, color, x, y, w, h });
    });
    for (const e of exits) if (!used.some((b) => b.color === e.color)) out.push(e.color + ' のブロックがない');

    if (data.walls === undefined) return out;
    if (!Array.isArray(data.walls)) return out.concat('かべ（walls）が一覧でない');
    const walls = new Set();
    data.walls.forEach((item, i) => {
      const name = 'かべ' + i;
      if (!Array.isArray(item) || item.length !== 2 || !item.every(isInt)) return out.push(name + '：[x, y] の整数の形でない');
      const [x, y] = item;
      if (x < 0 || y < 0 || x >= data.w || y >= data.h) return out.push(name + '：盤からはみ出している');
      if (walls.has(y * data.w + x)) out.push(name + '：同じマスに2つある');
      for (const b of used) if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) out.push(name + '：ブロック' + b.i + ' と重なっている');
      // 出口に接するマス ＝ 1×1 のブロックなら出口の前になるマス
      for (const e of exits) if (isFront(data, e, x, y, 1, 1)) out.push(name + '：' + e.color + ' の出口に接している');
      return walls.add(y * data.w + x);
    });
    return out;
  }

  Dopa.board = { fromData, problems, reach, path, exitFrom, move, tap, area, targets, useItem };
})(typeof globalThis !== 'undefined' ? globalThis : this);
