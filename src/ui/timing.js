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
    rise: 900, // ハートが浮かんで消えるまで
    rocket: 120, // 花火と花火のあいだ
    spark: 620, // 花火の星が開いて消えるまで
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
    back: 200, // もどしたブロックが、元のマスに帰る
    confirm: 3000, // 「おわる」を1回押してから、元の言葉に戻るまで
    // 面の始めと終わり
    clearWait: 20, // 最後の1個がはじけてから、評価の札まで
    // 評価の札。評価の言葉といっしょに出て、順に数え上がる。1回押せば全部出そろい、もう1回押せば次の面へ
    cardStep: { combo: 160, moves: 380, score: 620, shards: 860 }, // 札が出てから、それぞれが出るまで
    cardCount: 220, // 数が0から数え上がる長さ
    cardOpen: 980, // 札が出てから、全部出そろうまで
    cardShow: { plain: 800, good: 900, close: 1200, great: 1300, best: 1700 }, // 出そろってから、自動で次の面へ進むまで
    cardSeen: { plain: 250, good: 250, close: 450, great: 500, best: 700 }, // 連打しても、出そろった札をこれだけは見せる
    cardPop: 340, // スコアがはねる
    cardBits: { plain: 4, good: 6, close: 9, great: 11, best: 14 }, // 札から散るしずく（1色あたり）
    banner: 220,
    enter: 260, // 面の始めにブロックが出てくる
    hop: 900, // アイテムのボタンがはねて誘う
    guard: 350, // 結果が出た直後、連打で押してしまわないように待つ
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
    rise: 0,
    rocket: 0,
    spark: 0,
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
    back: 0,
    ring: 0,
    lastBreak: 90,
    cardStep: { combo: 60, moves: 120, score: 180, shards: 240 },
    cardCount: 0,
    cardOpen: 300,
    cardPop: 0,
    banner: 0,
    enter: 0,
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
  ui.timing = function () {
    return ui.isReduced() ? REDUCED : NORMAL;
  };
})();
