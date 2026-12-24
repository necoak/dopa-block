// 演出の間隔と長さ（ミリ秒）。触った感じの調整は、ここだけを書き換える（docs/backlog.md T-107 の7）。
// ゲームの数値（連鎖の「大きい」の境目、誘うまでの時間など）は Dopa.config にあり、ここには書かない。
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});

  var NORMAL = {
    // 連鎖：n個めから次までの間 ＝ gap × ratio^(n-1)（minGap まで）。道が開いて次の段に入るときは waveGap を足す。
    // 全部で chainMax を超えるなら、同じ割合で縮める
    gap: 165,
    ratio: 0.88,
    minGap: 62,
    waveGap: 45,
    chainMax: 1900,
    out: 180, // 1個が出口に吸い込まれるまで
    lastOut: 460, // 面の最後の1個（一瞬ゆっくり）
    hurryGap: 28, // 次の操作が来たとき、残りの演出をこの間隔まで縮める
    runCell: 26, // タップで走るとき、1マスあたり
    runMax: 170,
    settle: 130, // 指を離して、マスに吸い付くまで
    wiggle: 320,
    blocked: 900, // じゃまなブロックが光っている長さ
    fuse: { hammer: 130, bomb: 230 }, // アイテムの「ため」
    afterBlast: 170, // 破裂から、連鎖が始まるまで
    burst: 480, // かけらが飛んで消えるまで
    bits: 7, // 1個あたりのかけらの数
    combo: 1000, // 「○れんさ」が残っている長さ
    shake: 300,
    shakePx: 5,
    clearWait: 160, // 最後の1個から「クリア！」まで
    clearHold: 1150, // 「クリア！」から次の面まで（押せば待たない）
    enter: 260, // 面の始めにブロックが出てくる
    hop: 900, // アイテムのボタンがはねて誘う
    guard: 350, // 結果が出た直後、連打で押してしまわないように待つ
  };

  // 動きを減らす設定（prefers-reduced-motion）のとき：揺れなし、短く
  var REDUCED = Object.assign({}, NORMAL, {
    gap: 60,
    ratio: 0.9,
    minGap: 35,
    waveGap: 0,
    chainMax: 700,
    out: 90,
    lastOut: 90,
    runCell: 8,
    runMax: 50,
    settle: 60,
    wiggle: 0,
    fuse: { hammer: 40, bomb: 60 },
    afterBlast: 60,
    burst: 160,
    bits: 3,
    shake: 0,
    shakePx: 0,
    clearHold: 900,
    enter: 0,
  });

  // 引く手ざわり（単位はマス。speed は1秒に進むマス）
  ui.dragFeel = Object.freeze({
    speed: 34, // 角を回り込むときに、ブロックが指を追いかける速さ（ふつうの引きでは遅れない）
    snap: 0.36, // 次のマスへこれだけ入っていたら、離したとき次のマスに吸い付く
    corner: 0.65, // 角や細い道に入るとき、このずれまでは道に合わせてやる
    turn: 0.7, // 指からこれより離れて止まったら、回り道を探す
    overhang: 0.42, // 出口の前で、出口の外へはみ出して見せる長さ
    grab: 0.3, // ブロックのふちから、このくらい外を押してもつかめる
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

  // blockOut の並び → 1個ずつの動き始める時刻（始めの1個が 0）
  ui.chainTimes = function (outs, T) {
    var times = [];
    var at = 0;
    outs.forEach(function (o, i) {
      if (i) {
        at += Math.max(T.minGap, T.gap * Math.pow(T.ratio, i - 1));
        if (o.wave !== outs[i - 1].wave) at += T.waveGap;
      }
      times.push(at);
    });
    var room = T.chainMax - T.out;
    var scale = at > room ? room / at : 1;
    return times.map(function (t) { return Math.round(t * scale); });
  };
})();
