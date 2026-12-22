'use strict';

const fs = require('fs');
const path = require('path');
const { escapeHtml } = require('./html');

const STYLE = fs.readFileSync(path.join(__dirname, 'style.css'), 'utf-8');

/**
 * ページ全体のHTMLを作る関数を返す。
 * @param {{site: object, sections: object[]}} config
 * @param {string} versionLabel フッターに出す版
 * @returns {(title: string, body: string) => string}
 */
function createLayout({ site, sections }, versionLabel) {
  const brand = `${site.icon} ${site.title}`.trim();
  const nav = sections
    .map((s) => `<a href="/browse/${s.key}">${escapeHtml(s.icon)} ${escapeHtml(s.label)}</a>`)
    .join('');
  const footer = [site.footer, `Portal ${versionLabel}`].filter(Boolean).map(escapeHtml).join(' &middot; ');

  return (title, body) => `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} - ${escapeHtml(site.title)}</title>
<style>
${STYLE}</style>
</head>
<body>
<header>
  <a class="brand" href="/">${escapeHtml(brand)}</a>
  <nav>
    ${nav}
  </nav>
</header>
<main>
${body}
</main>
<footer>${footer}</footer>
</body>
</html>`;
}

module.exports = { createLayout };
