'use strict';
// 重い通しを、別のスレッドで走らせる（持ち主：qa。H-026）。
//
// `node --test tests/` の入口（tests/index.js）は、全部のファイルを1つのプロセスで順に回す。
// テストファイルの test を `require('./thread.js')(__filename)` にすると、そのファイルを読み込んだ時点で、
// 中身が別のスレッドで走り始め、ほかのテストと並んで進む。テストの名前・数・中身は変わらない。
// 失敗の文と t.diagnostic は、同じ名前のテストにそのまま出る。結果が返らなければ不合格（合格にはならない）。
// テストの中身で使えるのは、t.diagnostic だけ（t のほかの働きが要るテストは、node:test を直接使う）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { Worker, isMainThread, workerData, parentPort } = require('node:worker_threads');

// スレッドの中：名前と中身を集めて、ファイルを読み終えたら順に走らせる
function collector() {
  const list = [];
  setImmediate(async () => {
    for (const [name, fn] of list) {
      const notes = [];
      let error = null;
      try {
        await fn({ diagnostic: (text) => notes.push(String(text)) });
      } catch (thrown) {
        error = String((thrown && thrown.stack) || thrown);
      }
      parentPort.postMessage({ name, notes, error });
    }
  });
  return (name, fn) => list.push([name, fn]);
}

// こちら側：同じ名前のテストを登録して、スレッドの返事を待つ
function waiter(file) {
  const slots = new Map(); // 名前 → { promise, resolve }
  let dead = null; // スレッドが終わったあとは、返事のない名前をこの文で不合格にする
  const slotOf = (name) => {
    if (!slots.has(name)) {
      let resolve;
      const promise = new Promise((r) => (resolve = r));
      slots.set(name, { promise, resolve });
      if (dead) resolve({ notes: [], error: dead });
    }
    return slots.get(name);
  };
  const fail = (text) => {
    dead = dead || text;
    for (const slot of slots.values()) slot.resolve({ notes: [], error: dead }); // 返事の来た名前は、もう変わらない
  };
  const worker = new Worker(file, { workerData: { file } });
  worker.on('message', (m) => slotOf(m.name).resolve(m));
  worker.on('error', (error) => fail(`別のスレッドが落ちた: ${(error && error.stack) || error}`));
  worker.on('exit', (code) => fail(`別のスレッドが、このテストの結果を返さずに終わった（終了コード ${code}）`));

  const names = new Set();
  return (name, fn) => {
    assert.ok(typeof name === 'string' && typeof fn === 'function', '名前と中身だけを渡す');
    assert.ok(!names.has(name), `同じ名前のテストがある: ${name}`);
    names.add(name);
    const slot = slotOf(name);
    test(name, async (t) => {
      const { notes, error } = await slot.promise;
      for (const note of notes) t.diagnostic(note);
      if (error !== null) assert.fail(error);
    });
  };
}

module.exports = (file) => (!isMainThread && workerData && workerData.file === file ? collector() : waiter(file));
