#!/usr/bin/env node
// ドパブロック バランス検証。
//
//   node tools/sim.mjs                 既定の人数で回し、不変条件（企画書「バランス設計」）の合否を出す
//   node tools/sim.mjs --n 4000        モードごとの人数（測るようになる M2 から効く）
//   node tools/sim.mjs --quick         少ない人数で素早く見る（形の確認用。同じく M2 から）
//   node tools/sim.mjs --only I1,I3    見たい不変条件だけ出す（測るのは全部）
//
// 終了コード: 0 全部合格 / 1 1つでも不合格か未測定 / 2 道具の失敗
// 最後の行は「結果: 合格数/全体 合格」（tools/gate.mjs が読む）。
//
// いまは5つとも「未測定」（docs/decisions.md D-006）。盤（src/engine/boards.js）も自動プレイ（Dopa.sim）も
// まだないので、何も回さず、合格にも数えない。測る中身は M2 で足す（docs/api.md 9.5節）：
// I1・I2 は tools/boards.mjs の関数、I3〜I5 は Dopa.sim。
//
// 不変条件の正は docs/game-design.md の「バランス設計」の節。ここに目標を独自に足さない。

const RECOMMENDED_N = 4000;

function parseArgs(argv) {
  const out = { n: RECOMMENDED_N, only: null, quick: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--quick') out.quick = true;
    else if (a === '--n') out.n = Number(argv[(i += 1)]);
    else if (a.startsWith('--n=')) out.n = Number(a.slice(4));
    else if (a === '--only') out.only = String(argv[(i += 1)]).split(',').map((s) => s.trim().toUpperCase());
    else if (a.startsWith('--only=')) out.only = a.slice(7).split(',').map((s) => s.trim().toUpperCase());
    else if (a === '--help' || a === '-h') out.help = true;
    else {
      process.stderr.write('知らない引数: ' + a + '\n');
      process.exit(2);
    }
  }
  if (out.quick) out.n = 300;
  if (!Number.isFinite(out.n) || out.n < 10) {
    process.stderr.write('--n は10以上の数にしてください\n');
    process.exit(2);
  }
  return out;
}

const opts = parseArgs(process.argv.slice(2));
if (opts.help) {
  process.stdout.write('使い方: node tools/sim.mjs [--n N] [--quick] [--only I1,I2]\n');
  process.exit(0);
}

// ---------------------------------------------------------------------------
// 不変条件（企画書「バランス設計」の表と同じ番号・同じ条件・同じ目標）
// ---------------------------------------------------------------------------
// measured：測っていなければ null。測ったら { ok, actual }（ok は true / false、actual は実測の文字列）。
// null を合格に数えないこと（D-006）。
const results = [
  { id: 'I1', label: '入っている盤が、つれだしを使わなくても解ける', target: '全部の盤', measured: null },
  { id: 'I2', label: 'ドパモードの盤を、アイテムなし・でたらめのタップだけで消し切れる', target: '100%', measured: null },
  { id: 'I3', label: '通常で8面を消し切る割合（2手先まで読む自動プレイ。アイテムは始めのハンマーだけ）', target: '40〜60%', measured: null },
  { id: 'I4', label: '通常の1回で、5個以上の連鎖が起きる回数の平均（2手先まで読む自動プレイ）', target: '3回以上', measured: null },
  { id: 'I5', label: '2手先まで読む自動プレイは、目先の1手だけで選ぶ自動プレイより少ない手数で解く', target: '3割以上少ない', measured: null },
];
const actualOf = (r) => (r.measured ? r.measured.actual : '—');
const verdictOf = (r) => (!r.measured ? '未測定' : r.measured.ok === true ? '合格' : '不合格');

// ---------------------------------------------------------------------------
// 出力
// ---------------------------------------------------------------------------
function width(text) {
  let w = 0;
  for (const ch of String(text)) w += /[　-鿿＀-｠゠-ヿ]/.test(ch) ? 2 : 1;
  return w;
}
function pad(text, to) {
  return text + ' '.repeat(Math.max(0, to - width(text)));
}
function table(rows, headers) {
  const widths = headers.map((h, i) => Math.max(width(h), ...rows.map((r) => width(String(r[i])))));
  const line = (cells) => '| ' + cells.map((c, i) => pad(String(c), widths[i])).join(' | ') + ' |';
  const sep = '|' + widths.map((w) => '-'.repeat(w + 2)).join('|') + '|';
  return [line(headers), sep].concat(rows.map((r) => line(r))).join('\n');
}

process.stdout.write('ドパブロック バランス検証\n\n');

const unmeasured = results.filter((r) => !r.measured).length;
if (unmeasured > 0) {
  process.stdout.write('注意: ' + unmeasured + 'つの不変条件をまだ測っていません（未測定は合格に数えません。docs/decisions.md D-006）。\n\n');
}

const shown = opts.only ? results.filter((r) => opts.only.includes(r.id)) : results;
process.stdout.write(table(shown.map((r) => [r.id, r.label, r.target, actualOf(r), verdictOf(r)]), ['番号', '不変条件', '目標', '実測', '判定']) + '\n\n');

const passed = results.filter((r) => verdictOf(r) === '合格').length;
process.stdout.write('結果: ' + passed + '/' + results.length + ' 合格\n');
process.exit(passed === results.length ? 0 : 1);
