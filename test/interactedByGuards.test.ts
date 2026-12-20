import { beforeEach, describe, expect, it } from "vitest";
import { ActorNotAuthorizedToInteractIn, InteractResultType, Robustive } from "../src/index.js";
import { Actor, AttachDelegate, attachNext, AttachRequirements, attachRequirements, performed } from "./authorizationFixtures.js";

/**
 * interactedBy が、黙って通さない呼び方（→ docs/SPEC.md D-26, D-27）。
 */
const R = new Robustive<AttachRequirements>(attachRequirements);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const user = new Actor("user");
const nobody = new Actor("nobody");

const completed: Loose[] = [];
const usecaseWith = (delegate: Partial<AttachDelegate> = {}) => {
    const usecase = R.attachment.attach.basics.systemStores({ file: "a" }, "id-1");
    usecase.set({ next: attachNext, complete: (result) => { completed.push(result); }, ...delegate });
    return usecase;
};

beforeEach(() => { performed.length = 0; completed.length = 0; });

describe("recursiveWrapper は recursive をちょうど 1 回呼ぶ（D-26）", () => {
    it("1 回呼べば、今までどおり結果を返す", async () => {
        const result = await usecaseWith().interactedBy(user, recursive => recursive());

        expect(result.type).toBe(InteractResultType.success);
        expect(completed).toHaveLength(1);
    });

    it("1 回も呼ばずに戻ると reject する。scene は実行せず、complete も呼ばない", async () => {
        const usecase = usecaseWith();
        const fake = { type: InteractResultType.success } as Loose;

        await expect(usecase.interactedBy(user, () => Promise.resolve(fake))).rejects.toThrow("recursive was not called");
        expect(performed).toEqual([]);
        expect(completed).toEqual([]);
        // 終わっていないので、同じ Usecase を正しく実行し直せる
        expect((await usecase.interactedBy(user, recursive => recursive())).type).toBe(InteractResultType.success);
    });

    it("2 回目の recursive() は、その場で reject する。scenario は 1 回しか走らず、complete も 1 回", async () => {
        const errors: unknown[] = [];
        const result = await usecaseWith().interactedBy(user, async (recursive) => {
            const first = await recursive();
            await recursive().catch((error: unknown) => { errors.push(error); });
            return first;
        });

        expect(result.type).toBe(InteractResultType.success);
        expect(errors).toHaveLength(1);
        expect((errors[0] as Error).message).toContain("more than once");
        expect(performed).toEqual(["systemStores"]);
        expect(completed).toHaveLength(1);
    });

    it("2 回目の reject を wrapper が握らなければ、interactedBy が reject する（wrapper の後始末を通る）", async () => {
        let cleanedUp = false;
        const run = usecaseWith().interactedBy(user, async (recursive) => {
            try {
                await recursive();
                return await recursive();
            } finally {
                cleanedUp = true;
            }
        });

        await expect(run).rejects.toThrow("more than once");
        expect(cleanedUp).toBe(true);
    });

    it("同時に 2 回呼んでも、走るのは 1 回", async () => {
        const run = usecaseWith().interactedBy(user, recursive => Promise.all([recursive(), recursive()]).then(results => results[0]));

        await expect(run).rejects.toThrow("more than once");
        expect(performed).toEqual(["systemStores"]);
    });

    it("wrapper が recursive の結果とは別のものを返すことは、止めない", async () => {
        const other = { type: InteractResultType.failure } as Loose;
        const result = await usecaseWith().interactedBy(user, recursive => recursive().then(() => other));

        expect(result).toBe(other);
    });
});

describe("実行して終わった Usecase は、もう一度 interactedBy で実行できない（D-27）", () => {
    it("goal に着いたあとの 2 回目は reject する。complete も recursiveWrapper も authorize も呼ばない", async () => {
        const authorized: string[] = [];
        const usecase = usecaseWith({ authorize: (_actor, _domain, _usecase, _course, scene) => { authorized.push(scene); return true; } });
        let wrapped = 0;

        expect((await usecase.interactedBy(user)).type).toBe(InteractResultType.success);
        await expect(usecase.interactedBy(user, (recursive) => { wrapped++; return recursive(); })).rejects.toThrow("already been run to its end");
        expect(completed).toHaveLength(1);
        expect(wrapped).toBe(0);
        expect(authorized).toEqual(["systemStores"]);
        expect(performed).toEqual(["systemStores"]);
    });

    it("作ったばかりの Usecase は、今の context が終わりの scene でも、「終わった」とは扱わない", async () => {
        // 開始の context に directive が付いている（外から来た値をそのまま渡した）場合: 1 歩も進まずに success（→ D-7）。これは 1 回目として通る
        const withDirective = R.usecaseFrom("attachment", "attach", "basics", "systemStores", { file: "a", directive: { statusCode: 200 } })!;
        const first = await withDirective.interactedBy(user);
        expect(first.type).toBe(InteractResultType.success);
        expect(first.performedScenario).toHaveLength(1);
        await expect(withDirective.interactedBy(user)).rejects.toThrow("already been run to its end");

        // 開始の scene が goals の場合: 「終わった」の reject ではなく、権限の検査に進む（goals は誰も列挙できないので、そこで拒否される → D-22）
        const atGoal = R.attachment.attach.goals.read();
        await expect(atGoal.interactedBy(user)).rejects.toBeInstanceOf(ActorNotAuthorizedToInteractIn);
        await expect(atGoal.interactedBy(user)).rejects.toBeInstanceOf(ActorNotAuthorizedToInteractIn);
    });

    it("unauthorized の goal で終わったものも、終わったもの", async () => {
        const usecase = usecaseWith({ unauthorized: (_actor, _course, _scene, scenario) => scenario.just(scenario.goals.signInRequired()) });

        const first = await usecase.interactedBy(nobody);
        expect(first.type === InteractResultType.success && first.unauthorized).toBe(true);
        await expect(usecase.interactedBy(nobody)).rejects.toThrow("already been run to its end");
        // 権限のある actor に替えても、実行し直せない
        await expect(usecase.interactedBy(user)).rejects.toThrow("already been run to its end");
        expect(completed).toHaveLength(1);
    });

    it("拒否されて reject で終わったもの（unauthorized が無い）は、終わっていない", async () => {
        const usecase = usecaseWith();

        await expect(usecase.interactedBy(nobody)).rejects.toThrow();
        expect((await usecase.interactedBy(user)).type).toBe(InteractResultType.success);
    });

    it("directive で止まったものも、終わったもの", async () => {
        const usecase = R.attachment.attach.basics.userAttaches({ file: "a" });
        usecase.set({
            next: (to, _actor, scenario) => scenario.withDirective(scenario.basics.systemStores({ file: (to as { file: string }).file }), { statusCode: 202 })
            , complete: (result) => { completed.push(result); }
        });

        const first = await usecase.interactedBy(user);
        expect(first.type === InteractResultType.success && first.lastSceneContext.scene).toBe("systemStores");
        await expect(usecase.interactedBy(user)).rejects.toThrow("already been run to its end");
        expect(completed).toHaveLength(1);
    });

    it("途中で失敗したものは、着いた所から続けられる", async () => {
        let fail = true;
        const usecase = R.attachment.attach.basics.userAttaches({ file: "a" });
        usecase.set({
            next: (to, actor, scenario) => {
                if (to.scene === "systemStores" && fail) { throw new Error("temporary"); }
                return attachNext(to, actor, scenario);
            }
            , complete: (result) => { completed.push(result); }
        });

        const first = await usecase.interactedBy(user);
        expect(first.type).toBe(InteractResultType.failure);
        expect(usecase.currentContext.scene).toBe("systemStores");

        fail = false;
        const second = await usecase.interactedBy(user);
        expect(second.type).toBe(InteractResultType.success);
        expect(second.performedScenario.map(context => context.scene)).toEqual(["systemStores", "stored"]);
        await expect(usecase.interactedBy(user)).rejects.toThrow("already been run to its end");
    });

    it("progress で goal に着いたあとの interactedBy も reject する", async () => {
        const usecase = usecaseWith();

        expect((await usecase.progress(user)).scene).toBe("stored");
        await expect(usecase.interactedBy(user)).rejects.toThrow("already been run to its end");
        expect(completed).toEqual([]);
    });

    it("progress で途中まで進めたものは、interactedBy で続けられる", async () => {
        const usecase = R.attachment.attach.basics.userAttaches({ file: "a" });
        usecase.set({ next: attachNext });

        expect((await usecase.progress(user)).scene).toBe("systemStores");
        const result = await usecase.interactedBy(user);
        expect(result.performedScenario.map(context => context.scene)).toEqual(["systemStores", "stored"]);
    });

    it("directive で止まったあと、progress で終わりでない scene へ進めば、interactedBy で続けられる", async () => {
        let suspend = true;
        const usecase = R.attachment.attach.basics.userAttaches({ file: "a" });
        usecase.set({
            next: (to, actor, scenario) => {
                if (to.scene === "userAttaches" && suspend) {
                    return scenario.withDirective(scenario.alternatives.systemRetries({ file: "a" }), { statusCode: 202 });
                }
                return attachNext(to, actor, scenario);
            }
        });

        await usecase.interactedBy(user);
        expect(usecase.currentContext.scene).toBe("systemRetries");
        await expect(usecase.interactedBy(user)).rejects.toThrow("already been run to its end");

        suspend = false;
        expect((await usecase.progress(user)).scene).toBe("systemStores");
        const result = await usecase.interactedBy(user);
        expect(result.performedScenario.map(context => context.scene)).toEqual(["systemStores", "stored"]);
    });

    it("recursiveWrapper が recursive を呼ばずに reject したものは、終わっていない", async () => {
        const usecase = usecaseWith();

        await expect(usecase.interactedBy(user, () => Promise.resolve({} as Loose))).rejects.toThrow("not called");
        expect((await usecase.interactedBy(user)).type).toBe(InteractResultType.success);
    });
});
