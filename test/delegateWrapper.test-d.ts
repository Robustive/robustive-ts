import { describe, expectTypeOf, it } from "vitest";
import { Authorizations, DelegateProvider, DomainRequirements, empty, IActor, InferDirective, InferScenes, InteractResult, IScenarioDelegate, NOCARE, Robustive, Scenario, ScenarioDelegateWrapper, Scenes, withValues } from "../src/index.js";

/**
 * 委譲を包む土台のクラスの型（→ docs/SPEC.md D-21）。
 * シーンと指示が違うユースケースを混ぜて、包んだ委譲を delegateProvider で返せることを見る。
 */
const ListScenes = {
    basics: { open: withValues<{ page: number }>() }
    , alternatives: empty
    , goals: { listed: withValues<{ items: string[] }>() }
} satisfies Scenes;
type ListScenes = typeof ListScenes;
const PingScenes = {
    basics: { start: empty }
    , alternatives: empty
    , goals: { done: withValues<{ ok: boolean }>() }
} satisfies Scenes;
type ResponseDirective = { case: "responseWith"; statusCode: number };

class ListScenario extends Scenario<ListScenes, ResponseDirective> {
    static readonly scenes = ListScenes;
    static readonly authorizations = { user: { basics: ["open"] } } satisfies Authorizations<ListScenes>;
}
class PingScenario extends Scenario<typeof PingScenes> {
    static readonly scenes = PingScenes;
    static readonly authorizations = { user: { basics: ["start"] } } satisfies Authorizations<typeof PingScenes>;
}
const mixed = { messaging: { list: ListScenario }, health: { ping: PingScenario } };
type Mixed = typeof mixed;
const M = new Robustive<Mixed>(mixed);

/** README と同じ形の、complete にだけ処理を足すクラス。 */
class Logging<Z extends Scenes, Directive> extends ScenarioDelegateWrapper<Z, Directive> {
    complete<A extends IActor<NOCARE>, R extends DomainRequirements, D extends keyof R, U extends keyof R[D]>(withResult: InteractResult<R, D, U, A, Z, Directive>): void {
        super.complete(withResult);
        void withResult.type;
    }
}
declare const delegates: DelegateProvider<Mixed>;

describe("ScenarioDelegateWrapper の型", () => {
    it("IScenarioDelegate として set に渡せる", () => {
        const usecase = M.messaging.list.basics.open({ page: 1 });
        const inner: IScenarioDelegate<ListScenes, ResponseDirective> = {};

        expectTypeOf(usecase.set).toBeCallableWith(new ScenarioDelegateWrapper(inner));
        expectTypeOf(new ScenarioDelegateWrapper(inner)).toExtend<IScenarioDelegate<ListScenes, ResponseDirective>>();
    });

    it("IScenarioDelegate のメソッドを全部持つ（メソッドを足したときの回し忘れを落とす）", () => {
        type Missing = Exclude<keyof IScenarioDelegate<Scenes, unknown>, keyof ScenarioDelegateWrapper<Scenes, unknown>>;

        expectTypeOf<Missing>().toEqualTypeOf<never>();
        // 任意ではなく、必ずある
        expectTypeOf<ScenarioDelegateWrapper<Scenes, unknown>>().toExtend<Required<IScenarioDelegate<Scenes, unknown>>>();
    });

    it("包んだ委譲を返す DelegateProvider を、型引数もキャストも書かずに作れる", () => {
        const wrapped: DelegateProvider<Mixed> = (domain, usecase) => new Logging(delegates(domain, usecase));

        expectTypeOf(M.usecaseFrom).toBeCallableWith("messaging", "list", "basics", "open", { page: 1 }, undefined, wrapped);
    });

    it("型引数を書いても同じ", () => {
        const wrapped: DelegateProvider<Mixed> = (domain, usecase) =>
            new Logging<InferScenes<Mixed, typeof domain, typeof usecase>, InferDirective<Mixed, typeof domain, typeof usecase>>(delegates(domain, usecase));

        expectTypeOf(wrapped).toExtend<DelegateProvider<Mixed>>();
    });

    it("1つのユースケース専用の委譲を包んだものは、ほかのユースケースに合わないので拒否する", () => {
        const onlyForList: IScenarioDelegate<ListScenes, ResponseDirective> = {};

        // @ts-expect-error どのユースケースにも合う委譲を返さなければならない
        const wrapped: DelegateProvider<Mixed> = () => new Logging(onlyForList);
        void wrapped;
    });

    it("中の委譲には、継いだ側から触れない", () => {
        expectTypeOf<keyof ScenarioDelegateWrapper<Scenes>>().toEqualTypeOf<"next" | "authorize" | "unauthorized" | "complete">();
    });
});
