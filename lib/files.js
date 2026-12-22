'use strict';

const fs = require('fs');
const path = require('path');

/** baseDirの外に出るパスはnullにする。 */
function safeResolve(baseDir, segments) {
  const target = path.resolve(baseDir, ...segments);
  const prefix = baseDir.endsWith(path.sep) ? baseDir : baseDir + path.sep;
  if (target !== baseDir && !target.startsWith(prefix)) return null;
  return target;
}

/** 無い・読めない・名前が長すぎるなど、調べられないときはnullにする。 */
function statOrNull(p) {
  try {
    return fs.statSync(p);
  } catch {
    return null;
  }
}

/** フォルダの直下を、フォルダ→ファイルの順・名前順で返す。「.」で始まるものは除く。 */
function listDir(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => !e.name.startsWith('.'))
    .map((e) => ({ name: e.name, isDir: e.isDirectory() }))
    .sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name, 'ja');
    });
}

function countFilesRecursive(dir, limit = 5000) {
  let count = 0;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      continue; // 読めないフォルダは数えない
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      if (e.isDirectory()) stack.push(path.join(d, e.name));
      else {
        count++;
        if (count >= limit) return count;
      }
    }
  }
  return count;
}

module.exports = { safeResolve, statOrNull, listDir, countFilesRecursive };
