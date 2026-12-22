'use strict';

const path = require('path');
const { ConfigError, loadConfig } = require('./lib/config');
const { createApp } = require('./lib/app');

const PORT = process.env.PORT || 8899;
const HOST = process.env.HOST || '127.0.0.1';
const CONFIG_PATH = path.resolve(process.env.PORTAL_CONFIG || path.join(__dirname, 'config.json'));

let config;
try {
  config = loadConfig(CONFIG_PATH);
} catch (e) {
  if (!(e instanceof ConfigError)) throw e;
  console.error(e.message);
  process.exit(1);
}

if (process.argv.includes('--check')) {
  console.log(`設定ファイルに問題はありません: ${CONFIG_PATH}`);
} else {
  // 終了時の後片付け(一時ファイルの削除)が動くよう、通常の終了にする
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0));
  createApp(config).listen(PORT, HOST, () => {
    console.log(`Portal listening on http://${HOST}:${PORT} (config: ${CONFIG_PATH})`);
  });
}
