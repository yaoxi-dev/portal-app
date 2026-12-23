# ポータルアプリ

フォルダの閲覧とアプリへのリンク集を、設定ファイルだけで組み立てる個人用ポータル。外部公開を見据え、本体に個人環境の情報を入れない。

## コマンド

- 準備: `npm ci`
- 起動(開発): `PORT=18899 PORTAL_CONFIG=<設定ファイル> npm start`(8899は本番が使用中)
- テスト: `npm test`
- 設定ファイルの検証: `PORTAL_CONFIG=<設定ファイル> npm run check`
- 本番への反映: 稼働場所をリリースタグに切り替えて再起動する(手順は運用設定側のREADME)

## 構成

- `server.js`: 起動。`lib/config.js`: 設定の読み込みと検証。`lib/app.js`: 画面
- `lib/md-toc.js`・`lib/csv-view.js`・`lib/github-links.js`・`lib/generators.js`: 各機能。`lib/security.js`: 応答の制限とホスト名の判定

## 扱うデータ

- 設定ファイルで指定されたフォルダ(個人情報を含みうる)。読み取りだけで、書き込まない

## 重要なロジック(テストを先に書く対象)

- `lib/config.js`の検証、`lib/files.js`の`safeResolve`・`isRealPathInside`(フォルダの外に出さない)、`lib/security.js`(スクリプトの制限・ホスト名の判定)
- `lib/csv-view.js`の読み取り、`lib/github-links.js`の書き換え

## してはいけないこと

- 個人環境の値(ホスト名・IP・ユーザー名・実在のフォルダ構成・実データの金額)を、コード・テスト・見本・文書に書かない
- コミットとタグに、個人のメールアドレスや作業セッションのURLを入れない(作者のメールはGitHubのnoreplyアドレスにする。公開リポジトリのため)
- ユーザーの承認なしに`package.json`の版を上げたり、タグを打ったりしない

## 止めて確認する条件

- 設定ファイルの形式の互換性が崩れる変更
- 書き込み機能・認証・外部への通信を足す変更

## 記録

- 仕様: `docs/spec.md`(振る舞いを変えるときは同じPRで更新)
- 設計判断: `docs/decisions.md`に追記
