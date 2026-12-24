# ドパブロック エンジンとUIの約束

持ち主：PM（変えるときは PM の承認が要る。`CLAUDE.md`）。

規則の正は `docs/game-design.md`（企画書）で、この文書はそれを関数・操作・イベント・データの形に写したものです。食い違ったら企画書が正で、PM に知らせます。

- **【M1】** の印は、手ざわりの試作（M1）で作る範囲。印のないものは M2 から（保存は M3 で画面とつなぐ）。M1 では、印のないものを作らない
- PO に聞いた Q-1〜Q-12 の返事（D-010）と、QA の指摘への答え（D-012）は反映ずみ。元のやりとりは `docs/backlog.md`「PO に聞くこと」。M1 の試遊で決めるのは、出口の外まで引いたときの扱い（3.2節。Q-3）と、ドパモードで引いて出口をふさげる形を止めるか（2.5節。D-012(3)）の2つ

## 1. 原則

- エンジンは**純粋な関数**。状態と操作を受け取り、新しい状態とイベントを返す。DOM、`localStorage`、`Date.now()`、`Math.random()` に触らない
- 乱数はシード付き。**同じシードと同じ操作の並びなら、必ず同じ結果になる**
- UIは**ゲームのルールを持たない**。状態とイベントを描くだけ。動けるか・出られるか・連鎖・確率の計算や判定をUI側でやり直さない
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
| `Dopa.engine` | `engine.js` | **進行の層**：1回のプレイの状態と操作（3.2節） | dev-engine | 【M1】 |
| `Dopa.progress` | `progress.js` | かけらと模型、記録（8節） | dev-engine | M2 |
| `Dopa.save` | `save.js` | 保存の形（文字列にする／読む。8節） | dev-engine | M2 |
| `Dopa.sim` | `sim.js` | 多数回の自動プレイ（9.5節） | dev-engine | M2 |
| `Dopa.ui` | `src/ui/` | 画面 | dev-ui | 【M1】 |

2つの層の分け方：

| | `Dopa.board`（規則） | `Dopa.engine`（進行） |
| --- | --- | --- |
| 知っていること | 盤、ブロック、出口、動ける行き先、出られるか、つれだし、連鎖、アイテムの当たる範囲 | モード、面、持ち手数、アイテムの数、取り消し、ドパリール、終わり |
| 知らないこと | モード、手数、数の残り、乱数、面 | マスの上の規則（必ず `Dopa.board` を呼ぶ） |
| 使う人 | `Dopa.engine`、`Dopa.sim`、`tools/boards.mjs`、画面（引いているあいだの見せ方だけ） | 画面、`Dopa.sim` |

`Dopa.config` の分け方（中身は企画書の表と1対1。名前だけをここで決める）：

| 名前 | 中身 | いつ |
| --- | --- | --- |
| `version`、`storage.key` | 版、保存のキー | 【M1】 |
| `colors` | `[{ key, label, mark }]`。`key` は `'red'`・`'blue'`・`'yellow'`・`'green'` の順、`mark` は ●▲★◆ | 【M1】 |
| `shapes` | 使ってよいブロックの大きさ `[[w, h], …]` | 【M1】 |
| `boardGen` | 盤の条件（2.5節）。道具とテストだけが読む：`{ exitLen: [2, 3], count: { normal: 200, dopa: 100 }, dopa: { minBlocks: 9, minMeanChain: 4, tapRuns: 20, tapSeed: 1 } }`。`exitLen` は出口の幅の最小と最大、`count` は入れる盤の数、`dopa` はドパモードの盤の条件（ブロックの数の下限、最大の連鎖の平均の下限、でたらめに押す回数、そのシード） | 【M1】（`count` は M2 から効く） |
| `items` | `[{ key, label, labelKana, size, dirs }]`。`key` は `'hammer'`・`'bomb'`・`'rocket'`。`labelKana` はドパモードで見せる名前。`size` はバクダンだけ（`3`。`size` × `size` マス）、`dirs` はロケットだけ（`['row', 'col']`。ボタンを押すたびに変わる順） | 【M1】（ハンマーとバクダン） |
| `rules` | `bigChain`（5）、`maxItems`（3）、`refund`（1）、`undoDepth`（1）、`minStageMoves`（3。`next` で面に入るときの持ち手数の下限。D-012(1)。M2 で足す） | 【M1】は `bigChain` だけ |
| `runs` | `{ normal: { label, stages: [{ w, h, colors, par: [lo, hi] }], movesRate, startItems: ['hammer'] }, dopa: { label, stages: [{ w, h, colors, par: null }], infiniteItems: true } }`。`stages` は面の順、`colors` は色の数、`par` は最短手数の幅（両端を含む） | M2（M1 は `trial`。`label`・`infiniteItems` と、盤を作るときの `stages` は M1 でも読む） |
| `trial` | M1 の試作だけ：`{ normal: { boards: [盤のid…], items }, dopa: { boards: [盤のid…] } }`。M2 で消す | 【M1】 |
| `dopaReel` | `{ bands: [{ minChain }], symbols: [{ key, label, multiplier, percent: [a, b, c] }], itemFallback: 'x3' }`。`bands` は最大の連鎖の3段階（`minChain` 以上で、いちばんあとのものを使う）、`percent` は `bands` と同じ並びの確率（整数の%。段ごとの合計が100）、`itemFallback` はアイテムの目を置き換える先の `key` | M2 |
| `models` | `[{ key, label, need, unlock }]`。作る順。`unlock` は、完成すると通常の始めのアイテムがどう変わるか：`{ choice: 'bomb' }`（選べるものが増える）／`{ count: 2 }`（選べる数がこうなる）／`null` | M2 |
| `hint` | `idleMs`（ドパモードで誘うまでの時間） | 【M1】 |

### 2.5 盤のデータ（`src/engine/boards.js`）【M1】

```js
Dopa.boards = {
  normal: [
    {
      id: 'n001',                  // 通常は n、ドパモードは d ＋3桁。1度使った id を別の盤に使い回さない
      w: 5, h: 6,                  // 横と縦のマス
      par: 4,                      // 最短手数（つれだしあり。道具が見つけたいちばん少ない手数）。ドパモードの盤は null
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
- 種別は、入っている配列（`normal`／`dopa`）で決まる。どの面に出せるかは `w`・`h`・色の数・`par` から `config.runs` で選ぶ（盤のほうに面の番号を書かない）
- 手で書き換えない。`tools/boards.mjs` が書き出す

盤の条件（D-005、企画書3・4節。数は `config.boardGen`）。`node tools/boards.mjs --check` と `tests/engine/boards.test.js` が、入っている全部の盤で確かめる：

| 条件 | 通常 | ドパモード |
| --- | --- | --- |
| 形が正しい（重ならない、はみ出さない、大きさが `config.shapes` にある、出口の決まり、どのブロックも同じ色の出口に収まる大きさ） | ○ | ○ |
| 始めに、触らなくても出られるブロックがない | ○ | ○ |
| つれだしなしで解ける | ○ | ○（下の条件に含まれる） |
| つれだしなしで、タップだけで、どの順に押しても消し切れる | — | ○ |
| ブロック9個以上。つれだしありで、でたらめに20回消し切ったときの、最大の連鎖の平均が4個以上（9.5節の `randomTaps`） | — | ○ |

「どの順に押しても」は、全部の順を試さなくてよい：タップではブロックが減るだけで、残りは動かないので、1つの順で消し切れれば、どの順でも消し切れる（途中で押せたものは、あとでも押せる）。遊ぶときは、つれだしと、塊のタップ（押したブロックに道がなくても、仲間に道があれば塊ごと出る。D-012(2)）がある。それでも、起きるのは「ブロックが減る」だけで、残りは動かない（走ったブロックも、その場で出る）。だから、残りのうち「1つの順」でいちばん先のものには必ず道があり、押せば出るものがいつも1つ以上ある。塊のどれにも道がないタップは、盤を変えない。

これはタップとアイテムだけで遊んだときの話。ドパモードで**引いた**あとは、互いの出口をふさいで、タップでは何も出ない形になることがある（引けば戻せるし、アイテムもある）。M1 では止めず、試遊で決める（D-012(3)）。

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
| `reach(board, id)` | 動かせる行き先の全部：`[{ x, y, steps, exit }]`。いまのマス（`steps: 0`）も入る。`exit` は、そこで離すと出口から出るなら `true`。`steps` の少ない順 |
| `path(board, id, to, from)` | `from`（省くといまのマス）から `to` までの最短の道順 `[{ x, y }, …]`（両端を含む）。行けなければ `null` |
| `exitFrom(board, id, at)` | `at`（省くといまのマス）から、まっすぐ出口に出られるなら `{ side, out: { x, y } }`（`out` は盤の外に出切ったときの位置）。出られなければ `null` |
| `resolve(board)` | 連鎖を最後まで解く。`{ board, steps, chain }` |
| `move(board, id, to)` | 引いて離したとき。`{ board, steps, chain }` か `{ error }` |
| `tap(board, id)` | タップしたとき。押したブロックの塊（下の表）のどれかに道があれば `{ board, steps, chain }`、どれにもなければ `{ blocked: true, blockers: [id…] }`（盤は変わらない）、または `{ error }` |
| `targets(board, item, { x, y, dir })` | そのアイテムをそのマスに使うと壊れるブロックの `[id…]`（画面が、使う前に光らせるのにも使う） |
| `useItem(board, item, { x, y, dir })` | アイテムを使う。`{ board, steps, chain }`、壊れるものがなければ `{ error: 'noTarget' }` |

- `steps` は、起きた順に並んだイベント（6節の `blockMoved`・`blockBroken`・`blockOut`）。`Dopa.engine` は、これをそのまま自分のイベントの中に入れる
- `chain` は出口から消えた個数（壊した個数は入れない）
- `resolve`・`move`・`tap` は、最後の引数に `{ alone: true }` を付けると**つれだしなし**で解く。このとき `tap` の塊は、押したブロック1個だけとみなす（仲間の道は使わない）。盤が D-005 の条件に合うかを確かめる道具だけが使い、遊んでいるときは使わない
- 知らない `id`・動けない行き先などは、例外を投げずに `{ error }`（文字列。5節の `reason` と同じ語）を返す

規則の細かい読み方（同じ盤なら必ず同じ順になるように、並べ方も決める）：

| こと | 決まり |
| --- | --- |
| 出られる | 企画書3節のとおり。道をふさぐのは、同じ色も含む、ほかの全部のブロック |
| 道順 | 1マスずつの幅優先。同じ長さなら、上 → 右 → 下 → 左の順に先に見つけたもの |
| つれだしを見る位置 | 引いたときは**指を離したマス**（始めにいたマスではない）、自動で出るときは**いまのマス**、タップは**押したときのマス**（だれも走る前）。その位置で、出るブロックと辺でくっついている同じ色を、つながりの先まで全部たどる |
| タップの塊 | 押したブロックと、押したときのマスで辺でくっついている同じ色を、つながりの先まで全部たどったもの（押したブロック1個だけのこともある）。どれを押しても、同じ塊になる |
| タップで走るブロック | 塊の中で、道がある（`reach` に `exit: true` のマスがある）もの1個だけが走る。押したブロックに道があれば、それ。なければ、行き先までの `steps` がいちばん少ないもの → `id` の小さいもの。道は、ふつうの `reach` で見る（塊の仲間も、じゃまになる） |
| タップの行き先 | 走るブロックの `reach` のうち、`exit` が `true` で `steps` がいちばん少ないマス。同じなら先に見つけたもの。このマスは走る道と出口を決めるだけで、つれだしには関係しない（ここで初めてくっつく同じ色は、つれて行かない） |
| タップの段 | 1段めは、塊の全部だけ。走ったブロックが `cause: 'self'` で最初に出て、ほかは全部 `'carried'`（`lead` は走ったブロック。押したブロックも、走らなければ `'carried'`）。それを全部消した盤から、2段めを始める（2段めからは自動で出るブロックなので、いまのマスで見る） |
| 連鎖の段（`wave`） | 企画書3節の「出られるブロックを全部見つける → 消す」の1回が1段。1段の中の全部を、その段の始めの盤で判定する（引いたときの1段めは、離したマスに置いた盤。タップの1段めは上の「タップの段」） |
| 1段の中の順 | 出られるブロックを、操作したブロック → 出口に近い（出切るまでのマスが少ない）→ `id` の小さい順に並べ、1つ出るごとに、そのブロックのつれだしを続ける（タップの1段めは上の「タップの段」）。先のつれだしに入ったブロックは、自分でも出られたとしても、つれだしとして1回だけ出る |
| つれだしの順 | 元（`lead`）からくっついている段数の少ない順 → `id` の小さい順。`via` は、1段だけ元に近い相手（いくつもあれば `id` の小さいもの） |
| じゃまなブロック（`blockers`） | タップした塊のどれにも道がないときに返す。塊のブロックそれぞれについて「ほかのブロックを通り抜けられるとしたとき、出口を出切るまでの道」を考え、次の順でいちばんよい道を1本選び、その道で重なるブロックを返す：塊の仲間と新しく重なる回数が少ない → ほかのブロックと新しく重なる回数が少ない → 短い → 押したブロックの道 → `id` の小さいブロックの道 → 上右下左の順。だから、塊の仲間が入るのは、仲間をよける道が1本もないとき（引いて動かしたあと）だけ。**正しい盤（2.5節の形の条件を満たす盤）から始めたなら、必ず1つ以上ある。** 出口に収まらないブロックだけの塊のように道が考えられない盤では、空の配列を返す（例外にしない） |
| ハンマー | そのマスのブロック1個 |
| バクダン | そのマスを中心に 3×3 マスに、1マスでもかかるブロック |
| ロケット（M2） | `dir: 'row'` は横1列、`'col'` は縦1列に、1マスでもかかるブロック |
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
- 返ってきた `state` は、連鎖が**全部終わったあと**の形。画面はイベントを順に見せるだけで、演出が途中でも次の操作を `apply` に渡してよい（企画書 V2）。そのとき画面は、残りの演出を早送りして `view` の盤に合わせる

#### create の options

| 名前 | 中身 | いつ |
| --- | --- | --- |
| `seed` | 整数か文字列。UI は起動時に作る（`?seed=` があればそれ） | 【M1】 |
| `mode` | `'normal'` / `'dopa'` | 【M1】 |
| `startItems` | 通常の始めに持つアイテム `['bomb', …]`（8節の `startItems` から選んだもの。2つ選べるときは `['bomb', 'bomb']` のように同じものでもよい）。省くと決まりの始めのアイテム | M2 |
| `progress` | 8節の `progress`。`startItems` が選んでよいものかを確かめるのに使う（違えば決まりの始めのアイテムにする） | M2 |
| `from` | **見本と確認のためだけ**：`{ stage, movesLeft, items }`。その面・その残りから始める。`items` は `{ hammer: 99 }` のように数を直に決める（`maxItems` を見ない。結果の画面の見本を、ブロックを全部壊して作るため） | 【M1】は `stage` と `items` |

乱数を引く順（変えると見本が全部変わる）：`create` で面の順に、盤 → 左右の反転 → 色の入れ替え。そのあとは、面を消し切るたびにドパリール（目 → アイテムの種類）。ほかでは引かない。同じ回に同じ盤は2度出さない。

M1 は `config.trial` の盤を順に出し、反転・色の入れ替え・乱数を使わない（シードは受け取って `state` に持つ）。

#### 引いているあいだに画面が呼ぶもの【M1】

1. 指がブロックに触れたら `Dopa.board.reach(view.board, id)` を1回呼ぶ。引いているあいだは盤が変わらないので、呼び直さない
2. 指に近い行き先を、`reach` が返したマスの中からだけ選び、前に見せたマスからの道順を `Dopa.board.path(board, id, to, from)` で取って動かす（どのマスを「指に近い」とするかは手ざわりなので画面が決めてよい。規則ではない）
3. いま見せているマスの `exit` が `true` なら、出口を光らせる
4. 指を離したら `{ type: 'move', id, to }` を渡す。`to` は最後に見せていたマス。始めのマスなら、何も渡さない（0手）
5. 指が出口の外まで行っても、離すまでは `apply` を呼ばない（M1 はこの形で作り、離すのを待つかどうかは M1 の試遊で決める。変えても画面だけの直しで済む）

離したときに返る `blockMoved` の `path` は、始めのマスからの最短の道順。画面はもう動かし終えているので、使わなくてよい。

## 4. 局面（phase）

| phase | 画面 | 出せる操作 | いつ |
| --- | --- | --- | --- |
| `play` | `play` | `move`、`tap`（ドパモードだけ）、`item`、`undo`（通常だけ）、`giveUp`（両方のモード） | 【M1】は `move`・`tap`・`item` |
| `stuck` | `play` | 通常だけ。持ち手数が0で、アイテムか取り消しのどちらかが使える：`item`（あれば）、`undo`（使えれば）、`giveUp` | M2 |
| `clear` | `clear`（M1 は `play` の上に短く出すだけ） | `next` | 【M1】 |
| `result` | `result` | なし（次の回は `create`） | 【M1】 |

回の外の画面：`title`（回がない。続きがあれば保存の `run` から）と `album`（`Dopa.progress` を見せるだけ）には、phase がない。

進み方：

```
create → play ─（消し切った）→ clear ─ next → play（次の面）… 最後の面のあと → result（cleared: true）
          │
          ├（通常：持ち手数0・残りあり・アイテムか取り消しが使える）→ stuck
          │     ├ undo → play
          │     ├ item → play（持ち手数が戻った）／stuck（まだアイテムがある）／clear（消し切った）／result（どちらも使えない）
          │     └ giveUp → result（cleared: false）
          └（両方のモード：giveUp）→ result（cleared: false）
```

`move` で持ち手数が0になった直後は、その1手を取り消せるので、アイテムがなくても必ず `stuck` で止まる。そのまま `result` へ行くのは、`stuck` で最後のアイテムを使っても、消し切れず、持ち手数も戻らなかったとき（アイテムのあとは取り消せない）だけ。

`next` で次の面に入るとき（通常、M2）：持ち手数が `config.rules.minStageMoves`（3手）より少なければ、3手にする（D-012(1)）。イベントは `stageStarted` → `movesChanged`（`reason: 'refill'`、`delta` は足した数）。3手以上あれば変えず、`movesChanged` も出さない。だから、`next` のあとは必ず `play` になる。`create` で始めた1面めには当てない。

1つの操作の中で決める順：盤の規則（動かす・壊す → 連鎖）→ 手数を1引く（`move` だけ。`item` は引かない）→ 連鎖が5個以上なら1戻す → 消し切ったか → 持ち手数が0か → 0なら、アイテムか取り消しが使えるか（使えれば `stuck`、どちらも使えなければ `result`）。消し切ったのが最後の1手なら `clear`（失敗にしない）。

## 5. 操作（action）

```js
{ type: 'move', id, to: { x, y } }               // 【M1】引いて離した
{ type: 'tap', id }                               // 【M1】ドパモードのタップ。id は押したブロック（走るのは塊の別のブロックのことがある）
{ type: 'item', item: 'bomb', x, y }              // 【M1】ハンマー・バクダン。x, y は選んだマス
{ type: 'item', item: 'rocket', x, y, dir }       // M2。dir は 'row' ／ 'col'
{ type: 'undo' }                                  // M2。通常だけ。直前の1手を、手数ごと戻す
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
| `'samePlace'` | 始めのマスで離した（0手） |
| `'unreachable'` | そこへは行けない |
| `'noItem'` | そのアイテムを持っていない、知らないアイテム |
| `'noTarget'` | 壊れるブロックがない（アイテムは減らない） |
| `'noUndo'` | 戻せる手がない |

取り消し（M2）：`undo` は、直前の `move` の前の盤・持ち手数・かけら・最大の連鎖に戻す。持ち手数が0になった最後の1手も戻せる（`stuck` から `play` に戻る）。戻したあと、`item` を使ったあと、面が終わったあとは、次の `move` まで使えない。ドパモードにはない。

## 6. イベント（events）

配列の順に見せれば、起きた順になる。画面は規則をやり直さない。

| type | 主な中身 | いつ |
| --- | --- | --- |
| `stageStarted` | `stage`、`stages`。`next` で次の面に入ったとき | 【M1】 |
| `blockMoved` | `id`（動いたブロック。タップでは**走ったブロック**で、押したブロックと違うことがある）、`path`（始めのマスから止まるマスまで。もう出口の前にいたら、いまのマス1つだけ）、`by`：`'drag'` ／ `'tap'` | 【M1】 |
| `itemUsed` | `item`、`x`、`y`、`dir`、`left`（使ったあとの残り。無限なら `null`） | 【M1】 |
| `blockBroken` | `id`、`color`、`x`、`y`、`w`、`h`、`last`。壊した1個につき1つ | 【M1】 |
| `blockOut` | 出口から消えた1個につき1つ（下の表） | 【M1】 |
| `chainEnded` | `chain`（出口から消えた個数）、`big`（`config.rules.bigChain` 以上）。1個も出なければ出さない | 【M1】 |
| `tapBlocked` | `id`（押したブロック）、`blockers`（3.1節）。塊のどれにも道がなくて出なかった（`state` は変わらない） | 【M1】 |
| `movesChanged` | `left`、`delta`、`reason`：`'move'` ／ `'chain'` ／ `'undo'` ／ `'refill'`（次の面に入るときに3手まで足した。4節） | M2 |
| `undone` | — | M2 |
| `stageCleared` | `stage`、`maxChain`、`shards`（リールの前のかけら） | 【M1】（`shards` は M2） |
| `reelSpun` | `symbol`（`'x1'`・`'x2'`・`'x3'`・`'x5'`・`'x10'`・`'item'`）、`multiplier`、`item`（なければ `null`）、`shards`（掛けたあと） | M2 |
| `stuck` | `items`（残っているアイテムの `key` の配列。空のこともある）、`canUndo`。片方は必ず使える | M2 |
| `runEnded` | `cleared`、`stage`、`shards`（回の合計。下の「かけらの数え方」）、`reason`：`'allClear'` ／ `'noMoves'`（持ち手数0で、アイテムも取り消しも使えない） ／ `'giveUp'`（「おわる」を選んだ。`stuck` からでも同じ） | 【M1】は `'allClear'` だけ（`shards` は M2） |
| `rejected` | `reason`（5節） | 【M1】 |

`blockOut` の中身【M1】：

| 名前 | 中身 |
| --- | --- |
| `id`、`color`、`x`、`y`、`w`、`h` | 消える直前のブロック（タップで走ったブロックは、走って止まった出口の前のマス。ほかの仲間は、動いていない元のマス） |
| `n` | この操作で何個めに出たか（1から。音の高さと「○れんさ」に使う） |
| `wave` | 連鎖の何段めか（1から） |
| `cause` | `'self'`：引いたブロックか、タップで走ったブロックが、1段めに自分で出た。`'opened'`：道が開いて（またはどいて）出た。`'carried'`：つれだしで出た |
| `lead` | `'carried'` のとき、つれだしの元の `id`。ほかは `null` |
| `via` | `'carried'` のとき、くっついていた相手の `id`（元に近いほう。つながりを見せるのに使う）。3.1節の「つれだしを見る位置」での相手なので、タップの1段めは**走る前**にくっついていた相手（元のブロックは、もう出口の前まで走っている）。ほかは `null` |
| `side` | 出口の辺（`'carried'` は、元と同じ出口に吸い込む） |
| `out` | `'self'`・`'opened'` のとき、まっすぐ出切った位置 `{ x, y }`。`'carried'` は `null`（道を問わないので、画面がほかのブロックの上を通して吸い込んでよい） |
| `last` | 面の最後の1個なら `true` |

例：バクダンで2個壊し、道が開いて赤が出て、くっついた赤を1個つれ、次の段で青が出て面が終わった。

```
itemUsed(bomb) → blockBroken → blockBroken
→ blockOut(n1, wave1, opened) → blockOut(n2, wave1, carried, lead, via)
→ blockOut(n3, wave2, opened, last) → chainEnded(3) → stageCleared
```

例：ドパモードで、赤が2個くっついた塊の片方をタップした。塊ごと出て、道が開いた青が次の段で出た。押したほうに道がなく、もう片方が走ったときも同じ形で、`blockMoved` と n1 の `id` が走ったほう、n2 の `id` が押したほうになる。

```
blockMoved(tap, path) → blockOut(n1, wave1, self) → blockOut(n2, wave1, carried, lead, via)
→ blockOut(n3, wave2, opened) → chainEnded(3)
```

かけらの数え方（M2。企画書7節。両方のモードで同じ）：消し切った面は、消したマスの数にドパリールの倍率を掛けて入る。途中で終わったとき（`'noMoves'`・`'giveUp'`）の面は、それまでに消したマスの数が、リールなしの等倍で入る。`runEnded.shards` と `view.result.shards` は、その両方を足した回の合計。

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
  moves: { used, left },                                               // 【M1】left は、数えないとき（ドパモードと M1）null
  canUndo,                                                             // M2（M1 は false）
  items: [{ key, label, left, infinite, usable }],                     // 【M1】無限なら left は null。M1 はハンマーとバクダン
  chain: { stageMax, runMax },                                         // 【M1】
  shards: { stage, run },                                              // M2（M1 は 0）。stage はいまの面で消した分（リールの前）、run は回に入った分の合計
  clear:  { stage, maxChain, shards, reel } | null,                    // 【M1】は stage と maxChain。reel は reelSpun の中身と同じ
  result: { cleared, stage, stages, blocksLeft, maxChain, movesUsed, shards } | null   // 【M1】（shards は M2）
}
```

- `modeLabel` と `items[].label` は、ドパモードではひらがなとカタカナだけの言葉を返す
- `clear` は phase が `clear` のときだけ、`result` は `result` のときだけ入る。ほかは `null`。`phase` が `clear`・`result` のあいだも `board` は入る（消し切ったら `blocks` は空）
- `state` の中身（`rng`、面ごとの盤の割り当て、取り消しのための控えなど）は画面が読まない

## 8. 保存

M1 では保存しない。M2 で形を作り、M3 で画面とつなぐ。

```js
data = {
  format: 1,
  progress: { shards, records: { clears, bestStage, bestChain } },   // かけらの合計と、通常の記録
  sound: true,
  run: state | null                                                  // 途中の回（Dopa.engine の state をそのまま）
}

Dopa.save.empty() -> data
Dopa.save.serialize(data) -> string
Dopa.save.parse(string) -> { data, broken }                          // 例外を投げない

Dopa.progress.addRun(progress, state) -> { progress, gained, steps }  // 結果に着いた回を1回だけ足す
Dopa.progress.view(progress) -> { shards, models: [{ key, label, need, have, done }], current, records }
Dopa.progress.startItems(progress) -> { count, choices: [key…] }      // 通常の始めに選べるアイテム（count 個。同じものを2つでもよい）
```

- キーは `dopablock.v1`（`config.storage.key`）の1つだけ。全部を1つの文字列で書く
- 模型は、かけらの合計（`shards`）から毎回計算する（できた模型を別に保存しない。二重の正を作らない）
- `steps` は、模型の伸びを順に見せるための `[{ model, from, to, need, done }]`
- 途中で終わった回（`cleared: false`。ドパモードの「おわる」も）も、同じように `addRun` で足す
- phase が `result` になったら、画面はすぐ `addRun` した `progress` と `run: null` を**いっしょに1回で**書く（閉じて開き直しても、2度足されない）
- 途中の回は、`apply` のたびに書く。続きから始めたときも、ドパリールは引き直されない（`rng` が `run` に入っている）
- `parse` は、読めなければ `empty()` と `broken: true` を返す。`run` だけが読めない・版（`state.v`）が違うときは、`run` だけを `null` にして `progress` を残す
- 読み書きは UI 側（`src/ui/storage.js`）で必ず try/catch に包む。使えなくても遊べる（`CLAUDE.md`）
- `?seed=`・`?screen=`・`?preset=`・`?selftest` で開いたときは保存しない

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
| `#app[data-phase]` | `view.phase` |

見本（`listPresets()`）は、開くたびに同じ見た目になるようにする（乱数を固定し、時刻や終わらないアニメーションを入れない）。e2e が基準画像と許容0画素で比べる（S-01）。見本は、エンジンの `create`（`seed` と `from`）と決まった操作で作り、画面が盤を手で書かない。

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

盤を解く計算は、ここにだけ置く（`src/` に入れない。遊んでいる端末では解かない）。規則は `Dopa.board` を呼び、道具の中でやり直さない。

| 使い方 | 中身 | いつ |
| --- | --- | --- |
| `node tools/boards.mjs --check` | `src/engine/boards.js` の全部の盤を2.5節の条件で確かめ、盤ごとに1行（id・大きさ・色の数・ブロックの数・`par`・合否）を出す。1つでもだめなら終了コード1 | 【M1】 |
| `node tools/boards.mjs --make --seed N` | 盤を作って解き、条件に合うものを `src/engine/boards.js` に書き出す。同じシードなら同じファイルになる（探すのを打ち切るのは回数で決め、時間では決めない）。M1 は、条件に合う候補を多めに作って並べ、`trial` の6面に使うものだけを書き出す。候補の一覧（連鎖の大きさの順）は画面に出す | 【M1】は6面、M2 で `boardGen.count` の300面 |

ほかの道具とテストが使う関数（`export`。読み込んだだけでは何も動かない）：

```js
solveAlone(Dopa, board)   -> { ok, moves }  // つれだしなしで解けるか【M1】
tapsOut(Dopa, board)      -> ok             // つれだしなしで、タップだけで消し切れるか【M1】
findPar(Dopa, board)      -> 手数 | null     // つれだしありで見つけた最短【M1】
findBigChain(Dopa, board, { maxMoves }) -> { maxChain, moves } | null   // つれだしありで maxMoves 手以内に消し切る解き方のうち、見つけた中で最大の連鎖がいちばん大きいもの【M1】
randomTaps(Dopa, board, { n, seed }) -> { cleared, meanMaxChain }  // でたらめのタップを n 回【M1】
```

- `moves` は `[{ id, to: { x, y } }, …]`。`Dopa.board.move` に順に渡せば、同じ結果を確かめられる
- `randomTaps` の「でたらめ」：残っているブロックから同じ確率で1つ選んで押し、出なければ選び直す。消し切るまでを1回とし、n 回の「最大の連鎖」の平均を返す。`cleared` は消し切った回数。k 回め（0から）の乱数のシードは `seed + k`。盤の条件を見るときは `boardGen.dopa` の `tapRuns`・`tapSeed` を渡す

`solveAlone` が `ok: false` を返すのは「決めた上限まで探して見つからなかった」で、解けないことの証明ではない（そういう盤は入れないだけ）。`ok: true` は、解いた手順が見つかったということなので確か。

### `Dopa.sim`（M2）

```js
Dopa.sim.playBoard({ board, player, seed }) -> { moves, cleared, maxChain, bigChains }   // 盤1つを、持ち手数なしで（I5）
Dopa.sim.playOne({ seed, mode, player }) -> { seed, mode, player, cleared, stage, movesUsed, movesLeft, maxChain, bigChains, ended }
Dopa.sim.many({ n, mode, player, seedFrom }) -> [summary]
Dopa.sim.stats(rows) -> { n, clearRate, bigChainsMean, movesMean, stageMean, unfinished }
```

- `player`：`'ahead'`（2手先まで読む）、`'greedy'`（目先の1手だけ）、`'random'`（でたらめ。ドパモードはタップだけ）
- 自動プレイは `undo` を使わない。`stuck` で使うアイテムがなければ `giveUp` する（通常の失敗。`clearRate` では、消し切れなかった回に数える）
- `tools/sim.mjs` は、I1・I2 を `tools/boards.mjs` の関数で、I3〜I5 を `Dopa.sim` で測る。M0・M1 では5つとも「未測定」と出し、終了コード1で終わる（D-006）

## 10. 変えるとき

この約束を変えるときは、PM の承認が要ります（`CLAUDE.md`）。変えたら、この文書と `docs/decisions.md` の両方を直してから、エンジンとUIの担当に伝えます。
