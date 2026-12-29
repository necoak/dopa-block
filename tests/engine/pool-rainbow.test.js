'use strict';
// にじの盤の材料（tests/helpers/pool-rainbow.js）の、にじだけの分（docs/api.md 11.10節、docs/backlog.md T-514）。ほかの種類と同じ確かめは pool-made.test.js。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadRainbowEngine } = require('../helpers/engine.js');
const { plain } = require('../helpers/boards.js');
const { isRainbow, firstUnfilled, loadMade } = require('../helpers/made.js');

const { Dopa, boards, pool, game, all, faces, face, boardsFor, baseIds, openOf, usedIds } = loadMade('rainbow');
const B = Dopa.board;
const tool = import('../../tools/boards.mjs');

// 始めのにじ：1面め（ドパモードは1・2面めの材料）は、すぐ出せるものが1個以上（紹介）、ほかは、すぐ出せないものが1個以上（掘り出す）
const isIntro = ({ kind, stage }) => stage <= (kind === 'normal' ? 1 : 2);
const openIds = new Map(all.map(([, b]) => [b, openOf(b)]));
const isFirstRight = (f, b) => b.blocks.some((v, id) => isRainbow(v) && openIds.get(b).includes(id) === isIntro(f));
const choicesFor = (f) => boardsFor(f).filter((b) => isFirstRight(f, b));

test('にじの盤には、どれも、にじがある。始めのにじまで合う面に、どれも置ける。読み込む関数（ファイルの先頭に書いた名前）でも、同じ盤になる', () => {
  const placed = new Set(faces.flatMap(choicesFor));
  for (const [, b] of all) {
    assert.ok(b.blocks.some(isRainbow), b.id);
    assert.ok(placed.has(b), `${b.id}：置ける面がない`);
  }
  assert.deepEqual(plain(loadRainbowEngine().boards), boards);
});

test('選べる数：始めのにじまで合う盤だけで、もとの盤が1つも重ならないように、20面を埋められる。どの面も、もとの盤を5つ以上から選べる', () => {
  const choices = faces.map((f) => [...new Set(choicesFor(f).flatMap((b) => baseIds(f.kind, b)))]);
  choices.forEach((ids, i) => assert.ok(ids.length >= 5, `${faces[i].name}：もとの盤 ${ids.length}`));
  assert.equal(firstUnfilled(choices), -1);
});

test('もとの色にもどしたときの下ごしらえ：もとの盤の色で作り直した盤を解いた数と同じ。同じ数で解けなければ needed', async () => {
  const { checkMade, findSetups } = await tool;
  const seen = new Set();
  // 解くのが速い、下ごしらえ0と1の盤で
  for (const [kind, b] of all.filter(([, d]) => d.setups < 2 && d.h === 6)) {
    if (kind === 'normal' && b.setups > 0 && seen.has('normal 1')) continue; // 1枚だけで遊ばせるので時間がかかる。1盤だけ
    const base = pool[kind].find((d) => d.id === baseIds(kind, b)[0]);
    const blocks = b.blocks.map((v) => base.blocks.find((u) => u.slice(1).join() === v.slice(1).join()));
    const found = findSetups(Dopa, B.fromData({ ...b, blocks }), { max: b.setups });
    const { plain: setups, needed } = checkMade(Dopa, 'rainbow', kind, b);
    assert.deepEqual([setups, needed], [found && found.setups, found === null], b.id);
    seen.add(`${kind} ${b.setups}`).add(needed);
  }
  assert.ok(seen.has(true) && seen.has(false) && seen.has('normal 1'), [...seen].join('、'));
});

test('だめなにじの盤は、不合格になる：前の島の盤のブロックをにじに替えただけ・にじの数や始めのにじが合わない', async () => {
  const { checkMade } = await tool;
  const has = (data, why, kind = 'normal') => {
    const { problems } = checkMade(Dopa, 'rainbow', kind, data);
    assert.ok(problems.some((p) => why.test(p)), `${why} が ${problems}`);
  };
  const [b] = choicesFor(face('normal', 1));
  const base = pool.normal.find((d) => d.id === baseIds('normal', b)[0]);
  has({ ...b, blocks: base.blocks }, /にじ 0個の面がない/);
  has({ ...b, blocks: base.blocks.map((v, i) => (i < 4 ? ['rainbow', ...v.slice(1)] : v)) }, /にじ 4個の面がない/);
  // もとの盤：島1の1面めと、島2の1面めのもとの盤（ブロック1個をにじに替えただけ）
  const rainbowFirst = (id) => {
    const d = pool.normal.find((v) => v.id === id);
    return { ...d, blocks: d.blocks.map((v, i) => (i === 0 ? ['rainbow', ...v.slice(1)] : v)) };
  };
  has(rainbowFirst('n004'), /もとの盤 n004 は、島1で使っている/);
  const [second] = baseIds('normal', game.normal.find((d) => d.id === game.islands[1].normal[0]));
  has(rainbowFirst(second), new RegExp(`もとの盤 ${second} は、島2で使っている`));
  // 始めにすぐ出せるにじしかない盤は、1面めのほか（5・9面め）には置けない
  const calm = pool.normal.find((d) => d.setups === 0 && !usedIds('normal', 2).includes(d.id));
  const open = openOf(calm).slice(0, 2);
  has({ ...calm, blocks: calm.blocks.map((v, i) => (open.includes(i) ? ['rainbow', ...v.slice(1)] : v)) }, /始めのにじが、置ける組の決まりに合わない/);
});
