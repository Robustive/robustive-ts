import { describe, expectTypeOf, it } from "vitest";
import { Authorizations, AllUsecasesOverDomain, Context, DelegateProvider, empty, InferDirective, InferScenes, IScenarioDelegate, Robustive, Scenario, Scenes, StringKeyof, UsecaseFrom, withValues } from "../src/index.js";
import { Requirements, requirements, SignInScenario, SignInScenes, User, signInAuthorizations } from "./fixtures.js";

/** usecaseFrom の型（→ docs/SPEC.md D-18）。名前は string、associated values は unknown で受ける。 */
const R = new Robustive<Requirements>(requirements);

describe("usecaseFrom の型", () => {
    it("Robustive のインスタンスが UsecaseFrom を持つ", () => {
        expectTypeOf(R.usecaseFrom).toEqualTypeOf<UsecaseFrom<Requirements>>();
    });

    it("名前は任意の string、associated values は unknown、id は省ける", () => {
        const [domain, usecase, course, scene]: string[] = "authentication/signIn/basics/userInputs".split("/");
        const body: unknown = JSON.parse("{}");

        expectTypeOf(R.usecaseFrom).toBeCallableWith(domain, usecase, course, scene);
        expectTypeOf(R.usecaseFrom).toBeCallableWith(domain, usecase, course, scene, body);
        expectTypeOf(R.usecaseFrom).toBeCallableWith(domain, usecase, course, scene, body, "id-1");
    });

    it("どのユースケースになるかは実行時に決まるので、全ユースケースの和と undefined を返す", () => {
        const usecase = R.usecaseFrom("authentication", "signIn", "basics", "userInputs");

        expectTypeOf(usecase).toEqualTypeOf<AllUsecasesOverDomain<Requirements> | undefined>();
    });
});

/**
 * シーンと指示の型が違うユースケースを混ぜて、委譲と結果に型が付くことを見る。
 * 全部が同じシーン定義だと、型が食い違う問題が見えない（→ docs/SPEC.md D-18 の経緯）。
 */
const ListScenes = {
    basics: { open: withValues<{ page: number }>() }
    , alternatives: empty
    , goals: { listed: withValues<{ items: string[] }>() }
} satisfies Scenes;
type ListScenes = typeof ListScenes;
type ResponseDirective = { case: "responseWith"; statusCode: number } | { case: "startSession"; accountId: string };

class ListScenario extends Scenario<ListScenes, ResponseDirective> {
    static readonly scenes = ListScenes;
    static readonly authorizations = { user: { basics: ["open"] } } satisfies Authorizations<ListScenes>;
}

class RespondingSignInScenario extends Scenario<SignInScenes, ResponseDirective> {
    static readonly scenes = SignInScenes;
    static readonly authorizations = signInAuthorizations;
}

const mixed = {
    authentication: { signIn: RespondingSignInScenario, plainSignIn: SignInScenario }
    , messaging: { list: ListScenario }
};
type Mixed = typeof mixed;
const M = new Robustive<Mixed>(mixed);

/** 利用側の、ユースケースごとの型を持つ表と委譲に見立てたもの。 */
type Behavior<Z extends Scenes, V> = (to: Context<Z, V>) => Promise<Context<Z, V>>;
type Behaviors = {
    [D in StringKeyof<Mixed>]: {
        [U in StringKeyof<Mixed[D]>]: () => Behavior<InferScenes<Mixed, D, U>, InferDirective<Mixed, D, U>>
    }
};
declare const behaviors: Behaviors;

class TypedDelegate<Z extends Scenes, V> implements IScenarioDelegate<Z, V> {
    constructor(private readonly behavior: Behavior<Z, V>) {}

    next<A, S extends Scenario<Z, V>>(to: Context<Z, V>, _actor: A, scenario: S): Promise<Context<Z, V>> {
        void scenario.keys.basics;
        return this.behavior(to);
    }
}

const delegateProvider: DelegateProvider<Mixed> = <D extends StringKeyof<Mixed>, U extends StringKeyof<Mixed[D]>>(domain: D, usecase: U) =>
    new TypedDelegate<InferScenes<Mixed, D, U>, InferDirective<Mixed, D, U>>(behaviors[domain][usecase]());

describe("usecaseFrom の delegateProvider", () => {
    it("ユースケースごとの型を持つ委譲を、キャストなしで渡せる", () => {
        expectTypeOf(M.usecaseFrom).toBeCallableWith("messaging", "list", "basics", "open", { page: 1 }, undefined, delegateProvider);
    });

    it("1つのユースケース専用の委譲を返す関数は、ほかのユースケースに合わないので拒否する", () => {
        const onlyForList = () => new TypedDelegate<ListScenes, ResponseDirective>(behaviors.messaging.list());

        // @ts-expect-error どのユースケースにも合う委譲を返さなければならない
        M.usecaseFrom("messaging", "list", "basics", "open", { page: 1 }, undefined, onlyForList);
    });

    it("和の型の set には、1つのユースケース専用の委譲を渡せない（だから delegateProvider を使う）", () => {
        const usecase = M.usecaseFrom("messaging", "list", "basics", "open", { page: 1 });
        if (usecase === undefined) { return; }

        // @ts-expect-error 全ユースケースを扱える委譲が要る
        usecase.set(new TypedDelegate<ListScenes, ResponseDirective>(behaviors.messaging.list()));
    });

    it("domain と name で絞れば、そのユースケースの型になる", () => {
        const usecase = M.usecaseFrom("messaging", "list", "basics", "open", { page: 1 });
        if (usecase === undefined || usecase.domain !== "messaging") { return; }

        usecase.set(new TypedDelegate<ListScenes, ResponseDirective>(behaviors.messaging.list()));
        expectTypeOf(usecase.name).toEqualTypeOf<"list">();
    });
});

describe("usecaseFrom で作った Usecase の結果", () => {
    it("interactedBy を呼べて、結果の指示は宣言した指示の和になる", async () => {
        const usecase = M.usecaseFrom("messaging", "list", "basics", "open", { page: 1 }, undefined, delegateProvider);
        if (usecase === undefined) { return; }
        const result = await usecase.interactedBy(new User({ name: "alice" }));
        if (result.type !== "success") { return; }
        const directive = result.lastSceneContext.directive;

        expectTypeOf(directive).toEqualTypeOf<ResponseDirective | null | undefined>();
        if (directive?.case === "startSession") {
            expectTypeOf(directive.accountId).toBeString();
        }
        if (directive?.case === "responseWith") {
            expectTypeOf(directive.statusCode).toBeNumber();
        }
        // @ts-expect-error 宣言に無い指示とは比べられない
        void (directive?.case === "typo");
    });
});
