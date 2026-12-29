'use strict';
// 入っている面の盤そのもので「まだ消し切れるのに終わらせない」（持ち主：qa。T-514。企画書6節「クリア不能」、docs/api.md 3.3・11.3・11.10節）。
// 島の数と仕掛けの種類によらない形：どの島の通常の盤も、途中の場面を作り、./walls.js の総当たり（Dopa.judge を使わない）とくらべる。

const test = require('./thread.js')(__filename); // 別のスレッドで走る（./thread.js）
const assert = require('node:assert/strict');
const G = require('./grid.js');
const W = require('./walls.js');
const { loadEngine } = require('../helpers/engine.js');

const Dopa = loadEngine();
const B = Dopa.board;
const J = Dopa.judge;
const plain = (v) => structuredClone(v);
const KINDS = ['hammer', 'bomb', 'rocket'];
const KITS = [{}, {}, {}, { hammer: 1 }, { bomb: 1 }, { rocket: 1 }, { hammer: 2 }, { bomb: 2 }, { rocket: 2 }, { hammer: 1, bomb: 1 }, { hammer: 1, rocket: 1 }, { bomb: 1, rocket: 1 }];
const PER_BOARD = 30;
const MOST = 11; // 総当たりが打ち切らずに調べられる、残りのブロックの数

test('どの島の通常の盤でも、途中の場面で、まだ消し切れるのに false と言わない（手数とアイテムを変えて、総当たりとくらべる）', (t) => {
  const tally = { scenes: 0, reach: 0, miss: 0, said: 0, cut: 0 };
  const wrong = [];
  const rng = Dopa.rng.create('flow-islands-judge');
  for (const { normal } of plain(Dopa.boards.islands)) {
    for (const id of normal) {
      const data = plain(Dopa.boards.normal.find((d) => d.id === id));
      const g = G.load(data);
      const { moves: line } = G.solve(g);
      for (let k = 0; k < PER_BOARD; k += 1) {
        // 解き方を途中までたどり（残り3〜MOST個）、そこから少し散らす
        const pos = G.startPos(g);
        const keep = 3 + rng.int(MOST - 2);
        for (const [i, x, y] of line) {
          if (pos.filter((p) => p >= 0).length <= keep) break;
          const at = y * g.W + x;
          pos[i] = g.blocks[i].front[at] ? -1 : at;
        }
        for (let n = rng.int(6); n > 0; n -= 1) {
          const alive = [...pos.keys()].filter((i) => pos[i] >= 0);
          if (alive.length < 2) break;
          const i = rng.pick(alive);
          const grid = G.gridOf(g, pos);
          G.paint(g, grid, i, pos[i], 0);
          const to = rng.pick(G.spotsOf(g, grid, i, pos[i]));
          if (!g.blocks[i].front[to]) pos[i] = to;
          else if (rng.int(2)) pos[i] = -1;
        }
        const blocks = data.blocks.flatMap((b, i) => (pos[i] < 0 ? [] : [[b[0], pos[i] % g.W, Math.floor(pos[i] / g.W), b[3], b[4]]]));
        if (!blocks.length || blocks.length > MOST) continue;
        const now = { ...data, blocks };
        const items = { hammer: 0, bomb: 0, rocket: 0, ...rng.pick(KITS) };
        const held = KINDS.some((key) => items[key]);
        const moves = Math.max(0, blocks.length + rng.int(5) - 3 - (held ? rng.int(4) : 0));
        const found = W.search(now, moves, items, 4000);
        const got = J.canClear(B.fromData(now), moves, items);
        tally.scenes += 1;
        if (found === null) tally.cut += 1;
        else if (found) {
          tally.reach += 1;
          if (got === false) wrong.push(`届くのに false ${id} ${JSON.stringify({ moves, items, blocks })}`);
        } else {
          tally.miss += 1;
          if (got === false) tally.said += 1;
          if (got === true) wrong.push(`届かないのに true ${id} ${JSON.stringify({ moves, items, blocks })}`);
        }
      }
    }
  }
  t.diagnostic(JSON.stringify(tally));
  assert.deepEqual(wrong.slice(0, 3), []);
  const faces = Dopa.boards.islands.length * 10;
  assert.ok(tally.scenes >= faces * 20 && tally.reach >= faces * 10 && tally.miss >= faces * 2, JSON.stringify(tally));
  assert.ok(tally.said >= tally.miss * 0.8 && tally.cut <= tally.scenes * 0.05, JSON.stringify(tally));
});

test('どの島の通常の盤でも、解き方の途中の場面で、ちょうど残りの手数あれば false と言わない（置き直しが要る場面）', (t) => {
  let scenes = 0;
  let setups = 0;
  const wrong = [];
  for (const { normal } of plain(Dopa.boards.islands)) {
    for (const id of normal) {
      const data = plain(Dopa.boards.normal.find((d) => d.id === id));
      const g = G.load(data);
      const { moves: line } = G.solve(g);
      const pos = G.startPos(g);
      line.forEach(([i, x, y], k) => {
        const blocks = data.blocks.flatMap((b, j) => (pos[j] < 0 ? [] : [[b[0], pos[j] % g.W, Math.floor(pos[j] / g.W), b[3], b[4]]]));
        const left = line.length - k;
        if (J.canClear(B.fromData({ ...data, blocks }), left, { hammer: 0, bomb: 0, rocket: 0 }) === false) wrong.push(`${id} ${k}手め（残り${left}手） ${JSON.stringify(blocks)}`);
        scenes += 1;
        const at = y * g.W + x;
        if (g.blocks[i].front[at]) pos[i] = -1;
        else {
          pos[i] = at;
          setups += 1;
        }
      });
      assert.ok(pos.every((p) => p < 0), id);
    }
  }
  t.diagnostic(JSON.stringify({ scenes, setups }));
  assert.deepEqual(wrong.slice(0, 3), []);
  assert.ok(scenes >= Dopa.boards.islands.length * 100 && setups >= Dopa.boards.islands.length * 10, `${scenes} ${setups}`);
});
