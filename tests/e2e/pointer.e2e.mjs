// 本物のマウスで遊ぶ（T-602i。持ち主：e2e）。自己テストの指は、ページの中で作った合図。ここは browser.mouse だけで動かす。
// 引数なしで開いた1枚で、画面の比較（基準画像）はしない。
//
// 面の始めの state はページに聞き（もらうアイテムのくじを合わせるため）、そのあとは同じ操作をこちらのエンジンに渡して、
// 1手ごとに、画面に出ているものとくらべる。盤そのものは、公開する盤の一覧（Dopa.boards）と合うことを見る
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { Dopa, OUT, act, begin, guardOver, outAction, plain, planClear, pressMain, see, seePlay, toMap } from './real.mjs';
import { click, waitReady } from './support.mjs';

const { engine, config } = Dopa;
const KEY = 'dopablock.v1';
const ISLANDS = config.islands.length;
const STAGES = 10;

// ページの、いまの回
const stateOf = (browser) => browser.evaluate(() => JSON.parse(JSON.stringify(globalThis.Dopa.ui.app.state)));
// 画面が描き終わるまで（2コマ）
const drawn = (browser) => browser.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))));
const readPlay = (browser) => browser.evaluate(() => window.__real.read.play());
const pageStill = (browser) => browser.evaluate(() => ({ scroll: [scrollX, scrollY], zoom: window.visualViewport ? visualViewport.scale : 1 }));

// 面の始め：盤が、公開する盤の一覧のもので、画面に出ている
async function stageStart(browser, { mode, island, stage }) {
  // 札は、押してもすぐには閉じない（評価とスコアを少し見せてから進む決まり）。次の面が始まるまで待つ
  await browser.evaluate((n) => new Promise((done) => {
    const end = performance.now() + 8000;
    (function look() {
      const s = globalThis.Dopa.ui.app.state;
      if ((s && s.stage === n && s.phase === 'play') || performance.now() > end) done(true);
      else setTimeout(look, 10);
    })();
  }), stage);
  await see(browser, 'screen', 'play');
  const state = await stateOf(browser);
  expect([state.mode, state.island, state.stage, state.phase]).toEqual([mode, island, stage, 'play']);
  const id = Dopa.boards.islands[island - 1][mode][stage - 1];
  const first = Dopa.board.fromData(Dopa.boards[mode].find((b) => b.id === id));
  expect(plain(state.board.blocks), `${island}-${stage} の盤は ${id}`).toEqual(plain(first.blocks));
  expect(plain(state.board.walls || []), `${island}-${stage} のかべ`).toEqual(plain(first.walls || []));
  await seePlay(browser, state, `${mode} の ${island}-${stage} が始まる`);
  return state;
}

// ますの大きさと位置
const gridOf = (browser) => browser.evaluate(() => window.__real.grid());
const centerOf = (g, block, p) => [g.left + (p.x + block.w / 2) * g.cell, g.top + (p.y + block.h / 2) * g.cell];

// 画面のブロックが、かべとほかのブロックに重なっている組。0.1マスまでは、目で読む数の丸め
function overlaps(got) {
  const walls = got.walls.map((s) => { const [x, y] = s.split(',').map(Number); return { id: `かべ ${s}`, x, y, w: 1, h: 1 }; });
  const out = [];
  got.blocks.forEach((a, i) => [...got.blocks.slice(i + 1), ...walls].forEach((b) => {
    const wide = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const tall = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (wide > 0.15 && tall > 0.15) out.push(`${a.id} と ${b.id}`);
  }));
  return out;
}

// 置き場に、回 run と積み上がり progress を入れて開き直す
async function openWith(browser, page, { run = null, progress }) {
  const data = { ...Dopa.save.empty(), progress, mode: 'normal', runs: { normal: run, dopa: null } };
  await browser.evaluate(({ key, value }) => {
    localStorage.clear();
    localStorage.setItem(key, value);
    Storage.prototype.setItem = () => {}; // 閉じるページが、あとから書かないように
  }, { key: KEY, value: Dopa.save.serialize(data) });
  await page.reopen();
}
// 通常の、ステージ1〜n をクリアしたあとの積み上がり（続けて開く）
function clearedUpTo(n) {
  const progress = plain(Dopa.save.empty().progress);
  for (let k = 0; k < n; k += 1) {
    progress.stars.normal[k] = Array(STAGES).fill(1);
    progress.scores.normal[k] = Array(STAGES).fill(1000);
  }
  return progress;
}

// ブロックの、見えている位置（丸めない。マス）
const exactly = (browser, block) => browser.evaluate((b) => {
  const g = window.__real.grid();
  const r = document.querySelector(`[data-block="${b.id}"]`).getBoundingClientRect();
  return { x: ((r.left + r.right) / 2 - g.left) / g.cell - b.w / 2, y: ((r.top + r.bottom) / 2 - g.top) / g.cell - b.h / 2 };
}, plain(block));

// ---- 1〜3 ----

test('real-pointer 1: 引くと指に付いてきて、出口の外へ押すと離す前に出る', async ({ app, browser }) => {
  const page = await begin({ app, browser });
  await toMap(browser, 'normal');
  await pressMain(browser);
  let state = await stageStart(browser, { mode: 'normal', island: 1, stage: 1 });
  const g = await gridOf(browser);

  // 出口まで、2マス以上動いて出るブロック
  const pick = state.board.blocks.map((block) => {
    const to = Dopa.board.reach(state.board, block.id).find((p) => p.exit && p.steps >= 2);
    return to && { block, to };
  }).find(Boolean) || null;
  // 出せるブロックがない・近すぎるときは、置き直しで見る
  const free = pick || state.board.blocks.map((block) => {
    const to = Dopa.board.reach(state.board, block.id).filter((p) => !p.exit).sort((a, b) => b.steps - a.steps)[0];
    return to && to.steps >= 1 && { block, to };
  }).find(Boolean);
  const { block, to } = free;
  const way = Dopa.board.path(state.board, block.id, { x: to.x, y: to.y });

  // 引いている途中：1マスを4つに分けて動かし、そのたびに、ブロックが指からのずれ0.1マス以内
  const before = await pageStill(browser);
  await browser.mouse.move(...centerOf(g, block, block));
  await browser.mouse.down();
  for (let i = 1; i < way.length; i += 1) {
    for (let k = 1; k <= 4; k += 1) {
      const p = { x: way[i - 1].x + ((way[i].x - way[i - 1].x) * k) / 4, y: way[i - 1].y + ((way[i].y - way[i - 1].y) * k) / 4 };
      await browser.mouse.move(...centerOf(g, block, p));
      await drawn(browser);
      const seen = await exactly(browser, block);
      expect(Math.max(Math.abs(seen.x - p.x), Math.abs(seen.y - p.y)), `指 ${p.x},${p.y} に、ブロック ${seen.x},${seen.y}`).toBeLessThanOrEqual(0.1 + 1e-6);
    }
  }
  expect((await readPlay(browser)).moves, '離すまでは、手数が減らない').toBe(engine.view(state).moves.left);

  // 元のマスへ引き返して離すと、0手
  for (const p of way.slice(0, -1).reverse()) await browser.mouse.move(...centerOf(g, block, p));
  await browser.mouse.up();
  await seePlay(browser, state, '元のマスで離すと0手');
  expect(await pageStill(browser), '盤の上で引いても、ページが動かない').toEqual(before);

  // 出口の外へ押すと、ボタンを離す前に出る
  const out = outAction(state);
  const exit = Dopa.board.exitFrom(state.board, out.id, out.to);
  const b = state.board.blocks.find((x) => x.id === out.id);
  await browser.mouse.move(...centerOf(g, b, b));
  await browser.mouse.down();
  const path = Dopa.board.path(state.board, out.id, out.to);
  for (const p of path.slice(1)) await browser.mouse.move(...centerOf(g, b, p));
  const last = path[path.length - 1];
  const side = OUT[exit.side];
  for (const push of [0.15, 0.45]) await browser.mouse.move(...centerOf(g, b, { x: last.x + side.x * push, y: last.y + side.y * push }));
  const moves = engine.view(state).moves.left;
  state = engine.apply(state, { ...out, side: exit.side }).state;
  await seePlay(browser, state, 'ボタンを離す前に出て、手数が1減る');
  const v = engine.view(state);
  expect([v.streak.now, v.moves.left], 'れんぞくが1、手数が1減る').toEqual([1, moves - 1]);
  await browser.mouse.up();
  await seePlay(browser, state, '離しても、もう何も起きない');
  expect(await pageStill(browser), 'ページが動かない').toEqual({ scroll: [0, 0], zoom: 1 });
  await page.clean('終わり');
});

test('real-pointer 3: 「もどす」・ハンマー・「ステージ」を、本物のクリックで使える', async ({ app, browser }) => {
  const page = await begin({ app, browser });
  await toMap(browser, 'normal');
  await pressMain(browser);
  let state = await stageStart(browser, { mode: 'normal', island: 1, stage: 1 });
  const start = state;
  state = await act(browser, state, outAction(state));
  await guardOver(browser);
  await click(browser, '[data-undo]');
  state = engine.apply(state, { type: 'undo' }).state;
  await seePlay(browser, state, '「もどす」で、前の盤');
  expect(plain(state.board.blocks)).toEqual(plain(start.board.blocks));

  // ハンマー：持つ → 盤を押す。持っただけでは、盤は変わらない
  const target = state.board.blocks[0];
  await click(browser, '[data-item="hammer"]');
  await seePlay(browser, state, 'ハンマーを持っただけ');
  await click(browser, `[data-block="${target.id}"]`);
  const { state: hit, events } = engine.apply(state, { type: 'item', item: 'hammer', x: target.x, y: target.y });
  expect(events[0].type, 'こちらのエンジンに断られない').not.toBe('rejected');
  state = hit;
  await seePlay(browser, state, 'ハンマーで1個こわす');

  await click(browser, '[data-go="map"]');
  await see(browser, 'screen', 'map', '「ステージ」で一覧へ');
  await pressMain(browser);
  await seePlay(browser, state, '一覧の「つづきから」で、同じ所');
  await page.clean('終わり');
});

// ---- 4 ドパモードの30面を、クリックだけで ----

test('real-pointer 4: ドパモードの30面を、クリックだけで通せる', { timeout: 480_000 }, async ({ app, browser }) => {
  const page = await begin({ app, browser });
  await toMap(browser, 'dopa');
  for (let island = 1; island <= ISLANDS; island += 1) {
    await guardOver(browser);
    if (island === 1) await pressMain(browser);
    else await click(browser, `[data-map] [data-island="${island}"] [data-stage="1"]`);
    for (let stage = 1; stage <= STAGES; stage += 1) {
      let state = await stageStart(browser, { mode: 'dopa', island, stage });
      for (const action of planClear(state)) state = await act(browser, state, action, `${island}-${stage}：1個出す`);
      expect(state.phase).toBe('clear');
      const { grade } = engine.view(state).clear;
      const shown = await browser.evaluate(() => new Promise((done) => {
        const end = performance.now() + 8000;
        (function look() {
          const n = document.querySelector('[data-grade]');
          if (n || performance.now() > end) done(n && n.getAttribute('data-grade'));
          else setTimeout(look, 10);
        })();
      }));
      expect(shown, `${island}-${stage} の札`).toBe(grade);
      await click(browser, '[data-board]');
    }
    await see(browser, 'screen', 'finale', `ステージ ${island} のお祝い`);
    await guardOver(browser);
    await click(browser, '[data-finale]');
    await see(browser, 'screen', 'result', `ステージ ${island} の結果`);
    await guardOver(browser);
    await click(browser, '[data-go="map"]');
    await see(browser, 'screen', 'map', '「ステージへ」で一覧へ');
  }
  const map = await browser.evaluate(() => window.__real.read.map());
  expect(map.islands.map((i) => i.stars.length), '3ステージとも、10面が並ぶ').toEqual(Array(ISLANDS).fill(STAGES));
  expect(map.islands.flatMap((i) => i.lit).filter((n) => n < 1), '★のない面').toEqual([]);
  await page.clean('終わり');
  await browser.reload();
  await waitReady(browser);
  await toMap(browser, 'dopa');
  expect((await browser.evaluate(() => window.__real.read.map())).islands, '開き直しても、★が残る').toEqual(map.islands);
  await page.clean('開き直したあと');
});

// ---- 5 通常の4つの面を、引くだけで ----

// 通常で、ステージ island の面 stage を始めたところ。6面めから、自動プレイで進める（始められるのは1面めと6面めだけ）
function runAt(island, stage, progress) {
  for (let seed = 1; seed <= 200; seed += 1) {
    let state = engine.create({ seed, mode: 'normal', island, stage: stage > 5 ? 6 : 1, startItems: ['hammer'], progress });
    while (state.stage < stage && state.phase === 'play') {
      let list;
      try { list = planClear(state); } catch (e) { break; }
      for (const action of list) state = engine.apply(state, action).state;
      if (state.phase === 'clear') state = engine.apply(state, { type: 'next' }).state;
    }
    if (state.phase === 'play' && state.stage === stage) return state;
  }
  throw new Error(`${island}-${stage} まで進めない`);
}

// 盤の中のブロックを、となりのかべ（かべのない盤では、となりのブロック）へ1マス分押しつける。めりこまず、引き返して離せば0手
async function pushInto(browser, state) {
  const { board } = state;
  const cells = (b) => Array.from({ length: b.w * b.h }, (_, i) => `${b.x + (i % b.w)},${b.y + Math.floor(i / b.w)}`);
  const walls = (board.walls || []).map(({ x, y }) => `${x},${y}`);
  const hard = new Set(walls.length ? walls : board.blocks.flatMap(cells));
  let found = null;
  for (const b of board.blocks) {
    const own = new Set(cells(b));
    const others = new Set(board.blocks.filter((o) => o !== b).flatMap(cells));
    const inside = (c) => { const [x, y] = c.split(',').map(Number); return x >= 0 && y >= 0 && x < board.w && y < board.h; };
    for (const d of Object.values(OUT)) {
      const next = cells({ ...b, x: b.x + d.x, y: b.y + d.y }).filter((c) => !own.has(c));
      // かべのある盤では、じゃまなのがかべだけの組を選ぶ（ほかのブロックで止まったのを、かべで止まったと数えない）
      if (!found && next.every(inside) && next.some((c) => hard.has(c)) && (!walls.length || !next.some((c) => others.has(c)))) found = { b, d };
    }
  }
  expect(found, 'かべかブロックのとなりのブロック').not.toBe(null);
  const { b, d } = found;
  const g = await gridOf(browser);
  await browser.mouse.move(...centerOf(g, b, b));
  await browser.mouse.down();
  for (const k of [0.25, 0.5, 0.75, 1]) {
    await browser.mouse.move(...centerOf(g, b, { x: b.x + d.x * k, y: b.y + d.y * k }));
    await drawn(browser);
    expect(overlaps(await readPlay(browser)), `ブロック ${b.id} を ${d.x},${d.y} へ ${k} マス押しつける`).toEqual([]);
  }
  await browser.mouse.move(...centerOf(g, b, b));
  await browser.mouse.up();
  await seePlay(browser, state, '引き返して離すと0手');
}

for (const [island, stage] of [[1, 1], [2, 1], [3, 1], [3, 8]]) {
  test(`real-pointer 5: 通常の ${island}-${stage} を、引くだけで消し切る`, { timeout: 240_000 }, async ({ app, browser }) => {
    const page = await begin({ app, browser });
    const progress = clearedUpTo(island - 1);
    await openWith(browser, page, { progress, run: runAt(island, stage, progress) });
    await click(browser, '[data-resume]');
    let state = await stageStart(browser, { mode: 'normal', island, stage });
    expect(overlaps(await readPlay(browser)), '始めの盤').toEqual([]);
    await pushInto(browser, state);
    for (const action of planClear(state)) {
      expect(action.type, '引く操作だけ').toBe('move');
      state = await act(browser, state, action);
      if (state.phase !== 'clear') expect(overlaps(await readPlay(browser)), 'ブロックが、かべとほかのブロックに重ならない').toEqual([]);
    }
    expect(state.phase).toBe('clear');
    const { grade, stars, crown, score } = engine.view(state).clear;
    await see(browser, 'card', { grade, stars, crown, score }, '札の評価・★・スコア');
    await page.clean('終わり');
  });
}
