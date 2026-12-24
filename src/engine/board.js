'use strict';
// 規則の層。盤1つの上の規則だけを持つ（docs/api.md 3.1節、企画書3・4節と7節のアイテム）。Dopa.board。
//
// 知っているのは、盤・ブロック・出口・動ける行き先・出られるか・つれだし・連鎖・アイテムの当たる範囲。
// モード・手数・アイテムの残り・乱数・面は知らない（それは進行の層 Dopa.engine）。
//
// - 盤は素の値 { w, h, exits: [{ color, side, at, len }], blocks: [{ id, color, x, y, w, h }] }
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

  function exitOf(board, color) {
    for (const e of board.exits) if (e.color === color) return e;
    return null;
  }

  // 上下の辺の出口か（「幅」は、上下の辺では横、左右の辺では縦のマス数）
  function isVertical(side) {
    return side === 'top' || side === 'bottom';
  }

  // マスごとに、いるブロック（いなければ null）。except のブロックは、いないものとして扱う
  function gridOf(board, except) {
    const w = board.w;
    const grid = [];
    for (let i = w * board.h; i > 0; i -= 1) grid.push(null);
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

  // 大きさ w × h のブロックが (x, y) にいるとき、出口の範囲に収まっているか（道は見ない）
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

  // 出られるか：出口に収まり、出口までのまっすぐな道が空いている（企画書3節「出口から出る」）
  function canExit(board, grid, exit, x, y, w, h) {
    if (!exit || !inRange(exit, x, y, w, h)) return false;
    if (exit.side === 'top') return isFree(board, grid, x, 0, w, y);
    if (exit.side === 'bottom') return isFree(board, grid, x, y + h, w, board.h - y - h);
    if (exit.side === 'left') return isFree(board, grid, 0, y, x, h);
    return isFree(board, grid, x + w, y, board.w - x - w, h);
  }

  // 辺でくっついているか（斜めはくっついていない）
  function touches(a, b) {
    const overX = a.x < b.x + b.w && b.x < a.x + a.w;
    const overY = a.y < b.y + b.h && b.y < a.y + a.h;
    return (
      (overX && (a.y + a.h === b.y || b.y + b.h === a.y)) ||
      (overY && (a.x + a.w === b.x || b.x + b.w === a.x))
    );
  }

  const byId = (a, b) => a.id - b.id;

  // lead と、辺でくっついている同じ色を、つながりの先まで全部たどる。
  // [{ block, via }]。lead が先頭（via は null）、あとは、くっついている段数の少ない順 → id の小さい順。
  // via は、1段だけ元に近い相手（いくつもあれば id の小さいもの）
  function clumpOf(blocks, lead) {
    const out = [{ block: lead, via: null }];
    let rest = blocks.filter((b) => b !== lead && b.color === lead.color);
    let ring = [lead];
    while (ring.length && rest.length) {
      const next = [];
      const left = [];
      for (const b of rest) {
        const via = ring.find((r) => touches(r, b)); // ring は id の小さい順
        if (via) next.push({ block: b, via: via.id });
        else left.push(b);
      }
      next.sort((a, b) => a.block.id - b.block.id);
      for (const item of next) out.push(item);
      ring = next.map((item) => item.block);
      rest = left;
    }
    return out;
  }

  // 盤の形はそのままで、ブロックだけを入れ替えた盤
  function withBlocks(board, blocks) {
    return { w: board.w, h: board.h, exits: board.exits, blocks };
  }

  function moved(block, to) {
    return { id: block.id, color: block.color, x: to.x, y: to.y, w: block.w, h: block.h };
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
    const exit = exitOf(board, block.color);
    return flood(board, grid, block, block).map((p) => ({
      x: p.x,
      y: p.y,
      steps: p.steps,
      exit: canExit(board, grid, exit, p.x, p.y, block.w, block.h),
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

  function exitFrom(board, id, at) {
    const block = blockOf(board, id);
    if (!block) return null;
    const p = at || block;
    const grid = gridOf(board, block);
    const exit = exitOf(board, block.color);
    if (!isFree(board, grid, p.x, p.y, block.w, block.h)) return null;
    if (!canExit(board, grid, exit, p.x, p.y, block.w, block.h)) return null;
    return { side: exit.side, out: outOf(board, exit, p.x, p.y, block.w, block.h) };
  }

  // -------------------------------------------------------------------------
  // 連鎖（企画書3節「連鎖」）
  // -------------------------------------------------------------------------
  // steps に blockOut を足す入れ物。left は盤に残っているブロックの数（last の判定に使う）
  function recorder(steps, left) {
    const rec = { steps, left, n: 0 };
    rec.out = function (block, wave, cause, lead, via, side, out) {
      rec.n += 1;
      rec.left -= 1;
      steps.push({
        type: 'blockOut',
        id: block.id,
        color: block.color,
        x: block.x,
        y: block.y,
        w: block.w,
        h: block.h,
        n: rec.n,
        wave,
        cause,
        lead,
        via,
        side,
        out,
        last: rec.left === 0,
      });
    };
    return rec;
  }

  // 出られるブロックを全部見つけて消す、を、なくなるまでくり返す。
  // wave は始めの段の番号、self は引いたブロックの id（1段めで自分で出たら 'self'）
  function cascade(board, rec, wave, self, alone) {
    let blocks = board.blocks;
    for (;;) {
      const now = withBlocks(board, blocks);
      const grid = gridOf(now, null);
      const ready = [];
      for (const b of blocks) {
        const exit = exitOf(board, b.color);
        if (!canExit(now, grid, exit, b.x, b.y, b.w, b.h)) continue;
        const out = outOf(board, exit, b.x, b.y, b.w, b.h);
        ready.push({
          block: b,
          side: exit.side,
          out,
          self: wave === 1 && b.id === self,
          far: Math.abs(out.x - b.x) + Math.abs(out.y - b.y),
        });
      }
      if (!ready.length) return now;
      // 操作したブロック → 出口に近い → id の小さい順
      ready.sort((a, b) => Number(b.self) - Number(a.self) || a.far - b.far || a.block.id - b.block.id);
      const gone = new Set();
      for (const r of ready) {
        if (gone.has(r.block)) continue; // 先のつれだしで、もう出た
        gone.add(r.block);
        rec.out(r.block, wave, r.self ? 'self' : 'opened', null, null, r.side, r.out);
        if (alone) continue;
        const clump = clumpOf(blocks, r.block);
        for (let i = 1; i < clump.length; i += 1) {
          gone.add(clump[i].block);
          rec.out(clump[i].block, wave, 'carried', r.block.id, clump[i].via, r.side, null);
        }
      }
      blocks = blocks.filter((b) => !gone.has(b));
      wave += 1;
    }
  }

  const isAlone = (options) => Boolean(options && options.alone);

  function resolve(board, options) {
    const rec = recorder([], board.blocks.length);
    const after = cascade(board, rec, 1, null, isAlone(options));
    return { board: after, steps: rec.steps, chain: rec.n };
  }

  // -------------------------------------------------------------------------
  // 引く・タップする
  // -------------------------------------------------------------------------
  function move(board, id, to, options) {
    const block = blockOf(board, id);
    if (!block) return { error: 'unknownBlock' };
    if (to && to.x === block.x && to.y === block.y) return { error: 'samePlace' };
    const way = path(board, id, to);
    if (!way) return { error: 'unreachable' };
    const steps = [{ type: 'blockMoved', id, path: way, by: 'drag' }];
    const rec = recorder(steps, board.blocks.length);
    const placed = withBlocks(board, board.blocks.map((b) => (b === block ? moved(b, to) : b)));
    const after = cascade(placed, rec, 1, id, isAlone(options));
    return { board: after, steps, chain: rec.n };
  }

  function tap(board, id, options) {
    const pressed = blockOf(board, id);
    if (!pressed) return { error: 'unknownBlock' };
    const alone = isAlone(options);
    const clump = alone ? [pressed] : clumpOf(board.blocks, pressed).map((c) => c.block);

    // 走るブロック：押したブロックに道があればそれ。なければ steps の少ない順 → id の小さい順
    let runner = null;
    let goal = null;
    for (const b of [pressed].concat(clump.slice(1).sort(byId))) {
      const found = reach(board, b.id).find((p) => p.exit); // steps の少ない順に並んでいる
      if (found && (!goal || found.steps < goal.steps)) {
        runner = b;
        goal = found;
      }
      if (b === pressed && goal) break;
    }
    if (!runner) return { blocked: true, blockers: blockersOf(board, clump) };

    // 1段めは塊の全部だけ。つながりは、だれも走る前のマスで見る
    const steps = [{ type: 'blockMoved', id: runner.id, path: path(board, runner.id, goal), by: 'tap' }];
    const rec = recorder(steps, board.blocks.length);
    const exit = exitOf(board, runner.color);
    const ran = moved(runner, goal);
    rec.out(ran, 1, 'self', null, null, exit.side, outOf(board, exit, ran.x, ran.y, ran.w, ran.h));
    if (!alone) {
      for (const c of clumpOf(board.blocks, runner).slice(1)) {
        rec.out(c.block, 1, 'carried', runner.id, c.via, exit.side, null);
      }
    }
    const rest = withBlocks(board, board.blocks.filter((b) => !clump.includes(b)));
    const after = cascade(rest, rec, 2, null, alone);
    return { board: after, steps, chain: rec.n };
  }

  // -------------------------------------------------------------------------
  // じゃまなブロック（docs/api.md 3.1節の表「じゃまなブロック」）
  // -------------------------------------------------------------------------
  // 道のよさを1つの数にする重み：塊の仲間と新しく重なる回数 → ほかのブロックと新しく重なる回数 → 長さ
  const COST_MATE = 1e8;
  const COST_OTHER = 1e4;
  const COST_STEP = 1;

  // block が、ほかのブロックを通り抜けて出口を出切るまでの、いちばんよい道。{ cost, hits: [id…] } か null
  function bestThrough(board, clump, block) {
    const exit = exitOf(board, block.color);
    if (!exit) return null;
    const w = board.w;
    const grid = gridOf(board, block);
    const cols = w - block.w + 1;
    const rows = board.h - block.h + 1;

    // そのマスに置いたときに重なるブロック
    const over = [];
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const hit = [];
        for (let cy = y; cy < y + block.h; cy += 1) {
          for (let cx = x; cx < x + block.w; cx += 1) {
            const b = grid[cy * w + cx];
            if (b && !hit.includes(b)) hit.push(b);
          }
        }
        over[y * w + x] = hit.sort(byId);
      }
    }
    const fresh = (from, to) => over[to].filter((b) => !over[from].includes(b));
    const stepCost = (from, to) =>
      fresh(from, to).reduce((sum, b) => sum + (clump.includes(b) ? COST_MATE : COST_OTHER), COST_STEP);
    const neighbors = (x, y) => {
      const out = [];
      for (let d = 0; d < 4; d += 1) {
        const nx = x + DX[d];
        const ny = y + DY[d];
        if (nx >= 0 && ny >= 0 && nx < cols && ny < rows) out.push({ x: nx, y: ny, i: ny * w + nx });
      }
      return out;
    };

    // 出口の側の辺に着いているマスから、逆にたどって、出切るまでの重みを全部のマスに付ける
    const edge = { top: [null, 0], bottom: [null, rows - 1], left: [0, null], right: [cols - 1, null] }[exit.side];
    const cost = [];
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const atEdge = edge[0] === x || edge[1] === y;
        const ends = atEdge && inRange(exit, x, y, block.w, block.h);
        cost[y * w + x] = ends ? COST_STEP * (isVertical(exit.side) ? block.h : block.w) : Infinity;
      }
    }
    for (let changed = true; changed; ) {
      changed = false;
      for (let y = 0; y < rows; y += 1) {
        for (let x = 0; x < cols; x += 1) {
          const i = y * w + x;
          for (const n of neighbors(x, y)) {
            const c = cost[n.i] + (cost[n.i] < cost[i] ? stepCost(i, n.i) : Infinity);
            if (c < cost[i]) {
              cost[i] = c;
              changed = true;
            }
          }
        }
      }
    }

    let at = { x: block.x, y: block.y, i: block.y * w + block.x };
    const total = cost[at.i];
    if (total === Infinity) return null;
    const hits = [];
    for (;;) {
      // 重みがちょうど合う隣へ。いくつもあれば、上右下左の順に先のもの
      const from = at;
      const next = neighbors(from.x, from.y).find((n) => cost[n.i] + stepCost(from.i, n.i) === cost[from.i]);
      if (!next) break; // 出口の前に着いた
      for (const b of fresh(from.i, next.i)) if (!hits.includes(b.id)) hits.push(b.id);
      at = next;
    }
    return { cost: total, hits };
  }

  // clump は、押したブロックが先頭の塊（どれにも道がない）。重なる順（同じときは id の小さい順）に返す
  function blockersOf(board, clump) {
    let best = null;
    for (const b of [clump[0]].concat(clump.slice(1).sort(byId))) {
      const found = bestThrough(board, clump, b);
      if (found && (!best || found.cost < best.cost)) best = found;
    }
    return best ? best.hits : [];
  }

  // -------------------------------------------------------------------------
  // アイテム（企画書7節「アイテム」。ロケットは M2）
  // -------------------------------------------------------------------------
  function hitArea(item, at) {
    if (item === 'hammer') return { x: at.x, y: at.y, w: 1, h: 1 };
    if (item === 'bomb') {
      const size = Dopa.config.items.find((i) => i.key === item).size;
      const side = (size - 1) / 2; // 選んだマスから端まで
      return { x: at.x - side, y: at.y - side, w: size, h: size };
    }
    return null;
  }

  function targets(board, item, at) {
    if (!at || !isInt(at.x) || !isInt(at.y)) return [];
    if (at.x < 0 || at.y < 0 || at.x >= board.w || at.y >= board.h) return [];
    const area = hitArea(item, at);
    if (!area) return [];
    return board.blocks
      .filter((b) => b.x < area.x + area.w && area.x < b.x + b.w && b.y < area.y + area.h && area.y < b.y + b.h)
      .map((b) => b.id)
      .sort((a, b) => a - b);
  }

  function useItem(board, item, at) {
    if (!hitArea(item, { x: 0, y: 0 })) return { error: 'noItem' };
    const ids = targets(board, item, at);
    if (!ids.length) return { error: 'noTarget' };
    const steps = [];
    const rec = recorder(steps, board.blocks.length);
    for (const id of ids) {
      const b = blockOf(board, id);
      rec.left -= 1;
      steps.push({ type: 'blockBroken', id, color: b.color, x: b.x, y: b.y, w: b.w, h: b.h, last: rec.left === 0 });
    }
    const rest = withBlocks(board, board.blocks.filter((b) => !ids.includes(b.id)));
    const after = cascade(rest, rec, 1, null, false);
    return { board: after, steps, chain: rec.n };
  }

  // -------------------------------------------------------------------------
  // 盤のデータ（docs/api.md 2.5節）
  // -------------------------------------------------------------------------
  function fromData(data, options) {
    const flip = Boolean(options && options.flip);
    const swap = (options && options.colors) || {};
    const colorOf = (color) => swap[color] || color;
    return {
      w: data.w,
      h: data.h,
      exits: data.exits.map(([color, side, at, len]) => ({
        color: colorOf(color),
        side: flip ? FLIPPED[side] : side,
        at: flip && isVertical(side) ? data.w - at - len : at,
        len,
      })),
      blocks: data.blocks.map(([color, x, y, w, h], id) => ({
        id,
        color: colorOf(color),
        x: flip ? data.w - x - w : x,
        y,
        w,
        h,
      })),
    };
  }

  // 「形が正しい」に反するところ（docs/api.md 2.5節の条件の表の1行目）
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
      const exit = exits.find((e) => e.color === color);
      if (!exit) out.push(name + '：' + color + ' の出口がない');
      else if ((isVertical(exit.side) ? w : h) > exit.len) out.push(name + '：' + color + ' の出口に収まらない大きさ');
      return used.push({ i, color, x, y, w, h });
    });
    for (const e of exits) if (!used.some((b) => b.color === e.color)) out.push(e.color + ' のブロックがない');
    return out;
  }

  Dopa.board = { fromData, problems, reach, path, exitFrom, resolve, move, tap, targets, useItem };
})(typeof globalThis !== 'undefined' ? globalThis : this);
