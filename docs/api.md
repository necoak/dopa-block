# ドパブロック エンジンとUIの約束

持ち主：PM（変えるときは PM の承認が要る。`CLAUDE.md`）。

規則の正は `docs/game-design.md`（企画書）で、この文書はそれを関数・操作・イベント・データの形に写したものです。食い違ったら企画書が正で、PM に知らせます。

- **【M1】** の印は、手ざわりの試作（M1）で作った範囲。印のないものは M2 で作った。**【M3】** の印は M3 で作る（どのタスクで作るかは `docs/backlog.md` の M3 の節）
- 2026-12-25 に、D-039（手数は面ごと、面の終わりは評価とスコア）に合わせて直した。**ドパリール・手数の戻り・次の面の下限3手はなくなった**（細部は D-041）。この分は「M2 の直し」（`docs/backlog.md` の T-207〜T-209）で作る
- 2026-12-26 に、6回めの試遊の返事（D-047・D-048・D-050。細部は D-049）に合わせて足した。印は【6回め】で、`docs/backlog.md`「6回めの試遊の直し」（T-306〜T-308）で作る：クリア不能の判定（3.3節、局面 `over`、`hopeless`）、手数の警告（ブロックが出なかった手のあとだけの `movesLow`、`view.moves.level`）、要る手数（`Dopa.judge.need`、`view.moves.need`）、全部クリアのお祝い（9節の画面 `finale`）。**変わった約束は1つ**：手数が0になっても、もう届かないと確かに言えるときは `stuck` でなく `over` になる
- 2026-12-26 に、ステージ制（D-059。M5）の約束を**11節**に足した。印は【M5】。島・面・★・進み具合・保存・面を選ぶ一覧・かべ。**前の節と食い違うところは11節が正**（前の節は、T-505 で前の形を消したあとに PM が直す）
- 2026-12-25 に、M2 のコードと突き合わせて細部を足し（H-012）、M3 の分（8節「画面とのつなぎ」、9節の目印）を足した
- 2026-12-24 に、規則の変更（D-020〜D-023。1つの操作で出るのは、自分が動かしたブロック1個だけ）に合わせて書き直した。それより前の D-005・D-010〜D-017 と `docs/backlog.md` の Q-番号は、この文書と食い違うところでは効かない（細部は D-024）

## 1. 原則

- エンジンは**純粋な関数**。状態と操作を受け取り、新しい状態とイベントを返す。DOM、`localStorage`、`Date.now()`、`Math.random()` に触らない
- 乱数はシード付き。**同じシードと同じ操作の並びなら、必ず同じ結果になる**
- UIは**ゲームのルールを持たない**。状態とイベントを描くだけ。動けるか・出られるか・れんぞく・確率の計算や判定をUI側でやり直さない
- 状態は JSON にできる素の値だけ（関数・クラス・`undefined`・循環参照を入れない）
- 数値はすべて `src/engine/config.js`（`Dopa.config`）から読む

## 2. 名前空間

モジュールではなく、`globalThis.Dopa` に登録する普通のスクリプト（`docs/dev-plan.md` 8節）。読み込む順は `src/engine/order.json` → `src/ui/order.json`。

| 名前 | ファイル | 中身 | 持ち主 | いつ |
| --- | --- | --- | --- | --- |
| `Dopa.config` | `config.js` | ゲームの数値（下の表） | dev-engine | 【M1】 |
| `Dopa.util` | `util.js` | 共通の小道具（丸め、深いコピー） | dev-engine | 【M1】 |
| `Dopa.rng` | `rng.js` | シード付き乱数 | dev-engine | 【M1】 |
| `Dopa.boards` | `boards.js` | 盤のデータ（2.5節）。道具が書き出す | dev-engine | 【M1】 |
| `Dopa.board` | `board.js` | **規則の層**：盤1つの上の規則だけ（3.1節） | dev-engine | 【M1】 |
| `Dopa.judge` | `judge.js` | **クリア不能の判定**：いまの盤・手数・アイテムで、まだ消し切れるか。消し切るのに要る手数も数える（3.3節）。`board.js` のあと、`engine.js` の前に読む | dev-engine | 【6回め】 |
| `Dopa.engine` | `engine.js` | **進行の層**：1回のプレイの状態と操作（3.2節） | dev-engine | 【M1】 |
| `Dopa.progress` | `progress.js` | かけらと模型、記録（8節） | dev-engine | M2 |
| `Dopa.save` | `save.js` | 保存の形（文字列にする／読む。8節） | dev-engine | M2 |
| `Dopa.sim` | `sim.js` | 多数回の自動プレイ（9.5節） | dev-engine | M2 |
| `Dopa.ui` | `src/ui/` | 画面 | dev-ui | 【M1】 |

2つの層の分け方：

| | `Dopa.board`（規則） | `Dopa.engine`（進行） |
| --- | --- | --- |
| 知っていること | 盤、ブロック、出口、動ける行き先、出口の前か、じゃまなブロック、アイテムの当たる範囲 | モード、面、れんぞく、面ごとの手数、連発、アイテムの数、取り消し、評価とスコア、終わり |
| 知らないこと | モード、れんぞく、手数、数の残り、乱数、面 | マスの上の規則（必ず `Dopa.board` を呼ぶ） |
| 使う人 | `Dopa.engine`、`Dopa.sim`、`tools/boards.mjs`、画面（引いているあいだの見せ方だけ） | 画面、`Dopa.sim` |

`Dopa.config` の分け方（中身は企画書の表と1対1。名前だけをここで決める）：

| 名前 | 中身 | いつ |
| --- | --- | --- |
| `version`、`storage.key` | 版、保存のキー | 【M1】 |
| `colors` | `[{ key, label, mark }]`。`key` は `'red'`・`'blue'`・`'yellow'`・`'green'` の順、`mark` は ●▲★◆ | 【M1】 |
| `shapes` | 使ってよいブロックの大きさ `[[w, h], …]` | 【M1】 |
| `boardGen` | 盤の条件（2.5節）。道具とテストだけが読む：`{ exitLen: [2, 3], count: { normal: 200, dopa: 100 }, maxTinyShare: 0.4, normal: { minOpen: 2 }, dopa: { minBlocks: 12, minOpen: 4, orderRuns: 20, orderSeed: 1, manyOpen: 3, minManyShare: 0.8 } }`。`exitLen` は出口の幅の最小と最大、`count` は入れる盤の数、`maxTinyShare` は 1×1 のブロックの割合の上限（D-025）、`minOpen` は始めに出せるブロックの数の下限、`minBlocks` はブロックの数の下限、`orderRuns`・`orderSeed` はでたらめな順に出す回数とシード、`manyOpen`・`minManyShare` は「出せるブロックが3個以上ある場面が8割以上」の3個と8割 | 【M1】（`count` は M2 から効く） |
| `items` | `[{ key, label, labelKana, stuckMoves, size, dirs }]`。`stuckMoves`（3。M2）は、持ち手数が0で止まったとき（`stuck`）に使うと増える持ち手数（D-032(1)）。`key` は `'hammer'`・`'bomb'`・`'rocket'`。`labelKana` はドパモードで見せる名前。`size` はバクダンだけ（`3`。`size` × `size` マス）、`dirs` はロケットだけ（`['row', 'col']`。ボタンを押すたびに変わる順） | 【M1】（ハンマーとバクダン。`stuckMoves` は M2） |
| `rules` | `bigEvery`（5。れんぞくがこの倍数で祝う）、`maxItems`（3）、`undoDepth`（1）、`lowMoves`（3。残りの手数がこの数以下なら、画面が「少ない」印を付けた。【6回め】からは画面は `view.moves.level` を読み、`level` はこの数を使わない。ブロックが残っていて残り3手以下なら、余裕はいつも2以下なので、`level` は2になる） | 【M1】は `bigEvery` だけ |
| `judge` | `{ deep: 3, boards: 300 }`。`deep` は、余裕（残りの手数 − 残りのブロック）がこれより大きいあいだは下ごしらえを数えない、の境目。`boards` は、1回の判定で調べる盤の数の上限（3.3節） | 【6回め】 |
| `warn` | `{ spare: [5, 2] }`。手数の警告の余裕の境目（弱い・強い）。この数以下で `level` が1・2になる（6節「手数の警告」。D-050） | 【6回め】 |
| `runs` | `{ normal: { label, stages: [{ w, h, colors, setups: [lo, hi] }], movesRate, startItems: ['hammer'] }, dopa: { label, stages: [{ w, h, colors, setups: [0, 0] }], infiniteItems: true } }`。`stages` は面の順、`colors` は色の数、`setups` は下ごしらえの最少の数の幅（両端を含む）。`movesRate` は、**面の始めの手数 ＝ その盤の `par` × これ（切り上げ。先に小数の誤差を丸める）** | M2（`label`・`infiniteItems` と、盤を作るときの `stages` は M1 から） |
| `rating` | `{ grades: [{ key, label, multiplier, normal, dopa }], itemFor: 'best' }`。企画書5節「評価」の表と同じ順で、**上から見て、はじめに当てはまるもの**。`key` は `'best'`・`'great'`・`'close'`・`'good'`・`'plain'`、`label` は「さいこー！」など（どちらのモードも同じ言葉）、`multiplier` はかけらの倍率。`normal`・`dopa` は条件で、`{ min }`（割合の下限。整数の%。通常は2つの割合の平均、ドパモードは連発の割合）、`{ maxLeft }`（残りの手数がこれ以下。Q-19 が「する」なら `orStuck: true` を付け、その面で1度でも手数が0で止まっていれば当てはまる）、`{}`（いつでも）、`null`（そのモードでは出ない）。`normal` の `best` だけ `noItem: true`（その面でアイテムを使っていない）も付く。`itemFor` は、通常でアイテムがもらえる評価 | M2 の直し |
| `score` | `{ perOut: 10, perMove: 200 }`。連発の点（1個につき 10 × 連発の数）と、残った手数1つの点 | M2 の直し |
| `models` | `[{ key, label, need, unlock }]`。作る順。`unlock` は、完成すると通常の始めのアイテムがどう変わるか：`{ choice: 'bomb' }`（選べるものが増える）／`{ count: 2 }`（選べる数がこうなる）／`null` | M2 |
| `hint` | `idleMs`（ドパモードで誘うまでの時間） | 【M1】 |

### 2.5 盤のデータ（`src/engine/boards.js`）【M1】

【M5】面ごとの盤の割り当てと、かべの項目は11.2節。

```js
Dopa.boards = {
  normal: [
    {
      id: 'n004',                  // 通常は n、ドパモードは d ＋3桁。1度使った id を別の盤に使い回さない（いまの規則の盤は n004〜・d006〜）
      w: 5, h: 6,                  // 横と縦のマス
      setups: 1,                   // 下ごしらえ（出さずに置き直す手）の最少の数。ドパモードの盤は 0
      par: 3,                      // 最短手数 ＝ ブロックの数 ＋ setups。ドパモードの盤は null（手数を数えない）
      exits: [['red', 'top', 1, 2], ['blue', 'left', 0, 3], ['yellow', 'bottom', 2, 3]],   // [色, 辺, 始まり, 幅]
      blocks: [['red', 0, 0, 2, 1], ['blue', 2, 0, 1, 2]],                                // [色, x, y, w, h]
    },
  ],
  dopa: [ /* 同じ形 */ ],
};
```

- **座標**：左上のマスが `(0, 0)`、右へ `x`、下へ `y`。ブロックの位置は左上のマス、`w` は横、`h` は縦のマス数
- **出口**：辺は `'top'`・`'right'`・`'bottom'`・`'left'`。上下の辺の「始まり」は `x`、左右の辺は `y`。「幅」は辺に沿ったマス数（`config.boardGen.exitLen`。2〜3）。同じ色の出口は1つだけ。同じ辺の出口どうしは重ならない
- 盤の色の数は `exits.length`。出口のある色のブロックが必ず1つ以上あり、出口のない色のブロックはない
- 種別は、入っている配列（`normal`／`dopa`）で決まる。どの面に出せるかは `w`・`h`・色の数・`setups` から `config.runs` で選ぶ（盤のほうに面の番号を書かない）
- 手で書き換えない。`tools/boards.mjs` が書き出す
- **ファイルの中の書き方**（M2）：300面をそのまま並べると約120KBになるので、`boards.js` の中では盤1つを1行の短い文字列で持ち、読み込むときに上の形へ広げて `Dopa.boards` に入れる。読む側から見える形は変わらない。文字列の書き方は `boards.js` の先頭のコメントに書く（dev-engine が決める）。`dist/index.html` で盤が占める分は45KBまで
- 盤の数は `config.boardGen.count`。試作の6面（`n004`〜`n006`・`d006`〜`d008`）は、id も中身もそのまま残して数に入れる（見本と自己テストが名前で使う）

盤の条件（企画書3・4節、D-023。数は `config.boardGen`）。`node tools/boards.mjs --check` と `tests/engine/boards.test.js` が、入っている全部の盤で確かめる：

| 条件 | 通常 | ドパモード |
| --- | --- | --- |
| 形が正しい（重ならない、はみ出さない、大きさが `config.shapes` にある、出口の決まり、どのブロックも同じ色の出口に収まる大きさ） | ○ | ○ |
| 解ける。`setups` が、本当に下ごしらえの最少の数。`par` が決まりどおり | ○ | ○（`setups` は 0） |
| 始めに出せるブロックの数 | 2個以上 | 4個以上 |
| ブロックの数 | — | 12個以上 |
| 1×1 のブロックの割合 | 4割以下 | 4割以下 |
| でたらめな順に出して20回。出せるブロックが3個以上ある場面が8割以上（9.5節の `randomOrders`） | — | ○ |

- **出せるブロック**とは、`reach` に `exit: true` のマスが1つでもあるもの
- **いま出せるブロックを出して損をすることはない**（消えると場所が空くだけ）。だから、下ごしらえの最少の数は「出せるものを全部出す → 置き直し1手ずつの幅優先」で正確に出る。下ごしらえが0の盤は、どの順に出しても（タップだけでも）消し切れる
- ドパモードで**引いて置き直した**あとは、タップでは何も出ない形になることがある（引けば戻せるし、アイテムもある）。M1 では止めない

## 3. エンジンの入口

### 3.1 規則の層 `Dopa.board`【M1】

盤（`board`）は素の値で、引数の盤を**書き換えない**。

```js
board = {
  w, h,
  exits:  [{ color, side, at, len }],
  blocks: [{ id, color, x, y, w, h }]   // id は 0 からの整数。面の途中で変わらない。消えたブロックは配列からなくなる
}
```

`engine.view(state).board`（7節）はこの形に飾り（`mark` など）を足したもので、そのまま渡してよい。

| 関数 | 返すもの |
| --- | --- |
| `fromData(data, { flip, colors })` | 2.5節のデータ → `board`。`flip` は左右の反転、`colors` は色の入れ替え（`{ red: 'blue', … }`）。省いたらそのまま |
| `problems(data)` | 2.5節の「形が正しい」に反するところの文字列の配列（なければ空） |
| `reach(board, id)` | 動かせる行き先の全部：`[{ x, y, steps, exit }]`。いまのマス（`steps: 0`）も入る。`exit` は、**そのマスが出口の前か**（下の表）。`steps` の少ない順 |
| `path(board, id, to, from)` | `from`（省くといまのマス）から `to` までの最短の道順 `[{ x, y }, …]`（両端を含む）。行けなければ `null` |
| `exitFrom(board, id, at)` | `at`（省くといまのマス）が出口の前なら `{ side, out: { x, y } }`（`side` は出口の辺、`out` は盤の外に出切ったときの位置）。ほかは `null` |
| `move(board, id, to)` | 引いたとき。`to` が出口の前なら、そのブロックが出る（いまのマスのままでも出せる）。ほかは `to` に置く。`{ board, steps, out }`（`out` は出たら `true`、置いたら `false`）か `{ error }` |
| `tap(board, id)` | タップしたとき。**押したブロック1個だけ**を見る。出口の前まで道があれば走って出る：`{ board, steps, out: true }`。なければ `{ blocked: true, blockers: [id…] }`（盤は変わらない）。または `{ error }` |
| `area(board, item, { x, y, dir })` | そのアイテムをそのマスに使ったときに当たる範囲 `{ x, y, w, h }`（盤の外にはみ出す分は切る）。画面のねらいの四角に使う。知らないアイテムや盤の外のマスなら `null` |
| `targets(board, item, { x, y, dir })` | `area` に1マスでもかかる、壊れるブロックの `[id…]`（画面が、使う前に光らせるのにも使う） |
| `useItem(board, item, { x, y, dir })` | アイテムを使う。壊すだけで、**ほかのブロックは出ない・動かない**。`{ board, steps }`、壊れるものがなければ `{ error: 'noTarget' }` |

- `steps` は、起きた順に並んだイベント。`move` で置いた：`blockMoved`。`move`・`tap` で出た：`blockMoved` → `blockOut`（必ず1個）。`useItem`：`blockBroken` が壊した数だけ。中身は6節（`blockOut` の `n`・`big` は、規則の層では付けない。進行の層が足す）
- 1つの操作で盤から変わるのは、引いた・押したブロック1個か、アイテムで壊したブロックだけ
- 知らない `id`・動けない行き先などは、例外を投げずに `{ error }`（文字列。5節の `reason` と同じ語）を返す

規則の細かい読み方（同じ盤なら必ず同じ順になるように、並べ方も決める）：

| こと | 決まり |
| --- | --- |
| 出口の前 | ブロックが、同じ色の出口のある辺に着いていて、幅（左右の辺の出口なら高さ）が出口の範囲に全部収まっているマス。離れたところは、道が空いていても出口の前ではない |
| 道をふさぐもの | 同じ色も含む、ほかの全部のブロック |
| 道順 | 1マスずつの幅優先。同じ長さなら、上 → 右 → 下 → 左の順に先に見つけたもの |
| タップの行き先 | `reach` のうち、`exit` が `true` で `steps` がいちばん少ないマス。同じなら先に見つけたもの。始めから出口の前にいれば、その場で出る |
| じゃまなブロック（`blockers`） | 押したブロックに道がないときに返す。「ほかのブロックを通り抜けられるとしたとき、出口の前まで行く道」のうち、次の順でいちばんよい1本を選び、その道で重なるブロックを返す：重なるブロックの数が少ない → 短い → 上右下左の順。正しい盤（2.5節の形の条件を満たす盤）なら必ず1つ以上あり、それを全部取り除いて押し直すと出る。出口に収まらないブロックのように道が考えられない盤では、空の配列を返す（例外にしない） |
| ハンマー | そのマスのブロック1個 |
| バクダン | そのマスを中心に 3×3 マスに、1マスでもかかるブロック |
| ロケット（M2） | `dir: 'row'` は、選んだマスのある横1列、`'col'` は縦1列に、1マスでもかかるブロック。`area` は盤の端から端まで（`row` なら `{ x: 0, y, w: 盤の w, h: 1 }`）。`dir` がどちらでもなければ、`area` は `null`、`useItem` は `{ error: 'noTarget' }` |
| 何もないマスへのアイテム | 壊れるブロックが1つでもあれば使える（バクダン・ロケット）。1つもなければ使ったことにしない |

### 3.2 進行の層 `Dopa.engine`【M1】

```js
Dopa.engine.create(options) -> state
Dopa.engine.apply(state, action) -> { state, events }
Dopa.engine.view(state) -> view        // 画面が読むための、平らにした形
Dopa.engine.actions(state) -> [action] // いま出せる操作（UI はこれでボタンを出す）
```

- `apply` は渡された `state` を**書き換えない**。新しい `state` を返す
- 出せない操作を渡したら `{ state, events: [{ type: 'rejected', reason }] }` を返す（例外は投げない）
- 返ってきた `state` は、その操作が**全部終わったあと**の形（クリア不能の判定も済んでいる）。画面はイベントを見せるだけで、演出の途中でも次の操作を `apply` に渡してよい（企画書 V2・9節「すぐ次のブロックをつかめる」）

#### create の options

| 名前 | 中身 | いつ |
| --- | --- | --- |
| `seed` | 整数か文字列。UI は起動時に作る（`?seed=` があればそれ） | 【M1】 |
| `mode` | `'normal'` / `'dopa'` | 【M1】 |
| `startItems` | 通常の始めに持つアイテム `['bomb', …]`（8節の `startItems` から選んだもの。2つ選べるときは `['bomb', 'bomb']` のように同じものでもよい）。**ちょうど `count` 個**でなければ（足りない・多い・選べないものが混ざる）、全部を捨てて決まりの始めのアイテム（ハンマー1つ）になる。省いてもハンマー1つで、2つ選べるようになっても増えない。だから、画面は通常を始めるたびに、ちょうど `count` 個を必ず渡す（8節「画面とのつなぎ」） | M2 |
| `progress` | 8節の `progress`。`startItems` が選んでよいものかを確かめるのに使う（違えば決まりの始めのアイテムにする）。省くと、模型が1つもできていないとみなす | M2 |
| `from` | **見本と確認のためだけ**：`{ stage, movesLeft, items, boards }`。その面・その残りから始める。`movesLeft` は1以上の整数で、**始めの面の、残りの手数だけ**を決める（`view.moves.start` は決まりの数のまま。次の面からは決まりの数。省くと決まりの数）。`boards` は面の順の盤の id（`[null, null, 'n006']`。`null` と足りない分は、ふつうに選ぶ）で、名前を書いた盤は反転も色の入れ替えもせず、データのまま出す（乱数を引く回数は変えない）。名前を書いた盤は、ほかの面の候補から外す（同じ回に2度出ない）。知らない id と、ほかのモードの盤の id は**例外**を投げる（見本の書きまちがいに気づくため。`create` が例外を投げるのは、ここだけ）。`items` は `{ hammer: 99 }` のように数を直に決める（`maxItems` を見ない。結果の画面の見本を、ブロックを全部壊して作るため） | 【M1】は `stage` と `items`。`movesLeft`・`boards` は M2 |

乱数を引く順（`create` の分を変えると見本が全部変わる）：`create` で1面ずつ、盤 → 左右の反転 → 色の入れ替え（`config.colors` の4色を並べ替えて、もとの4色に当てる。3色の盤にも緑が出る）。そのあとは、評価でアイテムがもらえるときに、種類を1回だけ引く（3つとも同じ確率）。ほかでは引かない（評価に運はない）。同じ回に同じ盤は2度出さない。面に出せる盤は、`w`・`h`・色の数が同じで、`setups` が幅に入るもの（通常の4面と7面は同じ50面から選ぶ）。

#### 引いているあいだに画面が呼ぶもの【M1】

1. 指がブロックに触れたら `Dopa.board.reach(view.board, id)` を1回呼ぶ。引いているあいだは盤が変わらないので、呼び直さない
2. 指に近い行き先を、`reach` が返したマスの中からだけ選び、前に見せたマスからの道順を `Dopa.board.path(board, id, to, from)` で取って動かす（どのマスを「指に近い」とするかは手ざわりなので画面が決めてよい。規則ではない）
3. いま見せているマスの `exit` が `true` なら、出口を光らせる
4. 見せているマスが出口の前で、指がそこからさらに**外へ**（`exitFrom` の `side` の向きへ）押したら、**指を離すのを待たずに** `{ type: 'move', id, to }` を渡す（D-021）。`to` は見せているマス。始めのマスのままでもよい。どれだけ押したら「外へ押した」とするかは手ざわりなので、画面が決める（`ui.dragFeel`）
5. 出たら、その指の引きはそこで終わり。指が画面に付いたままでも、離したことにも、次のブロックをつかんだことにもしない。次のブロックは、押し直すか、別の指ですぐつかめる
6. 指を離したら、見せているマスで `{ type: 'move', id, to }` を渡す（出口の前なら出る。ほかは置くだけ）。始めのマスなら、出口の前でも何も渡さない（0手。始めのマスから出すのは、4の「外へ押す」だけ）

返る `blockMoved` の `path` は、始めのマスからの最短の道順。引いたときは画面がもう動かし終えているので、使わなくてよい。

#### れんぞく【M1】

進行の層が数える（規則の層は知らない。画面は数え直さない）。

| 起きたこと | れんぞく（`view.streak.now`） |
| --- | --- |
| `move`・`tap` でブロックが1個出た | 1増える。`blockOut` の `n` は増えたあとの数、`big` は `n` が `config.rules.bigEvery` の倍数か |
| `move` で置いた（出なかった） | 0に戻る。戻る前が2以上なら、`blockMoved` のあとに `streakBroken` を出す |
| アイテム、`tapBlocked`、`rejected`、`next` | 変わらない（面をまたいで続く） |

`view.streak.best` は、この回でいちばん大きかった数。`create` で両方とも0から始まる。

#### 連発・評価・スコア（M2 の直し。企画書5節）

**連発**は、**その面の中だけ**で続けて出した数（`view.combo`）。`now` は、1個出すと1増え、`move` で置くと0に戻る。`best` はその面の最高、`outs` はその面で出した数（アイテムで壊した分は入らない）。れんぞくと同じ動きで、面が変わるたびに3つとも0から始まるところだけがちがう。

面を消し切ると、その場で評価とスコアが決まり、`view.clear` と `stageRated` に入る：

| 名前 | 中身 |
| --- | --- |
| `comboShare` | 連発の割合 ＝ `combo.best` ÷ `combo.outs`（0〜1。1個も出していなければ0） |
| `movesShare` | 手数の割合 ＝ 残った手数 ÷（`moves.start` − 最短手数）。0〜1に収める。2つが同じなら1。ドパモードは `null` |
| `grade` | `config.rating.grades` を上から見て決める。境目がずれないように、くらべる前に丸める（ちょうど80%は「80%以上」） |
| `points` | `{ combo, moves }`。連発の点（`blockOut` の `points` の合計）と、残った手数の点（ドパモードは0） |
| `score` | 面のスコア ＝ `points` の合計 |
| `item` | もらったアイテムの `key`。通常で `itemFor` の評価のときだけ。合わせて `maxItems` 個持っていれば `null`（種類も引かない） |
| `multiplier`・`gained` | かけらの倍率と、掛けたあとのかけら |

- アイテムを使った面でも、手数の割合と点は、いまの残りの数でそのまま計算する（`stuck` の3手で増えた分も入る）。上限は1
- 「アイテムを使った」は、その面で `item` が通ったか。ドパモードの評価には関係しない

#### 面を選んでやり直す `Dopa.engine.replay`（企画書6節。D-043）

【M5】T-505 で消す。一覧から面を選ぶ形に替わる（11節）。

```js
Dopa.engine.replay(state, stage) -> { state, events }
```

- 使えるのは、ドパモードの `result` で、`stage` が着いた面（`1`〜`view.result.stage`）のとき。ほかは断る（`rejected`、`reason: 'phase'`）。`apply` の操作ではなく、`actions` にも出ない
- 返る `state` は、同じ盤（id・反転・色）でその面の始め。イベントは `stageStarted`（`moves: null`）
- `stage` より前の面の評価とスコアは残り、その面からあとは消える。れんぞく（いまも最高も）・`moves.used`・`shards` は0から（前の面のかけらを2度足さない）
- 何回でもできる。やり直した回を途中で「おわる」と、それより先の面は、着いていない面に戻る

### 3.3 クリア不能の判定 `Dopa.judge`【6回め】

企画書6節「クリア不能」、D-047・D-048。**通常だけ**。ドパモードは手数を数えないので呼ばない。

```js
Dopa.judge.canClear(board, movesLeft, items) -> true | false | null
Dopa.judge.helps(board, items) -> [key…]     // 手数が0で止まったとき、使えばまだ届くかもしれないアイテム（config.items の順）
Dopa.judge.need(board) -> 整数               // いまの盤を手数だけ（アイテムなし）で消し切るのに、確かに要る手数
```

- `items` は `{ hammer, bomb, rocket }`（残りの数）。純粋な関数で、同じ引数なら同じ答え。乱数・時刻を使わない（打ち切りは回数で決める）
- **`false` は「規則のどんな指し方でも、もう消し切れない」と確かに言えるときだけ**。`true` は届くと分かった、`null` は分からない（打ち切った・下限だけでは決まらない）。エンジンは `false` のときだけ終わりにし、`true` と `null` は同じに扱う
- **アイテムがあって手数が1以上のときは、届くと分かる場面でも `true` を探さず `null` を返す**（`false` でないことだけを確かめる）。`null` を「届かないかもしれない」と読まない
- 「もどす」は数えない（取り消せるかどうかは、下の `over` で別に見る）

決め方（下限で言う。**どの行も「少なくともこれだけは要る」を超えたときだけ `false`**）：

| いま | `false` にするとき |
| --- | --- |
| アイテムなし | 残りのブロック n が残りの手数 M より多い。または、下ごしらえ（2.5節の数え方）が M − n 手以内では消し切れないと数え切れた |
| アイテムあり、M が1以上 | 上の「アイテムなし」で届かず、さらに：**ハンマー1つだけ**なら、どの1個を始めからなかったことにしても、（n − 1）＋下ごしらえ が M ＋ 3 を超える。**ほか**は、n −（それぞれのアイテムが、いまの盤で1回に当てられる最大の数の合計）が M ＋ 3 ×（アイテムの数）を超える |
| アイテムあり、M が0 | どのアイテムを、どこに使っても、壊したあとの盤・3手・残りのアイテムで、この表が `false` になる |

- 正しさの理由（テストの読みどころ）：ブロックが減って、できなくなることはない（企画書4節）。だから、ハンマーで壊すブロックは「始めからない」としたときがいちばん楽。バクダンとロケットは、動かしてから当てると、その1手が出す1手と同じだけかかるので、いま当たる数より得をすることはない
- 余裕 M − n が `config.judge.deep` より大きいときは調べずに `null`。1回の判定で調べる盤は、アイテムの分も合わせて `config.judge.boards` まで。超えたら `null`
- `need` は、下ごしらえの最少の数が分かれば「ブロックの数 ＋ その数」、`config.judge.boards` で打ち切ったら、確かに言える下限（本当の数より多くは言わない）。盤の数の上限は、下ごしらえを1つ増やして確かめるたびに数え直す。`over` のとき、残りの手数より必ず多い
- 下ごしらえを数えるところは `tools/boards.mjs` の `findSetups` と同じ考え方（出せるものを全部出す → 置き直し1手ずつの幅優先）。答えは `findSetups` と必ず同じになる（テストで確かめる）。ただし遊んでいる端末で動くので、行ける範囲をビットで持つなど、速く小さく書く（下調べでは、`Dopa.board.reach` を使う形の約5倍速く、縮めて約5KB）。盤の形を見分ける名前は、縮めた数（ハッシュ）にしない（ぶつかると、まちがって終わらせる）

いつ呼ぶか：通常の `move` と `item` のあと、手数を決めて、消し切っていないと分かったところで1回だけ。`undo`・`next`・`create` のあとと、`view` の中では呼ばない（例外は、`stuck` のときの `helps` と、`over` のときの `need` だけ）。

`false` なら、局面は `over`（4節）になる。`stuck` より先に見る。

## 4. 局面（phase）

| phase | 画面 | 出せる操作 | いつ |
| --- | --- | --- | --- |
| `play` | `play` | `move`、`tap`（ドパモードだけ）、`item`、`undo`（通常だけ）、`giveUp`（両方のモード） | 【M1】は `move`・`tap`・`item` |
| `stuck` | `play` | 通常だけ。持ち手数が0で、ブロックが残っていて、**まだ届くかもしれない**：`item`（あれば）、`undo`（使えれば）、`giveUp` | M2（「まだ届くかもしれない」は【6回め】） |
| `over` | `play`（「ここまで！」の札。9節） | 通常だけ。もう消し切れないと確かに言えた（3.3節。手数は残っていることも、0のこともある）：`undo`（使えれば）、`giveUp` | 【6回め】 |
| `clear` | `clear`（プレイ画面の上に重ねて出す。9節） | `next` | 【M1】 |
| `result` | `result` | なし（次の回は `create`） | 【M1】 |

回の外の画面：`title`（回がない。続きがあれば保存の `run` から）と `album`（`Dopa.progress` を見せるだけ）には、phase がない。

進み方：

```
create → play ─（消し切った）→ clear ─ next → play（次の面）… 最後の面のあと → result（cleared: true）
          │
          ├（通常：もう消し切れない）→ over
          │     ├ undo → play（アイテムで over になったときは、使う前の play か stuck）
          │     └ giveUp → result（cleared: false）
          ├（通常：持ち手数0・残りあり・まだ届くかもしれない）→ stuck
          │     ├ undo → play
          │     ├ item → play（手数が3つ増える）／clear（消し切った）／over（外して、もう届かない）
          │     └ giveUp → result（cleared: false）
          └（両方のモード：giveUp）→ result（cleared: false）
```

持ち手数が0になるのは `move` のあとだけで、その1手は必ず取り消せる。だから、持ち手数が0になったら `stuck` か `over` で止まる。`stuck`・`over` のどちらからも、エンジンが勝手に `result` へ進めることはない（終わるのは `giveUp` だけ。`over` から結果へ進めるのは画面の仕事）。アイテムを持っていないのに手数が0になったら、いつも `over`（【6回め】。前は `stuck`）。

`over` の決まり【6回め】：

- `move` で `over` になったときは、必ず `undo` が使える。前の場面は「もう消し切れない」と言われていない場面なので、「直前の1手をもどせば届くときだけ」（D-048）は `view.canUndo` で足りる
- `item` で `over` になったときも、`undo` が使える（D-053）。使う前の局面（`play` か `stuck`）に戻り、アイテムも返る。使う前にもどせた1手があれば、続けてそれももどせる。`over` にならなかった `item` は取り消せない。`item` で `over` になって `view.canUndo` が `false` なのは、前の版で保存した回だけ（そのときは `giveUp` だけ）
- `move` で `over` になったあとの `undo` は、いつもの取り消しと同じに `play` へ戻る。次の1手でまた `over` になれば、また1手もどせる
- 「ギリギリ！」の条件（手数が0で止まってからアイテムで助かった）は `stuck` を通ったときだけで、`over` から戻した面には関係しない

`stuck` で `item` を使うと、壊したあと、持ち手数が `config.items` の `stuckMoves`（3）だけ増えて `play` に戻る（D-032(1)）。イベントは `itemUsed` → `blockBroken`… → `movesChanged`（`reason: 'item'`、`delta: 3`）。それで消し切ったときも3手増やし、そのあと `stageCleared` へ進む（増えた分は、その面の評価とスコアに入る）。`'noTarget'` のときは、アイテムも手数も変わらない。`play` で使ったアイテムでは増えない。

**手数は面ごと**（D-039）。`next` で次の面に入ると、残りは捨てて、その面の決まりの手数から始まる（`stageStarted` の `moves`。`movesChanged` は出さない）。減るだけで、増えるのは `stuck` のアイテムだけ。

1つの操作の中で決める順：盤の規則（動かす・出す・壊す）→ れんぞくと連発 → 手数を1引く（`move` だけ。`item` は引かない）→ `stuck` で使ったアイテムなら、3手増やす → 消し切ったか（消し切ったら、評価とスコア）→ もう消し切れなければ `over` → 手数が0なら `stuck`。消し切ったのが最後の1手なら `clear`（失敗にしない）。イベントもこの順（例は6節）。

## 5. 操作（action）

```js
{ type: 'move', id, to: { x, y } }               // 【M1】引いて、出した（to が出口の前）か、置いた
{ type: 'tap', id }                               // 【M1】ドパモードのタップ。押したブロック1個だけが走って出る
{ type: 'item', item: 'bomb', x, y }              // 【M1】ハンマー・バクダン。x, y は選んだマス
{ type: 'item', item: 'rocket', x, y, dir }       // M2。dir は 'row' ／ 'col'
{ type: 'undo' }                                  // M2。通常だけ。直前の1手（move）か、over になった item を、手数ごと戻す（D-053）
{ type: 'giveUp' }                                // M2。両方のモードの「おわる」（2回押しの確かめは画面の仕事）
{ type: 'next' }                                  // 【M1】clear を閉じて次へ
```

- `actions(state)` は、マスとブロックを選ぶ前の形で返す：`[{ type: 'move' }, { type: 'item', item: 'hammer' }, …]`。残りが0のアイテムは入れない。どのブロックが動かせるかは `Dopa.board.reach` で見る
- アイテムを「持っている」こと（どれを、ロケットならどの向きで）は**画面の状態**で、エンジンは知らない。持っているあいだ、盤に触れたらアイテムを使う（引けない）。通常は使ったら手を離し、ドパモードは持ったまま（ロケットの向きも）にする
- アイテムのボタン：押すと持つ。ハンマーとバクダンは、もう一度押すと手を離す。ロケット（M2）は、押すたびに 横（`'row'`）→ 縦（`'col'`）→ 手を離す。ほかのアイテムのボタンを押すと、そちらに持ち替える（ロケットはいつも横から）
- 通常でブロックをタップだけしたとき（動かさずに離した）は、画面が小さく揺らすだけで、`apply` を呼ばない

`rejected` の `reason`：

| reason | いつ |
| --- | --- |
| `'phase'` | いまの局面・モードでは出せない操作 |
| `'unknownBlock'` | その `id` のブロックがない |
| `'samePlace'` | `to` がいまのマスで、出口の前でもない（0手） |
| `'unreachable'` | そこへは行けない |
| `'noItem'` | そのアイテムを持っていない、知らないアイテム |
| `'noTarget'` | 壊れるブロックがない（アイテムは減らない） |
| `'noUndo'` | 戻せる手がない |

取り消し（M2）：`undo` は、直前の `move` の前の盤・手数・つかった手数・かけら・れんぞく・連発・スコアに戻す（途切れたれんぞくも、もとの数に戻る）。乱数は `move` でも `item` でも消し切ったときしか引かれず、面が終わったら取り消せないので、戻さなくてよい。手数が0になった最後の1手も戻せる（`stuck`・`over` から `play` に戻る）。イベントは、いつも `undone` → `movesChanged`（`reason: 'undo'`。`move` を戻したら `delta: 1`）。`move` を戻したあと、`over` にならなかった `item` のあと、面が終わったあとは、次の `move` まで使えない。ドパモードにはない。

`item` で `over` になったとき（D-053）は、その `item` を戻す。上のものに加えて、アイテムの数・使った印（`usedItem`）・助かった印（`saved`）・局面・取り消しの控えも、使う前に戻る。`delta` は、`play` で使ったのなら `0`、`stuck` で使ったのなら `-3`（増えた3手を返す）。`stuck` に戻っても、`stuck` のイベントは出さない（画面は `view.phase` で札を出し直す）。

## 6. イベント（events）

配列の順に見せれば、起きた順になる。画面は規則をやり直さない。

| type | 主な中身 | いつ |
| --- | --- | --- |
| `stageStarted` | `stage`、`stages`、`moves`（面の始めの手数。ドパモードは `null`）。`next` で次の面に入ったとき | 【M1】（`moves` は M2 の直し） |
| `blockMoved` | `id`（引いた・押したブロック）、`path`（始めのマスから止まるマスまで。もう出口の前にいたら、いまのマス1つだけ）、`by`：`'drag'` ／ `'tap'` | 【M1】 |
| `itemUsed` | `item`、`x`、`y`、`dir`、`left`（使ったあとの残り。無限なら `null`） | 【M1】 |
| `blockBroken` | `id`、`color`、`x`、`y`、`w`、`h`、`last`（面の最後の1個なら `true`）。壊した1個につき1つ。`id` の小さい順 | 【M1】 |
| `blockOut` | 出口から出た。1つの操作で多くても1つ（下の表） | 【M1】 |
| `streakBroken` | `count`（途切れる前のれんぞくの数。2以上）。出さずに置いたときだけ | 【M1】 |
| `tapBlocked` | `id`（押したブロック）、`blockers`（3.1節）。道がなくて出なかった（`state` は変わらない） | 【M1】 |
| `movesChanged` | `left`、`delta`、`reason`：`'move'` ／ `'item'`（`stuck` で使ったアイテムの3手） ／ `'undo'`（`move` を戻したら `+1`。`over` になったアイテムを戻したら、`play` からは `0`、`stuck` からは `-3`。D-053）。ドパモードでは出さない | M2 |
| `undone` | — （このあとに必ず `movesChanged(undo)` が続く） | M2 |
| `stageCleared` | `stage`、`bestStreak`（この回のれんぞくの最高）、`shards`（倍率を掛ける前のかけら） | 【M1】（`shards` は M2） |
| `stageRated` | `view.clear`（7節）と同じ中身。`stageCleared` のすぐあとに必ず1つ | M2 の直し |
| `movesLow` | `left`、`blocksLeft`、`spare`（`left` − `blocksLeft`）、`level`（1か2。`view.moves.level` と同じ）。手数の警告（下の「手数の警告」）。**ブロックが出なかった `move` のあとだけ**（D-050）。1つの操作で多くても1つ。`movesChanged` のすぐあと | 【6回め】 |
| `hopeless` | `left`、`blocksLeft`、`items`（残っているアイテムの `key` の配列）、`canUndo`、`need`（アイテムなしで消し切るのに、確かに要る手数。`Dopa.judge.need`。必ず `left` より多い）。もう消し切れない（`over` になった） | 【6回め】 |
| `stuck` | `items`（残っているアイテムの `key` の配列。空のこともある）、`helps`（そのうち、使えばまだ届くかもしれないもの。`Dopa.judge.helps`。【6回め】）。取り消しは必ず使える | M2 |
| `runEnded` | `cleared`、`stage`、`shards`（回の合計。下の「かけらの数え方」）、`score`（回のスコア）、`reason`：`'allClear'` ／ `'noMoves'`（`stuck` で「おわる」を選んだ＝手数がなくなって終わった） ／ `'giveUp'`（`play` で「おわる」を選んだ） ／ `'hopeless'`（`over` から。【6回め】） | 【M1】は `'allClear'` だけ（`shards` は M2、`score` は M2 の直し） |
| `rejected` | `reason`（5節） | 【M1】 |

`blockOut` の中身【M1】：

| 名前 | 中身 |
| --- | --- |
| `id`、`color`、`x`、`y`、`w`、`h` | 出る直前のブロック（位置は出口の前のマス） |
| `side`、`out` | 出口の辺と、まっすぐ出切った位置 `{ x, y }` |
| `last` | 面の最後の1個なら `true` |
| `n` | 出たあとのれんぞくの数（音の高さと「○ れんぞく」に使う） |
| `big` | `n` が `config.rules.bigEvery` の倍数なら `true`（大きく祝う） |
| `combo`、`points` | 出たあとの連発の数（`view.combo.now`）と、この1個の点 ＝ `score.perOut` × `combo`（M2 の直し） |

例（れんぞくが4のとき）：

```
引いて出した      blockMoved(drag) → blockOut(n5, big)
タップで、面の最後の1個が出た  blockMoved(tap) → blockOut(n5, big, last) → stageCleared
引いて置き直した   blockMoved(drag) → streakBroken(4)
バクダンで2個壊した  itemUsed(bomb) → blockBroken → blockBroken（れんぞくは4のまま）
通常で、面の最後の1個を出した  blockMoved(drag) → blockOut(n5, big, last) → movesChanged(move, -1) → stageCleared → stageRated
通常で、最後の1手を置き直した  blockMoved(drag) → streakBroken(4) → movesChanged(move, -1) → stuck
止まったところでハンマーを使った  itemUsed(hammer) → blockBroken → movesChanged(item, +3)
置き直して、余裕が5になった     blockMoved(drag) → movesChanged(move, -1) → movesLow(spare 5, level 1)
次も置き直して、余裕が4になった   blockMoved(drag) → movesChanged(move, -1) → movesLow(spare 4, level 1)
そのあと1個出した（余裕は4のまま）  blockMoved(drag) → blockOut(n1) → movesChanged(move, -1)（警告は出ない）
置き直して、もう届かなくなった   blockMoved(drag) → movesChanged(move, -1) → hopeless
「ここまで！」から1手もどした    undone → movesChanged(undo, +1)
play でアイテムを使って「ここまで！」になり、もどした   undone → movesChanged(undo, 0)
stuck でアイテムを使って「ここまで！」になり、もどした  undone → movesChanged(undo, -3)（stuck に戻る。stuck は出ない）
```

手数の警告【6回め】（企画書6節、D-050。通常だけ。数は `config.warn`）：

- **余裕** ＝ 残りの手数 − 残りのブロック（`view.moves.spare`）。ブロックが出た手では変わらず、出さずに置いた手でだけ1減る。下ごしらえは数えない。最短で解くと、余裕は7より小さくならない（入っている盤200枚。倍率1.55）
- `view.moves.level`：`2`（強い）は、余裕が `spare[1]`（2）以下。`1`（弱い）は、余裕が3〜`spare[0]`（5）。ほかは `0`。局面が `play`・`stuck`・`over` のあいだは、どの操作のあとでも、いまの余裕で決まる（色のため）。`clear` と `result` では `0`（間に合ったことを責めない。D-044）
- `movesLow` を出すのは、**ブロックが出なかった `move`** のあとで、局面が `play` のまま、余裕が `spare[0]`（5）以下のとき。当てはまる手では毎回出す（境目をまたいだ手だけではない）
- 出さないとき：ブロックが出た手（残りの手数がいくつでも）、`stuck`・`over` になった手（札や知らせが言うので）、`item`、`undo`
- 判定が `false` になるのは余裕が `judge.deep`（3）以下のときだけで、余裕は1手に1つしか減らない。だから、**「ここまで！」の前に、必ず1度は知らせが出ている**（見本の `from.movesLeft` で始めたときと、アイテムで壊したときを除く）

かけらの数え方（M2。企画書7節。両方のモードで同じ）：消し切った面は、消したマスの数に評価の倍率を掛けて入る。途中で終わったとき（`'noMoves'`・`'giveUp'`・`'hopeless'`）の面は、それまでに消したマスの数が、等倍で入る。`runEnded.shards` と `view.result.shards` は、その両方を足した回の合計。

スコアの数え方（M2 の直し。両方のモードで同じ）：回のスコア ＝ 消し切った面の `score` の合計 ＋ 途中で終わった面の連発の点（手数の点は入らない）。

## 7. view（画面が読む形）

```js
{
  phase, version, mode, modeLabel,                                     // 【M1】
  stage, stages,                                                       // 【M1】何面め（1から）／全部で何面
  board: {                                                             // 【M1】Dopa.board にそのまま渡せる
    w, h,
    exits:  [{ color, mark, side, at, len }],
    blocks: [{ id, color, mark, x, y, w, h }]
  },
  blocksLeft,                                                          // 【M1】残りのブロックの数（企画書 U9）
  moves: { used, left, start },                                        // 【M1】used はこの回で使った数。left はこの面の残り、start はこの面の始めの決まりの数（M2 の直し）。数えないとき（ドパモード）は left も start も null。
                                                                       // 【6回め】spare（left − blocksLeft）・level（0〜2。6節「手数の警告」）・need（over のときだけ、アイテムなしで消し切るのに確かに要る手数。ほかは null）が付く。ドパモードは spare が null、level が 0、need が null
  canUndo,                                                             // M2（M1 は false）
  items: [{ key, label, left, infinite, usable, addMoves, helps }],    // 【6回め】helps：stuck のとき、使えばまだ届くかもしれないなら true（ほかの局面と、残りが0なら false）。usable の意味は変えない
                                                                       // 【M1】無限なら left は null。M2 で3種類とも入り（0個のものも）、addMoves（いま使うと増える持ち手数。stuck なら3、ほかは0）が付く
  streak: { now, best },                                               // 【M1】れんぞく（面をまたいで続く）。best はこの回の最高
  combo: { now, best, outs },                                          // M2 の直し。連発（この面の中だけ。3.2節）
  score: { stage, run },                                               // M2 の直し。stage はこの面の点（clear までは連発の点だけ）、run は回の合計（いまの面の途中の分は、まだ入れない）
  shards: { stage, run },                                              // M2（M1 は 0）。stage はいまの面で消した分（倍率の前）、run は回に入った分の合計
  clear: {                                                             // M2 の直し。中身の決め方は3.2節
    stage, bestStreak, grade, label, combo, outs, comboShare,          // combo はこの面の連発の最高（combo.best）、label は評価の言葉
    movesLeft, movesStart, movesShare,                                 // ドパモードは3つとも null
    points: { combo, moves }, score, item, shards, multiplier, gained  // gained ＝ shards × multiplier
  } | null,
  result: { cleared, reason, stage, stages, blocksLeft, bestStreak, movesUsed, shards, score, grades } | null   // 【M1】（reason・shards は M2。score と grades は M2 の直し。grades は消し切った面の順の評価の key）
}
```

- `modeLabel` と `items[].label` は、ドパモードではひらがなとカタカナだけの言葉を返す
- `clear` は phase が `clear` のときだけ、`result` は `result` のときだけ入る。ほかは `null`。`phase` が `clear`・`result` のあいだも `board` は入る（消し切ったら `blocks` は空）
- `shards.stage`・`combo`・`score.stage` は、`clear` と `result` でも、その面の数のまま残る（始めに戻るのは、次の面に入ったとき）。`clear` に入った時点で、`shards.run`・`score.run` にはこの面の分が、`items` にはもらったアイテムが、もう入っている（画面が、数え上げが終わるまで見せないのは演出）
- `state` の中身（`rng`、面ごとの盤の割り当て、取り消しのための控えなど）は画面が読まない

## 8. 保存

【M5】`format` は2になり、途中の回はモードごとに1つ、★が増える（11.5・11.6節）。

M2 で形（`Dopa.save`・`Dopa.progress`）を作った。画面とつなぐのは M3（下の「画面とのつなぎ」）。

```js
data = {
  format: 1,
  progress: { shards, records: { clears, bestStage, bestStreak, bestScore: { normal, dopa } } },   // かけらの合計と、記録（bestScore だけがモードごと。ほかは通常だけ）
  sound: true,
  startItems: ['bomb'],                                              // 【M3】タイトルで選んだ始めのアイテム。まだ選んでいなければ []（D-038）
  run: state | null                                                  // 途中の回（Dopa.engine の state をそのまま）
}

Dopa.save.empty() -> data
Dopa.save.serialize(data) -> string
Dopa.save.parse(string) -> { data, broken }                          // 例外を投げない

Dopa.progress.addRun(progress, state) -> { progress, gained, steps, beats }  // 結果に着いた回を1回だけ足す
Dopa.progress.view(progress) -> { shards, models: [{ key, label, need, have, done }], current, records }   // current は、いま作っている模型の key。全部できたら null
Dopa.progress.startItems(progress) -> { count, choices: [key…] }      // 通常の始めに選べるアイテム（count 個。同じものを2つでもよい）
```

- キーは `dopablock.v1`（`config.storage.key`）の1つだけ。全部を1つの文字列で書く
- 模型は、かけらの合計（`shards`）から毎回計算する（できた模型を別に保存しない。二重の正を作らない）
- `steps` は、模型の伸びを順に見せるための `[{ model, from, to, need, done }]`
- 途中で終わった回（`cleared: false`。ドパモードの「おわる」も）も、同じように `addRun` で足す。`bestScore` も、途中で終わった回を入れて最高を残す
- `beats` は、この回が前の記録を超えたもの（`'bestStage'`・`'bestStreak'`・`'bestScore'`。前が0のとき、つまりはじめての記録は入れない）。画面は「新記録」の印に使い、自分でくらべない（M2 の直し）
- phase が `result` になったら、画面はすぐ `addRun` した `progress` と `run: null` を**いっしょに1回で**書く（閉じて開き直しても、2度足されない）
- 途中の回は、`apply` のたびに書く。続きから始めたときも、もらえるアイテムは引き直されない（`rng` が `run` に入っている）
- `parse` は、読めなければ `empty()` と `broken: true` を返す。`run` だけが読めない・版（`state.v`）が違う・色の割り当てが4色の並べ替えでない（H-016）ときは、`run` だけを `null` にして `progress` を残す（`broken` は `false`）。記録や音だけが読めないときも、そこだけを始めの値（0、音あり）にする（`bestScore` のない前の形も同じ）
- `parse(null)`（まだ保存がない）は `empty()` と `broken: false`、空の文字列は `broken: true`
- 読み書きは UI 側（`src/ui/storage.js`）で必ず try/catch に包む。使えなくても遊べる（`CLAUDE.md`）
- `?seed=`・`?screen=`・`?preset=`・`?selftest` で開いたときは保存しない

- 【M3】`startItems` が読めない（配列でない・知らない `key`・`maxItems` より多い）ときや、ないときは `[]`。いま選べるものかは見ない（画面が、下の表のとおりにそろえる）

### 画面とのつなぎ【M3】

| こと | 決まり |
| --- | --- |
| 正 | 開いているあいだの正は、画面が持つ `data`（メモリの中）。`localStorage` は写し。**書けなくても `data` は進む**（そのページを閉じるまでは、模型も始めのアイテムもふつうに育つ） |
| 読む | 起動のとき1回だけ（`parse(store.read(key))`）。起動しただけでは書かない（読めなかった保存を、遊ぶ前に消さない） |
| 書く | 状態が変わった `apply` 1回につき1回、回を始めたとき、ドパモードの面のやり直し（`Dopa.engine.replay`）を始めたとき、結果に着いたとき、音の入切・始めのアイテムの選びを変えたとき。引いている途中（指が動くだけ）では書かない |
| 結果に着いた | `result` に変わったその場で `addRun` を1回だけ呼び、返った `{ progress, gained, steps }` を画面が覚えて、結果の画面はそれを描く。**描くたびに `addRun` を呼ばない** |
| 続きから | `data.run` があれば、`play`・`stuck`・`over`・`clear` のどの局面からでも、その `state` をそのままプレイ画面に渡す。`result` の回は書かないので、読んだ `run` が `result` なら捨てる（`parse` は通す。続きとして見せず、`addRun` もしない） |
| 続きがあるのに新しく始める | 先に、残っていた回を「おわる」で閉じて、かけらを足す（`phase` が `clear` なら `next` を1回 → まだ `result` でなければ `giveUp` → `addRun`）。それから新しい回を `create` する。消した分のかけらは、なくならない（企画書7節） |
| 始めのアイテム | `Dopa.progress.startItems` の `count` 個ちょうどを、いつも `create` に渡す（`progress` もいっしょに）。選んだものが足りなければ `choices` の先頭（ハンマー）で埋め、多ければ切る。`addRun` の前と後の `startItems` をくらべ、選べる種類が増えたら、増えたものを次の回の選びにする。個数が増えたら、いま選んでいるものをもう1つ足す（Q-18） |
| 差し替え口 | `Dopa.ui.store` の読み書き先を、自己テストが作りものに差し替えられるようにする（ふつう・読むと例外・書くと例外・ない、の4つ）。本物の `localStorage` には触らない |

別のタブで同じゲームを開いたときは守らない（あとで書いたほうが残る）。

画面だけが覚え、保存しないもの【M3】（`Dopa.ui.saved`。`data` の外にあり、ページを開き直すと消える）：

| 名前 | 中身 |
| --- | --- |
| `news` | 続きがあるのに新しく始めて閉じた回の、かけらでできた模型の `key` の配列。結果の画面を通らず、まだ見ていないもの。タイトルと図鑑が「できたよ！」と見せる。図鑑を開くか、タイトルで見せたあと次の回を始めると空になる（D-056） |
| `unsaved` | さいごの書き込みに失敗していれば `true`。かけらが1個以上あるとき、タイトルに「ここでは とじると きえるよ」を出す |

音の設定（`sound`）は、振動の入切も兼ねる【M4】。形は変えない（振動だけの設定は持たない。D-058）。

クリア不能と保存【6回め】：`over` もほかの局面と同じに書き、続きから開くと、同じ「ここまで！」の札（もどせるなら、もどすも）が出る。`state` に足す項目はなく、`STATE_VERSION` は4のまま（前の版の途中の回も読める）。ただし、アイテムで `over` になった回だけは、`run.history` の控えに `items`・`usedItem`・`saved`・`phase`・`history` も入る（D-053）。これらのない控えと、空の `history`（前の版）も読む。`over` でない回の控えにこれらがあるか、中身がおかしければ、`run` だけを捨てる。`parse` は、`over` の回を、通常・ブロックが残っている・消し切っていない面のときだけ通す（本当に不能かは計算し直さない）。前の版で書いた回は、もう不能でも `play`・`stuck` のまま開き、次の1手で判定される。

## 9. 画面の約束（tools/shot.mjs と e2e と品質ゲートが読む）

| 約束 | 中身 |
| --- | --- |
| `Dopa.ui.listScreens()` | 撮れる画面の名前の配列 |
| `Dopa.ui.listPresets()` | 見本の配列（`{ screen, preset }`）。`?screen=X&preset=名前` で開ける |
| `Dopa.ui.registerSelfTest(名前, fn, { screen })` | 自己テストの項目を足す登録口（`src/ui/testapi.js`。本番の1枚にも入る）。`fn(ctx)` は `true` / `false` / 文字列（不合格の理由）/ `{ ok, detail }` を返す。Promise でもよい。`screen` を付けるとその画面のときだけ動く |
| `Dopa.ui.runSelfTest()` | 登録された項目を走らせる（`src/ui/selftest*.js`。検査用の `dist/index.test.html` にだけ入り、本番の1枚には入らない）。全画面に共通の項目は `src/ui/selftest.js` |
| `<html data-ready="1">` | 起動が終わったら立てる。失敗したら `data-ready="error"` と `data-error` |
| `<html data-selftest="running" / "pass" / "fail">` | `?selftest` のとき。項目が0件でも `fail` |
| `<pre id="selftest-result">` | 自己テストの結果の JSON（`{ screen, viewport: { width, height }, passed, failed, results: [{ name, ok, detail }] }`） |
| `#app[data-screen="名前"]` | いま出ている画面 |
| `#app[data-screen-unknown="値"]` | 知らない `?screen=` が来たとき |

### 画面側の目印（自己テストが読む）

| 目印 | 中身 |
| --- | --- |
| `data-primary` | その画面でふつうに進む主ボタン（企画書 V1）。`play` には置かない（D-007） |
| `data-confirm` | 2回押しのボタン（「おわる」など、取り返せない選択）。いちばん下の行に置かない |
| `data-nowrap` | 1行で見せる文字（面の位置、手数、アイテムの名前など）。折れたら不合格 |
| `data-tap` | ボタンでない、指で触るもの（盤のブロック）。44px の検査に入る |
| `data-name` | 人の名前。共通の自己テスト（`src/ui/selftest.js`）が見る目印として残すが、このゲームには名前がないので使わない |
| `data-allow-overflow` / `data-allow-scroll` | はみ出し／縦に1画面の検査から外す（意図したものだけ） |
| CSS の `--tap-min`・`--fs-min` | タップする場所の最小（44px）と、文字の最小（12px。企画書 U6） |

盤の目印【M1】（自己テストと e2e が、盤が `view` のとおりに描かれているかを見る）：

| 目印 | 中身 |
| --- | --- |
| `[data-board]` | 盤の枠。`data-w`・`data-h` にマスの数 |
| `[data-block="id"]` | ブロック1個。`data-color`・`data-x`・`data-y`・`data-w`・`data-h` は `view.board` と同じ値。中に印（●▲★◆） |
| `[data-exit="色"]` | 出口1つ。`data-side`・`data-at`・`data-len`。中に印 |
| `[data-item="hammer"]` など | アイテムのボタン。持っているあいだ `aria-pressed="true"`。ロケット（M2）は、持っているあいだ `data-dir` に `row` ／ `col` |
| `[data-blocker]` | じゃまをしていて光っているブロック（`tapBlocked` の `blockers`） |
| `[data-streak]` | れんぞくの表示。値は `view.streak.now`。2以上のときだけ見せる。盤（`[data-board]`）に重ねない |
| `[data-shout]`・`.play[data-call]`（M2 の直しで変わる） | かけ声の字と、盤のうしろの光。値は `Dopa.ui.callOf(n).look`（`heart`・`firework`・`rainbow`）。れんぞく9以上のときだけ。字は画面の幅いっぱいに出て、盤には一瞬だけ、透けて重なる（D-039。D-029 の「盤に重ねない」を変える） |
| `#app[data-phase]` | `view.phase` |
| `[data-clear]` | プレイ画面の根もと。評価の札が出ているあいだ、`view.clear.grade` |
| `[data-ghost="id"]` | 出ていく・壊れる途中で、もう盤（`view.board`）にいないブロック。`[data-block]` とは数えない |
| `[data-moves]`（M2） | 持ち手数の表示。値は `view.moves.left`（この面の残り）。ドパモードでは出さない。`data-level` は手数の色の段で、いつも `view.moves.level`（`0` ふつう ／ `1` 弱い警告の色 ／ `2` 強い警告の色。消し切ったあとは `0`）。【6回め】 |
| `[data-warn]`【6回め】 | 手数の警告の短い言葉。`movesLow` を受けて出し、しばらくで消える。値は `movesLow` の `level`（`1` ／ `2`）。盤（`[data-board]`）に重ねない。れんぞくの数字・ほめ言葉・止まった知らせが出ているあいだは、言葉を出さず、上の手数の数字がはねるだけにする |
| `[data-over]`【6回め】 | 「ここまで！」の知らせ。`phase` が `over` のあいだだけ。中に `[data-undo]`（`view.canUndo` のときだけ）と、結果へ進む `[data-finish]`（`data-primary`。`giveUp` を渡す）。要る手数を見せるときは `view.moves.need`。盤は見えたまま |
| `[data-undo]`（M2） | 「1手もどす」のボタン。通常だけ、アイテムの並びの右端に置く。`view.canUndo` が `false` なら `disabled` |
| `[data-giveup]`（M2） | 「おわる」のボタン。上の帯に置き、`data-confirm`（2回押し）も付ける |
| `[data-stuck]`（M2） | 持ち手数がなくなって止まったときの知らせ。`phase` が `stuck` のあいだだけ。れんぞくの数字の場所に出し、盤に重ねない |
| `[data-gift]` | 評価でもらったアイテムの行（札の中）。値は `view.clear.item`。もらわなければ作らない |
| `[data-grade]`（M2 の直し） | 面の終わりの札。値は `view.clear.grade`。中に `[data-combo]`（`clear.combo`）・`[data-left]`（`clear.movesLeft`。ドパモードは作らない）・`[data-score]`（`clear.score`）があり、数え上げが終わったら値が `view.clear` と同じになる |
| `[data-show]`（M2 の直し） | 画面全体の演出の層（`#app` いっぱい。ほめ言葉と評価の言葉、花火など）。値は、ほめ言葉の `look` か、評価の `key`。お祝いは `finale`。`pointer-events: none` で、出ているあいだだけ作る |
| `[data-yell]`（M2 の直し） | 画面いっぱいに出て、盤に一瞬透けて重なる大きな字（`[data-show]` の中）。`[data-shout]` は、いつもの場所に残る字 |

面の終わり（`clear`）は、別の画面に移らず、プレイ画面の上に重ねて出す。`listScreens()` には `clear` を入れ、`?screen=clear&preset=…` で開いたときの `#app[data-screen]` は `clear`。遊んでいる途中は `play` のままで、`data-phase` で見分ける。

結果の `[data-score]` は `view.result.score`、`[data-grades]` の子の `[data-grade]` は `view.result.grades` の順（M2 の直し）。

全部クリアのお祝い【6回め】（企画書6節「全部クリアのお祝い」。両方のモード）：

- 画面の名前は `finale`（`listScreens()` に入れる。見本は `finale`・`finale:dopa`）。**流れ**：最後の面の評価の札 → `next` を渡して `result` にし、いつもどおり `addRun` と保存を済ませる → `view.result.cleared` が `true` なら `finale` → 結果。途中で閉じても、かけらも記録もなくならない（開き直すとタイトル）
- 画面全体が専用の絵で、盤と札は出さない。押せば、どこでも結果へ進む（出た直後の連打の守りは `timing.js` の `guard`）。押さなくても、しばらくで結果へ進む
- 出すのは `view.result`（面の数、評価の並び、スコア）だけ。画面でくらべたり足したりしない。ドパモードは漢字と手数を出さない
- 途中で終わった回（`cleared: false`）には出さない。ドパモードで面をやり直して最後まで行ったときは、また出す

| 目印 | 中身 |
| --- | --- |
| `[data-finale]` | お祝いの画面の根もと。値は `view.mode`。中に、面の数だけ `[data-grade]`（`view.result.grades` の順） |
| `[data-cleared]` | 結果の画面の根もと。`view.result.cleared` が `true` のときだけ付き、お祝いの見た目になる |
| `.fin-veil` | 結果の画面が `finale` から来たときだけ、上に重なるお祝いの空の色。`timing.js` の `finale.leave`（0.28秒）で引いて、要素ごと消える。指は通す。結果を直接開いた見本と、動きを減らす設定では作らない |

お祝いのための口（UI の内部の約束で、エンジンには関係しない）：

| 口 | 中身 |
| --- | --- |
| `Dopa.ui.party.show(kind, draw)` | 画面全体の演出の層（`[data-show]`。値は `kind`）を開き、`draw(tools)` を1回呼ぶ。`tools` は、ほめ言葉と評価の演出と同じ花火・虹・粒・光の道具（`fireworks`・`bow`・`spray`・`scatter`・`wave`・`flash` と、`size`・`colors` など）で、粒の数と光の回数の上限も同じものがかかる。先に `party.enter` が要る。動きを減らす設定では、層も作らず `draw` も呼ばない |
| `Dopa.ui.sound.hush()` | お祝いの音（`medal`・`fanfare`）だけを、これから鳴る分ごと、すっと消す（0.25秒）。ほかの音はそのまま。お祝いの音が鳴っていなければ何もしない。`finale` を離れるときに呼ぶ |

振動【M4】（UI の内部の約束で、エンジンには関係しない。場面と長さは D-058、数は `src/ui/timing.js`）：

| 口 | 中身 |
| --- | --- |
| `Dopa.ui.buzz(key)` | 場面 `key`（`out`・`big`・`last`・`hammer`・`bomb`・`rocket`・`over`・`finale`）の振動を1回出す。音なし（`ui.sound.on` が `false`）、動きを減らす設定、見本、`navigator.vibrate` のない端末では何もしない。例外を投げない |
| `Dopa.ui.buzz.stop()` | いまの振動と、これからの分をやめる（お祝いを飛ばした・音を切った・画面を離れた） |
| `Dopa.ui.buzz.send` | 端末に渡すただ1つの所（`navigator.vibrate` を呼ぶ）。自己テストが差し替えて数える |
| `Dopa.ui.buzz.ready` | ページを本当に触った（`isTrusted` の操作があった）ら `true`。それまでは振動を出さない（ブラウザが断るため）。自己テストの作った操作では変わらない |

お祝い（`finale`）は、3つの山の分を1回でまとめて `send` に渡し、途中で飛ばすと `stop()` が `0` を渡して残りを止める。

回の外の画面の目印【M3】：

| 目印 | 中身 |
| --- | --- |
| `[data-resume]` | タイトルの「つづきから」のボタン。値は残っている回のモード。`data.run` があるときだけ作り、そのときの主ボタン（`data-primary`）になる |
| `[data-mode]` | タイトルのモードのボタン（いまと同じ）。続きがあるときは2回押し（`data-confirm`）になる |
| `[data-start-item]` | 通常の始めのアイテムの枠。値はいま選んでいるアイテムの `key`。`startItems().count` 個。選べるものが1種類だけのときは作らない |
| `[data-model="house"]` など | 模型1つ。`data-have`・`data-need` は、画面が見せ終えた（伸び終わった）ときに `Dopa.progress.view` と同じ値。できあがったら `data-done` を付ける。タイトル・結果・図鑑のどこでも同じ目印 |
| `[data-next]` | 次の目標までの残り。値は、いま作っている模型の `need - have`。全部できたら作らない |
| `[data-go]` | 画面を移るボタン。値は行き先（いまの `title`・`again` に `album` を足す） |
| `[data-replay]` | ドパモードの結果の、着いた面のボタン。値は面の番号。押すと `Dopa.engine.replay` |
| `[data-beat]` | 新記録の印。値は `addRun` の `beats` の1つ |
| `[data-unlock]` | 模型ができて、もらえるもの。値は `models[].unlock` の `choice` か `count` |
| `[data-shards]` | 6つとも完成したあとの、かけらの合計 |
| `[data-new]` | 閉じた回でできて、まだ見ていない模型がある（`ui.saved.news`）。タイトルの図鑑の札（`[data-go="album"]`）と、図鑑のその模型の枠に付く。値はない |
| `[data-state]` | 図鑑の模型の枠。`done`（できた）・`now`（いま作っている）・`far`（まだ） |
| `[data-record]` | 図鑑の記録の1行。値は `clears`・`bestStage`・`bestStreak`・`normal`・`dopa`（モードごとの最高のスコア）・`shards`（かけらの合計）。0なら「まだ」と出す |
| `#app[data-growing]` | 結果の、模型の伸びを見せているあいだだけ |

見本の名前は企画書9節「画面一覧」の表。そのほかに、`play` の `rocket`・`streak`・`call`・`call-big`・`blocked`、`result` の `dopa-stop`（ドパモードを3面めで「おわる」。遊び直せる面と、まだの面）がある。【6回め】で `play:warn`・`play:over`・`play:over-item`・`finale`・`finale:dopa` を足す。

見本（`listPresets()`）は、開くたびに同じ見た目になるようにする（乱数を固定し、時刻や終わらないアニメーションを入れない）。e2e が基準画像と許容0画素で比べる（S-01）。見本は、エンジンの `create`（`seed` と `from`）と決まった操作で作り、画面が盤を手で書かない。模型の伸びる見本も、始めのかけらの数だけを決めて `Dopa.progress.addRun` で作る（伸びたあとの数を手で書かない）。

### タイトルのシリーズの案内（S-09。UI の内部の約束で、エンジンには関係しない）

公開先のホスト名で、タイトル画面の下のほうに1行を出し分ける。見分けも文言も UI が持つ（エンジンの state・view には入れない）。

| 約束 | 中身 |
| --- | --- |
| 文言と見分けの文字 | UI の1か所（1つのオブジェクト）にだけ書く：ホスト名の終わり `.pages.dev`・`.github.io`、リンクの文言「ドパシリーズのほかのゲーム」、リンク先 `../`、案内の文言「新しい場所で遊べます：dopa-games.pages.dev（ここで作った模型は引き継がれません）」 |
| `Dopa.ui.seriesLinkKind(hostname)` | 純粋な関数。`.pages.dev` で終わる → `'link'`、`.github.io` で終わる → `'moved'`、それ以外（空・`localhost`・`127.0.0.1`・`pages.dev.example.com`、途中に含むが終わりでない `x.pages.dev.example.com`・`x.github.io.example.com` など）→ `null` |
| 見本なしの `title` | `location.hostname` を `seriesLinkKind` に渡して決める |
| 見本 `title:series-link` ／ `title:moved` | 見分けを `'link'` ／ `'moved'` に上書きする（ホスト名を見ない）。上書きは見本の中だけ |
| `[data-series="link"]` | `'link'` のとき。`<a href="../">`（`href` はちょうど `../`。`https://` もホスト名も入れない） |
| `[data-series="moved"]` | `'moved'` のとき。リンクにしない文字（`<a>` でなく、中にも `<a>`・`href` を持たない） |
| `null` のとき | 案内の要素を作らない（空の箱も置かない）。ふつうのタイトルの見た目は変わらない |

### URL の引数

| 引数 | 中身 |
| --- | --- |
| `?screen=名前` | その画面を直接開く |
| `?preset=名前` | その画面の見本 |
| `?seed=N` | 乱数のシードを固定する（このとき保存しない） |
| `?selftest` | 画面内の自己テストを走らせる |
| `?sim` | 同じエンジンで多数回を回し、結果を出す（作っていない。要るときに足す） |

テンプレートにあった `?name=long`（名前の見本）は、このゲームでは使わない（`tools/shot.mjs` の `--name` も使わない）。

### ビルドが書き入れる版（S-08）

`tools/build.mjs` は、`dist/index.html` と `dist/index.test.html` の `<head>` の中に `<meta name="dopa-version" content="（Dopa.config.version）">` をちょうど1つ書き入れる。版の正は `src/engine/config.js`（ビルドは config を実行して読み、数字を自分で持たない）。ハブ（`necoak/dopa-games`）の公開の仕組みがこれを読む。

## 9.5 盤の道具とバランス検証の入口

### `tools/boards.mjs`（盤を作って解く）

盤を作って選ぶための計算は、ここにだけ置く（`src/` に入れない）。遊んでいる端末で解くのは、通常で「もう消し切れないか」を確かめる `Dopa.judge`（3.3節。上限つき）だけ。規則は `Dopa.board` を呼び、道具の中でやり直さない。

| 使い方 | 中身 | いつ |
| --- | --- | --- |
| `node tools/boards.mjs --check` | `src/engine/boards.js` の全部の盤を2.5節の条件で確かめ、盤ごとに1行（id・大きさ・色の数・ブロックの数・`setups`・`par`・合否）を出す。通常の盤は、いちばん少ない手数の解き方（`[[id, x, y], …]`。できれば下ごしらえを先に済ませるもの）も1行出す（画面の見本と検証が使う）。1つでもだめなら終了コード1 | 【M1】 |
| `node tools/boards.mjs --make --seed N` | 盤を作って解き、条件に合うものを `src/engine/boards.js` に書き出す。同じシードなら同じファイルになる（探すのを打ち切るのは回数で決め、時間では決めない）。M1 は、条件に合う候補を多めに作って並べ、`trial` の6面に使うものだけを書き出す。候補の一覧は画面に出す | 【M1】は6面、M2 で `boardGen.count` の300面（下の2行） |
| `node tools/boards.mjs --make --only 面 --part k/K --work フォルダ` | 1つの面の候補探しを K 個に分けたうちの k 番め（1から）だけを回し、見つけた候補を作業フォルダに書く。`--part` を省くと、その面を全部回す。`--only` も省くと、全部の面を回して `--merge` まで行う。1つが、4並列で1分くらいまでになる大きさに分ける。途中で途切れても、終わった分は残る。もう書いてある分は、飛ばす | M2 |
| `node tools/boards.mjs --merge --work フォルダ` | 作業フォルダの候補を集めて並べ、面ごとの決まった数を選んで `src/engine/boards.js` に書き出す。分けた数・並列の数・回した順がちがっても、同じシードなら同じファイルになる。足りない分があれば、名前を出して終了コード1。`--dry` を付けると、選んだ結果の表だけを出して、ファイルを書かない | M2 |

ほかの道具とテストが使う関数（`export`。読み込んだだけでは何も動かない）【M1】：

```js
openBlocks(Dopa, board)   -> [id…]                     // いま出せるブロック
clearsAll(Dopa, board)    -> ok                        // 下ごしらえなしで消し切れるか（1つの順で決まる）
findSetups(Dopa, board, { max }) -> { setups, moves } | null   // 下ごしらえの最少の数と、その解き方。max 手以内になければ null
findFrontSetups(Dopa, board, setups) -> { moves } | null       // 始めに setups 手だけ続けて置き直せば、残りを途切れずに全部出せる解き方
randomOrders(Dopa, board, { n, seed }) -> { cleared, manyShare, meanOpen }   // でたらめな順に出して n 回
```

- `moves` は `[{ id, to: { x, y } }, …]`（出す手も入る）。`Dopa.board.move` に順に渡せば、同じ結果を確かめられる
- `findSetups` の探し方は2.5節の幅優先。盤の数の上限で打ち切ったときは、数を答えずに `null` を返す（その盤は入れない）
- `randomOrders`：いま出せるブロックから同じ確率で1つ選んで出す、を消し切るか出せるものがなくなるまでで1回。1個出す直前ごとに1つの場面と数え、`manyShare` は n 回の全部の場面のうち、出せるブロックが `boardGen.dopa.manyOpen` 個以上あった割合、`meanOpen` は出せるブロックの数の平均、`cleared` は消し切った回数。k 回め（0から）の乱数のシードは `seed + k`

### `Dopa.sim`（M2）

```js
Dopa.sim.playBoard({ board, player, seed }) -> { moves, setups, cleared, bestStreak }   // 盤1つを、持ち手数なしで（I5）
Dopa.sim.playOne({ seed, mode, player }) -> { seed, mode, player, cleared, stage, movesUsed, movesLeft, bestStreak, score, shards, ended, log }
Dopa.sim.many({ n, mode, player, seedFrom }) -> [summary]
Dopa.sim.stats(rows) -> { n, clearRate, bestStreakMean, movesMean, stageMean, unfinished }
```

- `player` の決まり（どれも、出せるブロックがあれば、出せなくなるまで先に全部出す。出して損はないため）。置き直す1手の選び方だけがちがう：
  - `'greedy'`（目先の1手だけ）：置いたあとに続けて出せるブロックがいちばん多い手
  - `'ahead'`（2手先まで読む）：置いて続けて出せる数と、そのあともう1手置いて続けて出せる数のいちばん大きいもの、の合計がいちばん多い手（1手めで消し切れるなら、その手）
  - `'random'`（でたらめ。ドパモードはタップだけで、出られないブロックも押す）
  - 同点は乱数で選ぶ。その面で1度なった形に戻る手は、ほかに手があれば選ばない
- `score`・`shards` は `view.result` のもの（回の合計）
- 【6回め】`over` になったら `giveUp` する（`ended` は `'hopeless'`。`undo` は使わない）
- `ended` は `runEnded` の `reason`。置き直しの上限で打ち切った回は `'unfinished'`。`log` は面ごとの記録 `[{ stage, setups, stuck, left, grade, combo, score }]`（置き直した数、手数がなくなって止まった回数、残った手数、評価、連発、面のスコア。消し切れなかった面の後ろの4つは `null`）
- アイテムは `stuck` のときだけ使い、壊したあとに出せるブロックがいちばん多くなるところをねらう
- `playOne` は必ず `Dopa.engine.apply` を通して遊ぶ（手数・評価・スコアの計算を `sim.js` でやり直さない）
- 1面の置き直しが上限（`sim.js` の定数。60手くらい）を超えたら `giveUp` し、`unfinished` に数える
- `bestStreakMean` は回の最高のれんぞくの平均。`stats` には、評価がそれぞれ何割出たか（`gradeShares: { best, great, close, good, plain }`。消し切った面の全部で数える）、回のスコアの平均（`scoreMean`）、回のかけらの平均（`shardsMean`）も入れる
- 自動プレイは `undo` を使わない。`stuck` で使うアイテムがなければ `giveUp` する（通常の失敗。`clearRate` では、消し切れなかった回に数える）
- `tools/sim.mjs` は、I1・I2 を `tools/boards.mjs` の関数で、I3〜I6 を `Dopa.sim` で測る。M0・M1 では5つとも「未測定」と出し、終了コード1で終わる（D-006）。M2 からは全部測る。`--quick`（粗く早く）、`--n`（回数）、`--only I1,I3`（出すものだけ選ぶ。測るのは全部）、`--rate 1.15`（面の手数の倍率を仮に変えて測る。`config.js` は変えない）、`--workers N`（並べて回す数。結果は変わらない）

## 10. 変えるとき

この約束を変えるときは、PM の承認が要ります（`CLAUDE.md`）。変えたら、この文書と `docs/decisions.md` の両方を直してから、エンジンとUIの担当に伝えます。

## 11. ステージ制【M5】

企画の正は `docs/stage-plan.md`、細部の決定は `docs/decisions.md` の D-061〜D-075（半分とセーブポイントは D-068、ステージの スコアは D-069、その細部は D-070。印は【T-510】。面を選ぶ画面の一覧は D-074・D-075。印は【T-512】）。**この節の「島」は、10面のまとまりのこと。画面には「ステージ 1」と出し、「しま」「ちず」の字は出さない**（コードの名前 `island`・`map` はそのまま）。「一覧」は画面 `map` のこと。**この節と、前の節（8面・5面、盤300、`replay`、途中の回が1つ、など）が食い違うところは、この節が正。** 書いていないこと（規則、イベント、手数、れんぞく、評価、スコア、警告、クリア不能、演出の口）は、前の節のまま。

作る順は、足す（T-501・T-502）→ 画面を切りかえる（T-503・T-504）→ 前の形を消す（T-505）。途中のどのコミットでも、ゲームが動きテストが通るように、T-505 までは前の形も残す（11.8）。

### 11.1 島と面の決まり `Dopa.config.islands`

```js
Dopa.config.islands = [
  {
    key: 'start', label: 'ステージ 1',          // 【T-512】画面に出す名前。両方のモードで同じ（T-503 までは「はじまりの しま」）
    normal: [{ w: 5, h: 6, colors: 3, setups: [1, 1], walls: [0, 0] }, /* 10面 */],   // その面に置く盤の条件
    dopa:   [{ w: 5, h: 6, colors: 3, setups: [0, 0], walls: [0, 0] }, /* 10面 */],
  },
  { key: 'wall', label: 'ステージ 2', /* 同じ形 */ },
]
Dopa.config.islandsSoon = ['ステージ 2', 'ステージ 3', 'ステージ 4', 'ステージ 5']   // 【T-512】まだ作っていない島の名前。一覧に1行ずつ薄く出すだけ
```

- 入れるのは**できている島だけ**（T-501 は島1、T-507 で島2）。画面は `islands` の長さで、次の島があるかを見る
- 【T-512】`islandsSoon` を読むのは一覧だけ。エンジンの `map`・`create`・保存は見ない。島ができたら（T-507 など）、`islands` に足して、ここから外す。全部できたら空の配列。画面は、名前を番号から組み立てない
- 1島の面の数は、`normal`・`dopa` の配列の長さ（どちらも10）。10 を画面やエンジンに直書きしない
- 【T-510】`Dopa.config.halfStages = 5`：半分の面の数。**半分の始め**は、`(stage − 1) % halfStages === 0` の面（いまは1と6）。**セーブポイント**は、通常の、1面めでない半分の始め（6）。5 と 6 を画面やエンジンに直書きしない。1島の面の数は `halfStages` で割り切れること
- `config.runs[mode]` に残るのは `label`・`movesRate`・`startItems`・`infiniteItems`。`stages` と `boardGen.count` は T-505 で消す
- `config.rating.grades[]` に `stars`（3・3・2・2・1）を足す。`best` だけ `crown: true` も付く

### 11.2 盤の割り当てと、盤の形

```js
Dopa.boards.islands = [{ normal: ['n004', /* 10個 */], dopa: ['d006', /* 10個 */] }, …]   // config.islands と同じ順・同じ数
```

- **面ごとに盤は決まっている**。何度遊んでも、同じ面は同じ盤・同じ向き・同じ色。`create` は盤を引かず、反転も色の入れ替えもしない（変えたい向きと色は、道具が盤のデータに焼き込む）
- 1つの盤を2つの面で使わない。T-505 からは、`Dopa.boards` に入っている盤は、どれもちょうど1つの面で使う
- T-505 で外す盤（いまの300のうち、島で使わないもの）は `tests/helpers/` に移し、規則・判定のテストと、かべの盤を作るときの材料に使う。`dist` には入らない

盤のデータ（2.5節）に足す項目。**ない盤では省く**：

| 項目 | 中身 | いつ |
| --- | --- | --- |
| `walls` | かべのマス `[[x, y], …]`（上から下、左から右の順） | T-506 |
| 色 `'rainbow'` のブロック | にじ。`config.colors` には入れない（出口を持たない）。どの色の出口からでも出られる | 島3（形だけ予約） |
| `blocks[i][5]` | ブロックの印。`{ ice: 3 }`（こおり。あと何個消えると、とけるか）、`{ key: true }`（かぎ） | 島4・島5（同上） |
| `doors` | とびらのマス `[[x, y], …]`。閉じているあいだは、かべと同じ | 島5（同上） |

`Dopa.board` の board（3.1節）と `view.board` では、`walls: [{ x, y }, …]`。`view.board.walls` は、ない盤でも**いつも配列**（空）。

### 11.3 かべの決まり（T-506）

- かべのマスには、ブロックが重ならない。引いて通ることも、またぐことも、出るときに通ることもできない。動かない、壊れない、増えない
- アイテムの範囲に入ってもよい（かべの向こうのブロックも壊れる。ロケットもバクダンも、かべで止まらない）。範囲に壊れるブロックがなければ、今までどおり `noTarget`
- 「通れないマスか」は、規則の層の1か所（`Dopa.board` のマス目）で決め、`reach`・`path`・`move`・`tap`・`problems`・判定・自動プレイ・道具がみな同じものを読む
- `blockersOf`（じゃまなブロック）は、かべを通り抜ける道を数えない。かべしかじゃまがなければ、空の配列でもよい
- `Dopa.judge`：3.3節の「まだ消し切れるのに終わらせない」は、かべで盤が2つ以上に分かれていても成り立つこと。いまの判定は「ほかのブロックがなければ、置ける所の全部へ行ける」を前提にしているので、そのままでは使えない。確かめきれなければ `true`（まだできる）と言う
- 盤の条件（2.5節の表に足す）：かべは、ブロックとも、ほかのかべとも重ならない。**出口に接するマスには置かない**。かべの数は `config.islands` の `walls` の幅に入る。どの盤も、アイテムなしで解ける（`setups` がかべのある盤での最少の数）

### 11.4 `Dopa.engine` の変わる所

| 名前 | 中身 |
| --- | --- |
| `create({ island })` | 島の番号（1から）。範囲の外か、省いたときは1（T-505 まで、省くと前の形の回） |
| `create({ stage })` | 始める面（1から）。ドパモードは、どの面でも効く。通常は、**半分の始め（1か6）だけ**効き、ほかは1に丸める【T-510】（T-501 では、通常はいつも1面め）。範囲の外は1。どの面から始めても、アイテムは始めの数、れんぞくは0から。着いた面かどうかはエンジンでは見ない（画面が、11.5 の `open` の面だけを渡す） |
| `create({ from })` | 見本だけ。前と同じ。`from.stage` はどちらのモードでも効く。`from.boards` に名前を書いた面だけ、島の盤の代わりにその盤になる |
| 乱数 | `create` では引かない。引くのは、評価でもらうアイテムの種類だけ |
| `state` | `island` が増える。`STATE_VERSION` は5。前の版の途中の回は読まない |
| `view` | `island`（番号）・`islandLabel`・`islands`（できている島の数）が増える。`stage`・`stages` は、島の中の 1〜10 と 10 |
| `view.clear` | `stars`（1〜3）・`crown`（真偽）が増える。`stageRated` のイベントにも同じものが入る（前の形の回では、どちらにもない） |
| `view.result.restart` | 【T-510】失敗したとき、始め直す面。通常で `cleared` が `false` なら、終わった面と同じ半分の始め（1〜5面めなら1、6〜10面めなら6）。クリアした回とドパモードは `null`。前の形の回にはない。画面はこの面を、同じ `island` といっしょに `create` へ渡すだけ（自分で計算しない） |
| `stageStarted` の `save` | 【T-510】`next` でセーブポイントに入ったときだけ `save: true` が付く（通常の6面め）。ほかの面とドパモードでは、項目ごとない。「セーブ！」の知らせはこれで出す |
| `next` | 島の最後の面のあとは、前と同じに `result`（`cleared: true`）。次の島へは、エンジンは進まない（画面が新しく `create` する） |
| `giveUp` | 前と同じ。使うのは、`stuck`・`over` で終わるときと、残っている回を閉じるとき |
| `replay` | T-505 で消す。一覧から面を選ぶ形に替わる |

途中の面から始めた回（ドパモードと、通常の6面めから）の `view.result.grades` は、始めた面からの分だけ入る（`finale` は、もうこの並びを描ける）。

### 11.5 ★・スコアと進み具合 `Dopa.progress`

```js
progress = {
  shards,
  records: { clears, bestStage, bestStreak, bestScore: { normal, dopa } },   // bestScore は T-505 で消す（下の「スコア」）
  stars: { normal: [[2, 3, 0, …10個], …島の順], dopa: [[…], …] },   // 0 まだ ／ 1〜3 ★の数 ／ 4 ★3つとかんむり
  scores: { normal: [[…]], dopa: [[…]] },   // 【T-510】面ごとの、いちばんよかったスコア。形は stars と同じ。0 まだ
  shown: { normal: [[…]], dopa: [[…]] },    // 【T-510】前にその島をクリアしたときの scores の写し（「上がった面」をくらべる相手）。0 まだ
}

Dopa.progress.addStars(progress, state) -> { progress, stars, crown, better,    // state は phase が clear のもの
                                             score, scoreBetter, islandScore }   // 【T-510】
Dopa.progress.addRun(progress, state) -> { progress, gained, steps, beats, island }   // island は【T-510】。島の回の結果でなければ null
//   island = { island, label, cleared, stages: [{ stage, stars, crown, score, up }], score, before, record, gold }
Dopa.progress.view(progress) -> { …, scores: { normal, dopa } }                 // 【T-510】モードごとの、全部の島のスコアの合計（図鑑）
Dopa.progress.cleanStars(stars) -> { normal: [[…], …], dopa: [[…], …] }         // いまの島と面の数にそろえた写し（save.js も使う）
Dopa.progress.cleanScores(scores) -> 同じ形                                    // 【T-510】scores と shown に使う。0以上の整数でない所だけ0にする
Dopa.progress.map(progress, mode) -> {
  now: { island, stage },                    // 次に遊ぶところ（下の決まり）
  islands: [{ island, key, label, open, cleared, gold, stars, starsMax, score,
              stages: [{ stage, open, cleared, stars, crown, save, score }] }],   // save・score は【T-510】
}
```

- 保存するのは、面ごとの最高の★と最高のスコアだけ（と、くらべる相手の `shown`）。**開いた島・着いた面・金の★（`gold`）・★の合計は `stars` から、島のスコアは `scores` から、毎回計算する**（二重の正を作らない）
- `addStars` は、面を消し切ったその場（`clear` になった `apply` のすぐあと）に1回。前より低ければ変えない。同じ `state` で何度呼んでも同じ結果。`better` は、前より上がったか。返る `stars`（1〜3）・`crown` は、残っている最高ではなく、**その面でいま取った分**。`clear` でない `state` と、前の形の回では何も変えず、`stars` は0、`crown` と `better` は `false`
- 島 k が `open` なのは、k が1か、同じモードの島 k−1 の10面めが済み（1以上）のとき。★の数では止めない
- 面の `open`：ドパモードは、開いた島の1面めと、前の面が済んだ面。通常は「そこから始められる」の意味で、開いた島の1面めと、セーブポイント（前の5面めが済んだとき）だけ【T-510】（T-502 では1面めだけ）
- 【T-510】`save` は、その面がセーブポイントか（通常の6面めなら、着く前から `true`。ほかの面とドパモードは `false`）。旗が立っているかは `save && open`。**そのための保存は増やさない**（5面めの★から分かる）
- 【T-510】**スコア**（D-069）：面のスコアは `view.clear.score`。`addStars` は、★とスコアを**別々に**くらべて、高いほうを残す（★が同じでもスコアだけ上がることがある）。返る `score` はその面でいま取った分、`scoreBetter` は前より上がったか、`islandScore` は足したあとの島のスコア（同じ `state` で何度呼んでも同じ）。`clear` でない `state` と前の形の回では `0`・`false`・`0`
- 【T-510】**島のスコア** ＝ その島の面の `scores` の合計。やり直しても、後半だけ遊んでも減らない
- 【T-510】`addRun` の `island`：`stages` は島の全部の面の、いま残っている最高（この回で遊んでいない面も）。`up` は `scores` が `shown` より上で、`shown` が0でない。`before` は `shown` の合計。`record` は `score > before` で、`before` が0でない（はじめてのクリアでは、`up` も `record` も付けない）。`gold` は10面とも★3つ。**島をクリアした回だけ**、くらべたあとに `shown` をいまの `scores` に置きかえる。失敗した回では `up`・`record` はみな `false` で、`shown` は変えない（途中で上がった分は、次にクリアしたときに印が付く）
- 回のスコア（`view.score.run`・`view.result.score`）は、エンジンと自動プレイには残すが、T-511 からは画面に出さない。`records.bestScore` と `beats` の `'bestScore'` は、T-511 で画面が読むのをやめ、T-505 で消す。図鑑の記録は `view(progress).scores`
- `cleared` は、面なら済み、島なら10面めが済み。`gold` は、10面とも3以上
- `now`：通常は、開いた島でまだ `cleared` でないものの、`open` でいちばん先の面（5面めが済んでいれば6、まだなら1）【T-510】。ドパモードは、`open` でまだ済んでいない、いちばん先の面。全部済んでいれば、最後の島の1面め
- `stars` の長さが島の数や面の数と合わない・中身が0〜4の整数でないときは、そこだけ0にする（島が増えても前の★が残る）。これをするのは `cleanStars` の1か所で、`addStars`・`map`・`save.js` がみな使う
- `addRun`（かけらと記録）は、前と同じに、回の終わりに1回だけ。`records.bestStage` は通しの番号（(島 − 1) × 10 ＋ 面）、`clears` は通常で島をクリアした回数（後半から始めた回も数える）

### 11.6 保存

```js
data = {
  format: 2,
  progress,                                  // 11.5
  sound, startItems,                         // 前と同じ
  runs: { normal: state | null, dopa: state | null },   // 途中の回。モードごとに1つ
  mode: 'normal' | 'dopa' | null,            // 最後に遊んだモード（タイトルの「つづきから」が使う）
}
```

- キーは `dopablock.v1` のまま。`format` が1の保存からは、**`shards`・`sound`・`startItems` だけ**を引き継ぎ、記録・★・途中の回は始めの値にする（`broken` は `false`）
- `format` 1 に途中の回（`run`）があれば、**そこで消した分のかけらを、読んだときに1度だけ `shards` に足す**（D-071(3)）。足す数は、前の版が「おわる」で足していた数と同じ：`run.shards.run` に、`phase` が `clear` でなければ `run.shards.stage` を足したもの。`result` に着いた回、前の版（`state.v` が4）でない回、こわれた回は0。足した数が整数の範囲をこえるときも足さない。回は残さず、次に書くと `format` 2 になるので、2度は足されない。記録（`records`）には入れず、これで模型ができても「できたよ！」は出さない（D-072(2)）
- 途中の回は、モードごとに別々に確かめ、だめなほうだけを `null` にする。確かめることは前と同じ（盤が島の面の盤と同じこと。`walls` も比べる）に、`island` が範囲の中にあること、を足す。盤を入れ替えた版で前の回が合わなくなったら、その回だけを捨てる
- `mode` が読めなければ `null`
- 【T-510】`progress.scores`・`shown` のない `format` 2 の保存（T-502 の形）も読め、そこだけ0から始まる。`format` は2のまま（まだ外に出していない）

| こと | 決まり（8節「画面とのつなぎ」に足す・変える所） |
| --- | --- |
| 書く | 前と同じ。`clear` になったときは、`addStars` した `progress`（★とスコア）と途中の回を**1回で**書く。結果に着いたら、`addRun` した `progress` と、そのモードの `runs` を `null` にしたものを1回で書く |
| 一覧へもどる | 途中の回を閉じない（`giveUp` も `addRun` もしない）。次に、その続きから始まる |
| 続きから | タイトル：`mode` の回。なければ、もう1つのモードの回。一覧：そのモードの回 |
| 新しく始める | **同じモードの**回が残っていれば、前と同じに閉じて（`giveUp` → `addRun`）から始める。もう1つのモードの回には触らない |

### 11.7 画面

面を選ぶ画面 `map`（一覧。モードごと）。【T-512】で、下の形にする（D-074・D-075）。**T-503 のコミットまでは、島の絵の地図の形**（コミット `f668d62` の 11.7節）で、T-503 の検証はそちらで見る。

| 目印 | 中身 |
| --- | --- |
| `[data-map]` | 一覧の根もと。値はモード |
| `[data-island="1"]` | できている島1つ（`config.islands`）。1から順に、上から下へ。`data-open`・`data-cleared`・`data-gold` は、そうであるときだけ付く。`open` でなければ、名前の1行だけで、中に `[data-stage]` はない |
| `[data-island-soon]` | まだ作っていない島の1行（`config.islandsSoon` の名前）。押せない |
| `[data-gold-star]` | `gold` の島の名前に付く、小さな金の★（旗はやめた） |
| `[data-island-score]` | 島の名前の右の、島のスコア。値は `map` の `islands[].score`。0の島には出さない |
| `[data-half="1"]` | 段1つ（1が上、2が下）。面が `config.halfStages` こずつ入る |
| `[data-stage="3"]` | 面1つ（島の中）。`data-stars` は保存の値（0〜4。4は金色）、`data-open`・`data-cleared`・`data-now`・`data-ring` は、そうであるときだけ付く。押せる面だけがボタン（下の決まり） |
| `data-now` | 途中の回があればその面、なければ `map` の `now`。一覧ぜんたいで1つ。選んでも動かない |
| `data-ring` | 輪のある面。一覧ぜんたいで、いつも1つ。開いたときは `data-now` と同じ面 |
| `[data-save]` | 小さなセーブの旗。`save` の面（通常の6面め）に付く。着く前は薄く、`open` になると `data-saved` が付いて色がつく。ドパモードにはない |
| `[data-resume]` | 主ボタンが「つづきから」のとき（輪が、途中の回の面にある）。値はモード。タイトルの「つづきから」も同じ目印。どちらも `data-primary` |
| `[data-start="6"]` | 主ボタンが「はじめる」のとき。値は始める面の番号で、`data-start-island` に島の番号。`data-primary`。1回押し |
| `[data-ends]` | 主ボタンの小さい字のうち、「つづきは おわるよ」。途中の回があって、主ボタンが「はじめる」のときだけ出る |
| `[data-more]` | できている島が全部 `cleared` のとき、`islandsSoon` の1つめの行の右に出る「つくっているよ」 |

- 一覧は `Dopa.progress.map` と `Dopa.save` の `runs` と `config.islandsSoon` だけを描き、開いているか・どこから始められるかを自分で計算しない
- **押せる面**：`cleared` の面、`open` の面、`data-now` の面。ほかは押せない（ボタンにしない）
- **通常**：面を押しても、始まらない。`data-now` の面を押すと輪がそこへもどり、ほかの押せる面を押すと、同じ島の、その面か、それより前の、いちばん近い `open` の面（いまは1か6）へ輪が移る。始めるのは主ボタンだけで、輪の面から始める。だから、途中の回と同じ面（1面めや6面めの途中）を、一覧から始め直すことはできない
- **ドパモード**：押すと、輪を動かさずに、その面がすぐ始まる。途中の回の面なら、続きから（「つづきから」と同じ）
- 主ボタン（いちばん下に固定）：輪が途中の回の面にあれば「つづきから」、ほかは「はじめる」。小さい字は「6めんめ」。2つ以上の島が開いていれば「ステージ 2・1めんめ」（T-508）
- 途中の回があるのに新しく始めるときは、11.6節の「新しく始める」のとおり（前の回を閉じて、かけらを1度だけ足す）。輪の場所は保存しない
- 開いたとき `data-ring` の面が見える所にある。スクロールするのは一覧の中だけ（`data-allow-scroll`）

ほかの画面で増える・変わる目印：

| 目印 | 中身 |
| --- | --- |
| `[data-go]` | 行き先に `map` が増える。`play` の上の帯の「ステージ」、結果とタイトルの「ステージへ」もこれ（1回押し。途中の回は残る。言葉は D-075） |
| `[data-giveup]` | 「おわる」は、通常の `stuck` のあいだだけ、「ステージ」の場所に出る（2回押し）。ドパモードでは出ない |
| `[data-stage-stars]` | 評価の札と結果の★。値は `view.clear.stars`（1〜3）。かんむりがあれば `data-crown` |
| `[data-go="again"]` | 結果で失敗したときの主ボタン。同じ島を `view.result.restart` の面から始める。言葉は、1なら「はじめから」、ほかなら「セーブポイントから」。島をクリアしたときは出さず、主ボタンは一覧へ。ドパモードは失敗がないので、どちらの言葉も出ない |
| `[data-island-result]` | 「ステージの スコア」（結果の画面）の根もと。値は島の番号。描くのは `addRun` の `island` だけで、画面でくらべたり足したりしない。クリアのときは `data-cleared`、10面とも★3つなら `data-gold` と、名前の `[data-gold-star]`（T-511） |
| `[data-result-stage="3"]` | その中の面1つ。`data-stars`（0〜4）・`data-score`、上がった面に `[data-up]`（T-511） |
| `[data-score]` | 結果とお祝いの大きな数は、回のスコアから島のスコアに替わる。`[data-beat="island"]` は島の新記録の印（T-511） |
| `[data-saved-now]` | 6面めに入ったとき（`stageStarted` の `save`）だけ出る「セーブ！」。上の帯の、面の数（6/10）の場所に、短いあいだだけ代わりに出る。押せない・止めない |
| `[data-wall]` | 盤のかべのマス。`data-x`・`data-y`（T-508） |
| `[data-replay]` | なくなる（T-504） |

見本：`map`（始めたばかりの通常）・`map:normal`（途中の回あり）・`map:dopa`（途中まで）・`map:save`（5面めまで済んで、途中の回なし）・`map:full`（全部★3つ）を T-503 で、`map:pick`（8面めの途中で、上の段の面を押したところ）を T-512 で、`play:save`（「セーブ！」が出ているところ）・`result:miss-front`（前半で失敗）を T-504 で、`play:wall`・`play:wall-dopa`・`map:two`（ステージが2つ開いた形）を T-508 で足す。`result:dopa-stop` は T-504 で消す。`result:up`（2回めのクリア。上がった面と新記録）・`result:gold`（10面とも★3つ）を T-511 で足す。

URL の引数は変えない（島を直接開く引数は作らない。見本で開く）。

### 11.8 消す順（T-505 まで残すもの）

| 残すもの | なぜ | いつ消す |
| --- | --- | --- |
| `config.runs[].stages`、`config.boardGen.count`、`island` を省いた `create`（前の8面・5面の回）、`Dopa.engine.replay` | 画面とテストが切りかわるまで使う | T-505 |
| `data.run`（途中の回が1つの形） | T-503 まで画面が読む。`format` 2 の中に、`runs` とならべて残す。T-505 のあとの `parse` は、`run` があっても見ない | T-505 |
| `records.bestScore` と、`beats` の `'bestScore'`（回のスコアの最高） | T-511 まで画面が読む。T-505 のあとの `parse` は、あっても見ない | T-505 |
| `Dopa.boards` の、島で使わない盤 | T-505 まで前の回とテストが使う | T-505（`tests/helpers/` へ） |

**消さないもの**（D-072(1)）：`format` 1 の途中の回のかけらを足すこと（11.6節）。盤300がなくなると、前の回が本物かを盤で確かめられないので、T-505 からは**盤を見ずに**確かめる：版（`v` が4）、`mode`・`phase` が知っている値、かけらの数（`shards.run`・`shards.stage`）が0以上の整数で、前の形の1回（通常8面・ドパモード5面）で取れる数をこえないこと。通れば前と同じ数を足し、通らなければ0（もとの `shards` は残る）。盤が見つからないという理由だけで0にしない。範囲の数は `src/engine/config.js` か `save.js` の1か所に置く

### 11.9 道具と自動プレイ

- `Dopa.sim.playOne`・`many` に `island` を足す（省くと1。T-505 まで、省くと前の形）。【T-510】始める面 `stage` も足す（`create` にそのまま渡す。省くと1）。`tools/sim.mjs` は、できている島ごとに I2・I3・I4・I7 を測る。I3 は通しの割合（目標はこれ）に、半分ごとの割合をそえる：前半は、通しの回のうち6面めに着いた割合。後半は、6面めから始めの数のアイテムで始めて（`stage` に6）、10面めまで消し切った割合。自動プレイはやり直さない
- `playBoard` と、`tools/boards.mjs` の `openBlocks`・`findSetups` などは、かべのある盤でも同じに動く（盤を写すときに `walls` を落とさない）
- `tools/boards.mjs` の `--make` は、T-507 で「材料の盤（`tests/helpers/`）から、ブロックを0〜2個はずし、空いたマスにかべを置き、条件に合うものを残す」形にする。`--check` は、`boards.islands` の面ごとの条件で確かめる
