'use strict';

/** package.jsonの版(例: 0.1.0)を表示用(v00.01.00)にする。リリース前の0.0.0は「開発版」。 */
function formatVersion(version) {
  if (version === '0.0.0') return '開発版';
  return `v${version.split('.').map((n) => n.padStart(2, '0')).join('.')}`;
}

module.exports = { formatVersion };
