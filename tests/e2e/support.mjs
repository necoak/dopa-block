// e2e のテストの共通の下ごしらえ（S-01。持ち主：e2e）
import { existsSync, readFileSync } from 'node:fs';

export const TARGETS_FILE = new URL('./targets.json', import.meta.url);

// 開く1枚。自己テスト入りの検査用（dist/index.test.html）。本番の dist/index.html では ?selftest が動かない。
// app.open には必ずこの名前から始まる道を渡す（'index.html' と書くと本番の1枚が開き、自己テストを待って時間切れになる）
export const PAGE = 'index.test.html';

// 比較の設定。しきい値0.1・許容0画素（ドパ球の PoC で、揺れ0件と1文字の変化の検出を両立した値）。
// 0.26.1 は設定ファイルの expect でまとめて決められないので、ここから渡す。通すために緩めない
export const SHOT = { threshold: 0.1, maxDiffPixels: 0 };

// 高さ560でも1画面に収める約束の画面（企画書「画面構成・UI」。プレイ中の画面）と、盤の上に出るクリアの画面（D-100）。
// 360×640 の環境で、360×560 でも自己テストと比較を回す。画面を足すのは dev-ui と相談して、タスクの中で行う
export const SHORT_SCREENS = ['play', 'clear'];
export const SHORT_VIEWPORT = { width: 360, height: 560 };

// listScreens() と listPresets() から、撮る対象の一覧を作る（画面ごとに、画面そのもの → 見本の順）
export function toTargets({ screens, presets }) {
  const out = [];
  for (const screen of screens) {
    out.push({ screen, preset: null });
    for (const p of presets) if (p.screen === screen) out.push({ screen, preset: p.preset });
  }
  return out;
}

// 画面を開く道（?screen=…&preset=…&selftest）
export function pathOf(t, { selftest = true } = {}) {
  const q = [`screen=${encodeURIComponent(t.screen)}`];
  if (t.preset) q.push(`preset=${encodeURIComponent(t.preset)}`);
  if (selftest) q.push('selftest');
  return `${PAGE}?${q.join('&')}`;
}

// 画面と見本の一覧（npm run e2e:targets で dist から作り直す。targets.e2e.mjs が実物との食い違いを検査する）
export function loadTargets() {
  if (!existsSync(TARGETS_FILE)) return []; // targets.e2e.mjs が落ちて、npm run e2e:targets で作るよう知らせる
  return JSON.parse(readFileSync(TARGETS_FILE, 'utf8')).map((t) => ({
    ...t,
    name: t.preset ? `${t.screen}-${t.preset}` : t.screen,
    path: pathOf(t),
  }));
}

// app.open の前に呼ぶ。返す配列に、外部への通信（止めたもの）が入る。
// - 例外、Promise の拒否、console.error を window.__dopaProblems に記録する（e2e には page.on('console') がない）
// - http・https・ws・wss の通信はすべて止めて記録する（dist は外部を参照しない。CLAUDE.md「外部通信の禁止」）
// - e2e（の中の Playwright）がページで処理を動かすと、ページは「ユーザーの操作の直後」になる。
//   音や振動の自己テストが崩れるので、navigator.userActivation を「操作なし」に固定する（active: true は対照の実験用）
export async function guard(browser, { active = false } = {}) {
  const net = [];
  await browser.route(/^(https?|wss?):/, async (route) => {
    const r = route.request;
    net.push(`外部への通信: ${typeof r?.url === 'function' ? r.url() : (r?.url ?? String(r))}`);
    await route.abort();
  });
  await browser.addInitScript((act) => {
    const w = window;
    w.__dopaProblems = [];
    // WebKit は file:// の1枚で起きた例外の中身を伏せることがある（message が 'Script error.'）。伏せられても1件として数える
    addEventListener('error', (e) => w.__dopaProblems.push(`例外: ${e.message || (e.error && e.error.message) || String(e)}`));
    addEventListener('unhandledrejection', (e) => w.__dopaProblems.push(`Promise の拒否: ${String(e.reason)}`));
    const original = console.error.bind(console);
    console.error = (...a) => {
      w.__dopaProblems.push(`console.error: ${a.map(String).join(' ')}`);
      original(...a);
    };
    Object.defineProperty(navigator, 'userActivation', {
      value: { isActive: act, hasBeenActive: act },
      configurable: true,
      writable: true,
    });
  }, active);
  return net;
}

// ?selftest の結果（html[data-selftest] と pre#selftest-result。docs/api.md 9節）を待って読む。横スクロールと記録した問題も返す
export async function readSelftest(browser, { timeoutMs = 30_000 } = {}) {
  const until = Date.now() + timeoutMs;
  let state = null;
  while (Date.now() < until) {
    state = await browser.evaluate(() => document.documentElement.getAttribute('data-selftest'));
    if (state === 'pass' || state === 'fail') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const r = await browser.evaluate(() => {
    const pre = document.getElementById('selftest-result');
    const st = pre && pre.textContent ? JSON.parse(pre.textContent) : null;
    return {
      count: st ? st.results.length : 0,
      failed: st ? st.results.filter((x) => !x.ok).map((x) => `${x.name}: ${x.detail}`) : null,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth,
      innerHeight,
      problems: window.__dopaProblems || ['記録がない（guard を呼んでいない）'],
    };
  });
  if (r.failed === null) r.failed = [state === 'pass' || state === 'fail' ? '自己テストの結果が読めない' : `自己テストが ${timeoutMs / 1000} 秒で終わらない（state=${state}）`];
  else if (r.count === 0) r.failed = ['自己テストが0件（登録されていない）'];
  return r;
}

// ページの準備（html[data-ready="1"]）を待つ
export async function waitReady(browser, { timeoutMs = 30_000 } = {}) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await browser.evaluate(() => document.documentElement.getAttribute('data-ready') === '1')) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`ページの準備が ${timeoutMs / 1000} 秒で終わらない`);
}

// 撮る直前に呼ぶ。自己テストがボタンを操作した跡（フォーカスの枠）は回によって残ったり消えたりするので、
// フォーカスを外し、描き終わるのを待つ。画面そのものの見た目は変えない。通すための塗りつぶしやしきい値の緩めには使わない
export async function settle(browser) {
  await browser.evaluate(() => new Promise((done) => {
    const el = document.activeElement;
    if (el && el !== document.body && typeof el.blur === 'function') el.blur();
    requestAnimationFrame(() => requestAnimationFrame(() => done(true)));
  }));
}

// ---- 本物の画面で遊ぶテスト（real-save・real-pointer）の道具 ----
// 目印（data-…）は docs/api.md 9節・11.7節。ページの中では読むだけで、合図は作らない。操作は browser.mouse だけで行う

// app.open の前に呼ぶ（guard のあと）。どのページでも window.__real で、画面に出ているものを読めるようにする
export async function installReader(browser) {
  await browser.addInitScript(() => {
    const q = (sel, root = document) => root.querySelector(sel);
    const all = (sel, root = document) => Array.from(root.querySelectorAll(sel));
    const text = (sel, root) => (q(sel, root) ? q(sel, root).textContent : null);
    const num = (s) => (s === null ? null : Number(s.replace(/[^0-9]/g, '')));
    const attr = (sel, name) => (q(sel) ? q(sel).getAttribute(name) : null);
    // 盤のます目：左上のはしと、1マスの大きさ（px）
    const grid = () => {
      const board = q('[data-board]');
      const box = board.getBoundingClientRect();
      const inner = q('.tray-in', board).getBoundingClientRect();
      const w = Number(board.dataset.w);
      return { left: inner.left, top: inner.top, cell: (box.width - 2 * (inner.left - box.left)) / w };
    };
    const read = {
      // プレイ画面。ブロックの x・y は、見えている位置から測る（0.1マスまで。動いている途中は、エンジンと合わない）
      play() {
        const screen = q('#app').dataset.screen;
        if (!q('[data-board]')) return { screen };
        const g = grid();
        const phase = q('#app').dataset.phase;
        const near = (v) => Math.round(v * 10) / 10 + 0;
        const undo = q('[data-undo]');
        const out = {
          screen,
          phase,
          stage: text('.stat-stage .stat-value'),
          left: num(text('.stat-left .stat-value')),
          moves: num(text('.stat-moves .stat-value')),
          undo: Boolean(undo && !undo.disabled),
          blocks: all('[data-block]').map((n) => {
            const r = n.getBoundingClientRect();
            const [w, h] = [Number(n.dataset.w), Number(n.dataset.h)];
            return { id: Number(n.dataset.block), color: n.dataset.color, x: near(((r.left + r.right) / 2 - g.left) / g.cell - w / 2), y: near(((r.top + r.bottom) / 2 - g.top) / g.cell - h / 2), w, h };
          }).sort((a, b) => a.id - b.id),
          walls: all('[data-wall]').map((n) => n.dataset.x + ',' + n.dataset.y).sort(),
          card: attr('[data-grade]', 'data-grade'),
          over: Boolean(q('[data-over]')),
          stuck: Boolean(q('[data-stuck]')),
        };
        if (phase === 'play') out.streak = q('[data-streak]') ? Number(text('[data-streak] b')) : 0;
        if (phase === 'play' || phase === 'stuck') out.items = Object.fromEntries(all('[data-item]').map((n) => [n.dataset.item, num(text('.count', n)) || (text('.count', n) ? 0 : 'いくつでも')]));
        return out;
      },
      // 面の終わりの札の、評価とスコアと★
      card() {
        return { grade: attr('[data-grade]', 'data-grade'), stars: Number(attr('[data-stage-stars]', 'data-stage-stars')), crown: Boolean(q('[data-stage-stars][data-crown]')), score: num(text('[data-grade] [data-score]')) };
      },
      // 一覧。★は目印の値と、色のついた★の数。スコアは見えている字
      map() {
        return {
          screen: q('#app').dataset.screen,
          mode: attr('[data-map]', 'data-map'),
          resume: attr('[data-resume]', 'data-resume'),
          islands: all('[data-island]').map((n) => ({
            open: n.hasAttribute('data-open'),
            score: num(text('[data-island-score] b', n)) || 0,
            stars: all('[data-stage]', n).map((s) => Number(s.dataset.stars)),
            lit: all('[data-stage]', n).map((s) => all('.m-stars .on', s).length),
          })),
        };
      },
      title() {
        return {
          screen: q('#app').dataset.screen,
          name: text('h1'),
          modes: all('[data-mode]').map((n) => n.dataset.mode).filter((m, i, list) => list.indexOf(m) === i),
          resume: attr('[data-resume]', 'data-resume'),
          note: text('[data-resume] .mode-note'),
          next: num(text('[data-next] b')),
          sound: text('[data-sound]'),
          lost: q('#app').textContent.includes('ここでは とじると きえるよ'),
        };
      },
      screen: () => q('#app').dataset.screen,
    };
    const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
    window.__real = {
      read,
      grid,
      // 読んだものが want と同じになるまで待つ。ならなければ、最後に読んだものを返す
      async until(name, want, ms) {
        const end = performance.now() + ms;
        for (;;) {
          const got = read[name]();
          if (canon(got) === canon(want) || performance.now() > end) return got;
          await new Promise((r) => setTimeout(r, 10));
        }
      },
    };
  });
}

// 画面 name（play・card・map・title・screen）を、want と同じになるまで待って読む。くらべるのは呼んだ側（expect）
export function readUntil(browser, name, want, ms = 8_000) {
  return browser.evaluate((o) => window.__real.until(o.name, o.want, o.ms), { name, want, ms });
}

async function pressAt(browser, { x, y }) {
  await browser.mouse.move(x, y);
  await browser.mouse.down();
  await browser.mouse.up();
}

// sel のまん中を、本物のマウスで押す。ほかのものに隠れていたら例外
export async function click(browser, sel) {
  const p = await browser.evaluate((s) => {
    const n = document.querySelector(s);
    if (!n) return { bad: 'ない' };
    n.scrollIntoView({ block: 'nearest' });
    const r = n.getBoundingClientRect();
    const [x, y] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
    const hit = document.elementFromPoint(x, y);
    return n.contains(hit) ? { x, y } : { bad: `押せない（上にあるのは ${hit && hit.outerHTML.slice(0, 80)}）` };
  }, sel);
  if (p.bad) throw new Error(`${sel} が${p.bad}`);
  await pressAt(browser, p);
}

// ブロックを引く。block は動かす前のブロック、way は通るマス（両はしを含む）、out は出口の外の向き { x, y }（置くだけなら null）
export async function drag(browser, block, way, out = null) {
  const g = await browser.evaluate(() => window.__real.grid());
  const at = (p) => [g.left + (p.x + block.w / 2) * g.cell, g.top + (p.y + block.h / 2) * g.cell];
  await browser.mouse.move(...at(block));
  await browser.mouse.down();
  for (const p of way.slice(1)) await browser.mouse.move(...at(p));
  const last = way[way.length - 1];
  if (out) await browser.mouse.move(...at({ x: last.x + out.x * 0.45, y: last.y + out.y * 0.45 }));
  await browser.mouse.up();
}
