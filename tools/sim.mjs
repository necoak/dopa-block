#!/usr/bin/env node
// ドパブロック バランス検証。不変条件（企画書「バランス設計」）を測って、合否を出す。
//
//   node tools/sim.mjs                 既定の回数で測る（4並列で5分半くらい。分けて回すなら、下の --part）
//   node tools/sim.mjs --quick         少ない回数で素早く見る（20秒以内。数字は粗い）
//   node tools/sim.mjs --n 8000        目先の1手だけの自動プレイの回数（ほかの回数は、これに比例する）
//   node tools/sim.mjs --boards 5      I5 で盤1つを遊ぶ回数（--n とは別に決まっている。テストを早く済ませるため）
//   node tools/sim.mjs --only I1,I3    見たい不変条件だけ出す（測るのは全部）
//   node tools/sim.mjs --rate 1.15     面の手数の倍率を仮に変えて測る（config は変えない。調整の下調べ用）
//   node tools/sim.mjs --workers 2     並べて回す数（省くと CPU の数）
//   node tools/sim.mjs --part 3/6 --work フォルダ   6つに分けた3つめだけを測って、フォルダに置く（順は自由。4並列で1つ1分くらい）
//   node tools/sim.mjs --merge --work フォルダ      置いたものを集めて、いつもの表と合否を出す。--n などは --part と同じものを付ける
//
// 終了コード: 0 全部合格 / 1 1つでも不合格 / 2 道具の失敗
// 最後の行は「結果: 合格数/全体 合格」（tools/gate.mjs が読む）。
//
// I1・I2 は tools/boards.mjs の関数、I2 の通しと I3〜I7 は Dopa.sim（docs/api.md 9.5節・11.9節）。
// I3・I4・I7 は、できている島（画面の「ステージ」）ごとに、1面めから10面を通して測る（失敗してもやり直さない）。
// シードは1から順に使うので、同じ回数なら、並べる数がちがっても、分けて回しても、同じ数字になる（docs/api.md 11.11節）。
//
// 不変条件の正は docs/game-design.md の「バランス設計」の節。ここに目標を独自に足さない。

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkAll, checkBoard, loadEngine, randomOrders, runJobs, serveJobs } from './boards.mjs';

// 島ごとの回数。ahead・dopa は n に対する割合、perBoard は I5 で盤1つを遊ぶ回数（--boards）
const FULL = { n: 4000, perBoard: 80 };
const QUICK = { n: 600, perBoard: 20 };
const SHARE = { ahead: 0.1, dopa: 0.25 };
const CHUNK = { greedy: 50, ahead: 5, random: 50 }; // 1つの仕事で回す数

function parseArgs(argv) {
  const out = { n: null, boards: null, only: null, quick: false, help: false, rate: null, workers: availableParallelism(), part: null, merge: false, work: null };
  const args = argv.flatMap((a) => (/^--[a-z]+=/.test(a) ? [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] : [a]));
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--quick') out.quick = true;
    else if (a === '--n' || a === '--boards' || a === '--rate' || a === '--workers') out[a.slice(2)] = Number(args[(i += 1)]);
    else if (a === '--part' || a === '--work') out[a.slice(2)] = args[(i += 1)] || fail(a + ' の値がない');
    else if (a === '--merge') out.merge = true;
    else if (a === '--only') out.only = String(args[(i += 1)]).split(',').map((s) => s.trim().toUpperCase());
    else if (a === '--help' || a === '-h') out.help = true;
    else fail('知らない引数: ' + a);
  }
  const base = out.quick ? QUICK : FULL;
  if (out.n === null) out.n = base.n;
  out.perBoard = out.boards === null ? base.perBoard : out.boards;
  if (!Number.isInteger(out.n) || out.n < 10) fail('--n は10以上の整数にしてください');
  if (!Number.isInteger(out.perBoard) || out.perBoard < 1) fail('--boards は1以上の整数にしてください');
  if (out.rate !== null && !(out.rate > 0)) fail('--rate は0より大きい数にしてください');
  if (!Number.isInteger(out.workers) || out.workers < 1) fail('--workers は1以上の整数にしてください');
  if (out.part) {
    const [, part, of] = (/^(\d+)\/(\d+)$/.exec(out.part) || []).map(Number);
    if (!(part >= 1 && part <= of)) fail('--part は 1/6 のように、何番め/いくつに分けたか で書いてください');
    out.part = { part, of };
  }
  if (out.part && out.merge) fail('--part と --merge は、いっしょに使えません');
  if (Boolean(out.part || out.merge) !== Boolean(out.work)) fail('--part と --merge には、結果を置く --work フォルダ が要ります（分けずに回すなら、--work は要りません）');
  return out;
}

function fail(message) {
  process.stderr.write(message + '\n');
  process.exit(2);
}

// ---------------------------------------------------------------------------
// 並べて動かす側：仕事1つ
// ---------------------------------------------------------------------------
function runJob(Dopa, { check, orders, runs, boards, rate }) {
  if (check) return checkBoard(Dopa, check.kind, check.data);
  if (orders) return randomOrders(Dopa, Dopa.board.fromData(orders.data), { n: orders.n, seed: orders.seed }).cleared;
  if (rate) Dopa.config.runs.normal.movesRate = rate;
  // 素の値だけを返す（別の世界の配列を渡さないように、JSON にする）
  if (runs) return JSON.stringify(Dopa.sim.many(runs));
  return JSON.stringify(
    boards.ids.map((id) => {
      const board = Dopa.board.fromData(Dopa.boards.normal.find((data) => data.id === id));
      const row = { id };
      for (const player of ['greedy', 'ahead']) row[player] = Dopa.sim.playBoard({ board, player, seed: boards.seed });
      return row;
    }),
  );
}

// ---------------------------------------------------------------------------
// 測る
// ---------------------------------------------------------------------------
// 仕事の並び { jobs, parts, all }。同じ回数なら、いつも同じ順。parts は、名前 → その仕事の番号。all は確かめる盤の全部
function plan(Dopa, { n, perBoard, rate }) {
  const jobs = [];
  const parts = {};
  const add = (name, job) => (parts[name] = parts[name] || []).push(jobs.push(job) - 1);
  const addRuns = (name, count, runs) => {
    for (let at = 0; at < count; at += CHUNK[runs.player]) {
      add(name, { rate, runs: { ...runs, n: Math.min(CHUNK[runs.player], count - at), seedFrom: at + 1 } });
    }
  };
  const { islands, halfStages, boardGen } = Dopa.config;
  const numbers = islands.map((_, i) => i + 1);
  const save = halfStages + 1; // 後半の始めの面
  const slow = Math.ceil(n * SHARE.ahead);
  // 時間のかかるものから回す（並べたときの待ちが少ない）
  for (const island of numbers) addRuns('ahead' + island, slow, { mode: 'normal', player: 'ahead', island });
  for (const island of numbers) addRuns('halfAhead' + island, slow, { mode: 'normal', player: 'ahead', island, stage: save });
  const ids = Dopa.boards.normal.map((data) => data.id);
  for (let seed = 1; seed <= perBoard; seed += 1) add('boards', { boards: { ids, seed } });
  for (const island of numbers) addRuns('greedy' + island, n, { mode: 'normal', player: 'greedy', island });
  for (const island of numbers) addRuns('halfGreedy' + island, n, { mode: 'normal', player: 'greedy', island, stage: save });
  for (const island of numbers) addRuns('dopa' + island, Math.ceil(n * SHARE.dopa), { mode: 'dopa', player: 'random', island });
  const { orderRuns, orderSeed } = boardGen.dopa;
  for (const data of Dopa.boards.dopa) add('orders', { orders: { data, n: orderRuns, seed: orderSeed } });
  const all = ['normal', 'dopa'].flatMap((kind) => Dopa.boards[kind].map((data) => ({ kind, data })));
  for (const check of all) add('check', { check });
  return { jobs, parts, all };
}

// 仕事の答え results（仕事の順）をまとめる。
// { checks, orders, boards, islands: [{ label, greedy, ahead, dopa, half: { greedy, ahead } }] }
// 島ごとの greedy・ahead・dopa は1面めから通した回、half は後半（セーブポイントから）だけの回
function gather(Dopa, { parts, all }, results) {
  const of = (name) => parts[name].map((i) => results[i]);
  const rows = (name) => of(name).flatMap((text) => JSON.parse(text));
  const problems = new Map(all.map((c, i) => [c.data, of('check')[i]]));
  return {
    checks: checkAll(Dopa, Dopa.boards, (kind, data) => problems.get(data)),
    orders: { cleared: of('orders').reduce((a, b) => a + b, 0), total: Dopa.config.boardGen.dopa.orderRuns * Dopa.boards.dopa.length },
    boards: rows('boards'),
    islands: Dopa.config.islands.map(({ label }, i) => ({
      label,
      greedy: rows('greedy' + (i + 1)),
      ahead: rows('ahead' + (i + 1)),
      dopa: rows('dopa' + (i + 1)),
      half: { greedy: rows('halfGreedy' + (i + 1)), ahead: rows('halfAhead' + (i + 1)) },
    })),
  };
}

// ---------------------------------------------------------------------------
// 分けて回す（--part・--merge。docs/api.md 11.11節）
// ---------------------------------------------------------------------------
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FILE = /^sim-(\d+)-(\d+)\.json$/; // 作業フォルダの、of 個に分けた part 番め

const hashOf = (files) => {
  const hash = createHash('sha256');
  for (const file of files) hash.update(file.slice(ROOT.length) + '\n').update(readFileSync(file)).update('\n');
  return hash.digest('hex').slice(0, 16);
};

// 答えを左右するもの。1つでもちがう結果は混ぜない
function basisOf({ n, perBoard, rate }) {
  const engine = join(ROOT, 'src', 'engine');
  return {
    '回数（--n・--quick・--boards）': n + '回・盤1つ' + perBoard + '回',
    '手数の倍率（--rate）': rate === null ? 'なし' : String(rate),
    'src/engine/ の中身': hashOf(readdirSync(engine).sort().map((name) => join(engine, name))),
    '測る道具（tools/sim.mjs・tools/boards.mjs）の中身': hashOf(['sim.mjs', 'boards.mjs'].map((name) => join(ROOT, 'tools', name))),
  };
}

// 仕事を1つおきに配る（時間のかかるものから並んでいるので、どの part も同じくらいの時間になる）
const partOf = (i, of) => (i % of) + 1;

async function runPart(Dopa, opts) {
  const { part, of } = opts.part;
  const start = Date.now();
  const basis = basisOf(opts); // 測る前に取る（測っているあいだに src/engine/ が変わったら、集めるときに断る）
  const { jobs } = plan(Dopa, opts);
  const mine = jobs.map((_, i) => i).filter((i) => partOf(i, of) === part);
  const answers = mine.length ? await runJobs(mine.map((i) => jobs[i]), opts.workers, import.meta.url) : [];
  const file = join(opts.work, 'sim-' + part + '-' + of + '.json');
  // 書きかけのファイルが残らないように、書き終えてから名前を付ける
  mkdirSync(opts.work, { recursive: true });
  writeFileSync(file + '.tmp', JSON.stringify({ basis, results: mine.map((i, k) => [i, answers[k]]) }));
  renameSync(file + '.tmp', file);
  console.log(of + 'つに分けた ' + part + 'つめ：仕事 ' + mine.length + '/' + jobs.length + '、' + ((Date.now() - start) / 1000).toFixed(1) + '秒。' + file + ' に置いた');
}

// 作業フォルダの結果を、仕事の順に並べる。足りない・混ぜられないときは、理由を言って終わる
function readParts(jobs, opts) {
  const files = existsSync(opts.work) ? readdirSync(opts.work).filter((name) => FILE.test(name)).sort() : [];
  if (!files.length) fail(opts.work + ' に、--part の結果がありません');
  const want = basisOf(opts);
  const results = new Array(jobs.length);
  const wrong = [];
  for (const name of files) {
    try {
      const { basis, results: answers } = JSON.parse(readFileSync(join(opts.work, name), 'utf8'));
      const other = Object.keys(want).filter((key) => basis[key] !== want[key]);
      if (other.length) wrong.push(name + '：' + other.map((key) => key + ' がちがう（結果は ' + basis[key] + '、いまは ' + want[key] + '）').join('、'));
      else for (const [i, answer] of answers) results[i] = answer;
    } catch (error) {
      wrong.push(name + '：読めない');
    }
  }
  if (wrong.length) fail('混ぜられない結果があります。引数を --part と同じにするか、そのファイルを消して回し直してください\n  ' + wrong.join('\n  '));
  const missing = jobs.map((_, i) => i).filter((i) => results[i] === undefined);
  if (missing.length) {
    // どの分け方の結果も混ぜて使える。分け方がいくつかあれば、回し足す仕事がいちばん少ない分け方で言う
    const ways = files.map((name) => {
      const of = Number(FILE.exec(name)[2]);
      return { of, parts: [...new Set(missing.map((i) => partOf(i, of)))].sort((a, b) => a - b) };
    });
    const { of, parts } = ways.sort((a, b) => a.parts.length / a.of - b.parts.length / b.of)[0];
    fail('まだ回していない分があります：--part ' + parts.map((part) => part + '/' + of).join('・'));
  }
  return results;
}

// ---------------------------------------------------------------------------
// 不変条件（企画書「バランス設計」の表と同じ番号・同じ条件・同じ目標）
// ---------------------------------------------------------------------------
const FIRST_LEAST = 0.6; // I3：島1の、目先の1手だけで選ぶ自動プレイの下限
const OTHERS = [0.4, 0.6]; // I3：ほかの島の幅
const HARD = [8, 10]; // I7：難しい面。ほかはどの面も EASY_MOST 以下
const EASY_MOST = 0.1;
const GENTLE = [1, 2, 5, 9]; // I6：やさしく作る面（紹介と息抜き）。評価が高くそろうのがねらいなので、数えない
const HIGH = ['best', 'great']; // 「すごーい！」以上

const percent = (rate) => (rate * 100).toFixed(1) + '%';
const cleared = (rows) => rows.filter((r) => r.cleared).length;
const shareOf = (Dopa, rows, test) => Dopa.util.average(rows.map((r) => (test(r) ? 1 : 0)));

// その面で終わった割合（その面に着いた回のうち）。面の順
function endRates(Dopa, rows) {
  const { stages } = Dopa.engine.view(Dopa.engine.create({ seed: 1, mode: 'normal' }));
  return Array.from({ length: stages }, (_, i) => {
    const seen = rows.map((r) => r.log.find((s) => s.stage === i + 1)).filter(Boolean);
    return shareOf(Dopa, seen, (s) => s.grade === null);
  });
}

function judge(Dopa, m) {
  const { stats } = Dopa.sim;
  const good = m.checks.filter((c) => !c.problems.length).length;
  // 入っている盤の数は、面の数と同じ（どの盤も、ちょうど1つの面で使う）
  const places = Dopa.config.islands.reduce((sum, island) => sum + island.normal.length + island.dopa.length, 0);
  const [short, long] = ['ahead', 'greedy'].map((player) => m.boards.reduce((sum, row) => sum + row[player].setups, 0));
  const fewer = 1 - short / long;
  const every = (player) => m.islands.flatMap((i) => i[player]);
  const graded = (player) => stats(every(player).map((r) => ({ ...r, log: r.log.filter((s) => !GENTLE.includes(s.stage)) })));
  const all = { ahead: graded('ahead'), greedy: graded('greedy') };
  const high = ({ gradeShares }) => HIGH.reduce((sum, key) => sum + gradeShares[key], 0);
  // 島ごとに測るもの
  const each = m.islands.map((island, i) => {
    const [greedy, ahead] = [stats(island.greedy), stats(island.ahead)];
    const ends = endRates(Dopa, island.greedy);
    const easy = ends.map((rate, k) => ({ stage: k + 1, rate })).filter(({ stage }) => !HARD.includes(stage));
    const top = easy.reduce((a, b) => (b.rate > a.rate ? b : a));
    const front = (rows) => percent(shareOf(Dopa, rows, (r) => r.stage > Dopa.config.halfStages));
    const back = (rows) => percent(stats(rows).clearRate);
    return {
      label: island.label,
      dopaOk: cleared(island.dopa) === island.dopa.length,
      dopa: '10面を通して ' + cleared(island.dopa) + '/' + island.dopa.length + '回',
      clearOk: ahead.clearRate >= 0.9 && (i === 0 ? greedy.clearRate >= FIRST_LEAST : greedy.clearRate >= OTHERS[0] && greedy.clearRate <= OTHERS[1]),
      clear:
        '目先 ' + percent(greedy.clearRate) + '（' + greedy.n + '回）、2手先 ' + percent(ahead.clearRate) + '（' + ahead.n + '回）。' +
        '半分ごと（目標なし）：前半 目先 ' + front(island.greedy) + '・2手先 ' + front(island.ahead) +
        '、後半 目先 ' + back(island.half.greedy) + '・2手先 ' + back(island.half.ahead),
      streakOk: ahead.bestStreakMean >= 20,
      streak: ahead.bestStreakMean.toFixed(1) + '個',
      endsOk: easy.every(({ rate }) => rate <= EASY_MOST),
      ends: 'いちばん多いのは ' + top.stage + '面めの ' + percent(top.rate) + '（' + HARD.map((k) => k + '面め ' + percent(ends[k - 1])).join('、') + '）',
    };
  });
  const perIsland = (key) => ({ ok: each.every((i) => i[key + 'Ok']), actual: each.map((i) => i.label + '：' + i[key]).join(' ／ ') });
  const dopa = perIsland('dopa');
  return [
    {
      id: 'I1',
      label: '入っている盤が解ける',
      target: '全部の盤',
      ok: good === m.checks.length && good === places,
      actual: good + '/' + m.checks.length + '盤（面は ' + places + '）',
    },
    {
      id: 'I2',
      label: 'ドパモードの盤を、アイテムなし・でたらめのタップだけで消し切れる',
      target: '100%',
      ok: m.orders.cleared === m.orders.total && dopa.ok,
      actual: '盤ごと ' + m.orders.cleared + '/' + m.orders.total + '回、' + dopa.actual,
    },
    {
      id: 'I3',
      label: '通常で、島の1面めから10面を、1度も失敗せずに続けて消し切る割合（島ごと。アイテムは始めのハンマーだけ。手数は面ごと）',
      target: '2手先まで読む自動プレイで90%以上。目先の1手だけで選ぶ自動プレイで、島1は60%以上、ほかの島は40〜60%',
      ...perIsland('clear'),
    },
    {
      id: 'I4',
      label: '通常で島を通して遊んだときの、最高のれんぞくの平均（島ごと。2手先まで読む自動プレイ）',
      target: '20個以上',
      ...perIsland('streak'),
    },
    {
      id: 'I5',
      label: '2手先まで読む自動プレイは、目先の1手だけで選ぶ自動プレイより下ごしらえが少ない（入っている通常の盤の全部）',
      target: '3割以上少ない',
      ok: fewer >= 0.3,
      actual: percent(fewer) + ' 少ない（盤1つの平均 ' + (short / m.boards.length).toFixed(2) + '手と ' + (long / m.boards.length).toFixed(2) + '手）',
    },
    {
      id: 'I6',
      label: '通常の面の評価が分かれる（全部の島の、消し切った面のうちの割合。やさしく作る1・2・5・9面めは数えない）',
      target: '「すごーい！」以上が2手先まで読む自動プレイで50%以上、目先の1手だけで選ぶ自動プレイで35%以下。どちらかで「ギリギリ！」が5%以上',
      ok: high(all.ahead) >= 0.5 && high(all.greedy) <= 0.35 && Math.max(all.ahead.gradeShares.close, all.greedy.gradeShares.close) >= 0.05,
      actual:
        '「すごーい！」以上 2手先 ' + percent(high(all.ahead)) + '、目先 ' + percent(high(all.greedy)) +
        '。「ギリギリ！」 2手先 ' + percent(all.ahead.gradeShares.close) + '、目先 ' + percent(all.greedy.gradeShares.close) +
        '（10面とも数えると、「すごーい！」以上は 2手先 ' + percent(high(stats(every('ahead')))) + '、目先 ' + percent(high(stats(every('greedy')))) + '。目標なし）',
    },
    {
      id: 'I7',
      label: '難しい面は8と10だけ（島ごと。目先の1手だけで選ぶ自動プレイが、その面で終わる割合）',
      target: '8・10面めのほかは、どの面も10%以下',
      ...perIsland('ends'),
    },
  ];
}

// ---------------------------------------------------------------------------
// 参考の表（合否には数えない。難しさの調整と、試遊の感想を読むため）
// ---------------------------------------------------------------------------
function stageRows(Dopa, island, rows) {
  const ends = endRates(Dopa, rows);
  return Dopa.boards.islands[island].normal.map((id, i) => {
    const seen = rows.map((r) => r.log.find((s) => s.stage === i + 1)).filter(Boolean);
    const done = seen.filter((s) => s.grade !== null);
    return [
      i + 1 + '面',
      id,
      Dopa.boards.normal.find((data) => data.id === id).setups,
      Dopa.util.average(done.map((s) => s.setups)).toFixed(1),
      percent(shareOf(Dopa, seen, (s) => s.stuck)),
      percent(ends[i]),
      Dopa.util.average(done.map((s) => s.left)).toFixed(1),
      percent(shareOf(Dopa, done, (s) => HIGH.includes(s.grade))),
    ];
  });
}

// 評価の割合・スコア・かけら。模型が全部そろうまでの回数は、要るかけらの合計 ÷ 1回の平均
function rewardRow(Dopa, name, rows) {
  const { gradeShares, scoreMean, shardsMean, unfinished } = Dopa.sim.stats(rows);
  const need = Dopa.config.models.reduce((sum, model) => sum + model.need, 0);
  return [
    name,
    ...Object.values(gradeShares).map(percent),
    Math.round(scoreMean),
    Math.round(shardsMean),
    (need / shardsMean).toFixed(1) + '回',
    unfinished + '/' + rows.length,
  ];
}

// ---------------------------------------------------------------------------
// 出力
// ---------------------------------------------------------------------------
function width(text) {
  let w = 0;
  for (const ch of String(text)) w += /[　-鿿＀-｠゠-ヿ]/.test(ch) ? 2 : 1;
  return w;
}
const pad = (text, to) => text + ' '.repeat(Math.max(0, to - width(text)));
function table(rows, headers) {
  const widths = headers.map((h, i) => Math.max(width(h), ...rows.map((r) => width(String(r[i])))));
  const line = (cells) => '| ' + cells.map((c, i) => pad(String(c), widths[i])).join(' | ') + ' |';
  const sep = '|' + widths.map((w) => '-'.repeat(w + 2)).join('|') + '|';
  return [line(headers), sep].concat(rows.map((r) => line(r))).join('\n');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log('使い方: node tools/sim.mjs [--n N] [--quick] [--boards N] [--only I1,I2] [--rate 1.2] [--workers N] [--part k/K --work フォルダ | --merge --work フォルダ]');
    return 0;
  }
  const Dopa = loadEngine();
  if (opts.part) {
    await runPart(Dopa, opts);
    return 0;
  }
  const start = Date.now();
  const work = plan(Dopa, opts);
  const m = gather(Dopa, work, opts.merge ? readParts(work.jobs, opts) : await runJobs(work.jobs, opts.workers, import.meta.url));
  const results = judge(Dopa, m);

  console.log('ドパブロック バランス検証\n');
  if (opts.rate !== null) console.log('注意: 面の手数の倍率を ' + opts.rate + ' に変えて測った（config は ' + Dopa.config.runs.normal.movesRate + '）。\n');

  const PLAYERS = [['目先の1手だけ', 'greedy'], ['2手先まで読む', 'ahead']];
  m.islands.forEach((island, i) => {
    for (const [name, player] of PLAYERS) {
      console.log(island.label + ' 通常の面ごと（' + name + '、' + island[player].length + '回。「この面で終わった」は、着いた回のうち）');
      console.log(table(stageRows(Dopa, i, island[player]), ['面', '盤', '下ごしらえの最少', '置き直した数の平均', '手数がなくなった', 'この面で終わった', '残った手数の平均', '「すごーい！」以上']) + '\n');
    }
  });
  console.log('評価の割合（消し切った面のうち）と、1回の平均、置き直しの上限で打ち切った回');
  const rewards = m.islands.flatMap((island) =>
    [...PLAYERS, ['ドパモード（でたらめのタップ）', 'dopa']].map(([name, player]) => rewardRow(Dopa, island.label + ' ' + name, island[player])),
  );
  const grades = Dopa.config.rating.grades.map((g) => g.label);
  console.log(table(rewards, ['自動プレイ', ...grades, 'スコア', 'かけら', '模型' + Dopa.config.models.length + 'つまで', '打ち切り']) + '\n');

  for (const { data, problems } of m.checks) if (problems.length) console.log('条件に合わない盤 ' + data.id + '：' + problems.join('、'));
  const shown = opts.only ? results.filter((r) => opts.only.includes(r.id)) : results;
  console.log(table(shown.map((r) => [r.id, r.label, r.target, r.actual, r.ok ? '合格' : '不合格']), ['番号', '不変条件', '目標', '実測', '判定']) + '\n');
  console.log('かかった時間: ' + ((Date.now() - start) / 1000).toFixed(1) + '秒');
  const passed = results.filter((r) => r.ok).length;
  console.log('結果: ' + passed + '/' + results.length + ' 合格');
  return passed === results.length ? 0 : 1;
}

if (!serveJobs(import.meta.url, runJob)) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(error);
    process.exitCode = 2;
  }
}
