'use strict';

// 応答に付ける制限と、受け付けるホスト名の判定。

const crypto = require('crypto');
const path = require('path');

const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const HOST_HEADER_RE = /^(\[[0-9a-f:.]+\]|[^\s:@/[\]]+?)\.?(?::\d+)?$/i;

/** ブラウザがHostに書く形にそろえる(小文字、IPv6の省略形)。 */
function normalizeHost(host) {
  return URL.parse(`http://${host}`)?.hostname ?? host.toLowerCase();
}

/**
 * 許可した名前以外での要求を断る。ほかのサイトが自分のドメインの向き先をこのアプリに変え、
 * ブラウザ経由で中身を読む攻撃(DNSリバインディング)を防ぐ。
 */
function createHostCheck(allowedHosts) {
  const allowed = new Set([...LOOPBACK_HOSTS, ...allowedHosts].map(normalizeHost));
  return (hostHeader) => {
    const match = HOST_HEADER_RE.exec(hostHeader ?? '');
    return match !== null && allowed.has(match[1].toLowerCase());
  };
}

/** ポータルの画面用。nonceの付いた自分のスクリプトだけを動かす(文書内のスクリプトは動かない)。 */
function protectPage(res) {
  res.locals.nonce = crypto.randomBytes(16).toString('base64');
  res.set('Content-Security-Policy', `script-src 'nonce-${res.locals.nonce}'; object-src 'none'; base-uri 'none'; form-action 'none'`);
}

// allow-same-originは付けない。付けると、開いたHTMLのスクリプトがほかのファイルを読めるようになる
const RAW_CSP = 'sandbox allow-scripts allow-forms allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox';

/** 元ファイル用。スクリプトは動かすが、ポータルとは別のサイトとして扱わせる。 */
function isolateRaw(res, file) {
  // PDFはsandboxを付けるとブラウザの表示機能が動かないことがある。スクリプトはポータルに届かない
  if (path.extname(file).toLowerCase() === '.pdf') res.removeHeader('Content-Security-Policy');
  else res.set('Content-Security-Policy', RAW_CSP);
}

module.exports = { createHostCheck, protectPage, isolateRaw };
