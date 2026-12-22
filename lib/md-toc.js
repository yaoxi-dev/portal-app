'use strict';

// Markdown表示用: 見出しへのid付与、目次(h2・h3)の生成、章番号の要否判定。
// 章番号そのものはCSS counter(style.css)で振る。ここでは「自動で振ってよいか」だけ決める。

// 本文に手書きの章番号がある見出し(「1. 概要」「1.2 設計」「2) 方針」「第3章 ...」)
const MANUAL_NUMBER_RE = /^(?:\d+(?:\.\d+)*[.)．、]?\s|第\d+章)/;

function stripTags(html) {
  return String(html).replace(/<[^>]*>/g, '');
}

function slugify(text) {
  const s = stripTags(text)
    .trim()
    .toLowerCase()
    .replace(/&[a-z]+;|&#\d+;/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, '-');
  return s || 'section';
}

function escapeAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/**
 * marked.use()に渡す拡張を作る。parseのたびにstate.headingsを積む(同期処理前提)。
 */
function createHeadingExtension(state) {
  return {
    renderer: {
      heading(text, level, raw) {
        const base = slugify(raw || text);
        const n = (state.used.get(base) || 0) + 1;
        state.used.set(base, n);
        const id = n === 1 ? base : `${base}-${n - 1}`;
        state.headings.push({ level, id, text: stripTags(text), raw: raw || stripTags(text) });
        return `<h${level} id="${escapeAttr(id)}">${text}</h${level}>\n`;
      },
    },
  };
}

// h.textはmarkedがエスケープした後の文字列なので、ここでは重ねてエスケープしない
function buildToc(headings) {
  const items = headings.filter((h) => h.level === 2 || h.level === 3);
  if (items.length < 2) return '';
  const lis = items
    .map((h) => `<li class="toc-l${h.level}"><a href="#${escapeAttr(h.id)}">${h.text}</a></li>`)
    .join('');
  return `<nav class="md-toc"><div class="md-toc-title">目次</div><ul>${lis}</ul></nav>\n`;
}

/**
 * Markdown本文をHTMLにして、目次付きの{html, hasManualNumbers}を返す。
 * 手書きの章番号がある文書は、二重にならないよう章番号の自動付与を止める(目次は付ける)。
 */
function renderMarkdown(markedInstance, state, content) {
  state.headings = [];
  state.used = new Map();
  const html = markedInstance.parse(content);
  const headings = state.headings;
  const hasManualNumbers = headings
    .filter((h) => h.level === 2 || h.level === 3)
    .some((h) => MANUAL_NUMBER_RE.test(h.raw.trim()));
  return { html: buildToc(headings) + html, hasManualNumbers };
}

module.exports = { createHeadingExtension, renderMarkdown, slugify, MANUAL_NUMBER_RE };
