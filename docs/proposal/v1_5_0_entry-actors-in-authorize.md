# entry ごとの actor チェックを `authorize` に寄せる: ライブラリ側から見た Step 1 / Step 2

最終更新: 2026-12-18

- 書いた所: robustive-ts（master `f506702`、公開済みの 1.4.0 のコードを読んで書いた）
- 宛先: Inspector、robustive-harness-ts（prototype-boilerplate にも関係する）
- 状態: **実装した（2026-12-18、ブランチ `feature/authorizations`。未公開）。決定は `docs/SPEC.md` の D-22〜D-24 が正。この文書は、検討の記録として残す。** 2〜3 節は回答を受ける前の案で、8 節と食い違う所は 8 節が正
- 元の文書:
  - prototype-boilerplate `docs/handoff/authorize-reject-outside-scenario.md`（`unauthorized` hook の相談）
  - Inspector `docs/handoff/entry-actors-in-authorize.md`（Step 1 / Step 2 の提案）

## 0. 決まったこと（ユーザー、2026-12-18）

| 項目 | 決定 |
|---|---|
| バージョン | 1.5.0。breaking change を含んでよい（1.3.0 と同じ扱い。利用者が限られているため） |
| actor | `readonly kind` を持つ |
| Step 2 のテーブルの形 | actor の kind を key にする（3.2） |
| Step 2 のテーブルの置き場所 | Scenes の中ではなく、Scenario class の `static`（`static scenes` と並べる） |

回答を受けたあとの決定は 8 節。

## 1. 今の動き（1.4.0）

```ts
// IScenarioDelegate
authorize?(actor: A, domain: D, usecase: U): boolean;

// UsecaseImple#interactedBy（最初に 1 回）、UsecaseImple#progress（1 step ごとに毎回）
if (!this._scenario.authorize(actor, domain, usecase)) {
    return Promise.reject(new ActorNotAuthorizedToInteractIn(actor, domain, usecase));
}
```

- delegate に `authorize` が無ければ `true`（誰でも実行できる）。
- `false` のとき、scene は 1 つも実行されず、`InteractResult` は作られず、`complete` は呼ばれない。
- `IActor<User>` が持つのは `user` と、optional な `isAuthorizedTo` / `canAccessPage` だけ。kind の概念は無い。
- ライブラリは、Usecase が「外から始められた」のか「中から始められた」のかを知らない。例外は `usecaseFrom`（名前が実行時の文字列で渡る口）だけ。

## 2. Step 1

2 つの変更を、同じバージョンで入れる。

### 2.1 `authorize` に course と scene を渡す

```ts
// IScenarioDelegate
authorize?(actor: A, domain: D, usecase: U, course: Courses, scene: string): boolean;
```

- **`course` と `scene` は required にする**（Inspector の案は optional）。
  - delegate を実装する側は、required でも壊れない。TypeScript では、引数の少ない関数を引数の多い型に代入できるので、3 引数の既存の `authorize` はそのままコンパイルが通り、そのまま動く。
  - 違いが出るのは、`authorize` を呼び出す側だけ。optional だと、`super.authorize(actor, domain, usecase)` や `scenario.authorize(actor, domain, usecase)` がコンパイルを通り、`course` と `scene` が `undefined` で届く。entry ごとのチェックが黙って外れる。required ならコンパイルエラーになる。
- 渡す値は、これから実行する scene（`currentContext`）の `course` と `scene`。
  - `interactedBy`: 最初の scene。呼ぶのは最初の 1 回だけ（今と同じ）。
  - `progress`: その step の scene。1 step ごとに呼ぶ（今と同じ）。2 step 目以降は、entry でない scene の名前が渡る。
- `false` のときの動きは、2.2 のとおり。
- 変更する箇所: `IScenarioDelegate#authorize`、`Scenario#authorize`、`ScenarioDelegateWrapper#authorize`、`interactedBy` と `progress` の呼び出し。

**required にしても防げないケース**: robustive-ts が古いバージョンのまま／手書きの wrapper が 3 引数だけ渡す。プロダクトの `authorize` は、`course` か `scene` が `undefined` なら `false` を返す（fail closed）ように書くこと。

### 2.2 `unauthorized` hook（prototype-boilerplate の案）

`authorize` が `false` を返したときの行き先（goal）を、delegate が作れるようにする。

```ts
// IScenarioDelegate（ライブラリ側の案）
unauthorized?(actor: A, course: Courses, scene: string, scenario: S): Promise<Context<Z, Directive>> | undefined;
```

```ts
// interactedBy（擬似コード）
if (authorize が false) {
    const refused = this._scenario.unauthorized(actor, course, scene);
    if (refused === undefined) {
        return Promise.reject(new ActorNotAuthorizedToInteractIn(actor, domain, usecase));   // 今のとおり
    }
    return refused.then(goal => {
        if (goal.course !== "goals") { throw … }                 // goal 以外は通さない（下の「未決」）
        return finish([this.currentContext, goal]);              // success の結果。complete も呼ぶ
    });
}
```

- hook を持たない delegate、hook が `undefined` を返したときは、今と同じ reject。**何も書かなければ、今のとおりに動く。**
- hook を呼ぶのは、`authorize` が `false` のときだけ。hook の有無で、通る／通らないは変わらない。
- 行き先を actor の kind ごとに変えるのは、引数の `actor` を見てプロダクトが行う。ライブラリは関与しない。
- `ScenarioDelegateWrapper` にも同じ method を足す（SPEC D-21 のルール。型テストが漏れを検出する）。手書きの wrapper が hook を落としても、今と同じ reject になるだけ（fail closed）。

**prototype-boilerplate の案と変えた点**: hook に `at: Context`（associated values ごと）を渡さず、`course` と `scene` の名前だけを渡す。始めようとした scene の値は、entry の validation を通っていない、外から来たままの値。渡さなければ、hook がそれを使うことは無い。`authorize` と引数が揃う。

**未決（ユーザーが決める。ライブラリ側の推奨を添える）**

| 項目 | 推奨 |
|---|---|
| hook が goals 以外の scene を返したとき | `ActorNotAuthorizedToInteractIn` で reject（権限の無い actor を本体へ進めない） |
| hook の Promise が reject したとき | 同上 |
| 結果に「権限で拒否した」印を付けるか | `success` の結果に optional な field を 1 つ足す（名前は未定）。`InteractResult` の type を 1 つ増やす形は、`switch (result.type)` を exhaustive に書いている利用側が壊れる |
| `interactedBy` の `recursiveWrapper`（transaction など）の内側で hook を呼ぶか | 外側（今の `authorize` と同じ位置） |
| `progress` での扱い | hook が返した goal を、次の context として返す |

注意: `performedScenario` は `[始めようとした scene, goal]` になり、外から来たままの値を含む。それが `complete`（ログ）に渡る。今の failure の結果も同じ。

### 2.3 Step 1 だけで、プロダクトができること

```ts
// プロダクトの delegate（Inspector の例を、fail closed に直したもの）
authorize(actor, domain, usecase, course, scene) {
    if (course === undefined || scene === undefined) return false;
    if (!actor.isAuthorizedTo(domain, usecase)) return false;
    const entry = this.endpoints?.[course]?.[scene];
    return isAllowedEntry(entry) ? entry.allows(actor) : true;
}
```

kind のチェックがライブラリの `authorize` の 1 か所に寄り、`unauthorized` hook が entry ごとの拒否にも効く。宣言の場所（権限テーブルと behavior の 2 か所）は、Step 2 まで変わらない。

## 3. Step 2

entry ごとに「どの kind の actor が始められるか」を定義に書き、ライブラリがそれをチェックする。

### 3.1 actor に `kind` を持たせる

```ts
export interface IActor<User, Kind extends string = string> {
    readonly kind: Kind;
    user: User | null;
    …
}
```

- required にする。**既存の actor は、`kind` を足すまでコンパイルエラーになる（breaking change）。**
- プロダクトの actor は discriminated union になる（`Extract<Actor, { kind: "pmo" }>` で、entry の handler が受け取る actor の型を導ける）。

### 3.2 `static authorizations`

```ts
type Authorizations<Z extends Scenes, Kind extends string> = {
    readonly [K in Kind]?: {
        readonly basics?: readonly (keyof Z["basics"])[];
        readonly alternatives?: readonly (keyof Z["alternatives"])[];
    };
};

export class AttachFileScenario extends Scenario<AttachFileScenes> {
    static readonly scenes = AttachFileScenes;
    static readonly authorizations = {
        authenticatedUser: { basics: ["システムは添付を置く"] }
        , agent: { alternatives: ["エージェントはワークログを書く"] }
        , pmo: { alternatives: ["エージェントはワークログを書く"] }
    } as const satisfies Authorizations<AttachFileScenes, ActorKind>;
}
```

- scene 名は、`scenes` に宣言した名前に、型で絞る。goals は entry にならないので、書けない。
- `Scenes`、`Context`、`withValues`、`empty`、scene を作る factory（`R.<domain>.<usecase>.basics.X`）、`keys` は、**変えない**。
- **採らなかった形**:
  - `withValues<…>().startedBy(…)`: `withValues<T>()` の戻り値の型は `T` そのもので、`Context` がそれを associated values の型として直接使っている。method を生やすには `Scenes` / `Flatten` / `Context` を作り直すことになり、`typeof XxxScenes` の中を値の型として読んでいる利用側が壊れる。
  - Scenes の中に `unauthorized:` を置く: course は 3 つ固定（SPEC D-2）で、`satisfies Scenes` が拒否する。通したとしても、4 つ目の course として `Context` に混ざる。

テーブルから導けるもの:

| 導くもの | 方法 |
|---|---|
| kind × usecase の権限 | その kind の key があるか |
| entry の一覧 | 全 kind の配列の和集合 |
| entry の handler が受け取る actor の型 | 「その scene を含む kind」を型で逆引きし、`Extract<Actor, { kind: K }>`（`as const` で literal 型を残すことが条件） |

### 3.3 ライブラリが行うチェック（案）

`authorizations` を持つ Scenario について、default の `authorize` を次のとおりにする。

```ts
// 擬似コード
const authorizedByTable = (authorizations, actor, course, scene): boolean => {
    if (!hasOwn(authorizations, actor.kind)) return false;                    // (1) usecase 単位: その kind の key が無ければ拒否
    const isEntry = Object.values(authorizations).some(a => a[course]?.includes(scene));
    if (!isEntry) return true;                                                // (2) entry でない scene は、(1) だけ
    return authorizations[actor.kind][course]?.includes(scene) ?? false;      // (3) entry は、その kind が列挙されているときだけ
};
```

- (2) が要る理由: frontend が始める scene（例: `ユーザはファイルを添付する`）や、server の中から始める scene は、entry として列挙されない。これらを (3) で拒否すると、正当な開始まで止まる。`progress` の 2 step 目以降も、ここを通る。
- delegate が `authorize` を実装しているときは、**テーブルのチェックと AND を取る**（delegate がテーブルの拒否を覆せない）案。

### 3.4 `usecaseFrom` が entry 以外を作らない（案）

ライブラリが「外から始めた」と言えるのは `usecaseFrom` だけなので、entry でない scene を外から始めさせないチェックは、ここに置く。

```ts
// usecaseFrom の中。4 つの名前の照合のあと、Usecase を作る前
if (authorizations !== undefined && !isEntry(authorizations, course, scene)) { return undefined; }
```

```ts
R.usecaseFrom("attachment", "attachFile", "basics", "システムは添付を置く", body);       // Usecase
R.usecaseFrom("attachment", "attachFile", "basics", "ユーザはファイルを添付する", body);  // undefined（名前が無いときと同じ）
```

型の付いた factory（`R.attachment.attachFile.basics.X(values)`）では、このチェックはできない。frontend の開始、server 内部からの開始、プロダクトが自前で振り分けた外部リクエストが、同じ呼び出しになるため。

### 3.5 未決

| 項目 | 選択肢 |
|---|---|
| `authorizations` を required にするか | (a) optional: 無い Scenario は今のとおり（delegate の `authorize`、無ければ誰でも）。書き忘れると開く。(b) required: 全 Scenario に書くまでコンパイルエラー。書き忘れが無い |
| `authorizations` が無い Scenario を `usecaseFrom` で作れるか | (a) 作れる（今のとおり）。(b) 作れない（breaking。prototype-boilerplate は、テーブルを書くまで全部 `undefined`） |
| entry でもある scene に、flow の途中（`progress`）で到達したとき | (3) で拒否されうる。それでよいか |
| `unauthorized` の行き先を static のテーブルにも書くか | goal に associated values や directive（HTTP status など）が要るなら、名前だけのテーブルでは作れない。実行は Step 1 の hook（関数）のままにし、static のテーブルは図のためだけに置くか、置かないか |
| `actor.isAuthorizedTo(domain, usecase)` | テーブルから導けるので、不要になる。残すか、消すか |

## 4. breaking change の一覧（1.5.0）

| 変更 | 壊れるもの | 直し方 |
|---|---|---|
| `authorize` の `course`、`scene` が required（Step 1） | `authorize` を 3 引数で**呼び出している**コード（`ScenarioDelegateWrapper` の subclass の `super.authorize(…)`、`scenario.authorize(…)` の直接呼び出し）。**実装している側は壊れない** | 5 引数を渡す |
| `IActor` に `kind` が required（Step 2） | すべての actor class | `readonly kind` を足す |
| `usecaseFrom` が entry 以外を作らない（Step 2） | `authorizations` を持つ Scenario で、entry でない scene を `usecaseFrom` で作っていたコード | entry として列挙するか、型の付いた factory で作る |

`unauthorized` hook は追加だけで、既存のコードの動きは変わらない。

## 5. 訊きたいこと

### Inspector へ

1. `authorize` を 3 引数で**呼び出している**箇所はあるか（wrapper の `super.authorize`、`scenario.authorize` の直接呼び出し、テスト）。required にすると、そこがコンパイルエラーになる。
2. actor は、今 `kind` に相当するものを持っているか（`isAuthenticatedUser` / `isAgent` / `isPmo` は、何を見て判定しているか）。`readonly kind` を足すのに、障害はあるか。kind の一覧（`nobody` を含めて）は何か。
3. 3.2 の形（kind が key、course ごとに scene 名の配列）で、11 個の usecase の `allowedOnly` と権限テーブルを書き直せるか。書けないケース（kind だけでは決まらない条件、例えば「自分の conversation だけ」）はあるか。
4. 3.3 の (2)（entry でない scene は usecase 単位のチェックだけ）で、今より緩くなる箇所はあるか。frontend と backend が同じ Scenario class を使う前提で、frontend が始める scene は entry として列挙しない、という理解でよいか。
5. `usecaseFrom` を使っているか（Usecase API の handler、`pmo/internalUsecaseApi.ts`）。3.4 のチェックをライブラリに置くと、今の自前のチェック（`endpoints` を引く）は消せるか。
6. `unauthorized` hook に `at: Context` ではなく `course` と `scene` の名前だけが渡る形で、行き先を作れるか（行き先に、始めようとした scene の値が要るケースはあるか）。
7. 3.5 の未決のうち、Inspector として希望があるもの（特に、`authorizations` を required にするか）。

### robustive-harness-ts へ

1. 3.2 の `static authorizations`（class の static、object literal、`as const satisfies …`、scene 名は文字列の配列）を、定義から読めるか。actor → entry の線を描けるか。scene 名を `keys` の定数で書いた場合はどうか。
2. kind が key の形と、scene が key の形（`{ basics: { システムは添付を置く: ["authenticatedUser"] } }`）で、読みやすさに差はあるか。ライブラリはどちらでも実装できる。
3. `unauthorized` の行き先（entry → goal）を図に出すには、何を読むのがよいか。候補: (a) プロダクトの behavior の中のテーブル（prototype-boilerplate の案）、(b) Scenario class の static のテーブル（名前だけ）、(c) 定義の `@next`。ライブラリが実行に使うのは delegate の hook（関数）で、(b) は図のためだけになりうる。
4. `scaffold` は、「actor の kind を替えて、entry から始める」経路を、`authorizations` から列挙できるか。
5. Java 版（robustive-java）は、権限が無いとき failure の結果を返して `complete` を呼ぶ。TS の `unauthorized` hook と形が違う。ツールとして、揃えてほしい点はあるか。

## 6. 確かめていないこと

- この文書のコードは、どれも書いただけで、コンパイルも実行もしていない。特に、3.2 の `Authorizations` 型（scene 名の絞り込み）、entry の handler の actor 型の逆引き、`IActor<User, Kind>` が既存の型（`IScenarioDelegate`、`InteractResult` の `A extends IActor<NOCARE>`）と整合するか。
- Inspector と prototype-boilerplate のコードは、元の 2 つの文書の引用でしか読んでいない。
- 確かめたのは、robustive-ts の今のコード（`src/usecase.ts`、`src/actor.ts`）: `authorize` の呼び出し位置（`interactedBy` は最初の 1 回、`progress` は毎 step）、`withValues` の戻り値の型、course が 3 つ固定であること、`usecaseFrom` の照合の順。

## 7. 回答

### 7.1 robustive-harness-ts（2026-12-18 受領。ツールは origin/main `10c613f`）

ツールの reader（`src/read/scenes.ts`、`src/read/code.ts`）を読んだ上での回答。`static authorizations` を読む部分は未実装なので、「読める」は構文からの見立て。ツール側の仕様変更は、先方のユーザーの判断が要る。

| 問 | 回答 |
|---|---|
| 1. `static authorizations` を読めるか | 今は読んでいない（reader は `export const XxxScenes = {…} satisfies Scenes` だけを見ていて、Scenario class は見ていない）。3.2 の形なら、型チェック無しに構文だけで読める。**条件: object literal そのものであること**（spread、computed key、関数で作ったテーブル、別ファイルから import した値は読めない）。`static scenes = XxxScenes` も identifier そのものであること。scene 名は文字列 literal のほうが確実（`K.名前` / `K["名前"]` の形も読める） |
| 2. kind が key か、scene が key か | ツールには差が無い。差が出るのは人の読み方と diff（scene が key なら entry を足す diff が 1 行。kind が key なら usecase 単位の権限が見やすい） |
| 3. `unauthorized` の行き先を何から読むか | **(c) 定義の `@next` と、(a) behavior のテーブルの組で足りる。(b) static のテーブルは、図のためには不要**（同じことを 3 か所に書くことになる）。(a) の条件: プロダクトの書き方が scene を key にしたテーブルで、delegate の hook は `table[course]?.[scene]?.(actor)` と引くだけにすること。hook の中で `switch` / `if` で scene を見分けると読めない。hook が名前（`course`、`scene`）を受け取る形は、この引き方に合う |
| 4. `scaffold` が経路を列挙できるか | 今は数えていない。テーブルがあれば数えられるが、足りないものが 2 つ: (i) **kind の全一覧**（テーブルに出てこない kind、例えば `nobody` が落ちる。`ActorKind` の union を決まった場所から読むか、設定に書く）、(ii) 拒否された kind がどの goal に着くか（hook は関数なので、「X からは goal A か B」までしか分からない） |
| 5. Java 版と揃えてほしい点 | 実行の形（hook か結果か）は揃っていなくてよい。揃えてほしいのは、(i) **Java でも、権限の拒否を scenario の中の goal で終えられること**（今のままだと、同じ定義で TS は check が通り、Java は「コードが進まない」になる）、(ii) 行き先を書く場所が scene ごとに決まっていること。`authorizations` も、Java 側に同じ内容が要る（object literal なら、中立の形へ運べる） |

未決事項へのツールからの意見:

- 2.2「hook が goals 以外を返したら reject」に賛成。結果の印は、ツールには不要。`performedScenario` が `[始めようとした scene, goal]` になるのは、テストの経路と合う。
- `withValues<…>().startedBy(…)` と Scenes の中の `unauthorized:` を採らなかったのは、ツールにも都合がよい。

ツール側で決めが要る点（ライブラリの形が決まったら、先方へ知らせる）:

- kind の文字列から、図の actor 名への対応（今は scene 名の主語と `@actor` から出している）。
- entry が system 主語の scene のときの描き方（robustness 図では、actor は boundary にだけ触れる）。
- `scaffold` は今、プロダクトの権限テーブル（`src/domain/actors/usecaseAuthorization.ts`）に不足行を差し込み、Java 用の `UsecaseAuthorization` も同じテーブルから作っている。**3.5 の「`isAuthorizedTo` を残すか消すか」と、テーブルの正が `static authorizations` に移るかで、この仕組みを作り直すことになる。**

### 7.2 Inspector（2026-12-18 受領）

Inspector の今のコードを grep と読みで確かめた上での回答。proposal のコードを当てて、コンパイルや実行はしていない。**1.5.0 の breaking change で、Inspector が詰まる箇所は見つからなかった。**

| 問 | 回答 |
|---|---|
| 1. `authorize` を 3 引数で呼び出している箇所 | 無い（`.authorize(` の呼び出しは、製品コードにもテストにも 0 件。`super.authorize` も、`ScenarioDelegateWrapper` の subclass も、手書きの wrapper も無い）。required で困らない。`progress` も使っていない（全部 `interactedBy`） |
| 2. actor の kind | 今は持っていない。判定は class の一致（`actor.constructor === Agent`。`instanceof` ではない）。kind は 5 つ: `nobody` / `authenticatedUser` / `agent` / `service` / `pmo`（権限テーブルの列名と同じ）。`readonly kind` を足すのに障害は無い |
| 3. 3.2 の形で書き直せるか | 書ける。`allowedOnly` の引数は kind の判定だけで、4 通り（`isAuthenticatedUser` 26、`isAgent, isPmo` 18、`isPmo` 4、`isAgent` 2。数は entry の数）。kind 以外の条件（自分の conversation だけ、など）は entry の handler の中でデータを見て拒否していて、テーブルには移さない |
| 4. 3.3 (2) で緩くなる箇所 | 無い。frontend が始める scene は entry に列挙しない、という理解で合っている |
| 5. `usecaseFrom` を使っているか | 2 か所（`robustiveHandler.ts`、`pmo/internalUsecaseApi.ts`）。3.4 が入れば、「entry のテーブルに無い scene は 404」の自前チェックは消せる |
| 6. hook に名前だけ渡す形 | 作れる。賛成。行き先に、始めようとした scene の値が要る場面は無い |

3.5 と 2.2 の未決事項への希望:

| 項目 | Inspector の希望 |
|---|---|
| `authorizations` を required にするか | **required**。書き忘れると開く、を型で止めたい（移行は 44 usecase） |
| `authorizations` が無い Scenario を `usecaseFrom` で作れるか | required なら問いが消える。optional にするなら、作れない（fail closed） |
| entry でもある scene に、flow の途中で到達したとき | **拒否しない。entry のチェックは、開始の scene だけ**（下の注意 1） |
| `unauthorized` の行き先を static のテーブルにも書くか | 置かなくてよい。実行は hook、行き先の正は定義の `@next` |
| `actor.isAuthorizedTo` | テーブルから導けるなら、消してよい。`canAccessPage` は使っているので残してほしい |
| 権限で拒否した印 | `success` の結果に optional な field を足す形に賛成（metrics で `denied` を数え続けたい） |
| hook が goals 以外を返した／reject した | 推奨のとおり（reject） |

ライブラリへの注文・注意:

1. **途中で entry に到達する flow がある。** agent の entry（`エージェントは…`）の本体は、`authenticatedUser` だけの entry でもある system の scene（`システムは…`）へ進む。Inspector は `interactedBy` だけなので、チェックが最初の 1 回なら当たらないが、`progress` で毎 step (3) を当てると止まる。
2. **`nobody` の key。** 今の権限テーブルは 44 行中 34 行が `nobody: true`。多くは、server の entry が 401 を返すために開けてある。3.3 (1)（key が無ければ拒否）に移すとき、Inspector は「`nobody` の key を残す（entry は空）」か「key を消して、frontend の delegate の `unauthorized` hook でサインインの goal を出す」を選ぶ。**frontend の delegate でも `unauthorized` hook が呼ばれること**（frontend と server で同じ動き）を確かめたい。
3. **`{ authenticatedUser: {} }`（key はあるが entry が 1 つも無い）を書けること。**
4. **`authorizations` を持つ Scenario では、`usecaseFrom` が goals の scene を作らない、と明記してほしい**（今は goals も作るので、Inspector は course が `goals` なら 404 にしている）。
5. **kind の文字列だけで通すなら、「actor はプロダクトが作ったものだけが渡る」という前提を文書に書いてほしい**（今の class 一致の判定は、外から来た object に `kind: "pmo"` と書いてあっても通さない）。

### 7.3 回答を受けた、ライブラリ側の見立て

- 注意 2〜4 は、3.2〜3.4 の案のままで満たせる。hook はライブラリが frontend / server を区別しないので、どちらの delegate でも呼ばれる。course の key は optional なので `{ authenticatedUser: {} }` は書ける。entry は basics / alternatives にしか書けないので、`authorizations` を持つ Scenario では `usecaseFrom` は goals を作らない。実装するときに、それぞれテストを置く。
- 注意 1 は、3.3 の案を変える必要がある: **(3) の entry チェックは、開始の scene にだけ当てる。** `interactedBy` は最初の 1 回だけなのでそのまま。`progress` は、Usecase を作った時点の scene についてだけ (3) を当て、2 step 目以降は (1) だけにする。
- 注意 5 は、SPEC と README に前提として書く。
- 2 者の回答が揃った項目: `unauthorized` の行き先の static テーブルは置かない／hook は名前だけ受け取る／goals 以外は reject／結果の印は `success` に optional な field。
- 残る決め（ユーザー）: `authorizations` を required にするか（Inspector は required を希望。prototype-boilerplate も全 Scenario に書くことになる）／`isAuthorizedTo` を消すか（robustive-harness-ts の `scaffold` の作り直しに関わる）／結果の印の field 名／Step 1 と Step 2 を同じバージョンで出すか。

## 8. 決定（ユーザー、2026-12-18。2 者の回答を受けて）

| 項目 | 決定 |
|---|---|
| リリース | **Step 1 と Step 2 を、両方 1.5.0 で出す** |
| `static authorizations` | **全 Scenario で required**（無い class は、`Robustive` の requirements として型で拒否し、実行時も拒否する） |
| `IActor#isAuthorizedTo` | **1.5.0 で消す**。`canAccessPage` は残す |
| 結果の印 | `success` の結果に optional な **`unauthorized: true`** |
| `authorize` の `course`、`scene` | required（2.1 のとおり） |
| `unauthorized` hook の引数 | `course` と `scene` の名前だけ（2.2 のとおり） |
| hook が goals 以外を返した／reject した | `ActorNotAuthorizedToInteractIn` で reject |
| `unauthorized` の行き先の static テーブル | 置かない（行き先は、定義の `@next` とプロダクトの behavior のテーブル） |
| entry のチェック（3.3 の (3)） | **開始の scene にだけ当てる**。flow の途中で entry でもある scene に到達しても、拒否しない（7.2 の注意 1） |

決定に伴って、2〜3 節から変わる点:

- 3.5 の「`authorizations` が無い Scenario を `usecaseFrom` で作れるか」は、required になったので問いが消える。
- `authorizations` を持つ（= すべての）Scenario で、`usecaseFrom` は entry の scene だけを作る。goals の scene は作らない。
- `isAuthorizedTo` を消すので、4 節の breaking change に「`IActor#isAuthorizedTo` を実装・呼び出しているコード」が加わる。robustive-harness-ts の `scaffold`（プロダクトの権限テーブルへの行の差し込み、Java 用テーブルの生成）は、`static authorizations` を正として作り直すことになる。
- kind の全一覧（`ActorKind` の union）を、robustive-harness-ts が読める場所に置く必要がある（7.1 の問 4）。置き場所は未定。

実装で確かめること（6 節の未検証の項目）: `Authorizations` 型で scene 名を絞れるか／`IActor<User, Kind>` が既存の型と整合するか／required を `ConsistentRequirements` で検査できるか。型が成り立たなければ、形を見直してユーザーに確認する。

## 9. robustive-java の見立て（2026-12-18 受領。Java は `0f9a762`、proposal は `10979c5`）

コードを読んだ上での見立てで、決定ではない。Java の公開の型を変えるかは、先方のユーザーが決める。**TS の形を止める問題は見つかっていない。**

| 問 | 回答 |
|---|---|
| 1. 権限の拒否を goal で終えられるか | 応えられる見込み。`ScenarioDelegate` に `default Context<S, D> unauthorized(String course, String sceneName, Actor actor, Scenario<S, D> scenario) { return null; }` を足す案。goal を返したら印つきの `Success` で `complete` を呼ぶ。hook が名前だけを受け取る形は Java に合う |
| 2. `authorizations` と `kind` | 受け取る形に困る所は無い（`{ authenticatedUser: {} }` も表せる）。置き場は 2 案: (i) ライブラリの `Actor` に `String kind()` を足す（TS と同じ）、(ii) ライブラリは kind を知らず、生成物の `authorize` がテーブルを引く。Java は kind を文字列の型で絞れないので、(ii) 寄り。どちらでも動きは TS と同じにできる |
| 3. entry のチェックの場所 | 生成物の `R` の `usecaseFrom` は domain と usecase だけで振り分け、course と scene は実行時に delegate の `entry` が確かめる（知らない名前は `Failure(NoSuchScene)`）。entry でない scene は、今でも外から始められない。TS との違いは「作る時点の `undefined`」ではなく「実行時の failure」になること |
| 4. 名前と意味 | `unauthorized`、`authorizations`、`kind`、結果の印は、そのまま揃えられる |

**TS と揃えられない点が 1 つ: `performedScenario` が `[X, Y]` にならない場合がある。** Java の scene は型の付いた record で、外から来た生の値からは、delegate の `entry` が validation したあとにしか作れない。`authorize` は `entry` の前なので、entry から始めて拒否された時点では、X の名前はあっても X の `Context` が無い。先方の勧めは、並びを `[Y]` だけにし、始めようとした名前を結果とは別に持つ形（`entry` を先に呼ぶ形は、権限の無い相手に validation が先に走るので勧めない）。型の付いた factory から始めたときは `[X, Y]` にできる。

- TS 側で書くこと: 「`performedScenario` は `[始めようとした scene, goal]`」と約束するとき、Java で entry から始めた場合は別、と添える。
- robustive-harness-ts に確かめること（先方から）: Java で、並びが `[Y]`（＋始めの名前）でも check が通る形にできるか。
- hook が無いときの違い（TS は reject して `complete` を呼ばない、Java は `Failure(NotAuthorized)` で `complete` を呼ぶ）は、今のまま残る。

## 10. 実装して分かったこと（2026-12-18）

6 節と 8 節で「実装で確かめる」としていた 3 点は、どれも成り立った。

- `Authorizations<Z, Kind>` で、scene 名と kind を絞れる。`satisfies` を付ければ `as const` は要らない（literal 型が残る）。scene の無い course（`empty`）には何も書けない。
- `IActor<User, Kind extends string = string>` は、既存の型（`A extends IActor<NOCARE>`）と整合する。`readonly kind = "pmo"` と書いた class の `kind` は literal 型になり、`Extract<Actor, { kind: "pmo" }>` で絞り込める。
- `static authorizations` が無い Scenario と、`scenes` に無い scene 名を列挙した Scenario を、`ConsistentRequirements` が型で拒否する（`satisfies` を付け忘れても止まる）。

proposal から変えた点・足した点:

- `Scenario#authorize(actor, domain, usecase, course, scene)` は、「その scene から始める場合」の判定（宣言と delegate の AND）を返す。flow の途中かどうかは Usecase だけが知っているので、`progress` の 2 step 目以降の判定は Usecase の中で行う。
- 宣言は、Scenario のインスタンスの外（`WeakMap`）に持つ。サブクラスがインスタンスに同名のプロパティを生やしても、差し替わらない。
- `unauthorized` hook が goals 以外を返した／reject した／throw したときの `ActorNotAuthorizedToInteractIn` は、原因を `cause` に持つ。
- `AuthorizedKinds<T, C, S>` を公開した（entry を始められる kind の union を、宣言の型から導く）。

## 11. 試してもらって変えたこと（2026-12-18）

Inspector と robustive-harness-ts がローカルで試したあと、Inspector から届いた提案を、利用者が採用した。正は `docs/SPEC.md` の D-22。

- **開始の scene は、その kind が必ず列挙していること。** 8 節までは「どの kind も列挙していない scene は、kind の key があれば始められる」（frontend が trigger する scene は列挙しない前提）だった。
- 変えた理由:
  1. 開始の scene を書き忘れると、key を持つ kind の誰でも始められた（開く側に倒れる）。
  2. `nobody: {}` と key なしで、止まる場所が変わった（前者は frontend の scene を始められて backend で拒否、後者は frontend で止まる）。
  3. Standalone 型のプロダクトには「外から届く scene」が無いので、宣言が key だけになり、scene ごとの検査が働かなかった。
- entry の意味は「外から始められる scene」から「その kind が usecase を始められる scene」に変わる。frontend が trigger する scene、backend が外から受ける scene、server の中から始める scene を、すべて書く。
- `usecaseFrom` は、列挙された scene を作る（実装は変えていない）。frontend が trigger する scene も作るようになるので、API が受ける scene の絞り込みは、プロダクトが持つ（`endpoints` のテーブル）。宣言に「外から届く」印を足す案は採らなかった。optional な欄として、あとから足せる。
- key だけの kind（`{ service: {} }`）は書けるが、key が無いのと同じで、何も始められない。
