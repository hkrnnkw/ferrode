# Ferrode

電子音楽をその場で書いて鳴らすための、言語・エディタ・実行環境です。
Ferrode(フェロード)は、ferro(鉄)と electrode(電極)を合わせた造語です。鉄黒の画面の中で、鳴っている所だけが青く光ります。小さなパターンを重ねて曲にし、音色は自分の出した結果(`self`)から育てます。

![譜面の下にコードがある Ferrode の画面。鳴っている音が青く光っている](docs/screen.jpg)

```
tempo 124
scale a minor

kick: x... x... x... x... | bd
bass: <0 0 3 -2> | rhythm x.x.x.xx.x.x.x.x | oct -2 | acid | cut sine(200, 1800, 4)
  | duck kick 0.5 0.15
```

文法は [docs/LANGUAGE.md](docs/LANGUAGE.md) にあります。

## 動かす

動かすだけなら、Node.js 22.18 以上のほかに入れるものはありません。TypeScript のまま動きます。画面は、Chrome や Edge など Chromium 系のブラウザで開いてください。Firefox と Safari は対象外で、動作を確かめていません。

エディタを開く(起動したら、ブラウザで http://localhost:4321 を開きます)

```bash
node bin/ferrode.ts serve
```

WAV に書き出す

```bash
node bin/ferrode.ts render examples/hello.ferrode --bars 8
```

誤りと、効き目のない書き方を調べる

```bash
node bin/ferrode.ts check examples/hello.ferrode
```

配色(明・暗)と説明文の言語(日本語・英語)は、右上のメニューで切り替えます。

譜面とコードの境の線を上下に引くと、それぞれの高さが変わります。線をダブルクリックすると、半分ずつに戻ります。

## 曲の保存

曲はブラウザの中に保存され、曲例を開いてもそのまま残ります。**ブラウザのデータを消すと曲も消える**ので、大事な曲は手元にも残してください。メニューの Save files で一式を ZIP に保存し、Open files で戻せます。ZIP の中は `main.ferrode` とほかの `.ferrode` ファイルで、取り出せば `render` でも鳴らせます。二つのタブで別の内容を書いたときは、上書きせずに、どちらを残すかを尋ねます。

音色・部品・エフェクトは、別のファイルに分けて `import` で取り込めます。[docs/LANGUAGE.md](docs/LANGUAGE.md) の「ファイルに分ける」を見てください。

## 磁石で音を動かす

トラックの横の磁石のボタンを押すと、画面の上半分が譜面から、そのトラックの磁石に替わります。下のコードはそのまま見えていて、書き続けられます。譜面へは、磁石の左上のボタンか Esc で戻ります。

中央の円がいまの音です。円を `Darker` や `Busier` などの端へ引くか、その言葉を押すと、その場で音が変わります。Keep を押すと、変えた分が `density` や `tilt` を使った文字としてコードに入ります。押す前から、変わる行は、コードのその文のすぐ下に青く出ます。Keep はその行の右端にあります。ここまでは、AI につながなくても使えます。

## AI と作る

公開したページでは、何も設定しなくても AI に案を頼めます。Cloudflare Workers AI の無料枠を、訪れた人みんなで分け合う形です。

- 頼めるのは 1 人 1 日 10 回ほどまでです。回数は接続元のアドレスで数えるので、同じ回線の人とは合わせて数えます。全員分の枠を先に使い切ることもあります。どちらも日本時間の朝 9 時に戻ります
- 頼むと、いまの曲と、取り込んでいるファイルの文字を Cloudflare に送ります。合わせて 24,000 字を超える曲では頼めません
- 手元の `serve` で開いたときは使えません

自分の API キーをつなぐと、そちらだけを使い、この上限はかかりません。Disconnect を押すか、ページを読み込み直してキーが消えると、無料の AI に戻ります。途中でキーが通らなくなっただけでは戻りません。

つなぐには、メニューの AI で、提供元(Anthropic、OpenAI、Google、OpenRouter)とキーとモデルを入れて、Connect を押します。モデルは、提供元とキーが分かれば候補が出ます(キーの要る Other のサーバーでは、つないだ後に出ます)。名前を知っていれば、候補を待たずに書けます。短い頼みを一つ送って、本当に答えが返ると確かめてから、使えるようになります。Other を選ぶと、OpenAI と同じ形式で話せるほかのサーバーにもつなげます。キーの要らないサーバーなら、キーは空のままで構いません。公開したページから手元のサーバーにつなぐには、許可が二つ要ります。ブラウザが手元への接続の許可を求めたら許し、サーバーの側でもそのページのアドレスを許してください(Ollama なら `OLLAMA_ORIGINS`)。どちらも避けたければ、手元で `serve` を使って開いてください。

- キーは、ページの中で覚えるだけで、ブラウザには保存しません。タブを閉じるか読み込み直すと消えます。共用のパソコンでは、使い終わったらタブを閉じるか、Disconnect で消してください。提供元の側で、使える金額に上限を付けておくと安心です
- キーの頭の文字から、選んだ提供元のものではないと分かれば、送らずに知らせます。Other のサーバーには、Connect を押すまでキーを送りません
- 頼むときは、いまの曲と、取り込んでいるファイルの文字を、選んだ提供元に送ります。料金は、そのキーの持ち主にかかります

新しいトラックは、譜面のまま足せます。AI に頼めるときに左下に出る Track を押し、役割を選ぶと、譜面の下に案が 4 つまで並びます。案を押すと曲に混ざって鳴り、譜面には青い行で、コードには入る予定の文で出ます。別の案を押せば入れ替わり、同じ案をもう一度押すと元の曲に戻ります。Keep を押すとコードに入ります。その前に、コードに出ている入る予定の文を押して、その場で書き直すこともできます。言葉の候補と説明も、コードと同じように出ます。打つ手が止まると音に反映され、曲のコードは Keep するまで変わりません。曲にあるトラックを磁石で変えているときの文も、同じように書き直せます。Retake を押すと、同じ役割のまま AI が考え直し、別の案を出します。右端の磁石のボタンを押すと、選んだ案が磁石の中央に移り、端の言葉の方向へ引いて変えたり、残りの案と混ぜたりしてから Keep できます。

いまあるトラックの変奏は、磁石で頼みます。円を引いた所で Takes を押すと、その方向の AI の案が 4 つ、周りに磁石として並びます。右ほど明るく、上ほど音が多く、中央から遠いほど変化が多い案です。円を案へ引き寄せると、近づいた分だけ音が 1 つずつ入れ替わり、Keep を押すと、そのときの混ざり方が `toward` を使った文字としてコードに入ります。

Ctrl+I(Mac では ⌘+I)では、カーソルのある行から頼めます。

- トラックの行の上で Ctrl+I … そのトラックの変奏
- `# 少し寂しい鐘` のような注釈の行の上で Ctrl+I … その内容に合う新しいトラック

## 開発

実装は TypeScript です。Node は型を外して `.ts` をそのまま動かし、`serve` も型を外してブラウザへ渡すので、書きながら試すときに組み立ては要りません。型は消すだけで済む書き方に限っています(`enum` などは使わない)。

```bash
pnpm install    # 型の検査と組み立てに使う道具を入れる
pnpm types      # 型の検査
pnpm lint       # 型の検査では分からない誤り(await の付け忘れなど)を調べる
pnpm format     # 書き方をそろえる
pnpm test       # 言語・音・画面の部品のテスト
pnpm check:ui   # 画面の検査。初めに一度 pnpm exec playwright install chromium でブラウザを入れる
pnpm build      # dist/ に .js の一式を作る。静的なサーバーに置くだけで動く
```

プルリクエストでは、全部が GitHub Actions で走ります。画面の検査は、`pnpm check:ui -g 名前` で一部だけ走らせることもできます。

でたらめな入力で落ちないかは、ふだん毎回同じ入力で試します。`FUZZ=10 pnpm test` とすると、毎回違う入力を 10 倍の回数で試します。落ちたときは、短く縮めた入力が表示されます。

### 公開

検査がすべて通ると、GitHub Actions が Cloudflare Pages に公開します。環境ごとにアドレスが違うので、ブラウザに保存した曲は混ざりません。

| 環境 | 公開するもの | アドレス |
|---|---|---|
| prod | GitHub のリリース | https://ferrode.pages.dev |
| stg | `main` ブランチ | https://stg.ferrode.pages.dev |
| preview | `preview` のラベルを付けたプルリクエスト | `https://<番号>.ferrode.pages.dev` |

本番に出すときは、GitHub の Releases で、`main` に新しいタグ(`v0.1.0` など)を付けてリリースを作ります。版の番号はこのタグだけで決まり、メニューのいちばん下に出ます(stg と preview ではコミット)。検査が通ると公開されます。下書きと pre-release、stg に公開されていないコミットは、本番には出ません。stg と preview は、Cloudflare Access で許した人だけが、ログインして開けます。許す人は、Cloudflare の画面で決めます。ラベルは後から付けても構いません。検査が通ると、Checks の一覧に `preview` が出て、公開の様子とページへのリンクが見えます。初めて公開したときは、アドレスをプルリクエストにコメントします。付いている間は、push するたびに新しくなります。外すと更新が止まりますが、出したものは消えません。フォークと Dependabot のプルリクエストには、preview は出ません。

公開には、次の二つが要ります。

- 変数 `CLOUDFLARE_ACCOUNT_ID`。リポジトリの Actions の設定に置きます。なければ、検査だけが走ります。
- 秘密の値 `CLOUDFLARE_API_TOKEN`(Cloudflare Pages の編集だけを許したもの)。リポジトリ全体ではなく、GitHub の Environments の `prod` `stg` `preview` のそれぞれに置きます。リポジトリ全体に置くと、どのブランチのワークフローからも読めてしまいます。`stg` は `main` だけが使えるようにし、`prod` と `preview` には承認する人(Required reviewers)を付けます。

無料の AI を貸すには、Cloudflare の画面で、Pages のプロジェクト `ferrode` の Settings → Bindings に、次の二つを足します。Production と Preview は別々の設定なので、両方に足します。Cloudflare では、stg と preview はどちらも Preview の扱いです。効くのは、次に公開したときからです。どちらかがなければ貸さず、自分のキーをつなぐ使い方だけになります。stg と preview で頼んだ分も、本番と同じ全員分の枠から減ります。

| 種類 | 名前 | つなぐもの |
|---|---|---|
| Workers AI | `AI` | (選ぶものはない) |
| KV namespace | `TALLY` | 先に作っておく、空の KV。1 人ずつの回数を 2 日間だけ控える。Production と Preview で分けると、試した回数が本番の回数に入らない |

全員分の枠(1 日 10,000 Neurons)は、Workers の **Free プラン**が止めます。Paid プランに変えると、超えた分が課金されます。止める仕組みはこちらにはないので、変える前に `AI` を外すか、全体の上限を足してください。1 人分の回数や曲の長さの上限は `edge/worker.ts` にあります。

#### 開発者の回数の上限を外す

Cloudflare Access でログインした人は、1 人 1 日の回数を数えません。全員分の枠と、曲の長さの上限はそのままです。本番では `/api/dev` だけを Access で守り、ページはだれでも開けるままにします。

1. 本番の `/api/dev` を守るアプリケーションを作ります。`pages.dev` は新しく作る画面では選べないので、いま stg と preview を守っているものを本番用に書き換え、stg と preview の分を作り直します([Cloudflare の手順](https://developers.cloudflare.com/pages/platform/known-issues/#enable-access-on-your-pagesdev-domain))
   1. Pages のプロジェクトの Settings → Enable access policy の Manage から、アプリケーションの設定を開きます。許している人を控えておきます
   2. Public hostname の Subdomain から `*` を消し、Path に `api/dev` を入れ、名前も変えて、**一度に**保存します。Path が空のまま保存すると、本番のページ全体にログインが要るようになります。許す人は開発者だけにします。Cookie の設定の Cookie Path Attribute は、切のままにします。入れると、ログインの印がほかのパスに届きません
   3. すぐに Pages の Settings に戻り、Enable access policy をもう一度押します。押すまでの間、stg と preview はだれでも開けます。できたアプリケーションの許す人を、控えたとおりに直します
   4. ログインしていないブラウザで、本番のページが開き、stg ではログインを求められることを確かめます
2. Pages のプロジェクトの Settings → Variables and Secrets に、次の二つを足します。Bindings と同じく、Production と Preview は別々で、効くのは次に公開したときからです

| 名前 | 値 |
|---|---|
| `ACCESS_TEAM` | `https://<チーム>.cloudflareaccess.com` |
| `ACCESS_AUD` | アプリケーションの Application Audience (AUD) Tag。Production には本番用に書き換えたもの、Preview には作り直したもの |

本番では https://ferrode.pages.dev/api/dev を開いてログインすると、アプリに移り、ログインの期限まで上限がかかりません。期限が切れたら、もう一度開きます。403 が出たら、Access の鍵を一時的に取れなかっただけのこともあるので、少し待って開き直します。続くなら、上の設定のどこかが合っていません。stg と preview では、ページを開くときのログインがそのまま効きます。

Cloudflare の側でリポジトリをつなぐ Git 連携は使いません。検査も組み立てもしないまま公開され、ここで出したものが上書きされます。

## しくみ

```
文字 ─ lang/parser ─ lang/compile ─→ Program(時間 → 音)
                                        │ 少し先まで問い合わせる
                                  runtime/transport ─→ dsp/engine ─→ 音
                                        │                 AudioWorklet または WAV
                                     app/chop(譜面での切り分けと、文字への書き戻し)
                                     app/score(未来の音も同じ関数で描ける)
```

- `src/core` … 有理数とパターンの演算。音のことは知らない
- `src/lang` … 言語。`compile` が全体の順番を持つ。標準の音色は `prelude`、エディタの手助けの入口は `assist`
- `src/dsp` … 音声エンジン。言語のことは知らない。ブラウザと Node で同じものが動く
- `src/runtime` … 進行、差し替え、音声出力、書き出し
- `app` … 画面。`app` が部品をつなぎ、`flow` が「書く・反映する・鳴らす」の流れを持つ。見た目は `app/style`
- `edge` … 公開先の Cloudflare Pages で動く口。無料の AI を貸す
- `checks` … 画面の検査(Playwright Test)

ファイルごとの役割は、それぞれの先頭のコメントにあります。

演奏も WAV 書き出しも同じ Transport と Engine を通るので、聞こえたものがそのまま書き出されます。乱数も小節の位置から決まるため、何度書き出しても同じ音になります。

## 参考にしたものと権利の表示

Ferrode は [MIT License](LICENSE) で公開しています。

時間を有理数で持ち、パターンを純粋な関数として扱う考え方と、`[ ] < > * (3,8)` の書き方は、TidalCycles から受け継ぎました。mimium と SuperCollider から学んだことは [docs/DESIGN.md](docs/DESIGN.md) にあります。

- 言語の設計: [TidalCycles](https://tidalcycles.org)(GPL-3.0)、[SuperCollider](https://supercollider.github.io)(GPL-3.0)、[mimium](https://github.com/mimium-org/mimium-rs)(MPL-2.0)
- フィルター: Andrew Simper(Cytomic)が公開した、台形積分の状態変数フィルターの式
- `supersaw` の音程のずれ: Adam Szabo "How to Emulate the Super Saw" の測定値を丸めたもの
- 乱数: 混ぜ合わせの定数は Chris Wellons の [hash-prospector](https://github.com/skeeto/hash-prospector)(Unlicense)、雑音は George Marsaglia の xorshift
- 書体: [Archivo](https://github.com/Omnibus-Type/Archivo)、Noto Sans JP、[M PLUS 1 Code](https://github.com/coz-m/MPLUS_FONTS)。どれも SIL Open Font License 1.1 で、Google Fonts が配っている形のまま `app/fonts` に入れてある。著作権とライセンスの文は、それぞれのフォルダの `OFL.txt` にある。題字は Archivo の輪郭

TB-303 と TR-808 は Roland の製品です。名前は音の傾向を伝えるために使っていて、Ferrode は Roland とは関係がありません。

## まだないもの

バスの輪(送り合い)、`self` に左右より多くの値を持たせること、条件分岐、サンプル(録音素材)の再生、MIDI と OSC の入出力、複数人での同時演奏。
