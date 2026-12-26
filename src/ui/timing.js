// 手ざわりの数。触った感じの調整は、ここだけを書き換える（docs/backlog.md T-110 の9、T-111 の6）。
//   時間（ミリ秒）と演出の量 … ui.timing()   引く手ざわり（単位はマス） … ui.dragFeel
// ゲームの数値（大きく祝う数、誘うまでの時間など）は Dopa.config にあり、ここには書かない。
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});

  var NORMAL = {
    // 出る。長さは指の速さで決まり（ui.dragFeel の flyMin〜flyMax）、この幅に収める
    outMin: 100,
    outMax: 220,
    lastOut: 480, // 面の最後の1個（出口で一瞬ゆっくりになってから飛ぶ）
    runCell: 24, // タップで走るとき、1マスあたり
    runMax: 230, // タップで走り始めてから、抜け切るまでの上限
    burst: 620, // しずくが飛び散って落ちるまで
    splash: 300, // 出たところに広がる輪
    label: 640, // 出たところに浮かぶ「3 れんぞく！」
    orb: 380, // 光の玉が、出口かられんぞくの数字まで飛ぶ
    wake: 260, // 動かしたブロックの通ったマスが光って消える
    // れんぞく9個めからの、かけ声
    shout: 860, // 大きな字が出ている長さ（次のかけ声が来たら、すぐ入れ替わる）
    letter: 13, // 1文字ずつ遅れて出る
    // 画面全体の演出（src/ui/party.js。れんぞく9個めからと、面の評価の言葉）
    show: {
      // 盤に重なる大きな字：長さと濃さ。節目と山（9・10・11個め、15・20…）と、あいだ（いつもの字が画面の幅に足りない、低い画面だけ）
      yell: 380,
      ink: 0.6,
      yellLight: 240,
      inkLight: 0.5,
      rest: 700, // あいだの大きな字は、前の字からこれだけ間をあける
      // 画面全体の光：いちばん濃いとき、長さ、次に光るまでの間（1秒に lightMost 回まで）
      light: 0.34,
      dusk: 0.34, // 「ギリギリ！」の、ためのあいだのふちの暗さ
      ring: 0.55, // 広がる輪の濃さ
      flash: 720,
      lightGap: 520,
      lightMost: 2,
      // 粒：同時に動く数の上限と、1回の数（あいだ・山・いちばん多いとき）
      most: 120,
      few: 14,
      some: 22,
      many: 34,
      petals: 12, // 花火1つの星の数
      bloom: 122, // 花火の大きさ（幅390のときの半径 px）
      fly: 900, // 出口から画面のふちまで飛んで消える
      float: 1250, // 画面の下から浮かぶ・上から降る
      rise: 170, // 花火の玉が、出口から飛ぶ
      rocket: 105, // 花火と花火のあいだ
      spark: 760, // 花火が開いて消える
      wave: 620, // 輪が広がる
      bow: 2300, // 札の後ろの虹
      encore: 950, // 「さいこー！」の、もうひと山まで
    },
    sky: true, // 盤のうしろの光を回す
    bits: 10, // 1個あたりのかけらの数（大きいブロックは、マスの数だけ増える）
    bump: 170, // 出口がはねる
    settle: 110, // 指を離して、マスに吸い付くまで
    // れんぞくの数字
    tick: 170, // 1個ごとに小さくはねる
    cheer: 460, // 5の倍数で大きくはじける
    fade: 520, // 途切れて薄れる
    shake: 280,
    shakePx: 5,
    // 出られないとき
    wiggle: 260,
    nudge: 360, // 通常のタップで、押したブロックにふちが付いている長さ
    blocked: 900, // じゃまなブロックが光っている長さ
    // アイテム
    fuse: { hammer: 130, bomb: 230, rocket: 210 }, // 「ため」
    sweep: 26, // ロケットが1マス進む時間
    ring: 320, // バクダンの輪
    lastBreak: 380, // 面の最後の1個が壊れるとき、ふくらんでからはじけるまで
    // 上の帯と「もどす」
    plus: 1300, // アイテムで手数が増えたときの「＋3」が出ている長さ
    // 手数の警告（出さずに置いた手だけ）。show：言葉が出ている長さ、hop：手数の数字がはねる長さ（弱い・強い）
    warn: { show: 1200, hop: [260, 420] },
    // 「ここまで！」。wait：最後の1手が止まってから札まで、guard：出た直後の連打を受けない、auto：もどせないとき、自動で結果へ進むまで
    over: { wait: 180, guard: 600, auto: 2000 },
    back: 200, // もどしたブロックが、元のマスに帰る
    confirm: 3000, // 「おわる」を1回押してから、元の言葉に戻るまで
    // 面の始めと終わり
    clearWait: 20, // 最後の1個がはじけてから、評価の札まで
    // 評価の札。評価の言葉といっしょに出て、順に数え上がる。1回押せば全部出そろい、もう1回押せば次の面へ
    cardLead: { plain: 0, good: 0, close: 360, great: 340, best: 340 }, // 評価の言葉が画面いっぱいに出てから、札が出るまで（「ギリギリ！」は、ため）
    cardStep: { combo: 80, moves: 260, score: 440, shards: 620 }, // 札が出てから、それぞれが出るまで
    cardCount: 220, // 数が0から数え上がる長さ
    cardOpen: 750, // 札が出てから、全部出そろうまで
    cardShow: { plain: 800, good: 900, close: 1200, great: 1300, best: 1700 }, // 出そろってから、自動で次の面へ進むまで
    cardSeen: { plain: 250, good: 250, close: 450, great: 500, best: 700 }, // 連打しても、出そろった札をこれだけは見せる
    cardPop: 340, // スコアがはねる
    banner: 220,
    enter: 260, // 面の始めにブロックが出てくる
    hop: 900, // アイテムのボタンがはねて誘う
    // 結果の、模型の伸び（src/ui/growth.js）。合わせて most を超えるときは、同じ割合で縮める
    grow: {
      wait: 300, // 結果が出てから、かけらが飛ぶまで
      fly: 340, // かけらが、模型まで飛ぶ
      fill: 800, // 1つの模型が伸びる
      done: 800, // できあがりを見せる
      rest: 420, // できあがったあと、余りが次の模型に入る
      tick: 45, // 部品と数字を進める間
      most: 2400,
    },
    // 「ステージの スコア」（src/ui/result.js。ステージをクリアしたときだけ）。時刻は、結果が出てから。押せば、すぐ全部出そろう
    tally: {
      first: 300, // 1面めが出る
      step: 120, // 次の面が出るまで
      count: 220, // 面のスコアが数え上がる長さ
      tick: 40,
      sum: 1720, // 合計が、どんと出る
      pop: 420, // その長さ。終わったら、続けて模型が伸びる
    },
    // 全部クリアのお祝い（src/ui/finale.js）。時刻は、お祝いが始まってから
    finale: {
      hush: 300, // ため：盤が片付いて、静かになる
      medals: 1000, // 面の数のメダルが、この長さで1つずつ灯る
      bang: 1400, // 「ぜんぶ クリア！」と、1つめの山
      peaks: [2200, 3000], // もうふた山。2つめで、数え上がったスコアが決まる
      score: 1800, // スコアが数え上がり始める
      pop: 380, // メダルが灯る・字がばーんと出る
      tick: 40,
      end: 4500, // 自動で結果へ
      leave: 280, // 結果に移るとき、お祝いの色が引く
    },
    // 振動（src/ui/buzz.js。使える端末だけ）：震える・休む・震える…の長さ。お祝いは、3つの山（finale の bang と peaks）に合わせる
    buzz: { out: [15], big: [20, 30, 40], last: [35], hammer: [30], bomb: [60], rocket: [40], over: [40], finale: [50, 750, 50, 750, 90] },
    guard: 350, // 画面が替わった直後、前の画面の連打で押してしまわないように待つ
    saved: 1500, // 6面めに入ったときの「セーブ！」が出ている長さ
  };

  // 動きを減らす設定（prefers-reduced-motion）のとき：揺れとはじけなし、短く
  var REDUCED = Object.assign({}, NORMAL, {
    outMin: 60,
    outMax: 90,
    lastOut: 90,
    runCell: 10,
    runMax: 100,
    burst: 0,
    splash: 0,
    label: 0,
    orb: 0,
    wake: 0,
    letter: 0,
    show: null,
    sky: false,
    bits: 0,
    bump: 0,
    settle: 60,
    tick: 0,
    cheer: 0,
    fade: 160,
    shake: 0,
    shakePx: 0,
    wiggle: 0, // 揺らさず、ふちだけで知らせる
    fuse: { hammer: 40, bomb: 60, rocket: 60 },
    sweep: 0,
    warn: { show: 1200, hop: [0, 0] },
    back: 0,
    ring: 0,
    lastBreak: 90,
    cardLead: { plain: 0, good: 0, close: 0, great: 0, best: 0 },
    cardStep: { combo: 60, moves: 120, score: 180, shards: 240 },
    cardCount: 0,
    cardOpen: 300,
    cardPop: 0,
    banner: 0,
    enter: 0,
    finale: { end: 2000 }, // 止まった絵と、短い音だけ
    buzz: null,
    grow: null, // すぐ、伸びた形になる
    tally: null, // 始めから出そろっている
  });

  // 引く手ざわり（長さの単位はマス、速さは1秒に進むマス）
  ui.dragFeel = Object.freeze({
    push: 0.28, // 出口の前から外へこれだけ押したら、指を離す前に出る
    corner: 0.5, // 出口へ押したとき、出口の列（行）からのずれを、ここまでは合わせてやる
    stray: 1, // 指が出口の列（行）から横へこれより離れていたら、外へ押したとみなさない（離す前に急に出ない）
    detour: 0.25, // 回り道の1マスを、指からの遠さ何マス分と数えるか（小さいほど、回り込んで指を追う）
    speed: 40, // 角を回り込むときに、ブロックが指を追いかける速さ（まっすぐ動けるときは遅れない）
    snap: 0.36, // 次のマスへこれだけ入っていたら、離したとき次のマスに吸い付く
    grab: 0.3, // ブロックのふちから、このくらい外を押してもつかめる
    slop: 0.35, // 指の動きがこれ以下なら、引いたのではなくタップ
    flyMin: 11, // 出ていく速さの下限と上限（あいだは、指の速さのまま）
    flyMax: 45,
    recall: 80, // 指の速さを測る長さ（ミリ秒）
  });

  ui.motionOverride = null; // 自己テストだけが使う：'normal' ／ 'reduce'
  ui.isReduced = function () {
    if (ui.motionOverride) return ui.motionOverride === 'reduce';
    try {
      return globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (e) {
      return false;
    }
  };
  // full：動きを減らす設定でも、ふつうの数を返す（止めて見せる見本が使う）
  ui.timing = function (full) {
    return !full && ui.isReduced() ? REDUCED : NORMAL;
  };
})();
