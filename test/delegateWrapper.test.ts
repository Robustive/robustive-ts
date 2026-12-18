import { describe, expect, it, vi } from "vitest";
import { ActorNotAuthorizedToInteractIn, Context, DelegateProvider, InteractResultType, IScenarioDelegate, Robustive, Scenario, ScenarioDelegateWrapper } from "../src/index.js";
import { Requirements, requirements, SignInScenario, SignInScenes, User } from "./fixtures.js";

/**
 * 委譲を包む土台のクラス（→ docs/SPEC.md D-21, R-14）。
 * 包んだだけで認可が外れないこと、を中心に見る。
 */
const R = new Robustive<Requirements>(requirements);
const actor = new User({ name: "alice" });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
type Delegate = IScenarioDelegate<SignInScenes>;

const scenario = new SignInScenario("authentication", "signIn", "id");
const first = scenario.basics.userInputs({ id: "alice" });
const goal = scenario.goals.success({ id: "alice" });

/** メソッドがプロトタイプにあり、中で this を使う委譲。 */
class ClassDelegate implements Delegate {
    readonly calls: string[] = [];
    constructor(private readonly allowed: boolean) {}

    next(_to: Context<SignInScenes>, _actor: unknown, scenario: Scenario<SignInScenes>): Promise<Context<SignInScenes>> {
        this.calls.push("next");
        return scenario.just(scenario.goals.success({ id: "from class" }));
    }

    authorize(): boolean {
        this.calls.push("authorize");
        return this.allowed;
    }

    complete(withResult: { type: string }): void {
        this.calls.push(`complete:${ withResult.type }`);
    }
}

describe("ScenarioDelegateWrapper: 何も上書きしないとき", () => {
    it("4つのメソッドとも、引数を同じもののまま中へ渡し、中の結果をそのまま返す", async () => {
        const promise = Promise.resolve(goal);
        const result = { type: "success" } as Loose;
        const inner = {
            next: vi.fn<(...args: unknown[]) => typeof promise>(() => promise)
            , authorize: vi.fn<(...args: unknown[]) => boolean>(() => false)
            , unauthorized: vi.fn<(...args: unknown[]) => typeof promise>(() => promise)
            , complete: vi.fn<(...args: unknown[]) => void>()
        };
        const wrapper = new ScenarioDelegateWrapper<SignInScenes>(inner);

        expect(wrapper.next(first, actor, scenario)).toBe(promise);
        expect(wrapper.authorize(actor, "authentication", "signIn", "basics", "userInputs")).toBe(false);
        expect(wrapper.unauthorized(actor, "basics", "userInputs", scenario)).toBe(promise);
        wrapper.complete(result);

        expect(inner.next).toHaveBeenCalledExactlyOnceWith(first, actor, scenario);
        expect(inner.next.mock.calls[0][0]).toBe(first);
        expect(inner.next.mock.calls[0][2]).toBe(scenario);
        expect(inner.authorize).toHaveBeenCalledExactlyOnceWith(actor, "authentication", "signIn", "basics", "userInputs");
        expect(inner.unauthorized).toHaveBeenCalledExactlyOnceWith(actor, "basics", "userInputs", scenario);
        expect(inner.complete).toHaveBeenCalledExactlyOnceWith(result);
        expect(inner.complete.mock.calls[0][0]).toBe(result);
        await promise;
    });

    it("中の委譲がクラスで、メソッドがプロトタイプにあっても回る。this は中の委譲のまま", async () => {
        const inner = new ClassDelegate(true);
        const usecase = R.authentication.signIn.basics.userInputs({ id: "alice" });
        usecase.set(new ScenarioDelegateWrapper(inner));

        const result = await usecase.interactedBy(actor);

        expect(result.type).toBe(InteractResultType.success);
        expect(result.performedScenario.slice(-1)[0]).toEqual({ scene: "success", course: "goals", id: "from class" });
        expect(inner.calls).toEqual(["authorize", "next", "complete:success"]);
    });

    it("中の authorize が false なら、包んでも拒否される", async () => {
        const inner = new ClassDelegate(false);
        const usecase = R.authentication.signIn.basics.userInputs({ id: "alice" });
        usecase.set(new ScenarioDelegateWrapper(inner));

        await expect(usecase.interactedBy(actor)).rejects.toBeInstanceOf(ActorNotAuthorizedToInteractIn);
        await expect(usecase.progress(actor)).rejects.toBeInstanceOf(ActorNotAuthorizedToInteractIn);
        expect(inner.calls).toEqual(["authorize", "authorize"]);
    });

    it("手で { ...inner } と包むと認可が外れる（このクラスが要る理由）", async () => {
        const inner = new ClassDelegate(false);
        const usecase = R.authentication.signIn.basics.userInputs({ id: "alice" });
        usecase.set({ ...inner, next: (to, a, s) => inner.next(to, a, s) });

        const result = await usecase.interactedBy(actor);

        expect(result.type).toBe(InteractResultType.success);
        expect(inner.calls).toEqual(["next"]);
    });
});

describe("ScenarioDelegateWrapper: 中の委譲にメソッドが無いとき", () => {
    const empty: Delegate = {};

    it("authorize は true、next は reject、unauthorized は undefined、complete は何もしない", async () => {
        const wrapper = new ScenarioDelegateWrapper(empty);

        expect(wrapper.authorize(actor, "authentication", "signIn", "basics", "userInputs")).toBe(true);
        expect(wrapper.unauthorized(actor, "basics", "userInputs", scenario)).toBeUndefined();
        await expect(wrapper.next(first, actor, scenario)).rejects.toBeInstanceOf(Error);
        expect(() => wrapper.complete({ type: "success" } as Loose)).not.toThrow();
    });

    it.each<[string, Delegate]>([
        ["何も無い", {}]
        , ["next だけ", { next: (_to, _actor, s) => s.just(s.goals.success({ id: "x" })) }]
        , ["authorize だけ（false）", { authorize: () => false }]
        , ["authorize だけ（true）", { authorize: () => true }]
    ])("Scenario に直に持たせたときと同じ結果になる: %s", async (_name, delegate) => {
        const run = async (d: Delegate) => {
            const usecase = R.authentication.signIn.basics.userInputs({ id: "alice" }, "id-1");
            usecase.set(d);
            try {
                const result = await usecase.interactedBy(actor);
                return { type: result.type, scenes: result.performedScenario.map(context => context.scene) };
            } catch (error) {
                return { rejected: (error as Error).constructor.name };
            }
        };
        const silence = vi.spyOn(console, "error").mockImplementation(() => undefined);

        expect(await run(new ScenarioDelegateWrapper(delegate))).toEqual(await run(delegate));
        silence.mockRestore();
    });
});

describe("ScenarioDelegateWrapper: 継いで complete だけ上書きする", () => {
    const log: string[] = [];
    class Logging extends ScenarioDelegateWrapper<SignInScenes> {
        complete(withResult: Loose): void {
            super.complete(withResult);
            log.push(`added:${ withResult.type }`);
        }
    }
    const inner = (allowed: boolean): Delegate => ({
        next: (_to, _actor, s) => s.just(s.goals.success({ id: "inner" }))
        , authorize: () => allowed
        , complete: (withResult) => { log.push(`inner:${ withResult.type }`); }
    });
    // 総称の D, U のままでは具体的なシーンを書けない（型の検査は test/delegateWrapper.test-d.ts で見る）ので、ここは型を外す
    const provider = (allowed: boolean): DelegateProvider<Requirements> => () => new Logging(inner(allowed)) as Loose;

    it("delegateProvider で流すと、もとの委譲と同じ結果で、中の complete と足した処理が1回ずつこの順で呼ばれる", async () => {
        log.length = 0;
        const usecase = R.usecaseFrom("authentication", "signIn", "basics", "userInputs", { id: "alice" }, "id-1", provider(true));
        const result = await usecase!.interactedBy(actor);

        expect(result.type).toBe(InteractResultType.success);
        expect(result.performedScenario.map(context => context.scene)).toEqual(["userInputs", "success"]);
        expect(log).toEqual(["inner:success", "added:success"]);
    });

    it("認可が無いときは、上書きしていない authorize が中へ回って拒否される。complete はどちらも呼ばれない", async () => {
        log.length = 0;
        const usecase = R.usecaseFrom("authentication", "signIn", "basics", "userInputs", { id: "alice" }, "id-1", provider(false));

        await expect(usecase!.interactedBy(actor)).rejects.toBeInstanceOf(ActorNotAuthorizedToInteractIn);
        expect(log).toEqual([]);
    });
});

describe("ScenarioDelegateWrapper: コンストラクタ", () => {
    it.each([[undefined], [null], ["delegate"], [1]])("オブジェクトでないもの（%s）を断る", (wrapped) => {
        // 黙って受けると、3メソッドとも「無いとき」の動きになり、認可が常に通る
        expect(() => new ScenarioDelegateWrapper(wrapped as Loose)).toThrow(TypeError);
    });

    it("中の委譲は、外からも継いだ側からも見えない", () => {
        const wrapper = new ScenarioDelegateWrapper<SignInScenes>({});

        expect(Object.keys(wrapper)).toEqual([]);
    });
});
