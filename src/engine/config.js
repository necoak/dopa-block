'use strict';
// ドパブロックのゲームの数値。企画書 docs/game-design.md の表と1対1で対応させる。
// コードに数値を直書きしない（CLAUDE.md「コードの決まり」）。どの表から来た値かをコメントに書く。
//
// 名前の分け方は docs/api.md 2節の表。数値はすべて仮で、動かすのは node tools/sim.mjs で
// 不変条件（企画書「バランス設計」）を測りながら。規則の形（式そのもの）を変えるときはPOの判断が要る。
//
// 下の「見本のゲームの値」は、テンプレートの見本のゲームがまだ使っているもの。T-104 で消す。
//
// モジュールではなく普通のスクリプト。globalThis.Dopa に登録する（docs/dev-plan.md 8節）。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  // =========================================================================
  // 基本
  // =========================================================================
  // 版。正はここ（docs/game-design.md と docs/changelog.md はここから写す）。
  // 形と上げ方は docs/decisions.md S-08（形は 0.2 か 0.2.1。main に入れるときだけ1回上げる）
  const version = '0.1'; // 企画書「概要・コンセプト」。タイトル画面に「ver 0.1」と出す

  // 保存（企画書7節「保存」）
  const storage = {
    key: 'dopablock.v1',
    maxRecords: 20, // 見本のゲームの値（名鑑に残す数）。T-104 で消す
  };

  // =========================================================================
  // 盤とブロック（企画書3節「盤」の表）
  // =========================================================================
  // 色と印。ブロックと出口の両方に同じ印を付ける
  const colors = [
    { key: 'red', label: '赤', mark: '●' },
    { key: 'blue', label: '青', mark: '▲' },
    { key: 'yellow', label: '黄', mark: '★' },
    { key: 'green', label: '緑', mark: '◆' },
  ];

  // 使ってよいブロックの大きさ [横, 縦]
  const shapes = [
    [1, 1],
    [1, 2],
    [2, 1],
    [2, 2],
    [1, 3],
    [3, 1],
  ];

  // =========================================================================
  // 盤の条件（企画書3節「盤」の出口の幅、4節「盤の用意」の表。docs/api.md 2.5節）
  // =========================================================================
  // 盤の道具（tools/boards.mjs）とテスト、Dopa.board.problems だけが読む
  const boardGen = {
    exitLen: [2, 3], // 出口の幅の最小と最大
    count: { normal: 200, dopa: 100 }, // 入れる盤の数（M2 から効く）
    dopa: {
      minBlocks: 9, // ブロックの数の下限
      minMeanChain: 4, // でたらめに押したときの、最大の連鎖の平均の下限
      tapRuns: 20, // でたらめに押す回数
      tapSeed: 1, // そのシード（k 回めは tapSeed + k）
    },
  };

  // =========================================================================
  // アイテム（企画書7節「アイテム」の表）
  // =========================================================================
  // labelKana はドパモードで見せる名前（ひらがなとカタカナだけ。企画書6節「言葉」）
  const items = [
    { key: 'hammer', label: 'ハンマー', labelKana: 'ハンマー' }, // 選んだブロック1個
    { key: 'bomb', label: 'バクダン', labelKana: 'バクダン', size: 3 }, // 選んだマスを中心に size × size マス
    { key: 'rocket', label: 'ロケット', labelKana: 'ロケット', dirs: ['row', 'col'] }, // 横1列か縦1列。ボタンを押すたびにこの順に変わる
  ];

  // =========================================================================
  // 進行の規則（企画書6節「持ち手数」、7節「アイテム」）
  // =========================================================================
  const rules = {
    bigChain: 5, // 1つの操作の連鎖がこの数以上なら「大連鎖」（持ち手数が戻る。演出が大きくなる）
    refund: 1, // 大連鎖で戻る持ち手数
    undoDepth: 1, // 続けて取り消せる手の数
    maxItems: 3, // 通常で持てるアイテムの数（全部の種類を合わせて）
  };

  // =========================================================================
  // モードと面（企画書6節の表「通常」「ドパモード」、「通常の8面」、「持ち手数」、「ドパモードの盤とタップ」）
  // =========================================================================
  // w・h は横と縦のマス、colors は色の数、par は最短手数の幅（両端を含む）
  const runs = {
    normal: {
      label: '通常',
      stages: [
        { w: 5, h: 6, colors: 3, par: [3, 4] }, // 1 準備運動
        { w: 5, h: 6, colors: 4, par: [4, 6] }, // 2 ふつう
        { w: 6, h: 7, colors: 3, par: [5, 7] }, // 3 大連鎖
        { w: 6, h: 7, colors: 4, par: [9, 11] }, // 4 難しい
        { w: 5, h: 6, colors: 3, par: [3, 4] }, // 5 息抜き
        { w: 6, h: 7, colors: 4, par: [7, 9] }, // 6 ふつう
        { w: 6, h: 7, colors: 4, par: [9, 11] }, // 7 難しい
        { w: 6, h: 8, colors: 4, par: [11, 14] }, // 8 山場
      ],
      movesRate: 1.5, // 始めの持ち手数 ＝ 8面の最短手数の合計 × これ（切り上げ）
      startItems: ['hammer'], // 始めに持つアイテム（企画書7節）
    },
    dopa: {
      label: 'ドパモード',
      // 5面とも同じ条件。手数を数えないので par はない（盤のデータも par: null）
      stages: [
        { w: 5, h: 6, colors: 3, par: null },
        { w: 5, h: 6, colors: 3, par: null },
        { w: 5, h: 6, colors: 3, par: null },
        { w: 5, h: 6, colors: 3, par: null },
        { w: 5, h: 6, colors: 3, par: null },
      ],
      infiniteItems: true,
    },
  };

  // ドパモードの誘い（企画書6節「ドパモードの盤とタップ」）
  const hint = {
    idleMs: 6000, // 何も消えないままこの時間がたったら、アイテムのボタンがはねる
  };

  // =========================================================================
  // ドパリール（企画書5節の表）
  // =========================================================================
  const dopaReel = {
    // 面の最大の連鎖の3段階。minChain 以上で、いちばんあとのものを使う
    bands: [
      { minChain: 0 }, // 2個以下
      { minChain: 3 }, // 3〜4個
      { minChain: 5 }, // 5個以上
    ],
    // percent は bands と同じ並びの確率（%。整数で書き、段ごとの合計は100）
    symbols: [
      { key: 'x1', label: '×1', multiplier: 1, percent: [50, 35, 15] },
      { key: 'x2', label: '×2', multiplier: 2, percent: [30, 33, 35] },
      { key: 'x3', label: '×3', multiplier: 3, percent: [10, 15, 23] },
      { key: 'x5', label: '×5', multiplier: 5, percent: [3, 6, 12] },
      { key: 'x10', label: '×10', multiplier: 10, percent: [1, 2, 5] }, // ドパ級
      { key: 'item', label: 'アイテム', multiplier: 1, percent: [6, 9, 10] }, // アイテム1つ。種類はどれも同じ確率
    ],
    itemFallback: 'x3', // 通常で maxItems 個持っているときと、ドパモードでは、アイテムの目をこれに置き換える
  };

  // =========================================================================
  // 模型（企画書7節「かけらと模型」の表。この順に作る）
  // =========================================================================
  // unlock：完成すると、通常の始めのアイテムがどう変わるか。
  //   { choice: 'bomb' } 選べるものが増える ／ { count: 2 } 選べる数がこうなる ／ null 変わらない
  const models = [
    { key: 'house', label: 'いえ', need: 300, unlock: null },
    { key: 'dinosaur', label: 'きょうりゅう', need: 400, unlock: { choice: 'bomb' } },
    { key: 'rocket', label: 'ロケット', need: 500, unlock: null },
    { key: 'castle', label: 'おしろ', need: 600, unlock: { choice: 'rocket' } },
    { key: 'whale', label: 'くじら', need: 700, unlock: null },
    { key: 'robot', label: 'ロボット', need: 800, unlock: { count: 2 } },
  ];

  // #########################################################################
  // ここから Dopa.config の手前まで：見本のゲームの値。T-104 で消す
  // （テンプレートの見本のエンジンと画面だけが使う。ドパブロックの規則ではなく、企画書にもない）
  // #########################################################################

  // 能力。1能力＝リール1本
  const abilities = [
    { key: 'power', label: 'パワー' },
    { key: 'speed', label: 'スピード' },
    { key: 'stamina', label: 'スタミナ' },
  ];
  const abilityKeys = abilities.map((a) => a.key);

  // 能力の見せ方（G〜Sの8段階）。上から見て最初に min 以上になったもの
  const ranks = [
    { rank: 'S', min: 80 },
    { rank: 'A', min: 70 },
    { rank: 'B', min: 60 },
    { rank: 'C', min: 50 },
    { rank: 'D', min: 40 },
    { rank: 'E', min: 30 },
    { rank: 'F', min: 20 },
    { rank: 'G', min: 0 },
  ];

  // 選手の作成
  const player = {
    startAbility: [10, 25], // 初期能力の幅（両端を含む）
    abilityCap: 100, // 能力の上限
    nameMaxLength: 8,
    defaultName: 'ドパ太郎', // 名前を入れなかったとき
  };

  // スロットの役
  const reel = {
    tiers: [
      { key: 'none', label: '伸びなし', growth: [0, 0], prob: 0.2 },
      { key: 'small', label: '小', growth: [1, 2], prob: 0.42 },
      { key: 'mid', label: '中', growth: [3, 4], prob: 0.24 },
      { key: 'big', label: '大', growth: [5, 6], prob: 0.1 },
      { key: 'huge', label: '特大', growth: [8, 10], prob: 0.035 },
      { key: 'dopa', label: 'ドパ級', growth: [14, 16], prob: 0.005 },
    ],
    hugeTierFrom: 'huge', // 「特大以上」。モードの倍率が効く境目
  };

  // 1プレイの長さ
  const game = {
    turns: 10, // スピンの回数
    goalTotal: 45, // 最後の総合（全能力の平均。切り捨て）がこれ以上ならクリア
  };

  // 難易度モード（ドパブロックのモードは runs）
  const modes = [
    { key: 'normal', label: '通常', hugeMultiplier: 1.0, note: '当たりは控えめ' },
    { key: 'easy', label: '接待', hugeMultiplier: 3.0, note: '特大以上が3倍出る' },
  ];

  Dopa.config = {
    version,
    storage,
    colors,
    shapes,
    boardGen,
    items,
    rules,
    runs,
    hint,
    dopaReel,
    models,

    // 見本のゲームの値。T-104 で消す
    abilities,
    abilityKeys,
    ranks,
    player,
    reel,
    game,
    modes,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
