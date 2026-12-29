// 本物の画面で遊ぶテスト（real-save・real-pointer）が使う、遊び方とくらべ方（T-602h・T-602i。持ち主：e2e）。
// 期待する値は、同じ操作をこちらのエンジン（tests/helpers/engine.js）に渡した view から決める。ページの中を読む道具は support.mjs
import { expect } from 'e2e';
import { createRequire } from 'node:module';
import { PAGE, click, drag, guard, installReader, readUntil, waitReady } from './support.mjs';

const { loadEngine } = createRequire(import.meta.url)('../helpers/engine.js');

export const Dopa = loadEngine();
const { engine, config } = Dopa;
export const OUT = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };
export const plain = (v) => JSON.parse(JSON.stringify(v));

// ---- 開く・閉じる ----

// 下ごしらえをして開く。返す bad() は、いまのページで起きた例外・console.error と、はじめからの外部への通信
export async function begin({ app, browser }, breakStore = null) {
  const net = await guard(browser);
  await installReader(browser);
  if (breakStore) await browser.addInitScript(breakStore.script, breakStore.arg);
  await app.open(PAGE);
  await waitReady(browser);
  const bad = async () => [...(await browser.evaluate(() => window.__dopaProblems)), ...net];
  return {
    bad,
    async clean(why) { expect(await bad(), why).toEqual([]); },
    // 閉じて開き直す：読み直す前に、ここまでの例外などが0件なのを見る
    async reopen() {
      await this.clean('読み直す前に、例外・console.error・外部への通信がない');
      await browser.reload();
      await waitReady(browser);
    },
  };
}

// ---- エンジンから見た、画面に出ているはずのもの ----

export function wantPlay(state) {
  const v = engine.view(state);
  const want = {
    screen: 'play',
    phase: v.phase,
    stage: `${v.stage}/${v.stages}`,
    left: v.blocksLeft,
    moves: v.moves.left,
    undo: v.canUndo,
    blocks: v.board.blocks.map(({ id, color, x, y, w, h }) => ({ id, color, x, y, w, h })).sort((a, b) => a.id - b.id),
    walls: v.board.walls.map(({ x, y }) => `${x},${y}`).sort(),
    card: v.phase === 'clear' ? v.clear.grade : null,
    over: v.phase === 'over',
    stuck: v.phase === 'stuck',
  };
  if (v.phase === 'play') want.streak = v.streak.now >= 2 ? v.streak.now : 0;
  if (v.phase === 'play' || v.phase === 'stuck') want.items = Object.fromEntries(v.items.map((i) => [i.key, i.infinite ? 'いくつでも' : i.left]));
  return plain(want);
}

// 一覧。stars・scores は保存の中身そのもの（前の版の保存では、あとからできたステージの分がない）
export function wantMap(mode, { stars, scores }, run) {
  const done = (k) => (stars[mode][k] || [])[9] > 0;
  return {
    screen: 'map',
    mode,
    resume: run ? mode : null,
    islands: Array.from(config.islands, (_, k) => {
      const open = k === 0 || done(k - 1);
      const row = stars[mode][k] || Array(10).fill(0);
      return {
        open,
        score: (scores[mode][k] || []).reduce((a, b) => a + b, 0),
        stars: open ? row : [],
        lit: open ? row.map((n) => Math.min(n, 3)) : [], // 4 は、★3つとかんむり
      };
    }),
  };
}

// ---- 遊ぶ（本物のマウス） ----

export const see = async (browser, name, want, why) => expect(await readUntil(browser, name, want), why).toEqual(want);
export const seePlay = (browser, state, why) => see(browser, 'play', wantPlay(state), why);

// 画面が替わった直後は、前の画面の連打を受けない決まり（画面の timing.guard）。その長さだけ待ってから押す
export const guardOver = (browser, over = false) => browser.evaluate((o) => {
  const T = globalThis.Dopa.ui.timing();
  return new Promise((r) => setTimeout(() => r(true), (o ? T.over.guard : T.guard) + 50));
}, over);

// タイトルから、モード mode の一覧へ。主ボタン（はじめる・つづきから）まで押すなら go
export async function toMap(browser, mode) {
  await click(browser, `[data-mode="${mode}"]`);
  await see(browser, 'screen', 'map');
}
export async function pressMain(browser) {
  await guardOver(browser);
  await click(browser, '[data-map] [data-primary]');
}

// 操作を1つ、画面とこちらのエンジンの両方にして、画面がエンジンのとおりかを見る。次の state を返す
export async function act(browser, state, action, why = '1手さしたあと') {
  const block = state.board.blocks.find((b) => b.id === action.id);
  if (action.type === 'tap') await click(browser, `[data-block="${action.id}"]`);
  else {
    const exit = Dopa.board.exitFrom(state.board, action.id, action.to);
    if (exit) action.side = exit.side;
    await drag(browser, block, Dopa.board.path(state.board, action.id, action.to), exit ? OUT[exit.side] : null);
  }
  const { state: next, events } = engine.apply(state, action);
  expect(events[0].type, 'テストの手が、エンジンに断られない').not.toBe('rejected');
  if (next.phase === 'clear') return next; // 札は、呼んだ側が見る（すぐ次へ進むので）
  await seePlay(browser, next, why);
  return next;
}

// 出せるブロックを出す手。なければ null
export function outAction(state) {
  for (const { id } of state.board.blocks) {
    const to = Dopa.board.reach(state.board, id).find((p) => p.exit);
    if (to) return state.mode === 'dopa' ? { type: 'tap', id } : { type: 'move', id, to: { x: to.x, y: to.y } };
  }
  return null;
}
// 途中の回 state から、いまの面を消し切るまでの手の列（自動プレイの手を、そのまま写す）
export function planClear(state) {
  if (state.mode === 'dopa') {
    const list = [];
    for (let s = state; s.phase !== 'clear'; s = engine.apply(s, list[list.length - 1]).state) list.push(outAction(s));
    return list;
  }
  const { create, apply } = engine;
  for (let seed = 1; seed <= 200; seed += 1) {
    const list = [];
    let done = false;
    engine.create = () => state;
    engine.apply = (s, action) => {
      const r = apply(s, action);
      if (!done) list.push(action);
      if (r.state.phase === 'clear') done = true;
      return r;
    };
    try {
      Dopa.sim.playOne({ seed, mode: state.mode, player: 'greedy' });
    } finally {
      Object.assign(engine, { create, apply });
    }
    if (done && list.every((a) => a.type === 'move')) return list;
  }
  throw new Error('消し切る手が見つからない');
}
