# ポータルアプリ

手元のフォルダの文書と、ほかのアプリへのリンクを、1つのWeb画面にまとめる個人用ポータル。

## 主な機能

- アプリへのリンクを一覧から開ける
- フォルダの中を一覧でたどれる
- Markdown(目次・章番号・Mermaidの図)・CSV(表)・HTMLを画面内で読める
- 文書内のGitHubリンクから、手元にある同じファイルを開ける
- 表示する内容を設定ファイルだけで決められる

閲覧専用で、ファイルは変更しない。

**認証機能はない。** 信頼できる端末だけが届くネットワークで使うこと。

## 使い方

Node.js 22以上が必要。

```bash
npm ci
cp config.example.json config.json   # links と sections を自分の環境に合わせて書き換える
npm run check                        # 設定ファイルの検証だけを行う
npm start                            # http://127.0.0.1:8899/
```

`localhost`以外の名前(リバースプロキシやVPNのホスト名など)で開くときは、設定ファイルの`server.allowedHosts`にその名前を書く。

設定ファイルの場所・ポート・待ち受けアドレスは、環境変数`PORTAL_CONFIG`・`PORT`・`HOST`で変えられる。設定項目の一覧は[仕様書](docs/spec.md)の3章。

## 構成

- [docs/](docs/): 仕様書・設計判断の記録
- [lib/](lib/): 本体
- [test/](test/): テスト(`npm test`)
- [examples/](examples/): 設定ファイルの見本が使う文書

変更履歴: [CHANGELOG.md](CHANGELOG.md)

脆弱性の連絡先: [SECURITY.md](SECURITY.md)

ライセンス: [MIT](LICENSE)
