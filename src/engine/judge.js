'use strict';
// クリア不能の判定（docs/api.md 3.3節、企画書4・6節。D-047・D-048）。Dopa.judge。通常だけで使う。
//
// いちばん大事な決まり：**まだ消し切れるのに false と言わない**。false は「規則のどんな指し方でも、もう消し切れない」と
// 確かに言えるときだけ。計算を打ち切ったら null。
//
// 言い切れるわけ（企画書4節：ブロックが減って、できなくなることはない）：
// - アイテムなし：1手で変わるのは1個だけなので、要る手数は、残りのブロック ＋ 下ごしらえ（置き直す手）の最少の数
// - ハンマー：いつ壊しても、そのブロックを「始めからない」とした盤より楽にはならない
// - バクダン・ロケット：1度も動かしていないブロックは、いまの盤で当たる分しか壊せない。動かしてから当てたブロックは、
//   その1手が、出す1手と同じだけかかっている
// - アイテムは、手数が0のときに使うと手数が増える（config.items の stuckMoves）。だから手数は、多くても、増える分を全部足した数
// - かべ（docs/api.md 11.3節）は動かず、壊れないので、上のどれも変わらない。マス目を作るときに、空きマスから除くだけ
// - にじ（11.10節）は、出られる出口が増えるだけで、どの出口から出ても残る盤は同じなので、上のどれも変わらない。
//   5番めの色として数えるだけ（番号も、表の大きさも、colorsOf から。片方だけ直すと、例外なしで、まだできる回を終わらせる）
//
// 下ごしらえの数え方は tools/boards.mjs と同じ（出せるものを全部出す → 置き直し1手ずつの幅優先）。
// 遊んでいる端末で毎手動くので、マスの集まりを32ビットの整数2つ（lo・hi）で持つ：横8マスずつ並べた64マスで、
// 盤の外のマスは「空いていない」にしておくので、ずらしても隣の行へ回りこまない。JavaScript のずらす数は32で割った余りなので、
// マスの番号 at（0〜63）のビットは、lo でも hi でも 1 << at。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const ROW = 8; // 1行のビットの数（盤の横はこれより小さく、縦はこれ以下）
  const HALF = 32; // lo に入るマスの数（番号がこれより小さいマスが lo、ほかが hi）

  const sorted = (codes) => codes.sort((a, b) => a - b);

  // 四角の中のマスの集まり [lo, hi]
  function cellsOf({ x, y, w, h }) {
    const set = [0, 0];
    for (let at = y * ROW + x; h > 0; h -= 1, at += ROW) set[at < HALF ? 0 : 1] |= ((1 << w) - 1) << at;
    return set;
  }

  // list を順に ask にかけて、はじめの false でない答え（届く・分からない）を返す。全部 false なら false
  function firstHope(list, ask) {
    for (const one of list) {
      const answer = ask(one);
      if (answer !== false) return answer;
    }
    return false;
  }

  // 残っているアイテム（config.items の順）
  const heldOf = (items) => Dopa.config.items.filter(({ key }) => items[key] > 0);

  // -------------------------------------------------------------------------
  // いま調べている盤（外から呼ばれるたびに load が入れ直す。前の答えは残らない）
  // -------------------------------------------------------------------------
  // ブロックは「種類（色と大きさ）の番号 × 64 ＋ 左上のマス」の1つの数（code）、盤のブロックは、小さい順に並べた code の配列。
  // 同じ種類のブロックが入れ替わっただけの盤は、同じ配列になる
  let board;
  let left; // あと何盤調べてよいか
  let kinds; // 種類ごとの大きさ { w, h } と、出口の前のマスの集まり { lo, hi }
  let cellLo; // code ごとの、そこにいるときのマスの集まり
  let cellHi;
  let room; // ブロックが1つもないときの空きマス [lo, hi]（盤のマスから、かべを除いたもの）
  const CODES = ROW * ROW * 64; // 1つの色の code の数（横8 × 縦8 × 64マス）

  // ブロックの色の全部。種類の番号と、表の大きさを決める
  const colorsOf = () => Dopa.config.colors.concat(Dopa.config.rainbow).map(({ key }) => key);

  // 盤を入れて、その codes を返す。調べられない大きさの盤なら null
  function load(given) {
    if (given.w >= ROW || given.h > ROW) return null;
    board = given;
    left = Dopa.config.judge.boards;
    kinds = [];
    const colors = colorsOf();
    cellLo = new Int32Array(colors.length * CODES);
    cellHi = new Int32Array(colors.length * CODES);
    room = cellsOf({ x: 0, y: 0, w: board.w, h: board.h });
    for (const { x, y } of board.walls || []) {
      const at = y * ROW + x;
      room[at < HALF ? 0 : 1] &= ~(1 << at);
    }
    return sorted(
      board.blocks.map((block) => {
        const { id, color, x, y, w, h } = block;
        const k = (colors.indexOf(color) * ROW + w) * ROW + h;
        const code = k * 64 + y * ROW + x;
        kinds[k] = kinds[k] || { w, h, lo: 0, hi: 0 };
        // 置けるマスと出口の前は、同じ種類のブロックの1個ずつの「ほかにブロックがなければ行けるところ」を合わせたもの。
        // かべで分かれた盤では、種類の1個めだけを見ると、向こう側のブロックを「出られない」と読んで、まだできる回を終わらせる。
        // もう集めたところにいるブロックは、行けるところも同じなので、飛ばす
        if (!(cellLo[code] | cellHi[code])) {
          for (const spot of Dopa.board.reach(Object.assign({}, board, { blocks: [block] }), id)) {
            const at = spot.y * ROW + spot.x;
            [cellLo[k * 64 + at], cellHi[k * 64 + at]] = cellsOf({ x: spot.x, y: spot.y, w, h });
            if (spot.exit) kinds[k][at < HALF ? 'lo' : 'hi'] |= 1 << at;
          }
        }
        return code;
      }),
    );
  }

  // -------------------------------------------------------------------------
  // 行ける範囲
  // -------------------------------------------------------------------------
  // flood の答え（左上のマスの集まり）。毎回配列を作らないように、ここに入れる
  let areaLo;
  let areaHi;

  // 空きマス (freeLo, freeHi) の中で、code のブロックが行ける範囲。出口の前まで行けるかを返す。
  // (lo, hi) は、もう行けると分かっている範囲（省くと、いまのマスだけ）
  function flood(code, freeLo, freeHi, lo = code & HALF ? 0 : 1 << code, hi = code & HALF ? 1 << code : 0) {
    const kind = kinds[code >> 6];
    freeLo |= cellLo[code]; // 自分のいるマスは、空いているとみなす
    freeHi |= cellHi[code];
    // 左上をそのマスに置いたとき、全部のマスが空いているところだけにする
    for (let i = 1; i < kind.w; i += 1) {
      freeLo &= freeLo >>> 1;
      freeHi &= freeHi >>> 1;
    }
    for (let i = 1; i < kind.h; i += 1) {
      freeLo &= (freeLo >>> ROW) | (freeHi << (HALF - ROW));
      freeHi &= freeHi >>> ROW;
    }
    for (;;) {
      areaLo = (lo | (lo << 1) | (lo >>> 1) | (lo << ROW) | (lo >>> ROW) | (hi << (HALF - ROW))) & freeLo;
      areaHi = (hi | (hi << 1) | (hi >>> 1) | (hi << ROW) | (hi >>> ROW) | (lo >>> (HALF - ROW))) & freeHi;
      if (areaLo === lo && areaHi === hi) return ((lo & kind.lo) | (hi & kind.hi)) !== 0;
      lo = areaLo;
      hi = areaHi;
    }
  }

  // codes を置いたときの空きマス [lo, hi]。かべのマスは、いつも空いていない
  function freeOf(codes) {
    let [lo, hi] = room;
    for (const code of codes) {
      lo &= ~cellLo[code];
      hi &= ~cellHi[code];
    }
    return [lo, hi];
  }

  // 出せるものがなくなるまで出したあとの codes（出して損はない。企画書4節）
  function outAll(codes) {
    let [freeLo, freeHi] = freeOf(codes);
    let now = codes;
    for (let before = null; before !== now; ) {
      before = now;
      for (const code of before) {
        if (!flood(code, freeLo, freeHi)) continue;
        freeLo |= cellLo[code];
        freeHi |= cellHi[code];
        now = now.filter((c) => c !== code);
      }
    }
    return now;
  }

  // -------------------------------------------------------------------------
  // 下ごしらえを数える
  // -------------------------------------------------------------------------
  // max 手までの下ごしらえで消し切れるか。true ／ false（どうやっても、もっと要る）／ null（盤の数の上限で打ち切った）
  function solves(codes, max) {
    if (max < 0) return false;
    const first = outAll(codes);
    if (!first.length) return true;
    const seen = new Set(); // 調べた盤。名前は codes そのもの（縮めた数にすると、ぶつかって、まちがって終わらせる）
    let next = [];
    // はじめて見る盤なら、次に調べる盤に入れる。上限をこえたら false
    const add = (after) => {
      const name = String.fromCharCode(...after);
      if (seen.has(name)) return true;
      left -= 1;
      if (left < 0) return false;
      seen.add(name);
      return next.push(after) > 0;
    };
    if (max && !add(first)) return null;
    for (let depth = 1; depth <= max; depth += 1) {
      const layer = next;
      next = [];
      const answer = firstHope(layer, (from) => tryPuts(from, depth < max && add));
      if (answer !== false) return answer;
    }
    return false;
  }

  // 出せるもののない盤 codes から、1個を置き直す手の全部。消し切れたら true、add が断ったら null、ほかは false。
  // add は、続きを調べる盤を受け取る。最後の1手なら false（出せるようにならない手は、見なくてよい）
  function tryPuts(codes, add) {
    const [freeLo, freeHi] = freeOf(codes);
    const areas = codes.map((code) => {
      flood(code, freeLo, freeHi);
      return [areaLo, areaHi];
    });
    for (let i = 0; i < codes.length; i += 1) {
      const code = codes[i];
      // このブロックがなくなったときの空きマス
      const goneLo = freeLo | cellLo[code];
      const goneHi = freeHi | cellHi[code];
      // 置いて出せるようになるのは、「このブロックがなければ出せるもの」だけ
      const wakes = codes.filter((c, k) => k !== i && flood(c, goneLo, goneHi, areas[k][0], areas[k][1]));
      if (!add && !wakes.length) continue;
      for (let at = 0; at < 64; at += 1) {
        const to = (code & ~63) + at;
        if (to === code || !(areas[i][at < HALF ? 0 : 1] & (1 << at))) continue;
        const opens = wakes.some((c) => flood(c, goneLo & ~cellLo[to], goneHi & ~cellHi[to]));
        if (!opens && !add) continue;
        let after = sorted(codes.map((c) => (c === code ? to : c)));
        if (opens) after = outAll(after);
        if (!after.length) return true;
        if (add && !add(after)) return null;
      }
    }
    return false;
  }

  // -------------------------------------------------------------------------
  // アイテム
  // -------------------------------------------------------------------------
  // そのアイテムを使ったあとの codes の全部（同じ壊れ方は1つにまとめる。どこに当たるかは規則の層が知っている）
  function usesOf(codes, { key, dirs = [null] }) {
    const out = {};
    for (const dir of dirs) {
      for (let at = 0; at < 64; at += 1) {
        const hit = Dopa.board.area(board, key, { x: at % ROW, y: Math.floor(at / ROW), dir }); // 盤の外のマスなら null
        if (!hit) continue;
        const [lo, hi] = cellsOf(hit);
        const after = codes.filter((c) => !(cellLo[c] & lo || cellHi[c] & hi));
        if (after.length < codes.length) out[after.join()] = after;
      }
    }
    return Object.values(out);
  }

  // docs/api.md 3.3節の表
  function verdict(codes, moves, items) {
    const count = codes.length;
    if (!count) return true;
    const held = heldOf(items);
    if (!held.length) return solves(codes, moves - count);
    if (!moves) return firstHope(held, (item) => tryItem(codes, items, item));
    const sum = (valueOf) => held.reduce((total, item) => total + valueOf(item) * items[item.key], 0);
    const most = moves + sum((item) => item.stuckMoves); // 使える手数の上限
    // 下の2つは、足りないと言えるときだけ false、ほかは null（x && null は、x が false のときだけ false）。
    // ハンマー1つだけ：どの1個を壊しても届かないか。1つでも「届くかもしれない」なら、そこでやめる
    if (items.hammer && sum(() => 1) === 1) return firstHope(codes, (code) => solves(codes.filter((c) => c !== code), most - count + 1)) !== false && null;
    // ほか：いまの盤で、1回に当たる最大の数の合計を引いても、足りないか
    return (count <= most || count + sum((item) => Math.min(...usesOf(codes, item).map((after) => after.length)) - count) <= most) && null;
  }

  // 手数が0のとき、item を使って届くか。どこかで届く（かもしれない）と分かったら、そこでやめる
  function tryItem(codes, items, item) {
    const rest = Object.assign({}, items, { [item.key]: items[item.key] - 1 });
    return firstHope(usesOf(codes, item), (after) => verdict(after, item.stuckMoves, rest));
  }

  // -------------------------------------------------------------------------
  // 外から呼ぶもの
  // -------------------------------------------------------------------------
  // まだ消し切れるか。true（届く）／ false（もう消し切れないと、確かに言える）／ null（分からない）
  function canClear(given, movesLeft, items) {
    if (movesLeft - given.blocks.length > Dopa.config.judge.deep) return null; // 余裕があるあいだは、調べない
    const codes = load(given);
    return codes && verdict(codes, movesLeft, items);
  }

  // 手数が0で止まったとき、使えばまだ届くかもしれないアイテムの key。
  // canClear(board, 0, items) が false なら必ず空、ほかなら1つ以上（同じ順に、同じ上限で調べる）
  function helps(given, items) {
    const codes = load(given);
    return heldOf(items)
      .filter((item) => !codes || tryItem(codes, items, item) !== false)
      .map(({ key }) => key);
  }

  // いまの盤を、アイテムを使わずに消し切るのに、確かに要る手数。
  // 下ごしらえの最少の数まで分かればその数、上限で打ち切ったら、確かに言える下限
  function need(given) {
    let setups = 0;
    // 1手ずつ増やして、「どうやっても、もっと要る」と言えるあいだ進む（解けない盤でも、マスの数で必ず止まる）
    while (setups < given.w * given.h && solves(load(given) || [], setups) === false) setups += 1;
    return given.blocks.length + setups;
  }

  Dopa.judge = { canClear, helps, need };
})(typeof globalThis !== 'undefined' ? globalThis : this);
