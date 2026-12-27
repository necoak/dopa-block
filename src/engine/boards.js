'use strict';
// 入っている盤のデータ（docs/api.md 2.5節）。Dopa.boards = { normal, dopa, islands }。どの盤も、島の面のどれか1つで使う。
// 手で書き換えるのは ISLANDS だけ。盤は node tools/boards.mjs --use が材料（tests/helpers/pool.js）から写したもの（確かめるのは --check）。
//
// 1行が1つの盤。空白で分けた4つ（かべのある盤は5つ）を並べる：
//   id
//   横・縦・下ごしらえの最少の数（1けたずつ）
//   出口：1つが4文字。色の頭文字・辺の頭文字・始まり・幅
//   ブロック：1つが5文字。色の頭文字・x・y・横・縦（並べた順が、盤の中での id）
//   かべ：1つが2文字。x・y
// 読み込むときに docs/api.md の形へ広げる。par は、通常ではブロックの数 ＋ 下ごしらえ、ドパモードでは null。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const NORMAL = [
    'n004 561 rl13bt22yr33 b3312y0021r0121b0412r4012b1311b4411b2111y4311y3521y2211r2411b0212b3221b1521',
    'n005 562 rt22br23yb22gl32 r3011r4411r0221y2521g0431b1131b0321b1011b0012r3212g0521r4111g4011',
    'n006 673 rt33bb13yr32 r2411r1413b3213r2521y2611b0312b4521r0611r2012b4013b1212y2212y0121b4312r3611y5211',
    'n066 673 rt42bl42yr23 y4412b3512r4611b0431b5212y0321b2512r1013y3021y5412y1511y0111y0611y2331b3111r5011b5611b4121',
    'n080 674 rl02bb23yr13gt12 y0231b3231g1413g3321b2413y3531y1121r3012y5011g3611y1321g0313y3411g0011g4121y5312',
    'n129 560 rr13bl42yb02 y3411y0213b4212b1211y2213y0012r1031r4011r3521y3211r1131y1521',
    'n130 560 rr22bl12yb03 y1213b0121b3211b1031y4111y2421y4011r2521b3111r2212r4411y0213r4212',
    'n154 673 rb13bt33yr03gl43 b4012r5213y3512g0031r3113y1122g0111r1312b0531r4313r1611y3411r2312b5611b0213',
    'n159 673 rb03bl13yr32gt22 y5311g1512b3231g4011r0312g1212g3413b2121b1411g2511y1012b5512g4312b0211g2212y2021b4512y0012',
    'n196 684 rb03bl42yt02gr53 r5312y2112r0612g0421y4312y4121y2612g0221g2313g4612g1011r1111b1511g3513r3031g3211b0321r3411r5511g2011y0111g1612g4511',
  ];

  const DOPA = [
    'd006 560 rb13bl03yt22 r3213b1212r4212b2312b0021y3111r2521r4411r4511y2013r1511b0212b0412y4011y4111',
    'd007 560 rr23bt23yl23 y1421b2111b2021r4111r3511y0012r3212r1012y1221r3421y0531b4511y0212r3111y4011',
    'd008 560 rt32bb03yl32 y0331b3112b1012b0521y1431r4212y0112r2021y4411y3311b2511b4511r4012y0011y2211',
    'd012 560 rr23bt03yb22 y2521r4012b0012b1212r3012r3322b2111y1421r3211b2212r0412b1021b0311b1111r4211r4511',
    'd020 560 rb03bl13yt02 r1412y3011y0213y1211r4312r2412b3221b1321y2112b3121b1021b4511r3312b0511r3511b4011',
    'd026 560 rb13br13yt03 y0112r2212r2412r1412b2131b3511y1111b3321y1031r0412b4511b3221b3411y1211r0311',
    'd035 560 rr33bl13yt23 b0022r2421y1412y3311b2511b1221r3521y2012y3013y4012r2311y0412b0311b1311r4211',
    'd037 560 rr33bb03yt12 b2313y4112y0121y3013r3421b0511b0212b1313r4311y0011y1211r3521y4011',
    'd040 560 rl33br23yt13 r2331b2231y1013y2111b3421y0012r0421y3021y4111r2521r0211b3111r2411',
    'd042 560 rt13br23yb13 b4112r0121b2421r3012b0331b2511r2211y1411b4412y1511b0221y0412r0021r3511b3211',
  ];

  // 島の面ごとの盤（docs/api.md 11.2節）。config.islands と同じ順・同じ数で、同じ盤は2度使わない。
  // ここだけは人が選んで決める（道具は、あるものをそのまま写す）
  const ISLANDS = [
    {
      normal: ['n004', 'n005', 'n006', 'n154', 'n129', 'n159', 'n066', 'n080', 'n130', 'n196'],
      dopa: ['d006', 'd007', 'd008', 'd026', 'd037', 'd042', 'd035', 'd020', 'd040', 'd012'],
    },
  ];

  const SIDES = ['top', 'right', 'bottom', 'left'];
  const colorOf = (initial) => Dopa.config.colors.find((c) => c.key[0] === initial).key;

  function unpack(line, hasPar) {
    const [id, size, exits, blocks, walls] = line.split(' ');
    const [w, h, setups] = Array.from(size, Number);
    const list = blocks.match(/.{5}/g).map((b) => [colorOf(b[0]), ...Array.from(b.slice(1), Number)]);
    const board = {
      id,
      w,
      h,
      setups,
      par: hasPar ? list.length + setups : null,
      exits: exits.match(/.{4}/g).map((e) => [colorOf(e[0]), SIDES.find((side) => side[0] === e[1]), Number(e[2]), Number(e[3])]),
      blocks: list,
    };
    if (walls) board.walls = walls.match(/../g).map((at) => Array.from(at, Number));
    return board;
  }

  Dopa.boards = {
    normal: NORMAL.map((line) => unpack(line, true)),
    dopa: DOPA.map((line) => unpack(line, false)),
    islands: ISLANDS,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
