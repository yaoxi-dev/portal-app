'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { createApp } = require('../lib/app');
const { parseConfig } = require('../lib/config');

let root;
let server;

// fetchはHostヘッダーを変えられないため、http.requestを使う
const get = (p, host = 'localhost') => new Promise((resolve, reject) => {
  const { port } = server.address();
  const headers = host === null ? {} : { Host: host };
  http.get({ host: '127.0.0.1', port, path: p, headers, setHost: false }, (res) => {
    let body = '';
    res.setEncoding('utf-8');
    res.on('data', (chunk) => { body += chunk; });
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
  }).on('error', reject);
});

before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-sec-'));
  const real = path.join(root, 'real');
  const outside = path.join(root, 'real-outside'); // 名前の前半が同じ、隣のフォルダ
  fs.mkdirSync(path.join(real, 'sub'), { recursive: true });
  fs.mkdirSync(path.join(real, '.git'));
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'secret.md'), 'outside-content');
  fs.writeFileSync(path.join(real, '.git', 'config'), 'dotfile-content');
  fs.writeFileSync(path.join(real, 'sub', 'ok.md'), 'inside-content');
  fs.writeFileSync(path.join(real, 'evil.md'), [
    '# t', '', '<script>alert(1)</script>', '', '[x](javascript:alert(2))', '', '```mermaid', 'A-->B', '```', '',
  ].join('\n'));
  for (const name of ['page.html', 'pic.SVG', 'doc.pdf', 'note.txt', 'noext.xhtml', 'live.html']) {
    fs.writeFileSync(path.join(real, name), 'x');
  }
  fs.symlinkSync('../real-outside', path.join(real, 'out-dir'));
  fs.symlinkSync('../real-outside/secret.md', path.join(real, 'out-file.md'));
  fs.symlinkSync('sub/ok.md', path.join(real, 'in-file.md'));
  fs.symlinkSync('.git/config', path.join(real, 'dot-link.txt'));
  fs.symlinkSync('sub', path.join(real, 'in-dir'));
  // 中間のリンクをたどった後の「..」。文字列として畳むと、おとりのdecoy.txtを指すように見える
  fs.writeFileSync(path.join(root, 'decoy.txt'), 'outside-content');
  fs.writeFileSync(path.join(real, 'decoy.txt'), 'decoy');
  fs.symlinkSync('..', path.join(real, 'up'));
  fs.symlinkSync('up/decoy.txt', path.join(real, 'leak1.txt'));
  fs.symlinkSync('../real-outside', path.join(real, 'side'));
  fs.symlinkSync('side/../decoy.txt', path.join(real, 'leak2.txt'));
  fs.symlinkSync('real', path.join(root, 'linked-section'));
  const config = parseConfig({
    server: { allowedHosts: ['Portal.Example.com', '192.0.2.10', '[2001:DB8:0:0:0:0:0:1]'] },
    sections: [{ key: 'docs', label: 'd', dir: 'linked-section' }],
    generators: [{
      section: 'docs',
      path: 'live.html',
      command: [process.execPath, '-e', "fs.writeFileSync(process.argv[1], 'fresh')", '{output}'],
    }],
  }, root);
  server = createApp(config).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
});

after(() => {
  server.close();
  fs.rmSync(root, { recursive: true, force: true });
});

test('only loopback names and the configured hosts are served, on any port', async () => {
  for (const host of ['localhost', 'LOCALHOST:8899', '127.0.0.1:1', '[::1]', '[::1]:8899',
    'portal.example.com', 'PORTAL.example.com:8443', 'portal.example.com.', '192.0.2.10:80', '[2001:db8::1]:8443']) {
    assert.equal((await get('/', host)).status, 200, host);
  }
  for (const host of ['evil.example', 'portal.example.com.evil.example', 'evil.example:8899', 'sub.portal.example.com',
    'localhost.evil.example', 'localhost@evil.example', '192.0.2.11', '', 'localhost:80:80', '[::1', '::1']) {
    for (const p of ['/', '/raw/docs/note.txt', '/vendor/mermaid.min.js']) {
      const { status, body } = await get(p, host);
      assert.equal(status, 421, `${host} ${p}`);
      assert.ok(!host || !body.includes(host), 'Hostの値を画面に出さない');
    }
  }
});

test('portal pages run only their own scripts', async () => {
  const first = await get('/view/docs/evil.md');
  const nonce = /script-src 'nonce-([A-Za-z0-9+/=]{20,})'/.exec(first.headers['content-security-policy'])?.[1];
  assert.ok(nonce, first.headers['content-security-policy']);
  assert.ok(!/unsafe-inline|unsafe-eval|script-src[^;]*'self'/.test(first.headers['content-security-policy']));
  const scripts = [...first.body.matchAll(/<script[^>]*>/g)].map((m) => m[0]);
  assert.equal(scripts.filter((s) => s.includes(`nonce="${nonce}"`)).length, 2, 'Mermaidの2つだけ');
  assert.ok(first.body.includes('<script>alert(1)</script>'), '本文のスクリプトには許可を付けない');
  const second = await get('/view/docs/evil.md');
  assert.ok(!second.body.includes(nonce), '許可の値は毎回変える');
  for (const p of ['/', '/browse/docs', '/view/docs/page.html', '/view/docs/none.md']) {
    assert.match((await get(p)).headers['content-security-policy'], /script-src 'nonce-/, p);
  }
});

test('raw files other than PDF are isolated from the portal', async () => {
  for (const name of ['page.html', 'pic.SVG', 'note.txt', 'noext.xhtml', 'live.html']) {
    const { status, headers } = await get(`/raw/docs/${name}`);
    assert.equal(status, 200, name);
    assert.match(headers['content-security-policy'], /^sandbox /, name);
    assert.ok(!headers['content-security-policy'].includes('allow-same-origin'), name);
    assert.equal(headers['x-content-type-options'], 'nosniff', name);
  }
  const pdf = await get('/raw/docs/doc.pdf');
  assert.equal(pdf.headers['content-type'], 'application/pdf');
  assert.ok(!(pdf.headers['content-security-policy'] || '').includes('sandbox'));
  assert.equal(pdf.headers['x-content-type-options'], 'nosniff');
});

test('symlinks are followed only inside the section', async () => {
  for (const route of ['browse', 'view', 'raw']) {
    for (const p of ['out-dir', 'out-dir/secret.md', 'out-file.md', 'dot-link.txt', 'leak1.txt', 'leak2.txt']) {
      const { status, body } = await get(`/${route}/docs/${p}`);
      assert.equal(status, 404, `${route} ${p}`);
      assert.ok(!/outside-content|dotfile-content/.test(body), `${route} ${p}`);
    }
  }
  assert.equal((await get('/raw/docs/in-file.md')).body, 'inside-content');
  assert.ok((await get('/view/docs/in-file.md')).body.includes('inside-content'));
  const list = (await get('/browse/docs')).body;
  assert.ok(list.includes('in-file.md'));
  for (const name of ['out-dir', 'out-file.md', 'dot-link.txt', 'leak1.txt', 'leak2.txt']) assert.ok(!list.includes(name), name);
});

test('a link to a folder inside the section is listed and opened as a folder', async () => {
  assert.ok((await get('/browse/docs')).body.includes('href="/browse/docs/in-dir"'));
  assert.ok((await get('/browse/docs/in-dir')).body.includes('href="/view/docs/in-dir/ok.md"'));
});

test('the home page counts only the files the section shows', async () => {
  // evil.md・decoy.txt・sub/ok.md・in-file.md(リンク)と、beforeのループで作る6件。フォルダへのリンクは数えない
  assert.ok((await get('/')).body.includes('>10 件のファイル<'));
});
