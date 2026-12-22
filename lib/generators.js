'use strict';

// 開くたびにコマンドで作り直してから返すファイル。
// 元のファイルを書き換えないよう、出力はOSの一時ディレクトリに置く。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { OUTPUT_PLACEHOLDER } = require('./config');

/** @returns {(sectionKey: string, segments: string[]) => (null | (() => string))} 該当すれば「作り直して出力先のパスを返す」関数 */
function createGenerators(generators) {
  const byPath = new Map();
  if (generators.length > 0) {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-app-'));
    process.once('exit', () => fs.rmSync(outDir, { recursive: true, force: true }));
    generators.forEach((g, i) => {
      const out = path.join(outDir, `${i}${path.extname(g.path)}`);
      const [cmd, ...args] = g.command.map((a) => a.replaceAll(OUTPUT_PLACEHOLDER, out));
      byPath.set(`${g.section}/${g.path}`, () => {
        fs.rmSync(out, { force: true }); // 前回の出力を返さないようにする
        // シェルは通さない。SIGTERMを無視するコマンドも制限時間で止める
        execFileSync(cmd, args, {
          cwd: g.cwd,
          timeout: g.timeoutMs,
          killSignal: 'SIGKILL',
          stdio: ['ignore', 'ignore', 'inherit'],
        });
        if (!fs.existsSync(out)) throw new Error('コマンドが出力ファイルを作りませんでした');
        return out;
      });
    });
  }
  return (sectionKey, segments) => byPath.get(`${sectionKey}/${segments.join('/')}`) ?? null;
}

module.exports = { createGenerators };
