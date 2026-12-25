#!/usr/bin/env node
// ドパブロック バランス検証。不変条件（企画書「バランス設計」）を測って、合否を出す。
//
//   node tools/sim.mjs                 既定の回数で測る（4並列で1分くらい）
//   node tools/sim.mjs --quick         少ない回数で素早く見る（20秒以内。数字は粗い）
//   node tools/sim.mjs --n 8000        目先の1手だけの自動プレイの回数（ほかの回数は、これに比例する）
//   node tools/sim.mjs --only I1,I3    見たい不変条件だけ出す（測るのは全部）
//   node tools/sim.mjs --rate 1.15     面の手数の倍率を仮に変えて測る（config は変えない。調整の下調べ用）
//   node tools/sim.mjs --workers 2     並べて回す数（省くと CPU の数）
//
// 終了コード: 0 全部合格 / 1 1つでも不合格 / 2 道具の失敗
// 最後の行は「結果: 合格数/全体 合格」（tools/gate.mjs が読む）。
//
// I1・I2 は tools/boards.mjs の関数、I2 の通しと I3〜I6 は Dopa.sim（docs/api.md 9.5節）。
// シードは1から順に使うので、同じ回数なら、並べる数がちがっても同じ数字になる。
//
// 不変条件の正は docs/game-design.md の「バランス設計」の節。ここに目標を独自に足さない。

import { availableParallelism } from 'node:os';
import { checkAll, checkBoard, loadEngine, randomOrders, runJobs, serveJobs } from './boards.mjs';

// 回数。ahead・dopa は n に対する割合、perBoard は I5 で盤1つを遊ぶ回数
const FULL = { n: 4000, perBoard: 4 };
const QUICK = { n: 800, perBoard: 1 };
const SHARE = { ahead: 0.1, dopa: 0.25 };
const CHUNK = { greedy: 50, ahead: 5, random: 50 }; // 1つの仕事で回す数

function parseArgs(argv) {
  const out = { n: null, only: null, quick: false, help: false, rate: null, workers: availableParallelism() };
  const args = argv.flatMap((a) => (/^--[a-z]+=/.test(a) ? [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] : [a]));
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--quick') out.quick = true;
    else if (a === '--n' || a === '--rate' || a === '--workers') out[a.slice(2)] = Number(args[(i += 1)]);
    else if (a === '--only') out.only = String(args[(i += 1)]).split(',').map((s) => s.trim().toUpperCase());
    else if (a === '--help' || a === '-h') out.help = true;
    else fail('知らない引数: ' + a);
  }
  const base = out.quick ? QUICK : FULL;
  if (out.n === null) out.n = base.n;
  out.perBoard = base.perBoard;
  if (!Number.isInteger(out.n) || out.n < 10) fail('--n は10以上の整数にしてください');
  if (out.rate !== null && !(out.rate > 0)) fail('--rate は0より大きい数にしてください');
  if (!Number.isInteger(out.workers) || out.workers < 1) fail('--workers は1以上の整数にしてください');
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
async function measure(Dopa, { n, perBoard, rate, workers }) {
  const jobs = [];
  const parts = {}; // 名前 → その仕事の番号
  const add = (name, job) => (parts[name] = parts[name] || []).push(jobs.push(job) - 1);
  const addRuns = (name, mode, player, count) => {
    for (let at = 0; at < count; at += CHUNK[player]) {
      add(name, { rate, runs: { n: Math.min(CHUNK[player], count - at), mode, player, seedFrom: at + 1 } });
    }
  };
  // 時間のかかるものから回す（並べたときの待ちが少ない）
  addRuns('ahead', 'normal', 'ahead', Math.ceil(n * SHARE.ahead));
  const ids = Dopa.boards.normal.map((data) => data.id);
  for (let seed = 1; seed <= perBoard; seed += 1) {
    for (let at = 0; at < ids.length; at += 10) add('boards', { boards: { ids: ids.slice(at, at + 10), seed } });
  }
  addRuns('greedy', 'normal', 'greedy', n);
  addRuns('dopa', 'dopa', 'random', Math.ceil(n * SHARE.dopa));
  const { orderRuns, orderSeed } = Dopa.config.boardGen.dopa;
  for (const data of Dopa.boards.dopa) add('orders', { orders: { data, n: orderRuns, seed: orderSeed } });
  const all = ['normal', 'dopa'].flatMap((kind) => Dopa.boards[kind].map((data) => ({ kind, data })));
  for (const check of all) add('check', { check });

  const results = await runJobs(jobs, workers, import.meta.url);
  const of = (name) => parts[name].map((i) => results[i]);
  const rows = (name) => of(name).flatMap((text) => JSON.parse(text));
  const problems = new Map(all.map((c, i) => [c.data, of('check')[i]]));
  return {
    checks: checkAll(Dopa, Dopa.boards, (kind, data) => problems.get(data)),
    orders: { cleared: of('orders').reduce((a, b) => a + b, 0), total: orderRuns * Dopa.boards.dopa.length },
    dopa: rows('dopa'),
    greedy: rows('greedy'),
    ahead: rows('ahead'),
    boards: rows('boards'),
  };
}

// ---------------------------------------------------------------------------
// 不変条件（企画書「バランス設計」の表と同じ番号・同じ条件・同じ目標）
// ---------------------------------------------------------------------------
const percent = (rate) => (rate * 100).toFixed(1) + '%';

function judge(Dopa, m) {
  const { stats } = Dopa.sim;
  const { count } = Dopa.config.boardGen;
  const good = m.checks.filter((c) => !c.problems.length).length;
  const [dopa, greedy, ahead] = [stats(m.dopa), stats(m.greedy), stats(m.ahead)];
  // 下ごしらえの数の合計（同じ盤・同じ回数どうしで比べる）
  const [short, long] = ['ahead', 'greedy'].map((player) => m.boards.reduce((sum, row) => sum + row[player].setups, 0));
  const fewer = 1 - short / long;
  const high = ({ gradeShares: g }) => g.best + g.great; // 「すごーい！」以上
  return [
    {
      id: 'I1',
      label: '入っている盤が解ける',
      target: '全部の盤',
      ok: good === m.checks.length && good === count.normal + count.dopa,
      actual: good + '/' + (count.normal + count.dopa) + '盤',
    },
    {
      id: 'I2',
      label: 'ドパモードの盤を、アイテムなし・でたらめのタップだけで消し切れる',
      target: '100%',
      ok: m.orders.cleared === m.orders.total && dopa.clearRate === 1,
      actual: '盤ごと ' + m.orders.cleared + '/' + m.orders.total + '回、5面を通して ' + m.dopa.filter((r) => r.cleared).length + '/' + dopa.n + '回',
    },
    {
      id: 'I3',
      label: '通常で8面を消し切る割合（アイテムは始めのハンマーだけ。手数は面ごと）',
      target: '目先の1手だけで選ぶ自動プレイで40〜60%、2手先まで読む自動プレイで90%以上',
      ok: greedy.clearRate >= 0.4 && greedy.clearRate <= 0.6 && ahead.clearRate >= 0.9,
      actual: '目先 ' + percent(greedy.clearRate) + '（' + greedy.n + '回）、2手先 ' + percent(ahead.clearRate) + '（' + ahead.n + '回）',
    },
    {
      id: 'I4',
      label: '通常の1回の、最高のれんぞくの平均（2手先まで読む自動プレイ）',
      target: '20個以上（M2 で測って決める）',
      ok: ahead.bestStreakMean >= 20,
      actual: ahead.bestStreakMean.toFixed(1) + '個',
    },
    {
      id: 'I5',
      label: '2手先まで読む自動プレイは、目先の1手だけで選ぶ自動プレイより下ごしらえが少ない',
      target: '3割以上少ない',
      ok: fewer >= 0.3,
      actual: percent(fewer) + ' 少ない（盤1つの平均 ' + (short / m.boards.length).toFixed(2) + '手と ' + (long / m.boards.length).toFixed(2) + '手）',
    },
    {
      id: 'I6',
      label: '通常の面の評価が分かれる（消し切った面のうちの割合）',
      target: '「すごーい！」以上が2手先まで読む自動プレイで50%以上、目先の1手だけで選ぶ自動プレイで35%以下。どちらかで「ギリギリ！」が5%以上',
      ok: high(ahead) >= 0.5 && high(greedy) <= 0.35 && Math.max(ahead.gradeShares.close, greedy.gradeShares.close) >= 0.05,
      actual:
        '「すごーい！」以上 2手先 ' + percent(high(ahead)) + '、目先 ' + percent(high(greedy)) +
        '。「ギリギリ！」 2手先 ' + percent(ahead.gradeShares.close) + '、目先 ' + percent(greedy.gradeShares.close),
    },
  ];
}

// ---------------------------------------------------------------------------
// 参考の表（合否には数えない。難しさの調整と、試遊の感想を読むため）
// ---------------------------------------------------------------------------
function stageRows(Dopa, rows) {
  return Dopa.config.runs.normal.stages.map(({ setups }, i) => {
    const seen = rows.map((r) => r.log[i]).filter(Boolean);
    const done = seen.filter((s) => s.grade !== null);
    return [
      i + 1 + '面',
      setups[0] === setups[1] ? setups[0] : setups.join('〜'),
      Dopa.util.average(done.map((s) => s.setups)).toFixed(1),
      percent(Dopa.util.average(seen.map((s) => (s.stuck ? 1 : 0)))),
      percent(1 - done.length / (seen.length || 1)),
      Dopa.util.average(done.map((s) => s.left)).toFixed(1),
    ];
  });
}

// 評価の割合・スコア・かけら。模型6つがそろうまでの回数は、要るかけらの合計 ÷ 1回の平均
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
    console.log('使い方: node tools/sim.mjs [--n N] [--quick] [--only I1,I2] [--rate 1.2] [--workers N]');
    return 0;
  }
  const Dopa = loadEngine();
  const start = Date.now();
  const m = await measure(Dopa, opts);
  const results = judge(Dopa, m);

  console.log('ドパブロック バランス検証\n');
  if (opts.rate !== null) console.log('注意: 面の手数の倍率を ' + opts.rate + ' に変えて測った（config は ' + Dopa.config.runs.normal.movesRate + '）。\n');

  const PLAYERS = [['目先の1手だけ', m.greedy], ['2手先まで読む', m.ahead]];
  for (const [name, rows] of PLAYERS) {
    console.log('通常の面ごと（' + name + '、' + rows.length + '回）');
    console.log(table(stageRows(Dopa, rows), ['面', '下ごしらえの最少', '置き直した数の平均', '手数がなくなった', 'その面で終わった', '残った手数の平均']) + '\n');
  }
  console.log('評価の割合（消し切った面のうち）と、1回の平均、置き直しの上限で打ち切った回');
  const rewards = [...PLAYERS, ['ドパモード（でたらめのタップ）', m.dopa]].map(([name, rows]) => rewardRow(Dopa, name, rows));
  const grades = Dopa.config.rating.grades.map((g) => g.label);
  console.log(table(rewards, ['自動プレイ', ...grades, 'スコア', 'かけら', '模型6つまで', '打ち切り']) + '\n');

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
