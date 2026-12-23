import { beforeEach, describe, expect, it, vi } from "vitest";
import { ActorNotAuthorizedToInteractIn, DelegateProvider, InteractResultType, Robustive, ScenarioDelegateWrapper } from "../src/index.js";
import { Actor, AttachDelegate, AttachDirective, attachNext, AttachRequirements, attachRequirements, AttachScenes, performed } from "./authorizationFixtures.js";

/**
 * 権限で拒否された実行を、delegate の unauthorized が返す goal で終える（→ docs/SPEC.md D-24）。
 */
const R = new Robustive<AttachRequirements>(attachRequirements);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const nobody = new Actor("nobody");
const agent = new Actor("agent");

const completed: Loose[] = [];
const toSignIn: NonNullable<AttachDelegate["unauthorized"]> = (_actor, _course, _scene, scenario) => scenario.just(scenario.goals.signInRequired());
const usecaseWith = (delegate: Partial<AttachDelegate>) => {
    const usecase = R.attachment.attach.basics.systemStores({ file: "secret" }, "id-1");
    usecase.set({ next: attachNext, complete: (result) => { completed.push(result); }, ...delegate });
    return usecase;
};

beforeEach(() => { performed.length = 0; completed.length = 0; });

describe("unauthorized が無い、または undefined を返すとき", () => {
    it.each<[string, Partial<AttachDelegate>]>([
        ["無い", {}]
        , ["undefined を返す", { unauthorized: () => undefined }]
    ])("%s: 従来どおり ActorNotAuthorizedToInteractIn で reject し、complete は呼ばない", async (_name, delegate) => {
        await expect(usecaseWith(delegate).interactedBy(nobody)).rejects.toBeInstanceOf(ActorNotAuthorizedToInteractIn);
        await expect(usecaseWith(delegate).progress(nobody)).rejects.toBeInstanceOf(ActorNotAuthorizedToInteractIn);
        expect(performed).toEqual([]);
        expect(completed).toEqual([]);
    });
});

describe("unauthorized が goal を返すとき", () => {
    it("interactedBy は、[始めようとした scene, goal] の success を返し、unauthorized: true を付け、complete を呼ぶ", async () => {
        const usecase = usecaseWith({ unauthorized: toSignIn });
        const result = await usecase.interactedBy(nobody);

        expect(result.type).toBe(InteractResultType.success);
        if (result.type !== InteractResultType.success) { return; }
        expect(result.unauthorized).toBe(true);
        expect(result.performedScenario).toEqual([
            { scene: "systemStores", course: "basics", file: "secret" }
            , { scene: "signInRequired", course: "goals" }
        ]);
        expect(result.lastSceneContext).toEqual({ scene: "signInRequired", course: "goals" });
        expect([result.id, result.actor, result.domain, result.usecase]).toEqual(["id-1", nobody, "attachment", "attach"]);
        expect(usecase.currentContext).toEqual({ scene: "signInRequired", course: "goals" });
        // 本体は 1 歩も進まない
        expect(performed).toEqual([]);
        expect(completed).toEqual([result]);
    });

    it("actor と、始めようとした course と scene の名前、scenario を渡す。値は渡さない", async () => {
        const unauthorized = vi.fn<(...args: unknown[]) => ReturnType<typeof toSignIn>>((...args) => toSignIn(...(args as Parameters<typeof toSignIn>)));

        await usecaseWith({ unauthorized: unauthorized as Loose }).interactedBy(nobody);

        expect(unauthorized).toHaveBeenCalledTimes(1);
        const [actor, course, scene, scenario, ...rest] = unauthorized.mock.calls[0];
        expect([actor, course, scene]).toEqual([nobody, "basics", "systemStores"]);
        expect((scenario as { domain: string }).domain).toBe("attachment");
        expect(rest).toEqual([]);
        expect(JSON.stringify([course, scene])).not.toContain("secret");
    });

    it("goal に directive を付けられる", async () => {
        const result = await usecaseWith({
            unauthorized: (_actor, _course, _scene, scenario) => scenario.withDirective(scenario.goals.signInRequired(), { statusCode: 401 })
        }).interactedBy(nobody);

        expect(result.type === InteractResultType.success && result.lastSceneContext.directive).toEqual({ statusCode: 401 });
    });

    it("行き先を actor の kind ごとに変えられる", async () => {
        const byKind: AttachDelegate["unauthorized"] = (actor, _course, _scene, scenario) => actor.kind === "nobody"
            ? scenario.just(scenario.goals.signInRequired())
            : undefined;

        expect((await usecaseWith({ unauthorized: byKind }).interactedBy(nobody)).type).toBe(InteractResultType.success);
        await expect(usecaseWith({ unauthorized: byKind }).interactedBy(agent)).rejects.toBeInstanceOf(ActorNotAuthorizedToInteractIn);
    });

    it("delegate の authorize が拒否したときも呼ぶ", async () => {
        const result = await usecaseWith({ authorize: () => false, unauthorized: toSignIn }).interactedBy(new Actor("user"));

        expect(result.type === InteractResultType.success && result.unauthorized).toBe(true);
        expect(performed).toEqual([]);
    });

    it("progress は、goal を次の context として返す", async () => {
        const usecase = usecaseWith({ unauthorized: toSignIn });

        expect(await usecase.progress(nobody)).toEqual({ scene: "signInRequired", course: "goals" });
        expect(usecase.currentContext).toEqual({ scene: "signInRequired", course: "goals" });
        expect(performed).toEqual([]);
    });

    it("recursiveWrapper（transaction など）の外で終える", async () => {
        const wrapper = vi.fn((recursive: () => Promise<Loose>) => recursive());

        await usecaseWith({ unauthorized: toSignIn }).interactedBy(nobody, wrapper);

        expect(wrapper).not.toHaveBeenCalled();
    });
});

describe("権限があるとき", () => {
    it("unauthorized は呼ばず、結果に印も付かない", async () => {
        const unauthorized = vi.fn();
        const result = await usecaseWith({ unauthorized }).interactedBy(new Actor("user"));

        expect(unauthorized).not.toHaveBeenCalled();
        expect(result.type).toBe(InteractResultType.success);
        expect("unauthorized" in result).toBe(false);
        expect(performed).toEqual(["systemStores"]);
    });
});

describe("unauthorized が goal 以外で終わるとき（権限の無い actor を本体へ進めない）", () => {
    it.each<[string, AttachDelegate["unauthorized"]]>([
        ["basics の scene を返す", (_a, _c, _s, scenario) => scenario.just(scenario.basics.systemStores({ file: "x" }))]
        , ["alternatives の scene を返す", (_a, _c, _s, scenario) => scenario.just(scenario.alternatives.pmoReads())]
        , ["context でないものを返す", () => Promise.resolve(null) as Loose]
        , ["Promise が reject する", () => Promise.reject(new Error("boom"))]
        , ["throw する", () => { throw new Error("boom"); }]
    ])("%s: ActorNotAuthorizedToInteractIn で reject し、原因を cause に入れる", async (_name, unauthorized) => {
        const run = usecaseWith({ unauthorized }).interactedBy(nobody);

        await expect(run).rejects.toBeInstanceOf(ActorNotAuthorizedToInteractIn);
        await expect(run).rejects.toHaveProperty("cause");
        await expect(usecaseWith({ unauthorized }).progress(nobody)).rejects.toBeInstanceOf(ActorNotAuthorizedToInteractIn);
        expect(performed).toEqual([]);
        expect(completed).toEqual([]);
    });
});

describe("ScenarioDelegateWrapper と delegateProvider を通しても届く", () => {
    class Passing extends ScenarioDelegateWrapper<AttachScenes, AttachDirective> {}

    it("wrapper は unauthorized を中へ回す", async () => {
        const provider: DelegateProvider<AttachRequirements> = () => new Passing({ next: attachNext, unauthorized: toSignIn }) as Loose;
        const usecase = R.usecaseFrom("attachment", "attach", "basics", "systemStores", { file: "secret" }, "id-1", provider);
        const result = await usecase!.interactedBy(nobody);

        expect(result.type === InteractResultType.success && result.unauthorized).toBe(true);
        expect(result.performedScenario.map(context => context.scene)).toEqual(["systemStores", "signInRequired"]);
    });

    it("手で { ...inner } と wrap して unauthorized を落としても、reject になるだけ（通さない）", async () => {
        class Inner implements AttachDelegate {
            next = attachNext;
            unauthorized(...args: Parameters<typeof toSignIn>) { return toSignIn(...args); }
        }
        const usecase = R.attachment.attach.basics.systemStores({ file: "secret" });
        usecase.set({ ...new Inner() });

        await expect(usecase.interactedBy(nobody)).rejects.toBeInstanceOf(ActorNotAuthorizedToInteractIn);
        expect(performed).toEqual([]);
    });
});
