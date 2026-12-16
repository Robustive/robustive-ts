# `usecaseFrom` の引き継ぎ — robustive-java への返事と、利用側の置き換え手順

作成: 2026-12-16。根拠は `docs/SPEC.md` D-18。対象は 1.3.0。先に 2.0.0 として公開したが、同じ日に取り消して 1.3.0 として出し直した（→ SPEC D-20）。2026-12-16 に、委譲の渡し方（`delegateProvider`）と返り値の型を改めた。

## 1. robustive-java への返事

`robustive-java/docs/handoff/to-robustive-ts-entry.md` を受けて検討し、**指示書の案より小さい形**で入れた。Java 版とは形が食い違う。

| | 指示書の案（Java 版） | robustive-ts 1.3.0 |
|---|---|---|
| 入れるもの | `find`（シナリオを引く）と `entry`（始める）、委譲の入口のメソッド | `Robustive#usecaseFrom` の1つだけ（委譲を作る関数を、任意の引数で受け取る） |
| ライブラリの役目 | 名前の照合と、委譲の入口の実行 | 名前の照合と、`Usecase` を作ること |
| 委譲 | 入口のメソッドを足す | 何も足さない |
| 見つからないとき | — | `undefined` を返す（throw しない） |
| 入れる版 | 型だけのシーン定義の版と、値のシーン定義の版の両方 | 値のシーン定義の版（1.3.0）だけ（照合の相手の `static scenes` が要る） |

小さくした理由: 利用側は今も `delegate.next` の最初の1歩で「外から始めてよいシーンか」と「本文の中身」を確かめていて、そこは困っていない。困っていたのは、文字列から `Usecase` を作るところ（Proxy へのキャスト3段と、`Object.prototype` の名前の抜け）だけだった。却下した案は SPEC D-18 に書いた。

Java 版をこちらに合わせるか、食い違ったままにするかは、robustive-java の側で決めること。

## 2. 利用側（prototype-boilerplate、Inspector）の置き換え手順

前提: 1.3.0 への移行（シーン定義を値で書き、`static readonly scenes` を持たせる → SPEC D-17）が済んでいること。

### 2.1 `Usecase` を作って流すところ

```ts
// 前
const selector = (R[domain] as unknown as Record<string, Record<string, unknown>>)[route.usecase]
const factory = selector[route.course] as Record<string, (values: Record<string, unknown>, id: string) => …>
const usecase = factory[route.scene](associatedValues, id)
const choreography = (options.choreographies[domain] as unknown as Record<string, () => never>)[route.usecase]()
usecase.set(new BackendScenarioDelegate(choreography, { entry: true, log: options.log }))
return usecase.interactedBy(actor)

// 後
const usecase = R.usecaseFrom(
  route.domain, route.usecase, route.course, route.scene, associatedValues, id,
  <D extends DomainKeys, U extends StringKeyof<Requirements[D]>>(domain: D, usecase: U) =>
    new BackendScenarioDelegate<D, U, Scenes<D, U>, Directive<D, U>>(
      options.choreographies[domain][usecase](),
      { entry: true, log: options.log }
    )
)
if (usecase === undefined) return notFound()   // 404
return usecase.interactedBy(actor)
```

委譲を作る関数は、**型引数を明示して書く**。`(domain, usecase) => new BackendScenarioDelegate(…)` と省くと、コンパイラが U を `string` と推論して通らない。

### 2.2 消せるもの

- `usecaseGuard` の `!(scene in Object.prototype)`。`usecaseFrom` は `hasOwnProperty` で引くので、`constructor` などは `undefined` になる。
- domain と usecase を choreography の表と突き合わせる処理のうち、「名前が宣言にあるか」を見るためだけのもの。choreography が無いユースケースを断る用があるなら、残す。

### 2.3 残すもの（ライブラリはやらない）

- **`DROPPED_KEYS` で本文から `directive` などを捨てる処理**。`usecaseFrom` は本文をそのまま最初のコンテキストへ写す。truthy な `directive` が残ると、`interactedBy` は1歩も進まずに成功で終わり、ハンドラが偽の `directive` を読むことになる。
- `BackendScenarioDelegate.next` の最初の1歩（`entryPending`、`endpoints` に名前があるか、`goals` を断る）。
- endpoint の関数の中の、本文の検査。

### 2.4 型

返り値は、全ユースケースの和（`AllUsecasesOverDomain<Requirements> | undefined`）。

- `interactedBy` は、和のまま呼べる。結果の `lastSceneContext.directive` は、要求定義で宣言した指示の和になるので、`directive?.case === "startSession"` で絞れば `directive.accountId` は `string` と分かる。
- そのため、ハンドラが手で書いている結果の型（`UsecaseOutcome` の `directive` の形）と、`typeof directive.accountId === "string"` のような検査は、要らなくなる。残しても型は通る（prototype-boilerplate のハンドラの写しで、今の `UsecaseOutcome` のまま通ることを確かめた）。
- 和の型の `set` には、1つのユースケース専用の委譲を渡せない。委譲は 2.1 のとおり、`usecaseFrom` の最後の引数で渡す。

経緯: この節は当初「手書きのキャストは要らなくなる」と書いたが、最初に公開した 2.0.0 の型（返り値が `Usecase<R, NOCARE, NOCARE>`）では成り立たず、利用側に `as` が2つ残った。1.3.0 で上の形に改めた（→ SPEC D-18 の型の経緯）。
