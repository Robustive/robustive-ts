import { beforeEach, describe, expect, it, vi } from "vitest";
import { ActorNotAuthorizedToInteractIn, DelegateProvider, InteractResultType, Robustive, Scenario } from "../src/index.js";
import { Actor, AttachDelegate, attachNext, AttachRequirements, attachRequirements, AttachScenario, AttachScenes, Kind, performed } from "./authorizationFixtures.js";

/**
 * actor の kind と static authorizations による検査（→ docs/SPEC.md D-22, D-23）。
 */
const R = new Robustive<AttachRequirements>(attachRequirements);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const kinds: Kind[] = ["nobody", "user", "agent", "pmo", "service"];
const refused = (promise: Promise<unknown>) => expect(promise).rejects.toBeInstanceOf(ActorNotAuthorizedToInteractIn);

beforeEach(() => { performed.length = 0; });

describe("kind が authorizations の key に無い actor", () => {
    it.each([
        ["entry", () => R.attachment.attach.basics.systemStores({ file: "a" })]
        , ["どの kind も列挙していない scene", () => R.attachment.attach.alternatives.systemRetries({ file: "a" })]
        , ["goals の scene", () => R.attachment.attach.goals.read()]
    ])("%s から始めても拒否する", async (_name, create) => {
        await refused(create().interactedBy(new Actor("nobody")));
        await refused(create().progress(new Actor("nobody")));
        expect(performed).toEqual([]);
    });

    it.each([
        ["kind が文字列でない", { kind: 1, user: null }]
        , ["kind が無い", { user: null }]
        , ["kind が Object.prototype の名前", { kind: "constructor", user: null }]
        , ["kind が __proto__", { kind: "__proto__", user: null }]
        , ["kind が toString", { kind: "toString", user: null }]
    ])("%s actor を拒否する", async (_name, actor) => {
        await refused(R.attachment.attach.basics.userAttaches({ file: "a" }).interactedBy(actor as Loose));
        expect(performed).toEqual([]);
    });
});

describe("entry から始めるとき", () => {
    // [course, scene, 始められる kind]
    const entries: [string, () => ReturnType<typeof R.attachment.attach.basics.systemStores>, Kind[]][] = [
        ["basics.userAttaches（frontend が trigger する scene）", () => R.attachment.attach.basics.userAttaches({ file: "a" }), ["user"]]
        , ["basics.systemStores", () => R.attachment.attach.basics.systemStores({ file: "a" }), ["user"]]
        , ["alternatives.agentWritesLog", () => R.attachment.attach.alternatives.agentWritesLog({ file: "a" }), ["agent", "pmo"]]
        , ["alternatives.pmoReads", () => R.attachment.attach.alternatives.pmoReads(), ["pmo"]]
    ];

    it.each(entries)("%s は、列挙された kind だけが始められる", async (_name, create, allowed) => {
        for (const kind of kinds) {
            const run = create().interactedBy(new Actor(kind));
            if (allowed.includes(kind)) {
                expect((await run).type).toBe(InteractResultType.success);
            } else {
                await refused(run);
            }
        }
    });

    it("key はあるが entry を持たない kind（service）は、key の無い kind と同じく、何も始められない", async () => {
        await refused(R.attachment.attach.basics.userAttaches({ file: "a" }).interactedBy(new Actor("service")));
        await refused(R.attachment.attach.basics.systemStores({ file: "a" }).interactedBy(new Actor("service")));
        await refused(R.attachment.attach.alternatives.pmoReads().interactedBy(new Actor("service")));
    });
});

describe("どの kind も列挙していない scene から始めるとき", () => {
    // 開始の scene は、必ず列挙が要る。書き忘れは「始められない」に倒れる（→ docs/SPEC.md D-22）
    it.each(["user", "agent", "pmo", "service"] as const)("key のある kind（%s）でも始められない", async (kind) => {
        await refused(R.attachment.attach.alternatives.systemRetries({ file: "a" }).interactedBy(new Actor(kind)));
        await refused(R.attachment.attach.alternatives.systemRetries({ file: "a" }).progress(new Actor(kind)));
        expect(performed).toEqual([]);
    });

    it("frontend が trigger する scene から始めて、backend の entry を通って終わる", async () => {
        const result = await R.attachment.attach.basics.userAttaches({ file: "a" }).interactedBy(new Actor("user"));

        expect(result.type).toBe(InteractResultType.success);
        expect(result.performedScenario.map(context => context.scene)).toEqual(["userAttaches", "systemStores", "stored"]);
    });
});

describe("flow の途中で entry に到達したとき", () => {
    it("interactedBy: agent の entry から始めて、user だけの entry を通って終わる", async () => {
        const result = await R.attachment.attach.alternatives.agentWritesLog({ file: "a" }).interactedBy(new Actor("agent"));

        expect(result.type).toBe(InteractResultType.success);
        expect(result.performedScenario.map(context => context.scene)).toEqual(["agentWritesLog", "systemStores", "stored"]);
    });

    it("progress: entry の検査は最初の step だけ。2 step 目は user だけの entry でも agent が進める", async () => {
        const usecase = R.attachment.attach.alternatives.agentWritesLog({ file: "a" });
        const agent = new Actor("agent");

        expect((await usecase.progress(agent)).scene).toBe("systemStores");
        expect((await usecase.progress(agent)).scene).toBe("stored");
    });

    it("progress: 最初の step が user だけの entry なら、agent は拒否される", async () => {
        const usecase = R.attachment.attach.basics.systemStores({ file: "a" });

        await refused(usecase.progress(new Actor("agent")));
        expect(usecase.currentContext.scene).toBe("systemStores");
        // 拒否されても、まだ最初の scene にいるので、entry の検査は外れない
        await refused(usecase.progress(new Actor("agent")));
        expect((await usecase.progress(new Actor("user"))).scene).toBe("stored");
    });

    it("progress: kind の検査は毎 step。途中で key の無い actor に替わると拒否する", async () => {
        const usecase = R.attachment.attach.alternatives.agentWritesLog({ file: "a" });

        await usecase.progress(new Actor("agent"));
        await refused(usecase.progress(new Actor("nobody")));
        expect(usecase.currentContext.scene).toBe("systemStores");
    });
});

describe("delegate の authorize との関係", () => {
    const withAuthorize = (authorize: AttachDelegate["authorize"], create = () => R.attachment.attach.basics.systemStores({ file: "a" })) => {
        const usecase = create();
        usecase.set({ next: attachNext, authorize });
        return usecase;
    };

    it("宣言と AND を取る: delegate が true を返しても、宣言の拒否は覆らない", async () => {
        const authorize = vi.fn(() => true);

        await refused(withAuthorize(authorize).interactedBy(new Actor("agent")));
        await refused(withAuthorize(authorize).interactedBy(new Actor("nobody")));
        expect(performed).toEqual([]);
    });

    it("宣言を通っても、delegate が false を返せば拒否する", async () => {
        await refused(withAuthorize(() => false).interactedBy(new Actor("user")));
        expect(performed).toEqual([]);
    });

    it("actor、domain、usecase に加えて、これから実行する course と scene を渡す", async () => {
        const authorize = vi.fn<(...args: unknown[]) => boolean>(() => true);
        const user = new Actor("user");

        await withAuthorize(authorize).interactedBy(user);

        expect(authorize).toHaveBeenCalledExactlyOnceWith(user, "attachment", "attach", "basics", "systemStores");
    });

    it("progress では、その step の course と scene を毎回渡す", async () => {
        const authorize = vi.fn<(...args: unknown[]) => boolean>(() => true);
        const agent = new Actor("agent");
        const usecase = withAuthorize(authorize, () => R.attachment.attach.alternatives.agentWritesLog({ file: "a" }));

        await usecase.progress(agent);
        await usecase.progress(agent);

        expect(authorize.mock.calls).toEqual([
            [agent, "attachment", "attach", "alternatives", "agentWritesLog"]
            , [agent, "attachment", "attach", "basics", "systemStores"]
        ]);
    });

    it("3 引数しか受け取らない既存の authorize も、そのまま動く", async () => {
        const authorize = (actor: { user: unknown }, domain: string, usecase: string) => actor.user !== null && domain === "attachment" && usecase === "attach";

        expect((await withAuthorize(authorize).interactedBy(new Actor("user"))).type).toBe(InteractResultType.success);
    });
});

describe("Scenario#authorize", () => {
    const scenario = new AttachScenario("attachment", "attach", "id");

    it("その scene から始める場合の判定を返す（宣言と delegate の AND）", () => {
        expect(scenario.authorize(new Actor("user"), "attachment", "attach", "basics", "systemStores")).toBe(true);
        expect(scenario.authorize(new Actor("agent"), "attachment", "attach", "basics", "systemStores")).toBe(false);
        expect(scenario.authorize(new Actor("user"), "attachment", "attach", "basics", "userAttaches")).toBe(true);
        expect(scenario.authorize(new Actor("agent"), "attachment", "attach", "basics", "userAttaches")).toBe(false);
        expect(scenario.authorize(new Actor("user"), "attachment", "attach", "alternatives", "systemRetries")).toBe(false);
        expect(scenario.authorize(new Actor("nobody"), "attachment", "attach", "basics", "userAttaches")).toBe(false);
    });
});

describe("usecaseFrom は entry だけを作る", () => {
    it.each([
        ["basics", "userAttaches"]
        , ["basics", "systemStores"]
        , ["alternatives", "agentWritesLog"]
        , ["alternatives", "pmoReads"]
    ])("entry（%s.%s）は作る", (course, scene) => {
        expect(R.usecaseFrom("attachment", "attach", course, scene, { file: "a" })?.scene).toBe(scene);
    });

    it.each([
        ["alternatives", "systemRetries"]
        , ["goals", "stored"]
        , ["goals", "read"]
        , ["goals", "signInRequired"]
        , ["goals", "systemStores"]
        , ["alternatives", "systemStores"]
    ])("entry でない scene（%s.%s）は、宣言にあっても undefined。delegateProvider も呼ばない", (course, scene) => {
        const calls: string[][] = [];
        const delegateProvider: DelegateProvider<AttachRequirements> = (d, u) => { calls.push([d, u]); return {}; };

        expect(R.usecaseFrom("attachment", "attach", course, scene, { file: "a" }, undefined, delegateProvider)).toBeUndefined();
        expect(calls).toEqual([]);
    });

    it("entry から作った Usecase も、actor の検査を受ける", async () => {
        const usecase = R.usecaseFrom("attachment", "attach", "basics", "systemStores", { file: "a" });

        await refused(usecase!.interactedBy(new Actor("agent")));
        expect((await usecase!.interactedBy(new Actor("user"))).type).toBe(InteractResultType.success);
    });
});

describe("static authorizations の宣言", () => {
    it("持たないサブクラスは生成時に失敗する", () => {
        class Bare extends Scenario<AttachScenes> {
            static readonly scenes = AttachScenes;
        }

        expect(() => new Bare("attachment", "attach", "id")).toThrow("Bare must declare \"static readonly authorizations\".");
    });

    it("インスタンスに同名のプロパティを生やしても、宣言は差し替わらない", async () => {
        class Shadowing extends AttachScenario {
            authorizations = { nobody: { basics: ["systemStores"] } };
        }
        const requirements = { attachment: { attach: Shadowing } };
        const S = new Robustive<typeof requirements>(requirements);

        await refused(S.attachment.attach.basics.systemStores({ file: "a" }).interactedBy(new Actor("nobody")));
    });
});
