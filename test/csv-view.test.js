'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCsv, renderCsvTable, MAX_ROWS } = require('../lib/csv-view');

test('parseCsv splits plain rows and ignores the trailing newline', () => {
  assert.deepEqual(parseCsv('a,b\n1,2\n'), [['a', 'b'], ['1', '2']]);
});

test('parseCsv handles quoted fields with commas, escaped quotes and newlines', () => {
  const text = 'name,note\n"x,y","he said ""hi"""\n"multi\nline",z\n';
  assert.deepEqual(parseCsv(text), [['name', 'note'], ['x,y', 'he said "hi"'], ['multi\nline', 'z']]);
});

test('parseCsv accepts CRLF and a UTF-8 BOM, and keeps empty fields', () => {
  assert.deepEqual(parseCsv('\uFEFFa,b,c\r\n1,,3\r\n'), [['a', 'b', 'c'], ['1', '', '3']]);
});

test('renderCsvTable escapes HTML in headers and cells', () => {
  const html = renderCsvTable([['<h>'], ['<script>alert(1)</script>']]);
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('&lt;h&gt;'));
});

test('renderCsvTable right-aligns numeric columns and formats them with separators', () => {
  const html = renderCsvTable([['ym', 'gross', 'rate'], ['2026-01', '123456', '21.3000'], ['2026-02', '-7890', '']]);
  assert.ok(html.includes('<td class="num">123,456</td>'));
  assert.ok(html.includes('<td class="num">-7,890</td>'));
  assert.ok(html.includes('<td class="num">21.3000</td>'));
  assert.ok(html.includes('<td>2026-01</td>'), 'year-month is text, not a number');
});

test('renderCsvTable does not add separators to id-like numeric columns such as year', () => {
  const html = renderCsvTable([['year', 'payment'], ['2017', '1234567']]);
  assert.ok(html.includes('<td class="num">2017</td>'));
  assert.ok(html.includes('<td class="num">1,234,567</td>'));
});

test('renderCsvTable highlights rows matching any configured condition, and none by default', () => {
  const rows = [['ym', 'check', 'state'], ['2025-01', '1', 'ok'], ['2025-02', '0', 'ng'], ['2025-03', '0', 'ok']];
  const count = (html) => (html.match(/<tr class="highlight">/g) || []).length;
  assert.equal(count(renderCsvTable(rows)), 0);
  assert.equal(count(renderCsvTable(rows, [{ column: 'check', value: '1' }])), 1);
  assert.equal(count(renderCsvTable(rows, [{ column: 'check', value: '1' }, { column: 'state', value: 'ng' }])), 2);
  assert.equal(count(renderCsvTable(rows, [{ column: 'missing', value: '1' }])), 0);
});

test('renderCsvTable pads short rows so every row has the header width', () => {
  const html = renderCsvTable([['a', 'b', 'c'], ['1']]);
  assert.equal((html.match(/<td/g) || []).length, 3);
});

test('renderCsvTable shows a message for an empty file and truncates very long files', () => {
  assert.ok(renderCsvTable([]).includes('空のCSV'));
  const rows = [['n'], ...Array.from({ length: MAX_ROWS + 5 }, (_, i) => [String(i)])];
  const html = renderCsvTable(rows);
  assert.equal((html.match(/<tr>/g) || []).length, MAX_ROWS);
  assert.ok(html.includes(`${MAX_ROWS + 5}行のうち先頭${MAX_ROWS}行`));
});
