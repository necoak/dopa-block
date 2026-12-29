#!/usr/bin/env node
// 試遊用の1枚を作る：dist/index.html の写しに、デバッグ用の「面をえらぶ」（tools/debug-panel.js・debug-panel.css）を差し込む。
// 公開する dist/index.html は読むだけで、1文字も変えない（docs/decisions.md D-098）。ステージが増えても、そのまま使える。
//
// 使い方: node tools/debug.mjs --out <書き出すファイル> [--from <もとの1枚。省くと dist/index.html>]
// 終了コード: 0 書き出した / 2 使い方の間違い・差し込めない

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const END = '</body>';
const read = (path) => readFileSync(path, 'utf8');

// html の </body> の直前に差し込む
export function withPanel(html) {
  const parts = html.split(END);
  if (parts.length !== 2) throw new Error(`${END} がちょうど1つ必要です（${parts.length - 1}個）`);
  if (html.includes('data-debug-panel')) throw new Error('もう差し込んであります');
  return `${parts[0]}<style>\n${read(join(HERE, 'debug-panel.css'))}</style>\n<script>\n${read(join(HERE, 'debug-panel.js'))}</script>\n${END}${parts[1]}`;
}

function main(args) {
  const opts = { '--from': join(HERE, '..', 'dist', 'index.html'), '--out': null };
  for (let i = 0; i < args.length; i += 2) {
    if (!Object.hasOwn(opts, args[i]) || !args[i + 1]) throw new Error('使い方: node tools/debug.mjs --out <ファイル> [--from <ファイル>]');
    opts[args[i]] = resolve(args[i + 1]);
  }
  if (!opts['--out'] || opts['--out'] === resolve(opts['--from']) || opts['--out'] === resolve(HERE, '..', 'dist', 'index.html')) {
    throw new Error('--out に、もとの1枚と dist/index.html のほかのファイルを書いてください');
  }
  writeFileSync(opts['--out'], withPanel(read(opts['--from'])), 'utf8');
  console.log(`書き出しました: ${opts['--out']}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
}
