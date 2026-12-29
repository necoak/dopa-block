# ドパブロック エンジンとUIの約束

持ち主：PM（変えるときは PM の承認が要る。`CLAUDE.md`）。

規則の正は `docs/game-design.md`（企画書）で、この文書はそれを関数・操作・イベント・データの形に写したものです。食い違ったら企画書が正で、PM に知らせます。

- 【M1】・M2・【M3】・【6回め】などの印は、いつ作ったかの目じるし（どれも、もうコードにある）
- 2026-12-25 に、D-039（手数は面ごと、面の終わりは評価とスコア）に合わせて直した。**ドパリール・手数の戻り・次の面の下限3手はなくなった**（細部は D-041）
- 2026-12-26 に、6回めの試遊の返事（D-047・D-048・D-050。細部は D-049）に合わせて足した。印は【6回め】：クリア不能の判定（3.3節、局面 `over`、`hopeless`）、手数の警告（ブロックが出なかった手のあとだけの `movesLow`、`view.moves.level`）、要る手数（`Dopa.judge.need`、`view.moves.need`）、全部クリアのお祝い（9節の画面 `finale`）。**変わった約束は1つ**：手数が0になっても、もう届かないと確かに言えるときは `stuck` でなく `over` になる
- 2026-12-26 に、ステージ制（D-059。M5）の約束を**11節**に足し、T-505 で前の形（8面・5面、盤300から引く、`replay`、途中の回が1つ）を消したあと、2〜9.5節もいまのコードに合わせて直した。**2〜10節は共通の約束、11節はステージ制の分**（島と面・★とスコア・一覧・かべ）で、どちらも効く。**まだコードにないのは、【T-507】・【T-508】の印の所だけ**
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
| `Dopa.boards` | `boards.js` | 入っている盤のデータと、面ごとの割り当て（2.5節）。盤は道具が書き出す | dev-engine | 【M1】 |
| `Dopa.board` | `board.js` | **規則の層**：盤1つの上の規則だけ（3.1節） | dev-engine | 【M1】 |
| `Dopa.judge` | `judge.js` | **クリア不能の判定**：いまの盤・手数・アイテムで、まだ消し切れるか。消し切るのに要る手数も数える（3.3節）。`board.js` のあと、`engine.js` の前に読む | dev-engine | 【6回め】 |
| `Dopa.engine` | `engine.js` | **進行の層**：1回のプレイの状態と操作（3.2節） | dev-engine | 【M1】 |
| `Dopa.progress` | `progress.js` | かけらと模型、記録（8節）、★・スコア・進み具合（11.5節） | dev-engine | M2 |
| `Dopa.save` | `save.js` | 保存の形（文字列にする／読む。8節・11.6節） | dev-engine | M2 |
| `Dopa.sim` | `sim.js` | 多数回の自動プレイ（9.5節） | dev-engine | M2 |
| `Dopa.ui` | `src/ui/` | 画面 | dev-ui | 【M1】 |

2つの層の分け方：

| | `Dopa.board`（規則） | `Dopa.engine`（進行） |
| --- | --- | --- |
| 知っていること | 盤、ブロック、出口、かべ【T-506】、動ける行き先、出口の前か、じゃまなブロック、アイテムの当たる範囲 | モード、島と面、れんぞく、面ごとの手数、連発、アイテムの数、取り消し、評価とスコア、終わり |
| 知らないこと | モード、れんぞく、手数、数の残り、乱数、面 | マスの上の規則（必ず `Dopa.board` を呼ぶ） |
| 使う人 | `Dopa.engine`、`Dopa.sim`、`tools/boards.mjs`、画面（引いているあいだの見せ方だけ） | 画面、`Dopa.sim` |

`Dopa.config` の分け方（中身は企画書の表と1対1。名前だけをここで決める）：

| 名前 | 中身 | いつ |
| --- | --- | --- |
| `version`、`storage.key` | 版、保存のキー | 【M1】 |
| `colors` | `[{ key, label, mark }]`。`key` は `'red'`・`'blue'`・`'yellow'`・`'green'` の順、`mark` は ●▲★◆ | 【M1】 |
| `shapes` | 使ってよいブロックの大きさ `[[w, h], …]` | 【M1】 |
| `boardGen` | 盤の条件（2.5節）。道具とテストだけが読む：`{ exitLen: [2, 3], maxTinyShare: 0.4, normal: { minOpen: 2 }, dopa: { minBlocks: 12, minOpen: 4, orderRuns: 20, orderSeed: 1, manyOpen: 3, minManyShare: 0.8 } }`。`exitLen` は出口の幅の最小と最大、`maxTinyShare` は 1×1 のブロックの割合の上限（D-025）、`minOpen` は始めに出せるブロックの数の下限、`minBlocks` はブロックの数の下限、`orderRuns`・`orderSeed` はでたらめな順に出す回数とシード、`manyOpen`・`minManyShare` は「出せるブロックが3個以上ある場面が8割以上」の3個と8割。盤の大きさ・色の数・下ごしらえ・かべの数の条件は、面ごとに `islands` にある | 【M1】 |
| `items` | `[{ key, label, labelKana, stuckMoves, size, dirs }]`。`stuckMoves`（3。M2）は、持ち手数が0で止まったとき（`stuck`）に使うと増える持ち手数（D-032(1)）。`key` は `'hammer'`・`'bomb'`・`'rocket'`。`labelKana` はドパモードで見せる名前。`size` はバクダンだけ（`3`。`size` × `size` マス）、`dirs` はロケットだけ（`['row', 'col']`。ボタンを押すたびに変わる順） | 【M1】（ハンマーとバクダン。`stuckMoves` は M2） |
| `rules` | `bigEvery`（5。れんぞくがこの倍数で祝う）、`maxItems`（3）、`undoDepth`（1）、`lowMoves`（3。いまは誰も読まない。画面は `view.moves.level` を読む） | 【M1】は `bigEvery` だけ |
| `judge` | `{ deep: 3, boards: 300 }`。`deep` は、余裕（残りの手数 − 残りのブロック）がこれより大きいあいだは下ごしらえを数えない、の境目。`boards` は、1回の判定で調べる盤の数の上限（3.3節） | 【6回め】 |
| `warn` | `{ spare: [5, 2] }`。手数の警告の余裕の境目（弱い・強い）。この数以下で `level` が1・2になる（6節「手数の警告」。D-050） | 【6回め】 |
| `runs` | `{ normal: { label, movesRate, startItems: ['hammer'] }, dopa: { label, infiniteItems: true } }`。`movesRate` は、**面の始めの手数 ＝ その盤の `par` × これ（切り上げ。先に小数の誤差を丸める）**。`movesRate` がないモードは手数を数えない | M2（`label`・`infiniteItems` は M1 から） |
| `islands`・`islandsSoon`・`halfStages` | 島と面の決まり。面ごとの盤の条件、まだ作っていない島の名前、半分の面の数（11.1節） | 【M5】 |
| `rating` | `{ grades: [{ key, label, multiplier, stars, normal, dopa }], itemFor: 'best' }`。企画書5節「評価」の表と同じ順で、**上から見て、はじめに当てはまるもの**。`key` は `'best'`・`'great'`・`'close'`・`'good'`・`'plain'`、`label` は「さいこー！」など（どちらのモードも同じ言葉）、`multiplier` はかけらの倍率、`stars` は★の数（3・3・2・2・1。`best` だけ `crown: true` も付く。【M5】）。`normal`・`dopa` は条件で、`{ min }`（割合の下限。整数の%。通常は2つの割合の平均、ドパモードは連発の割合）、`{ maxLeft }`（残りの手数がこれ以下。`orStuck: true` が付いていれば、その面で手数が0で止まってからアイテムで助かったときも当てはまる）、`{}`（いつでも）、`null`（そのモードでは出ない）。`normal` の `best` だけ `noItem: true`（その面でアイテムを使っていない）も付く。`itemFor` は、通常でアイテムがもらえる評価 | M2 の直し |
| `score` | `{ perOut: 10, perMove: 200 }`。連発の点（1個につき 10 × 連発の数）と、残った手数1つの点 | M2 の直し |
| `models` | `[{ key, label, need, unlock }]`。作る順。`unlock` は、完成すると通常の始めのアイテムがどう変わるか：`{ choice: 'bomb' }`（選べるものが増える）／`{ count: 2 }`（選べる数がこうなる）／`null` | M2 |
| `hint` | `idleMs`（ドパモードで誘うまでの時間） | 【M1】 |

### 2.5 盤のデータ（`src/engine/boards.js`）【M1】

面ごとの割り当て（`islands`）の決まりと、かべの項目は11.2節。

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
  islands: [{ normal: ['n004', /* 面の順に10個 */], dopa: ['d006', /* 10個 */] }],   // 面ごとの盤の id（11.2節）
};
```

- **座標**：左上のマスが `(0, 0)`、右へ `x`、下へ `y`。ブロックの位置は左上のマス、`w` は横、`h` は縦のマス数
- **出口**：辺は `'top'`・`'right'`・`'bottom'`・`'left'`。上下の辺の「始まり」は `x`、左右の辺は `y`。「幅」は辺に沿ったマス数（`config.boardGen.exitLen`。2〜3）。同じ色の出口は1つだけ。同じ辺の出口どうしは重ならない
- 盤の色の数は `exits.length`。出口のある色のブロックが必ず1つ以上あり、出口のない色のブロックはない
- 種別は、入っている配列（`normal`／`dopa`）で決まる。どの面で使うかは `islands` だけが知っている（盤のほうに面の番号を書かない）
- **入っているのは、島の面で使う盤だけ**（島1つにつき20）。どの盤も、ちょうど1つの面で使う。作った盤の全部（材料の盤300）は `tests/helpers/pool.js` にあり、ゲームには入らない。規則・判定のテストと、次の島の盤を作る材料に使う
- 手で書き換えるのは `islands`（ファイルの中の `ISLANDS`）だけ。盤は、`node tools/boards.mjs --use` が材料から写す（9.5節）
- **ファイルの中の書き方**：盤1つを1行の短い文字列で持ち、読み込むときに上の形へ広げて `Dopa.boards` に入れる。読む側から見える形は変わらない。文字列の書き方は `boards.js` の先頭のコメントに書く（dev-engine が決める）。材料の盤も同じ書き方

盤の条件（企画書3・4節、D-023。数は `config.boardGen`）。`node tools/boards.mjs --check` と `tests/engine/boards.test.js` が、入っている全部の盤で確かめる（材料の盤は `--check --pool`）：

| 条件 | 通常 | ドパモード |
| --- | --- | --- |
| 形が正しい（重ならない、はみ出さない、大きさが `config.shapes` にある、出口の決まり、どのブロックも同じ色の出口に収まる大きさ） | ○ | ○ |
| 解ける。`setups` が、本当に下ごしらえの最少の数。`par` が決まりどおり | ○ | ○（`setups` は 0） |
| 使っている面（`config.islands`）の `w`・`h`・色の数・`setups` の幅に合う。使っている面は、ちょうど1つ | ○ | ○ |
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
| `fromData(data, { flip, colors })` | 2.5節のデータ → `board`。`flip` は左右の反転、`colors` は色の入れ替え（`{ red: 'blue', … }`）。省いたらそのまま。面の盤は反転も入れ替えもしないので、エンジンはいつも `flip: false`・`colors: null` を渡す（保存の形を変えないために口だけ残した。D-080(2)） |
| `problems(data)` | 2.5節の「形が正しい」に反するところの文字列の配列（なければ空） |
| `reach(board, id)` | 動かせる行き先の全部：`[{ x, y, steps, exit }]`。いまのマス（`steps: 0`）も入る。`exit` は、**そのマスが出口の前か**（下の表）。`steps` の少ない順 |
| `path(board, id, to, from)` | `from`（省くといまのマス）から `to` までの最短の道順 `[{ x, y }, …]`（両端を含む）。行けなければ `null` |
| `exitFrom(board, id, at)` | `at`（省くといまのマス）が出口の前なら `{ side, out: { x, y } }`（`side` は出口の辺、`out` は盤の外に出切ったときの位置）。ほかは `null`。にじは、辺を選ぶ `side` と、返す色 `exit` が増える（11.10節） |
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
| タップの行き先 | `reach` のうち、`exit` が `true` で `steps` がいちばん少ないマス。同じなら先に見つけたもの。始めから出口の前にいれば、その場で出る。にじは出口がいくつもあるので、同じ近さなら、先に、出る辺（上 → 右 → 下 → 左）で決める（11.10節） |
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
| `island` | 島の番号（1から）。省いたとき・範囲の外は1 | 【M5】 |
| `stage` | 始める面（1から）。ドパモードはどの面でも効く。通常は半分の始め（1か6）だけ効き、ほかは1になる。範囲の外は1（11.4節） | 【M5】 |
| `startItems` | 通常の始めに持つアイテム `['bomb', …]`（8節の `startItems` から選んだもの。2つ選べるときは `['bomb', 'bomb']` のように同じものでもよい）。**ちょうど `count` 個**でなければ（足りない・多い・選べないものが混ざる）、全部を捨てて決まりの始めのアイテム（ハンマー1つ）になる。省いてもハンマー1つで、2つ選べるようになっても増えない。だから、画面は通常を始めるたびに、ちょうど `count` 個を必ず渡す（8節「画面とのつなぎ」） | M2 |
| `progress` | 8節の `progress`。`startItems` が選んでよいものかを確かめるのに使う（違えば決まりの始めのアイテムにする）。省くと、模型が1つもできていないとみなす | M2 |
| `from` | **見本と確認のためだけ**：`{ stage, movesLeft, items, boards }`。その面・その残りから始める。`stage` は、通常でもどの面でも効く（上の `stage` より先に見る）。`movesLeft` は1以上の整数で、**始めの面の、残りの手数だけ**を決める（`view.moves.start` は決まりの数のまま。次の面からは決まりの数。省くと決まりの数）。`boards` は面の順の盤の id（`[null, null, 'n006']`）で、名前を書いた面だけ、島の盤の代わりにその盤になる。`null` と足りない分は、島の盤のまま。ほかの面の盤の名前を書くと、同じ盤が2度出る（止めない）。知らない id と、ほかのモードの盤の id は**例外**を投げる（見本の書きまちがいに気づくため。`create` が例外を投げるのは、ここだけ）。`items` は `{ hammer: 99 }` のように数を直に決める（`maxItems` を見ない。結果の画面の見本を、ブロックを全部壊して作るため） | 【M1】は `stage` と `items`。`movesLeft`・`boards` は M2 |

盤は、島の面ごとに決まっている（11.2節）。`create` は乱数を引かず、盤の反転も色の入れ替えもしない。**乱数を引くのは、評価でアイテムがもらえるときの種類だけ**（1回。3つとも同じ確率。評価に運はない）。前の「面ごとに盤を引く」形は、T-505 で消した。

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
- 調べられるのは、横7・縦8マスまでの盤（マスを8×8のビットで持つため）。それより大きい盤では、いつも `null`（終わらせない）。いまの盤は 6×8 まで
- かべのある盤での決まりは11.3節【T-506】、にじのある盤は11.10節【T-513】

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

回の外の画面：`title`（回がない。続きがあれば保存の `runs` から）と `album`（`Dopa.progress` を見せるだけ）には、phase がない。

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
{ type: 'move', id, to: { x, y } }               // 【M1】引いて、出した（to が出口の前）か、置いた。にじだけ side（出る辺）を足せる【T-513】（11.10節）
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
| `stageStarted` | `stage`、`stages`、`moves`（面の始めの手数。ドパモードは `null`）、`save`（通常のセーブポイントに入ったときだけ `true`。ほかは項目ごとない。11.4節）。`next` で次の面に入ったとき | 【M1】（`moves` は M2 の直し、`save` は【M5】） |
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
| `exit` | 出た出口の色。**にじのときだけ**付く（ほかは項目ごとない。`color` と同じなので）【T-513】（11.10節） |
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

- **余裕** ＝ 残りの手数 − 残りのブロック（`view.moves.spare`）。ブロックが出た手では変わらず、出さずに置いた手でだけ1減る。下ごしらえは数えない。最短で解くと、余裕は7より小さくならない（材料の通常の盤200枚。倍率1.55）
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
  stage, stages,                                                       // 【M1】何面め（1から）／その島の面の数（10）
  island, islandLabel, islands,                                        // 【M5】島の番号（1から）／「ステージ 1」／できている島の数
  board: {                                                             // 【M1】Dopa.board にそのまま渡せる
    w, h,
    exits:  [{ color, mark, side, at, len }],
    blocks: [{ id, color, mark, x, y, w, h }],
    walls:  [{ x, y }]                                                 // 【T-506】かべのマス。ない盤でも、いつも配列（空）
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
    points: { combo, moves }, score, item, shards, multiplier, gained, // gained ＝ shards × multiplier
    stars, crown                                                       // 【M5】★の数（1〜3）と、かんむり（真偽）
  } | null,
  result: {                                                            // 【M1】（reason・shards は M2。score と grades は M2 の直し）
    cleared, reason, stage, stages, blocksLeft, bestStreak, movesUsed, shards, score,
    grades,                                                            // 消し切った面の順の評価の key（途中の面から始めた回は、始めた面から）
    restart                                                            // 【M5】通常で失敗したとき、始め直す面。ほかは null（11.4節）
  } | null
}
```

- `modeLabel` と `items[].label` は、ドパモードではひらがなとカタカナだけの言葉を返す
- `clear` は phase が `clear` のときだけ、`result` は `result` のときだけ入る。ほかは `null`。`phase` が `clear`・`result` のあいだも `board` は入る（消し切ったら `blocks` は空）
- `shards.stage`・`combo`・`score.stage` は、`clear` と `result` でも、その面の数のまま残る（始めに戻るのは、次の面に入ったとき）。`clear` に入った時点で、`shards.run`・`score.run` にはこの面の分が、`items` にはもらったアイテムが、もう入っている（画面が、数え上げが終わるまで見せないのは演出）
- 回のスコア（`score.run`・`result.score`）は、画面には出さない（画面は面と島のスコア。11.5節）。自動プレイが使う
- `state` の中身（`rng`、面ごとの盤の割り当て `boards: [{ id, flip: false, colors: null }]`、取り消しのための控えなど）は画面が読まない

## 8. 保存

形は `Dopa.save`・`Dopa.progress` が決め、読み書きは画面がする（下の「画面とのつなぎ」）。

```js
data = {
  format: 2,
  progress: {
    shards,                                                          // かけらの合計
    records: { clears, bestStage, bestStreak },                      // 記録。通常だけ
    stars, scores, shown,                                            // 【M5】面ごとの★・スコア（どちらのモードも。11.5節）
  },
  sound: true,
  startItems: ['bomb'],                                              // 【M3】タイトルで選んだ始めのアイテム。まだ選んでいなければ []（D-038）
  runs: { normal: state | null, dopa: state | null },                // 【M5】途中の回（Dopa.engine の state をそのまま）。モードごとに1つ
  mode: 'normal' | 'dopa' | null,                                    // 【M5】最後に遊んだモード（タイトルの「つづきから」が使う）
}

Dopa.save.empty() -> data
Dopa.save.serialize(data) -> string
Dopa.save.parse(string) -> { data, broken }                          // 例外を投げない

Dopa.progress.addRun(progress, state) -> { progress, gained, steps, beats, island }  // 結果に着いた回を1回だけ足す。island は11.5節
Dopa.progress.view(progress) -> { shards, models: [{ key, label, need, have, done }], current, records, scores }   // current は、いま作っている模型の key。全部できたら null。scores は11.5節
Dopa.progress.startItems(progress) -> { count, choices: [key…] }      // 通常の始めに選べるアイテム（count 個。同じものを2つでもよい）
```

`addStars`・`map`・`cleanStars`・`cleanScores` は11.5節。

- キーは `dopablock.v1`（`config.storage.key`）の1つだけ。全部を1つの文字列で書く
- 模型は、かけらの合計（`shards`）から毎回計算する（できた模型を別に保存しない。二重の正を作らない）
- `steps` は、模型の伸びを順に見せるための `[{ model, from, to, need, done }]`
- 途中で終わった回（`cleared: false`。ドパモードも）も、同じように `addRun` で足す。結果に着いていない回を渡すと、何も足さない（`gained` は0、`steps`・`beats` は空、`island` は `null`）
- `beats` は、この回が前の記録を超えたもの（`'bestStage'`・`'bestStreak'`。前が0のとき、つまりはじめての記録は入れない。ドパモードは記録がないので、いつも空）。画面は「新記録」の印に使い、自分でくらべない（M2 の直し）
- phase が `result` になったら、画面はすぐ `addRun` した `progress` と、そのモードの `runs` を `null` にしたものを**いっしょに1回で**書く（閉じて開き直しても、2度足されない）
- 途中の回は、`apply` のたびに書く。続きから始めたときも、もらえるアイテムは引き直されない（`rng` が `state` に入っている）
- `parse` は、読めなければ（JSON でない・知らない `format`・かけらの数がおかしい）`empty()` と `broken: true` を返す。途中の回だけが読めないときは、その回だけを `null` にして、ほかは残す（`broken` は `false`。確かめることは11.6節）。記録・★・スコア・音・始めのアイテム・モードも、読めないところだけを始めの値にする。知らない項目（前の版の `run`・`records.bestScore` など）は読み飛ばす。前の形（`format` 1）からの引き継ぎは11.6節
- `parse(null)`（まだ保存がない）は `empty()` と `broken: false`、空の文字列は `broken: true`
- 読み書きは UI 側（`src/ui/storage.js`）で必ず try/catch に包む。使えなくても遊べる（`CLAUDE.md`）
- `?seed=`・`?screen=`・`?preset=`・`?selftest` で開いたときは保存しない

- 【M3】`startItems` が読めない（配列でない・知らない `key`・`maxItems` より多い）ときや、ないときは `[]`。いま選べるものかは見ない（画面が、下の表のとおりにそろえる）

### 画面とのつなぎ【M3】

| こと | 決まり |
| --- | --- |
| 正 | 開いているあいだの正は、画面が持つ `data`（メモリの中）。`localStorage` は写し。**書けなくても `data` は進む**（そのページを閉じるまでは、模型も始めのアイテムもふつうに育つ） |
| 読む | 起動のとき1回だけ（`parse(store.read(key))`）。起動しただけでは書かない（読めなかった保存を、遊ぶ前に消さない） |
| 書く | 状態が変わった `apply` 1回につき1回、回を始めたとき、音の入切・始めのアイテムの選びを変えたとき。引いている途中（指が動くだけ）では書かない。【M5】`clear` になったときは、`addStars` した `progress`（★とスコア）と途中の回を**1回で**書く |
| 結果に着いた | `result` に変わったその場で `addRun` を1回だけ呼び、返った答えを画面が覚えて、結果の画面はそれを描く。**描くたびに `addRun` を呼ばない** |
| 一覧へもどる【M5】 | 途中の回を閉じない（`giveUp` も `addRun` もしない）。次に、その続きから始まる |
| 続きから | `play`・`stuck`・`over`・`clear` のどの局面からでも、その `state` をそのままプレイ画面に渡す。タイトルでは `data.mode` の回（なければ、もう1つのモードの回）、一覧ではそのモードの回【M5】。`result` の回は書かないので、読んだ回が `result` なら捨てる（`parse` は通す。続きとして見せず、`addRun` もしない） |
| 続きがあるのに新しく始める | **同じモードの**回が残っていれば、先に「おわる」で閉じて、かけらを足す（`phase` が `clear` なら `next` を1回 → まだ `result` でなければ `giveUp` → `addRun`）。それから、始める島と面（`island`・`stage`）を渡して `create` する。もう1つのモードの回には触らない【M5】。消した分のかけらは、なくならない（企画書7節） |
| 始めのアイテム | `Dopa.progress.startItems` の `count` 個ちょうどを、いつも `create` に渡す（`progress` もいっしょに）。選んだものが足りなければ `choices` の先頭（ハンマー）で埋め、多ければ切る。`addRun` の前と後の `startItems` をくらべ、選べる種類が増えたら、増えたものを次の回の選びにする。個数が増えたら、いま選んでいるものをもう1つ足す（Q-18） |
| 差し替え口 | `Dopa.ui.store` の読み書き先を、自己テストが作りものに差し替えられるようにする（ふつう・読むと例外・書くと例外・ない、の4つ）。本物の `localStorage` には触らない |

別のタブで同じゲームを開いたときは守らない（あとで書いたほうが残る）。

画面だけが覚え、保存しないもの【M3】（`Dopa.ui.saved`。`data` の外にあり、ページを開き直すと消える）：

| 名前 | 中身 |
| --- | --- |
| `news` | 続きがあるのに新しく始めて閉じた回の、かけらでできた模型の `key` の配列。結果の画面を通らず、まだ見ていないもの。タイトルと図鑑が「できたよ！」と見せる。図鑑を開くか、タイトルで見せたあと次の回を始めると空になる（D-056） |
| `unsaved` | さいごの書き込みに失敗していれば `true`。かけらが1個以上あるとき、タイトルに「ここでは とじると きえるよ」を出す |

音の設定（`sound`）は、振動の入切も兼ねる【M4】。形は変えない（振動だけの設定は持たない。D-058）。

クリア不能と保存【6回め】：`over` もほかの局面と同じに書き、続きから開くと、同じ「ここまで！」の札（もどせるなら、もどすも）が出る。アイテムで `over` になった回だけは、`state.history` の控えに `items`・`usedItem`・`saved`・`phase`・`history` も入る（D-053）。`over` でない回の控えにこれらがあるか、中身がおかしければ、その回だけを捨てる。`parse` は、`over` の回を、通常・ブロックが残っている・消し切っていない面のときだけ通す（本当に不能かは計算し直さない）。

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

全部クリアのお祝い【6回め】（企画書6節「全部クリアのお祝い」。両方のモード）：

- 画面の名前は `finale`（`listScreens()` に入れる。見本は `finale`・`finale:dopa`）。**流れ**：最後の面の評価の札 → `next` を渡して `result` にし、いつもどおり `addRun` と保存を済ませる → `view.result.cleared` が `true` なら `finale` → 結果。途中で閉じても、かけらも記録もなくならない（開き直すとタイトル）
- 画面全体が専用の絵で、盤と札は出さない。押せば、どこでも結果へ進む（出た直後の連打の守りは `timing.js` の `guard`）。押さなくても、しばらくで結果へ進む
- 出すのは `view.result`（面の数、評価の並び）と、`addRun` の `island.score`（島のスコア。11.5節）だけ。画面でくらべたり足したりしない。ドパモードは漢字と手数を出さない
- 途中で終わった回（`cleared: false`）には出さない。途中の面から始めた回でも、最後の面まで消し切れば出す

| 目印 | 中身 |
| --- | --- |
| `[data-finale]` | お祝いの画面の根もと。値は `view.mode`。中に、この回で消し切った面の数だけ `[data-grade]`（`view.result.grades` の順）と、`[data-score]`（島のスコア） |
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
| `[data-resume]` | タイトルと一覧の「つづきから」のボタン。値は残っている回のモード。途中の回があるときだけ作り、そのときの主ボタン（`data-primary`）になる（一覧は11.7節） |
| `[data-mode]` | タイトルのモードのボタン。押すと、そのモードの一覧へ行く（1回押し。途中の回は残る） |
| `[data-start-item]` | 通常の始めのアイテムの枠。値はいま選んでいるアイテムの `key`。`startItems().count` 個。選べるものが1種類だけのときは作らない |
| `[data-model="house"]` など | 模型1つ。`data-have`・`data-need` は、画面が見せ終えた（伸び終わった）ときに `Dopa.progress.view` と同じ値。できあがったら `data-done` を付ける。タイトル・結果・図鑑のどこでも同じ目印 |
| `[data-next]` | 次の目標までの残り。値は、いま作っている模型の `need - have`。全部できたら作らない |
| `[data-go]` | 画面を移るボタン。値は行き先（`title`・`map`・`again`・`album`） |
| `[data-beat]` | 新記録の印。値は `addRun` の `beats` の1つか、`island`（島の新記録。11.7節） |
| `[data-unlock]` | 模型ができて、もらえるもの。値は `models[].unlock` の `choice` か `count` |
| `[data-shards]` | 全部完成したあとの、かけらの合計 |
| `[data-new]` | 閉じた回でできて、まだ見ていない模型がある（`ui.saved.news`）。タイトルの図鑑の札（`[data-go="album"]`）と、図鑑のその模型の枠に付く。値はない |
| `[data-state]` | 図鑑の模型の枠。`done`（できた）・`now`（いま作っている）・`far`（まだ） |
| `[data-record]` | 図鑑の記録の1行。値は `clears`・`bestStage`・`bestStreak`・`normal`・`dopa`（モードごとの、全部の島のスコアの合計）・`shards`（かけらの合計）。0なら「まだ」と出す |
| `#app[data-growing]` | 結果の、模型の伸びを見せているあいだだけ |

見本の名前の正は `Dopa.ui.listPresets()`。企画書9節「画面一覧」の表と、そのほかに `play` の `rocket`・`streak`・`call`・`call-big`・`blocked`・`warn`・`over`・`over-item`、`finale`・`finale:dopa`、ステージ制の分（11.7節）がある。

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
| `node tools/boards.mjs --check` | `src/engine/boards.js` の全部の盤を、使っている面の条件（2.5節・11.2節）で確かめ、盤ごとに1行（id・大きさ・色の数・ブロックの数・`setups`・`par`・合否）を出す。通常の盤は、いちばん少ない手数の解き方（`[[id, x, y], …]`。できれば下ごしらえを先に済ませるもの）も1行出す（画面の見本と検証が使う）。1つでもだめなら終了コード1。`--pool` を付けると、材料の盤（`tests/helpers/pool.js`）を、作ったときの条件で確かめる | 【M1】（`--pool` は【M5】） |
| `node tools/boards.mjs --use` | `src/engine/boards.js` を、いまの `boards.islands` で使う盤だけに書き直す（材料から写す）。材料にない id は例外 | 【M5】 |
| `node tools/boards.mjs --make --seed N` | 材料の盤を作って解き、条件に合うものを選んで `tests/helpers/pool.js` に書き出す。同じシードなら同じファイルになる（探すのを打ち切るのは回数で決め、時間では決めない）。盤の形ごとの条件と数は、道具の中の `SETS`（8つの形、合わせて300） | M2 |
| `node tools/boards.mjs --make --only 面 --part k/K --work フォルダ` | 1つの形（`SETS` の名前）の候補探しを K 個に分けたうちの k 番め（1から）だけを回し、見つけた候補を作業フォルダに書く。`--part` を省くと、その形を全部回す。`--only` も省くと、全部を回して `--merge` まで行う。1つが、4並列で1分くらいまでになる大きさに分ける。途中で途切れても、終わった分は残る。もう書いてある分は、飛ばす | M2 |
| `node tools/boards.mjs --merge --work フォルダ` | 作業フォルダの候補を集めて並べ、形ごとの決まった数を選んで `tests/helpers/pool.js` に書き出す。分けた数・並列の数・回した順がちがっても、同じシードなら同じファイルになる。足りない分があれば、名前を出して終了コード1 | M2 |

`--dry` を付けると、`--merge` と `--use` は、結果だけを出してファイルを書かない。`--workers N` は並べて回す数（省くと CPU の数）。**島の盤を決める手順**：`--make` で材料を作る → `--check --pool` の表を見て選ぶ → `boards.js` の `ISLANDS` に id を書く → `--use` → `--check`。

ほかの道具とテストが使う関数（`export`。読み込んだだけでは何も動かない）【M1】：

```js
openBlocks(Dopa, board)   -> [id…]                     // いま出せるブロック
clearsAll(Dopa, board)    -> ok                        // 下ごしらえなしで消し切れるか（1つの順で決まる）
findSetups(Dopa, board, { max }) -> { setups, moves } | null   // 下ごしらえの最少の数と、その解き方。max 手以内になければ null
findFrontSetups(Dopa, board, setups) -> { moves } | null       // 始めに setups 手だけ続けて置き直せば、残りを途切れずに全部出せる解き方
randomOrders(Dopa, board, { n, seed }) -> { cleared, manyShare, meanOpen }   // でたらめな順に出して n 回
replay(Dopa, board, moves) -> board | null                     // 解き方を規則どおりに指していく（前の Dopa.engine.replay とは別のもの）
checkBoard(Dopa, kind, data, stages) -> [文字列…]               // 盤1つの、条件に合わないところ。stages は置ける面の条件（省くと、使っている面）
checkAll(Dopa, boards, problemsOf) -> [{ kind, data, problems }] // 全部の盤。id の重なりと、反転・色の入れ替えで同じ盤（lookOf）も見る
useBoards(pool, islands) -> { boards, source }                 // --use の中身（ファイルは書かない）
```

- `moves` は `[{ id, to: { x, y } }, …]`（出す手も入る）。`Dopa.board.move` に順に渡せば、同じ結果を確かめられる
- `findSetups` の探し方は2.5節の幅優先。盤の数の上限で打ち切ったときは、数を答えずに `null` を返す（その盤は入れない）
- `randomOrders`：いま出せるブロックから同じ確率で1つ選んで出す、を消し切るか出せるものがなくなるまでで1回。1個出す直前ごとに1つの場面と数え、`manyShare` は n 回の全部の場面のうち、出せるブロックが `boardGen.dopa.manyOpen` 個以上あった割合、`meanOpen` は出せるブロックの数の平均、`cleared` は消し切った回数。k 回め（0から）の乱数のシードは `seed + k`

### `Dopa.sim`（M2）

```js
Dopa.sim.playBoard({ board, player, seed }) -> { moves, setups, cleared, bestStreak }   // 盤1つを、持ち手数なしで（I5）
Dopa.sim.playOne({ seed, mode, player, island, stage }) -> { seed, mode, player, cleared, stage, movesUsed, movesLeft, bestStreak, score, shards, ended, log }
Dopa.sim.many({ n, mode, player, island, stage, seedFrom }) -> [summary]
Dopa.sim.stats(rows) -> { n, clearRate, bestStreakMean, movesMean, stageMean, scoreMean, shardsMean, unfinished, gradeShares }
```

- 【M5】`island`・`stage` は、`create` にそのまま渡す（省くとどちらも1。通常で6を渡すと後半だけの回になる）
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

### `tools/sim.mjs`（I1〜I7 を測る。【M5】の形）

番号・条件・目標の正は企画書10節（`tests/static/guards.test.js` が見くらべる）。全部合格で終了コード0、1つでも外れたら1。

| 番号 | 測り方 |
| --- | --- |
| I1 | 入っている盤の全部を `checkAll` で確かめ、盤の数が面の数と同じこと |
| I2 | ドパモードの盤を、盤ごとにでたらめな順で（`randomOrders`）と、島ごとに10面を通して（`player: 'random'`） |
| I3・I4・I7 | 島ごとに、1面めから10面を通した回で測る（失敗してもやり直さない。アイテムは始めのハンマーだけ）。I3 には、半分ごとの割合を目標なしでそえる：前半は、通しの回のうち6面めに着いた割合。後半は、6面めから始めて（`stage: 6`）10面めまで消し切った割合 |
| I5 | 入っている通常の盤の1つずつで、`playBoard` の置き直しの数をくらべる |
| I6 | 全部の島の通しの回の、消し切った面の評価。**やさしく作る1・2・5・9面め（紹介と息抜き）は数えない**（D-080(1)）。10面とも数えた割合も、目標なしでそえる |

引数：`--quick`（粗く早く）、`--n`（回数）、`--only I1,I3`（出すものだけ選ぶ。測るのは全部）、`--rate 1.15`（面の手数の倍率を仮に変えて測る。`config.js` は変えない）、`--workers N`（並べて回す数。結果は変わらない）。I7 の「難しい面は8と10」と I6 の「やさしい面」の番号は、どの島でも同じ（stage-plan.md 6節の流れ）。

## 10. 変えるとき

この約束を変えるときは、PM の承認が要ります（`CLAUDE.md`）。変えたら、この文書と `docs/decisions.md` の両方を直してから、エンジンとUIの担当に伝えます。

## 11. ステージ制【M5】

企画の正は `docs/stage-plan.md`、細部の決定は `docs/decisions.md` の D-061〜D-093（半分とセーブポイントは D-068、ステージの スコアは D-069、その細部は D-070。印は【T-510】。面を選ぶ画面の一覧は D-074・D-075。印は【T-512】）。**この節の「島」は、10面のまとまりのこと。画面には「ステージ 1」と出し、「しま」「ちず」の字は出さない**（コードの名前 `island`・`map` はそのまま）。「一覧」は画面 `map` のこと。書いていないこと（規則、イベント、手数、れんぞく、評価、スコア、警告、クリア不能、演出の口、保存の形）は、2〜9.5節にある。

### 11.1 島と面の決まり `Dopa.config.islands`

```js
Dopa.config.islands = [
  {
    key: 'start', label: 'ステージ 1',          // 【T-512】画面に出す名前。両方のモードで同じ
    normal: [{ w: 5, h: 6, colors: 3, setups: [1, 1], walls: [0, 0] }, /* 10面 */],   // その面に置く盤の条件
    dopa:   [{ w: 5, h: 6, colors: 3, setups: [0, 0], walls: [0, 0] }, /* 10面 */],
  },
  { key: 'wall', label: 'ステージ 2', /* 同じ形。行は下の表【T-507】 */ },
  { key: 'rainbow', label: 'ステージ 3', /* 行に rainbow が増える。表は11.10節【T-514】 */ },
]
Dopa.config.islandsSoon = ['ステージ 4']   // 次に出すと決めたステージの名前だけ（多くて1つ。D-090(2)【T-521】）。一覧に薄く1行出すだけ
```

- 入れるのは**できている島だけ**。画面は `islands` の長さで、次の島があるかを見る
- 【T-512】`islandsSoon` を読むのは一覧だけ。エンジンの `map`・`create`・保存は見ない。島ができたら `islands` に足して、ここは次の1つに書きかえる（決めていなければ空の配列）。名前は、`islands` から続けて「ステージ 1」から順の番号になる。画面は、名前を番号から組み立てない
- 1島の面の数は、`normal`・`dopa` の配列の長さ（どちらも10）。10 を画面やエンジンに直書きしない
- 【T-510】`Dopa.config.halfStages = 5`：半分の面の数。**半分の始め**は、`(stage − 1) % halfStages === 0` の面（いまは1と6）。**セーブポイント**は、通常の、1面めでない半分の始め（6）。5 と 6 を画面やエンジンに直書きしない。1島の面の数は `halfStages` で割り切れること

島2（`wall`）の行【T-507】。`setups`・`walls` は幅のまま書く（選んだ盤の数に縮めない）。島1の行は変えない。表のすぐ上の目印は、テストが表を読むためのもの（11.11節）：

<!-- stage-table: wall -->
| 面 | 大きさ・色 | `setups` | `walls` | 役目 |
| --- | --- | --- | --- | --- |
| 1 | 5×6・3 | [1, 1] | [2, 2] | やさしい（かべの紹介） |
| 2 | 5×6・4 | [2, 2] | [2, 3] | やさしい |
| 3 | 6×7・3 | [2, 3] | [3, 4] | ふつう |
| 4 | 6×7・4 | [2, 3] | [3, 4] | ふつう |
| 5・9 | 5×6・3 | [0, 0] | [2, 4] | 息抜き |
| 6 | 6×7・4 | [3, 3] | [3, 5] | ふつう |
| 7 | 6×7・3 | [3, 3] | [3, 5] | ふつう |
| 8 | 6×7・4 | [4, 4] | [3, 6] | 難しい |
| 10 | 6×8・4 | [4, 5] | [4, 6] | 山場 |
| ドパモード 1・2 | 5×6・3 | [0, 0] | [1, 2] | 紹介 |
| ドパモード 3〜10 | 5×6・3 | [0, 0] | [2, 4] | — |

### 11.2 盤の割り当てと、盤の形

```js
Dopa.boards.islands = [{ normal: ['n004', /* 10個 */], dopa: ['d006', /* 10個 */] }, …]   // config.islands と同じ順・同じ数
```

- **面ごとに盤は決まっている**。何度遊んでも、同じ面は同じ盤・同じ向き・同じ色。`create` は盤を引かず、反転も色の入れ替えもしない（変えたい向きと色は、道具が盤のデータに焼き込む）
- 1つの盤を2つの面で使わない。`Dopa.boards` に入っている盤は、どれもちょうど1つの面で使う。使わない盤は `tests/helpers/pool.js`（かべの盤は `pool-wall.js`【T-507】。2.5節・11.9節）

盤のデータ（2.5節）に足す項目。**ない盤では省く**：

| 項目 | 中身 | いつ |
| --- | --- | --- |
| `walls` | かべのマス `[[x, y], …]`（上から下、左から右の順） | T-506 |
| 色 `'rainbow'` のブロック | にじ。`config.colors` には入れない（出口を持たない）。どの色の出口からでも出られる。決まりは11.10節 | T-513 |
| `blocks[i][5]` | ブロックの印。`{ ice: 3 }`（こおり。あと何個消えると、とけるか）、`{ key: true }`（かぎ） | 島4・島5（同上） |
| `doors` | とびらのマス `[[x, y], …]`。閉じているあいだは、かべと同じ | 島5（同上） |

`walls` の持ち方（【T-506】。かべは**盤が持つ**。画面・保存・道具が、盤 id から引き直すことはしない）：

| 場所 | 形 | かべがないとき |
| --- | --- | --- |
| 盤のデータ（`Dopa.boards`） | `walls: [[x, y], …]` | 項目を付けない。空の配列が来たら、ないのと同じに扱う |
| `Dopa.board` の board（3.1節）・`state.board`・取り消しの控えの盤 | `walls: [{ x, y }, …]`（データと同じ順。`flip` では `x` だけを裏返し、並べ直さない） | **項目を付けない**（空の配列も付けない）。読む側は、項目がなければかべなしとみなす |
| `view.board` | `walls: [{ x, y }, …]` | **いつも配列**（空） |

- 島1の `state`・保存・イベントは、いまと1文字も変わらない。だから `STATE_VERSION` は5、`format` は2のままで、試遊の版の保存も読める
- 盤を写すとき（置く・出す・壊す・解く）は、ブロックだけを替え、`walls` はそのまま引き継ぐ。1手で `walls` が変わることはない
- `boards.js` の1行には、かべを5つめの組として足す（1マスが2文字。`x`・`y`）。かべのない盤には足さないので、いまの20行は変わらない。`tests/helpers/pool.js` は、盤の行を変えずに、読み込む所だけを同じ書き出し（`sourceOf`）にそろえる

### 11.3 かべの決まり【T-506】

動き：

- かべのマスには、ブロックが重ならない。引いて通ることも、またぐことも、出るときに通ることもできない。動かない、壊れない、増えない
- アイテムの範囲に入ってもよい（かべの向こうのブロックも壊れる。ロケットもバクダンも、かべで止まらない）。`area` は、かべがあっても同じ四角。かべのマスを選んでもよく、範囲に壊れるブロックがなければ、今までどおり `noTarget`（ハンマーでかべを選んだときも）
- 「通れないマスか」は、規則の層の1か所（`Dopa.board` のマス目）で決め、`reach`・`path`・`exitFrom`・`move`・`tap`・自動プレイ・道具がみな同じものを読む。判定だけは、自分のマス目（ビット）に、同じ `board.walls` を写す
- じゃまなブロック（`blockers`）：かべを通る道は数えない。盤の外と同じに、道にならないマスとして扱う。かべのせいで道が1本もなければ、空の配列（例外にしない）。解ける盤なら、必ず1つ以上ある

形の確かめ（`Dopa.board.problems` が言うもの）：`walls` が `[x, y]` の整数の一覧でない、盤からはみ出している、同じマスが2つある、ブロックと重なっている、**出口に接するマス**にある。出口に接するマスとは、出口のある辺の、盤のいちばん端の1列のうち、出口の幅のマス（`['red', 'top', 1, 2]` なら `(1, 0)` と `(2, 0)`）。

盤の条件（2.5節の表に足す。`checkBoard` が見る）：かべの数が、その面の `config.islands` の `walls` の幅に入る（材料の盤の条件 `SETS` には `walls` がないので、0個とみなす）。どの盤も、アイテムなしで解ける（`setups` は、かべのある盤での最少の数）。同じ盤かどうか（`lookOf`）も、かべまで入れて見る。

保存：`state.board` は `walls` ごと書く。読むときは、その面の盤（`fromData` したもの）の `walls` と、並びも入れて同じでなければ、その回を捨てる（あるはずのかべがない・ないはずのかべがある・場所が違う）。ブロックがかべに重なっている回も捨てる。取り消しの控えの盤も、同じに確かめる。

クリア不能の判定（`Dopa.judge`。**まだできるのに終わらせない**が、いちばん大事）：

- 3.3節の決め方の表・`need`・`helps`・上限（`judge.deep` 3、`judge.boards` 300）は、かべがあっても**そのまま使う**。「ブロックが減って、できなくなることはない」も「出せるものは先に出してよい」も、動かないかべでは変わらないため。変えるのは、マス目の作り方の2つだけ：
    1. 空きマスから、かべのマスを除く
    2. **ブロックが置けるマスと出口の前のマスは、同じ種類（色と大きさ）の1個からでなく、盤のブロックの1個ずつから集める**。「ほかのブロックがなければ（かべはある）そこへ行ける所」（`Dopa.board.reach` をそのブロックだけの盤で呼んだもの）を、同じ種類のどのブロックの分も合わせたもの。もう集めた所にいるブロックは、呼び直さなくてよい
- 2 がいるわけ：いまのコードは、種類ごとに1個めのブロックからだけ集めている。かべで分かれた盤では、向こう側にいる同じ種類のブロックのマスと出口が抜け、「出られない」と読んで、まだできる回を終わらせる
    - 例1（**アイテムなしで解ける、正しい盤でも起きる**）：5×6、赤の出口が `['red', 'top', 0, 3]`、かべが `x: 1` の `y: 1`〜`5`、赤の 1×2 が `(0, 4)` と `(2, 4)`。それぞれまっすぐ上がれば2手で消し切れるのに、手数2・アイテムなしで `false` になる
    - 例2（アイテムがいる形）：5×6、赤の出口が `['red', 'bottom', 0, 2]`、かべが `y: 2` の横1列、赤の 1×1 が `(0, 0)` と `(4, 5)`。手数1・ハンマー1つなら、下を出して上を壊せば消し切れるのに、`false` になる
- 答えの形も変えない。`false` は確かに言えるときだけで、分からない・打ち切ったときは `null`（エンジンは `true` と同じに扱い、続けられる）。**かべがあるからという理由だけで、いつも `null` にしない**（「ここまで！」が出なくなる）

### 11.4 `Dopa.engine` の変わる所

| 名前 | 中身 |
| --- | --- |
| `create({ island })` | 島の番号（1から）。範囲の外か、省いたときは1 |
| `create({ stage })` | 始める面（1から）。ドパモードは、どの面でも効く。通常は、**半分の始め（1か6）だけ**効き、ほかは1に丸める【T-510】。範囲の外は1。どの面から始めても、アイテムは始めの数、れんぞくは0から。着いた面かどうかはエンジンでは見ない（画面が、11.5 の `open` の面だけを渡す） |
| `create({ from })` | 見本だけ（3.2節）。`from.stage` はどちらのモードでも効く。`from.boards` に名前を書いた面だけ、島の盤の代わりにその盤になる |
| 乱数 | `create` では引かない。引くのは、評価でもらうアイテムの種類だけ |
| `state` | `island` が増える。`STATE_VERSION` は5。前の版の途中の回は読まない |
| `view` | `island`（番号）・`islandLabel`・`islands`（できている島の数）が増える。`stage`・`stages` は、島の中の 1〜10 と 10 |
| `view.clear` | `stars`（1〜3）・`crown`（真偽）が増える。`stageRated` のイベントにも同じものが入る |
| `view.result.restart` | 【T-510】失敗したとき、始め直す面。通常で `cleared` が `false` なら、終わった面と同じ半分の始め（1〜5面めなら1、6〜10面めなら6）。クリアした回とドパモードは `null`。画面はこの面を、同じ `island` といっしょに `create` へ渡すだけ（自分で計算しない） |
| `stageStarted` の `save` | 【T-510】`next` でセーブポイントに入ったときだけ `save: true` が付く（通常の6面め）。ほかの面とドパモードでは、項目ごとない。「セーブ！」の知らせはこれで出す |
| `next` | 島の最後の面のあとは、前と同じに `result`（`cleared: true`）。次の島へは、エンジンは進まない（画面が新しく `create` する） |
| `giveUp` | 前と同じ。使うのは、`stuck`・`over` で終わるときと、残っている回を閉じるとき |

途中の面から始めた回（ドパモードと、通常の6面めから）の `view.result.grades` は、始めた面からの分だけ入る（`finale` は、もうこの並びを描ける）。

### 11.5 ★・スコアと進み具合 `Dopa.progress`

```js
progress = {
  shards,
  records: { clears, bestStage, bestStreak },   // 記録。通常だけ（8節）
  stars: { normal: [[2, 3, 0, …10個], …島の順], dopa: [[…], …] },   // 0 まだ ／ 1〜3 ★の数 ／ 4 ★3つとかんむり
  scores: { normal: [[…]], dopa: [[…]] },   // 【T-510】面ごとの、いちばんよかったスコア。形は stars と同じ。0 まだ
  shown: { normal: [[…]], dopa: [[…]] },    // 【T-510】前にその島をクリアしたときの scores の写し（「上がった面」をくらべる相手）。0 まだ
}

Dopa.progress.addStars(progress, state) -> { progress, stars, crown, better,    // state は phase が clear のもの
                                             score, scoreBetter, islandScore }   // 【T-510】
Dopa.progress.addRun(progress, state) -> { progress, gained, steps, beats, island }   // island は【T-510】。結果に着いた回でなければ null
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
- `addStars` は、面を消し切ったその場（`clear` になった `apply` のすぐあと）に1回。前より低ければ変えない。同じ `state` で何度呼んでも同じ結果。`better` は、前より上がったか。返る `stars`（1〜3）・`crown` は、残っている最高ではなく、**その面でいま取った分**。`clear` でない `state` では何も変えず、`stars` は0、`crown` と `better` は `false`
- 島 k が `open` なのは、k が1か、同じモードの島 k−1 の10面めが済み（1以上）のとき。★の数では止めない
- 面の `open`：ドパモードは、開いた島の1面めと、前の面が済んだ面。通常は「そこから始められる」の意味で、開いた島の1面めと、セーブポイント（前の5面めが済んだとき）だけ【T-510】（T-502 では1面めだけ）
- 【T-510】`save` は、その面がセーブポイントか（通常の6面めなら、着く前から `true`。ほかの面とドパモードは `false`）。旗が立っているかは `save && open`。**そのための保存は増やさない**（5面めの★から分かる）
- 【T-510】**スコア**（D-069）：面のスコアは `view.clear.score`。`addStars` は、★とスコアを**別々に**くらべて、高いほうを残す（★が同じでもスコアだけ上がることがある）。返る `score` はその面でいま取った分、`scoreBetter` は前より上がったか、`islandScore` は足したあとの島のスコア（同じ `state` で何度呼んでも同じ）。`clear` でない `state` では `0`・`false`・`0`
- 【T-510】**島のスコア** ＝ その島の面の `scores` の合計。やり直しても、後半だけ遊んでも減らない
- 【T-510】`addRun` の `island`：`stages` は島の全部の面の、いま残っている最高（この回で遊んでいない面も）。`up` は `scores` が `shown` より上で、`shown` が0でない。`before` は `shown` の合計。`record` は `score > before` で、`before` が0でない（はじめてのクリアでは、`up` も `record` も付けない）。`gold` は10面とも★3つ。**島をクリアした回だけ**、くらべたあとに `shown` をいまの `scores` に置きかえる。失敗した回では `up`・`record` はみな `false` で、`shown` は変えない（途中で上がった分は、次にクリアしたときに印が付く）
- 回のスコア（`view.score.run`・`view.result.score`）は、エンジンと自動プレイだけが使い、画面には出さない。図鑑の記録は `view(progress).scores`
- `cleared` は、面なら済み、島なら10面めが済み。`gold` は、10面とも3以上
- `now`：通常は、開いた島でまだ `cleared` でないものの、`open` でいちばん先の面（5面めが済んでいれば6、まだなら1）【T-510】。ドパモードは、`open` でまだ済んでいない、いちばん先の面。全部済んでいれば、最後の島の1面め
- `stars` の長さが島の数や面の数と合わない・中身が0〜4の整数でないときは、そこだけ0にする（島が増えても前の★が残る）。これをするのは `cleanStars` の1か所で、`addStars`・`map`・`save.js` がみな使う
- `addRun`（かけらと記録）は、前と同じに、回の終わりに1回だけ。`records.bestStage` は通しの番号（(島 − 1) × 10 ＋ 面）、`clears` は通常で島をクリアした回数（後半から始めた回も数える）

### 11.6 保存

形と、画面とのつなぎは8節。ここは、読むときの確かめ方と、前の形からの引き継ぎ。

- キーは `dopablock.v1` のまま。`format` が1の保存からは、**`shards`・`sound`・`startItems` だけ**を引き継ぎ、記録・★・途中の回は始めの値にする（`broken` は `false`）
- `format` 1 に途中の回（`run`）があれば、**そこで消した分のかけらを、読んだときに1度だけ `shards` に足す**（D-071(3)）。足す数は、前の版が「おわる」で足していた数と同じ：`run.shards.run` に、`phase` が `clear` でなければ `run.shards.stage` を足したもの。`result` に着いた回、前の版（`state.v` が4）でない回、こわれた回は0（確かめ方は11.8節）。足した数が整数の範囲をこえるときも足さない。回は残さず、次に書くと `format` 2 になるので、2度は足されない。記録（`records`）には入れず、これで模型ができても「できたよ！」は出さない（D-072(2)）
- 途中の回（`runs`）は、モードごとに別々に確かめ、だめなほうだけを `null` にする。確かめること：`state` の版（`STATE_VERSION`。いま5）、入っているモードが合う、`island` が範囲の中、**面ごとの盤の割り当て（`state.boards`）が、いまの `boards.islands` と同じ**（盤を入れ替えた版で合わなくなった回は捨てる。色の入れ替えの入った回も捨てる）、いまの盤と控えの盤が、その面の始めの盤から動いたか減っただけの形（出口が同じ、重ならない、はみ出さない。かべも比べる【T-506】。11.3節）、局面と手数・評価・終わり方が合う、控え（8節）
- `mode` が読めなければ `null`
- 【T-510】`progress.scores`・`shown` のない `format` 2 の保存（T-502 の形）も読め、そこだけ0から始まる。`format` は2のまま（まだ外に出していない）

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
- 主ボタン（いちばん下に固定）：輪が途中の回の面にあれば「つづきから」、ほかは「はじめる」。小さい字は「6めんめ」。2つ以上の島が開いていれば「ステージ 2・1めんめ」【T-508】
- 途中の回があるのに新しく始めるときは、11.6節の「新しく始める」のとおり（前の回を閉じて、かけらを1度だけ足す）。輪の場所は保存しない
- 開いたとき `data-ring` の面が見える所にある。【T-521】輪のあるステージが、名前から下の段まで全部見える所から始める（いちばん上のままで全部見えるなら、いちばん上。見えないなら、その下の段の終わりが見えるところまで動かす。ステージ1つが一覧の高さに入らないときは、輪の面が見えることを先にする）。スクロールするのは一覧の中だけ（`data-allow-scroll`）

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
| `[data-wall-note]` | 「かべは とおれないよ」。島2の1面めで、まだ1手も動かさず、何も消していないあいだ（`view.moves.used` も `view.shards.stage` も0。タップとアイテムは手数に数えないため）だけ、れんぞくの数字の場所に出る。数字が出るときは必ず消えている。盤は動かない。押せない・止めない（T-508） |

見本：`map`（始めたばかりの通常）・`map:normal`（途中の回あり）・`map:dopa`（途中まで）・`map:save`（5面めまで済んで、途中の回なし）・`map:full`（全部★3つ）を T-503 で、`map:pick`（8面めの途中で、上の段の面を押したところ）を T-512 で、`play:save`（「セーブ！」が出ているところ）・`result:miss-front`（前半で失敗）を T-504 で、`play:wall`・`play:wall-dopa`・`map:two`（ステージが2つ開いた形）を T-508 で足す。`result:up`（2回めのクリア。上がった面と新記録）・`result:gold`（10面とも★3つ）を T-511 で足す。

URL の引数は変えない（島を直接開く引数は作らない。見本で開く）。

### 11.8 前の形から残したもの

T-505 で、前の8面・5面の回、`Dopa.engine.replay`、`data.run`、`records.bestScore`、`config.runs[].stages`、`config.boardGen.count`、`dist` の中の使わない盤を消した。`parse` は、保存の中にこれらがあっても読み飛ばす。

**消さないもの**（D-072(1)）：`format` 1 の途中の回のかけらを足すこと（11.6節）。前の盤はもう入っていないので、**盤を見ずに**確かめる：版（`v` が4）、`mode`・`phase` が知っている値、かけらの数（`shards.run`・`shards.stage`）が0以上の整数で、前の形の1回で取れる数をこえないこと（通常は `run` 1224・`stage` 48、ドパモードは 600・30。`save.js` の `OLD_RUN`）。通れば前と同じ数を足し、通らなければ0（もとの `shards` は残る）。盤が見つからないという理由だけで0にしない。島の番号が付いた版4の回（作りかけの版だけが書いた形）も、同じに足す（D-080(3)）。

### 11.9 道具と自動プレイ

道具・自動プレイ・`tools/sim.mjs` の測り方は9.5節。ここは、これから足す分。

- `playBoard` と、`tools/boards.mjs` の `openBlocks`・`findSetups` などは、かべのある盤でも同じに動く（盤を写すときに `walls` を落とさない）

**かべの盤**【T-507】（D-066(3)・D-082）：

- **もとの盤**：`tests/helpers/pool.js` の300のうち、島1の20盤を除いたもの。大きさと色の数が同じなら、面の形（もとの下ごしらえの数）は問わない。ブロックを0〜2個はずし、残ったブロックと出口に接するマスを除いた空きマスに、かべを置く。反転・色の入れ替え・ブロックの移動はしない（だから、出口が同じで、ブロックが全部もとの盤にあることで、もとの盤が1つに決まる）。下ごしらえの数は、置いたあとに解き直す
- **書き出し先**：`tests/helpers/pool-wall.js`（新しいファイル。書き方は `sourceOf` と同じ）。`pool.js` は1文字も変えない。ゲームに入るのは、`--use` が `boards.js` に写した20盤だけ
- **id**：通常 `n301`〜、ドパモード `d301`〜（形の順、その中は選んだ順）。`n204`〜`n300`・`d106`〜`d300` は空けておく。`n9xx` はテストの中だけで使う。にじは `n501`〜・`d501`〜。**3けたの空きが足りないので、次の種類は `n1001`〜・`d1001`〜 から**（種類ごとに 1000 ずつ。`MADE` の `firstId`）【T-517】
- **使い方**：`--walls` を足す。`--make --walls`・`--merge --walls`・`--check --walls` は、`pool-wall.js` を相手に、`--make`・`--merge`・`--check --pool` と同じことをする（`--only`・`--part`・`--work`・`--seed`・`--dry`・`--workers` も同じ。形の名前は「かべ1」「かべド」のように、いまの8つと分ける）。`--walls` のない使い方は、結果もファイルも変わらない。`--use` は、材料を `pool.js` と `pool-wall.js` の両方から探す
- **候補の条件**（形ごと。2.5節・11.3節の表のほかに）：通常は、(1) 始めに下ごしらえを全部済ませれば、残りを途切れずに出し切れる（`findFrontSetups` が `null` でない。これが「さいこー！」を取れる盤）、(2) `playBoard` を目先・2手先のどちらでもシード1〜80で回して、1回も置き直しの上限（60手）に着かない。残すのは、1つのもとの盤から3枚まで、形ごとに通常20枚・ドパモード40枚くらいまで（足りない形は、あるだけ）
- **`--check --walls` の表**：盤ごとに、いまの行に加えて、もとの盤・かべの数と、通常では、その盤1枚だけをアイテムなしで遊んだとき（手数は面と同じ ×`movesRate`）の、目先・2手先それぞれの「クリアの割合」と「「すごーい！」以上の割合」。1枚だけで遊ぶには、道具の中で読み込んだ `config.islands`・`boards.islands` を、1面だけの島に差しかえて `Dopa.sim.many` を呼べばよい（`sim.js` は変えない）
- **`loadPoolEngine()`**：いまと同じ、材料の300盤と**島1だけ**の世界にする（`config.islands`・`boards.islands` とも島1だけ。`pool-wall.js` は混ぜない）。規則・判定のテストが引く盤を変えないため。島が全部ある本物は `loadEngine()` で見る

### 11.10 にじの決まり【T-513】（盤と島3は【T-514】、画面は【T-515】）

細部の決定は D-086。**にじは、出口が増えるだけのブロック**。大きさ・動き方・じゃまのしかた・アイテムの当たり方・手数・れんぞく・点・かけらは、ほかの色と同じ。

```js
Dopa.config.rainbow = { key: 'rainbow', label: 'にじ', mark: '∩' }   // colors とは別。mark は、画面が絵を選ぶ目印
```

持ち方：盤のデータ・`board`・`state.board`・保存・イベント・`view` のどれでも、ブロックの `color` が `'rainbow'`。出口の `color` にはならない。盤の色の数（`exits.length`）にも数えない。`view` の `mark` は `config.rainbow.mark`。盤の1行（`boards.js`）では、色の頭文字に `n` を使う（`r` は赤）。

出口の選び方（規則の層の1か所で決め、`reach`・`exitFrom`・`move`・`tap`・`blockers` が同じものを読む）：

| こと | 決まり |
| --- | --- |
| 出られる出口 | 盤の出口の全部。幅が収まること・辺に着いていることは、ほかの色と同じ。その色のブロックが残っているかは関係しない |
| `reach` の `exit` | どれか1つの出口の前なら `true`（形は変えない） |
| `exitFrom(board, id, at, side)` | `side`（`'top'` など）を足せる。その辺の出口の前なら、その出口。省くと、上 → 右 → 下 → 左で先に当てはまるもの。にじでは、返す形に出口の色 `exit` が付く：`{ side, out, exit: 'red' }`。ほかの色では、いまと同じ `{ side, out }` |
| `move(board, id, to, side)`・操作の `side` | 同じ。角（出口が2つ接するマス）で、押した辺から出すために、画面が渡す。`to` がその辺の出口の前でなければ `unreachable`。省いてよい。にじでなくても渡してよい（結果は同じ） |
| `tap` | `steps` がいちばん少ない、出口の前のマスへ走って出る（どの色の出口でもよい）。そのマスが2つの出口の前のときも、別々のマスが同じ近さのときも、出る辺が 上 → 右 → 下 → 左 の順で先のもの（同じ辺なら、先に見つけたもの。D-086(2)） |
| じゃまなブロック | 全部の出口への道をくらべて、3.1節の順でいちばんよい1本 |
| `blockOut` | `color` は `'rainbow'`、`side`・`out` は出た出口、`exit` は出た出口の色 |

- **出せるものは先に出してよい**も、詰まないことも、そのまま成り立つ：出ても場所が空くだけで、出口はなくならず、どの出口から出ても残る盤は同じ。だから、出口の選び方は、解けるか・手数・評価に関係しない（`side` の違いは見た目だけ）
- 判定（`Dopa.judge`）の決め方・上限は変えない。変えるのは、ブロックの種類の番号だけ：いまは「`config.colors` の何番め × 大きさ」で、表の大きさ（`CODES`）も色4つ分。**にじを5番めの色として数え、表も5つ分に広げる**。どちらかを忘れると、例外は出ずに、まだできる回を終わらせる（11.3節の「いちばん大事」）。にじと、同じ大きさのほかの色は、別の種類
- `problems` が言うもの（足す分）：出口の色がにじ、どの出口にも収まらないにじ。「出口のある色のブロックが1つ以上」は、にじを数えない（どの色も、にじでないものが1個はいる）
- 保存：形は変えない（`color` の値が増えるだけ）。`STATE_VERSION` 5・`format` 2 のまま。始めの盤と色までくらべる確かめ（`isBoardFrom`）も、そのまま効く
- 自動プレイ（`Dopa.sim`）・`findSetups` などは、`reach` の `exit` を読むだけなので、変えない
- `lookOf`（同じ盤か）は、にじを、どの出口の色とも別のものとして書く。反転・色の入れ替えで、にじは、にじのまま

島3の行（`key: 'rainbow'`、名前「ステージ 3」）【T-514】。行に `rainbow: [少ない, 多い]`（にじの数の幅）を足す。**項目がなければ0個**（島1・2の行には足さない）。`checkBoard` が数を見る：

<!-- stage-table: rainbow -->
| 面 | 大きさ・色 | `setups` | `rainbow` | `walls` | 役目 |
| --- | --- | --- | --- | --- | --- |
| 1 | 5×6・3 | [1, 1] | [1, 2] | [0, 0] | やさしい（にじの紹介） |
| 2 | 5×6・4 | [1, 2] | [1, 2] | [0, 0] | やさしい |
| 3 | 6×7・3 | [2, 3] | [1, 2] | [0, 0] | ふつう |
| 4 | 6×7・4 | [2, 3] | [1, 2] | [0, 0] | ふつう |
| 5・9 | 5×6・3 | [0, 0] | [2, 3] | [0, 0] | 息抜き |
| 6 | 6×7・4 | [3, 3] | [2, 3] | [2, 4] | ふつう |
| 7 | 6×7・3 | [3, 3] | [2, 3] | [2, 4] | ふつう |
| 8 | 6×7・4 | [4, 4] | [2, 3] | [3, 5] | 難しい |
| 10 | 6×8・4 | [4, 5] | [2, 3] | [3, 6] | 山場 |
| ドパモード 1・2 | 5×6・3 | [0, 0] | [1, 2] | [0, 0] | 紹介 |
| ドパモード 3〜10 | 5×6・3 | [0, 0] | [2, 3] | [0, 2] | — |

にじの盤の作り方と道具（11.9節の「かべの盤」と同じ。ちがう所だけ）【T-514】：

- **もとの盤**：材料の300のうち、島1の20盤と、**島2の20盤のもとの盤**を除いたもの。ブロックを0〜2個はずし、残りから決まった数を選んでにじに替え（場所と大きさはそのまま）、面によって、空きマスにかべを置く。どの色も、にじでないブロックが1個は残るようにする。もとの盤は、にじのブロックだけ色を見ずに（場所と大きさで）くらべて、1つに決まる
- **書き出し先**：`tests/helpers/pool-rainbow.js`。id は通常 `n501`〜、ドパモード `d501`〜
- **使い方**：`--make`・`--merge`・`--check` に `--rainbow`（`--walls` と同じ使い方。いっしょには付けない）。`--use` は、3つの材料の全部から探す。候補の条件（「さいこー！」が取れる・60手に着かない）も同じ
- **`--check --rainbow` の表**には、にじの数、始めにすぐ出せるにじの数、「にじをもとの色にもどしたときの下ごしらえの最少の数」（同じ数で解けなければ、そう書く）も出す

画面【T-515】：

- 引いていて、角で外へ押したら、押している辺を `{ type: 'move', id, to, side }` で渡す。その辺の出口があるかは `exitFrom(board, id, at, side)` に聞く。離しただけのときは `side` を付けない
- 光る出口（いまの `.lit`）：見せているマスから出られる出口の全部。外へ押しているあいだは、その辺だけ
- 出たときにはねる出口・輪・光の玉の色は `blockOut.exit`（なければ `color`）。砕けるかけら（アイテムで壊したときも）は、4色を順に使う。数・大きさ・時間・音は変えない

| 目印 | 中身 |
| --- | --- |
| `[data-block]` の `data-color` | `rainbow` |
| `[data-rainbow-note]` | 「にじは どこからでも だせるよ」。`rainbow` の数の上が1以上の、はじめての面（いまは島3の1面め）だけ。出る・消える決まりは `[data-wall-note]` と同じ |

見本：`play:rainbow`・`play:rainbow-dopa`・`play:rainbow-wall`（`docs/backlog.md` T-515）。

### 11.11 ステージを足す仕組み【T-517〜T-519】

次のステージを、少ない手作業で、まちがえずに足すための道具の約束。手順は `docs/add-stage.md`（PO。T-520）。ここは道具とテストの形だけ。決定は D-091〜D-093。

**面の表は、書く所が2つだけ**【T-517】：

| 所 | 役目 |
| --- | --- |
| この文書の表（目印 `<!-- stage-table: 島の key -->` のすぐ下） | 決めたこと。PM が、盤を作る前に書く |
| `Dopa.config.islands` | 道具・エンジン・画面・材料のテストが読む、元 |

- `tests/engine/config.test.js` が、2つを1行ずつくらべる（どちらかだけ直すと落ちる）。**`tools/boards.mjs` の組と、材料のテストは、`config.islands` から読む**（数を書き写さない）。島2から先は、表のない島があっても落ちる。島1の行は表にせず、テストに書いたまま（もう変えない）
- 表の読み方：1列めは面（`1`、`5・9`、`3〜10`。`ドパモード` で始まれば、ドパモードの面）。「大きさ・色」は `横×縦・色の数`。**見出しが `` ` `` で囲まれた列は、その名前の項目**で、中身は `[少ない, 多い]`。列がなければ、config の行にも項目を付けない（`walls` は、いつも書く）。「役目」は読まない。どちらのモードも、1〜10面めがちょうど1度ずつ出る
- 文書を写しただけのまちがいを見つけるために、表によらない決まりも、全部の島で確かめる：1面めの `setups` は1まで、5・9面めは0、8・10面めの下の数は、ほかのどの面の上の数よりも大きい、ドパモードはどの面も0（stage-plan.md 6節の流れ）

**盤の種類は、1つの項目**【T-517】：`tools/boards.mjs` の `MADE` の1項目に、名前（使い方の `--<名前>`・材料のファイル `tests/helpers/pool-<…>.js`・id の始まり）、どの島の盤か、混ぜる仕掛け、組の行をまとめる。

- 組の行は、「どの面に置くか（面の番号の並び）」と、探し方の数（`count`・`tries`・`parts`・`minBlocks`・`minFlow`・`fair`・`greedy`・`clear`・`first`・`limit`）だけを持つ。大きさ・色・`setups`・仕掛けの数の幅は、その面の `config.islands` の行から取る（面が2つ以上なら、幅を合わせたもの）
- もとの盤に使えないものは「その島より前の全部の島の盤と、そのもとの盤」。島の数を書かない
- 仕掛けごとにちがうところ（盤への置き方、数え方、外したときの盤、盤の1行の書き方）も、仕掛け1つで1項目。**いまある仕掛けだけの組み合わせのステージは、関数を書き足さずに足せる**
- 読み込む関数（`tests/helpers/engine.js`）は、項目の名前から決まる。いまの `loadWallEngine`・`loadRainbowEngine` は残してよい
- 材料のテストは、全部の種類を同じ確かめで回す1つのファイルと、仕掛けごとの分に分ける。種類を足せば、同じ確かめが自動でかかる
- いまの2つ（`--walls`・`--rainbow`）は、使い方も、候補の決まり（作業フォルダの `rule`）も、出てくる盤も、1文字も変わらない

**盤を選ぶ `--pick`**【T-519】：

```
node tools/boards.mjs --pick --<名前> --work フォルダ [--sets 6] [--n 400] [--seed 1] [--fix 8=n705,10=n720]
```

- 島10面×2モードの組を、条件に合う盤だけで `--sets` 個作り、短い自動プレイで測って、1つの表にならべる。**どれも書き出さない**。最後は人が選ぶ
- 組に入れる決まり：面の条件に合う、もとの盤が組の中で重ならず、前の島でも使っていない。通常は D-082(3)（「さいこー！」が取れる、60手に着かない、かたよらない）。ドパモードは、5・9面めが8・10面めより、ブロックが少なく、始めに出せる数が多い
- 先に入れるもの：**その仕掛けが要る盤**（仕掛けを外すと、下ごしらえの最少の数が変わる盤。同じ数では解けない盤も）、次に、通しが50%台になりそうな盤
- 表の列：通しの目先と2手先、後半だけの目先、8・10面めのほかでいちばん多く終わる面とその割合（I7）、8面めと10面めの割合、仕掛けが要る盤の数、I3・I7 に合うか。そのあとに、組ごとに `boards.js` の `ISLANDS` へ貼れる行を出す
- `--fix` は、書いた面の盤を決めうちにする。**書かない面は、道具が選び直す**ので、1枚だけ替えて測り直すときは、通常10枚とドパモード10枚を全部書いて `--sets 1` を付ける。`--sets 1 --n 4000` で10面とも決めうちにすると、`sim.mjs` のその島の数と同じになった（T-520 の試し）。同じ `--seed` なら、並べる数がちがっても同じ答え
- 1枚ずつ遊ばせた答えは作業フォルダに残し、2回めからは使い回す。1回のコマンドは2分以内（足りなければ「続きがある」と言って終了コード3で止まる。同じコマンドをもう1度打つと、残した所から続く）
- `--sets` は26まで（組の名前が A〜Z のため）。エンジン・面の表・この道具・前の島の盤を直したら、残した答えは使わずに取り直す
- 材料を作るとき（`--make`）に、`tries` を半分で始めて、あとからもとの数にもどす場合：**半分のときは K 個に分けて全部（`--part 1/K`〜`K/K`）、もどしたあとは 2K 個に分けた後ろの半分だけ（`K+1/2K`〜`2K/2K`）を回す**。例：`1/4`〜`4/4` → `5/8`〜`8/8`。分ける数を変えないと、前の答えと重なり「まだ回していない」と出て、書き出さずに止まる（終了コード1）
- 2手先は40回だけなので、「合わない」「きわ」は外れることがある（決めるのは `sim.mjs`）。答えのファイルがこわれたら（読めないというエラー）、作業フォルダの `pick-<種類>.json` を消してやり直す。もう入っている島を選び直すときは、後ろの島との重なりを見ないので、`--check` で確かめる
- 短い自動プレイは、1つの組で±5ポイントくらいぶれる。**合否は、いつも `tools/sim.mjs` の全部の回数で決める**

**sim を分けて回す**【T-518】：

```
node tools/sim.mjs --part k/K --work フォルダ     1つめから K つめまで（順は自由）
node tools/sim.mjs --merge --work フォルダ        集めて、いつもの表と合否を出す
```

- `--merge` の表・合否・終了コードは、分けずに回したときと1文字も同じ（「かかった時間」の行だけ別）。足りない分があれば、番号を言って終了コード2
- 回数・`--rate`・`src/engine/` の中身のどれかがちがう結果は、混ぜずに断る（終了コード2）。目安は `--part k/6` で、1つ2分以内。`--part`・`--merge` を付けない使い方は変わらない
- `--boards N`：I5 で盤1つを遊ぶ回数（省けば前と同じ）。テストで短く回すためのもの。`--n`・`--quick`・`--rate`・`--boards` を付けたら、`--merge` にも同じものを付ける

**公開した版ごとの保存の控え**【T-518】：

- `node tests/helpers/make-saves.js --out ファイル`：いまの `src/engine/` と `src/ui/saved.js` で遊び、画面が書くのと同じ保存の文字列を、名前つきでいくつも書く。同じ中身なら、同じファイルになる。どの島も、途中・札・クリアの結果を入れる。その版の島の盤の並びと中身の目印も入れ、公開した面の盤が、あとの版で変わっていないことを確かめる（D-095）
- 控えの `collected`：場面ごとの、できた模型 `done`（key）・作りかけと残り `now`・始めに選べるアイテム `items`【T-524】。あとの版で、模型が作りかけに戻らない・消えない、残りが増えない、アイテムの種類と数が減らないことを確かめる（D-096）
- ファイル名が `saved-<いまの config.version>.json` でなければ作らない（終了コード2）。中身のちがう控えにも上書きしない。同じ中身なら終了コード0。相対の場所は、リポジトリの一番上から見る
- 置き場所は `tests/engine/saved-<版>.json`（例：`saved-0.1.json`）。**公開する直前に、その版で1度だけ作り、あとから作り直さない**（いまの版で作り直すと、前の版の保存でなくなる）
- `tests/engine/save.test.js` は、この名前の控えを、あるだけ全部読む：`broken` でない、★・スコア・かけら・記録・途中の回・音・始めのアイテムがそのまま、増えるのは、あとからできた島の0の列だけ、途中の回は結果まで続けて遊べる、最後の島まで済んでいれば次の島が開く
- `docs/changelog.md` の版の見出しごとに、控えがあることも確かめる（作り忘れると落ちる）
