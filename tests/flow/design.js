'use strict';
// 企画書（docs/game-design.md）の文と表から、試遊のたびに変わりうる数を読む（持ち主：qa。H-017）。
// config から読まないので、企画書と実装が食い違えば、使っているテストが落ちる。
// 読めない形に企画書が変わったら、黙って通さず、例外にする。
//
// あわせて、読んだ数だけを使う「こうなるはず」の計算（面の手数・評価・スコア）をここに置く。
// エンジンの計算は写さない：割合は丸めず、整数のままくらべる。

const fs = require('node:fs');
const path = require('node:path');

const DESIGN = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'game-design.md'), 'utf8');

function read(pattern, what) {
  const found = DESIGN.match(pattern);
  if (!found) throw new Error(`企画書の「${what}」が読めない`);
  return found;
}

// 表の本体（見出しの行は head で指定）を、[[セル…]…] にする
function table(head, what) {
  const [, body] = read(new RegExp(`\\n${head}.*\\n\\|[- |]+\\|\\n((?:\\|.*\\n)+)`), what);
  return body.trim().split('\n').map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));
}

// ---- 6節「持ち手数」の倍率（分数で持つ） ----
const RATE = (() => {
  const [, whole, frac = ''] = read(/面の始めの手数 ＝ その盤の最短手数 × (\d+)(?:\.(\d+))?（切り上げ/, '6節の持ち手数の倍率');
  return { text: frac ? `${whole}.${frac}` : whole, num: Number(whole + frac), den: 10 ** frac.length };
})();
const startMovesOf = (par) => Math.floor((par * RATE.num + RATE.den - 1) / RATE.den);
const STUCK_MOVES = Number(read(/持ち手数が0のときに使ったアイテムは、持ち手数を(\d+)つ足す/, '6節の、止まったときに使ったアイテムの手数')[1]);

// ---- 6節「手数の警告」（D-047・D-050）。[弱い, 強い] の余裕の境目 ----
const WARN = read(/出さずに置いて余裕が(\d+)以下なら、その手ごとに短く警告し、(\d+)以下は強くする/, '6節の手数の警告').slice(1).map(Number);

// ---- 5節「評価」の表 ----
// 条件の文 → { combo, moves }（割合の下限%）／{ avg }（2つの平均の下限%）／{ maxLeft, stuck }／{}（残り全部）／null（出ない）
function condition(text, where) {
  if (text === '—') return null;
  if (text === '残り全部') return {};
  let m = text.match(/^連発の割合が(\d+)%で、手数の割合が(\d+)%$/);
  if (m) return { combo: Number(m[1]), moves: Number(m[2]) };
  m = text.match(/^2つの割合の平均が(\d+)%以上$/);
  if (m) return { avg: Number(m[1]) };
  m = text.match(/^連発の割合が(\d+)%(以上)?$/);
  if (m) return { combo: Number(m[1]) };
  m = text.match(/^残りの手数が0か(\d+)。または、手数が0で止まってからアイテムで助かって消し切った$/);
  if (m) return { maxLeft: Number(m[1]), stuck: true };
  throw new Error(`企画書5節の評価の条件が読めない（${where}：${text}）`);
}

const KEYS = { 'さいこー！': 'best', 'すごーい！': 'great', 'ギリギリ！': 'close', 'いいね！': 'good', 'クリア！': 'plain' };
const GRADES = table('\\| 評価 \\|', '5節の評価の表').map(([label, normal, dopa, times]) => {
  if (!KEYS[label]) throw new Error(`企画書5節に知らない評価がある：${label}`);
  const multiplier = Number(read2(times, /^×(\d+)$/, `${label}のかけらの倍率`));
  return { key: KEYS[label], label, normal: condition(normal, label), dopa: condition(dopa, label), multiplier };
});
function read2(text, pattern, what) {
  const m = text.match(pattern);
  if (!m) throw new Error(`企画書の「${what}」が読めない：${text}`);
  return m[1];
}

// ---- 5節「スコア」 ----
const PER_OUT = Number(read(/1個出すごとに「(\d+) × その面の中で続けて出した数」/, '5節の連発の点')[1]);
const PER_MOVE = Number(read(/残った手数1つにつき(\d+)点（通常だけ）/, '5節の手数の点')[1]);
const ITEM_FOR = (() => {
  const label = read(/通常で「(さいこー！)」なら、アイテムを1つもらえる/, '5節のアイテムの条件')[1];
  read(/3つ持っていたら、もらえない/, '5節の、3つ持っていたらもらえない');
  read(/面でアイテムを使ったら「さいこー！」にはならない/, '5節の、アイテムを使ったら「さいこー！」でない');
  return KEYS[label];
})();
const MAX_ITEMS = Number(read(/持てるのは合わせて(\d+)つまで/, '7節の、持てる数')[1]);

// ---- 7節の模型の表 ----
const MODELS = table('\\| 順 \\| 模型 \\| 要るかけら \\|', '7節の模型の表').map(([order, label, need, unlock], i) => {
  if (Number(order) !== i + 1) throw new Error(`企画書7節の模型の順がおかしい：${order}`);
  let gets = null;
  if (/バクダンを選べる/.test(unlock)) gets = { choice: 'bomb' };
  else if (/ロケットを選べる/.test(unlock)) gets = { choice: 'rocket' };
  else if (/始めのアイテムが2つ/.test(unlock)) gets = { count: 2 };
  else if (unlock !== '—') throw new Error(`企画書7節の「完成すると」が読めない：${unlock}`);
  return { label, need: Number(need), gets };
});

// 表の外の、模型の数の文（7節の「そろう」の目安と、11節の MVP）。表の行の数と食い違ったら、テストが落ちる
const MODEL_COUNTS = [
  Number(read(/(\d+)つ全部がそろうのは/, '7節の、模型が全部そろう文')[1]),
  Number(read(/模型(\d+)つと図鑑/, '11節の、MVPの模型の数')[1]),
];

// ---- 評価と★（docs/stage-plan.md 4節の表。M5 の終わりに企画書へ移ったら、読む先を直す） ----
const PLAN = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'stage-plan.md'), 'utf8');
const STARS = (() => {
  const body = PLAN.match(/\n\| 評価 \| ★ \|\n\|[- |]+\|\n((?:\|.*\n)+)/);
  if (!body) throw new Error('stage-plan.md 4節の★の表が読めない');
  const out = {};
  for (const line of body[1].trim().split('\n')) {
    const [labels, cell] = line.split('|').slice(1, -1).map((c) => c.trim());
    const m = cell.match(/^★(\d)つ(と、かんむり)?$/);
    if (!m) throw new Error(`★の表が読めない：${cell}`);
    for (const label of labels.split('・')) out[KEYS[label]] = { stars: Number(m[1]), crown: Boolean(m[2]) };
  }
  if (Object.keys(out).length !== 5) throw new Error('★の表に、5つの評価がそろっていない');
  return out;
})();

// ---- こうなるはず ----
// 面の評価。f = { mode, combo, outs, left, start, par, usedItem, saved }
function gradeOf(f) {
  const { mode, combo, outs, left, start, par, usedItem, saved } = f;
  const normal = mode === 'normal';
  // 連発の割合 ＝ c / o、手数の割合 ＝ m / s
  const [c, o] = outs ? [combo, outs] : [0, 1];
  const spare = normal ? start - par : 0;
  const [m, s] = !normal ? [0, 1] : spare > 0 ? [Math.min(Math.max(left, 0), spare), spare] : [1, 1];
  const fits = (rule, key) => {
    if (!rule) return false;
    if (key === 'best' && normal && usedItem) return false;
    if (rule.moves !== undefined) return 100 * c >= rule.combo * o && 100 * m >= rule.moves * s;
    if (rule.combo !== undefined) return 100 * c >= rule.combo * o;
    if (rule.avg !== undefined) return 50 * (c * s + m * o) >= rule.avg * o * s;
    if (rule.maxLeft !== undefined) return left <= rule.maxLeft || (rule.stuck && saved);
    return true;
  };
  return GRADES.find((g) => fits(g[mode], g.key));
}

module.exports = {
  DESIGN, STARS, RATE, startMovesOf, STUCK_MOVES, WARN, GRADES, PER_OUT, PER_MOVE, ITEM_FOR, MAX_ITEMS, MODELS, MODEL_COUNTS, gradeOf,
};
