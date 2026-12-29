// 本物の localStorage と、本物のページの読み直し（T-602h。持ち主：e2e）。
// 自己テストは、作りものの置き場で、開き直しをまねている。ここは、引数なしで開いた1枚を本物のマウスで遊び、閉じて開き直す。
// 画面の比較（基準画像）はしない。
//
// 期待する値は、画面からは写さない：盤・手数・アイテム・評価は、同じ操作をこちらのエンジン（tests/helpers/engine.js）に渡した view、
// ★・スコア・かけらは、入れた保存の中身から決める
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PAGE, click, drag, guard, installReader, pathOf, readSelftest, readUntil, waitReady } from './support.mjs';

const require = createRequire(import.meta.url);
const { loadEngine } = require('../helpers/engine.js');
const { makeSaves } = require('../helpers/make-saves.js');

const Dopa = loadEngine();
const { engine, progress: P, config } = Dopa;
const KEY = 'dopablock.v1'; // 保存のキー（docs/api.md 8節）。変わったら、遊んでいる人の保存が読めなくなる
const MODES = ['normal', 'dopa'];
const OUT = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };
const plain = (v) => JSON.parse(JSON.stringify(v));

// ---- 開く・閉じる ----

// 下ごしらえをして開く。返す bad() は、いまのページで起きた例外・console.error と、はじめからの外部への通信
async function begin({ app, browser }, breakStore = null) {
  const net = await guard(browser);
  await installReader(browser);
  if (breakStore) await browser.addInitScript(breakIt, breakStore);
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

// 置き場にある文字列
const stored = (browser) => browser.evaluate((key) => localStorage.getItem(key), KEY);

// 保存 text を入れて開き直す（null なら、まだ何もない端末）。閉じるページが、あとから書かないようにする
async function openWith(browser, page, text) {
  await browser.evaluate(({ key, value }) => {
    localStorage.clear();
    if (value !== null) localStorage.setItem(key, value);
    Storage.prototype.setItem = () => {};
  }, { key: KEY, value: text });
  await page.reopen();
  expect(await stored(browser), '開いただけでは書かない').toBe(text);
}

// ---- エンジンから見た、画面に出ているはずのもの ----

function wantPlay(state) {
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
function wantMap(mode, { stars, scores }, run) {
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

const MODELS = Array.from(config.models, (m) => m.need);
// かけらが shards 個のとき、いま作っている模型までの残り。全部できていれば null
function nextOf(shards) {
  let left = shards;
  for (const need of MODELS) {
    if (left < need) return need - left;
    left -= need;
  }
  return null;
}
function wantTitle({ progress, sound, runs, mode }, lost = false) {
  const run = runs[mode] || runs.normal || runs.dopa;
  const v = run && engine.view(run);
  return {
    screen: 'title',
    name: 'ドパブロック',
    modes: ['dopa', 'normal'],
    resume: run ? run.mode : null,
    note: run ? `${v.modeLabel}・${v.islandLabel}・${v.stage}めんめ` : null,
    next: nextOf(progress.shards),
    sound: sound ? '音 あり' : '音 なし',
    lost,
  };
}

// ---- 遊ぶ（本物のマウス） ----

const see = async (browser, name, want, why) => expect(await readUntil(browser, name, want), why).toEqual(want);
const seePlay = (browser, state, why) => see(browser, 'play', wantPlay(state), why);

// 画面が替わった直後は、前の画面の連打を受けない決まり（画面の timing.guard）。その長さだけ待ってから押す
const guardOver = (browser, over = false) => browser.evaluate((o) => {
  const T = globalThis.Dopa.ui.timing();
  return new Promise((r) => setTimeout(() => r(true), (o ? T.over.guard : T.guard) + 50));
}, over);

// タイトルから、モード mode の一覧へ。主ボタン（はじめる・つづきから）まで押すなら go
async function toMap(browser, mode) {
  await click(browser, `[data-mode="${mode}"]`);
  await see(browser, 'screen', 'map');
}
async function pressMain(browser) {
  await guardOver(browser);
  await click(browser, '[data-map] [data-primary]');
}

// いまの一覧の1つめのステージの1面めを、はじめて遊ぶ。返すのは、こちらのエンジンの同じ回（ちがうのは、もらうアイテムのくじだけ）
async function startFirst(browser, mode) {
  await toMap(browser, mode);
  await pressMain(browser);
  const state = engine.create({ seed: 1, mode, island: 1, stage: 1, startItems: ['hammer'], progress: Dopa.save.empty().progress });
  await seePlay(browser, state, `${mode} の1面めが始まる`);
  return state;
}

// 操作を1つ、画面とこちらのエンジンの両方にして、画面がエンジンのとおりかを見る。次の state を返す
async function act(browser, state, action, why = '1手さしたあと') {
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
function outAction(state) {
  for (const { id } of state.board.blocks) {
    const to = Dopa.board.reach(state.board, id).find((p) => p.exit);
    if (to) return state.mode === 'dopa' ? { type: 'tap', id } : { type: 'move', id, to: { x: to.x, y: to.y } };
  }
  return null;
}
// 出さずに置く手で、まだ遊べるもの。ok で、置いたあとの条件を足せる
function putAction(state, ok = () => true) {
  for (const { id } of state.board.blocks) {
    for (const { x, y, steps, exit } of Dopa.board.reach(state.board, id)) {
      if (!steps || exit) continue;
      const action = { type: 'move', id, to: { x, y } };
      const next = engine.apply(state, action).state;
      if (next.phase === 'play' && ok(next)) return action;
    }
  }
  return null;
}

// 途中の回 state から、いまの面を消し切るまでの手の列（自動プレイの手を、そのまま写す）
function planClear(state) {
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

// 出た札を、出そろうまで待って読み、エンジンの評価とくらべる
async function seeCard(browser, state) {
  const { grade, stars, crown, score } = engine.view(state).clear;
  await see(browser, 'card', { grade, stars, crown, score }, '札の評価・★・スコア');
}

// ---- 1〜4 ----

test('real-save 1: 閉じて開き直しても、続きが同じ', async ({ app, browser }) => {
  const page = await begin({ app, browser });
  let state = await startFirst(browser, 'normal');
  const at0 = plain(state.board.blocks);
  state = await act(browser, state, putAction(state, (s) => outAction(s) && outAction(engine.apply(s, outAction(s)).state)));
  state = await act(browser, state, outAction(state));
  state = await act(browser, state, outAction(state));
  // くらべるものが、始めの盤とちがう：3手、2個出した、2れんぞく、もどせる
  const v = engine.view(state);
  expect([v.moves.used, v.blocksLeft, v.streak.now, v.canUndo]).toEqual([3, at0.length - 2, 2, true]);

  await page.reopen();
  const data = { ...Dopa.save.empty(), mode: 'normal', runs: { normal: state, dopa: null } };
  await see(browser, 'title', wantTitle(data), 'タイトルに「つづきから」');
  await click(browser, '[data-resume]');
  await seePlay(browser, state, '開き直して「つづきから」：盤・手数・アイテム・れんぞく・もどす');

  // 「もどす」は、使えると見えるだけでなく、閉じる前の手がもどる。もどしたことも残る
  await guardOver(browser);
  await click(browser, '[data-undo]');
  state = engine.apply(state, { type: 'undo' }).state;
  await seePlay(browser, state, '開き直したあとの「もどす」');

  // こんどは読み直しでなく、新しいタブで開いて、前のタブを閉じる
  await page.clean('閉じる前');
  const [old] = browser.tabs();
  await browser.newTab();
  await old.close();
  await app.open(PAGE);
  await waitReady(browser);
  await click(browser, '[data-resume]');
  await seePlay(browser, state, '別のタブで開いて「つづきから」');
  await act(browser, state, outAction(state), '続きから、もう1手');
  await page.clean('終わり');
});

test('real-save 2: 2つのモードの続きが別々に残る', async ({ app, browser }) => {
  const page = await begin({ app, browser });
  let normal = await startFirst(browser, 'normal');
  normal = await act(browser, normal, putAction(normal, outAction));
  normal = await act(browser, normal, outAction(normal));
  await click(browser, '[data-go="map"]');
  await see(browser, 'screen', 'map');
  await click(browser, '[data-go="title"]');
  await see(browser, 'screen', 'title');
  let dopa = await startFirst(browser, 'dopa');
  dopa = await act(browser, dopa, outAction(dopa));
  dopa = await act(browser, dopa, outAction(dopa));

  await page.reopen();
  const data = { ...Dopa.save.empty(), mode: 'dopa', runs: { normal, dopa } };
  await see(browser, 'title', wantTitle(data), 'タイトルの「つづきから」は、最後に遊んだモード');
  for (const state of [dopa, normal]) {
    const { mode } = state;
    await toMap(browser, mode);
    await see(browser, 'map', wantMap(mode, data.progress, state), `${mode} の一覧に「つづきから」`);
    await pressMain(browser);
    await seePlay(browser, state, `${mode} の続き`);
    await click(browser, '[data-go="map"]');
    await see(browser, 'screen', 'map');
    await click(browser, '[data-go="title"]');
    await see(browser, 'screen', 'title');
  }
  await page.clean('終わり');
});

test('real-save 3: ★は、札が出た時点で残っている', async ({ app, browser }) => {
  const page = await begin({ app, browser });
  let state = await startFirst(browser, 'normal');
  for (const action of planClear(state)) state = await act(browser, state, action);
  expect(state.phase).toBe('clear');
  const { grade, stars, crown, score } = engine.view(state).clear;
  await browser.evaluate((g) => new Promise((done, fail) => { // 札が出たら、すぐ閉じる
    const end = performance.now() + 8000;
    (function look() {
      if (document.querySelector(`[data-grade="${g}"]`)) done(true);
      else if (performance.now() > end) fail(new Error('札が出ない'));
      else setTimeout(look, 5);
    })();
  }), grade);
  await page.reopen();

  expect(JSON.parse(await stored(browser)).runs.normal.phase, '札が出ているあいだに閉じた').toBe('clear');
  const marks = { stars: { normal: [[crown ? 4 : stars, ...Array(9).fill(0)]] }, scores: { normal: [[score]] } };
  await toMap(browser, 'normal');
  await see(browser, 'map', wantMap('normal', marks, state), '一覧の1面めに、★とスコア');
  await pressMain(browser);
  await seeCard(browser, state);
  await click(browser, '[data-board]'); // 札を押して、次の面へ
  const next = wantPlay(engine.apply(state, { type: 'next' }).state);
  const got = await readUntil(browser, 'play', { ...next, items: null }, 3_000); // もらうアイテムは、くじなのでくらべない
  expect(got.items, 'アイテムの並び').toBeTruthy();
  expect({ ...got, items: null }, '「つづきから」で、次の面へ進める').toEqual({ ...next, items: null });
  await page.clean('終わり');
});

test('real-save 4: 「音 なし」が残る', async ({ app, browser }) => {
  const page = await begin({ app, browser });
  for (const label of ['音 なし', '音 あり', '音 なし']) {
    await click(browser, '[data-sound]');
    const want = { ...wantTitle(Dopa.save.empty()), sound: label };
    await see(browser, 'title', want, `押して「${label}」`);
    await page.reopen();
    await see(browser, 'title', want, `開き直しても「${label}」`);
  }
  await page.clean('終わり');
});

// ---- 5 試遊の版の保存 ----

const file = (name) => JSON.parse(readFileSync(new URL(`../engine/${name}`, import.meta.url), 'utf8'));
const SOURCES = [
  { name: '9回めの試遊の版', count: 21, islands: [1], load: () => file('saved-c671554.json') },
  { name: '10回めの試遊の版', count: 32, islands: [1, 2], load: () => file('saved-0bb47f2.json') },
  { name: 'いまの版', count: 34, islands: [1, 2, 3], load: () => makeSaves().saves },
];

// 置き場にある積み上がり（★・スコア・かけら）
const readProgress = async (browser) => JSON.parse(await stored(browser)).progress;

// 続きのある保存から、1つ先へ進める。{ state: 進めたあと, progress: 残っているはずの積み上がり }
async function forward(browser, state, progress, finish) {
  if (state.phase === 'play') {
    const next = await act(browser, state, outAction(state) || putAction(state), '続きから1手');
    if (next.phase === 'clear') await seeCard(browser, next);
    return { state: next, progress: next.phase === 'clear' ? P.addStars(progress, next).progress : progress };
  }
  if (state.phase === 'over' && engine.view(state).canUndo && !finish) {
    await guardOver(browser, true);
    await click(browser, '[data-over] [data-undo]');
    const next = engine.apply(state, { type: 'undo' }).state;
    await seePlay(browser, next, '「ここまで！」から1手もどす');
    return { state: next, progress };
  }
  let next;
  if (state.phase === 'clear') {
    await click(browser, '[data-board]');
    next = engine.apply(state, { type: 'next' }).state;
    if (next.phase === 'play') {
      await seePlay(browser, next, '札から次の面へ');
      return { state: next, progress };
    }
    await see(browser, 'screen', 'finale', '10面めの札から、お祝いへ');
  } else {
    if (state.phase === 'over') {
      await guardOver(browser, true);
      await click(browser, '[data-finish]');
    } else {
      await click(browser, '[data-giveup]'); // 2回押し
      await click(browser, '[data-giveup]');
    }
    next = engine.apply(state, { type: 'giveUp' }).state;
    await see(browser, 'screen', 'result', '結果へ');
  }
  expect(next.phase).toBe('result');
  return { state: null, progress: P.addRun(progress, next).progress };
}

async function checkSave(browser, page, text, seen) {
  const raw = JSON.parse(text);
  await openWith(browser, page, text);
  await see(browser, 'title', wantTitle(raw), 'タイトル');
  for (const mode of MODES) {
    const run = raw.runs[mode];
    await toMap(browser, mode);
    await see(browser, 'map', wantMap(mode, raw.progress, run), `${mode} の一覧の★とスコア`);
    if (run) {
      await pressMain(browser);
      await seePlay(browser, run, `${mode} の「つづきから」`);
      await openWith(browser, page, text); // 札は、しばらくで次の面へ進んでしまうので、保存を入れ直して開く
    } else {
      await click(browser, '[data-go="title"]');
      await see(browser, 'screen', 'title');
    }
  }
  // タイトルの「つづきから」で1つ先へ進めて、閉じて開き直す
  const run = raw.runs[raw.mode] || raw.runs.normal || raw.runs.dopa;
  if (!run) return;
  const { progress } = Dopa.save.parse(text).data;
  for (const finish of run.phase === 'over' ? [false, true] : [false]) {
    if (finish) await openWith(browser, page, text);
    await click(browser, '[data-resume]');
    await seePlay(browser, run, 'タイトルの「つづきから」');
    const after = await forward(browser, run, progress, finish);
    await page.reopen();
    const now = await readProgress(browser);
    expect(now, '進めたあとの★・スコア・かけら').toEqual(plain(after.progress));
    expect(now.shards >= raw.progress.shards, `かけらが減らない（${raw.progress.shards} → ${now.shards}）`).toBe(true);
    for (const mode of MODES) {
      raw.progress.stars[mode].forEach((row, k) => row.forEach((n, i) => {
        expect(now.stars[mode][k][i] >= n && now.scores[mode][k][i] >= raw.progress.scores[mode][k][i], `${mode} ${k + 1}-${i + 1} の★とスコアが減らない`).toBe(true);
      }));
    }
    await toMap(browser, run.mode);
    await see(browser, 'map', wantMap(run.mode, now, after.state), '進めて開き直したあとの一覧');
    seen.push({ island: run.island, phase: run.phase });
  }
}

for (const source of SOURCES) {
  test(`real-save 5: ${source.name}の保存`, { timeout: 480_000 }, async ({ app, browser }) => {
    const page = await begin({ app, browser });
    const saves = Object.entries(source.load());
    expect(saves.length, '場面の数').toBe(source.count);
    const failed = [];
    const seen = [];
    for (const [name, text] of saves) {
      try { // 落ちた場面があっても、ほかの場面を全部見てから、まとめて不合格にする
        await checkSave(browser, page, text, seen);
      } catch (e) {
        failed.push(`${name}：${e.message}`);
      }
    }
    expect(failed).toEqual([]);
    // 進めてみた場面に、作ったステージと、止まり方が全部ある
    expect([...new Set(seen.map((s) => s.island))].sort()).toEqual(source.islands);
    expect([...new Set(seen.map((s) => s.phase))].sort()).toEqual(['clear', 'over', 'play', 'stuck']);
    await page.clean('終わり');
  });
}

// ---- 6 こわれた保存 ----

test('real-save 6: こわれた保存でも、ふつうのタイトルから遊べる', { timeout: 240_000 }, async ({ app, browser }) => {
  const page = await begin({ app, browser });
  const good = file('saved-0bb47f2.json')['両方のモードの途中（通常は 2-6 の途中。もどせる）'];
  const cuts = [1, Math.floor(good.length / 2), good.length - 1].map((n) => [`${n} 文字で切れた`, good.slice(0, n)]);
  const odd = ['null', '[]', '{}', '0', '"ドパブロック"', 'こわれた', '{"format":99,"progress":{"shards":5}}', '{"format":2}', '{"format":2,"progress":null}', '{"format":2,"progress":{"shards":-1}}', '{"format":2,"progress":{"shards":"たくさん"}}'];
  const saves = [['まだ何もない', null], ['空の文字列', ''], ...cuts, ...odd.map((s) => [s, s])];
  const fresh = wantTitle(Dopa.save.empty());
  for (const [name, text] of saves) {
    await openWith(browser, page, text);
    await see(browser, 'title', fresh, `${name}：ふつうのタイトル`);
    const mode = text === '' ? 'dopa' : 'normal';
    const state = await startFirst(browser, mode);
    const next = await act(browser, state, outAction(state), `${name}：1手さす`);
    // 遊んだ分から、ふつうの保存になる
    await page.reopen();
    await click(browser, '[data-resume]');
    await seePlay(browser, next, `${name}：開き直して続きから`);
  }
  await page.clean('終わり');
});

// ---- 7 保存できない端末 ----

// ページが動く前に、本物の localStorage をこわす。window.__hits に、こわれた所を画面が使った回数
function breakIt(kind) {
  window.__hits = 0;
  const hit = () => {
    window.__hits += 1;
    throw new DOMException('使えない', 'SecurityError');
  };
  if (kind === '触ると例外') Object.defineProperty(window, 'localStorage', { get: hit, configurable: true });
  if (kind === 'null') Object.defineProperty(window, 'localStorage', { get() { window.__hits += 1; return null; }, configurable: true });
  if (kind === '読むと例外') Storage.prototype.getItem = hit;
  if (kind === '書くと例外') Storage.prototype.setItem = hit;
}

// 「ここでは とじると きえるよ」は、じっさいに書けなかったときだけ出る（docs/api.md 8節の unsaved）。読むほうだけがこわれた端末では、書けているので出ない
for (const [kind, lost] of [['触ると例外', true], ['読むと例外', false], ['書くと例外', true], ['null', true]]) {
  test(`real-save 7: 保存できない端末（${kind}）`, async ({ app, browser }) => {
    const page = await begin({ app, browser }, kind);
    const hits = () => browser.evaluate(() => window.__hits);
    const data = Dopa.save.empty();
    await see(browser, 'title', wantTitle(data), 'ふつうのタイトル。かけらがないうちは、「きえるよ」は出ない');
    let state = await startFirst(browser, 'dopa');
    for (const action of planClear(state)) state = await act(browser, state, action);
    expect(state.phase).toBe('clear');
    await seeCard(browser, state);
    await click(browser, '[data-board]');
    state = engine.apply(state, { type: 'next' }).state;
    await seePlay(browser, state, '次の面へ');
    state = await act(browser, state, outAction(state), '次の面で1つ出す');
    expect(await hits(), 'こわした置き場を、画面が使おうとした').toBeGreaterThan(0);

    // 一覧から1面めを始め直すと、いまの回が閉じて、かけらが入る
    await click(browser, '[data-go="map"]');
    await see(browser, 'screen', 'map');
    await guardOver(browser);
    await click(browser, '[data-map] [data-island="1"] [data-stage="1"]');
    const again = engine.create({ seed: 1, mode: 'dopa', island: 1, stage: 1 });
    await seePlay(browser, again, '1面めから、もう一度');
    data.progress = P.addRun(data.progress, engine.apply(state, { type: 'giveUp' }).state).progress;
    expect(data.progress.shards).toBeGreaterThan(0);
    await click(browser, '[data-go="map"]');
    await see(browser, 'screen', 'map');
    await click(browser, '[data-go="title"]');
    await see(browser, 'title', wantTitle({ ...data, mode: 'dopa', runs: { normal: null, dopa: again } }, lost), 'かけらがあるときのタイトル');

    // 閉じると消えるが、開けば、また始めから遊べる
    await page.reopen();
    await see(browser, 'title', wantTitle(Dopa.save.empty()), '開き直すと、始めから');
    await page.clean('終わり');
  });
}

// ---- 8 確認用の URL ----

test('real-save 8: 確認用の URL で開いても、本物の保存は変わらない', async ({ app, browser }) => {
  const page = await begin({ app, browser });
  const text = file('saved-0bb47f2.json')['両方のモードの途中（通常は 2-6 の途中。もどせる）'];
  await openWith(browser, page, text);
  const same = async (why) => expect(await browser.evaluate(() => ({ ...localStorage })), why).toEqual({ [KEY]: text });
  const open = async (url) => {
    await app.open(url);
    await waitReady(browser);
    await same(`${url} を開いただけ`);
  };

  // プレイ画面の見本で、1手さす
  await open(pathOf({ screen: 'play', preset: 'normal' }, { selftest: false }));
  const state = await browser.evaluate(() => JSON.parse(JSON.stringify(globalThis.Dopa.ui.app.state)));
  await act(browser, state, outAction(state), '見本で1つ出す');
  await same('見本で遊んだあと');
  await page.clean('見本');

  // タイトルから始めて、音も変える
  for (const url of [`${PAGE}?screen=title`, `${PAGE}?seed=5`]) {
    await open(url);
    await see(browser, 'title', wantTitle(Dopa.save.empty()), `${url} では、本物の保存を読まない`);
    await click(browser, '[data-sound]');
    const fresh = await startFirst(browser, 'normal');
    await act(browser, fresh, outAction(fresh));
    await same(`${url} で遊んだあと`);
    await page.clean(url);
  }

  // 自己テスト（作りものの置き場で、保存まで動かす）
  await app.open(pathOf({ screen: 'title', preset: null }));
  expect((await readSelftest(browser)).count).toBeGreaterThan(0);
  await same('自己テストのあと');

  // 引数なしで開けば、もとの続きから
  await app.open(PAGE);
  await waitReady(browser);
  const raw = JSON.parse(text);
  await see(browser, 'title', wantTitle(raw), 'もとの保存のタイトル');
  await click(browser, '[data-resume]');
  await seePlay(browser, raw.runs[raw.mode], 'もとの続き');
  await page.clean('終わり');
});
