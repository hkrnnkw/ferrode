# Ferrode

電子音楽をその場で書いて鳴らすための、言語・エディタ・実行環境です。
Ferrode(フェロード)は、ferro(鉄)と electrode(電極)を合わせた造語です。鉄黒の画面の中で、鳴っている所だけが青く光ります。小さなパターンを重ねて曲にし、音色は自分の出した結果(`self`)から育てます。

画面は、太い罫線の枠にはめた磨りガラスです。奥に置いた巨大な題字が、にじんで透けます。ほぼ無彩色の鉄黒で書き、いま鳴っている所だけを青で刷ります。長く見ていても疲れないように、譜面の升は動かさず、コードを書く面は透かしていません。端末が暗い表示なら、暗い配色になります。右上のメニューから、明るい配色と暗い配色を選んで固定することもできます。説明文の言語(日本語・英語)も、同じメニューで切り替えます。ボタンの名前は、いつも英語かアイコンです。

```
tempo 124
scale a minor

kick: x... x... x... x... | bd
bass: <0 0 3 -2> | beat x.x.x.xx.x.x.x.x | oct -2 | acid | cut sine(200, 1800, 4)
  | duck kick 0.5 0.15
```

動かすだけなら、Node.js 22.18 以上のほかに入れるものはありません。TypeScript のまま動きます。画面は、Chrome や Edge など Chromium 系のブラウザで開いてください。Firefox と Safari は対象外で、動作を確かめていません。

```bash
node bin/ferrode.ts serve
```

```bash
node bin/ferrode.ts render examples/hello.ferrode --bars 8
```

## Claude と作る

claude.ai で開いているときは、上の段の磁石のボタン、トラックの横の星のボタン、Ctrl+K のどれかで、磁石の画面に移れます。中央の円がいまの音です。円を端の `Darker` や `Busier` へ引いて離すか、その言葉を押すと、Claude の案が 4 つ、周りに磁石として並びます。円を案へ引き寄せると、近づいた分だけ音が 1 つずつ入れ替わります。途中で止めた混ざり方も `toward` を使った文字になっていて、Keep を押すとその文字がコードに入ります。会話はしません。

案の位置には意味があります。右ほど明るく、上ほど音が多く、中央から遠いほど変化が多い案です。頼むときは、いまの曲の文字を Claude に送り、使った人自身の Claude の使用量を使います。手元で動かしているときは、このボタンは出ません。

- トラックの行の上で Ctrl+K … そのトラックの変奏
- `# 少し寂しい鐘` のような注釈の行の上で Ctrl+K … その内容に合う新しいパート

文法は [docs/LANGUAGE.md](docs/LANGUAGE.md) にあります。

## ファイルに分ける

音色・部品・エフェクトは別のファイルに置き、`import synths/lead` のように取り込めます。コードの左にファイルの一覧があります。ファイルはブラウザの中に保存され、曲例を開いてもそのまま残ります。メニューの Save files で一式を ZIP に保存し、Open files で戻せます。ブラウザのデータを消すと曲も消えるので、大事な曲は手元にも残してください。ZIP の中は `main.ferrode` とほかの `.ferrode` ファイルで、取り出せば `render` でも鳴らせます。二つのタブで別の内容を書いたときは、上書きせずに、どちらを残すかを尋ねます。手元のファイルから書き出すときも、同じ `import` が使えます。詳しくは [docs/LANGUAGE.md](docs/LANGUAGE.md) の「ファイルに分ける」にあります。

## TidalCycles から受け継いだもの、変えたもの

受け継いだのは、時間を有理数で持ち、パターンを純粋な関数として扱う考え方と、`[ ] < > * (3,8)` の書き方です。

| | TidalCycles | Ferrode |
|---|---|---|
| 書き方 | Haskell の中に文字列でパターンを書く | 全体が一つの言語。引数もパターンも同じ文法 |
| 音作り | SuperCollider で別に書く | 同じ言語の `synth` `fn` `fx`。標準音色もすべてこれで書いてある |
| 音の途中の変化 | 値は発音の瞬間に決まる | 音が鳴っている間も動き続ける |
| 書き損じ | 評価した式が失敗する | 誤った行だけ前の内容で鳴り続け、ほかの行は更新される |
| 曲の構成 | 関数を組み合わせて書く | `scene` と `song`。パターンと同じ記法で小節を並べる |
| 導入 | Haskell と SuperCollider が必要 | ブラウザだけ |

## mimium と SuperCollider から学んだこと

mimium-rs(4.2.0)のソースとテスト、SuperCollider の公式ヘルプの原稿(HelpSource)を読んで、`fn` `self` `fx` とバスを設計しました。mimium の公式サイトと論文は、作業環境から開けなかったため参照していません。

| | 元の設計 | Ferrode での扱い |
|---|---|---|
| `self` | mimium: 関数の直前の戻り値。初めは 0、呼び出し箇所ごとに別 | 同じ意味にした。mimium のテストの期待値で一致を確かめている |
| 輪の遅れ | SuperCollider: `LocalIn` / `LocalOut` は 1 ブロック遅れる | 輪の中だけ 1 サンプルずつ計算し、遅れを 1 サンプルにした。ほかはブロック単位のまま |
| `delay` の上限 | 両方とも、動かない値で先に決める | 同じ。超えたら上限で止める |
| `delay` の補間 | mimium の `delay` は整数のみ。SuperCollider は N / L / C を選ぶ | 常に直線補間 |
| 発散と直流 | SuperCollider: `Sanitize` `LeakDC` を自分で入れる | 発散は自動で止めて知らせる。直流は `dcblock` |
| 差し替え時の記憶 | mimium: 新旧の状態の木を比べて引き継ぐ | `fx` で引き継ぐ。木の差分は取らず、「何の中の何番目の部品か」という名前が同じものどうしで渡す。音色は、鳴っている音が古い定義のまま鳴り終わる |
| 左右の展開 | SuperCollider: 配列を渡すと部品がその数だけ増える(multichannel expansion) | `pair(左, 右)` で左右の 2 つに限って同じことをする |
| バスと計算の順番 | SuperCollider: 番号付きのバス。順番は自分で並べる | 名前付きのバス。送り元が先になるよう自動で並べ、輪は誤りとして知らせる |

## 開発

実装は TypeScript です。Node は型を外して `.ts` をそのまま動かし、`serve` も型を外してブラウザへ渡すので、書きながら試すときに組み立ては要りません。型は消すだけで済む書き方に限っています(`enum` などは使わない)。

```bash
npm install        # 型の検査と組み立てに使う 道具を入れる
npm run types      # 型の検査
npm run lint       # 型の検査では分からない誤り(await の付け忘れなど)を調べる
npm run format     # 書き方をそろえる
npm test           # 言語・音・画面の部品のテスト
npm run check:ui   # 画面の検査。初めに一度 npx playwright install chromium でブラウザを入れる
npm run build      # dist/ に .js の一式を作る。静的なサーバーに置くだけで動く
```

プルリクエストでは、全部が GitHub Actions で走ります。画面の検査は、`npm run check:ui -- -g 名前` で一部だけ走らせることもできます。

でたらめな入力で落ちないかは、ふだん毎回同じ入力で試します。`FUZZ=10 npm test` とすると、毎回違う入力を 10 倍の回数で試します。落ちたときは、短く縮めた入力が表示されます。

## しくみ

```
文字 ─ lang/parser ─ lang/compile ─→ Program(時間 → 音)
                                        │ 0.14 秒先まで問い合わせる
                                  runtime/transport ─→ dsp/engine ─→ 音
                                        │                 AudioWorklet または WAV
                                     app/chop(譜面での切り分けと、文字への書き戻し)
                                     app/score(未来の音も同じ関数で描ける)
```

- `src/core` … 有理数とパターンの演算。音のことは知らない
- `src/lang` … 言語。`compile` が全体の順番を持ち、`parser`(構文解析)、`resolve`(`fn` の展開)、`build`(並び)、`stages`(`|` の変換)、`route`(fx と送り)、`program`(鳴る音の問い合わせ)、`scales`、`prelude`(標準音色)に分かれる
- `src/lang/assist` … 書く人への手助け。`analyze`(下調べ)、`place`(カーソルの場所)、`describe`(説明)、`complete`(候補)、`lint`(効かない書き方)、`words`(言葉の辞書)
- `src/lang/modules` … ファイルごとの名前の範囲と `import`
- `src/dsp` … 音声エンジン。言語のことは知らない。ブラウザと Node で同じものが動く
- `app/ask` … Claude に頼む文面と、返ってきたテイクの検査。誤りのある案や鳴らない案は、ここで捨てる
- `app/files` `app/tree` … ファイルの移動・名前の変更・保存と、その一覧
- `app/magnet` … 磁石の画面。`pull`(案と円の位置と、そこから決まる音)、`errand`(Claude への一度の頼み)、`ear`(案を裏で鳴らして測る)、`orbit`(置き場所の計算)、`dial`(音の形)、`sand`(砂鉄)を使う
- `app/say` `app/ja` … 説明文の日本語
- `src/runtime` … 進行、差し替え、音声出力、書き出し
- `app/app` … 画面の部品をつなぐ所。`flow`(書く・反映する・鳴らすの流れ)、`work`(書いている文字と反映した文字)、`glow`(鳴っている音を文字の上で光らせる)、`player`(演奏)、`diagnosis`(誤りの知らせ)、`message`(知らせの段)、`audition`(試聴)、`filing`(ファイルの操作)、`storage`(保存)、`alarm`(保存できないときの知らせ)、`menu`(メニューの中身)、`bundle`(ファイル一式の ZIP)、`export`(書き出し)、`pace`(長い計算を分けて進める)、`diff`(文字の違い)
- `app/editor` `app/score` `app/hints` … 入力欄、譜面、説明の札と候補
- `app/style` … 見た目。書体の読み込みは `fonts`(ファイルは `app/fonts`)、色は `color` だけで決める。`narrow` はほかを上書きするので後ろに置き、`glass` はその上に重ねる層なので最後に読む
- `checks` … 画面の検査(Playwright Test)。`kit` と `magnet` は共通の道具

演奏も WAV 書き出しも同じ Transport と Engine を通るので、聞こえたものがそのまま書き出されます。乱数も小節の位置から決まるため、何度書き出しても同じ音になります。

## 参考にしたものと権利の表示

- 言語の設計: [TidalCycles](https://tidalcycles.org)(GPL-3.0)、[SuperCollider](https://supercollider.github.io)(GPL-3.0)、[mimium](https://github.com/mimium-org/mimium-rs)(MPL-2.0)
- フィルター: Andrew Simper(Cytomic)が公開した、台形積分の状態変数フィルターの式
- `super` の音程のずれ: Adam Szabo "How to Emulate the Super Saw" の測定値を丸めたもの
- 乱数: 混ぜ合わせの定数は Chris Wellons の [hash-prospector](https://github.com/skeeto/hash-prospector)(Unlicense)、雑音は George Marsaglia の xorshift
- 書体: [Archivo](https://github.com/Omnibus-Type/Archivo)、Noto Sans JP、[M PLUS 1 Code](https://github.com/coz-m/MPLUS_FONTS)。どれも SIL Open Font License 1.1 で、Google Fonts が配っている形のまま `app/fonts` に入れてある。著作権とライセンスの文は、それぞれのフォルダの `OFL.txt` にある。題字は Archivo の輪郭

TB-303 と TR-808 は Roland の製品です。名前は音の傾向を伝えるために使っていて、Ferrode は Roland とは関係がありません。

## まだないもの

バスの輪(送り合い)、`self` に左右より多くの値を持たせること、条件分岐、サンプル(録音素材)の再生、MIDI と OSC の入出力、複数人での同時演奏。
