'use strict';

// 設定ファイル(JSON)の読み込みと検証。誤りは最初の1件で止めず、まとめて報告する。

const fs = require('fs');
const os = require('os');
const path = require('path');

const KEY_RE = /^[a-z0-9][a-z0-9_-]*$/;
const HOST_RE = /^(?:[a-z0-9_-]+(?:\.[a-z0-9_-]+)*|\[[0-9a-f:.]+\])$/i;
const OUTPUT_PLACEHOLDER = '{output}';
const DEFAULT_TIMEOUT_MS = 15000;

class ConfigError extends Error {}

function isObject(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const string = (v) => (typeof v === 'string' && v.trim() !== '' ? null : '空でない文字列にしてください');
const text = (v) => (typeof v === 'string' ? null : '文字列にしてください');
const bool = (v) => (typeof v === 'boolean' ? null : 'true か false にしてください');
const intInRange = (min, max) => (v) => (
  Number.isInteger(v) && v >= min && v <= max ? null : `${min}〜${max}の整数にしてください`
);
const key = (v) => (typeof v === 'string' && KEY_RE.test(v)
  ? null : '半角の小文字・数字・ハイフン・アンダースコアで書いてください(先頭は英数字)');

function httpUrl(v) {
  try {
    if (['http:', 'https:'].includes(new URL(v).protocol)) return null;
  } catch {
    // 下の共通メッセージを返す
  }
  return 'http:// か https:// で始まるURLにしてください';
}

function timeZone(v) {
  try {
    if (typeof v === 'string' && new Intl.DateTimeFormat('ja-JP', { timeZone: v })) return null;
  } catch {
    // 下の共通メッセージを返す
  }
  return 'タイムゾーン名(例: Asia/Tokyo)にしてください';
}

function hostNames(v) {
  return Array.isArray(v) && v.every((h) => typeof h === 'string' && HOST_RE.test(h))
    ? null : 'ホスト名かIPアドレスの配列(例: ["portal.example.com"])にしてください(http:// やポート番号は付けません。IPv6は[ ]で囲みます)';
}

function relativeFilePath(v) {
  const ok = typeof v === 'string' && v.split('/').every((s) => s !== '' && !s.startsWith('.'));
  return ok ? null : 'フォルダからの相対パス(例: reports/index.html)にしてください(先頭の / や、. で始まる名前は使えません)';
}

function command(v) {
  if (!Array.isArray(v) || v.length === 0 || v.some((a) => typeof a !== 'string') || v[0] === '') {
    return '文字列の配列(例: ["python3", "script.py", "{output}"])にしてください';
  }
  return v.some((a) => a.includes(OUTPUT_PLACEHOLDER)) ? null : `引数のどこかに ${OUTPUT_PLACEHOLDER} を入れてください`;
}

const required = (check) => ({ check, required: true });
const optional = (check, fallback) => ({ check, fallback });

const SERVER = { allowedHosts: optional(hostNames, []) };
const SITE = {
  title: optional(string, 'Portal'),
  icon: optional(text, '🏡'),
  footer: optional(text, ''),
  timeZone: optional(timeZone, 'Asia/Tokyo'),
};
const GITHUB = {
  rewriteLinks: optional(bool, true),
  branch: optional(string, 'main'),
  scanDepth: optional(intInRange(0, 10), 3),
};
const HIGHLIGHT = { column: required(string), value: required(text) };
const LINK = {
  label: required(string),
  url: required(httpUrl),
  icon: optional(text, '🔗'),
  desc: optional(text, ''),
  hidden: optional(bool, false),
};
const SECTION = {
  key: required(key),
  label: required(string),
  dir: required(string),
  icon: optional(text, '📁'),
  desc: optional(text, ''),
  hidden: optional(bool, false),
};
const GENERATOR = {
  section: required(string),
  path: required(relativeFilePath),
  command: required(command),
  timeoutMs: optional(intInRange(1, 600000), DEFAULT_TIMEOUT_MS),
};
const TOP_LEVEL = ['server', 'site', 'github', 'csv', 'links', 'sections', 'generators'];

function readObject(value, schema, where, errors) {
  if (!isObject(value)) {
    errors.push(`${where}: オブジェクト({ ... })にしてください`);
    return {};
  }
  for (const name of Object.keys(value)) {
    if (!Object.hasOwn(schema, name)) errors.push(`${where}.${name}: 知らない項目です`);
  }
  const result = {};
  for (const [name, rule] of Object.entries(schema)) {
    if (value[name] === undefined) {
      if (rule.required) errors.push(`${where}.${name}: 必須です`);
      result[name] = rule.fallback;
      continue;
    }
    const problem = rule.check(value[name]);
    if (problem) errors.push(`${where}.${name}: ${problem}`);
    result[name] = value[name];
  }
  return result;
}

function readList(value, schema, where, errors) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    errors.push(`${where}: 配列([ ... ])にしてください`);
    return [];
  }
  return value.map((item, i) => readObject(item, schema, `${where}[${i}]`, errors));
}

/** 「~」はホームに、相対パスは設定ファイルのあるフォルダ基準で絶対パスにする。 */
function resolvePath(p, baseDir) {
  if (p === '~' || p.startsWith('~/')) return path.resolve(path.join(os.homedir(), p.slice(1)));
  return path.resolve(baseDir, p);
}

/**
 * 設定の中身を検証し、既定値を補った設定を返す。誤りがあればConfigError。
 * 非表示(hidden)のリンク・セクションは取り除く。
 */
function parseConfig(raw, baseDir) {
  if (!isObject(raw)) throw new ConfigError('一番外側はオブジェクト({ ... })にしてください');
  const errors = [];
  for (const name of Object.keys(raw)) {
    if (!TOP_LEVEL.includes(name)) errors.push(`${name}: 知らない項目です`);
  }

  const server = readObject(raw.server ?? {}, SERVER, 'server', errors);
  const site = readObject(raw.site ?? {}, SITE, 'site', errors);
  const github = readObject(raw.github ?? {}, GITHUB, 'github', errors);
  const csvRaw = raw.csv ?? {};
  if (!isObject(csvRaw)) errors.push('csv: オブジェクト({ ... })にしてください');
  for (const name of isObject(csvRaw) ? Object.keys(csvRaw) : []) {
    if (name !== 'highlight') errors.push(`csv.${name}: 知らない項目です`);
  }
  const highlight = readList(csvRaw.highlight, HIGHLIGHT, 'csv.highlight', errors);
  const links = readList(raw.links, LINK, 'links', errors);
  const sections = readList(raw.sections, SECTION, 'sections', errors);
  const generators = readList(raw.generators, GENERATOR, 'generators', errors);

  const keys = new Set();
  sections.forEach((s, i) => {
    if (keys.has(s.key)) errors.push(`sections[${i}].key: 「${s.key}」が重複しています`);
    keys.add(s.key);
  });
  const generated = new Set();
  generators.forEach((g, i) => {
    const id = `${g.section}/${g.path}`;
    if (generated.has(id)) errors.push(`generators[${i}]: 「${id}」が重複しています`);
    generated.add(id);
    if (typeof g.section === 'string' && !keys.has(g.section)) {
      errors.push(`generators[${i}].section: sectionsに「${g.section}」がありません`);
    }
  });

  if (errors.length > 0) throw new ConfigError(errors.join('\n'));

  return {
    server,
    site,
    github,
    csv: { highlight },
    links: links.filter((l) => !l.hidden),
    sections: sections.filter((s) => !s.hidden).map((s) => ({ ...s, dir: resolvePath(s.dir, baseDir) })),
    generators: generators.map((g) => ({
      ...g,
      cwd: baseDir,
      command: g.command.map((a) => (a.startsWith('~/') ? resolvePath(a, baseDir) : a)),
    })),
  };
}

function loadConfig(file) {
  let source;
  try {
    source = fs.readFileSync(file, 'utf-8');
  } catch (e) {
    throw new ConfigError(`設定ファイルを読めません: ${file} (${e.code})\n`
      + 'config.example.jsonをconfig.jsonにコピーするか、環境変数PORTAL_CONFIGで場所を指定してください。');
  }
  let raw;
  try {
    raw = JSON.parse(source);
  } catch (e) {
    throw new ConfigError(`設定ファイルがJSONとして正しくありません: ${file}\n${e.message}`);
  }
  try {
    return parseConfig(raw, path.dirname(file));
  } catch (e) {
    if (!(e instanceof ConfigError)) throw e;
    throw new ConfigError(`設定ファイルに誤りがあります: ${file}\n${e.message}`);
  }
}

module.exports = { ConfigError, OUTPUT_PLACEHOLDER, loadConfig, parseConfig };
