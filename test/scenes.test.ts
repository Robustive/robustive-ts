import { describe, expect, it } from "vitest";
import { empty, Robustive, Scenario, UnknownScene, withValues } from "../src/index.js";
import { Requirements, requirements, SignInScenario, SignInScenes } from "./fixtures.js";

/**
 * シーン定義を値で持つことで、宣言に無いシーン名を実行時に検出する（→ docs/SPEC.md D-17, R-11）。
 * 型の上では到達できないので、不正なアクセスは NOCARE 経由で行う。
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

const U = new Robustive<Requirements>(requirements);

describe("empty / withValues", () => {
    it("実行時の値はどちらも凍結された空オブジェクト", () => {
        expect(empty).toEqual({});
        expect(Object.isFrozen(empty)).toBe(true);
        expect(withValues<{ id: string }>()).toEqual({});
        expect(Object.isFrozen(withValues())).toBe(true);
    });

    it("定義のキーがそのまま実行時に残る", () => {
        expect(Object.keys(SignInScenes.basics)).toEqual(["userInputs", "validate", "confirm"]);
        expect(Object.keys(SignInScenes.alternatives)).toEqual([]);
        expect(Object.keys(SignInScenes.goals)).toEqual(["success", "invalid", "confirm"]);
    });
});

describe("ScenarioFactory のシーン検証", () => {
    it("宣言済みのシーン名なら Usecase を生成する", () => {
        const usecase = U.authentication.signIn.goals.confirm({ id: "alice" });

        expect(usecase.scene).toBe("confirm");
        expect(usecase.course).toBe("goals");
    });

    it("宣言に無いシーン名はアクセスした時点で UnknownScene を throw する", () => {
        expect(() => (U.authentication.signIn.basics as Loose).typo)
            .toThrow(UnknownScene);
        expect(() => (U.authentication.signIn.basics as Loose).typo)
            .toThrow("Unknown scene \"typo\" in authentication.signIn.basics.");
    });

    it("コースが違えば同じ名前でも拒否する", () => {
        // "success" は goals にしか無い
        expect(() => (U.authentication.signIn.basics as Loose).success).toThrow(UnknownScene);
        expect(() => U.authentication.signIn.goals.success({ id: "alice" })).not.toThrow();
    });

    it("empty なコースはどんな名前も拒否する", () => {
        expect(() => (U.authentication.signIn.alternatives as Loose).anything)
            .toThrow("Unknown scene \"anything\" in authentication.signIn.alternatives.");
    });
});

describe("CourseSelector.keys のシーン検証", () => {
    it("宣言済みなら名前を返し、無ければ throw する", () => {
        expect(U.authentication.signIn.keys.basics.validate).toBe("validate");
        expect(() => (U.authentication.signIn.keys.basics as Loose).typo)
            .toThrow("Unknown scene \"typo\" in authentication.signIn.basics.");
    });
});

describe("Scenario 内のファクトリのシーン検証", () => {
    const scenario = new SignInScenario("authentication", "signIn", "id");

    it("this.basics 等は宣言済みのシーンの Context を作る", () => {
        expect(scenario.basics.validate({ id: "alice" })).toEqual({ scene: "validate", course: "basics", id: "alice" });
    });

    it("this.basics 等は宣言に無いシーン名で throw する", () => {
        expect(() => (scenario.goals as Loose).typo).toThrow(UnknownScene);
        expect(() => (scenario.goals as Loose).typo).toThrow("Unknown scene \"typo\" in goals.");
    });

    it("this.keys も同様に検証する", () => {
        expect(scenario.keys.goals.invalid).toBe("invalid");
        expect(() => (scenario.keys.alternatives as Loose).typo).toThrow(UnknownScene);
    });

    it("static scenes を持たないサブクラスは生成時に失敗する", () => {
        class Bare extends Scenario<SignInScenes> {}

        expect(() => new Bare("authentication", "signIn", "id")).toThrow("Bare must declare \"static readonly scenes\".");
    });
});
