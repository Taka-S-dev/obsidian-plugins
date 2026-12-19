# obsidian-plugins

[English](README.md) | 日本語

Obsidian プラグインをまとめたリポジトリ。1 プラグイン = `packages/` 配下の 1 パッケージ。各プラグインの表示は Obsidian の言語設定に合わせて日本語と英語を切り替える。

| プラグイン | 概要 |
|---|---|
| [path-links](packages/path-links/README.ja.md) | Windows のパスを標準の Markdown リンクとして貼り付け、開く・コピーできるようにする |
| [dayplanner-notify](packages/dayplanner-notify/README.ja.md) | Day Planner のタスク開始を前面化・音で知らせ、その場で延期できるアラートを追加する |
| [terminal-pane](packages/terminal-pane/README.ja.md) | シェル、GitHub Copilot CLI、自作のターミナルプログラムを、タブ付きのペインで Vault のフォルダから動かす |
| [secretary](packages/secretary/README.ja.md) | Obsidian の中の秘書。受信箱、リマインダー、ほかのプログラムから受け口のフォルダで届くお知らせ、パネル、それらを知らせるハートビート |
| [loose-ends](packages/loose-ends/README.ja.md) | Vault の後始末の漏れを一覧にする。切れた画像・ファイルへのリンク、なくなった Vault の外のファイルへのリンク、使われていない添付ファイル、空のフォルダ |
| [heading-levels](packages/heading-levels/README.ja.md) | 見出しの下の本文をレベルに応じて字下げし、レベルごとに見出しの大きさ・太さ・色・下線を指定する |
| [sheet-view](packages/sheet-view/README.ja.md) | Bases に、表計算ソフトのように使える表のビューを足す。列の見出しで絞り込み・並べ替え、セルの編集・コピー・貼り付け |
| [note-kind-manager](packages/note-kind-manager/README.ja.md) | テンプレートをノートの種類ごとの項目の定義にする。プロパティの入力フォーム、テンプレートの項目をノートにそろえる同期、種類ごとの状態を見る管理画面 |

## セットアップ

Node.js 24 以上が必要。

```bash
git clone <このリポジトリ>
cd obsidian-plugins
npm ci
```

## ビルドと Vault への配置

`OBSIDIAN_VAULT` に Vault のルートを指定してビルドすると、`<Vault>/.obsidian/plugins/<プラグインID>/` へ
`main.js`・`manifest.json`・`styles.css` をコピーする。未指定ならビルドのみ。複数の Vault は `;` で区切る。

```powershell
# PowerShell
$env:OBSIDIAN_VAULT = "C:\path\to\VaultA;C:\path\to\VaultB"
npm run build                      # 全プラグイン
npm run build -w path-links        # 1 つだけ
npm run dev -w dayplanner-notify   # 変更を監視して自動ビルド・配置
```

```bash
# Git Bash
OBSIDIAN_VAULT="C:/path/to/VaultA" npm run build
```

毎回指定しない場合は `setx OBSIDIAN_VAULT "C:\path\to\Vault"` でユーザー環境変数にしておく（新しいターミナルから有効）。

初回配置後は Obsidian の 設定 → コミュニティプラグイン で有効化する。更新後はそのプラグインをオフ→オンにして読み直す。

## テスト

```bash
npm test                     # 全プラグイン
npm test -w path-links       # 1 つだけ
```

テストは Node.js 組み込みの `node --test` で、TypeScript をそのまま読み込む。
Obsidian API に依存しない純粋なロジック（`src/` 内の obsidian を import しないファイル）だけを対象にする。

## 構成

```
package.json          npm workspaces・共通の devDependencies
tsconfig.base.json    共通の TypeScript 設定（各パッケージが extends）
scripts/build.mjs     共通の esbuild ビルド＋Vault 配置
packages/<id>/
  manifest.json       Obsidian のマニフェスト。id が配置先フォルダ名になる
  package.json        build / dev / test スクリプト
  tsconfig.json
  src/main.ts         エントリポイント
  src/i18n.ts         表示文言（英語・日本語）
  styles.css          任意
  tests/
  README.md, README.ja.md
```

## プラグインを追加する

1. `packages/<id>/` を作り、既存パッケージから `package.json`・`tsconfig.json` をコピーして `name` を変える。
2. `manifest.json` を書く（`id` はフォルダ名と揃える。デスクトップ専用なら `isDesktopOnly: true`）。
3. `src/main.ts` に `Plugin` を継承したクラスを `export default` する。
4. ルートで `npm install` してワークスペースに登録する。

`.gitignore` は許可リスト方式。列挙したパス以外（新しいトップレベルのフォルダなど）は、追記するまで無視される。

## 方針

- ソースは Vault の外に置く。`node_modules` を Vault や Obsidian Sync に入れないため。
- `main.js` は生成物なのでコミットしない。
- 共通処理は 2 つ以上のプラグインで実際に必要になってから `packages/shared` などに切り出す。

## ライセンス

[MIT](LICENSE)。無保証で提供し、利用によって生じた損害について作者は責任を負わない。各プラグインの README の「注意」も参照。
