# モンスターのイラスト置き場

モードごとに、次のファイルを召喚演出（第1段）と図鑑に自動で表示します（無いモンスターは名前＋シルエットの仮表示）。どのファイルをどう見せるかは `rules.js` の **`MODE_SPEC`（1か所）** で決めているので、絵を差し替えるときはファイルを置いて、必要ならこの表の `art` / `style` を変えるだけです。画像を置いたら、ページを読み込み直してください。

| モード | ファイル | 見せ方（style） | 説明文 |
|---|---|---|---|
| 🧸 幼稚園（`kinder`） | `<ID>_kids.png`（第13弾のシール絵を仮に使用） | `sticker`：背景つきの四角い絵を角丸カードで | キッズの文 |
| 🎒 ジュニア（`junior`） | `<ID>_junior.webp`（第15弾） | `cutout`：透明の切り抜き絵を、枠と背景の上に | キッズの文（ジュニア用の文ができたら差し替え） |
| 🍺 おとな（`adult`） | `<ID>_adult.png`（まだ無い） | そのまま | おとなの文 |

**第15弾（2026-12-14）ジュニア画像**：元の透明PNG（1024×1024、19枚で約16MB）は `junior_original/` にそのまま保管し、表示用に **640×640 の WebP（品質0.86、透明のまま、19枚で約1.1MB）** を `<ID>_junior.webp` として置いた（召喚演出の最大表示 340px の約2倍＝高解像度画面でもにじまない大きさ）。WebP への変換は Chrome の画像書き出し（canvas の `toBlob('image/webp')`）で行った。元ZIPのファイル名 `junior_NN_<名前>.png` は番号でIDに対応させた（`nyanyadon` → `niyaniyadon`、`gomasurinu` → `gomasurine`）。絵は中立色なので、**青／赤は枠と背景で分ける**：召喚演出ではブルー（`.show.p0`）は青、レッド（`.show.p1`）は赤の枠と背景、図鑑はクリーム色の中立の枠（`style.css` の第15弾の所）。

条件（DESIGN.md §4）：PNG・背景透過／正方形 1024×1024px／上下左右に5〜10%の余白、足元の位置をそろえる／sRGB／1枚1MB以下目安

**第13弾（2026-12-08）**：キッズ版19枚（`*_kids.png`）を仮採用で配置済み。上の条件とは違い、**背景つきのシール絵**（透過なし・約512px・少し長方形のものもある）なので、キッズ版は角丸・影つきのカードとして縦横比のまま表示する（`app.js` の `setArt` が `sticker` を付ける）。元のZIPでは `gomasurinu_kids.png` だったものを、IDに合わせて `gomasurine_kids.png` にした。おとな版（`*_adult.png`）はまだ無いので、おとなモードでは名前＋シルエットの仮表示。

| No. | ID | 名前 | 役 | 幼稚園（仮） | ジュニア | おとな |
|---|---|---|---|---|---|---|
| 1 | `gochigod` | ごちゴッド | ピンゾロ（1・1・1） | `gochigod_kids.png` | `gochigod_junior.webp` | `gochigod_adult.png` |
| 2 | `niyaniyadon` | ニヤニヤドン | ゾロ目（2・2・2） | `niyaniyadon_kids.png` | `niyaniyadon_junior.webp` | `niyaniyadon_adult.png` |
| 3 | `sansanbird` | サンサンバード | ゾロ目（3・3・3） | `sansanbird_kids.png` | `sansanbird_junior.webp` | `sansanbird_adult.png` |
| 4 | `danmarin` | ダンマリン | ゾロ目（4・4・4） | `danmarin_kids.png` | `danmarin_junior.webp` | `danmarin_adult.png` |
| 5 | `bokogo` | ボーコーゴー | ゾロ目（5・5・5） | `bokogo_kids.png` | `bokogo_junior.webp` | `bokogo_adult.png` |
| 6 | `rokurock` | ロクロック | ゾロ目（6・6・6） | `rokurock_kids.png` | `rokurock_junior.webp` | `rokurock_adult.png` |
| 7 | `jimander` | ジマンダー | シゴロ（4・5・6） | `jimander_kids.png` | `jimander_junior.webp` | `jimander_adult.png` |
| 8 | `nanpanda` | なんパンダ | 目あり（目1） | `nanpanda_kids.png` | `nanpanda_junior.webp` | `nanpanda_adult.png` |
| 9 | `dajarex` | ダジャレックス | 目あり（目2） | `dajarex_kids.png` | `dajarex_junior.webp` | `dajarex_adult.png` |
| 10 | `mitsumetiger` | ミツメタイガー | 目あり（目3） | `mitsumetiger_kids.png` | `mitsumetiger_junior.webp` | `mitsumetiger_adult.png` |
| 11 | `yoishoman` | ヨイショマン | 目あり（目4） | `yoishoman_kids.png` | `yoishoman_junior.webp` | `yoishoman_adult.png` |
| 12 | `gomasurine` | ゴマスリーヌ | 目あり（目5） | `gomasurine_kids.png` | `gomasurine_junior.webp` | `gomasurine_adult.png` |
| 13 | `betabeta` | ベタベター | 目あり（目6） | `betabeta_kids.png` | `betabeta_junior.webp` | `betabeta_adult.png` |
| 14 | `suyasuyan` | スヤスーヤン | ヒフミ（1・2・3） | `suyasuyan_kids.png` | `suyasuyan_junior.webp` | `suyasuyan_adult.png` |
| 15 | `karaoken` | カラオケン | 役なし | `karaoken_kids.png` | `karaoken_junior.webp` | `karaoken_adult.png` |
| 16 | `timelizard` | タイムリザード | 役なし | `timelizard_kids.png` | `timelizard_junior.webp` | `timelizard_adult.png` |
| 17 | `koedekka` | コエデッカ | 役なし | `koedekka_kids.png` | `koedekka_junior.webp` | `koedekka_adult.png` |
| 18 | `muchaburin` | ムチャブリン | 役なし | `muchaburin_kids.png` | `muchaburin_junior.webp` | `muchaburin_adult.png` |
| 19 | `kuraikurai` | クライクライ | 役なし | `kuraikurai_kids.png` | `kuraikurai_junior.webp` | `kuraikurai_adult.png` |

IDは `rules.js` の `MONSTERS` の `id` が正です。
