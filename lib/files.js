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

/**
 * シンボリックリンクをたどった先が、baseDirの中で、「.」で始まる場所でもないか。
 * 実体を調べられないとき(リンク切れなど)はnullにする。
 */
function isRealPathInside(baseDir, target) {
  let rel;
  try {
    // nativeでないrealpathSyncは、リンクをたどる前に「..」を畳むため、実際に開く場所とずれることがある
    rel = path.relative(fs.realpathSync.native(baseDir), fs.realpathSync.native(target));
  } catch {
    return null;
  }
  // 外を指すときの「..」も「.」で始まる
  return !path.isAbsolute(rel) && !rel.split(path.sep).some((s) => s.startsWith('.'));
}

/** 無い・読めない・名前が長すぎるなど、調べられないときはnullにする。 */
function statOrNull(p) {
  try {
    return fs.statSync(p);
  } catch {
    return null;
  }
}

function isDirEntry(dir, entry) {
  if (!entry.isSymbolicLink()) return entry.isDirectory();
  return statOrNull(path.join(dir, entry.name))?.isDirectory() ?? false;
}

/** フォルダの直下を、フォルダ→ファイルの順・名前順で返す。「.」で始まるものと、baseDirの外などを指すリンクは除く。 */
function listDir(baseDir, dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => !e.name.startsWith('.'))
    .filter((e) => !e.isSymbolicLink() || isRealPathInside(baseDir, path.join(dir, e.name)) !== false)
    .map((e) => ({ name: e.name, isDir: isDirEntry(dir, e) }))
    .sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name, 'ja');
    });
}

/** 配下のファイル数。フォルダへのリンクは、循環しうるためたどらず、数にも入れない。 */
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
      else if (!e.isSymbolicLink() || (isRealPathInside(dir, path.join(d, e.name)) && !isDirEntry(d, e))) {
        count++;
        if (count >= limit) return count;
      }
    }
  }
  return count;
}

module.exports = { safeResolve, isRealPathInside, statOrNull, listDir, countFilesRecursive };
