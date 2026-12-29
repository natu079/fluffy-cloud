# Fluffy Cloud

リポジトリ: <https://github.com/natu079/fluffy-cloud>

GNOME Shell のトップバーに住む、ふわふわの雲の癒やし系拡張です。
PC の CPU 負荷に合わせて、のんびり休んだり、元気に動いたりします。

![雲のようす](docs/preview.png)

*左から: おひるね中 / ごきげん / はりきり*

## 特徴

- トップバーに小さな雲を表示
- CPU 負荷が低いときは、ゆっくり浮かんでおひるね
- 負荷が上がると動きが速くなり、目を開けてキラキラしはじめる
- クリックするとメニューを開き、CPU 使用率と「きもち」を表示
- 設定
  - CPU 使用率をパネルに表示するかどうか
  - アニメーション速度（ゆっくり / ふつう / はやい）

```text
    ☁  5h 4% ...
```

## 必要環境

- GNOME Shell 51
- Linux（CPU 使用率を `/proc/stat` から取得します）

## インストール

```bash
./install.sh
```

Wayland では実行中の GNOME Shell に新しい拡張を読み込ませられないため、
**一度ログアウトしてログインし直してください**（Xorg なら Alt+F2 → `r`）。

## 設定

ポップアップメニューから変更できます。設定値は GSettings
（`org.gnome.shell.extensions.fluffy-cloud`）に保存されます。

CLI から変更する場合:

```bash
SCHEMA_DIR="$HOME/.local/share/gnome-shell/extensions/fluffy-cloud/schemas"

# パネルに CPU 使用率を表示（true / false）
GSETTINGS_SCHEMA_DIR="$SCHEMA_DIR" \
  gsettings set org.gnome.shell.extensions.fluffy-cloud show-cpu true

# アニメーション速度（0.3〜2.0）
GSETTINGS_SCHEMA_DIR="$SCHEMA_DIR" \
  gsettings set org.gnome.shell.extensions.fluffy-cloud animation-speed 1.0
```

## 仕組み

- CPU 使用率は `/proc/stat` を 2 秒ごとに読んで計算
- 雲は Cairo で描画（画像ファイル不要）
- アニメーションは約 30fps
- 外部コマンドの実行やネットワーク通信はありません

## メモ

- 表示している CPU 使用率は、拡張自身の描画負荷も少し含みます。
- データ取得に失敗しても、最後に取得できた状態で動き続けます。
- コード変更は GNOME Shell の ES モジュールキャッシュの関係で、
  ログアウト → ログイン後に反映されます。

## アンインストール

```bash
gnome-extensions disable fluffy-cloud
rm ~/.local/share/gnome-shell/extensions/fluffy-cloud
```
