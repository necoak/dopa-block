'use strict';
// 試遊用の1枚（tools/debug.mjs。docs/decisions.md D-098）：公開する1枚に、デバッグの塊を1つ差し込むだけで、公開する1枚には何も入らない。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..');
const TOOL = path.join(ROOT, 'tools', 'debug.mjs');
const MAIN = path.join(ROOT, 'dist', 'index.html');
const run = (...args) => spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8' });

test('デバッグの塊を1つ差し込むだけで、もとの1枚は変わらない', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dopa-debug-test-'));
  try {
    const before = fs.readFileSync(MAIN, 'utf8');
    const out = path.join(dir, 'index.html');
    assert.equal(run('--out', out).status, 0);
    const html = fs.readFileSync(out, 'utf8');
    assert.equal(fs.readFileSync(MAIN, 'utf8'), before);
    const at = before.indexOf('</body>');
    const tail = before.slice(at);
    assert.ok(html.startsWith(before.slice(0, at)) && html.endsWith(tail));
    const added = html.slice(at, html.length - tail.length);
    assert.match(added, /^<style>[^]*<\/style>\n<script>[^]*<\/script>\n$/);
    assert.doesNotThrow(() => new Function(/<script>([^]*)<\/script>/.exec(added)[1]));
    assert.doesNotMatch(added, /https?:/);
    assert.equal(run('--from', out, '--out', path.join(dir, 'twice.html')).status, 2, '2度は差し込まない');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('公開する1枚に、デバッグは入っていない。上書きもしない', () => {
  const before = fs.readFileSync(MAIN, 'utf8');
  assert.doesNotMatch(before, /data-debug|デバッグ/);
  assert.equal(run('--out', MAIN).status, 2);
  assert.equal(run().status, 2);
  assert.equal(fs.readFileSync(MAIN, 'utf8'), before);
});
