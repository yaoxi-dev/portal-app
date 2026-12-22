'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { Marked } = require('marked');
const {
  parseGithubRemote,
  buildRepoMap,
  rewriteGithubHref,
  createGithubLinkExtension,
} = require('../lib/github-links');

const REPO_MAP = new Map([
  ['example-org/handbook', { key: 'life', segments: [] }],
  ['example-org/tasks', { key: 'tasks', segments: [] }],
  ['example-org/shared-docs', { key: 'family', segments: ['01-shared-docs'] }],
]);

test('parseGithubRemote reads ssh alias, https and scp-style GitHub remotes', () => {
  assert.equal(parseGithubRemote('git@github.com-alias:example-org/shared-docs.git'), 'example-org/shared-docs');
  assert.equal(parseGithubRemote('https://github.com/example-org/Housing-App.git'), 'example-org/housing-app');
  assert.equal(parseGithubRemote('git@github.com:example-org/tasks'), 'example-org/tasks');
  assert.equal(parseGithubRemote('ssh://git@github.com/example-org/private.git'), 'example-org/private');
});

test('parseGithubRemote returns null for non-GitHub or empty remotes', () => {
  assert.equal(parseGithubRemote('git@gitlab.com:foo/bar.git'), null);
  assert.equal(parseGithubRemote(''), null);
  assert.equal(parseGithubRemote(undefined), null);
});

test('rewriteGithubHref maps a blob link to /view with re-encoded segments and keeps the anchor', () => {
  const href = 'https://github.com/example-org/handbook/blob/main/rules/operations.md#commit';
  assert.equal(rewriteGithubHref(href, REPO_MAP), '/view/life/rules/operations.md#commit');
});

test('rewriteGithubHref prefixes the repo folder inside a section', () => {
  const href = 'https://github.com/example-org/shared-docs/blob/main/01-plan/%E4%BA%88%E7%AE%97.md';
  assert.equal(
    rewriteGithubHref(href, REPO_MAP),
    `/view/family/01-shared-docs/01-plan/${encodeURIComponent('予算')}.md`,
  );
});

test('rewriteGithubHref maps tree links and repo roots to /browse', () => {
  assert.equal(
    rewriteGithubHref('https://github.com/example-org/tasks/tree/main/details/', REPO_MAP),
    '/browse/tasks/details',
  );
  assert.equal(rewriteGithubHref('https://github.com/example-org/tasks', REPO_MAP), '/browse/tasks');
  assert.equal(
    rewriteGithubHref('https://github.com/example-org/shared-docs/tree/main', REPO_MAP),
    '/browse/family/01-shared-docs',
  );
});

test('rewriteGithubHref matches the repo name case-insensitively and ignores .git suffix', () => {
  assert.equal(
    rewriteGithubHref('https://github.com/Example-Org/Tasks/blob/main/TASKS.md', REPO_MAP),
    '/view/tasks/TASKS.md',
  );
});

test('rewriteGithubHref leaves links it cannot serve unchanged', () => {
  const unchanged = [
    'https://github.com/example-org/tasks/blob/feature-x/TASKS.md', // main以外のブランチ
    'https://github.com/example-org/unknown-repo/blob/main/a.md', // Portalに無いリポジトリ
    'https://github.com/example-org/tasks/pull/12', // PR・Issue等
    'https://github.com/example-org/tasks/blob/main/../../etc/passwd', // セクション外へ出るパス
    'https://example.com/example-org/tasks/blob/main/a.md',
    '../RULES.md',
    '#section',
    'mailto:a@example.com',
  ];
  for (const href of unchanged) assert.equal(rewriteGithubHref(href, REPO_MAP), null, href);
});

test('marked extension rewrites inline links and autolinks but keeps the link text', () => {
  const instance = new Marked();
  instance.use(createGithubLinkExtension(() => REPO_MAP));
  const html = instance.parse(
    '[ルール](https://github.com/example-org/handbook/blob/main/RULES.md) '
      + 'https://github.com/example-org/tasks/blob/main/TASKS.md '
      + '[外部](https://github.com/other/repo/blob/main/a.md)',
  );
  assert.match(html, /href="\/view\/life\/RULES\.md">ルール</);
  assert.match(html, /href="\/view\/tasks\/TASKS\.md">https:\/\/github\.com\/example-org\/tasks\/blob\/main\/TASKS\.md</);
  assert.match(html, /href="https:\/\/github\.com\/other\/repo\/blob\/main\/a\.md"/);
});

test('buildRepoMap finds repos at the section root and nested folders via their origin remote', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-repomap-'));
  const initRepo = (dir, remote) => {
    fs.mkdirSync(dir, { recursive: true });
    execFileSync('git', ['init', '-q', dir]);
    execFileSync('git', ['-C', dir, 'remote', 'add', 'origin', remote]);
  };
  try {
    initRepo(path.join(root, 'life'), 'git@github.com-alias:example-org/handbook.git');
    initRepo(path.join(root, 'family', '01-common'), 'https://github.com/example-org/shared-docs.git');
    initRepo(path.join(root, 'work', '03-tools', '05-app'), 'git@github.com:example-org/some-app.git');
    fs.mkdirSync(path.join(root, 'work', 'not-a-repo'), { recursive: true });
    // .gitがファイル(worktree)のフォルダは無視する
    fs.mkdirSync(path.join(root, 'work', 'a-worktree'), { recursive: true });
    fs.writeFileSync(path.join(root, 'work', 'a-worktree', '.git'), 'gitdir: /nowhere\n');

    const map = buildRepoMap([
      { key: 'life', dir: path.join(root, 'life') },
      { key: 'family', dir: path.join(root, 'family') },
      { key: 'work', dir: path.join(root, 'work') },
      { key: 'missing', dir: path.join(root, 'missing') },
    ]);

    assert.deepEqual(map.get('example-org/handbook'), { key: 'life', segments: [] });
    assert.deepEqual(map.get('example-org/shared-docs'), { key: 'family', segments: ['01-common'] });
    assert.deepEqual(map.get('example-org/some-app'), { key: 'work', segments: ['03-tools', '05-app'] });
    assert.equal(map.size, 3);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('rewriteGithubHref targets the configured branch', () => {
  const href = 'https://github.com/example-org/tasks/blob/master/TASKS.md';
  assert.equal(rewriteGithubHref(href, REPO_MAP, 'master'), '/view/tasks/TASKS.md');
  assert.equal(rewriteGithubHref(href, REPO_MAP), null);
});

test('rewriteGithubHref supports branch names containing a slash', () => {
  const href = 'https://github.com/example-org/tasks/blob/release/v1/a/b.md';
  assert.equal(rewriteGithubHref(href, REPO_MAP, 'release/v1'), '/view/tasks/a/b.md');
  assert.equal(rewriteGithubHref(href, REPO_MAP, 'release'), '/view/tasks/v1/a/b.md');
  assert.equal(rewriteGithubHref(href, REPO_MAP, 'release/v2'), null);
});

test('rewriteGithubHref leaves dotfile links on GitHub because the portal does not serve them', () => {
  const href = 'https://github.com/example-org/tasks/blob/main/.github/workflows/ci.yml';
  assert.equal(rewriteGithubHref(href, REPO_MAP), null);
});
