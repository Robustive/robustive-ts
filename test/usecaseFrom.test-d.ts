import { describe, expectTypeOf, it } from "vitest";
import { IScenarioDelegate, NOCARE, Robustive, Usecase, UsecaseFrom } from "../src/index.js";
import { Requirements, requirements, SignInScenes, User } from "./fixtures.js";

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
