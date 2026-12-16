import { describe, expectTypeOf, it } from "vitest";
import { Context, empty, InferDirective, InferScenes, IScenarioDelegate, NOCARE, Robustive, Scenario, Scenes, Usecase, UsecaseFrom, withValues } from "../src/index.js";
import { Requirements, requirements, SignInScenario, SignInScenes, SuspendableScenario, User } from "./fixtures.js";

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

    it("見つからないことがあるので undefined との和を返す", () => {
        const usecase = R.usecaseFrom("authentication", "signIn", "basics", "userInputs");

        expectTypeOf(usecase).toEqualTypeOf<Usecase<Requirements, NOCARE, NOCARE> | undefined>();
    });

    it("絞り込めば、委譲を set して interactedBy できる", () => {
        const usecase = R.usecaseFrom("authentication", "signIn", "basics", "userInputs");
        const delegate: IScenarioDelegate<SignInScenes> = {};
        if (usecase === undefined) { return; }

        usecase.set(delegate);
        expectTypeOf(usecase.id).toBeString();
        expectTypeOf(usecase.interactedBy(new User({ name: "alice" }))).resolves.toHaveProperty("performedScenario");
    });
});

/**
 * 名前が実行時に決まる経路では、型を持つ委譲と利用側の結果の型を、キャストなしで使える（→ docs/SPEC.md D-18 改訂）。
 * シーンと指示の型が違うユースケースを混ぜる。全部が同じシーン定義だと、型が食い違う問題が見えない。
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
}

const mixed = {
    authentication: { signIn: SignInScenario, suspendable: SuspendableScenario }
    , messaging: { list: ListScenario }
};
type Mixed = typeof mixed;
const M = new Robustive<Mixed>(mixed);

/** 利用側の委譲に見立てたもの。ユースケースごとの具体的な型を持つ。 */
class TypedDelegate<Z extends Scenes, V> implements IScenarioDelegate<Z, V> {
    next<A, S extends Scenario<Z, V>>(to: Context<Z, V>, _actor: A, scenario: S): Promise<Context<Z, V>> {
        void scenario.keys.basics;
        return Promise.resolve(to);
    }
}

/** 利用側が結果を受ける型に見立てたもの。 */
type Outcome =
    | { type: "success"; lastSceneContext: Record<string, unknown> & { directive?: { case: string; statusCode?: number; accountId?: string } } }
    | { type: "failure"; error: Error };

describe("usecaseFrom が返す Usecase を、キャストなしで使う", () => {
    it("名前が NOCARE なら、シーン・指示・コンテキストの型も NOCARE になる", () => {
        expectTypeOf<InferScenes<Mixed, NOCARE, NOCARE>>().toBeAny();
        expectTypeOf<InferDirective<Mixed, NOCARE, NOCARE>>().toBeAny();
        expectTypeOf<Context<NOCARE, NOCARE>>().toBeAny();
    });

    it("名前を型で書いたときの型は変わらない", () => {
        expectTypeOf<InferScenes<Mixed, "messaging", "list">>().toEqualTypeOf<ListScenes>();
        expectTypeOf<InferDirective<Mixed, "messaging", "list">>().toEqualTypeOf<ResponseDirective>();
        expectTypeOf<Context<ListScenes, ResponseDirective>>().not.toBeAny();
        expectTypeOf<Context<ListScenes, ResponseDirective>["scene"]>().toEqualTypeOf<"open" | "listed">();
    });

    it("型を持つ委譲を、そのまま set に渡せる", () => {
        const usecase = M.usecaseFrom("messaging", "list", "basics", "open", { page: 1 });
        if (usecase === undefined) { return; }

        usecase.set(new TypedDelegate<ListScenes, ResponseDirective>());
        usecase.set(new TypedDelegate<SignInScenes, null>());
        // 利用側が choreography を実行時に引くと、型引数は never に落ちる。それも受け取れる
        usecase.set(new TypedDelegate<never, never>());
    });

    it("interactedBy の結果を、利用側の型でそのまま受けられる", () => {
        const run = (): Promise<Outcome | undefined> => {
            const usecase = M.usecaseFrom("messaging", "list", "basics", "open", { page: 1 });
            if (usecase === undefined) { return Promise.resolve(undefined); }
            return usecase.interactedBy(new User({ name: "alice" }));
        };

        expectTypeOf(run).returns.resolves.toEqualTypeOf<Outcome | undefined>();
    });
});
