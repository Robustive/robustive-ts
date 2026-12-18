/* eslint-disable @typescript-eslint/no-unused-vars */
import { describe, expectTypeOf, it } from "vitest";
import { Context, empty, Empty, Robustive, Scenario, Scenes, withValues } from "../src/index.js";
import { requirements, SignInScenario, SignInScenes } from "./fixtures.js";

/**
 * 値から導いた型が、従来の手書きの型定義と同じ形になること。
 * DomainRequirements が `static scenes` を要求し、`Scenario<Z>` との食い違いを拒否すること
 * （→ docs/SPEC.md D-17）。
 */
describe("typeof で導く Scenes", () => {
    it("手書きの型定義と同じ形になる", () => {
        expectTypeOf<SignInScenes>().toEqualTypeOf<{
            basics: {
                userInputs: { id: string };
                validate: { id: string };
                confirm: { id: string };
            };
            alternatives: Empty;
            goals: {
                success: { id: string };
                invalid: { reason: string };
                confirm: { id: string };
            };
        }>();
    });

    it("withValues は型引数をそのまま返し、empty は Empty", () => {
        expectTypeOf(withValues<{ id: string }>()).toEqualTypeOf<{ id: string }>();
        expectTypeOf(empty).toEqualTypeOf<Empty>();
    });

    it("値から導いた型でも Context は Discriminated Union になる", () => {
        type Invalid = Extract<Context<SignInScenes>, { scene: "invalid" }>;

        expectTypeOf<Invalid["course"]>().toEqualTypeOf<"goals">();
        expectTypeOf<Invalid["reason"]>().toEqualTypeOf<string>();
    });

    it("alternatives は empty でも {} でも Scenes を満たし、Context にキーを足さない", () => {
        const withLiteral = {
            basics: { start: empty }
            , alternatives: {}
            , goals: { done: empty }
        } satisfies Scenes;
        type WithLiteral = typeof withLiteral;

        expectTypeOf<Context<WithLiteral>["scene"]>().toEqualTypeOf<"start" | "done">();
    });
});

describe("DomainRequirements と static scenes", () => {
    it("static scenes の無い Scenario は DomainRequirements を満たさない", () => {
        class Bare extends Scenario<SignInScenes> {
            static readonly authorizations = {};
        }
        const bare = { authentication: { bare: Bare } };

        // @ts-expect-error static scenes が無い
        new Robustive<typeof bare>(bare);
    });

    it("static scenes が Scenario<Z> の Z と食い違えば拒否する", () => {
        const OtherScenes = {
            basics: { other: empty }
            , alternatives: empty
            , goals: { done: empty }
        } satisfies Scenes;

        class Mismatch extends Scenario<SignInScenes> {
            static readonly scenes = OtherScenes;
            static readonly authorizations = {};
        }
        const mismatched = { authentication: { mismatch: Mismatch } };

        // @ts-expect-error static scenes と Scenario<Z> が一致しない
        new Robustive<typeof mismatched>(mismatched);
    });

    it("Robustive のメンバーと同じ名前のドメインは拒否する（→ docs/SPEC.md D-18）", () => {
        const reserved = { usecaseFrom: { signIn: SignInScenario } };

        // @ts-expect-error usecaseFrom はドメイン名に使えない
        new Robustive<typeof reserved>(reserved);
    });

    it("一致していれば受け入れる", () => {
        expectTypeOf(new Robustive(requirements).authentication.signIn.keys.goals.invalid).toEqualTypeOf<"invalid">();
    });
});
