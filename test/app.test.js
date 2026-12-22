'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../lib/app');
const { parseConfig } = require('../lib/config');
const { formatVersion } = require('../lib/version');

let root;
let server;
let base;

const get = async (p) => {
  const res = await fetch(base + p, { redirect: 'manual' });
  return { status: res.status, location: res.headers.get('location'), headers: res.headers, body: await res.text() };
};

before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-test-'));
  const docs = path.join(root, 'docs');
  fs.mkdirSync(path.join(docs, 'b-dir'), { recursive: true });
  fs.mkdirSync(path.join(docs, 'empty'));
  fs.writeFileSync(path.join(docs, '資料.md'), '# 題\n\n## 一\n\n```mermaid\nA-->B\n```\n\n## 二\n');
  fs.writeFileSync(path.join(docs, 'a.csv'), 'n,flag\n1000,1\n2000,0\n');
  fs.writeFileSync(path.join(docs, 'page.html'), '<p>page</p>');
  fs.writeFileSync(path.join(docs, 'note.txt'), 'plain');
  fs.writeFileSync(path.join(docs, 'live.html'), 'old');
  fs.writeFileSync(path.join(docs, 'broken.html'), 'fallback');
  fs.writeFileSync(path.join(docs, '.secret'), 'x');
  fs.writeFileSync(path.join(root, 'outside.md'), 'outside');
  const odd = path.join(root, 'odd');
  fs.mkdirSync(path.join(odd, '.git'), { recursive: true });
  fs.writeFileSync(path.join(odd, '.git', 'config'), 'dotfile-content');
  fs.writeFileSync(path.join(odd, '.hidden.md'), 'dotfile-content');
  fs.writeFileSync(path.join(odd, '100%.md'), 'percent-one');
  fs.writeFileSync(path.join(odd, 'a%20b.md'), 'percent-two');
  fs.symlinkSync('loop', path.join(odd, 'loop'));
  for (const name of ['silent.html', 'once.html', 'cwd.html']) fs.writeFileSync(path.join(odd, name), 'original');
  fs.writeFileSync(path.join(root, 'gen.js'), "require('fs').writeFileSync(process.argv[2], 'from-config-dir')");
  const write = (js) => [process.execPath, '-e', js, '{output}'];
  const config = parseConfig({
    site: { title: 'My <Site>', footer: 'foot', timeZone: 'Asia/Tokyo' },
    csv: { highlight: [{ column: 'flag', value: '1' }] },
    links: [
      { label: 'App <1>', url: 'https://example.com/?a=1&b=2', desc: 'd' },
      { label: 'HiddenApp', url: 'https://example.com/hidden', hidden: true },
    ],
    sections: [
      { key: 'docs', label: '文書', dir: 'docs' },
      { key: 'gone', label: '無い', dir: 'gone' },
      { key: 'odd', label: '特殊', dir: 'odd' },
      { key: 'secret', label: 'HiddenSection', dir: 'docs', hidden: true },
    ],
    generators: [
      { section: 'docs', path: 'live.html', command: write("fs.writeFileSync(process.argv[1], 'fresh')") },
      { section: 'docs', path: 'broken.html', command: write('process.exit(1)') },
      { section: 'odd', path: 'silent.html', command: write('0') },
      {
        section: 'odd',
        path: 'once.html',
        command: write("const m='once.flag'; if (!fs.existsSync(m)) { fs.writeFileSync(m, ''); fs.writeFileSync(process.argv[1], 'first'); }"),
      },
      { section: 'odd', path: 'cwd.html', command: [process.execPath, 'gen.js', '{output}'] },
    ],
  }, root);
  server = createApp(config).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  fs.rmSync(root, { recursive: true, force: true });
});

test('home shows visible links and sections with file counts, escaped', async () => {
  const { status, body } = await get('/');
  assert.equal(status, 200);
  assert.ok(body.includes('App &lt;1&gt;') && body.includes('href="https://example.com/?a=1&amp;b=2"'));
  assert.ok(body.includes('<title>Home - My &lt;Site&gt;</title>'));
  assert.ok(body.includes('6 件のファイル'), 'ドットファイルは数えない');
  assert.ok(body.includes('フォルダなし'));
  assert.ok(!body.includes('HiddenApp') && !body.includes('HiddenSection'));
  assert.match(body, /<footer>foot &middot; Portal .+<\/footer>/);
});

test('browse lists folders first, routes by extension and hides dotfiles', async () => {
  const { body } = await get('/browse/docs');
  const hrefs = [...body.matchAll(/<li><a href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(hrefs.slice(0, 2), ['/browse/docs/b-dir', '/browse/docs/empty']);
  assert.ok(hrefs.includes('/view/docs/a.csv') && hrefs.includes('/raw/docs/note.txt'));
  assert.ok(hrefs.includes(`/view/docs/${encodeURIComponent('資料.md')}`));
  assert.ok(!body.includes('.secret'));
});

test('browse explains empty and missing folders', async () => {
  assert.ok((await get('/browse/docs/empty')).body.includes('ファイルがありません'));
  assert.ok((await get('/browse/gone')).body.includes('まだ存在しません'));
});

test('view renders Markdown with a TOC and Mermaid', async () => {
  const { body } = await get(`/view/docs/${encodeURIComponent('資料.md')}`);
  assert.ok(body.includes('class="md-toc"') && body.includes('<h2 id="一">'));
  assert.ok(body.includes('<pre class="mermaid">A--&gt;B</pre>') && body.includes('/vendor/mermaid.min.js'));
  assert.equal((await get('/vendor/mermaid.min.js')).status, 200);
});

test('view renders CSV with the configured highlight and HTML in a frame', async () => {
  const csv = (await get('/view/docs/a.csv')).body;
  assert.ok(csv.includes('<tr class="highlight"><td class="num">1,000</td>'));
  assert.ok((await get('/view/docs/page.html')).body.includes('src="/raw/docs/page.html"'));
});

test('view and browse redirect to each other for the wrong kind, and to raw for other files', async () => {
  assert.equal((await get('/view/docs/b-dir')).location, '/browse/docs/b-dir');
  assert.equal((await get('/browse/docs/a.csv')).location, '/view/docs/a.csv');
  assert.equal((await get('/view/docs/note.txt')).location, '/raw/docs/note.txt');
});

test('paths outside the section, hidden sections and missing files are refused', async () => {
  for (const route of ['browse', 'view', 'raw']) {
    assert.equal((await get(`/${route}/docs/..%2Foutside.md`)).status, 403, route);
    assert.equal((await get(`/${route}/secret/a.csv`)).status, 404, route);
    assert.equal((await get(`/${route}/docs/none.md`)).status, 404, route);
  }
});

test('generated files are rebuilt on each read, leave the original alone, and fall back on failure', async () => {
  const live = await get('/raw/docs/live.html');
  assert.equal(live.body, 'fresh');
  assert.equal(live.headers.get('cache-control'), 'no-store');
  assert.equal(fs.readFileSync(path.join(root, 'docs', 'live.html'), 'utf-8'), 'old');
  assert.equal((await get('/raw/docs/broken.html')).body, 'fallback');
});

test('formatVersion pads to the display form', () => {
  assert.equal(formatVersion('0.1.0'), 'v00.01.00');
  assert.equal(formatVersion('1.12.3'), 'v01.12.03');
  assert.equal(formatVersion('0.0.0'), '開発版');
});

test('an unreadable entry or an impossible name does not break the page', async () => {
  const list = await get('/browse/odd');
  assert.equal(list.status, 200);
  assert.ok(list.body.includes('loop'));
  assert.equal((await get('/view/odd/loop')).status, 404);
  assert.equal((await get(`/view/odd/${'x'.repeat(300)}`)).status, 404);
});

test('file names containing % open from their listed links', async () => {
  const { body } = await get('/browse/odd');
  const hrefs = [...body.matchAll(/<li><a href="([^"]+)"/g)].map((m) => m[1]).filter((h) => h.includes('%25'));
  assert.equal(hrefs.length, 2);
  const pages = await Promise.all(hrefs.map(get));
  assert.ok(pages.some((p) => p.body.includes('percent-one')) && pages.some((p) => p.body.includes('percent-two')));
});

test('errors never show internals', async () => {
  const { status, body } = await get('/view/odd/%E0%A4%A');
  assert.equal(status, 400);
  assert.ok(!body.includes('node_modules') && body.includes('class="brand"'));
});

test('dotfiles cannot be opened by URL', async () => {
  for (const p of ['/raw/odd/.git/config', '/view/odd/.hidden.md', '/raw/odd/.hidden.md', '/browse/odd/.git']) {
    const { status, body } = await get(p);
    assert.equal(status, 404, p);
    assert.ok(!body.includes('dotfile-content'), p);
  }
});

test('a generator that writes nothing falls back instead of serving an error or stale output', async () => {
  assert.equal((await get('/raw/odd/silent.html')).body, 'original');
  assert.equal((await get('/raw/odd/once.html')).body, 'first');
  assert.equal((await get('/raw/odd/once.html')).body, 'original');
});

test('generator commands run in the config folder', async () => {
  assert.equal((await get('/raw/odd/cwd.html')).body, 'from-config-dir');
});
