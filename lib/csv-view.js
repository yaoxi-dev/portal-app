'use strict';

// CSV表示用: CSVを読み取り、HTMLの表にする。1行目をヘッダとして扱う。
// 数値だけの列は右寄せし、桁区切りを付ける(年・番号などの列は付けない)。
// highlightで指定した列が指定の値の行は強調表示する。

const { escapeHtml } = require('./html');

const MAX_ROWS = 2000; // これを超える行は表示しない(ブラウザが重くなるため)
const NUMBER_RE = /^-?\d+(?:\.\d+)?$/;
const NO_SEPARATOR_COLUMN_RE = /(?:^|_)(?:year|number|no|id|code)$/i;

/**
 * RFC 4180相当のCSVを行の配列にする(引用符・引用符内のカンマ/改行・CRLF・BOMに対応)。
 * @param {string} text
 * @returns {string[][]}
 */
function parseCsv(text) {
  const src = String(text).replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        inQuotes = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      rows.push([...row, field]);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  if (field !== '' || row.length > 0) rows.push([...row, field]);
  return rows;
}

function withSeparators(value) {
  const [intPart, frac] = value.split('.');
  const sign = intPart.startsWith('-') ? '-' : '';
  const digits = intPart.replace('-', '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return sign + digits + (frac !== undefined ? `.${frac}` : '');
}

function numericColumns(header, body) {
  return header.map((_, col) => {
    const values = body.map((r) => r[col] ?? '').filter((v) => v !== '');
    return values.length > 0 && values.every((v) => NUMBER_RE.test(v));
  });
}

/**
 * パース済みのCSVを<table>のHTMLにする。
 * @param {string[][]} rows 1行目がヘッダ
 * @param {{column: string, value: string}[]} highlight 強調する行の条件(どれか1つに一致)
 * @returns {string}
 */
function renderCsvTable(rows, highlight = []) {
  if (rows.length === 0) return '<div class="empty">空のCSVです。</div>';
  const [header, ...allBody] = rows;
  const body = allBody.slice(0, MAX_ROWS);
  const isNumeric = numericColumns(header, body);
  const conditions = highlight
    .map((h) => ({ col: header.indexOf(h.column), value: h.value }))
    .filter((h) => h.col >= 0);

  const head = `<thead><tr class="header">${header.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>`;
  const lines = body.map((r) => {
    const cells = header.map((name, col) => {
      const v = r[col] ?? '';
      if (!isNumeric[col]) return `<td>${escapeHtml(v)}</td>`;
      const shown = v === '' || NO_SEPARATOR_COLUMN_RE.test(name) ? v : withSeparators(v);
      return `<td class="num">${escapeHtml(shown)}</td>`;
    }).join('');
    const flagged = conditions.some((h) => r[h.col] === h.value);
    return `<tr${flagged ? ' class="highlight"' : ''}>${cells}</tr>`;
  }).join('');

  const note = allBody.length > MAX_ROWS
    ? `<p class="csv-note">${allBody.length}行のうち先頭${MAX_ROWS}行を表示しています。全体は「元ファイルを開く」から確認してください。</p>`
    : `<p class="csv-note">${allBody.length}行</p>`;
  return `${note}<div class="csv-wrap"><table class="csv-table">${head}<tbody>${lines}</tbody></table></div>`;
}

module.exports = { parseCsv, renderCsvTable, MAX_ROWS };
