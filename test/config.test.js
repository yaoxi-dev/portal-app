'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const path = require('path');
const { ConfigError, loadConfig, parseConfig } = require('../lib/config');

const errorOf = (raw) => {
  try {
    parseConfig(raw, '/base');
  } catch (e) {
    assert.ok(e instanceof ConfigError, e.stack);
    return e.message;
  }
  return assert.fail('ConfigErrorになるはず');
};

test('an empty config gets the documented defaults', () => {
  assert.deepEqual(parseConfig({}, '/base'), {
    server: { allowedHosts: [] },
    site: { title: 'Portal', icon: '🏡', footer: '', timeZone: 'Asia/Tokyo' },
    github: { rewriteLinks: true, branch: 'main', scanDepth: 3 },
    csv: { highlight: [] },
    links: [],
    sections: [],
    generators: [],
  });
});

test('section dirs resolve ~ to home and relative paths to the config folder', () => {
  const dirs = parseConfig({
    sections: [
      { key: 'a', label: 'A', dir: '~/docs' },
      { key: 'b', label: 'B', dir: './notes' },
      { key: 'c', label: 'C', dir: '/abs/x' },
    ],
  }, '/base').sections.map((s) => s.dir);
  assert.deepEqual(dirs, [path.join(os.homedir(), 'docs'), '/base/notes', '/abs/x']);
});

test('hidden links and sections are dropped', () => {
  const config = parseConfig({
    links: [{ label: 'L', url: 'https://example.com/', hidden: true }],
    sections: [{ key: 'a', label: 'A', dir: '/a', hidden: true }],
  }, '/base');
  assert.deepEqual([config.links, config.sections], [[], []]);
});

test('all mistakes are reported together with their location', () => {
  const message = errorOf({
    sectoins: [],
    site: { timeZone: 'Mars/Base' },
    links: [{ label: 'L', url: 'javascript:alert(1)' }],
    sections: [{ key: 'A B', label: 'x', dir: '/x' }, { key: 'ok', label: 'x' }],
  });
  for (const where of ['sectoins:', 'site.timeZone:', 'links[0].url:', 'sections[0].key:', 'sections[1].dir:']) {
    assert.ok(message.includes(where), `${where} が無い:\n${message}`);
  }
});

test('duplicate section keys and generators for unknown sections are rejected', () => {
  const s = { key: 'a', label: 'A', dir: '/a' };
  assert.match(errorOf({ sections: [s, s] }), /sections\[1\]\.key: 「a」が重複/);
  assert.match(
    errorOf({ sections: [s], generators: [{ section: 'b', path: 'x.html', command: ['x', '{output}'] }] }),
    /generators\[0\]\.section/,
  );
});

test('a generator command must mention {output}', () => {
  const sections = [{ key: 'a', label: 'A', dir: '/a' }];
  assert.match(errorOf({ sections, generators: [{ section: 'a', path: 'x', command: ['x'] }] }), /\{output\}/);
});

test('wrong container types are reported, not thrown as TypeError', () => {
  errorOf([]);
  errorOf({ site: 'x', csv: [], links: {}, sections: ['x'], generators: 1 });
});

test('a missing config file explains what to do', () => {
  assert.throws(() => loadConfig('/no/such/config.json'), (e) => e instanceof ConfigError && /config\.example\.json/.test(e.message));
});

test('the bundled example config is valid', () => {
  assert.ok(loadConfig(path.join(__dirname, '..', 'config.example.json')).sections.length > 0);
});

test('a trailing slash in dir does not change the resolved folder', () => {
  const dirOf = (dir) => parseConfig({ sections: [{ key: 'a', label: 'A', dir }] }, '/base').sections[0].dir;
  assert.equal(dirOf('~/docs/'), path.join(os.homedir(), 'docs'));
  assert.equal(dirOf('~/'), os.homedir());
  assert.equal(dirOf('notes/'), '/base/notes');
});

test('generator paths must be plain relative paths and unique', () => {
  const sections = [{ key: 'a', label: 'A', dir: '/a' }];
  const gen = (p) => ({ section: 'a', path: p, command: ['x', '{output}'] });
  for (const p of ['/x.html', './x.html', 'a/../x.html', 'a//x.html', 'a/']) {
    assert.match(errorOf({ sections, generators: [gen(p)] }), /generators\[0\]\.path/, p);
  }
  assert.match(errorOf({ sections, generators: [gen('x.html'), gen('x.html')] }), /generators\[1\].*重複/);
});

test('allowed hosts are plain host names or IP addresses', () => {
  const allowedHosts = ['portal.example.com', 'myserver', '192.0.2.10', '[2001:db8::1]'];
  assert.deepEqual(parseConfig({ server: { allowedHosts } }, '/base').server.allowedHosts, allowedHosts);
  for (const v of ['https://portal.example.com', 'portal.example.com:8443', 'a/b', '*', '*.example.com', '', ' a', 1, '2001:db8::1']) {
    assert.match(errorOf({ server: { allowedHosts: ['ok', v] } }), /server\.allowedHosts/, String(v));
  }
  assert.match(errorOf({ server: { allowedHosts: 'portal.example.com' } }), /server\.allowedHosts/);
});
