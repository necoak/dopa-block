'use strict';
// ドパブロックのゲームの数値。企画書 docs/game-design.md の表と1対1で対応させる。
// コードに数値を直書きしない（CLAUDE.md「コードの決まり」）。どの表から来た値かをコメントに書く。
//
// 名前の分け方は docs/api.md 2節の表。数値はすべて仮で、動かすのは node tools/sim.mjs で
// 不変条件（企画書「バランス設計」）を測りながら。規則の形（式そのもの）を変えるときはPOの判断が要る。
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

  // にじ（docs/stage-plan.md 5節、docs/api.md 11.10節。D-086）。盤の全部の出口から出られるブロックの色。
  // 出口の色にはならず、盤の色の数にも数えないので、colors には入れない。mark は、画面が絵を選ぶ目印
  const rainbow = { key: 'rainbow', label: 'にじ', mark: '∩' };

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
    maxTinyShare: 0.4, // 1×1 のブロックの割合の上限（大きなブロックを動かす手ごたえを残す。D-025）
    normal: {
      minOpen: 2, // 始めに出せるブロックの数の下限
    },
    dopa: {
      minBlocks: 12, // ブロックの数の下限
      minOpen: 4, // 始めに出せるブロックの数の下限
      orderRuns: 20, // でたらめな順に出す回数
      orderSeed: 1, // そのシード（k 回めは orderSeed + k）
      manyOpen: 3, // 出せるブロックがこの数以上あれば「探さなくても次々出せる」場面
      minManyShare: 0.8, // その場面の割合の下限
    },
  };

  // =========================================================================
  // アイテム（企画書7節「アイテム」の表）
  // =========================================================================
  // labelKana はドパモードで見せる名前（ひらがなとカタカナだけ。企画書6節「言葉」）。
  // stuckMoves は、持ち手数が0で止まったときに使うと増える持ち手数（企画書6節「持ち手数」。D-032）
  const items = [
    { key: 'hammer', label: 'ハンマー', labelKana: 'ハンマー', stuckMoves: 3 }, // 選んだブロック1個
    { key: 'bomb', label: 'バクダン', labelKana: 'バクダン', stuckMoves: 3, size: 3 }, // 選んだマスを中心に size × size マス
    { key: 'rocket', label: 'ロケット', labelKana: 'ロケット', stuckMoves: 3, dirs: ['row', 'col'] }, // 横1列か縦1列。ボタンを押すたびにこの順に変わる
  ];

  // =========================================================================
  // 進行の規則（企画書6節「持ち手数」、7節「アイテム」）
  // =========================================================================
  const rules = {
    bigEvery: 5, // れんぞくがこの倍数になるたびに、大きく祝う（企画書3節「れんぞく」）
    undoDepth: 1, // 続けて取り消せる手の数
    maxItems: 3, // 通常で持てるアイテムの数（全部の種類を合わせて）
    lowMoves: 3, // いまは誰も読まない（残りの手数の印は、下の warn で決める。docs/api.md 2節、D-094）
  };

  // クリア不能の判定（企画書6節「クリア不能」。docs/api.md 3.3節。D-048・D-049）
  const judge = {
    deep: 3, // 余裕（残りの手数 − 残りのブロック）がこれより大きいあいだは、下ごしらえを数えない
    boards: 300, // 1回の判定で調べる盤の数の上限。超えたら「分からない」（＝ まだできる）
  };

  // 手数の警告（企画書6節「持ち手数」。D-049・D-050）
  const warn = {
    spare: [5, 2], // 余裕がこの数以下で、手数の色が変わる（弱い・強い）。弱いほうからは、出さずに置くたびに知らせる
  };

  // =========================================================================
  // モード（企画書6節の表「通常」「ドパモード」、「持ち手数」、「ドパモードの盤とタップ」）
  // =========================================================================
  const runs = {
    normal: {
      label: '通常',
      movesRate: 1.55, // 面の始めの手数 ＝ その盤の最短手数 × これ（切り上げ。企画書6節「持ち手数」。D-039・D-042）
      startItems: ['hammer'], // 始めに持つアイテム（企画書7節）
    },
    dopa: {
      label: 'ドパモード',
      infiniteItems: true,
    },
  };

  // =========================================================================
  // 島と面（docs/stage-plan.md 5・6節、docs/backlog.md「島1の盤」。docs/api.md 11.1節）
  // =========================================================================
  // 入れるのは、できている島だけ。1つが1面で、その面に置く盤の条件（盤そのものは Dopa.boards.islands）。
  // w・h は横と縦のマス、colors は色の数、setups は下ごしらえ（出さずに置き直す手）の最少の数の幅（両端を含む）、
  // walls は、かべの数の幅（両端を含む）。rainbow は、にじの数の幅（両端を含む。ない行は0個。docs/api.md 11.10節）。
  // label は画面に出す名前。両方のモードで同じなので、漢字は使わない（D-074）
  const islands = [
    {
      key: 'start',
      label: 'ステージ 1',
      normal: [
        { w: 5, h: 6, colors: 3, setups: [1, 1], walls: [0, 0] }, // 1 やさしい
        { w: 5, h: 6, colors: 4, setups: [2, 2], walls: [0, 0] }, // 2 やさしい
        { w: 6, h: 7, colors: 3, setups: [3, 3], walls: [0, 0] }, // 3 ふつう
        { w: 6, h: 7, colors: 4, setups: [3, 3], walls: [0, 0] }, // 4 ふつう
        { w: 5, h: 6, colors: 3, setups: [0, 0], walls: [0, 0] }, // 5 息抜き（スイスイ）
        { w: 6, h: 7, colors: 4, setups: [3, 3], walls: [0, 0] }, // 6 ふつう
        { w: 6, h: 7, colors: 3, setups: [3, 3], walls: [0, 0] }, // 7 ふつう
        { w: 6, h: 7, colors: 4, setups: [4, 4], walls: [0, 0] }, // 8 難しい
        { w: 5, h: 6, colors: 3, setups: [0, 0], walls: [0, 0] }, // 9 息抜き（スイスイ）
        { w: 6, h: 8, colors: 4, setups: [4, 4], walls: [0, 0] }, // 10 山場
      ],
      // 10面とも同じ条件。下ごしらえなしで、どの順でも消し切れる盤
      dopa: Array.from({ length: 10 }, () => ({ w: 5, h: 6, colors: 3, setups: [0, 0], walls: [0, 0] })),
    },
    {
      key: 'wall', // かべ（通れないマス）の島
      label: 'ステージ 2',
      normal: [
        { w: 5, h: 6, colors: 3, setups: [1, 1], walls: [2, 2] }, // 1 やさしい（かべの紹介）
        { w: 5, h: 6, colors: 4, setups: [2, 2], walls: [2, 3] }, // 2 やさしい
        { w: 6, h: 7, colors: 3, setups: [2, 3], walls: [3, 4] }, // 3 ふつう
        { w: 6, h: 7, colors: 4, setups: [2, 3], walls: [3, 4] }, // 4 ふつう
        { w: 5, h: 6, colors: 3, setups: [0, 0], walls: [2, 4] }, // 5 息抜き（スイスイ）
        { w: 6, h: 7, colors: 4, setups: [3, 3], walls: [3, 5] }, // 6 ふつう
        { w: 6, h: 7, colors: 3, setups: [3, 3], walls: [3, 5] }, // 7 ふつう
        { w: 6, h: 7, colors: 4, setups: [4, 4], walls: [3, 6] }, // 8 難しい
        { w: 5, h: 6, colors: 3, setups: [0, 0], walls: [2, 4] }, // 9 息抜き（スイスイ）
        { w: 6, h: 8, colors: 4, setups: [4, 5], walls: [4, 6] }, // 10 山場
      ],
      // かべの数のほかは、10面とも同じ条件。1・2面めは紹介なので、かべを少なくする
      dopa: Array.from({ length: 10 }, (_, i) => ({ w: 5, h: 6, colors: 3, setups: [0, 0], walls: i < 2 ? [1, 2] : [2, 4] })),
    },
    {
      key: 'rainbow', // にじ（どの色の出口からも出られるブロック）の島。後半は、かべも少し混ぜる
      label: 'ステージ 3',
      normal: [
        { w: 5, h: 6, colors: 3, setups: [1, 1], rainbow: [1, 2], walls: [0, 0] }, // 1 やさしい（にじの紹介）
        { w: 5, h: 6, colors: 4, setups: [1, 2], rainbow: [1, 2], walls: [0, 0] }, // 2 やさしい
        { w: 6, h: 7, colors: 3, setups: [2, 3], rainbow: [1, 2], walls: [0, 0] }, // 3 ふつう
        { w: 6, h: 7, colors: 4, setups: [2, 3], rainbow: [1, 2], walls: [0, 0] }, // 4 ふつう
        { w: 5, h: 6, colors: 3, setups: [0, 0], rainbow: [2, 3], walls: [0, 0] }, // 5 息抜き（スイスイ）
        { w: 6, h: 7, colors: 4, setups: [3, 3], rainbow: [2, 3], walls: [2, 4] }, // 6 ふつう
        { w: 6, h: 7, colors: 3, setups: [3, 3], rainbow: [2, 3], walls: [2, 4] }, // 7 ふつう
        { w: 6, h: 7, colors: 4, setups: [4, 4], rainbow: [2, 3], walls: [3, 5] }, // 8 難しい
        { w: 5, h: 6, colors: 3, setups: [0, 0], rainbow: [2, 3], walls: [0, 0] }, // 9 息抜き（スイスイ）
        { w: 6, h: 8, colors: 4, setups: [4, 5], rainbow: [2, 3], walls: [3, 6] }, // 10 山場
      ],
      // にじとかべの数のほかは、10面とも同じ条件。1・2面めは紹介なので、にじを少なくして、かべは置かない
      dopa: Array.from({ length: 10 }, (_, i) => ({ w: 5, h: 6, colors: 3, setups: [0, 0], rainbow: i < 2 ? [1, 2] : [2, 3], walls: i < 2 ? [0, 0] : [0, 2] })),
    },
  ];

  // まだ作っていない島の名前（docs/api.md 11.1節）。読むのは一覧だけ。島ができたら islands に足して、ここから外す
  const islandsSoon = ['ステージ 4'];

  // 半分の面の数（docs/stage-plan.md 3節「前半と後半」。D-068）。通常で始められるのは、半分の始め（1面めと、セーブポイントの6面め）だけ
  const halfStages = 5;

  // ドパモードの誘い（企画書6節「ドパモードの盤とタップ」）
  const hint = {
    idleMs: 6000, // 何も消えないままこの時間がたったら、アイテムのボタンがはねる
  };

  // =========================================================================
  // 面の評価とスコア（企画書5節「評価」の表と「スコア」。区切りと倍率は D-042）
  // =========================================================================
  // 上から見て、はじめに当てはまるもの。multiplier はかけらの倍率。normal・dopa はモードごとの条件：
  //   { min } 割合の下限（%。通常は連発の割合と手数の割合の平均、ドパモードは連発の割合だけ）
  //   { maxLeft, orStuck } 残りの手数がこれ以下か、手数が0で止まってからアイテムで助かった
  //   {} いつでも ／ null このモードでは出ない。noItem は「その面でアイテムを使っていない」
  // stars は地図に残る★の数、crown は★といっしょに付くかんむり（docs/stage-plan.md 4節の表）
  const rating = {
    grades: [
      { key: 'best', label: 'さいこー！', multiplier: 4, stars: 3, crown: true, normal: { min: 100, noItem: true }, dopa: { min: 100 } },
      { key: 'great', label: 'すごーい！', multiplier: 3, stars: 3, normal: { min: 80 }, dopa: { min: 60 } },
      { key: 'close', label: 'ギリギリ！', multiplier: 2, stars: 2, normal: { maxLeft: 1, orStuck: true }, dopa: null },
      { key: 'good', label: 'いいね！', multiplier: 2, stars: 2, normal: { min: 50 }, dopa: { min: 30 } },
      { key: 'plain', label: 'クリア！', multiplier: 1, stars: 1, normal: {}, dopa: {} },
    ],
    itemFor: 'best', // 通常でこの評価なら、アイテムを1つもらえる（種類はどれも同じ確率）
  };

  const score = {
    perOut: 10, // 連発の点：1個出すごとに、これ × その面の中で続けて出した数
    perMove: 200, // 手数の点：残った手数1つにつき（通常だけ）
  };

  // =========================================================================
  // 模型（企画書7節「かけらと模型」の表。この順に作る。数は D-038）
  // =========================================================================
  // unlock：完成すると、通常の始めのアイテムがどう変わるか。
  //   { choice: 'bomb' } 選べるものが増える ／ { count: 2 } 選べる数がこうなる ／ null 変わらない
  const models = [
    { key: 'house', label: 'いえ', need: 300, unlock: null },
    { key: 'dinosaur', label: 'きょうりゅう', need: 600, unlock: { choice: 'bomb' } },
    { key: 'rocket', label: 'ロケット', need: 1000, unlock: null },
    { key: 'castle', label: 'おしろ', need: 1500, unlock: { choice: 'rocket' } },
    { key: 'whale', label: 'くじら', need: 2200, unlock: null },
    { key: 'robot', label: 'ロボット', need: 3000, unlock: { count: 2 } },
    { key: 'train', label: 'きかんしゃ', need: 3600, unlock: null },
    { key: 'wheel', label: 'かんらんしゃ', need: 4200, unlock: null },
  ];

  Dopa.config = {
    version,
    storage,
    colors,
    rainbow,
    shapes,
    boardGen,
    items,
    rules,
    judge,
    warn,
    runs,
    islands,
    islandsSoon,
    halfStages,
    hint,
    rating,
    score,
    models,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
