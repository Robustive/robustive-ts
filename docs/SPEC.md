# SPEC — robustive-ts

最終更新: 2026-12-16（D-18 改訂、D-20 追加）

このファイルは仕様の Single Source of Truth。実装がここと食い違ったら、どちらが正しいかを決めてから直す。黙って実装に合わせない。

本 SPEC は既存実装（`src/`）とコミット履歴から起こしたもの。当時の意思決定の記録が残っていない項目は「TBD」と明示してある。推測で埋めないこと。

## 1. 目的

### 1.1 解決する課題

ロバストネス図で描いたユースケースシナリオは、実装に落とす段階で「どのシーンからどのシーンへ遷移しうるか」の情報を失う。robustive-ts は (1) シナリオを TypeScript の型として表現し、(2) その型どおりにシーンを再帰実行するランタイムを与えることで、設計図とコードの乖離をコンパイル時に検出可能にする。

### 1.2 対象ユーザー

ユースケース駆動でアプリケーションを設計する TypeScript 開発者。UI フレームワーク非依存で、ブラウザ・Node いずれからも使える。

### 1.3 やらないこと

- UI レイヤの提供。シナリオの実行結果（`InteractResult`）をどう画面に反映するかは利用側の責務。
- HTTP フレームワークとの統合。かつて `packages/express` が担っていたが削除済みで、復活させない（→ D-4, D-8）。
- `Context` の値の形のランタイムバリデーション。実行時に検証するのはシーン名の存在だけ（→ D-17）で、associated values の形は型でしか守らない。
- DI コンテナ、状態管理ストア。`Scenario` の依存注入は利用側が `delegate` で行う。

## 2. 要件

### 2.1 機能要件

| ID | 要件 | 優先度 |
|---|---|---|
| R-1 | シナリオを `Scenes`（`basics` / `alternatives` / `goals` の3コース）として宣言できる。宣言は `const` オブジェクトで書き、型は `typeof` で導く（→ D-17） | 必須 |
| R-11 | 宣言に無いシーン名でのアクセスを実行時に検出し、throw する（→ D-17） | 必須 |
| R-12 | 文字列の domain / usecase / course / scene と、形の分からない associated values から `Usecase` を作れる（`Robustive#usecaseFrom`）。名前が宣言に無ければ `undefined` を返す。ユースケースごとの型を持つ委譲を、キャストなしで設定できる（`delegateProvider`）（→ D-18） | 必須 |
| R-13 | `keys` / `typeGuards` / `usecaseFrom` という名前のドメインを、型と実行時（`ReservedDomainName`）の両方で拒否する（→ D-18） | 必須 |
| R-14 | 委譲を包んで処理を足すための土台のクラス `ScenarioDelegateWrapper` を提供する。上書きしていないメソッドは中の委譲へそのまま回し、中の委譲にメソッドが無いときは `Scenario` と同じ動きをする（→ D-21） | 任意 |
| R-15 | Scenario class の `static authorizations` に、actor の kind ごとに、usecase を始められる scene（entry）を宣言する。宣言は必須。ライブラリは、開始の scene を列挙していない kind の actor を拒否する（→ D-22） | 必須 |
| R-16 | `usecaseFrom` は、entry として宣言された（どれかの kind が列挙している）scene だけを作る（→ D-22） | 必須 |
| R-17 | delegate の `authorize` に、始めようとした course と scene を渡す（→ D-23） | 必須 |
| R-18 | 権限で拒否された実行を、delegate の `unauthorized` が返す goal で終えられる（→ D-24） | 任意 |
| R-19 | `interactedBy` の `recursiveWrapper` が `recursive` をちょうど 1 回呼ばなければ、reject する（→ D-26） | 必須 |
| R-20 | 実行して終わった `Usecase` に、もう一度 `interactedBy` を呼んだら、reject する（→ D-27） | 必須 |
| R-2 | シーン名から `Context`（Discriminated Union）を生成し、`switch (to.scene)` で網羅性検査が効く | 必須 |
| R-3 | `interactedBy` がゴールに到達するまでシーンを再帰実行し、経路全体を `performedScenario` として返す | 必須 |
| R-4 | `progress` で1シーンずつ手動で進められる | 必須 |
| R-5 | actor の kind と `static authorizations`、および delegate の `authorize` でユースケース実行を拒否できる（`ActorNotAuthorizedToInteractIn`。→ D-22, D-23） | 必須 |
| R-6 | ドメイン × ユースケースの要求定義（`DomainRequirements`）から、シナリオ生成用の型付きセレクタ `Robustive` を構築できる | 必須 |
| R-7 | `Robustive#typeGuards` がドメイン/ユースケースごとの型ガードを自動生成する | 必須 |
| R-8 | `SwiftEnum` が associated values 付き列挙をユーティリティ関数つきで提供する | 必須 |
| R-9 | `directive` により、ゴール未到達でも再帰を中断できる | 任意 |
| R-10 | `interactedBy` の再帰全体を利用側のラッパ（トランザクション等）で包める | 任意 |

### 2.2 非機能要件

- 対応環境: ESM（`dist/robustive.es.js`）と UMD（`dist/robustive.umd.js`）の両方を配布。型定義は `types/index.d.ts`。
- ビルドターゲット: `esnext` / `module: esnext` / `strict: true`。
- ランタイム依存: なし。`crypto.getRandomValues` のみ前提（ID 生成）。
- 配布: npm レジストリ（`@robustive/robustive-ts`）。認証なしで install できる（→ D-6）。

## 3. 設計

### 3.1 全体像

```
DomainRequirements（利用側が宣言）
  └─ Robustive            … ドメイン名で引くルート。keys / typeGuards を持つ
       └─ UsecaseSelector … ユースケース名で引く
            └─ CourseSelector … basics / alternatives / goals
                 └─ ScenarioFactory … シーン名で引くと Usecase インスタンスを生成
                      └─ UsecaseImple … progress / interactedBy を持つ実行主体
                           └─ Scenario … 利用側が delegate で next を与える遷移定義
```

`Robustive` から `ScenarioFactory` までは全て `Proxy` で、存在しないプロパティアクセスをドメイン名・ユースケース名・シーン名として解釈する。実体の型は `as new <...>() => 型` のキャストが与えている（→ D-1）。

### 3.2 データモデル

- `Scenes` = `{ basics, alternatives, goals }`、各コースは `Record<シーン名, オブジェクト>`。値が `Empty` のシーンは associated values なし。
- シーン定義は値として書く（→ D-17）。`withValues<T>()` が associated values の型 `T` を運び、`empty` が `Empty` を表す。実行時の値はどちらも `{}` で、キー名だけが実体として残る。`satisfies Scenes` で形を縛り、`type XScenes = typeof XScenes` で型を導く。
- `Scenario` のサブクラスは `static readonly scenes` にその値を持つ。`DomainRequirements` がコンストラクタ型としてこれを要求し、`Robustive` の引数型は `static scenes` の型と `Scenario<Z>` の `Z` が一致することまで検査する（`ConsistentRequirements`）。
- Proxy 系ファクトリ（`ScenarioFactory` / `ContextFactory` / `SceneFactory`）は、アクセスされたシーン名が `scenes[course]` のキーに無ければ `UnknownScene` を throw する。`ScenarioFactory` はコンストラクタの static から、`Scenario` 内の2つは `new.target` から値を得る。
- `Context<Z, Directive>` = `Scenes` を平坦化して作る Discriminated Union。判別子は `scene`、コース情報は `course`。`Flatten` / `PreFlatten` が `"course.scene"` のキーに展開して重複シーン名を区別する。`alternatives` が `Empty` のときはキーごと落ちる。
- `Scenario` のサブクラスは `static readonly authorizations` も持つ（→ D-22）。形は `{ [kind]: { basics?: scene 名[], alternatives?: scene 名[] } }`。`ConsistentRequirements` が、宣言が有ることと、scene 名が `scenes` に有ることを検査する。
- `IActor<User, Kind>` は `readonly kind` を持つ（→ D-22）。
- `InteractResult` = `success` / `failure` の判別付きユニオン。所要時間、経路、最終シーン（失敗時は失敗シーン）を持つ。`unauthorized` hook の goal で終えた実行は、`success` に `unauthorized: true` が付く（→ D-24）。
- `UsecaseImple` は `Object.freeze` されるため、現在コンテキストはインスタンス外の `WeakMap`（`currentContextStore`）に保持する。

### 3.3 インターフェース

公開エントリは `src/index.ts` のみ。ここに export されていないものは private API とみなし、破壊的変更を許す。

`IScenarioDelegate` の4メソッド:

| メソッド | 実装義務 | 役割 |
|---|---|---|
| `next` | 必須 | 現シーンから次シーンへの分岐。未実装なら `Scenario#next` が reject する |
| `authorize(actor, domain, usecase, course, scene)` | 任意 | アクターの実行可否。`static authorizations` による検査（→ D-22）と AND を取る。未実装なら、追加の検査をしない（`true`）。`course` と `scene` は、これから実行する scene（→ D-23） |
| `unauthorized(actor, course, scene, scenario)` | 任意 | 権限で拒否されたときの行き先（goal）を作る。未実装か `undefined` を返したら、`ActorNotAuthorizedToInteractIn` で reject する（→ D-24） |
| `complete` | 任意 | 正常・異常いずれの終了時にも呼ばれる後処理。権限で reject したときは呼ばれない。`unauthorized` の goal で終えたときは呼ばれる |

委譲を外から包んで処理を足すときは、`ScenarioDelegateWrapper` を継いで、足したいメソッドだけ上書きする。4メソッドとも、中の委譲にあればそのまま回し、無ければ上の表の「未実装なら」と同じ動きをする（→ D-21）。

`Robustive` のインスタンスが持つ、ドメイン名以外のプロパティ:

| プロパティ | 役割 |
|---|---|
| `keys` | ドメイン名の一覧 |
| `typeGuards` | ドメイン/ユースケースごとの型ガード（→ R-7） |
| `usecaseFrom(domain, usecase, course, scene, associatedValues?, id?, delegateProvider?)` | 文字列の名前から `Usecase` を作る。名前が宣言に無いか、scene が entry でなければ `undefined`（→ D-18, D-22） |

## 4. 決定記録

**ここがこのファイルで最も価値のある節。** 採用した案だけでなく、却下した案とその理由を残す。

### D-1: 公開 API を Proxy + 型キャストで構築する

- 決定: `Robustive` 系のセレクタとファクトリは `new Proxy` で任意のプロパティを受け、型は `as new <...>() => 型` のキャストで別途与える。
- 理由: シーン名は利用側が任意の文字列で定義するため、実行時にプロパティを列挙・生成できない。Proxy なら宣言した型と同じキーでアクセスでき、型定義側で補完と網羅性検査を効かせられる。
- 却下した案: ビルド時のコード生成（利用側にジェネレータ実行を強いる）、プレーンなメソッド + 文字列引数（補完も網羅性検査も効かない）。
- 代償: 型注釈とクラス実装が二重管理になる。両方を対で直すこと（CLAUDE.md に明記済み）。
- 覆す条件: TypeScript が Proxy のキー型を実装から推論できるようになったとき。
- 追記（2026-09-25）: D-17 でシーン名が実行時に列挙できるようになったため、「実行時にプロパティを列挙・生成できない」という前提は崩れた。Proxy を plain object に置き換える案は TASK-TREE T-12 として積んである。着手するまでは Proxy 構造を維持する。

### D-2: コースを basics / alternatives / goals の3つに固定する

- 決定: `courses` 配列は const で3値。利用側は増やせない。
- 理由: ロバストネス図のシナリオ記述に対応する最小集合。基本コース・代替コース・境界（ゴール）の3分類でロバストネス図の記法を尽くせる。`interactedBy` の終了条件を `course === "goals"` の1行で書けるのもこの固定に依存している。
- 却下した案: コース名を利用側の型引数にする — 終了条件を利用側に委ねることになり、シナリオが必ず終わる保証が消える。
- 覆す条件: TBD（3分類で表現できないシナリオ要求が出たとき）。

### D-3: ビルド生成物（dist/ types/）は追跡しない

- 日付: 2026-09-20（それ以前はコミットしていた）
- 決定: `dist/` と `types/` を `.gitignore` に入れ、git 管理から外す。配布物は publish の直前に生成する。
- 理由: npm 公開へ移行した（→ D-6）ことで、git 上の生成物を参照する経路が無くなった。併せて、レビューで無視すべき差分が毎コミット入る状態と、ソースと生成物の整合が人力の規律だけに依存する状態も解消する。
- 実測（2026-09-20 時点）: 78コミット中53件が生成物を含んでいたが、生成物のみのコミットはゼロで規律自体は保たれていた。差分行数もソース変更と同程度、`.git` は 3.1MB。つまり切迫した実害があったわけではなく、npm 移行で参照経路が消えたことが決め手。
- 必須の随伴変更: Yarn 4 は `yarn install` でも `yarn pack` でも `prepare` を実行しない（実測で確認）。生成物を追跡しないなら、pack / publish の直前に必ずビルドさせる `prepack` が要る。これが無いと `dist` と `types` を欠いたパッケージを公開してしまう。`prepare` は npm 経由の git 依存インストールでは効くため残す。
- 却下した案: 現状維持 — タグや `github:` 依存での直接利用者を壊さない利点はあるが、README はその経路を案内しておらず、`prepack` / `prepare` があれば再生成される。
- 覆す条件: ビルド環境を用意できない利用者向けに tarball の直接利用を公式サポートする必要が出たとき。

### D-4: express アダプタを廃し、モノレポを core 単独に統合する

- 日付: 2026-05-17（コミット `0ba1a01`）
- 決定: `@robustive/robustive-ts-express` を削除し、Express 依存をリポジトリから外す。
- 理由: コアの責務（シナリオの型表現と実行）に HTTP レイヤは含まれない（→ 1.3）。
- 残課題: なし。作業ツリーに残っていた `packages/express/`（node_modules のみ、git 管理外）は 2026-09-20 に削除した（→ D-8）。

### D-8: 単一パッケージ構成に畳む

- 日付: 2026-09-20
- 決定: `packages/express` を削除したうえで `packages/core` をリポジトリルートへ昇格させ、Yarn workspaces をやめて単一パッケージ `@robustive/robustive-ts` にする。express アダプタは復活させない。
- 理由: 公開パッケージが core 単独になった以上、workspaces の間接コスト（`foreach` 越しのビルドと publish、二重の package.json、devDependency の重複、TypeScript のバージョン分裂）を払う理由が無い。
- 却下した案: モノレポ維持 — 追加パッケージの予定が無い以上、構成の余地を残す価値より日々の間接コストが上回る。
- 覆す条件: フレームワーク固有アダプタ等を再び別パッケージとして公開する必要が生じたとき。workspaces への復帰は `package.json` の `workspaces` フィールドと publish ワークフローを戻すだけで済む。

### D-9: TypeScript は 5 系を使う

- 日付: 2026-09-20（同日、4 系への一時固定から更新）
- 決定: TypeScript は `^5.9.3`（実解決 5.9.3）。
- 経緯: 単一パッケージ化（→ D-8）で `packages/core` の `^4.6.2` とルートの `^5.9.3` のどちらかに決める必要が生じた際、構成変更の差分とコンパイラ更新の差分が混ざるのを避けるため、いったん実際にビルドに使われていた 4 系に固定した。構成変更（D-3, D-6, D-8）が落ち着いたので、単独の変更として 5 系へ上げた。
- 検証: 4.9.5 の出力を退避してから 5.9.3 でビルドし直して比較した。`dist/`（vite が生成する JS）は完全一致。`types/` の `.d.ts` のみ差分が出たが、内容は型エイリアスの保持に関するものだけで、意味と公開 API の互換性は変わらない:
  - `C extends "basics" | "alternatives" | "goals"` → `C extends Courses`
  - `D extends Extract<keyof R, string>` → `D extends StringKeyof<R>`
  - `f?: ((swiftEnumCase: …) => U) | undefined` → `f?: (swiftEnumCase: …) => U`
- lint への影響: eslint 8 / @typescript-eslint 5 のままで警告なく通る。`parserOptions.project` を使っていないため、@typescript-eslint v5 が新しい TS に出す「サポート外バージョン」警告も出ない。flat config への移行は今回不要だった。

### D-5: SwiftEnum の Utils をクラスメソッドから関数へ変更する

- 日付: 2026-05-09（コミット `67edb70`）
- 決定: `SwiftEnum` のユーティリティは `(swiftEnumCase) => U` のファクトリ関数で与え、enum 値は明示的な self 引数として渡す。
- 理由: 生成されるケースは `Object.freeze` されるため、`this` 束縛に依存するクラスメソッドでは扱いにくい。関数なら値と振る舞いの結合が明示的になる。

### D-6: 公開はタグ駆動、公開先は npm レジストリ

- 日付: 2026-09-20（公開先の決定）。タグ駆動の仕組み自体はそれ以前から。
- 決定: `v*` タグの push で `publish.yml` が `yarn build` → `yarn npm publish` を実行する。Corepack で yarn 4.12.0 を固定する。公開先は npm レジストリで、パッケージ名は `@robustive/robustive-ts`（npm 上で `@robustive` スコープを取得して使う）。GitHub Packages への公開は廃止し、並行公開はしない。
- 理由:
  - npm を選ぶ理由: GitHub Packages は利用者側にも `.npmrc` と個人アクセストークンの設定を強いる。公開ライブラリの導入障壁として重い。
  - スコープ名を変えない理由: v1.1.5 まで `@robustive/robustive-ts` として公開済みで、名前を変えると利用者の import 文まで書き換えさせることになる。npm でスコープを取得すれば同じ名前で継続できる。
  - Corepack を明示的に叩く理由: `setup-node` のキャッシュ処理が Corepack 初期化前に Yarn へ触れて失敗した経緯があり（コミット `1f25188`）、`package-manager-cache: false` + 明示的な `corepack prepare` に倒した。
- 却下した案:
  - スコープ無しの `robustive-ts`（README が案内していた旧名）— 名前が変わると既存利用者に移行コストが生じる。
  - npm と GitHub Packages の並行公開 — 二重メンテになり、どちらが正なのかが利用者にも開発側にも曖昧になる。
- レジストリ指定: `.yarnrc.yml` で `npmRegistryServer` と `npmPublishRegistry` を `https://registry.npmjs.org` に明示する。Yarn 4 の既定は `registry.yarnpkg.com`（npm のミラー）で、指定しないと publish までそのミラー宛になる。
- 認証: Yarn 4 は npm の `.npmrc` を読まないため、`setup-node` の `registry-url` では認証できない。CI は `YARN_NPM_AUTH_TOKEN` 環境変数に `NPM_TOKEN` シークレットを渡す。リポジトリ内の `.yarnrc.yml` にトークンを書かない。
  - トークンは、publish で 2FA を求められないものにする（npm の granular access token なら、2FA の bypass を有効にする、という見立て。利用者がトークンを作り直して通ったが、どの設定が効いたかは確かめていない）。2FA を求められると、`yarn npm publish` は npm のログイン URL を出して入力を待ち、CI では `Yarn is terminating due to an unexpected empty event loop`（exit 42）で落ちる。build と pack は通ったあとなので、何も公開されない。トークンを直して、失敗した run を再実行すればよい（タグは打ち直さない）。1.5.0 の公開で起きた（2026-12-23）。
- 注意: publish はタグ push が引き金。バージョン更新とタグ付けは指示なく行わない。
- GitHub Packages 側の後始末: 2026-09-22 に旧パッケージ2件（`@robustive/robustive-ts` v1.0.0〜v1.1.5、`@robustive/robustive-ts-express` v1.1.0〜v1.1.4）を削除した。express の方は、当時のワークフローが `--no-private` で全 workspace を publish していたため一緒に公開されていたもの。
- **この決定はもう覆せない**: GitHub は削除したパッケージ名の再利用を許さないため、GitHub Packages へ戻す道は塞がっている。

### D-7: 再帰の終了条件は goals 到達または truthy な directive

- 決定: `interactedBy` の再帰は `lastScene.course === "goals" || lastScene.directive` で止まる。
- 理由: 通常の終了はゴール到達。`directive` は利用側が定義する中断シグナル（確認ダイアログ待ちなど、シナリオの外に制御を返したい場合）のための脱出口。
- 注意: `directive` は truthy 判定なので、`0` や空文字を directive 値に使うと中断されない。
- 当初の動機（2026-12-15、利用者の記憶から追記）: バックエンドでシナリオを実行している途中で、フロントエンドへレスポンスを返すために作った。シナリオの途中のシーン（ゴールではない）で `withDirective(次のシーン, ResponseDirective.responseWith({ statusCode }))` を返すと再帰が止まり、入口（HTTP ハンドラ）が `lastSceneContext.directive` を読んでレスポンスを組み立てる。つまり directive は「中断」であると同時に「止めたあと呼び出し側が何をすべきかの指示」を運ぶ。利用側では `SwiftEnum` で `responseWith` / `hasResponded` / `interrupted` のようなケースを定義して使っている。`SwiftEnum` のケースはオブジェクトなので常に truthy で、上の注意には当たらない。

### D-10: テストは Vitest で書く（ランタイムと型の両方）

- 日付: 2026-09-20
- 決定: ランタイムテストと型テストの双方を Vitest で書く。型テストは `expectTypeOf` を使い、`*.test-d.ts` に置いて `vitest --typecheck` で検査する。
- 理由: このライブラリの振る舞いは型と実行時の双方にまたがる。公開 API の実体は Proxy で、型注釈のほうが契約を担っている（→ D-1）ため、型が壊れていないことの検査はランタイムの検査と同格に要る。1つのランナーに揃えると、同じシナリオ定義を型テストとランタイムテストで共有できる。
- 随伴する更新: Vitest 5 は `vite ^6.4` 以上と `@types/node ^22` を要求するため、vite を 7 系へ上げる（→ D-11）。
- 却下した案: node:test + tsx + `tsc --noEmit` と自前の `Expect<Equal<A, B>>` — 追加依存は少ないが、型テストとランタイムテストが別系統に分かれ、vite 2.9（2022年リリース）の老朽化も残ったままになる。

### D-11: vite を 7 系へ更新する

- 日付: 2026-09-20
- 決定: `vite` を `^2.8.6` から `^7` へ、`@types/node` を `^20.11.26` から `^22` へ上げる。
- 理由: Vitest の前提（→ D-10）。加えて 2.9.18 は 2022 年のリリースで、いずれ追随が必要だった。
- 検証: 更新前後でビルドして比較した。出力ファイル名は同一、ビルド後の ES モジュールを実際に読み込んで得た export 9件が完全一致、UMD のグローバル名 `Robustive` も維持。バンドルのバイト列は変わるが公開 API は不変。`types/` は tsc の出力なので無影響。

### D-12: `delegate.authorize` は任意。未実装なら認可を課さない

- 日付: 2026-09-20
- 決定: delegate が `authorize` を実装していないとき、`Scenario#authorize` は `true` を返す。従来はここで throw していた。
- 経緯: 型でも README でも `authorize` は optional として提示してきたのに、`UsecaseImple` が `Scenario#authorize`（クラスのメソッドなので常に truthy）を無条件に呼ぶため、実装は必須を強いていた。しかも例外は `interactedBy` の中から同期的に飛び、Promise の reject にすらならなかった。T-1 のテストで判明。
- 理由: 認可を必要としないユースケースのほうが多く、「何も書かなければ誰でも実行できる」ほうが optional という型の見た目と一致する。
- 却下した案: 仕様として必須に固定し、型からも `?` を外す — v1.1.5 まで optional と案内してきたため、`authorize` を書いていない既存コードが軒並み壊れる。
- **利用者への影響**: これまで `authorize` 未実装のユースケースは実行時に例外で止まっていた。この変更後は止まらずに実行される。認可のつもりで例外に頼っていたコードがあれば認可漏れになるので、`authorize` を書いていないユースケースが意図どおりかを確認すること。挙動の変更にあたるため patch では出せない。npm への初回公開を 1.2.0（minor）としたのはこのため（→ D-15）。
- **1.5.0 での変更**: 「何も書かなければ誰でも実行できる」は成り立たなくなった。`static authorizations` が必須になり、kind が宣言に無い actor は拒否される（→ D-22）。delegate の `authorize` が任意であること、未実装なら追加の検査をしないことは変わらない。
- 検証: `test/usecase.test.ts` に、未実装なら通ること・`false` なら `ActorNotAuthorizedToInteractIn` で reject すること・`true` なら通ることの3つを置いた。

### D-13: eslint を flat config へ移行する

- 日付: 2026-09-20
- 決定: `.eslintrc.js` を廃して `eslint.config.js`（flat config）にする。eslint を 9 系、`typescript-eslint`（統合パッケージ）を 8 系へ更新し、旧 `@typescript-eslint/eslint-plugin` と `@typescript-eslint/parser` は落とす。
- 理由: eslintrc 形式は eslint 9 で非推奨、10 で削除予定。@typescript-eslint v5 は flat config を扱えないため、設定形式の移行と依存更新は分けられない。
- 併せて変更: グローバル定義を browser のみから browser + node の両方にする。このライブラリはブラウザ・Node 双方で動く前提（→ 1.2）で、テストと設定ファイルは Node で動くため、browser だけという旧 `env` は実態と合っていなかった。
- 却下した案:
  - eslint 8.57 のまま flat config を使う — 過渡的で、結局 9 へ上げる必要がある。
  - フォーマット系ルールの `@stylistic` への移設を同時にやる — 設定形式の移行と混ざると、検出の変化がどちらに由来するか切り分けられない。別の変更として実施した（→ D-14）。
- 設定ファイルは `eslint.config.mjs`。`.js` のままだと ESM 構文を Node が再パースして警告を出すが、`package.json` に `"type": "module"` を足す手は採れない（`vite.config.js` が `__dirname` を使う CJS のため壊れる）。
- 検証: 移行の前後で、意図的に違反を含むファイルに対して同一の8件（同じ行・同じルール）が検出されることを確認した。severity は変わり、`no-unused-vars` と `no-explicit-any` が warning から error になった（typescript-eslint v8 の recommended の既定）。既存コードに違反は無いのでそのまま受け入れた。
- 副作用: v8 の `no-unused-vars` が `const courses = [...] as const` を「型としてしか使われていない値」と指摘したため、`Courses` を union 型の直書きに変えた。ビルド後の JS は完全一致で、`.d.ts` からは内部用の `declare const courses` が消えただけ。

### D-14: フォーマット系ルールは @stylistic に置く

- 日付: 2026-09-20
- 決定: `indent` / `linebreak-style` / `quotes` / `semi` を eslint 本体のルールから `@stylistic/*` へ移す。設定値（4スペース / LF / ダブルクォート / セミコロン必須）は変えない。
- 理由: eslint 本体はフォーマット系ルールを非推奨とし、v10 で削除する方針。移しておかないと次のメジャー更新で規約が効かなくなる。
- 挙動の差と対処: `@stylistic` のルールは TypeScript 構文を理解するので、本体のルールが見ていなかった箇所まで検査する。移行直後、既存コードに60件の違反が出た。内訳は3種類:
  - `switch` の `case` のインデント — `@stylistic/indent` は `SwitchCase` の既定が本体と異なる。`case` を `switch` と同列に置く既存スタイルは規約として維持したいので、`{ SwitchCase: 0 }` を明示した。
  - 型宣言のセミコロン漏れ（`type AssociatedValues = object` など9件）— 本体の `semi` は型エイリアスを見ないため見逃されていた。書き漏れなので補った。
  - `InferScenes` / `InferDirective` が2スペースで書かれていた — 元から `indent: 4` に反していたが、本体の `indent` は型ノードを見ないため検出されなかった。4スペースへ揃えた。
- 検証: 4ルールすべてを踏む違反ファイルで、移行前後の検出が行・列・メッセージまで一致し、ルール名に `@stylistic/` が付いただけであることを確認した。既存コードの整形を直した後も、ビルド後の JS と `.d.ts` は完全一致（差分は行番号を持つ `.map` のみ）。

### D-15: バージョン番号は GitHub Packages 時代から継承する

- 日付: 2026-09-22
- 決定: npm への初回公開は 1.2.0。GitHub Packages で配っていた v1.1.5 の続きとして番号を継承し、振り直さない。
- 却下した案: レジストリ移行を機に 1.0.0 から始める — 利用者が実質ひとりで、移行のきっかけとしては筋が通っていたが、既存の git タグ `v1.0.0`（2025-07-22 のコミット `5f66b6d` を指す）と衝突する。タグを消して打ち直せば過去のリリース地点の目印が失われ、npm は公開から 72 時間を過ぎると取り消せないため番号の選び直しもきかない。得るものに対して代償が大きい。
- minor である理由: `authorize` の挙動変更（→ D-12）を含むため patch では出せない。

### D-16: GitHub Release はワークフローで自動作成する

- 日付: 2026-09-22
- 決定: `publish.yml` の publish 成功後に `gh release create` で Release を作る。ノートは `--generate-notes` に任せる。
- 経緯: タグを push しても GitHub Release は作られない。そのため 1 年前に手動で作られた `v1.0.0` だけが Release として残り、v1.1.x も v1.2.0 もタグのみで、リポジトリの Releases 欄は古い v1.0.0 を Latest と表示し続けていた。
- 理由: 手で作る運用は、今回のように忘れられて実態と食い違う。publish が通ったときだけ Release ができるよう、同じワークフローの後段に置く。
- 実装上の注意:
  - `permissions` を `contents: read` から `contents: write` に上げる必要がある。publish 自体は `NPM_TOKEN` で認証しているので、この権限は Release 作成のためだけのもの。
  - `--verify-tag` を付けて、タグが存在しない場合は失敗させる。
  - `gh` は `ubuntu-latest` に同梱されているので追加インストールは不要。`GH_TOKEN` に `github.token` を渡すだけでよい。
- 適用範囲: 次にタグを push するときから。`v1.2.0` は既にタグを push した後なので遡って作られず、Release は手動で作る。
- 関連: リリースノートの中身は将来 `CHANGELOG.md`（→ TASK-TREE T-9）と重複しうる。どちらを正とするかは T-9 で決める。→ `CHANGELOG.md` を正とした（D-19）。

### D-17: シーン定義は値で書き、型は typeof で導く

- 日付: 2026-09-25
- 決定: `Scenes` は `const` オブジェクトとして書く。associated values を持つシーンは `withValues<T>()`、持たないシーンは `empty` で表し、`satisfies Scenes` で形を縛って `type XScenes = typeof XScenes` で型を導く。`Scenario` のサブクラスは `static readonly scenes = XScenes` を必須で持ち、`DomainRequirements` の型がこれを要求する。Proxy 系ファクトリはアクセスされたシーン名を `scenes[course]` のキーと照合し、無ければ `UnknownScene` を throw する。
- 経緯: 「`ScenarioFactory` の中で scene が正当か検証できるか」という問いから。型は実行時に消えるので、`type XScenes = {...}` のままでは照合する相手が実行時に存在しない。
- 理由: 値から型を導けば、定義は1箇所のまま実行時にキー一覧を持てる。ペイロードの型は `withValues<T>()` の型引数が運ぶので、型としての表現力は従来と変わらない。
- 却下した案:
  - 型定義はそのまま、手書きの値を `SceneKeysOf<Z>` で検査する — 型と値の二重記述になる。漏れはコンパイラが検出するが、書く手間は残る。
  - typia 等のトランスフォーマで `keyof` を配列に展開する — 利用側の tsc / vite にプラグインの組み込みを強いる。ライブラリの公開 API として採れない。
  - Compiler API によるコード生成 — 生成物の管理と、型を直したのに生成を忘れる事故への対策が要る。
  - `static scenes` を任意にして、無ければ検証しない — 後方互換は保てるが、検証の有無がユースケースごとにまちまちになり、実行時の性質が定義の書き方に依存してしまう。
- 不正アクセス時の挙動: throw を選んだ。`undefined` を返す案（通常のプロパティ欠落と同じ振る舞い）は、呼び出し時の `TypeError: ... is not a function` になり、誤字が原因だと分かりにくい。
- 代償と注意:
  - **破壊的変更**。既存の `type XScenes = {...}` と、`static scenes` を持たない `Scenario` サブクラスは型エラーになる。次のリリースは 2.0.0（major）。→ 実際には 1.3.0 として出した（D-20）。
  - 実行時の値は常に `{}` なので、検証できるのはシーン名の集合だけ。associated values の形は従来どおり型検査のみ（→ 1.3）。
  - Proxy は文字列キーを全てシーン名として解釈するため、`then` や `toJSON` へのアクセスも throw する。`this.basics` や `U.domain.usecase.basics` を `await` したり `JSON.stringify` したりしないこと。この歪みは Proxy を plain object に置き換えれば消える（→ T-12）。
- 検証: `test/scenes.test.ts` で、正当なシーン名は通ること・不正なシーン名は `ScenarioFactory` / `ContextFactory` / `SceneFactory` のいずれでも `UnknownScene` で throw すること。`test/scenes.test-d.ts` で、`typeof` が従来の型定義と同じ形になること・`static scenes` の無いクラスと `Scenario<Z>` と食い違う `static scenes` を `Robustive` が拒否すること。
- 検討した懸念（2026-11-07）: 値にするとシーン名がバンドルに残り、外部から遷移の全体像が読めるのではないか。結論は「変更前から残っていた」。`case "scene"` の文字列、`this.basics.scene` のプロパティ名、実行中の `Context` の `scene` はいずれも型ではなく実行時の値で、minifier も既定ではプロパティ名を短縮しない。増えた露出は未参照のシーン名と、一覧が1箇所にまとまることだけ。守るべきはシーン名ではなく、認可やトークン検証などの判断がサーバ側で行われていること。名前を隠す方向（短いコードへの置き換え、プロパティ名の mangle）は採らない。
- 関連: D-1 の前提（実行時にキーを列挙できない）が崩れたため、Proxy の置き換えを T-12 として積んだ。

### D-18: 文字列の名前から Usecase を作る `usecaseFrom`

- 日付: 2026-12-16
- 決定: `Robustive` のインスタンスに `usecaseFrom(domain, usecase, course, scene, associatedValues?, id?, delegateProvider?)` を足す。引数の名前4つは `string`、`associatedValues` は `unknown`。4つの名前がすべて宣言にあれば `Usecase` を返し、1つでも無ければ `undefined` を返す。返った `Usecase` は `R.domain.usecase.course.scene(values, id)` で作ったものと同じで、`set` / `interactedBy` / `progress` がそのまま使える。
- 経緯: バックエンドの HTTP ハンドラは、道の文字列と本文から `Usecase` を作る。`R` は Proxy なので型からは引けず、利用側（prototype-boilerplate、Inspector、robustive-java-poc の TS 写し）は `R[domain] as unknown as Record<…>` のキャストを3段重ねて `factory[route.scene](associatedValues, id)` と書いていた。また Proxy は `Object.prototype` の名前を照合しない（→ T-12）ので、利用側が `!(scene in Object.prototype)` を自前で足していた。robustive-java からの指示書（`robustive-java/docs/handoff/to-robustive-ts-entry.md`）を受けて検討した。
- 照合のしかた: domain と usecase は `requirements` を、scene は `static scenes` の `scenes[course]` を、いずれも `Object.prototype.hasOwnProperty` で引く。Proxy を通さないので、`constructor` や `toString` などの名前も宣言に無ければ `undefined` になる。course は `basics` / `alternatives` / `goals` のどれかでなければ `undefined`。
- 見つからないときに throw しない理由: 外から来た文字列を引く関数なので、見つからないのは異常ではなく通常の分岐（HTTP なら 404）。`R.domain.usecase.course.scene` の側は、コードの書き間違いなので throw のまま（→ D-17）。
- `associatedValues` の扱い: `null` でないオブジェクトなら、自身の列挙可能なプロパティを最初のコンテキストへ写す（渡されたオブジェクトは書き換えない）。それ以外（`undefined`、文字列、数など）は、値なしとして扱う。`scene` と `course` は、写したあとにライブラリが上書きする。**中身は検査しない**（→ 1.3）。
- 利用側が受け持つこと（ライブラリはやらない）:
  - **`directive` などの項目を本文から捨てる**。最初のコンテキストに truthy な `directive` があると、`interactedBy` は1歩も進まずに成功で終わる（→ D-7）。外から来た本文をそのまま渡してはいけない。
  - 「外から始めてよいシーンか」の判断。ライブラリが見るのは、名前が宣言にあるかだけ。`goals` のシーンも、宣言にあれば作る。
  - associated values の形の検査。最初のコンテキストの型は `Context` だが、実際の中身は渡されたままなので、利用側の `delegate.next` が最初の1歩で確かめる。
- 返り値の型: `AllUsecasesOverDomain<R> | undefined`（全ユースケースの和）。どのユースケースになるかは実行時に決まるので、コンパイラが付けられる型は和まで。`interactedBy` は和のまま呼べて、結果の `directive` は要求定義で宣言した指示の和になる。`usecase.domain` / `usecase.name` で絞れば、そのユースケースの型になる。
- 委譲の渡し方（`delegateProvider`）: 和の型の `set` は、全ユースケースを扱える委譲を求める（委譲は `next` の引数でシーンを受け取る側なので）。1つのユースケース専用の委譲は渡せない。そこで、委譲そのものではなく、**名前から委譲を作る関数**を7つめの引数で受け取る。型は `DelegateProvider<R> = <D, U>(domain: D, usecase: U) => IScenarioDelegate<InferScenes<R, D, U>, InferDirective<R, D, U>>`。関数は D と U について総称なので、コンパイラは「どのユースケースについても、その型に合う委譲を返すこと」を検査する。ライブラリは、照合を通った名前でこの関数を1回だけ呼び、返った委譲を設定する。名前が宣言に無ければ呼ばない。**この順（4つの名前の照合 → `Usecase` の生成 → 関数の呼び出し）は公開の約束**で、README と `DelegateProvider` の型のコメントにも書く（2026-12-17、利用側 prototype-boilerplate の要望）。利用側の関数は、受け取った名前で自分の表をそのまま引くので、照合の前に呼ぶ順へ変えると、`__proto__` や `constructor` で表を引かせることになり、型は通ったまま利用側の守りが外れる。省略できる（`Scenario` のコンストラクタで委譲を設定するユースケースには要らない）。
  - 利用側は、型引数を明示して書く必要がある（`<D extends …, U extends …>(domain: D, usecase: U) => …`）。省くと、コンパイラが U を `string` と推論して通らない。
- 型の経緯（2026-12-16）: 最初は返り値を `Usecase<R, NOCARE, NOCARE>` とした。この型では、シーンが `Scenes`、指示が `unknown` に落ち、利用側（prototype-boilerplate）のハンドラは、委譲を `set` に渡すところと結果を受けるところの2箇所に `as` が要った。全ユースケースが同じシーン定義を持つフィクスチャで型テストを書いたため、公開するまで気付けなかった。次の案を順に検討して、今の形にした。
  - `InferScenes` / `InferDirective` / `Context` / `SceneFactory` / `ContextFactory` を、型引数が `NOCARE` のとき `NOCARE` を返すように直す — キャストは消えるが、中心の型の多くに `IsAny<…> extends true ? NOCARE : …` が付く。結果から先へ `any` が漏れる。実装したうえで取り消した。
  - `unsafeSet<Z, V>(delegate)` を足す — 型は変えずに済むが、検査を外すだけで、結果を受ける側のキャストは残る。
  - `UsecaseFrom<R, D, U>` と型引数を足し、`Robustive<R>` の側で `D = StringKeyof<R>`、`U = keyof R[D]` と固定する — `keyof R[全ドメインの和]` は全ドメインに共通する名前だけを残すので、ドメインが2つ以上あると `never` になる。型を持つ委譲は渡せないまま。
  - シーン定義を値にした（D-17）ことで型を決められないか — 値になって増えたのは実行時の名前の一覧で、URL から来る `string` がどのユースケースかは、コンパイルの時点では分からない。型は和までしか付かない。ただしこの問いから、和のままで検査を通す今の形（委譲を作る総称の関数）に行き着いた。
- 却下した案:
  - 委譲に「入口」のメソッド（`entry` / `startFrom`）を足し、ライブラリが最初の1歩でそれを呼ぶ（指示書の案。Java 版はこの形）— 検査と実行が1つのメソッドに混ざり、委譲の役目が増える。利用側は今も `delegate.next` の最初の1歩で同じことをしていて、困っていない。
  - 委譲に検査だけのメソッド（`canStartFrom`）を足し、生の値を `raw` の下に包んだ別の形のコンテキストで始める — `directive` の偽装と利用側の旗（`entryPending`）は消えるが、`next` が受け取るコンテキストの型が2種類になる。得るものに対して変更が大きい。
  - `find`（シナリオを引く）と `entry`（Usecase を作る）の2段に分ける — 利用側が欲しいのは `Usecase` だけで、間のシナリオを触る用が無い。
  - 1.2.0 の系統（型だけのシーン定義）にも入れる — 照合の相手である `static scenes` が無い（→ D-17）。値のシーン定義と同じ版にだけ入れる。
- 代償と注意:
  - `keys` / `typeGuards` / `usecaseFrom` はドメイン名に使えない（2026-12-16 に追加）。Proxy はドメイン名を先に見るので、これらの名前のドメインを宣言すると、同名のプロパティが隠れて `R.usecaseFrom` が関数でなくなる。外から差し替えられる経路ではない（ドメイン名はソースコードで決まる）が、最初の呼び出しまで気付けないので、`new Robustive(...)` の時点で `ReservedDomainName` を throw する。型の上でも `ConsistentRequirements` が `never` に潰して拒否する。`keys` / `typeGuards` を今まで断っていなかったので挙動の変更だが、2.0.0 に含める。
  - Java 版（robustive-java）とは形が違う。Java 版は委譲の入口を実行する形で、こちらは作るだけ。
- 検証: `test/usecaseFrom.test.ts` で、正しい名前なら作れて最後まで実行できること・domain / usecase / course / scene のどれが違っても `undefined` になること・`Object.prototype` の名前が `undefined` になること・`associatedValues` がオブジェクトでないときに値なしで作れること・渡したオブジェクトを書き換えないこと。`test/usecaseFrom.test-d.ts` で、引数と返り値の型、シーンと指示の型が違うユースケースを混ぜた要求定義で `delegateProvider` に型を持つ委譲を渡せること・1つのユースケース専用の委譲を返す関数を拒否すること・結果の指示が宣言した指示の和になること。`test/usecaseFrom.test.ts` で、`delegateProvider` を照合を通った名前で1回だけ呼ぶこと・名前が無ければ呼ばないこと。あわせて、prototype-boilerplate の実際のハンドラの写しを、キャスト無しの形に書き換えて、ビルドした型で通ることを確かめた（利用側のファイルは触っていない）。予約された名前のドメインは `test/robustive.test.ts`（throw）と `test/scenes.test-d.ts`（型エラー）で見る。

### D-19: 変更の記録は CHANGELOG.md に書く

- 日付: 2026-12-16
- 決定: リポジトリのルートに `CHANGELOG.md` を置き、Keep a Changelog の書式（版ごとに Added / Changed / Removed / Fixed）で書く。英語で書く（README と同じ）。バージョンを上げるコミットで、その版の節を足す。
- 書く範囲: 1.3.0 と 1.2.0。1.2.0 は npm への初回公開で、単一パッケージ化・npm 移行・`authorize` の挙動変更（→ D-12）を含むので、git log と決定記録から起こした。1.1.x 以前（GitHub Packages 時代）は書かない。裏取りに時間がかかるわりに、読む人がいない。
- GitHub Release のノートとの関係: 変更の説明は `CHANGELOG.md` が正。Release のノートは `--generate-notes` の自動生成（コミットの一覧）のままにする（→ D-16）。
- npm パッケージへの同梱: 当初は「同梱しない」と決めたが、**Yarn は `files` の指定にかかわらず、ルートの `CHANGELOG.md` を必ずパッケージに入れる**（README、LICENSE と同じ扱い。`yarn pack --dry-run` で確認）。外すにはファイルをルート以外へ移すしかなく、ルートに置く慣習を崩すほどの理由が無いので、同梱されるままにする。`package.json` の `files` は `dist` と `types` のまま。README からもリポジトリの `CHANGELOG.md` へ案内する。
- 却下した案:
  - 独自の簡易形式（箇条書きだけ）— 破壊的変更と追加が混ざり、移行のときに読みにくい。
  - Release のノートを `CHANGELOG.md` の該当節から作る — `publish.yml` の変更が要り、実地で確かめられるのはタグを push したときだけ。公開の経路に未検証の手を入れる代償に見合わない。
  - `docs/CHANGELOG.md` に置いて同梱を避ける — GitHub も npm も、ルートの `CHANGELOG.md` を探す。数 KB を省くために見つけにくくする理由が無い。
- 運用: `CLAUDE.md` に「バージョンを上げるときは `CHANGELOG.md` に節を足す」を書いた。節の日付はタグを打つ日にする。

### D-20: 破壊的変更を含む版を 1.3.0 として出す（2.0.0 は取り消した）

- 日付: 2026-12-16
- 決定: シーン定義を値で書く変更（D-17）と `usecaseFrom`（D-18）を、1.3.0 として出す。先に公開していた 2.0.0 は、同じ日に `npm unpublish` で取り消した。
- 経緯: D-17 のとおり 2.0.0 として公開した（2026-12-16）。その直後、利用側から「`usecaseFrom` の型ではキャストが要る」と報告があり、返り値の型を変える必要が出た（D-18 の型の経緯）。2.0.0 の `usecaseFrom` は、公開された形としては未完成だった。
- 理由: このパッケージの利用者は、作者ひとり。npm の上で依存している公開パッケージは 0（2026-12-16 に確認）。破壊的変更で壊れる相手がいないので、major の番号を使わずに残す。未完成だった 2.0.0 を、公開された版として残さない。
- 代償と注意:
  - **セマンティック バージョニングには従っていない**。1.3.0 は 1.2.0 と互換性が無い。`^1.2.0` で指定している環境は、何も変えなくても 1.3.0 が入って壊れる。直し方は `CHANGELOG.md` の 1.3.0 の節。
  - **2.0.0 という番号は二度と使えない**。npm は取り消した番号の再利用を認めない。次に major を上げるときは、2.0.1 以降か 3.0.0 から始める。
  - git のタグ `v2.0.0` と GitHub Release `v2.0.0` は、npm とは別に消す必要がある（→ TASK-TREE T-16）。
- 却下した案:
  - 2.0.0 を残して、直した版を 2.1.0 か 3.0.0 で出す — 番号の約束は守れるが、未完成の 2.0.0 が公開された版として残る。利用者がひとりなので、約束を守る相手がいない。
  - 2.0.0 を残して `npm deprecate` で警告を付ける — 同上。
- 関連: D-15（番号は GitHub Packages 時代から継承する）は変えない。1.2.0 の次が 1.3.0 になる。

### D-21: 委譲を包む土台のクラス `ScenarioDelegateWrapper`

- 日付: 2026-12-16
- 決定: `IScenarioDelegate` を実装するクラス `ScenarioDelegateWrapper<Z, Directive>` を公開する。コンストラクタで中の委譲を受け取り、`next` / `authorize` / `complete` を中の委譲へそのまま回す。利用側は継いで、足したいメソッドだけ上書きし、もとの動きは `super.complete(...)` のように呼ぶ。
- 経緯: robustive-java からの提案（robustive-java の `docs/handoff/to-robustive-ts-delegate-wrapper.md`、2026-12-16）。Java 版に同じ型を足したので、名前を2つの言語で揃える。`usecaseFrom` の `delegateProvider`（D-18）と組むと、全ユースケースに同じ処理（完了のログ、計測など）を1か所で足せる。
- 理由: 委譲を手で包むと、型検査を通ったまま、認可が外れる。`IScenarioDelegate` の3メソッドはどれも任意で、無いときの動きは `Scenario` が決めている（`authorize` が無ければ `true` → D-12）。そのため、
  - `{ ...inner, complete }` と書くと、中の委譲がクラスのとき、プロトタイプにある `next` と `authorize` が写らない。認可が常に通る。
  - 包む側で `authorize` を回し忘れても、同じく常に通る。
  - `inner.authorize!(...)` と回すと、中に `authorize` が無いとき実行時に落ちる。
  - 「無いときの動き」を利用側が写すと、ライブラリがそれを変えたとき（1.2.0 の `authorize` がそうだった）に古い写しが残る。

  今これで困っている利用側は無い（prototype-boilerplate は包んでいない）。落ちる先が認可の素通りなので、README の注意書きではなく型で用意する。
- 仕様:
  - 中の委譲にメソッドがあれば、引数をそのまま渡して呼び、結果をそのまま返す。`this` は中の委譲のまま（`wrapped.next(...)` の形で呼び、メソッドを取り出さない）。
  - 中の委譲にメソッドが無ければ、`Scenario` が委譲にメソッドを見つけられないときと同じ動きをする。この動きは `src/usecase.ts` の1か所（`delegateNext` / `delegateAuthorize` / `delegateComplete`）に書き、`Scenario` と `ScenarioDelegateWrapper` の両方がそこを通る。
  - 中の委譲は、継いだ側に見せない（ECMAScript の `#` のフィールド）。見せると、継いだ側が `this.wrapped.authorize!(...)` と書いて、上と同じ穴に落ちる道が残る。
  - コンストラクタは、オブジェクトでないもの（`null` / `undefined` を含む）を `TypeError` で断る。黙って受けると、3メソッドとも「無いとき」の動きになり、認可が常に通る。
  - `IScenarioDelegate` にメソッドを足すときは、同じコミットでこのクラスにも足す。漏れは `test/delegateWrapper.test-d.ts`（`IScenarioDelegate` のキーが、このクラスのキーに全部あること）で落とす。
- Java 版との違い: Java の委譲には `entry` があり、Java 版は4メソッドを回す。こちらは3つ。
- 却下した案:
  - 関数 `wrapDelegate(inner, { complete })` — 型は通る（写しで確認）。ただし、上書きの中から中の委譲を呼ぶ手段を別に渡す必要があり、形が込み入る。クラスなら `super` で足り、Java 版と揃う。
  - 入れずに README に注意を書くだけ — 読まなければ落ちる。落ちる先が認可なので弱い。
- 版: 1.4.0（minor）。公開 API の追加で、既存の型と動きは変えない。
- 検証: `test/delegateWrapper.test.ts` で、引数と結果をそのまま回すこと・`this` が中の委譲のままであること・中の委譲がクラス（メソッドがプロトタイプにある）でも回ること・中にメソッドが無いときの動きが、その委譲を `Scenario` に直に持たせたときと同じこと・中の `authorize` が `false` なら包んでも拒否されること・`complete` だけ上書きして `delegateProvider` で流すと、中の `complete` と足した処理が1回ずつこの順で呼ばれること（成功と認可の失敗の両方）・オブジェクトでないものを断ること。`test/delegateWrapper.test-d.ts` で、シーンと指示が違うユースケースを混ぜた要求定義で、包んだ委譲を返す `DelegateProvider` がキャストなしで通ること・1つのユースケース専用の委譲を包んだものは拒否すること。`authorize` を中へ回さずに `true` を返すよう壊すと、テストが落ちることも確かめた。

### D-22: actor の kind と `static authorizations` で、誰がどの scene から始められるかを宣言する

- 日付: 2026-12-18
- 決定:
  1. `IActor<User, Kind extends string = string>` に `readonly kind: Kind` を足す（必須）。`isAuthorizedTo` は消す。`canAccessPage` は残す。
  2. `Scenario` のサブクラスは `static readonly authorizations` を持つ（必須）。key は actor の kind、値は course（`basics` / `alternatives`）ごとの、その kind が usecase を始められる scene（entry）の名前の配列。entry は「外から届く scene」に限らない。frontend が trigger する scene（`ユーザは…`）、backend が外から受ける scene、server の中から型の付いた factory で始める scene を、すべて書く。Client-Server 型でも Standalone 型でも、宣言の意味は同じ。`{ nobody: {} }` のように key だけの宣言も書けるが、key が無いのと同じで、何も始められない。
  3. ライブラリは、実行の前に次を検査する。(a) actor の kind が `authorizations` の key に無ければ拒否。(b) 実行しようとする scene が**その Usecase の開始の scene**なら、actor の kind がその scene を列挙していなければ拒否。Usecase の作り方（`usecaseFrom` か、型の付いた factory か）に依らない。(c) flow の途中で到達した scene には、(a) だけを当てる。
  4. delegate の `authorize`（→ D-23）は、3 と AND を取る。delegate は、宣言による拒否を覆せない。
  5. `usecaseFrom` は、entry として宣言された（どれかの kind が列挙している）scene だけを作る。それ以外は、名前が宣言に無いときと同じく `undefined`。goals の scene と、flow の途中にしか現れない scene は、作らない。frontend が trigger する scene も entry なので、作る。**API が受ける scene を絞るのは、プロダクトの責務**（Inspector と prototype-boilerplate は、behavior の `endpoints` のテーブルで絞っている）。絞り込みは `usecaseFrom` を呼ぶ前に行う。delegate の `next` の中で絞ると、権限の検査のほうが先に走り、権限の無い actor には 404 ではなく拒否（または `unauthorized` の goal）が返る（Inspector の指摘、2026-12-18）。backend の `unauthorized` hook も同じ絞り込みを要る: hook には、要求が名指しした scene の名前が、frontend の scene であっても届く。絞らないと、frontend 用の行き先の goal を、外から叩いた相手に返す（prototype-boilerplate の指摘、2026-12-18）。
- 経緯: Inspector と prototype-boilerplate からの提案（2026-12-18）。Inspector は、権限テーブル（kind × usecase。actor の `isAuthorizedTo`）と、entry ごとの宣言（behavior の中の `allowedOnly`）の 2 か所で kind を検査していて、食い違いをテストで見張っていた。検討の記録と、3 者（Inspector、robustive-harness-ts、robustive-java）の回答は `docs/proposal/v1_5_0_entry-actors-in-authorize.md`。
- 理由:
  - 宣言を定義（domain）の 1 か所に寄せると、権限テーブル、entry の一覧、entry の handler が受け取る actor の型（`AuthorizedKinds`）、図の「誰がどの entry から始めるか」を、そこから導ける。
  - 必須にしたのは、書き忘れた Scenario が誰でも始められる状態になるのを、型で止めるため（Inspector の希望）。
  - 3 (b) を、列挙の無い scene にも当てる（開始の scene は、必ず列挙が要る）のは、fail closed にするため。当初（2026-12-18 の実装、`b35dc74` まで）は、どの kind も列挙していない scene は (a) だけで始められた（frontend が trigger する scene を列挙しない前提）。これには 3 つの問題があった（Inspector の指摘、2026-12-18。利用者が採用を決定）。① 開始の scene を書き忘れると、key を持つ kind の誰でも始められる。② `nobody: {}` と key なしで、止まる場所が変わる（前者は frontend の scene を始められて backend で拒否され、後者は frontend で止まる）。③ Standalone 型のプロダクトには「外から届く scene」が無いので、宣言が key だけになり、scene ごとの検査が何も働かない。entry を「その kind が始められる scene」とすれば、ルールが 1 本になり、宣言だけで「誰がどこから始めるか」が読める。
  - 5 で、外から届く scene の絞り込みをライブラリが持たないのは、それが Client-Server 型にしか無い関心で、権限の宣言とは別のものだから。宣言に「外から届く」印を足す案は採らなかった（宣言の形が増える。optional な欄として、あとから breaking change なしに足せる）。
  - 3 (b) を開始の scene に限るのは、ある kind の entry から始まった flow が、別の kind だけの entry でもある scene へ途中で進むことがあるため（Inspector: agent の entry から、`authenticatedUser` の entry でもある system の scene へ）。`interactedBy` は開始時に 1 回だけ検査する。`progress` は毎 step 検査するが、(b) は最初の step だけ。
- 前提（利用側の責務）: **ライブラリは `actor.kind` の文字列だけで判定する。** actor を作るのはプロダクトのコードだけにし、外から来た object を actor として渡さないこと。kind の全一覧（union）はプロダクトが持つ。ライブラリは一覧を知らない。
- 型の検査の場所: `static authorizations` の有無と scene 名は、`new Robustive(requirements)` の引数（`ConsistentRequirements`）でだけ検査する。`DomainRequirements` の制約には入れない。入れると、宣言の無い Scenario が 1 つあるだけで `Robustive<R>` を使う全箇所がエラーになり、元の 1 件が埋もれる（robustive-harness-ts がローカルで試して、17 usecase のプロダクトで 258 件中 1 件だった。2026-12-18）。宣言の無い class は、`"static authorizations is missing in <domain>.<usecase>"` という名前の property が足りない、というエラーにして、まとめて挙げる（`DeclaredAuthorizations`。TypeScript は先頭の数件と残りの件数を出す。全部は、公開の型 `ScenariosWithoutAuthorizations<R>` で得られる）。1 class ずつしか分からないと、移行で型検査を usecase の数だけ繰り返すことになる（Inspector と robustive-harness-ts の指摘、2026-12-18）。実行時は、`Scenario` の constructor が throw する。
- `EntriesOf<T, C>` を公開する（2026-12-19、利用者が決定）。宣言の型 `T` から、course `C` で、どれかの kind が列挙している scene の名前の union を得る。`AuthorizedKinds` の `S` の制約と同じもの。用途は、`unauthorized` の行き先のテーブルの key を「宣言にある開始の scene」に縛ること（prototype-boilerplate と Inspector が、同じ形の型を自前で書いていた）。
- `AuthorizedKinds<T, C, S>` の `S` は、その course の entry の名前に絞る。entry でない scene、宣言に無い名前、course 違いは、`never` ではなく型エラーにする。scene の名前を変えたとき、黙って「誰も通さない型」になるのを防ぐ（Inspector の指摘、2026-12-18）。
- `usecaseFrom` の `undefined` は、「名前が無い」と「entry でない」を区別しない。actor を見る前に返るので、entry でない scene（goals、flow の途中の scene）への要求は、誰が送っても、名前が無いときと同じ扱いになる（HTTP なら 404。権限を先に見ていた handler は 401 / 403 を返していた）。区別したいプロダクトは、`usecaseFrom` の前に、自分で `actor.kind` を `authorizations` に照らす。区別して返す形（理由つきの戻り値）は、求めが出たら検討する。
- テーブルの書き方: object literal で書き、`satisfies Authorizations<XScenes, ActorKind>` を付ける（scene 名と kind を型で絞れる。literal 型も残る）。robustive-harness-ts が構文で読むので、spread、computed key、関数で組み立てた値、別ファイルから import した値にしない。
- 却下した案:
  - `withValues<…>().startedBy(…)` — `withValues<T>()` の戻り値の型は `T` そのもので、`Context` がそれを associated values の型として使っている。method を生やすには `Scenes` / `Flatten` / `Context` を作り直すことになる。
  - `Scenes` の中に置く — course は 3 つ固定（D-2）。4 つ目の key は `satisfies Scenes` が拒否し、通しても `Context` に混ざる。
  - scene を key にしたテーブル — 実装はできる。kind を key にすると、actor の kind でそのまま引け、usecase 単位の権限（key の有無）が見やすい（利用者の判断）。
  - actor を type guard の関数や class で指す — kind の文字列なら、テーブルの key、図、ログがそのまま使える。
  - `authorizations` を任意にする — 書き忘れると開く。
- **破壊的変更**（1.5.0。minor だが、D-20 と同じく利用者が限られているため）: すべての actor に `kind` が要る。すべての Scenario に `static authorizations` が要る。`isAuthorizedTo` を実装・呼び出しているコードは、宣言へ移す。usecase を始める scene は、frontend が trigger するものも含めて、始める kind の配列に書く。`usecaseFrom` で、flow の途中の scene や goals を作っていたコードは、通らなくなる。「`authorize` を書かなければ誰でも実行できる」（D-12）は成り立たなくなる。
- Java 版との違い（robustive-java の決定、2026-12-19。Java の SPEC D-21〜D-28、ブランチ `feature/authorization`）: Java の `Actor` も `kind` を持つが、文字列ではなく `Enum<?>`。宣言のテーブルは、ライブラリではなく生成コードが持ち、検査する関数 `Authorizer#canAuthorize(actor, course, sceneName)` を登録する（必須）。ライブラリが実行の最初に 1 回、それと delegate の `authorize` の AND を取る（delegate が宣言の拒否を覆せないのは、こちらと同じ）。開始のルール（開始の scene は必ず列挙）は、生成コードの関数の中に入る。`Actor#isAuthorizedTo` は、Java も消した。知らない名前は、作る時点の `undefined` ではなく、実行時の `Failure(NoSuchScene)`（権限の無い相手にも同じ答え）。
- 検証: `test/authorizations.test.ts` と `test/authorizations.test-d.ts`。

### D-23: delegate の `authorize` に course と scene を渡す

- 日付: 2026-12-18
- 決定: `IScenarioDelegate#authorize` を `authorize(actor, domain, usecase, course, scene)` にする。`course` と `scene` は必須の引数で、これから実行する scene（`currentContext`）のもの。`interactedBy` は開始時に 1 回、`progress` は毎 step 呼ぶ（従来どおり）。`Scenario#authorize` と `ScenarioDelegateWrapper#authorize` も同じ引数になる。
- 理由: プロダクトが、entry ごとの検査（kind 以外の条件を含む）を `authorize` に書けるようにする。
- 必須にした理由: delegate を**実装する**側は、必須でも壊れない（引数の少ない関数は、引数の多い型に代入できる。3 引数の `authorize` はそのまま動く）。違いが出るのは**呼び出す**側だけで、任意にすると `super.authorize(actor, domain, usecase)` がコンパイルを通り、`course` と `scene` が `undefined` で届いて、entry ごとの検査が黙って外れる。必須ならコンパイルエラーになる。
- 残る穴: 手書きの wrapper が 3 引数だけ渡す場合は、型で止められない。プロダクトの `authorize` は、`course` か `scene` が `undefined` なら `false` を返すこと。
- **破壊的変更**: `authorize` を 3 引数で呼び出しているコードは、コンパイルエラーになる。

### D-24: 権限で拒否された実行を、`unauthorized` hook の goal で終える

- 日付: 2026-12-18
- 決定: `IScenarioDelegate` に `unauthorized?(actor, course, scene, scenario): Promise<Context> | undefined` を足す。D-22 の検査か delegate の `authorize` が拒否したとき、ライブラリはこれを呼ぶ。
  - 未実装か、`undefined` を返したら、従来どおり `ActorNotAuthorizedToInteractIn` で reject する（`complete` は呼ばない）。
  - goals の context を返したら、`interactedBy` は `performedScenario` が `[始めようとした scene, goal]`、`unauthorized: true` の付いた `success` の結果を返し、`complete` を呼ぶ。`progress` は、その goal を次の context として返す。
  - goals 以外を返した、Promise が reject した、hook が throw したときは、`ActorNotAuthorizedToInteractIn` で reject する（原因は `cause` に入る）。権限の無い actor を本体へ進めない。
  - hook は、`interactedBy` の `recursiveWrapper`（transaction など）の外で呼ぶ（`authorize` と同じ位置）。
- 経緯: prototype-boilerplate の相談（2026-12-18）。拒否が scenario の外（reject）で終わるので、図の「サインインしていない場合」の分岐が実際の動きと合わず、その経路のテストが書けなかった。
- hook に渡すのは名前だけ: 始めようとした scene の associated values は、entry の validation を通っていない、外から来たままの値。渡さなければ、hook がそれを使うことは無い。行き先を actor の kind ごとに変えるのは、プロダクトが `actor` を見て行う。
- 注意: `performedScenario` の先頭（始めようとした scene）は、外から来たままの値を含み、`complete` に渡る。
- 結果の印: `InteractResult` の type は増やさず、`success` に optional な `unauthorized: true` を足す。type を増やすと、`switch (result.type)` を exhaustive に書いている利用側が壊れる。
- 行き先の static なテーブルは置かない: 図のツール（robustive-harness-ts）は、定義の `@next` と、プロダクトの behavior のテーブルから行き先を読む。プロダクトの hook は、scene を key にしたテーブルを名前で引くだけにすること（hook の中で scene を見分けると、ツールが読めない）。
- `ScenarioDelegateWrapper` にも足す（D-21 のルール）。手書きの wrapper が落としても、従来の reject になるだけ。
- Java 版との違い（robustive-java の決定、2026-12-19。Java の SPEC D-21〜D-28）: hook の引数の順（`actor, course, sceneName, scenario`）、結果の印 `unauthorized`、通った scene の並び `[始めようとした scene, goal]`、goal で終えたら `complete` を呼ぶことは、こちらと同じ。Java は、外からの値で始めるとき、delegate の `validateEntry(actor, course, sceneName, raw, scenario)`（値を validation して開始の scene を作る。Java の record は、検査していない値を入れられないため）を、権限の検査より先に呼ぶ。そのため、値が壊れているときは、Java は権限を見ずに `validateEntry` の失敗を返す（こちらは値を見ずに `[X, goal]`）。`validateEntry` が goals の scene を返したら、権限を見ずにその scene で終える（`unauthorized` の印は付かない）。権限の無い相手のためにも `validateEntry` が走る。権限が無く hook も無いとき、Java は throw せず、failure の結果を返して `complete` を呼ぶ（こちらは reject で、呼ばない）。
- 検証: `test/unauthorized.test.ts`。

### D-25: `ContextFactory` の返り値を、その scene の `Context` に絞る

- 決定: `scenario.<course>.<scene>(values)` の返り値の型を、`Context<Z, Directive>`（全 scene の union）から、`Extract<Context<Z, Directive>, { scene: K; course: C }>`（その scene の 1 つ）にする。1.5.0 から。実行時の値は変えない。`R.<domain>.<usecase>.<course>.<scene>(values)`（`ScenarioFactory`。`Usecase` を返す）は変えない。
- 経緯: Inspector の要望（2026-12-19、利用者が決定）。frontend が backend へ渡す Context を、引数の型で「この scene だけ」に絞りたい（`Extract<Context<Z>, { scene: "名前" }>` を受ける関数）。union を返すと、作った時点でどの scene かが型から消えるので、Inspector は型の印の付いた別の factory（`entryFactory`）を持っていた。
- 理由: 返り値は union の 1 つなので、`Context<Z, Directive>` を受ける所（`just`、delegate の `next` の返り値、`unauthorized` の返り値）には、そのまま渡せる。失うものが無く、返り値から `scene`、`course`、associated values が literal 型で読める。
- 破壊的変更になりうる所: 型注釈の無い変数に、別の scene の Context を入れ直す書き方（`let next = scenario.basics.A(); next = scenario.basics.B();`）は、コンパイルエラーになる。変数に `Context<Z, Directive>` の型注釈を付ける。1.5.0 はほかにも破壊的変更を含むので、ここに入れた。
- 検証: `test/contextFactory.test-d.ts`。

### D-26: `recursiveWrapper` は `recursive` をちょうど 1 回呼ぶ

- 決定: `usecase.interactedBy(actor, recursiveWrapper)` で、`recursiveWrapper` が、渡された `recursive` を 1 回も呼ばずに戻ったとき、2 回以上呼んだとき、`interactedBy` の返す Promise を reject する。1.5.0 から。
  - 2 回目以降の `recursive()` は、scenario を実行せず、その場で reject した Promise を返す。`recursiveWrapper` の中で失敗になるので、wrapper の後始末（transaction の rollback など）を通る。
  - 1 回も呼ばなかった場合は、`recursiveWrapper` の Promise が resolve したあとに reject する。`complete` は呼ばない。
  - どちらも、failure の結果（`InteractResult` の failure）ではなく、`Error` の reject で出す。プロダクトの振る舞いの失敗ではなく、呼ぶ側の書き間違いなので。専用の error class は作らない。
  - `recursiveWrapper` が、`recursive` の結果とは別のものを返すことは、止めない。`recursiveWrapper` を渡さない呼び方と、`progress` には関係しない。
- 経緯: robustive-java からの依頼（`robustive-java/docs/handoff/to-robustive-ts-recursive-wrapper-once.md`、Java の SPEC D-46。2026-12-21、利用者が決定）。それまでは `recursiveWrapper(execRecursion)` とそのまま渡していた。呼ばなければ、権限の検査だけ通って何も実行されず、`complete` も呼ばれないまま、wrapper の返したものが結果になった。2 回呼ぶと、scenario が 2 回走り、`complete` が 2 回呼ばれ、通った scene の配列を 2 つの実行が共有した。どちらも、正しく使える形が無い。
- 見つけられないもの: `recursive()` を呼んだが、待たずに戻る書き方。
- 利用側への影響（2026-12-21 に読んだ範囲）: Inspector は `transaction.runWithAutoClose(where, recursive)` に渡す形で、必ず 1 回呼ぶ。prototype-boilerplate は `recursiveWrapper` を使っていない。
- 検証: `test/interactedByGuards.test.ts`。

### D-27: 実行して終わった `Usecase` に、もう一度 `interactedBy` を呼んだら reject する

- 決定: 実行して、終わりの scene（`course === "goals"`、または truthy な `directive` 付き。→ D-7）に着いた `Usecase` に、もう一度 `interactedBy` を呼んだら、Promise を reject する。1.5.0 から。
  - 「終わった」のは、`interactedBy` が success で終えたとき（`unauthorized` の goal で終えたときを含む。→ D-24）と、`progress` が終わりの scene に着いたとき。`Usecase` ごとに印を持つ。
  - **作ったばかりで、まだ実行していない `Usecase` は、今の context が終わりの scene でも、「終わった」とは扱わない。**「今の context が終わりの scene か」だけでは判定しない。開始の context に truthy な directive が付いている `Usecase` は、1 回は実行できる（1 歩も進まずに success。→ D-7）。開始の scene が goals の `Usecase` は、この判定を通って権限の検査に進み、そこで拒否される（goals は誰も列挙できない。→ D-22）。
  - 途中で失敗したもの（failure の結果。終わりの scene に着いていない）は、今までどおり、着いた所から続けられる。
  - 判定は、権限の検査より先。`complete` も `recursiveWrapper` も `unauthorized` も呼ばない。failure の結果ではなく、`Error` の reject で出す（D-26 と同じ理由）。
  - `progress` の動きは変えない（終わりの scene で呼べば、今までどおり delegate の `next` を呼ぶ）。`progress` が終わりでない scene へ進んだら、印は外れる（directive で止まったあと、`progress` で 1 歩進めてから `interactedBy` で続ける、という使い方を止めない）。`currentContext` への代入は、印を変えない。
  - 始めから実行し直したいときは、`Usecase` を作り直す。
- 経緯: robustive-java からの依頼（`robustive-java/docs/handoff/to-robustive-ts-finished-usecase.md`、Java の SPEC D-47。2026-12-21、利用者が決定）。それまでは、2 回目の `interactedBy` は、終わりの scene から始まって、すぐ success（`performedScenario` はその scene 1 つ）を返し、`complete` がもう一度呼ばれた。
- directive で止まったものも「終わった」とする理由: directive は中断の意味も持つ（D-7）が、context に directive が付いたままなので、`interactedBy` を呼び直しても、もともと 1 歩も進まずに終わるだけだった。再開の手段を奪わない。
- Java 版との違い: Java は、終わりの scene での `progress` を `IllegalStateException` にする（Java の D-42）。こちらは `progress` を変えていない。
- 利用側への影響（2026-12-21 に読んだ範囲）: Inspector と prototype-boilerplate の、テスト以外で `interactedBy` を呼ぶ所は、作った `Usecase` を 1 回実行する形。frontend の `trigger` に、同じ `Usecase` を 2 回渡す呼び出しが無いかは、確かめていない。
- 検証: `test/interactedByGuards.test.ts`。

## 5. 未決事項

決まっていないことを明示する。ここにある項目は実装してはいけない。

