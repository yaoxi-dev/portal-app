'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const { Marked } = require('marked');
const { version } = require('../package.json');
const { parseCsv, renderCsvTable } = require('./csv-view');
const { safeResolve, isRealPathInside, statOrNull, listDir, countFilesRecursive } = require('./files');
const { createGenerators } = require('./generators');
const { buildRepoMap, createGithubLinkExtension } = require('./github-links');
const { escapeHtml } = require('./html');
const { createLayout } = require('./layout');
const { createHeadingExtension, renderMarkdown } = require('./md-toc');
const { createHostCheck, protectPage, isolateRaw } = require('./security');
const { formatVersion } = require('./version');

const EXT_ICON = {
  '.md': '📝', '.html': '🌐', '.htm': '🌐',
  '.pdf': '📕', '.docx': '📃', '.xlsx': '📊', '.pptx': '📈',
  '.png': '🖼️', '.jpg': '🖼️', '.jpeg': '🖼️', '.gif': '🖼️', '.svg': '🖼️',
  '.json': '🧾', '.csv': '📋',
};

// /viewでポータルの画面として表示する拡張子。それ以外は/rawでそのまま返す
const VIEW_EXTS = new Set(['.md', '.html', '.htm', '.csv']);

const MERMAID_FILE = path.join(__dirname, '..', 'node_modules', 'mermaid', 'dist', 'mermaid.min.js');
const mermaidScript = (nonce) => `<script nonce="${nonce}" src="/vendor/mermaid.min.js"></script>
<script nonce="${nonce}">mermaid.initialize({ startOnLoad: true, theme: 'dark' });</script>`;

// パスはExpressがデコード済み
function splitRel(relPath) {
  return (relPath || '').split('/').filter(Boolean);
}

function hrefFor(prefix, key, segments) {
  return ['', prefix, key, ...segments.map(encodeURIComponent)].join('/');
}

/** Markdownを{html, hasManualNumbers}にする関数を作る。 */
function createMarkdownRenderer({ github, sections }) {
  const marked = new Marked();
  // 見出しid・目次用の状態。parseごとにrenderMarkdownが初期化する
  const state = { headings: [], used: new Map() };
  marked.use(createHeadingExtension(state));
  marked.use({
    renderer: {
      // ```mermaid だけ図として出力する(描画はブラウザ側)。falseを返すとmarkedの既定処理になる
      code(code, infostring) {
        if ((infostring || '').trim().split(/\s+/)[0] !== 'mermaid') return false;
        return `<pre class="mermaid">${escapeHtml(code)}</pre>\n`;
      },
    },
  });
  if (github.rewriteLinks) {
    // 対応表は起動時に作る(リポジトリを追加したら再起動で反映)
    const repoMap = buildRepoMap(sections, github.scanDepth);
    marked.use(createGithubLinkExtension(() => repoMap, github.branch));
  }
  return (content) => renderMarkdown(marked, state, content);
}

/** 検証済みの設定(lib/config.js)からExpressアプリを作る。 */
function createApp(config) {
  const { site, links, sections, csv } = config;
  const layout = createLayout(config, formatVersion(version));
  const renderMd = createMarkdownRenderer(config);
  const findGenerator = createGenerators(config.generators);

  const fmtDate = (d) => new Date(d).toLocaleString('ja-JP', { timeZone: site.timeZone });

  function sendError(res, status, title, message) {
    res.status(status).send(layout(title, `<p>${message}</p>`));
  }

  function breadcrumb(sec, segments) {
    const parts = [
      '<a href="/">Home</a>',
      `<a href="/browse/${sec.key}">${escapeHtml(sec.icon)} ${escapeHtml(sec.label)}</a>`,
      ...segments.map((seg, i) => (
        `<a href="${hrefFor('browse', sec.key, segments.slice(0, i + 1))}">${escapeHtml(seg)}</a>`
      )),
    ];
    return `<div class="crumbs">${parts.join(' / ')}</div>`;
  }

  /** URLの指す場所を調べる。表示できないときは応答を返してnullにする。 */
  function resolveRequest(req, res) {
    const sec = sections.find((s) => s.key === req.params.key);
    if (!sec) {
      sendError(res, 404, 'Not Found', 'セクションが見つかりません。');
      return null;
    }
    const segments = splitRel(req.params[0]);
    const target = safeResolve(sec.dir, segments);
    if (!target) {
      sendError(res, 403, 'Forbidden', '不正なパスです。');
      return null;
    }
    // 「.」で始まるもの(.gitや.envなど)は、一覧に出さないだけでなくURLでも開けないようにする
    if (path.relative(sec.dir, target).split(path.sep).some((s) => s.startsWith('.'))) {
      sendError(res, 404, 'Not Found', '見つかりません。');
      return null;
    }
    const stat = statOrNull(target);
    if (stat && !isRealPathInside(sec.dir, target)) {
      sendError(res, 404, 'Not Found', '見つかりません。');
      return null;
    }
    return { sec, segments, target, stat };
  }

  function browse(req, res) {
    const found = resolveRequest(req, res);
    if (!found) return;
    const { sec, segments, target, stat } = found;
    if (!stat) {
      if (!fs.existsSync(sec.dir)) {
        res.send(layout(sec.label, `${breadcrumb(sec, [])}<div class="empty">このフォルダはまだ存在しません: <code>${escapeHtml(sec.dir)}</code></div>`));
        return;
      }
      sendError(res, 404, 'Not Found', '見つかりません。');
      return;
    }
    if (!stat.isDirectory()) {
      res.redirect(hrefFor('view', sec.key, segments));
      return;
    }

    const entries = listDir(sec.dir, target);
    if (entries.length === 0) {
      res.send(layout(sec.label, `${breadcrumb(sec, segments)}<div class="empty">ファイルがありません。</div>`));
      return;
    }
    const items = entries.map((e) => {
      const entryStat = statOrNull(path.join(target, e.name));
      const meta = `<span class="meta">${entryStat ? fmtDate(entryStat.mtime) : ''}</span>`;
      const ext = path.extname(e.name).toLowerCase();
      const route = e.isDir ? 'browse' : VIEW_EXTS.has(ext) ? 'view' : 'raw';
      const icon = e.isDir ? '📁' : EXT_ICON[ext] || '📄';
      return `<li><a href="${hrefFor(route, sec.key, segments.concat(e.name))}">${icon} ${escapeHtml(e.name)}${meta}</a></li>`;
    }).join('');
    res.send(layout(sec.label, `${breadcrumb(sec, segments)}<ul class="filelist">${items}</ul>`));
  }

  function renderHtmlFrame(rawHref) {
    // /rawは別のサイトとして扱われ、内容の高さを調べられないため、枠の中でスクロールさせる
    return `<iframe src="${rawHref}" style="width:100%;height:80vh;border:1px solid var(--border);border-radius:12px"></iframe>`;
  }

  function renderMdBody(target, nonce) {
    const { html, hasManualNumbers } = renderMd(fs.readFileSync(target, 'utf-8'));
    return `<div class="md-body${hasManualNumbers ? '' : ' md-numbered'}">${html}</div>
      ${html.includes('class="mermaid"') ? mermaidScript(nonce) : ''}`;
  }

  function view(req, res) {
    const found = resolveRequest(req, res);
    if (!found) return;
    const { sec, segments, target, stat } = found;
    if (!stat) {
      sendError(res, 404, 'Not Found', '見つかりません。');
      return;
    }
    // フォルダへの相対リンク(例: [x](docs/))は一覧表示へ回す
    if (stat.isDirectory()) {
      res.redirect(hrefFor('browse', sec.key, segments));
      return;
    }
    if (!stat.isFile()) {
      sendError(res, 400, 'Error', 'ファイルではありません。');
      return;
    }

    const rawHref = hrefFor('raw', sec.key, segments);
    const ext = path.extname(target).toLowerCase();
    if (!VIEW_EXTS.has(ext)) {
      res.redirect(rawHref);
      return;
    }
    const name = segments[segments.length - 1];
    let content;
    if (ext === '.md') content = renderMdBody(target, res.locals.nonce);
    else if (ext === '.csv') {
      content = `<h2>${escapeHtml(name)}</h2>
      ${renderCsvTable(parseCsv(fs.readFileSync(target, 'utf-8')), csv.highlight)}`;
    } else content = renderHtmlFrame(rawHref);

    res.send(layout(name, `${breadcrumb(sec, segments.slice(0, -1))}
      <div class="doc-actions"><a href="${rawHref}">元ファイルを開く</a></div>
      ${content}`));
  }

  function raw(req, res) {
    const found = resolveRequest(req, res);
    if (!found) return;
    const { sec, segments, target, stat } = found;
    if (!stat || !stat.isFile()) {
      sendError(res, 404, 'Not Found', '見つかりません。');
      return;
    }
    isolateRaw(res, target);
    const generate = findGenerator(sec.key, segments);
    if (generate) {
      try {
        const generated = generate();
        res.set('Cache-Control', 'no-store');
        res.sendFile(generated);
        return;
      } catch (e) {
        // 作り直せなければ元のファイルを返す
        console.error(`generator failed (${sec.key}/${segments.join('/')}): ${e.message}`);
      }
    }
    res.sendFile(target);
  }

  function home(req, res) {
    const linkCards = links.map((l) => `<a class="card" href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer">
      <div class="icon">${escapeHtml(l.icon)}</div>
      <h3>${escapeHtml(l.label)}</h3>
      <p>${escapeHtml(l.desc)}</p>
    </a>`).join('');
    const sectionCards = sections.map((s) => `<a class="card" href="/browse/${s.key}">
      <div class="icon">${escapeHtml(s.icon)}</div>
      <h3>${escapeHtml(s.label)}</h3>
      <p>${escapeHtml(s.desc)}</p>
      <div class="count">${fs.existsSync(s.dir) ? `${countFilesRecursive(s.dir)} 件のファイル` : 'フォルダなし'}</div>
    </a>`).join('');
    res.send(layout('Home', `<div class="cards">${linkCards}</div><div class="cards">${sectionCards}</div>`));
  }

  const isAllowedHost = createHostCheck(config.server.allowedHosts);
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    protectPage(res);
    res.set('X-Content-Type-Options', 'nosniff');
    if (isAllowedHost(req.headers.host)) {
      next();
      return;
    }
    console.error(`許可していないホスト名での要求を断りました: ${JSON.stringify(req.headers.host ?? '')}(使う名前なら設定のserver.allowedHostsに足してください)`);
    res.status(421).type('text/plain').send('このホスト名では開けません。設定ファイルの server.allowedHosts を確認してください。\n');
  });
  app.get('/vendor/mermaid.min.js', (req, res) => res.sendFile(MERMAID_FILE));
  app.get('/', home);
  app.get('/browse/:key', browse);
  app.get('/browse/:key/*', browse);
  app.get('/view/:key/*', view);
  app.get('/raw/:key/*', raw);
  // 詳しい内容はログだけに出し、画面にはパスなどの内部情報を出さない
  app.use((err, req, res, next) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const status = err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error(`${req.method} ${req.originalUrl}:`, err);
    sendError(res, status, 'Error', status === 500 ? '表示中にエラーが起きました。' : 'この場所は表示できません。');
  });
  return app;
}

module.exports = { createApp };
