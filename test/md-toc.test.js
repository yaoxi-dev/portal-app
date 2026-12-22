'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Marked } = require('marked');
const { createHeadingExtension, renderMarkdown } = require('../lib/md-toc');

test('TOC entries escape special characters exactly once', () => {
  const marked = new Marked();
  const state = { headings: [], used: new Map() };
  marked.use(createHeadingExtension(state));
  const { html } = renderMarkdown(marked, state, '## A & B\n\n## `a<b>`\n');
  const toc = html.slice(0, html.indexOf('</nav>'));
  assert.ok(toc.includes('>A &amp; B</a>'), toc);
  assert.ok(toc.includes('>a&lt;b&gt;</a>'), toc);
});
