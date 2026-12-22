# ようこそ

このフォルダは、設定ファイルの`sections`に書いた閲覧対象の見本です。

## 使い方

`config.example.json`を`config.json`にコピーし、`links`と`sections`を自分の環境に合わせて書き換えます。

## 図の例

```mermaid
flowchart LR
  config[設定ファイル] --> portal[ポータル]
  portal --> folders[フォルダの閲覧]
  portal --> apps[アプリへのリンク]
```
