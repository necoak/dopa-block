'use strict';
// 盤を選ぶ道具（tools/boards.mjs の --pick）のテスト（docs/api.md 11.11節、docs/backlog.md T-519）。
// 組の決まりは、道具の関数を使わずに数え直す（tests/helpers/made.js）。1枚ずつ遊ばせるのは時間がかかるので、組を作る所は、でたらめな答えを渡して確かめ、
// 本当に遊ばせるのは、いま入っている島の盤の1組だけ。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { loadEngine, madeFile, ENGINE_DIR, POOL_FILE, ROOT } = require('../helpers/engine.js');
const { plain } = require('../helpers/boards.js');
const { KINDS, isRainbow, fits, loadMade } = require('../helpers/made.js');

const tool = import('../../tools/boards.mjs');
const TOOL = path.join(ROOT, 'tools', 'boards.mjs');
const kinds = tool.then(({ MADE }) => Object.entries(MADE).map(([name, item]) => ({ name, ...item, ...loadMade(item.island) })));

const HARD = [8, 10];
const CALM = [5, 9];
const FAIR = [3, 4, 6, 7, 8, 10]; // 「すごーい！」以上が、両方の自動プレイで100%か0%になる盤を避ける面（D-082(3)）

// でたらめな答え。1割は条件に合わず、1割はかたよる（通常だけ）。盤1つなら、いつも同じ
function fakeRates({ Dopa, baseIds }) {
  const rates = new Map();
  return (kind, data) => {
    if (!rates.has(data.id)) {
      const rng = Dopa.rng.create('pick.test ' + data.id);
      const share = (low, high) => low + (rng.int(1001) / 1000) * (high - low);
      const high = rng.int(10) ? 0.5 : 1;
      const hard = data.h === 6 ? 1 : share(0.5, 1);
      const saves = { hammer: share(0.2, 0.6), bomb: share(0.3, 0.8), rocket: share(0.3, 0.8) };
      rates.set(data.id, {
        problems: rng.int(10) ? [] : ['だめな盤'],
        base: baseIds(kind, data)[0],
        needed: rng.int(4) === 0,
        ...(kind === 'normal' && { solo: { greedy: { clear: hard, high }, ahead: { clear: 0.99, high } }, alone: { clear: hard, best: 0.1, saves } }),
      });
    }
    return rates.get(data.id);
  };
}
const idsOf = (sets) => sets.map((set) => KINDS.map((kind) => set[kind].map((c) => c.data.id)));
const differ = (a, b) => a.filter((id) => !b.includes(id)).length;

test('組の決まり（どの種類も）：面の条件・始めのにじ・もとの盤・かたより・ドパモードの5・9面め。組どうしは、通常の盤が5枚以上ちがう。同じシードなら同じ', async () => {
  const { facesToPick, makeSets } = await tool;
  for (const made of await kinds) {
    const { name, Dopa, at, faces, baseIds, openOf, usedIds, sets: rows } = made;
    const rateOf = fakeRates(made);
    const make = (seed) => makeSets(Dopa, facesToPick(Dopa, name), rateOf, { seed, count: 6 });
    const sets = make(1);
    assert.equal(sets.length, 6, name);
    const before = Object.fromEntries(KINDS.map((kind) => [kind, new Set(usedIds(kind, at))]));
    for (const set of sets) {
      for (const face of faces) {
        const { data } = set[face.kind][face.stage - 1];
        const where = `--${name} ${face.name} ${data.id}`;
        assert.ok(fits(face, face.kind, data), where);
        const { first } = rows.find((s) => s.kind === face.kind && s.stages.includes(face.stage));
        if (first) assert.ok(data.blocks.some((b, id) => isRainbow(b) && openOf(data).includes(id) === (first === 'open')), where);
        const { problems, solo } = rateOf(face.kind, data);
        assert.deepEqual(problems, [], where);
        if (face.kind === 'normal' && FAIR.includes(face.stage)) assert.ok(solo.greedy.high < 1, `${where}：かたよる`);
      }
      for (const kind of KINDS) {
        const bases = set[kind].map((c) => baseIds(kind, c.data)[0]);
        assert.equal(new Set(bases).size, 10, `${name} ${kind}`);
        assert.ok(bases.every((id) => !before[kind].has(id)));
      }
      for (const calm of CALM) {
        for (const hard of HARD) {
          const [few, many] = [calm, hard].map((stage) => set.dopa[stage - 1].data);
          assert.ok(few.blocks.length < many.blocks.length && openOf(few).length > openOf(many).length, `${name} ドパモードの${calm}面めと${hard}面め`);
        }
      }
    }
    const ids = idsOf(sets);
    ids.forEach(([a], i) => ids.slice(0, i).forEach(([b]) => assert.ok(differ(a, b) >= 5, `${name}：${a} と ${b}`)));
    if (name === 'walls') {
      assert.deepEqual(idsOf(make(1)), ids);
      assert.notDeepEqual(idsOf(make(2)), ids);
    }
    // 仕掛けが要る盤を先に入れる：4枚に1枚しかないのに、10面の半分より多い
    const needed = sets.flatMap((set) => set.normal).filter((c) => c.needed).length;
    assert.ok(needed > 30, `${name}：要る盤 ${needed}/60`);
  }
});

test('--fix：決めうちの面は、どの組もその盤。残りが少なければ、その面だけちがう組。置けない盤・もとの盤が重なる盤は、理由を言って断る', async () => {
  const { facesToPick, makeSets } = await tool;
  const made = (await kinds)[1];
  const { name, Dopa, at, game, baseIds, face, boardsFor } = made;
  const good = fakeRates(made);
  const rateOf = (kind, data) => ({ ...good(kind, data), problems: [] }); // どの盤も条件に合うことにする
  const { normal, dopa } = game.islands[at];
  const fixOf = (ids, stages = ids.map((_, i) => i + 1)) => Object.fromEntries(stages.map((stage) => [stage, ids[stage - 1]]));
  const make = (fix, rates = rateOf) => makeSets(Dopa, facesToPick(Dopa, name, { normal: {}, dopa: {}, ...fix }), rates, { seed: 1, count: 6 });
  const fair = (kind, data) => ({ ...rateOf(kind, data), ...(kind === 'normal' && { solo: { greedy: { clear: 0.9, high: 0.5 }, ahead: { clear: 1, high: 0.5 } } }) });

  for (const [a, b] of idsOf(make({ normal: { 8: normal[7] }, dopa: { 5: dopa[4] } }, fair))) assert.deepEqual([a[7], b[4]], [normal[7], dopa[4]]);
  const nine = idsOf(make({ normal: fixOf(normal, [1, 2, 3, 4, 5, 6, 7, 8, 9]) }, fair));
  assert.equal(nine.length, 6);
  assert.equal(new Set(nine.map(([a]) => a[9])).size, 6);
  for (const [a] of nine) assert.deepEqual(a.slice(0, 9), normal.slice(0, 9));
  assert.deepEqual(idsOf(make({ normal: fixOf(normal), dopa: fixOf(dopa) }, fair)), [[normal, dopa]]);

  assert.throws(() => make({ normal: { 1: normal[7] } }), { code: 2, message: new RegExp(`${normal[7]} は.*1面めの条件に合う盤ではない`) });
  const bad = (kind, data) => (data.id === normal[7] ? { problems: ['上限に着く'] } : fair(kind, data));
  assert.throws(() => make({ normal: { 8: normal[7] } }, bad), { code: 2, message: /8面めに置けない：上限に着く/ });
  const lean = (kind, data) => (data.id === normal[7] ? { ...fair(kind, data), solo: { greedy: { clear: 1, high: 1 }, ahead: { clear: 1, high: 1 } } } : fair(kind, data));
  assert.throws(() => make({ normal: { 8: normal[7] } }, lean), { code: 2, message: /両方の自動プレイで100%/ });
  // 5面めと9面めに、同じもとの盤の、ちがう盤
  const twins = boardsFor(face('normal', 5)).map((b) => ({ ...b, base: baseIds('normal', b)[0] }));
  const same = (kind, data) => ({ ...fair(kind, data), ...(twins.slice(0, 2).some((b) => b.id === data.id) && { base: 'n000' }) });
  assert.throws(() => make({ normal: { 5: twins[0].id, 9: twins[1].id } }, same), { code: 1, message: /もとの盤が重ならない/ });
});

test('I3・I7 に合うか：目標は tools/sim.mjs と同じ数。目標のすぐそばは「きわ」', async () => {
  const { PICK_GOAL, fitOf } = await tool;
  const sim = fs.readFileSync(path.join(ROOT, 'tools', 'sim.mjs'), 'utf8');
  for (const line of [`const OTHERS = [${PICK_GOAL.greedy.join(', ')}];`, `const HARD = [${PICK_GOAL.hard.join(', ')}];`, `const EASY_MOST = ${PICK_GOAL.easyMost};`, `ahead.clearRate >= ${PICK_GOAL.ahead} &&`, 'const SHARE = { ahead: 0.1,']) {
    assert.ok(sim.includes(line), `tools/sim.mjs に ${line} がない`);
  }
  const fit = (greedy, ahead, rate) => fitOf({ greedy: { clear: greedy, n: 400 }, ahead: { clear: ahead, n: 40 }, top: { stage: 4, rate, n: 400 } });
  assert.deepEqual(fit(0.55, 1, 0.05), { fit: 2, why: '' });
  assert.deepEqual(fit(0.59, 1, 0.05), { fit: 1, why: 'I3 目先が高い' }); // 400回のぶれは2.5ポイント
  assert.deepEqual(fit(0.61, 0.85, 0.05), { fit: 0, why: 'I3 目先が高い・I3 2手先が低い' });
  assert.deepEqual(fit(0.39, 1, 0.095), { fit: 0, why: 'I3 目先が低い' });
  assert.deepEqual(fit(0.5, 1, 0.095), { fit: 1, why: 'I7 4面め' });
  assert.deepEqual(fit(0.5, 1, 0.11), { fit: 0, why: 'I7 4面め' });
});

test('--pick を通しで（入っている島2の盤を全部決めうち）：数は、入っている盤で遊ばせた数と同じ。作業フォルダのほかは変えない。並べる数を変えても、残した答えからでも、同じ', async () => {
  const { MADE, findSetups } = await tool;
  const name = 'walls';
  const { island: key } = MADE[name];
  const { at, game, boards, baseIds, Dopa } = loadMade(key);
  const { normal, dopa } = game.islands[at];
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dopa-pick-test-'));
  const files = [path.join(ENGINE_DIR, 'boards.js'), path.join(ENGINE_DIR, 'config.js'), POOL_FILE, ...Object.values(MADE).map((item) => madeFile(item.island))];
  const read = () => files.map((file) => fs.readFileSync(file, 'utf8'));
  const before = read();
  const fix = [...normal, ...dopa].map((id, i) => `${(i % 10) + 1}=${id}`).join();
  const run = (workers) => spawnSync(process.execPath, [TOOL, '--pick', `--${name}`, '--work', work, '--n', '20', '--fix', fix, '--workers', String(workers)], { encoding: 'utf8' });
  try {
    const first = run(4);
    assert.equal(first.status, 0, first.stderr + first.stdout);
    assert.deepEqual(read(), before);
    const answers = path.join(work, `pick-${name}.json`);
    assert.deepEqual(fs.readdirSync(work), [path.basename(answers)]);

    // 表：入っている盤で、同じシードから遊ばせた数
    const Game = loadEngine();
    const rows = (n, player, stage) => Game.sim.many({ n, mode: 'normal', player, island: at + 1, stage });
    const percent = (list) => `${((list.filter((r) => r.cleared).length / list.length) * 100).toFixed(1)}%`;
    const through = rows(20, 'greedy', 1);
    const endRate = (stage) => {
      const seen = through.filter((r) => r.log.some((s) => s.stage === stage));
      return `${((seen.filter((r) => r.log.at(-1).stage === stage && !r.cleared).length / seen.length) * 100).toFixed(1)}%`;
    };
    const cells = first.stdout.split('\n').find((line) => line.startsWith('| A')).split('|').map((cell) => cell.trim());
    assert.deepEqual([cells[3], cells[4], cells[5], cells[7], cells[8]], [percent(through), percent(rows(20, 'greedy', 6)), percent(rows(2, 'ahead', 1)), endRate(8), endRate(10)]);
    const [, top, rate] = /^(\d+)面め (.+)$/.exec(cells[6]);
    const easy = [1, 2, 3, 4, 5, 6, 7, 9].map((stage) => [stage, endRate(stage)]);
    assert.equal(easy[top - (top === '9' ? 2 : 1)][1], rate);
    assert.ok(easy.every(([, other]) => parseFloat(other) <= parseFloat(rate)), String(easy));
    // 貼れる行：いま入っている行と、1文字も同じ
    const block = first.stdout.slice(first.stdout.indexOf('    {\n'), first.stdout.indexOf('    },\n') + 7);
    assert.ok(before[0].includes(block) && block.includes(normal[0]), block);

    // 1枚ずつの答え：要る盤は、仕掛けを外した盤を別に解いた数。アイテムで助かる割合は、始めからアイテムを持って遊ばせた数
    const saved = Object.entries(JSON.parse(fs.readFileSync(answers, 'utf8')).answers);
    let needed = 0;
    for (const kind of KINDS) {
      for (const id of game.islands[at][kind]) {
        const { walls, ...b } = boards[kind].find((d) => d.id === id);
        const rates = saved.filter(([key2, answer]) => key2.startsWith(`${kind} `) && answer.base === baseIds(kind, b)[0]);
        assert.equal(rates.length, 1, id);
        const found = findSetups(Dopa, Dopa.board.fromData(b), { max: b.setups });
        assert.equal(rates[0][1].needed, found.setups !== b.setups, id);
        if (rates[0][1].needed) needed += 1;
      }
    }
    assert.equal(cells[9], `${needed}/20`);
    const third = boards.normal.find((d) => d.id === normal[2]);
    const { alone } = saved.find(([key2, answer]) => key2.startsWith('normal ') && answer.base === baseIds('normal', third)[0])[1];
    const Alone = loadEngine();
    Alone.config.islands = [{ ...Alone.config.islands[at], normal: [Alone.config.islands[at].normal[2]] }];
    Alone.boards.islands = [{ normal: [third.id], dopa: [] }];
    const cleared = (items) => {
      Alone.config.runs.normal.startItems = items;
      return Alone.sim.many({ n: 240, mode: 'normal', player: 'greedy' }).filter((r) => r.cleared).length;
    };
    const bare = cleared([]);
    assert.equal(Math.round(alone.clear * 240), bare);
    assert.ok(bare < 240, '消し切れない回がないと、確かめられない');
    assert.equal(Math.round(alone.saves.bomb * (240 - bare)), cleared(['bomb']) - bare);

    // 組の答えだけを消して、並べる数を変えて回し直す
    const file = JSON.parse(fs.readFileSync(answers, 'utf8'));
    for (const [key2] of saved) if (!/^(normal|dopa) /.test(key2)) delete file.answers[key2];
    fs.writeFileSync(answers, JSON.stringify(file));
    assert.equal(run(1).stdout, first.stdout);
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(answers, 'utf8')).answers).sort(), saved.map(([key2]) => key2).sort());
    assert.deepEqual(read(), before);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test('要る盤（にじ）：もとの色にもどした盤を別に解いて、下ごしらえの最少の数が変わる・同じ数では解けない盤', async () => {
  const { runJobs, findSetups } = await tool;
  const { Dopa, pool, boardsFor, face, baseIds } = loadMade('rainbow');
  const some = [['normal', 5, 4], ['normal', 1, 1], ['dopa', 10, 2]].flatMap(([kind, stage, n]) => boardsFor(face(kind, stage)).slice(0, n).map((data) => ({ made: 'rainbow', kind, data })));
  const rates = await runJobs(some.map((rate) => ({ rate })), 4);
  const wants = some.map(({ kind, data }) => {
    const base = pool[kind].find((d) => d.id === baseIds(kind, data)[0]);
    const blocks = data.blocks.map((v) => base.blocks.find((u) => u.slice(1).join() === v.slice(1).join()));
    const found = findSetups(Dopa, Dopa.board.fromData({ ...data, blocks }), { max: data.setups });
    return !found || found.setups !== data.setups;
  });
  assert.deepEqual(rates.map((rate) => rate.needed), wants);
  assert.equal(new Set(wants).size, 2, '要る盤と、要らない盤の両方で確かめる');
});

test('runJobs：stop が true になったら、残りの仕事を始めない。始めた仕事の答えは、全部返る', async () => {
  const { runJobs } = await tool;
  const Dopa = loadEngine();
  const check = { kind: 'dopa', data: plain(Dopa.boards.dopa[0]) };
  let asked = 0;
  const found = await runJobs([1, 2, 3, 4, 5, 6].map(() => ({ check })), 2, undefined, () => (asked += 1) > 3);
  assert.deepEqual(plain(Array.from(found)).slice(0, 3), [[], [], []]);
  assert.deepEqual(Array.from(found).slice(3), [undefined, undefined, undefined]);
});

test('試す数（tries）をあとから足しても同じ：半分で回したフォルダに、足りない --part だけを足すと、始めから全部回したのと同じ材料になる', async () => {
  const { searchPart, mergeParts } = await tool;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dopa-tries-test-'));
  try {
    const { sets: all, Dopa } = (await kinds).find((kind) => kind.name === 'rainbow'); // 集め方は、どの種類も同じ。1つに決めておく（種類によっては、半分でも、たまたま同じ材料になる）
    const full = all.filter((s) => s.kind === 'dopa').slice(-1).map((set) => ({ ...set, tries: 40, count: 6 })); // 早く回る、ドパモードの組で
    const half = full.map((set) => ({ ...set, tries: 20 }));
    const run = async (folder, sets, parts, of) => {
      for (const set of sets) for (const part of parts) await searchPart({ set, seed: 1, part, of, work: path.join(root, folder), workers: 4 });
    };
    const merged = (folder, sets) => mergeParts(Dopa, { sets, seed: 1, work: path.join(root, folder) });
    await run('a', full, [1, 2, 3, 4], 4);
    await run('b', half, [1, 2], 2); // 半分の数を、半分の数に分けて回す
    assert.deepEqual(merged('b', half).short, []);
    assert.deepEqual(merged('b', full).short, full.map((set) => `${set.name}：20〜39 番めの盤をまだ回していない`));
    await run('b', full, [3, 4], 4); // もとの数に戻して、うしろの半分だけ
    const [a, b] = [merged('a', full), merged('b', full)];
    assert.deepEqual([a.short, b.short], [[], []]);
    assert.equal(b.source, a.source);
    assert.notEqual(merged('b', half).source, a.source, '半分では、ちがう材料になる');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('--pick の使い方の間違いは終了コード2。--sets・--n・--fix は、--pick だけ', async () => {
  const [{ name }] = await kinds;
  const work = path.join(os.tmpdir(), 'dopa-pick-none');
  const ok = ['--pick', `--${name}`, '--work', work];
  const wrong = [
    ['--pick', '--work', work], ['--pick', `--${name}`], [...ok, '--sets', '0'], [...ok, '--n', '1.5'], [...ok, '--fix', '11=n301'], [...ok, '--fix', '8:n445'],
    [...ok, '--fix', '8=n445,8=n446'], [...ok, '--dry'], ['--check', '--sets', '3'], ['--make', `--${name}`, '--fix', '1=n301'],
  ];
  for (const args of wrong) {
    const r = spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8' });
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /使い方/);
  }
  const r = spawnSync(process.execPath, [TOOL, ...ok, '--fix', '8=n999'], { encoding: 'utf8' });
  assert.deepEqual([r.status, r.stderr], [2, `組を作れない。--fix の n999 は、--${name} の材料の、8面めの条件に合う盤ではない\n`]);
  assert.equal(fs.existsSync(work), false);
});
