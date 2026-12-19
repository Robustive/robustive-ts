import { beforeEach, describe, expect, it } from "vitest";
import { DelegateProvider, InteractResultType, IScenarioDelegate, Robustive } from "../src/index.js";
import { completionLog, Requirements, requirements, SignInScenes, User } from "./fixtures.js";

/**
 * 文字列の名前から Usecase を作る（→ docs/SPEC.md D-18, R-12）。
 * 道の文字列と本文から作る HTTP ハンドラを想定しているので、引数は型の付かない値で渡す。
 */
const R = new Robustive<Requirements>(requirements);
const actor = new User({ name: "alice" });

beforeEach(() => { completionLog.length = 0; });

describe("usecaseFrom: 名前が宣言にあるとき", () => {
    it("Usecase を作り、ファクトリで作ったものと同じ形になる", () => {
        const fromNames = R.usecaseFrom("authentication", "signIn", "basics", "userInputs", { id: "alice" }, "id-1");
        const fromFactory = R.authentication.signIn.basics.userInputs({ id: "alice" }, "id-1");

        // Usecase をまるごと toEqual で比べると、中のシナリオの Proxy を辿って throw する（→ T-12）ので、項目ごとに比べる
        expect(fromNames).toBeDefined();
        expect(Object.keys(fromNames!)).toEqual(Object.keys(fromFactory));
        expect([fromNames?.id, fromNames?.domain, fromNames?.name, fromNames?.course, fromNames?.scene])
            .toEqual([fromFactory.id, fromFactory.domain, fromFactory.name, fromFactory.course, fromFactory.scene]);
        expect(fromNames?.currentContext).toEqual(fromFactory.currentContext);
        expect(fromNames?.currentContext).toEqual({ scene: "userInputs", course: "basics", id: "alice" });
        expect(Object.isFrozen(fromNames)).toBe(true);
    });

    it("そのまま interactedBy で最後まで実行できる", async () => {
        const usecase = R.usecaseFrom("authentication", "signIn", "basics", "userInputs", { id: "alice" });
        const result = await usecase!.interactedBy(actor);

        expect(result.type).toBe(InteractResultType.success);
        expect(result.performedScenario.map(context => context.scene)).toEqual(["userInputs", "validate", "success"]);
        expect(completionLog).toEqual(["success"]);
    });

    it("id を省くと生成する", () => {
        const usecase = R.usecaseFrom("authentication", "signIn", "basics", "userInputs", { id: "alice" });

        expect(usecase?.id).toMatch(/^[a-zA-Z0-9]{8}$/);
    });

    it("コースが違えば同じシーン名でも別のものとして引く", () => {
        expect(R.usecaseFrom("authentication", "signIn", "basics", "confirm")?.course).toBe("basics");
        // goals の confirm は宣言にあるが、entry ではないので作らない（→ docs/SPEC.md D-22）
        expect(R.usecaseFrom("authentication", "signIn", "goals", "confirm")).toBeUndefined();
        expect(R.usecaseFrom("authentication", "signIn", "goals", "userInputs")).toBeUndefined();
    });
});

describe("usecaseFrom: 名前が宣言に無いとき", () => {
    it.each([
        ["domain", ["nowhere", "signIn", "basics", "userInputs"]]
        , ["usecase", ["authentication", "nothing", "basics", "userInputs"]]
        , ["course", ["authentication", "signIn", "extras", "userInputs"]]
        , ["scene", ["authentication", "signIn", "basics", "typo"]]
        , ["空の alternatives の scene", ["authentication", "signIn", "alternatives", "userInputs"]]
    ] as const)("%s が違えば undefined を返す（throw しない）", (_, [domain, usecase, course, scene]) => {
        expect(R.usecaseFrom(domain, usecase, course, scene, { id: "alice" })).toBeUndefined();
    });

    it.each(["constructor", "toString", "hasOwnProperty", "__proto__", "keys", "typeGuards", "usecaseFrom"])(
        "Object.prototype やインスタンスにある名前 %s は、どの位置でも undefined になる"
        , (name) => {
            expect(R.usecaseFrom(name, "signIn", "basics", "userInputs")).toBeUndefined();
            expect(R.usecaseFrom("authentication", name, "basics", "userInputs")).toBeUndefined();
            expect(R.usecaseFrom("authentication", "signIn", name, "userInputs")).toBeUndefined();
            expect(R.usecaseFrom("authentication", "signIn", "basics", name)).toBeUndefined();
        }
    );
});

describe("usecaseFrom: associatedValues の扱い", () => {
    it.each([undefined, null, "text", 42, true])("オブジェクトでない %s は値なしとして扱う", (values) => {
        const usecase = R.usecaseFrom("authentication", "signIn", "basics", "userInputs", values);

        expect(usecase?.currentContext).toEqual({ scene: "userInputs", course: "basics" });
    });

    it("渡したオブジェクトを書き換えない", () => {
        const values = Object.freeze({ id: "alice" });
        const usecase = R.usecaseFrom("authentication", "signIn", "basics", "userInputs", values);

        expect(values).toEqual({ id: "alice" });
        expect(usecase?.currentContext).not.toBe(values);
    });

    it("本文の scene と course は、道の名前で上書きする", () => {
        const usecase = R.usecaseFrom("authentication", "signIn", "basics", "userInputs", { id: "alice", scene: "success", course: "goals" });

        expect(usecase?.currentContext).toEqual({ scene: "userInputs", course: "basics", id: "alice" });
    });

    it("本文の __proto__ はプロトタイプを差し替えない", () => {
        const usecase = R.usecaseFrom("authentication", "signIn", "basics", "userInputs", JSON.parse("{\"__proto__\":{\"polluted\":true},\"id\":\"alice\"}"));

        expect(Object.getPrototypeOf(usecase?.currentContext)).toBe(Object.prototype);
        expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });

    it("中身は検査しない: 本文の directive は残り、1歩も進まずに終わる（捨てるのは利用側の役目）", async () => {
        const usecase = R.usecaseFrom("authentication", "suspendable", "basics", "userInputs", { id: "alice", directive: "suspend" });
        const result = await usecase!.interactedBy(actor);

        expect(result.type).toBe(InteractResultType.success);
        expect(result.performedScenario).toHaveLength(1);
    });
});

describe("usecaseFrom: delegateProvider", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    type Loose = any;
    const goesInvalid: IScenarioDelegate<SignInScenes> = {
        next: (_to, _actor, scenario) => scenario.just(scenario.goals.invalid({ reason: "from delegateProvider" }))
    };

    it("照合を通った名前で1回だけ呼び、返った委譲で実行する", async () => {
        const calls: string[][] = [];
        const delegateProvider: DelegateProvider<Requirements> = (domain, usecase) => {
            calls.push([domain, usecase]);
            // 総称の D, U のままでは具体的なシーンを書けない（型の検査は test/usecaseFrom.test-d.ts で見る）ので、ここは型を外す
            return goesInvalid as Loose;
        };
        const usecase = R.usecaseFrom("authentication", "signIn", "basics", "userInputs", { id: "alice" }, "id-1", delegateProvider);
        const result = await usecase!.interactedBy(actor);

        expect(calls).toEqual([["authentication", "signIn"]]);
        expect(result.type).toBe(InteractResultType.success);
        expect(result.performedScenario.map(context => context.scene)).toEqual(["userInputs", "invalid"]);
    });

    it.each([
        ["__proto__", "signIn", "basics", "userInputs"]
        , ["constructor", "signIn", "basics", "userInputs"]
        , ["authentication", "__proto__", "basics", "userInputs"]
        , ["authentication", "constructor", "basics", "userInputs"]
        , ["authentication", "signIn", "__proto__", "userInputs"]
        , ["authentication", "signIn", "basics", "__proto__"]
        , ["authentication", "signIn", "basics", "toString"]
        , ["typo", "signIn", "basics", "userInputs"]
    ])("4つの名前を全部確かめたあとでしか呼ばない（公開の約束）: %s/%s/%s/%s", (domain, usecase, course, scene) => {
        // 利用側は、渡された名前で自分の表をそのまま引く。照合の前に呼ぶと、宣言に無い名前で引かせることになる
        const calls: string[][] = [];
        const delegateProvider: DelegateProvider<Requirements> = (d, u) => { calls.push([d, u]); return {}; };

        expect(R.usecaseFrom(domain, usecase, course, scene, {}, undefined, delegateProvider)).toBeUndefined();
        expect(calls).toEqual([]);
    });

    it("名前が宣言に無ければ呼ばない", () => {
        let called = false;
        const delegateProvider: DelegateProvider<Requirements> = () => { called = true; return {}; };

        expect(R.usecaseFrom("authentication", "signIn", "basics", "typo", {}, undefined, delegateProvider)).toBeUndefined();
        expect(R.usecaseFrom("constructor", "signIn", "basics", "userInputs", {}, undefined, delegateProvider)).toBeUndefined();
        expect(called).toBe(false);
    });

    it("省けば、シナリオが自分で持つ委譲のまま実行する", async () => {
        const usecase = R.usecaseFrom("authentication", "signIn", "basics", "userInputs", { id: "alice" });
        const result = await usecase!.interactedBy(actor);

        expect(result.performedScenario.map(context => context.scene)).toEqual(["userInputs", "validate", "success"]);
    });
});
