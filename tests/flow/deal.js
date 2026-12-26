'use strict';
// 盤の引き直し（持ち主：qa。T-505）。
// ゲームの盤は、面ごとに決まった20盤になった。通しプレイの盤が20に偏らないように、材料の盤300
// （loadPoolEngine）から、面の条件（config.islands の1つめ）に合う盤を面の順に引いて、島の割り当てを入れ替える。
// 前の版の「回ごとに盤を引く」の代わり。create も parse も、この割り当て（Dopa.boards.islands）を読むので、
// 引いた盤の途中の回も、保存して読み直せる（読むときは、書いたときと同じ引き方にしておく）。
// 同じ名前なら同じ引き方。null は、ゲームに入っている割り当て。

module.exports = function dealer(Dopa) {
  const usual = Dopa.boards.islands;
  const fits = (face) => (d) =>
    d.w === face.w && d.h === face.h && d.exits.length === face.colors && d.setups >= face.setups[0] && d.setups <= face.setups[1];
  const pools = {};
  for (const mode of ['normal', 'dopa']) pools[mode] = Array.from(Dopa.config.islands[0][mode], (face) => Array.from(Dopa.boards[mode]).filter(fits(face)));
  const seen = new Set();

  function use(name) {
    if (name === null) {
      Dopa.boards.islands = usual;
      return name;
    }
    const rng = Dopa.rng.create(`deal ${name}`);
    const island = {};
    for (const mode of ['normal', 'dopa']) {
      const ids = [];
      for (const pool of pools[mode]) {
        const id = rng.pick(pool.filter((d) => !ids.includes(d.id))).id;
        ids.push(id);
        seen.add(id);
      }
      island[mode] = ids;
    }
    Dopa.boards.islands = [island];
    return name;
  }

  return { use, seen };
};
