# モンスターのイラスト置き場

ここに `<モンスターID>_kids.png` / `<モンスターID>_adult.png` を置くと、召喚演出（第1段）と図鑑に自動で表示されます（無いモンスターは名前＋シルエットの仮表示）。
モードがキッズなら `_kids`、おとななら `_adult` を使います。画像を置いたら、ページを読み込み直してください。

条件（DESIGN.md §4）：PNG・背景透過／正方形 1024×1024px／上下左右に5〜10%の余白、足元の位置をそろえる／sRGB／1枚1MB以下目安

**第13弾（2026-12-08）**：キッズ版19枚（`*_kids.png`）を仮採用で配置済み。上の条件とは違い、**背景つきのシール絵**（透過なし・約512px・少し長方形のものもある）なので、キッズ版は角丸・影つきのカードとして縦横比のまま表示する（`app.js` の `setArt` が `sticker` を付ける）。元のZIPでは `gomasurinu_kids.png` だったものを、IDに合わせて `gomasurine_kids.png` にした。おとな版（`*_adult.png`）はまだ無いので、おとなモードでは名前＋シルエットの仮表示。

| No. | ID | 名前 | 役 | キッズ版 | おとな版 |
|---|---|---|---|---|---|
| 1 | `gochigod` | ごちゴッド | ピンゾロ（1・1・1） | `gochigod_kids.png` | `gochigod_adult.png` |
| 2 | `niyaniyadon` | ニヤニヤドン | ゾロ目（2・2・2） | `niyaniyadon_kids.png` | `niyaniyadon_adult.png` |
| 3 | `sansanbird` | サンサンバード | ゾロ目（3・3・3） | `sansanbird_kids.png` | `sansanbird_adult.png` |
| 4 | `danmarin` | ダンマリン | ゾロ目（4・4・4） | `danmarin_kids.png` | `danmarin_adult.png` |
| 5 | `bokogo` | ボーコーゴー | ゾロ目（5・5・5） | `bokogo_kids.png` | `bokogo_adult.png` |
| 6 | `rokurock` | ロクロック | ゾロ目（6・6・6） | `rokurock_kids.png` | `rokurock_adult.png` |
| 7 | `jimander` | ジマンダー | シゴロ（4・5・6） | `jimander_kids.png` | `jimander_adult.png` |
| 8 | `nanpanda` | なんパンダ | 目あり（目1） | `nanpanda_kids.png` | `nanpanda_adult.png` |
| 9 | `dajarex` | ダジャレックス | 目あり（目2） | `dajarex_kids.png` | `dajarex_adult.png` |
| 10 | `mitsumetiger` | ミツメタイガー | 目あり（目3） | `mitsumetiger_kids.png` | `mitsumetiger_adult.png` |
| 11 | `yoishoman` | ヨイショマン | 目あり（目4） | `yoishoman_kids.png` | `yoishoman_adult.png` |
| 12 | `gomasurine` | ゴマスリーヌ | 目あり（目5） | `gomasurine_kids.png` | `gomasurine_adult.png` |
| 13 | `betabeta` | ベタベター | 目あり（目6） | `betabeta_kids.png` | `betabeta_adult.png` |
| 14 | `suyasuyan` | スヤスーヤン | ヒフミ（1・2・3） | `suyasuyan_kids.png` | `suyasuyan_adult.png` |
| 15 | `karaoken` | カラオケン | 役なし | `karaoken_kids.png` | `karaoken_adult.png` |
| 16 | `timelizard` | タイムリザード | 役なし | `timelizard_kids.png` | `timelizard_adult.png` |
| 17 | `koedekka` | コエデッカ | 役なし | `koedekka_kids.png` | `koedekka_adult.png` |
| 18 | `muchaburin` | ムチャブリン | 役なし | `muchaburin_kids.png` | `muchaburin_adult.png` |
| 19 | `kuraikurai` | クライクライ | 役なし | `kuraikurai_kids.png` | `kuraikurai_adult.png` |

IDは `rules.js` の `MONSTERS` の `id` が正です。
