'use strict';

// Markdown内のGitHub絶対URL(https://github.com/<owner>/<repo>/blob|tree/<branch>/<path>)を、
// そのリポジトリのローカルチェックアウトがPortalのセクション配下にあれば、Portal内のURLへ書き換える。
// mdファイル側はGitHubのURLのまま書くので、GitHub上ではGitHubへ、Portal上ではPortalへ飛ぶ。

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DEFAULT_BRANCH = 'main';
// セクション直下から何階層下までリポジトリを探すか(例: セクション/tools/my-app は2階層)
const DEFAULT_SCAN_DEPTH = 3;
const GITHUB_HOST = 'github.com';

/** origin remoteのURLから "owner/repo"(小文字)を返す。GitHub以外はnull。 */
function parseGithubRemote(url) {
  // git@github.com-alias:owner/repo.git / ssh://git@github.com/owner/repo / https://github.com/owner/repo.git
  const m = /github\.com[^:/]*[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(String(url || '').trim());
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : null;
}

function readOriginUrl(dir) {
  try {
    return execFileSync('git', ['-C', dir, 'config', '--get', 'remote.origin.url'], {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null; // originが無いリポジトリは対象外
  }
}

// .gitがファイルのもの(git worktree等)は対象外。対象とは別ブランチの内容を指しうるため。
function isRepoRoot(dir) {
  try {
    return fs.statSync(path.join(dir, '.git')).isDirectory();
  } catch {
    return false;
  }
}

function scanRepos(dir, segments, depth, maxDepth, found) {
  if (isRepoRoot(dir)) {
    found.push({ dir, segments });
    return; // リポジトリの中はそれ以上探さない
  }
  if (depth >= maxDepth) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return; // 存在しない・読めないフォルダは無視
  }
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith('.') || e.name === 'node_modules') continue;
    scanRepos(path.join(dir, e.name), [...segments, e.name], depth + 1, maxDepth, found);
  }
}

/**
 * 各セクションのフォルダ配下にあるgitリポジトリを探し、
 * "owner/repo" → { key: セクションkey, segments: セクション直下からのフォルダ } の対応を作る。
 */
function buildRepoMap(sections, maxDepth = DEFAULT_SCAN_DEPTH) {
  const map = new Map();
  for (const sec of sections) {
    const found = [];
    scanRepos(path.resolve(sec.dir), [], 0, maxDepth, found);
    for (const { dir, segments } of found) {
      const slug = parseGithubRemote(readOriginUrl(dir));
      if (slug && !map.has(slug)) map.set(slug, { key: sec.key, segments });
    }
  }
  return map;
}

function decodeSegments(parts) {
  return parts.filter(Boolean).map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  });
}

/** GitHubのURLをPortal内のURLにする。書き換えられない(書き換えるべきでない)場合はnull。 */
function rewriteGithubHref(href, repoMap, targetBranch = DEFAULT_BRANCH) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return null; // 相対パス・アンカー等
  }
  if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== GITHUB_HOST) return null;

  const [owner, repo, kind, ...rest] = url.pathname.split('/').filter(Boolean);
  if (!owner || !repo) return null;
  const target = repoMap.get(`${owner}/${repo.replace(/\.git$/i, '')}`.toLowerCase());
  if (!target) return null;

  const branchParts = targetBranch.split('/'); // 「release/v1」のような名前もある
  const onBranch = branchParts.every((p, i) => rest[i] === p);
  let route;
  if (kind === undefined) route = 'browse';
  else if ((kind === 'blob' || kind === 'tree') && onBranch) route = kind === 'blob' ? 'view' : 'browse';
  else return null; // 対象外のブランチ、PR・Issue等

  const fileSegments = decodeSegments(rest.slice(branchParts.length));
  // 「.」で始まるもの(「..」を含む)はポータルでは表示しない
  if (fileSegments.some((s) => s.startsWith('.') || s.includes('/') || s.includes('\\'))) return null;

  const segments = [...target.segments, ...fileSegments];
  const pathPart = ['', route, target.key, ...segments.map(encodeURIComponent)].join('/');
  return pathPart + url.hash;
}

/**
 * marked.use()に渡す拡張。リンクトークン(インラインリンク・参照リンク・自動リンク)のhrefを書き換える。
 * getRepoMapは呼び出し時点の対応表を返す関数。
 */
function createGithubLinkExtension(getRepoMap, branch = DEFAULT_BRANCH) {
  return {
    walkTokens(token) {
      if (token.type !== 'link' || !token.href) return;
      const rewritten = rewriteGithubHref(token.href, getRepoMap(), branch);
      if (rewritten) token.href = rewritten;
    },
  };
}

module.exports = { parseGithubRemote, buildRepoMap, rewriteGithubHref, createGithubLinkExtension };
