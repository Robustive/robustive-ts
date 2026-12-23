import { AbstractActor, Authorizations, Context, empty, IScenarioDelegate, Scenario, Scenes, withValues } from "../src/index.js";

/**
 * 始められる scene（entry）が kind ごとに違うユースケース（→ docs/SPEC.md D-22）。
 * - userAttaches は frontend が trigger する scene。user だけの entry。
 * - systemStores は backend が外から受ける scene。user だけの entry。agent の flow も、途中でここを通る。
 * - agentWritesLog は agent と pmo の entry。pmoReads は pmo だけの entry。
 * - systemRetries は flow の途中にしか現れない scene で、どの kind も列挙していない（誰も始められない）。
 * - service は key だけを持ち、entry を持たない。nobody は key も持たない。どちらも、何も始められない。
 */
export const AttachScenes = {
    basics: {
        userAttaches: withValues<{ file: string }>()
        , systemStores: withValues<{ file: string }>()
    }
    , alternatives: {
        agentWritesLog: withValues<{ file: string }>()
        , pmoReads: empty
        , systemRetries: withValues<{ file: string }>()
    }
    , goals: {
        stored: withValues<{ file: string }>()
        , read: empty
        , signInRequired: empty
    }
} satisfies Scenes;
export type AttachScenes = typeof AttachScenes;

export type Kind = "nobody" | "user" | "agent" | "pmo" | "service";

export const attachAuthorizations = {
    user: { basics: ["userAttaches", "systemStores"] }
    , agent: { alternatives: ["agentWritesLog"] }
    , pmo: { alternatives: ["agentWritesLog", "pmoReads"] }
    , service: {}
} satisfies Authorizations<AttachScenes, Kind>;

export type AttachDirective = { statusCode: number } | null;
export type AttachDelegate = IScenarioDelegate<AttachScenes, AttachDirective>;

/** next が呼ばれた scene の名前を積む。テストごとに clear すること。 */
export const performed: string[] = [];

export const attachNext: NonNullable<AttachDelegate["next"]> = (to, _actor, scenario): Promise<Context<AttachScenes, AttachDirective>> => {
    performed.push(to.scene);
    switch (to.scene) {
    case "userAttaches":
        return scenario.just(scenario.basics.systemStores({ file: to.file }));
    case "agentWritesLog":
    case "systemRetries":
        return scenario.just(scenario.basics.systemStores({ file: to.file }));
    case "systemStores":
        return scenario.just(scenario.goals.stored({ file: to.file }));
    case "pmoReads":
        return scenario.just(scenario.goals.read());
    default:
        throw new Error(`not implemented: ${ String(to.scene) }`);
    }
};

export class AttachScenario extends Scenario<AttachScenes, AttachDirective> {
    static readonly scenes = AttachScenes;
    static readonly authorizations = attachAuthorizations;

    constructor(domain: string, usecase: string, id: string) {
        super(domain, usecase, id);
        this.delegate = { next: attachNext };
    }
}

export class Actor<K extends Kind> extends AbstractActor<{ name: string }, K> {
    constructor(readonly kind: K) {
        super({ name: kind });
    }
}

export const attachRequirements = { attachment: { attach: AttachScenario } };
export type AttachRequirements = typeof attachRequirements;
