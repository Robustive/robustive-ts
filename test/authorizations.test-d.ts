import { describe, expectTypeOf, it } from "vitest";
import { AbstractActor, Authorizations, AuthorizedKinds, EntriesOf, Context, empty, IActor, InteractResultType, IScenarioDelegate, Robustive, ScenariosWithoutAuthorizations, Scenario, ScenarioDelegateWrapper, Scenes, Usecase, withValues } from "../src/index.js";
import { Actor, attachAuthorizations, AttachDirective, AttachRequirements, attachRequirements, AttachScenario, AttachScenes, Kind } from "./authorizationFixtures.js";

/**
 * kind、static authorizations、authorize、unauthorized の型（→ docs/SPEC.md D-22, D-23, D-24）。
 */
const R = new Robustive<AttachRequirements>(attachRequirements);

describe("Authorizations の型", () => {
    it("scene 名と kind を絞り、literal 型を残す", () => {
        expectTypeOf(attachAuthorizations.user.basics).toEqualTypeOf<("userAttaches" | "systemStores")[]>();
        expectTypeOf(attachAuthorizations.pmo.alternatives).toEqualTypeOf<("agentWritesLog" | "pmoReads")[]>();
    });

    it("どの Scenario の宣言も、Authorizations<Scenes> に cast なしで代入できる（まとめて読むための広い型）", () => {
        const tables: Authorizations<Scenes>[] = [AttachScenario.authorizations, { user: { basics: ["a"] }, nobody: {} }];
        const lists = (table: Authorizations<Scenes>, kind: string, scene: string): boolean => table[kind]?.basics?.includes(scene) ?? false;

        expectTypeOf(tables).toEqualTypeOf<Authorizations<Scenes>[]>();
        expectTypeOf(lists).returns.toBeBoolean();
    });

    it("key だけで entry の無い kind を書ける", () => {
        const table = { service: {} } satisfies Authorizations<AttachScenes, Kind>;

        expectTypeOf(table).toExtend<Authorizations<AttachScenes, Kind>>();
    });

    it("宣言に無い scene 名、別の course の scene 名を拒否する", () => {
        // @ts-expect-error typo は scenes に無い
        ({ user: { basics: ["typo"] } }) satisfies Authorizations<AttachScenes, Kind>;
        // @ts-expect-error agentWritesLog は alternatives の scene
        ({ user: { basics: ["agentWritesLog"] } }) satisfies Authorizations<AttachScenes, Kind>;
    });

    it("goals は entry にできない", () => {
        // @ts-expect-error goals は書けない
        ({ user: { goals: ["stored"] } }) satisfies Authorizations<AttachScenes, Kind>;
    });

    it("一覧に無い kind を拒否する", () => {
        // @ts-expect-error admin は Kind に無い
        ({ admin: { basics: ["systemStores"] } }) satisfies Authorizations<AttachScenes, Kind>;
    });

    it("scene の無い course（empty）には、何も書けない", () => {
        type NoAlternatives = { basics: { start: Record<string, never> }; alternatives: Record<string, never>; goals: { done: Record<string, never> } };

        ({ user: { basics: ["start"], alternatives: [] } }) satisfies Authorizations<NoAlternatives, Kind>;
        // @ts-expect-error alternatives に scene は無い
        ({ user: { alternatives: ["start"] } }) satisfies Authorizations<NoAlternatives, Kind>;
    });
});

describe("AuthorizedKinds: entry を始められる kind を、宣言の型から導く", () => {
    type Table = typeof attachAuthorizations;

    it("その scene を列挙している kind の union になる", () => {
        expectTypeOf<AuthorizedKinds<Table, "basics", "systemStores">>().toEqualTypeOf<"user">();
        expectTypeOf<AuthorizedKinds<Table, "alternatives", "agentWritesLog">>().toEqualTypeOf<"agent" | "pmo">();
        expectTypeOf<AuthorizedKinds<Table, "alternatives", "pmoReads">>().toEqualTypeOf<"pmo">();
    });

    it("EntriesOf: その course で、どれかの kind が列挙している scene の名前", () => {
        expectTypeOf<EntriesOf<Table, "basics">>().toEqualTypeOf<"userAttaches" | "systemStores">();
        expectTypeOf<EntriesOf<Table, "alternatives">>().toEqualTypeOf<"agentWritesLog" | "pmoReads">();
    });

    it("entry でない scene、宣言に無い名前、course 違いは、never にならず型エラーになる", () => {
        // 名前を変えたとき、黙って「だれも通さない型」になるのを防ぐ（Inspector の指摘、2026-12-18）
        // @ts-expect-error systemRetries は、どの kind も列挙していない
        type NotEntry = AuthorizedKinds<Table, "alternatives", "systemRetries">;
        // @ts-expect-error typo は宣言に無い
        type Typo = AuthorizedKinds<Table, "basics", "typo">;
        // @ts-expect-error agentWritesLog は alternatives の entry
        type WrongCourse = AuthorizedKinds<Table, "basics", "agentWritesLog">;
        // @ts-expect-error goals は entry にならない
        type Goals = AuthorizedKinds<Table, "goals", "stored">;

        expectTypeOf<[NotEntry, Typo, WrongCourse, Goals]>().toBeArray();
    });

    it("entry の handler が受け取る actor の型に使える", () => {
        type AnyActor = Actor<"nobody"> | Actor<"user"> | Actor<"agent"> | Actor<"pmo"> | Actor<"service">;
        type StartsAgentWritesLog = Extract<AnyActor, { kind: AuthorizedKinds<Table, "alternatives", "agentWritesLog"> }>;

        expectTypeOf<StartsAgentWritesLog>().toEqualTypeOf<Actor<"agent"> | Actor<"pmo">>();
    });
});

describe("Robustive は static authorizations を要求する", () => {
    it("持たない Scenario は DomainRequirements を満たさない", () => {
        class Bare extends Scenario<AttachScenes> {
            static readonly scenes = AttachScenes;
        }
        const bare = { attachment: { attach: Bare } };

        // @ts-expect-error static authorizations が無い
        new Robustive<typeof bare>(bare);
    });

    it("scenes に無い scene 名を列挙した Scenario を拒否する（satisfies を付け忘れても止まる）", () => {
        class Typo extends Scenario<AttachScenes> {
            static readonly scenes = AttachScenes;
            static readonly authorizations = { user: { basics: ["typo"] } } as const;
        }
        const typo = { attachment: { attach: Typo } };

        // @ts-expect-error typo は scenes に無い
        new Robustive<typeof typo>(typo);
    });

    it("宣言の無い Scenario を、\"domain.usecase\" の union で全部挙げられる", () => {
        class Bare extends Scenario<AttachScenes> {
            static readonly scenes = AttachScenes;
        }
        void Bare;
        type Mixed = { attachment: { attach: typeof AttachScenario; bare1: typeof Bare }; other: { bare2: typeof Bare } };

        expectTypeOf<ScenariosWithoutAuthorizations<Mixed>>().toEqualTypeOf<"attachment.bare1" | "other.bare2">();
        expectTypeOf<ScenariosWithoutAuthorizations<AttachRequirements>>().toEqualTypeOf<never>();
    });

    it("エラーは new Robustive の引数にだけ出る。Robustive<R> や Usecase<R, …> を使う箇所には波及しない", () => {
        class Bare extends Scenario<AttachScenes> {
            static readonly scenes = AttachScenes;
        }
        void Bare;
        type Bad = { attachment: { attach: typeof Bare } };

        // 宣言が 1 つ無いだけで、R を使う全箇所がエラーになると、元の 1 件が埋もれる（→ docs/SPEC.md D-22）
        expectTypeOf<Usecase<Bad, "attachment", "attach">["name"]>().toEqualTypeOf<"attach">();
        expectTypeOf<Robustive<Bad>["keys"]["attachment"]>().toEqualTypeOf<"attachment">();
    });

    it("正しく宣言した Scenario は通る", () => {
        expectTypeOf(R.attachment.attach.basics.systemStores).toBeFunction();
    });
});

describe("actor の kind", () => {
    it("IActor は readonly kind を要求する", () => {
        // @ts-expect-error kind が無い
        const withoutKind: IActor<{ name: string }> = { user: null };
        void withoutKind;

        expectTypeOf<IActor<null, Kind>["kind"]>().toEqualTypeOf<Kind>();
        expectTypeOf<IActor<null>["kind"]>().toEqualTypeOf<string>();
    });

    it("AbstractActor のサブクラスは kind を持たなければならず、literal 型になる", () => {
        // @ts-expect-error kind を実装していない
        class Missing extends AbstractActor<null, Kind> {}
        void Missing;

        class Pmo extends AbstractActor<null, Kind> {
            readonly kind = "pmo";
        }
        class User extends AbstractActor<null, Kind> {
            readonly kind = "user";
        }
        expectTypeOf<Pmo["kind"]>().toEqualTypeOf<"pmo">();
        // kind で絞り込める（discriminated union になる）
        expectTypeOf<Extract<Pmo | User, { kind: "pmo" }>>().toEqualTypeOf<Pmo>();
    });

    it("isAuthorizedTo は無くなった", () => {
        expectTypeOf<IActor<null>>().not.toHaveProperty("isAuthorizedTo");
        expectTypeOf<IActor<null>>().toHaveProperty("canAccessPage");
    });
});

describe("authorize の引数", () => {
    type Delegate = IScenarioDelegate<AttachScenes, AttachDirective>;

    it("実装する側は、3 引数でも 5 引数でも書ける", () => {
        const three: Delegate = { authorize: (actor, domain, usecase) => actor.user !== null && String(domain) !== String(usecase) };
        const five: Delegate = {
            authorize: (_actor, _domain, _usecase, course, scene) => {
                expectTypeOf(course).toEqualTypeOf<"basics" | "alternatives" | "goals">();
                expectTypeOf(scene).toEqualTypeOf<string>();
                return true;
            }
        };
        void [three, five];
    });

    it("呼び出す側は、course と scene を省けない", () => {
        const scenario = new AttachScenario("attachment", "attach", "id");
        const actor = new Actor("user");

        scenario.authorize(actor, "attachment", "attach", "basics", "systemStores");
        // @ts-expect-error course と scene が要る
        scenario.authorize(actor, "attachment", "attach");
    });

    it("ScenarioDelegateWrapper を継いで super へ渡すときも、省けない", () => {
        class Dropping extends ScenarioDelegateWrapper<AttachScenes, AttachDirective> {
            authorize(actor: IActor<null>, domain: string, usecase: string): boolean {
                // @ts-expect-error course と scene を渡していない
                return super.authorize(actor, domain, usecase);
            }
        }
        void Dropping;
    });
});

describe("unauthorized の型", () => {
    it("actor、course と scene の名前、scenario を受け取り、goal の Promise か undefined を返す", () => {
        const delegate: IScenarioDelegate<AttachScenes, AttachDirective> = {
            unauthorized: (actor, course, scene, scenario) => {
                expectTypeOf(course).toEqualTypeOf<"basics" | "alternatives" | "goals">();
                expectTypeOf(scene).toEqualTypeOf<string>();
                return actor.kind === "nobody"
                    ? scenario.withDirective(scenario.goals.signInRequired(), { statusCode: 401 })
                    : undefined;
            }
        };

        expectTypeOf(delegate.unauthorized).returns.toEqualTypeOf<Promise<Context<AttachScenes, AttachDirective>> | undefined>();
    });

    it("success の結果に、optional な unauthorized: true が付く。failure には無い", async () => {
        const result = await R.attachment.attach.basics.systemStores({ file: "a" }).interactedBy(new Actor("user"));

        if (result.type === InteractResultType.success) {
            expectTypeOf(result.unauthorized).toEqualTypeOf<true | undefined>();
        } else {
            expectTypeOf(result).not.toHaveProperty("unauthorized");
        }
    });
});

describe("literal 型を残さない書き方", () => {
    it("withValues の型はそのまま（Scenes と Context は変わらない）", () => {
        const scenes = { basics: { a: withValues<{ x: number }>() }, alternatives: empty, goals: { z: empty } } satisfies Scenes;

        expectTypeOf(scenes.basics.a).toEqualTypeOf<{ x: number }>();
    });
});
