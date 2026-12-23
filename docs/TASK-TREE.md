# TASK TREE — robustive-ts

最終更新: 2026-12-23

作業の現在地。タスクの状態が変わったら、そのターンのうちにここを更新する。

## 記法

- ステータス: `[ ]` 未着手 / `[~]` 進行中 / `[x]` 完了 / `[!]` ブロック中 / `[-]` 取り止め
- 各タスクには ID を振る。会話では ID で指す（例: 「T-2.1 を進めて」）。
- `→ SPEC 3.2` のように、根拠となる `docs/SPEC.md` の節番号を書く。節が無いタスクは、仕様が未定か、そもそも不要なタスク。
- `[!]` には必ず理由を書く。理由の無いブロックは放置される。

## 現在のフォーカス

T-18（entry ごとの actor チェック、1.5.0）。実装とテストは済み、ブランチ `feature/authorizations` にある。Inspector と robustive-harness-ts のローカルでの確認（T-18.11）のあと、Inspector の提案で開始のルールを変えた（T-18.11a。開始の scene は必ず列挙が要る）。変えた形での確認（T-18.11b）も、そのあと入れた型の変更（T-18.11c）の確認（T-18.11d）も、3 者とも済んだ。2026-12-23 に 1.5.0 として npm へ公開した（T-18.12、T-18.13）。

## マイルストーン 1: 土台の立て直し

GitHub Packages に v1.1.5 まで出していた実装に対して、検証・文書・構成の穴を塞ぎ、npm へ移す。

- [x] **T-1** テスト基盤を整備する → SPEC D-10, D-11
  - [x] T-1.1 Vitest に決定（ランタイムと型テストを1ツールで）。前提として vite 7 / @types/node 22 へ更新 → SPEC D-10, D-11
  - [x] T-1.2 `test` / `test:watch` script を追加。`lint` も `test/` と `vitest.config.ts` を対象に含めた
  - [x] T-1.3 `Context` の平坦化の型テスト（`test/context.test-d.ts`、14件）→ SPEC 3.2
  - [x] T-1.4 `interactedBy` のランタイムテスト（`test/usecase.test.ts`、13件）→ SPEC D-7, R-3, R-5
  - [x] T-1.5 `SwiftEnum`（`test/enum.test.ts`、6件）と `Robustive` / `typeGuards`（`test/robustive.test.ts`、9件）→ SPEC R-7, R-8
  - [x] T-1.6 設定の分離: `tsconfig.json` を `include: ["src"]` でビルド専用にし、型検査用に `tsconfig.test.json` を追加
- [x] **T-2** README を現行 API に追従させる → SPEC 3.3
  - [x] T-2.1 `BaseScenario` / `MutableContext` / 未定義の `_u` を、`Scenario` + `delegate` / `Context` に置き換え
  - [x] T-2.2 未記載だった機能を追記: directive による中断（→ D-7）、`typeGuards` と `keys`（→ R-7）、`SwiftEnum`（→ R-8）、`interactedBy` の recursiveWrapper（→ R-10）、`progress`、`InteractResult` の中身
  - [x] T-2.3 インストール手順と import パスを `@robustive/robustive-ts` に修正（T-6.6 で実施）→ SPEC 2.2
  - [x] T-2.4 `authorize` の行を実態に合わせ「required in practice」とし、型の上は optional だが未実装だと `interactedBy` が throw することを明記。T-7 で実装を直す決定になれば README も追従させる
  - [x] T-2.5 README のコード例を `test/readme.test-d.ts` に写し、`yarn test` で型が通ることを継続的に検査するようにした。この作業で directive の例が実際に壊れていたことが判明（`to` を絞り込まずに `to.id` を参照）
- [x] **T-3** モノレポを畳み、単一パッケージ構成にする → SPEC D-8, D-9
  - [x] T-3.1 構成を決定（2026-09-20）。当初「モノレポ維持」としたが利用者判断で単一パッケージ化に改訂 → SPEC D-8
  - [x] T-3.2 `packages/express/`（node_modules のみ、git 管理外）を削除
  - [x] T-3.3 `packages/core/*` をルートへ昇格し、`workspaces` を廃止。`package.json` を統合（`lint` script を新設、TypeScript は ^4.6.2 に統一 → SPEC D-9）、`publish.yml` の `foreach` を `yarn build` / `yarn npm publish` に置換
  - [x] T-3.4 検証: 再ビルドで `dist/` `types/` に差分なし、lint 通過、`yarn pack --dry-run` の同梱物が移動前と同等
- [x] **T-4** `dist/` `types/` を追跡から外す → SPEC D-3
  - [x] T-4.1 依存経路を調査。`publish.yml` は自前で build しており非依存、README も `github:` 依存や tarball 利用を案内していない。78コミット中53件が生成物を含むが生成物のみのコミットはゼロ、`.git` は 3.1MB で肥大も軽微 — 実害より「npm 移行で参照経路が消えた」ことが決め手 → SPEC D-3
  - [x] T-4.2 `.gitignore` に `/dist` `/types` を追加し、`git rm --cached` で追跡解除。D-3 を改訂
  - [x] T-4.3 調査中に判明した publish 事故リスクへの対処: Yarn 4 は `yarn install` でも `yarn pack` でも `prepare` を実行しないため、生成物を追跡しないと**中身の無いパッケージを公開しうる**。`package.json` に `prepack` を追加して pack/publish 直前のビルドを保証（`publish.yml` は元から `yarn build` を明示していたため変更不要）
  - [x] T-4.4 CLAUDE.md の記述を修正。旧記述「`prepare` により `yarn install` がビルドを巻き込む」は実測と異なっていた
- [x] **T-5** TypeScript を 5 系へ更新する → SPEC D-9
  - [x] T-5.1 `^4.6.2` → `^5.9.3`（実解決 4.9.5 → 5.9.3）。更新前の出力を退避して比較し、`dist/` は完全一致、`.d.ts` の差分は型エイリアスの保持のみで意味は不変と確認 → SPEC D-9
  - [x] T-5.2 eslint 8 / @typescript-eslint 5 のままで警告なく通ると確認。`parserOptions.project` 未使用のためバージョン警告も出ず、flat config 移行は不要だった
- [x] **T-6** パッケージの公開先を GitHub Packages から npm へ移行する → SPEC 2.2, D-6, D-15
  - [x] T-6.1 パッケージ名は `@robustive/robustive-ts` のまま、npm 上で `@robustive` スコープを取得する方針に決定（2026-09-20）→ SPEC D-6
  - [x] T-6.2 GitHub Packages 版は廃止。並行公開しないと決定（2026-09-20）→ SPEC D-6
  - [x] T-6.3 `.yarnrc.yml` から GitHub Packages 向けの `npmScopes.robustive` を削除し、`npmRegistryServer` / `npmPublishRegistry` を npm 公式に明示。`GITHUB_TOKEN` 無しで `yarn` が動くようになった
  - [x] T-6.4 `publish.yml` を更新: ワークフロー名、`registry-url` / `scope` / `env.GITHUB_TOKEN` / `permissions.packages` を削除し、publish に `YARN_NPM_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}` を付与
  - [x] T-6.5 `package.json` は `name` / `publishConfig.access: public` とも変更不要と確認。`yarn pack --dry-run` の同梱物も従来どおり
  - [x] T-6.6 README のインストール手順と、コード例4箇所の import パスを `@robustive/robustive-ts` に統一（T-2.3 もこれで解消）
  - [x] T-6.7 CLAUDE.md から `GITHUB_TOKEN` 前提の記述を削除し、公開先と CI 認証の記述を更新
  - [x] T-6.8 npm 側の受け入れ準備（利用者が実施、2026-09-22）: `@robustive` org の作成、Automation トークンの発行、GitHub への `NPM_TOKEN` 登録
  - [x] T-6.9 バージョンを 1.2.0 に設定（2026-09-22）。1.0.0 への振り直しは既存タグ `v1.0.0` との衝突により却下 → SPEC D-15
  - [x] T-6.10 `master`（16コミット）と `v1.2.0` タグを push し、publish が発火。`@robustive/robustive-ts@1.2.0` の公開を確認
  - [x] T-6.11 公開物を検証: tarball の同梱物が想定どおり（dist / types / README / LICENSE / package.json）、`main` `module` `types` が正しく、実際に install して import した export 9件と `SwiftEnum` の動作を確認
  - [x] T-6.12 GitHub Packages の旧パッケージ2件を削除（利用者が Web UI で実施、2026-09-22）。`@robustive/robustive-ts` と、当時 `--no-private` で一緒に公開されていた `@robustive/robustive-ts-express` → SPEC D-6

- [x] **T-7** `delegate.authorize` が事実上必須になっている件を決着させる → SPEC D-12
  - [x] T-7.1 「未実装なら認可なしで通す」実装修正を選択（2026-09-20）→ SPEC D-12
  - [x] T-7.2 `Scenario#authorize` の throw を `return true` に変更。テストを新挙動に書き換え（未実装で成功する / progress も通る / 直接呼んでも true）、README の表を optional に戻し、directive の例からは `authorize` を省いて optional であることを示した
  - [x] T-7.3 SPEC 3.3 と 5. 未決事項を改訂。挙動変更にあたるため、次のリリースは patch ではなく minor 以上を当てる旨を D-12 に明記
- [x] **T-8** eslint を flat config へ移行する → SPEC D-13
  - [x] T-8.1 eslint 8.57 → 9.39、`@typescript-eslint/*` v5 を統合パッケージ `typescript-eslint` v8 に置換。`@eslint/js` と `globals` を追加
  - [x] T-8.2 `eslint.config.mjs` を作成し `.eslintrc.js` を削除。globals を browser + node に。`lint` script は `eslint .`（除外は config の `ignores` が持つ）
  - [x] T-8.3 移行前後で同一の8件が検出されることを確認。severity は warning → error に変化（v8 recommended の既定）
  - [x] T-8.4 v8 が指摘した `const courses` を `Courses` の union 直書きに変更。ビルド後の JS は完全一致 → SPEC D-13
  - [x] T-8.5 フォーマット系ルールを `@stylistic` へ移設（2026-09-20）→ SPEC D-14
    - [x] `@stylistic/eslint-plugin` を追加し、4ルールを `@stylistic/*` に置換。検出が行・列・メッセージまで一致することを確認
    - [x] `SwitchCase: 0` を明示して、`case` を `switch` と同列に置く既存スタイルを維持
    - [x] `@stylistic` が新たに検出した既存コードの逸脱（型宣言のセミコロン漏れ9件、2スペースで書かれていた `InferScenes` / `InferDirective`）を整形。ビルド後の JS と `.d.ts` は完全一致

## マイルストーン 2: TBD

マイルストーン 1 は 2026-09-22 に完了（`@robustive/robustive-ts@1.2.0` を npm へ公開）。マイルストーン 2 として何を据えるかは未定だが、リリースに紐づく作業を先に積んである。

- [x] **T-10** GitHub Release をワークフローで自動作成する → SPEC D-16
  - [x] T-10.1 `publish.yml` に `gh release create` を追加し、`permissions` を `contents: write` に上げた
  - [x] T-10.2 `v1.2.0` の Release を手動作成（利用者が Web UI で実施、2026-09-22）。タグ push 済みのため自動化は遡らなかった。API で Latest が `v1.2.0` になったことを確認済み
  - [x] T-10.3 `v2.0.0` のタグ push で、Release が自動で作られ Latest になったことを確認（2026-12-16）
- [x] **T-9** `CHANGELOG.md` を作る → SPEC D-19
  - [x] T-9.1 書式は Keep a Changelog（2026-12-16 に決定）→ SPEC D-19
  - [x] T-9.2 2.0.0 と 1.2.0 を書いた。1.1.x 以前は書かない（2.0.0 の節は、のちに 1.3.0 の節に書き換えた → T-16）
  - [x] T-9.3 `CLAUDE.md` に「バージョンを上げるときは `CHANGELOG.md` に節を足す」を追加
  - [x] T-9.5 変更の説明は `CHANGELOG.md` が正。Release ノートは自動生成のまま → SPEC D-16, D-19
  - [x] T-9.4 「同梱しない」と決めたが、Yarn はルートの `CHANGELOG.md` を必ず同梱する（`files` では外せない）と判明。ルートに置いたまま、同梱を受け入れた。README からもリポジトリの `CHANGELOG.md` へ案内 → SPEC D-19
- [x] **T-11** シーン定義を `const` オブジェクトで書き、型は `typeof` で導く形へ切り替える → SPEC D-17, R-1, R-11
  - [x] T-11.1 方針を決定（2026-09-25）: `static scenes` は必須（破壊的変更、次は 2.0.0）、Proxy は維持して検証だけ足す（置き換えは T-12）、不正なシーン名は throw、ヘルパー名は `empty` / `withValues<T>()` → SPEC D-17
  - [x] T-11.2 SPEC を改訂: 1.3 / R-1 / R-11 / 3.2 / D-1 追記 / D-17
  - [x] T-11.3 `src/usecase.ts`: `empty` / `withValues` / `UnknownScene` を追加。`DomainRequirements` のコンストラクタ型に `static scenes` を要求し、`Robustive` の引数型 `ConsistentRequirements` で `Scenario<Z>` との一致を検査。`ScenarioFactory` / `SceneFactoryAdapter` / `ContextFactory` / `SceneFactory` の4つの Proxy にシーン名の照合を追加。`Scenario` は `new.target.scenes` が無ければ生成時に throw
  - [x] T-11.4 `src/index.ts` の export を更新（`empty` / `withValues` / `UnknownScene` / `ConsistentRequirements`）
  - [x] T-11.5 `test/fixtures.ts` を新形式へ。`test/scenes.test.ts`（12件）と `test/scenes.test-d.ts`（7件）を追加。`alternatives` は `empty` でも `{}` でも通ることを型テストで確認
  - [x] T-11.6 README と `test/readme.test-d.ts` を新形式へ。`SignIn` 定数（文字列の enum 代わり）は廃止し、`case` は文字列リテラルに
  - [x] T-11.7 `yarn lint` / `yarn test`（7ファイル・63件）/ `yarn build` を通した。`types/usecase.d.ts` に `empty` / `withValues` / `UnknownScene` と `scenes` 要求が現れることを確認
  - [x] T-11.8 PR #6 で master へマージ（2026-12-16、利用者）
- [x] **T-13** 文字列の名前から `Usecase` を作る `Robustive#usecaseFrom` を足す → SPEC D-18, R-12
  - [x] T-13.1 方針を決定（2026-12-16）: 2.0.0 だけに入れる、型は分けない、ライブラリは作るだけ（委譲には何も足さない）、見つからなければ `undefined`、名前は `usecaseFrom` → SPEC D-18
  - [x] T-13.2 SPEC を改訂: R-12 / 3.3 / D-18
  - [x] T-13.3 `src/usecase.ts` に実装（`UsecaseFrom` 型、`createUsecase` に生成を寄せて `ScenarioFactory` と共用）。`test/usecaseFrom.test.ts`（25件）と `test/usecaseFrom.test-d.ts`（4件）を追加
  - [x] T-13.4 README に使い方と、利用側が受け持つこと（`directive` を捨てる、など）を書き、`test/readme.test-d.ts` に写した
  - [x] T-13.5 `yarn lint` / `yarn test`（9ファイル・92件）/ `yarn build` を通した
  - [x] T-13.6 robustive-java への返事と、利用側の置き換え手順を `docs/handoff/usecase-from.md` に書いた。利用側のリポジトリは直していない
  - [x] T-13.8 `keys` / `typeGuards` / `usecaseFrom` という名前のドメインを拒否する（2026-12-16 に追加）。実行時は `ReservedDomainName` を throw、型は `ConsistentRequirements` で拒否。`yarn lint` / `yarn test`（9ファイル・97件）/ `yarn build` を通した → SPEC D-18, R-13
  - [x] T-13.7 PR #6 で master へマージ（2026-12-16）
- [x] **T-14** v2.0.0 をリリースする（**のちに取り消した** → T-16, SPEC D-20）→ SPEC D-6, D-16, D-19
  - [x] T-14.1 `package.json` の version を 2.0.0 にし、`CHANGELOG.md` に 2.0.0 の節を書いた（2026-12-16、利用者の指示）
  - [x] T-14.2 `yarn lint` / `yarn test` / `yarn build` / `yarn pack --dry-run` を通した
  - [x] T-14.3 `feature/scenes-as-values` を push し、master への PR を作った
  - [x] T-14.4 PR #6 をマージ（利用者、2026-12-16）
  - [x] T-14.5 master（`a33af7f`）に `v2.0.0` タグを打って push（利用者、2026-12-16）
  - [x] T-14.6 公開を確認: publish ワークフローは全ステップ成功。npm の `latest` は 2.0.0。GitHub Release `v2.0.0` が自動で作られ Latest になった。npm レジストリへの反映は、ワークフローの完了からおよそ3分かかった（直後は 1.2.0 のままに見える）
- [x] **T-15** `usecaseFrom` が返す Usecase を、キャストなしで使えるようにする（利用側 prototype-boilerplate からの要望、2026-12-16）→ SPEC D-18
  - [x] T-15.1 原因を特定: 返り値の `Usecase<R, NOCARE, NOCARE>` では、シーンが `Scenes`、指示が `unknown` に落ち、型を持つ委譲を `set` に渡せず、結果も利用側の型に入らなかった
  - [-] T-15.2 型引数が `NOCARE` のとき `NOCARE` を返すように中心の型を直す案。実装したが、`IsAny` が多くの型に付くのを避けるため取り消した（2026-12-16、利用者の判断）
  - [x] T-15.3 返り値を全ユースケースの和（`AllUsecasesOverDomain<R>`）に変え、委譲を作る総称の関数（`DelegateProvider<R>`）を7つめの引数で受け取る形にした。中心の型は変えていない → SPEC D-18
  - [x] T-15.4 `test/usecaseFrom.test-d.ts` を、シーンと指示が違うユースケースを混ぜた要求定義で書き直した。`test/usecaseFrom.test.ts` に `delegateProvider` の3件を追加。prototype-boilerplate のハンドラの写しでも、キャスト無しで通ることを確認
  - [x] T-15.5 README、`docs/handoff/usecase-from.md`、`CHANGELOG.md` を書き換えた
- [x] **T-16** 2.0.0 を取り消し、1.3.0 として出し直す → SPEC D-20
  - [x] T-16.1 方針を決定（2026-12-16、利用者）: 利用者がひとりなので、破壊的変更を含むが 1.3.0 として出す。2.0.0 は取り消す
  - [x] T-16.2 `npm unpublish @robustive/robustive-ts@2.0.0`（利用者、2026-12-16）。レジストリの `versions` が 1.2.0 だけ、`latest` が 1.2.0 に戻ったことを確認
  - [x] T-16.3 `package.json` を 1.3.0 にし、`CHANGELOG.md` の 2.0.0 と 2.0.1 の節を 1.3.0 の節にまとめた。SPEC に D-20 を追加
  - [x] T-16.4 `yarn lint` / `yarn test`（9ファイル・104件）/ `yarn build` を通し、PR #7 を作り直した
  - [x] T-16.5 PR #7 をマージ（利用者、2026-12-16）
  - [x] T-16.6 git のタグ `v2.0.0` と GitHub Release `v2.0.0` を削除（利用者、2026-12-16）。リモートにも手元にも残っていないことを確認
  - [x] T-16.7 master（`4437b85`）に `v1.3.0` タグを打って push（利用者、2026-12-16）
  - [x] T-16.8 公開を確認: publish ワークフローは成功。npm の `versions` は 1.2.0 と 1.3.0、`latest` は 1.3.0。GitHub Release `v1.3.0` が自動で作られ Latest になった。npm への反映は、今回もワークフローの完了から2〜3分かかった
- [x] **T-17** 委譲を包む土台のクラス `ScenarioDelegateWrapper` を足し、1.4.0 にする（robustive-java からの提案、2026-12-16）→ SPEC D-21, R-14
  - [x] T-17.1 提案（robustive-java の `docs/handoff/to-robustive-ts-delegate-wrapper.md`）を読み、未検証とされていた型（包んだ委譲を返す `DelegateProvider`）がキャストなしで通ることを写しで確認
  - [x] T-17.2 方針を決定（2026-12-16、利用者）: クラスで入れる、中の委譲は継いだ側に見せない、版は 1.4.0（いったん 1.3.1 を検討したが 1.4.0 に戻した）
  - [x] T-17.3 SPEC に R-14 と D-21 を追加、3.3 に追記
  - [x] T-17.4 `src/usecase.ts`: 委譲にメソッドが無いときの動きを `delegateNext` / `delegateAuthorize` / `delegateComplete` にまとめ、`Scenario` と `ScenarioDelegateWrapper` の両方が通るようにした（`Scenario` の動きは変えていない）。`src/index.ts` から export
  - [x] T-17.5 `test/delegateWrapper.test.ts`（17件）と `test/delegateWrapper.test-d.ts`（6件）を追加。`authorize` を中へ回さず `true` を返すよう壊すと5件、`complete` を消すと型テストを含めて落ちることを確認
  - [x] T-17.6 README に "Wrap a delegate" の節（`test/readme.test-d.ts` にも同じ例）、`CHANGELOG.md` に 1.4.0 の節、`package.json` を 1.4.0、`docs/handoff/scenario-delegate-wrapper.md` に robustive-java への返事
  - [x] T-17.7 `yarn lint` / `yarn test`（11ファイル・126件）/ `yarn build` を通した
  - [x] T-17.8 PR #8 を作り、利用者がマージ（2026-12-16）。利用者の指示で、master（`2bd1e7b`）に `v1.4.0` タグを打って push
  - [x] T-17.9 公開を確認: publish ワークフローは全ステップ成功。npm の `versions` は 1.2.0 / 1.3.0 / 1.4.0、`latest` は 1.4.0。GitHub Release `v1.4.0` が自動で作られ Latest になった
  - [x] T-17.10 robustive-java のセッションへ、返事（`docs/handoff/scenario-delegate-wrapper.md`）の場所と要点を知らせた（2026-12-16、利用者の指示）
- [x] **T-18** entry ごとの actor チェックを `authorize` に寄せる（Inspector と prototype-boilerplate からの提案、2026-12-18）。**1.5.0 として公開済み（2026-12-23）**
  - [x] T-18.1 2 つの提案を読み、Inspector の 5 問に回答（2026-12-18）
  - [x] T-18.2 ライブラリ側から見た Step 1 / Step 2 を `docs/proposal/v1_5_0_entry-actors-in-authorize.md` にまとめた。決まったこと（利用者、2026-12-18）: 1.5.0・breaking change 可／actor は `readonly kind` を持つ／テーブルは kind が key で、Scenario class の `static`
  - [x] T-18.3 Inspector と robustive-harness-ts の回答を受け取り、proposal の 7 節に記録（2026-12-18）
  - [x] T-18.4 未決事項を決定（利用者、2026-12-18）: Step 1 と Step 2 を両方 1.5.0／`static authorizations` は required／`isAuthorizedTo` は消す／結果の印は `unauthorized: true`。proposal の 8 節
  - [x] T-18.5 robustive-java にも問い合わせ、TS の形を止める問題が無いことを確認（proposal の 9 節）
  - [x] T-18.6 SPEC に R-15〜R-18、D-22（kind と `static authorizations`）、D-23（`authorize` の引数）、D-24（`unauthorized` hook）を書いた
  - [x] T-18.7 実装: `src/actor.ts`（`kind` を足し、`isAuthorizedTo` を消した）、`src/usecase.ts`（`Authorizations` / `AuthorizedKinds`、宣言による検査、`authorize` の 5 引数、`unauthorized` hook、`usecaseFrom` の entry 検査、`success` の `unauthorized: true`）
  - [x] T-18.8 テスト: `test/authorizations.test.ts`、`test/unauthorized.test.ts`、`test/authorizations.test-d.ts` を追加。既存の fixture とテストを `kind` と `static authorizations` に合わせた。実装を 1 か所ずつ壊して（kind を見ない／entry の列挙を見ない／途中の scene にも entry の検査を当てる／`usecaseFrom` が entry 以外も作る／goals 以外の行き先を通す／delegate の `authorize` を見ない／wrapper が `unauthorized` を渡さない）、どれもテストが落ちることを確認
  - [x] T-18.9 README（"Authorize actors" の節ほか）、`CHANGELOG.md` の 1.5.0 の節、`package.json` を 1.5.0
  - [x] T-18.10 `yarn lint` / `yarn test`（14 ファイル・210 件、型エラーなし）/ `yarn build` を通した
  - [x] T-18.10a robustive-harness-ts の 1 回目の結果（2026-12-18）: `authorizations` を足すだけで型は通り、ツールの生成コードに直す所は出なかった。指摘を受けて、`authorizations` の有無の型検査を `new Robustive(...)` の引数だけにした（`DomainRequirements` の制約から外した。宣言が 1 つ無いと 258 件のエラーに波及していた）→ SPEC D-22
  - [x] T-18.10b Inspector の結果（2026-12-18）: 44 usecase を全部移して型検査は通り、テスト 3,122 件のうち 5 件が期待値の変更を要した（どれもライブラリの誤りではなく、動きの順の違い）。指摘を受けて直した: 宣言の無い Scenario をまとめて報告（`ScenariosWithoutAuthorizations`）／`AuthorizedKinds` の `S` を entry の名前に絞る／README と CHANGELOG に、型の付いた factory にも entry の検査が当たること、`usecaseFrom` の `undefined` が「entry でない」と「名前が無い」を区別しないことを追記 → SPEC D-22
  - [x] T-18.11 Inspector と robustive-harness-ts に、ローカル（ブランチ `feature/authorizations`）で試してもらった（利用者の方針、2026-12-18）。tarball は `b35dc74`
    - Inspector: 44 usecase を移して、型検査はエラー 0、テストは 3,122 件中 3,117 件が通過（残り 5 件は D-22 のとおりの動きの違いで、期待値を変える話）。確かめていないのは、ブラウザと起動したサーバーでの動き、本物の delegate に入れた `unauthorized` hook、`progress`
    - robustive-harness-ts: 17 usecase のプロダクトの写しで型検査まで、小さな usecase 1 つで実行まで（`interactedBy` だけ）。`usecaseFrom` と `unauthorized` hook は README と CHANGELOG のとおりに動き、ツールの check と図も通った。流していないのは、`progress`、delegate の `authorize` との AND、`ScenarioDelegateWrapper`（こちらのテストが持つ）
    - prototype-boilerplate: 試し方を伝えた（2026-12-18）。結果は未着
  - [x] T-18.11a 開始のルールを変えた（Inspector の提案、利用者が決定、2026-12-18）: 開始の scene は、その kind が必ず列挙していること。どの kind も列挙していない scene は誰も始められない。`nobody: {}` と key なしは同じ動き。`usecaseFrom` は列挙された scene を作る（frontend が trigger する scene も含む。API が受ける scene の絞り込みはプロダクトの責務）→ SPEC D-22
  - [x] T-18.11b 変えた形を、Inspector、robustive-harness-ts、prototype-boilerplate に試してもらう（宣言に、frontend が trigger する scene と server の中から始める scene の書き足しが要る）
    - [x] robustive-harness-ts（`614cbe8`、2026-12-18）: 小さな usecase で、知らせたとおりに動いた。ツールの側で困る点は無い
    - [x] prototype-boilerplate（`614cbe8`、2026-12-18）: 18 usecase を全部移して、型検査・lint・build が通り、テストは 1,027 件通過・1 件失敗（権限と関係ない）。赤かった 8 本は通った。指摘を受けて、README と CHANGELOG に、backend の `unauthorized` でも scene の絞り込みが要ること、frontend でも拒否されることを書いた。型と accessor の要望 2 つは、利用者の判断待ち
    - [x] Inspector（`614cbe8`、2026-12-18）: 37 usecase の 175 scene を書き足し、`Nobody` だけ goal・ほかは reject の形が動いた。型検査はエラー 0、テストは 3,126 件中 3,120 件が通過（残り 6 件は Inspector の側の決め待ち）。指摘を受けて、README と SPEC に、API が受ける scene の絞り込みは `usecaseFrom` の前に行うことを書いた。確かめていないのは、ブラウザと起動したサーバーでの動き、`progress`
    - 要望が残っている: 開始の scene の名前を取り出す型の export（prototype-boilerplate。Inspector も同じ用途の型を自前で書いた）。利用者の判断待ち
  - [x] T-18.11c `EntriesOf` を export し、`ContextFactory` の返り値をその scene の `Context` に絞った（Inspector と prototype-boilerplate の要望、利用者が決定、2026-12-19）→ SPEC D-22、D-25
  - [x] T-18.11d `ContextFactory` の型の変更で、利用側の型検査が通るかを見てもらった（tarball `5b6b530`、2026-12-19）。3 者とも、コードを直さずに型エラー 0
    - Inspector: `vue-tsc -b --force` エラー 0、テスト 3,125 件が全部通過。`EntriesOf` で手元の型を消し、1 つの usecase で自前の factory を外せた
    - prototype-boilerplate: `tsc -b --force` エラー 0、テストは 1,035 件通過・1 件失敗（前からの、権限と関係ない 1 本）
    - robustive-harness-ts: ツールの作るコードに新しい型エラー 0。分岐の書き方（`if`、三項演算子）も通った
  - [x] T-18.11e robustive-java の依頼 2 つを入れた（利用者が決定、2026-12-21）: `recursiveWrapper` は `recursive` をちょうど 1 回呼ぶ（D-26）／実行して終わった `Usecase` に、もう一度 `interactedBy` を呼んだら reject（D-27）
  - [x] T-18.11f D-26・D-27 を入れた tarball（`ebc0afc`）を、3 者に確かめてもらった（2026-12-21）。当たる所は無かった。結果がそろったので、PR #9 へ push した
    - Inspector: 型検査・lint エラー 0、テスト 3,154 件が全部通過。確かめていないのは、ブラウザと起動したサーバーでの動き、画面（`.vue`）が同じ Usecase を取っておいて 2 回 `trigger` に渡す所が無いか
    - prototype-boilerplate: 型検査エラー 0、テストは 1,040 件通過・1 件失敗（前からの、無関係の 1 本）。`trigger` を呼ぶ所は、どれもその場で Usecase を作っている
    - robustive-harness-ts: ツールの作るコードには当たらない（読んで確認。実行はしていない）
  - [x] T-18.12 マージ、`v1.5.0` タグ。PR #9 は 2026-12-23 に利用者が squash マージした（`1a63dd5`）。`CHANGELOG.md` の日付を 2026-12-23 に直した（PR #10、`47c1495`）。利用者が master（`47c1495`）に `v1.5.0` タグを打って push
  - [x] T-18.13 公開を確認（2026-12-23）: publish ワークフローの 1 回目は、`yarn npm publish` で npm が 2FA（security key）を求めて失敗した（exit 42。build と pack までは通っていた）。`NPM_TOKEN` シークレットは同じ日に差し替えられていた。利用者がトークンを作り直して run を再実行し、2 回目で成功。タグは打ち直していない。npm の `latest` は 1.5.0、GitHub Release `v1.5.0` が自動で作られた → SPEC D-6
- [ ] **T-12** Proxy を plain object に置き換える → SPEC D-1（追記）, D-17
  - T-11 でシーン名が実行時に列挙できるようになったので、`SceneFactory` / `ContextFactory` / `ScenarioFactory` を `Object.keys(scenes[course])` から組んだ通常のオブジェクトにできる。`Robustive` / `UsecaseSelector` も `requirements` から同様に組める
  - 効果: D-1 の型注釈とクラス実装の二重管理が解消。任意キーに関数を返すことによる thenable 誤認（`then` / `toJSON` で throw する歪み）も消える
  - あわせて塞ぐ抜け（2026-12-14 に判明）: 今の Proxy は `prop in target` を先に見るので、`toString` / `constructor` / `hasOwnProperty` など `Object.prototype` にある名前はシーン名として照合されず、throw せずに継承した関数が返る。型の上では到達しないが、道の文字列などを動的に `U[d][u][course][scene]` へ通すと `UnknownScene` にならない。plain object 化するときは `Object.create(null)` で組むか、`Object.hasOwn` で引く形にして、宣言したシーン名だけが見えるようにする。それまでは、信頼できない入力は Proxy に通さず `static scenes` を `Object.hasOwn` で直接照らすこと（README に書くかは着手時に決める）
  - 関連: robustive-java-poc の `docs/handoff/ts-backend-fixes.md` 項目1（コース違いの道）の案3は T-11 で満たした。利用側の入口での照合は `prototype-boilerplate` の作業
  - 着手条件: T-11 のリリース後。API の見た目は変えないので patch / minor で出せる見込みだが、着手時に SPEC へ決定記録を足す


## 完了済み

完了したマイルストーンは丸ごとここへ移す。個別タスクの完了は移さず、上のツリーで `[x]` にしておく。ツリーが読みにくくなってから移動する。

## 気づいたこと

作業中に見つかった、今やらないが忘れたくないこと。溜まったら `docs/SPEC.md` の未決事項か正式なタスクに昇格させる。

- `README.md` と `test/readme.test-d.ts` は同じコード例を二重に持っている。型が通ることは保証されるが、内容の同期は人力。README からコードブロックを抽出して検査する形にできれば、二重管理をやめられる。
