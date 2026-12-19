# モンスターのイラスト置き場

モードごとに、次の絵を召喚演出（第1段）と図鑑に自動で表示します。読み込めない絵（ファイルが無い・壊れている）は名前＋シルエットの仮表示になり、ゲームは止まりません。どのフォルダのどのファイルをどう見せるかは `rules.js` の **`ART_SETS`**（絵のセット）と **`MODE_SPEC`**（モード→絵のセット）の2つの表だけで決めているので、絵を差し替えるときはファイルを置いて、この表を変えるだけです。画像を置いたら、ページを読み込み直してください。

| モード（画面） | 絵のセット | ファイル | 見せ方（style） |
|---|---|---|---|
| 🧒 キッズ（`kids`） | `junior` | `junior/junior_NN_<名前>.webp`（第15弾） | `cutout`：透明の切り抜き絵を、正方形の枠に `object-fit: contain`・中央揃え |
| 🍺 おとな（`adult`） | `adult` | `adult/adult_NN_<名前>.webp`（第17弾） | `panel`：背景つきの正方形のコマ絵を、黒枠のコマとして正方形のまま `object-fit: contain`・中央揃え（切り抜き・引き伸ばしなし） |
| （予備・画面には出ない） | `kinder` | `<ID>_kids.png`（第13弾のシール絵。幼稚園モードの候補） | `sticker`：背景つきの四角い絵を角丸カードで |

幼稚園／ジュニア／おとな の3モードにするときは、`MODE_SPEC` に行を足す（例が `rules.js` のコメントにある）と、スタート画面と図鑑のボタンも自動で増える。

**第15弾（2026-12-14）ジュニア画像**：届いた **512×512 WebP（透明背景・19枚で約0.9MB）** を、ファイル名もそのまま `junior/` に置いた（番号＝`MONSTERS` の No.。名前の部分が ID と違うのは 2 `nyanyadon`（ID は niyaniyadon）と 12 `gomasurinu`（ID は gomasurine）で、`rules.js` の `JUNIOR_NAMES` で対応させている）。原本の 1024×1024 PNG（約17MB）はリポジトリに入れず、手元保管のみ。
- 青／赤は枠と背景で分ける（絵は中立色）：召喚演出ではブルー（`.show.p0`）は青、レッド（`.show.p1`）は赤の枠と明るい背景、図鑑はクリーム色の中立の枠（`style.css` の第15弾の所）
- 足元の位置はキャラごとに違う（泳ぐボーコーゴーなど）ので下揃えにしない。高さの違いはポーズ由来（ムチャブリンなど）なので、個別に拡大して揃え直さない
- **03 サンサンバード差し替え（2026-12-14）**：前の絵は足元の炎の下端が直線に切れていたため、生成し直した絵（届いたのは 2048×2048 の透明PNG。了承のうえ使用）を 512×512 WebP に縮めて同じファイル名で上書きした。差し替えに合わせて `rules.js` の `ART_SETS.junior.ver` を 2 にし、ジュニア画像のパスに `?v=2` を付けている（絵を差し替えたらこの数を増やす）。原本PNGはリポジトリに入れていない

**第17弾（2026-12-17）おとな版イラスト**：届いた **512×512 WebP（19枚で約1.2MB）** を、ファイル名もそのまま `adult/` に置いた（番号＝`MONSTERS` の No.）。名前の部分が ID と違うのは 2 `niyanyadon`（ID は niyaniyadon）と 7 `jimanda`（ID は jimander）で、`rules.js` の `ADULT_NAMES` に届いた名前のまま並べている。
- 透過なし・背景と描き文字つきの居酒屋のコマ絵なので、切り抜き絵の影（シルエットの影・足元の楕円）は付けず、黒枠＋ずらし黒影のコマとして見せる。召喚演出でも図鑑でもコマのまま。図鑑の詳細では描き文字が読めるよう、おとなの絵だけ少し大きく（最大320px）
- 02 ニヤニヤドン・03 サンサンバードは第40弾（2026-12-19）で、ほかの17枚と同じ居酒屋のコマ絵に差し替えた。届いたのが JPEG なので、この2枚だけ 512×512 の `.jpg`（`rules.js` の `ADULT_JPG`）
- 絵を差し替えたら `ART_SETS.adult.ver` を1つ増やす（いまは 2）

条件（DESIGN.md §4）：PNG・背景透過／正方形 1024×1024px／上下左右に5〜10%の余白、足元の位置をそろえる／sRGB／1枚1MB以下目安

**第13弾（2026-12-08）**：キッズ版19枚（`*_kids.png`）を仮採用で配置済み。上の条件とは違い、**背景つきのシール絵**（透過なし・約512px・少し長方形のものもある）なので、キッズ版は角丸・影つきのカードとして縦横比のまま表示する（`app.js` の `setArt` が `sticker` を付ける）。元のZIPでは `gomasurinu_kids.png` だったものを、IDに合わせて `gomasurine_kids.png` にした。おとな版（`*_adult.png`）はまだ無いので、おとなモードでは名前＋シルエットの仮表示。

| No. | ID | 名前 | 役 | 予備（第13弾シール絵） | キッズ（ジュニア画像） | おとな |
|---|---|---|---|---|---|---|
| 1 | `gochigod` | ごちゴッド | ピンゾロ（1・1・1） | `gochigod_kids.png` | `junior/junior_01_gochigod.webp` | `adult/adult_01_gochigod.webp` |
| 2 | `niyaniyadon` | ニヤニヤドン | ゾロ目（2・2・2） | `niyaniyadon_kids.png` | `junior/junior_02_nyanyadon.webp` | `adult/adult_02_niyanyadon.jpg` |
| 3 | `sansanbird` | サンサンバード | ゾロ目（3・3・3） | `sansanbird_kids.png` | `junior/junior_03_sansanbird.webp` | `adult/adult_03_sansanbird.jpg` |
| 4 | `danmarin` | ダンマリン | ゾロ目（4・4・4） | `danmarin_kids.png` | `junior/junior_04_danmarin.webp` | `adult/adult_04_danmarin.webp` |
| 5 | `bokogo` | ボーコーゴー | ゾロ目（5・5・5） | `bokogo_kids.png` | `junior/junior_05_bokogo.webp` | `adult/adult_05_bokogo.webp` |
| 6 | `rokurock` | ロクロック | ゾロ目（6・6・6） | `rokurock_kids.png` | `junior/junior_06_rokurock.webp` | `adult/adult_06_rokurock.webp` |
| 7 | `jimander` | ジマンダー | シゴロ（4・5・6） | `jimander_kids.png` | `junior/junior_07_jimander.webp` | `adult/adult_07_jimanda.webp` |
| 8 | `nanpanda` | なんパンダ | 目あり（目1） | `nanpanda_kids.png` | `junior/junior_08_nanpanda.webp` | `adult/adult_08_nanpanda.webp` |
| 9 | `dajarex` | ダジャレックス | 目あり（目2） | `dajarex_kids.png` | `junior/junior_09_dajarex.webp` | `adult/adult_09_dajarex.webp` |
| 10 | `mitsumetiger` | ミツメタイガー | 目あり（目3） | `mitsumetiger_kids.png` | `junior/junior_10_mitsumetiger.webp` | `adult/adult_10_mitsumetiger.webp` |
| 11 | `yoishoman` | ヨイショマン | 目あり（目4） | `yoishoman_kids.png` | `junior/junior_11_yoishoman.webp` | `adult/adult_11_yoishoman.webp` |
| 12 | `gomasurine` | ゴマスリーヌ | 目あり（目5） | `gomasurine_kids.png` | `junior/junior_12_gomasurinu.webp` | `adult/adult_12_gomasurine.webp` |
| 13 | `betabeta` | ベタベター | 目あり（目6） | `betabeta_kids.png` | `junior/junior_13_betabeta.webp` | `adult/adult_13_betabeta.webp` |
| 14 | `suyasuyan` | スヤスーヤン | ヒフミ（1・2・3） | `suyasuyan_kids.png` | `junior/junior_14_suyasuyan.webp` | `adult/adult_14_suyasuyan.webp` |
| 15 | `karaoken` | カラオケン | 役なし | `karaoken_kids.png` | `junior/junior_15_karaoken.webp` | `adult/adult_15_karaoken.webp` |
| 16 | `timelizard` | タイムリザード | 役なし | `timelizard_kids.png` | `junior/junior_16_timelizard.webp` | `adult/adult_16_timelizard.webp` |
| 17 | `koedekka` | コエデッカ | 役なし | `koedekka_kids.png` | `junior/junior_17_koedekka.webp` | `adult/adult_17_koedekka.webp` |
| 18 | `muchaburin` | ムチャブリン | 役なし | `muchaburin_kids.png` | `junior/junior_18_muchaburin.webp` | `adult/adult_18_muchaburin.webp` |
| 19 | `kuraikurai` | クライクライ | 役なし | `kuraikurai_kids.png` | `junior/junior_19_kuraikurai.webp` | `adult/adult_19_kuraikurai.webp` |

IDは `rules.js` の `MONSTERS` の `id` が正です。
