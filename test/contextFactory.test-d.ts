import { describe, expectTypeOf, it } from "vitest";
import { Context, Scenario } from "../src/index.js";
import { AttachDirective, AttachScenes } from "./authorizationFixtures.js";

// ContextFactory の返り値は、その scene の Context に絞られる（→ docs/SPEC.md D-25）
describe("ContextFactory の返り値の型", () => {
    type AttachContext = Context<AttachScenes, AttachDirective>;
    const scenario = {} as Scenario<AttachScenes, AttachDirective>;

    it("scene、course、associated values が literal 型で読める", () => {
        type Created = ReturnType<typeof scenario.basics.userAttaches>;

        expectTypeOf<Created["scene"]>().toEqualTypeOf<"userAttaches">();
        expectTypeOf<Created["course"]>().toEqualTypeOf<"basics">();
        expectTypeOf<Created["file"]>().toEqualTypeOf<string>();
        expectTypeOf<Created>().toEqualTypeOf<Extract<AttachContext, { scene: "userAttaches" }>>();
    });

    it("値の無い scene と goals も絞られる", () => {
        expectTypeOf<ReturnType<typeof scenario.alternatives.pmoReads>["scene"]>().toEqualTypeOf<"pmoReads">();
        expectTypeOf<ReturnType<typeof scenario.goals.read>>().toEqualTypeOf<Extract<AttachContext, { scene: "read"; course: "goals" }>>();
        expectTypeOf<ReturnType<typeof scenario.goals.read>>().not.toBeNever();
    });

    it("union を受ける所（just、Context 型の変数）には、そのまま渡せる", () => {
        expectTypeOf<ReturnType<typeof scenario.basics.systemStores>>().toExtend<AttachContext>();
        expectTypeOf(scenario.just).toBeCallableWith({} as ReturnType<typeof scenario.goals.stored>);
    });

    it("ある scene の Context だけを受ける関数に、別の scene は渡せない", () => {
        const onlyStores = (context: Extract<AttachContext, { scene: "systemStores" }>): string => context.file;

        expectTypeOf(onlyStores).toBeCallableWith({} as ReturnType<typeof scenario.basics.systemStores>);
        expectTypeOf<ReturnType<typeof scenario.basics.userAttaches>>().not.toExtend<Parameters<typeof onlyStores>[0]>();
    });
});
