'use strict';
// 公開した版の、保存の控えを作る道具（docs/api.md 11.11節「公開した版ごとの保存の控え」。D-092(4)・D-095）。
//
//   node tests/helpers/make-saves.js --out tests/engine/saved-0.1.json
//
// いまの src/engine/ と、画面の保存のつなぎ（src/ui/storage.js・saved.js）をそのまま読み込み、置き場（localStorage）だけを作りものにして、
// 画面と同じ呼び方（load・begin・note・setSound・pick）で遊ぶ。残すのは、そのとき置き場に入っていた文字列そのもの
// （保存の形は、ここでは組み立てない）。模型ができたところだけは、かけらの数を決めて、画面の見本と同じ呼び方（arrive）で書く。乱数はシードだけなので、同じ中身なら、同じファイルになる。
//
// 公開する直前に、その版で1度だけ作る。あとの版で作り直すと、前の版の保存でなくなるので、中身のちがう控えには上書きしない。
// 読んで確かめるのは tests/engine/save.test.js。
//
// { version, key: 保存のキー,
//   islands: [{ key, normal: [{ id, mark }…], dopa: […] }],   その版の、面ごとの盤と、中身の目印
//   saves: { 名前: 保存の文字列 },
//   collected: { 名前: { done, now, items } } }              その版で、その保存に見えていた、集めた物（collectedOf。D-096）

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { run, loadEngine, engineFiles, ROOT } = require('./engine.js');

const MODES = ['normal', 'dopa'];
const TRIES = 200; // ほしい場面になるまで試すシードの数

// 画面の保存のつなぎまで読み込んだ世界。{ Dopa, device }。device は端末の置き場（キー → 文字列）
function loadScreen() {
  const device = {};
  const localStorage = {
    getItem: (key) => (Object.prototype.hasOwnProperty.call(device, key) ? device[key] : null),
    setItem: (key, value) => {
      device[key] = String(value);
    },
  };
  const ui = ['storage.js', 'saved.js'].map((name) => path.join(ROOT, 'src', 'ui', name));
  return { Dopa: run(engineFiles().concat(ui), { localStorage }), device };
}

// 途中の回 state から結果まで、自動プレイ（Dopa.sim）に遊ばせる。1つ進むごとに onStep(新しい state, 起きたこと)
function playOut(Dopa, state, player, onStep) {
  const { engine } = Dopa;
  const { create, apply } = engine;
  let last = state;
  // 始めからではなく、この回の続きから遊ばせる。替えるのは1度だけ（保存を読むときも create を使うため）
  engine.create = () => {
    engine.create = create;
    return state;
  };
  engine.apply = (before, action) => {
    const r = apply(before, action);
    last = r.state;
    onStep(r.state, r.events);
    return r;
  };
  try {
    Dopa.sim.playOne({ seed: state.seed, mode: state.mode, player });
  } finally {
    Object.assign(engine, { create, apply });
  }
  return last;
}

// 盤の中身の目印。id のほかの、値のある項目の全部から作る（項目が増えても、前からある盤の目印は変わらない）
function markOf(data) {
  const keys = Object.keys(data).filter((key) => key !== 'id' && data[key] !== null && data[key] !== undefined && data[key].length !== 0).sort();
  return crypto.createHash('sha256').update(JSON.stringify(keys.map((key) => [key, data[key]]))).digest('hex').slice(0, 12);
}

// できている島の、面ごとの盤 [{ key, normal: [{ id, mark }…], dopa: […] }]
function boardsOf(Dopa) {
  return Array.from(Dopa.config.islands, ({ key }, k) => {
    const list = (mode) => Array.from(Dopa.boards.islands[k][mode], (id) => ({ id, mark: markOf(Dopa.boards[mode].find((data) => data.id === id)) }));
    return { key, normal: list('normal'), dopa: list('dopa') };
  });
}

// 積み上がり progress で見えている、集めた物。数はゲームの関数に聞く。
// { done: できている模型の key, now: いま作っている { key, left: 残り }（全部できていれば null）, items: 始めに選べるアイテム { count, choices } }
function collectedOf(Dopa, progress) {
  const { models, current } = Dopa.progress.view(progress);
  const { count, choices } = Dopa.progress.startItems(progress);
  const now = models.find((m) => m.key === current);
  return {
    done: Array.from(models.filter((m) => m.done), (m) => m.key),
    now: now ? { key: now.key, left: now.need - now.have } : null,
    items: { count, choices: Array.from(choices) },
  };
}

function makeSaves() {
  const { Dopa, device } = loadScreen();
  const { config, engine, ui: { saved } } = Dopa;
  const { key } = config.storage;
  const { islands } = config;
  const saves = {};
  const collected = {};

  const text = () => device[key];
  const keep = (name, value = text()) => {
    if (saves[name] !== undefined) throw new Error('同じ名前の控えがある：' + name);
    saves[name] = value;
    collected[name] = collectedOf(Dopa, Dopa.save.parse(value).data.progress);
  };
  // 閉じて、保存 value（undefined なら、まだ何もない端末）で開き直す
  const open = (value) => {
    if (value === undefined) delete device[key];
    else device[key] = value;
    saved.load();
  };
  // 保存 from から、新しい回を始めて結果まで遊ぶ。want に書いた場面のうち、はじめに当てはまったときの保存を集め、
  // 全部そろった回を採る（そろわなければ、次のシードでやり直す）。{ 名前: 保存 }。始めたところは start、結果は end
  function play(from, mode, player, want) {
    for (let seed = 1; seed <= TRIES; seed += 1) {
      open(from);
      const found = {};
      const state = saved.begin(seed, mode);
      found.start = text();
      const result = playOut(Dopa, state, player, (now, events) => {
        saved.note(now);
        for (const [name, test] of Object.entries(want)) if (name !== 'end' && !found[name] && test(now, events)) found[name] = text();
      });
      if (want.end(result)) found.end = text();
      if (Object.keys(want).every((name) => found[name])) return found;
    }
    throw new Error(mode + '：' + TRIES + '回遊んでも、ほしい場面がそろわない（' + Object.keys(want).join('・') + '）');
  }
  // 途中の回に、操作を1つする
  const act = (mode, action) => {
    saved.note(engine.apply(saved.data.runs[mode], action).state);
    return saved.data.runs[mode];
  };
  const isPlay = (s, stage) => s.phase === 'play' && s.stage === stage;
  const isEnd = (cleared) => (s) => (s.reason === 'allClear') === cleared;
  const placed = (events) => !events.some((e) => e.type === 'blockOut');

  // 島の順に、どちらのモードも1度ずつクリアする：途中・札・クリアの結果
  const PLAYERS = { normal: 'greedy', dopa: 'random' };
  let now; // いまの端末の保存
  let first; // はじめての回で、はじめに1つ出したところ
  let before; // 通常で、最後の島を始める前
  let half; // ドパモードの、最後の島の途中
  for (const mode of MODES) {
    islands.forEach((_, k) => {
      if (mode === 'normal' && k === islands.length - 1) before = now;
      const name = config.runs[mode].label + '：' + (k + 1) + '-';
      const got = play(now, mode, PLAYERS[mode], {
        first: (s) => s.combo.outs > 0,
        // 通常は、出さずに置き直したあと（もどせる）
        middle: (s, events) => isPlay(s, 3) && s.combo.outs > 1 && (mode === 'dopa' || (placed(events) && s.history.length > 0)),
        clear: (s) => s.phase === 'clear' && s.stage === (mode === 'normal' ? s.stages : 1),
        end: isEnd(true),
      });
      keep(name + '3 の途中', got.middle);
      keep(name + (mode === 'normal' ? '10' : '1') + ' の札', got.clear);
      keep(name + '10 まで消し切った結果', got.end);
      first = first || got.first;
      now = got.end;
      half = got.middle;
    });
  }
  const all = now;

  // 最後の島の後半で失敗して、セーブポイントから始める
  const last = '通常：' + islands.length;
  const fail = play(before, 'normal', 'greedy', { end: (s) => isEnd(false)(s) && s.stage > config.halfStages + 1 });
  keep(last + ' の後半で失敗した結果', fail.end);
  const again = play(fail.end, 'normal', 'greedy', { stuck: (s) => s.phase === 'stuck', end: () => true });
  keep(last + '-' + (config.halfStages + 1) + '（セーブポイント）から始めたところ', again.start);
  keep('通常：手数がなくなって止まったところ（stuck）', again.stuck);
  const over = play(fail.end, 'normal', 'random', { over: (s) => s.phase === 'over', end: () => true });
  keep('通常：「ここまで！」（over）', over.over);

  // アイテムを使って「ここまで！」になった回は、控えの形がほかとちがう（使う前の局面も入る）
  const spent = play(fail.end, 'normal', 'greedy', { over: (s) => s.phase === 'over' && s.usedItem && s.history.some((h) => h.phase), end: () => true });
  keep('通常：アイテムを使って「ここまで！」になったところ', spent.over);

  // アイテムを使ったあと。ブロックを端から順にねらって、はじめに続きができたとき
  open(again.start);
  const { board, items } = saved.data.runs.normal;
  const item = Object.keys(items).find((name) => items[name] > 0);
  const aim = board.blocks.find(({ x, y }) => {
    open(again.start);
    const s = act('normal', { type: 'item', item, x, y, dir: 'row' });
    return s.usedItem && s.phase === 'play';
  });
  if (!aim) throw new Error('アイテムを使って、まだ続く所がない');
  keep('通常：アイテムを使ったあと');

  // 両方のモードの途中
  open(half);
  saved.begin(1, 'normal');
  keep('両方のモードの途中');

  // 全部のステージが済んで、音なし・始めのアイテムを替えた形
  open(all);
  saved.setSound(false);
  saved.pick(0);
  keep('全部のステージが済み、音なし・始めのアイテムを替えたところ');

  // 模型が1つずつ、ちょうどできたところ。1つも余らないかけらなので、必要数が1でも増えると、作りかけに戻る。
  // はじめての回を、1つ出しただけで「おわる」にした結果が、そのかけらに着いた形。始めのアイテムも、できた順に画面のつなぎが選び直す
  open(first);
  const ended = engine.apply(saved.data.runs.normal, { type: 'giveUp' }).state;
  const { gained } = Dopa.progress.addRun(saved.data.progress, ended);
  const at = (shards) => collectedOf(Dopa, { ...saved.data.progress, shards }).now;
  for (let shards = 0, model = at(0); model; model = at(shards)) {
    shards += model.left;
    if (!(gained > 0 && gained <= shards)) throw new Error('模型ができるところまで、かけらを足せない');
    saved.arrive(ended, shards - gained, {});
    keep('模型ができたところ：' + model.key);
  }

  return { version: config.version, key, islands: boardsOf(Dopa), saves, collected };
}

function main(args) {
  const [flag, asked] = args.length === 1 && args[0].startsWith('--out=') ? ['--out', args[0].slice('--out='.length)] : args;
  if (flag !== '--out' || !asked || args.length > 2) {
    console.error('使い方: node tests/helpers/make-saves.js --out tests/engine/saved-<版>.json');
    return 2;
  }
  const out = path.resolve(ROOT, asked); // どこから打っても、リポジトリの一番上から見る
  const { version } = loadEngine().config;
  const name = `saved-${version}.json`;
  if (path.basename(out) !== name) {
    console.error(`作らない：いまの版（src/engine/config.js の version）は ${version} なので、ファイルの名前は ${name}（書かれたのは ${path.basename(out)}）`);
    return 2;
  }
  const control = makeSaves();
  const source = JSON.stringify(control, null, 1) + '\n';
  if (fs.existsSync(out) && fs.readFileSync(out, 'utf8') !== source) {
    console.error(out + ' は、もうあって、中身がちがう。公開した版の控えは作り直さない（まだ公開していない版なら、消してから作り直す）');
    return 2;
  }
  fs.writeFileSync(out, source);
  console.log(`${out}：版 ${control.version}、保存 ${Object.keys(control.saves).length}場面、${(Buffer.byteLength(source) / 1000).toFixed(1)}KB`);
  return 0;
}

module.exports = { loadScreen, playOut, boardsOf, collectedOf, makeSaves };

if (require.main === module) process.exitCode = main(process.argv.slice(2));
