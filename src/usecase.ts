import { IActor } from "./actor";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type NOCARE = any;

type PreFlatten<Z> = {
    [C in keyof Z as C extends string
        ? Z[C] extends Empty // for empty alternatives
            ? never
            : `${C}.${keyof Z[C] & string}`
        : C
    ] : Z[C];
};

type Flatten<Z> = {
    [CK in keyof PreFlatten<Z>] : CK extends `${infer C extends keyof Z & string}.${string}`
        ? CK extends `${string}.${infer K extends keyof Z[C] & string}`
            ? Z[C][K]
            : never
        : never;
};

// Courses are fixed to these three (see docs/SPEC.md D-2).
export type Courses = "basics" | "alternatives" | "goals";
type Basics = Extract<Courses, "basics">;
type Alternatives = Extract<Courses, "alternatives">;
type Goals = Extract<Courses, "goals">;

type ContextualValues = Record<string, object>;
export type Empty = Record<string, never>;

export type Scenes = {
    basics: ContextualValues;
    alternatives: ContextualValues;
    goals: ContextualValues;
};

type EntryCourses = Exclude<Courses, "goals">;
type EntryScenes<Z extends Scenes, C extends EntryCourses> = Z[C] extends Empty ? readonly [] : readonly StringKeyof<Z[C]>[];

/**
 * Which kinds of actors may start a usecase, and at which entries (see docs/SPEC.md D-22).
 * A key is the `kind` of an actor; its value lists the scenes that kind may start the usecase at, by course.
 * A scene no kind lists cannot be started by anyone. A kind without any entry (`{ user: {} }`) cannot start anything,
 * the same as a kind that is not a key.
 *
 * ```
 * static readonly authorizations = {
 *     user: { basics: ["userInputs"] }
 *     , agent: { alternatives: ["agentWritesLog"] }
 * } satisfies Authorizations<SignInScenes, ActorKind>;
 * ```
 * Write it as an object literal: tools read it from the source.
 */
export type Authorizations<Z extends Scenes, Kind extends string = string> = {
    readonly [K in Kind]?: { readonly [C in EntryCourses]?: EntryScenes<Z, C> };
};

/**
 * The entries of the course `C`, the scenes some kind may start at, derived from the type of an `authorizations` table.
 * Useful to key a table by the scenes a usecase may start at.
 */
export type EntriesOf<T, C extends EntryCourses> = {
    [K in keyof T]: T[K] extends { readonly [P in C]: readonly (infer N)[] } ? N : never
}[keyof T];

/**
 * The kinds that may start at the entry `S` of the course `C`, derived from the type of an `authorizations` table.
 * `S` must be an entry of that course: a scene no kind lists does not compile, rather than silently giving `never`.
 */
export type AuthorizedKinds<T, C extends EntryCourses, S extends EntriesOf<T, C>> = {
    [K in keyof T]: T[K] extends { readonly [P in C]: readonly (infer N)[] } ? (S extends N ? K : never) : never
}[keyof T];

/**
 * Scenes are declared as a value so that the scene names survive to runtime (see docs/SPEC.md D-17).
 * `withValues<T>()` carries the type of the associated values; `empty` marks a scene without them.
 * Both are `{}` at runtime — only the keys matter.
 *
 * ```
 * export const SignInScenes = {
 *     basics: { userInputs: withValues<{ id: string }>(), confirm: empty }
 *     , alternatives: empty
 *     , goals: { success: withValues<{ id: string }>() }
 * } satisfies Scenes;
 * export type SignInScenes = typeof SignInScenes;
 * ```
 */
export const empty: Empty = Object.freeze({}) as Empty;
export const withValues = <T extends object>(): T => Object.freeze({}) as T;

export class UnknownScene extends Error {
    constructor(scene: string, course: Courses, domain?: string, usecase?: string) {
        const where = (domain !== undefined && usecase !== undefined) ? `${ domain }.${ usecase }.${ course }` : course;
        super(`Unknown scene "${ scene }" in ${ where }.`);
    }
}

/** Throws unless `scene` is declared in `scenes[course]`. Scenes come from the Scenario subclass's `static scenes`. */
const assertScene = (scenes: Scenes, course: Courses, scene: string, domain?: string, usecase?: string): void => {
    if (!Object.prototype.hasOwnProperty.call(scenes[course], scene)) {
        throw new UnknownScene(scene, course, domain, usecase);
    }
};

// Convert Scenes into Discriminated Union like { scene: "...", ... }
export type Context<Z extends Scenes, Directive = null> = {
    readonly [K in keyof Flatten<Z>]: K extends `${ infer C }.${ infer S }`
        ? Flatten<Z>[K] extends Empty
            ? { scene: S; course: C; directive?: Directive }
            : { scene: S; course: C; directive?: Directive } & Flatten<Z>[K]
        : never
}[keyof Flatten<Z>];

export type ContextOf<Z extends Scenes, C extends Courses, Directive = null> = {
    readonly [S in keyof Z[C]]:
    Z[C][S] extends Empty
        ? { scene: S; course: C; directive?: Directive }
        : { scene: S; course: C; directive?: Directive } & Z[C][S]
}[keyof Z[C]];

type SceneFactory<Z extends Scenes, C extends Courses> = Z[C] extends Empty
    ? Empty // for empty alternatives
    : {
        [K in keyof Z[C]]: K
    };

const SceneFactory = class SceneFactory<C extends Courses> {
    constructor(scenes: Scenes, course: C) {
        return new Proxy(this, {
            get(target, prop, receiver) { // prop = scene
                if ((typeof prop === "string") && !(prop in target)) {
                    assertScene(scenes, course, prop);
                    return prop;
                }
                return Reflect.get(target, prop, receiver);
            }
        });
    }
} as new <Z extends Scenes, C extends Courses>(scenes: Z, course: C) => SceneFactory<Z, C>;

type ContextFactory<Z extends Scenes, C extends Courses, Directive = null> = Z[C] extends Empty
    ? Empty // for empty alternatives
    : {
        [K in keyof Z[C]]: Z[C][K] extends Empty
            ? () => Extract<Context<Z, Directive>, { scene: K; course: C }>
            : (withValues: Z[C][K]) => Extract<Context<Z, Directive>, { scene: K; course: C }>
    };

/**
 * The context factory held by the scenario instance passed as an argument
 * to the next function of ScenarioDelegate, which is called during the execution
 * of a usecase scenario. This is used to create the context for the next scene.
 */
const ContextFactory = class ContextFactory<C extends Courses> {
    constructor(scenes: Scenes, course: C) {
        return new Proxy(this, {
            get(target, prop, receiver) { // prop = scene
                if ((typeof prop === "string") && !(prop in target)) {
                    assertScene(scenes, course, prop);
                    return (withValues?: ContextualValues) => {
                        return Object.freeze(Object.assign(withValues || {}, { "scene" : prop, course }));
                    };
                }
                return Reflect.get(target, prop, receiver);
            }
        });
    }
} as new <Z extends Scenes, C extends Courses, Directive = null>(scenes: Z, course: C) => ContextFactory<Z, C, Directive>;

/**
 * A Scenario subclass must expose its scenes as `static readonly scenes` so that
 * the factories can validate scene names at runtime (see docs/SPEC.md D-17),
 * and `static readonly authorizations` to declare who may start it (see docs/SPEC.md D-22).
 * The latter is not part of this constraint on purpose: it is only checked by ConsistentRequirements,
 * where `new Robustive(requirements)` is called, so that a missing declaration is reported once, there,
 * instead of at every use of `Robustive<R>`.
 */
type ScenarioConstructor<D extends string, U extends string> = (new (domain: D, usecase: U, id: string) => Scenario<NOCARE, NOCARE>) & { readonly scenes: Scenes };
type UsecaseScenarios<D extends string> = { [U in string] : ScenarioConstructor<D, U> };
export type DomainRequirements = { [D in string] :  UsecaseScenarios<D> };

type DomainKeys<R extends DomainRequirements> = {
    [D in keyof R]: D
};

type UsecaseKeys<R extends DomainRequirements, D extends keyof R> = {
    [U in keyof R[D]]: U
};

export type InferScenes<R extends DomainRequirements, D extends keyof R, U extends keyof R[D]> = {
    [U in keyof R[D]]: R[D][U] extends {
        new (domain: string, usecase: string, id: string): Scenario<infer Z extends Scenes, NOCARE>
    }
        ? Z
        : never
}[U];

export type InferDirective<R extends DomainRequirements, D extends keyof R, U extends keyof R[D]> = {
    [U in keyof R[D]]: R[D][U] extends {
        new (domain: string, usecase: string, id: string): Scenario<NOCARE, infer Directive>
    }
        ? Directive
        : never
}[U];

type SceneFactoryAdapter<R extends DomainRequirements, D extends keyof R, U extends keyof R[D], C extends Courses> = InferScenes<R, D, U>[C] extends Empty
    ? Empty // for Empty alternative
    : SceneFactory<InferScenes<R, D, U>, C>;

const SceneFactoryAdapter = class SceneFactoryAdapter<C extends Courses> {
    constructor(scenes: Scenes, course: C, domain: string, usecase: string) {
        return new Proxy(this, {
            get(target, prop, receiver) { // prop = scene
                if ((typeof prop === "string") && !(prop in target)) {
                    assertScene(scenes, course, prop, domain, usecase);
                    return prop;
                }
                return Reflect.get(target, prop, receiver);
            }
        });
    }
} as new <R extends DomainRequirements, D extends keyof R, U extends keyof R[D], C extends Courses>(scenes: InferScenes<R, D, U>, course: C, domain: D, usecase: U) => SceneFactoryAdapter<R, D, U, C>;

export type StringKeyof<T> = Extract<keyof T, string>;

// export type InferScenesInScenario<T> = T extends Scenario<infer Z extends Scenes> ? Z : never;

export interface IScenarioDelegate<Z extends Scenes, Directive = null> {
    next?<A extends IActor<NOCARE>, S extends Scenario<Z, Directive>>(to: Context<Z, Directive>, actor: A, scenario: S): Promise<Context<Z, Directive>>;
    /**
     * An additional check on top of the `static authorizations` of the scenario: both must pass (see docs/SPEC.md D-22, D-23).
     * `course` and `scene` are those of the scene about to be performed.
     */
    authorize?<A extends IActor<NOCARE>, R extends DomainRequirements, D extends StringKeyof<R>, U extends StringKeyof<R[D]>>(actor: A, domain: D, usecase: U, course: Courses, scene: string): boolean;
    /**
     * Where a refused run ends (see docs/SPEC.md D-24). Return a context in `goals` to end the run there as a success
     * marked `unauthorized`; return `undefined` to reject with `ActorNotAuthorizedToInteractIn`, as without this method.
     * Only the names of the scene the actor tried to start are given: its values have not been validated.
     */
    unauthorized?<A extends IActor<NOCARE>, S extends Scenario<Z, Directive>>(actor: A, course: Courses, scene: string, scenario: S): Promise<Context<Z, Directive>> | undefined;
    complete?<A extends IActor<NOCARE>, R extends DomainRequirements, D extends keyof R, U extends keyof R[D]>(withResult: InteractResult<R, D, U, A, Z, Directive>): void;
}

/*
 * What happens when a delegate, or one of its methods, is missing (→ docs/SPEC.md 3.3, D-12).
 * Scenario and ScenarioDelegateWrapper both go through these, so that the behavior is written in one place.
 * The method is called on the delegate itself to keep its `this`.
 */
const delegateNext = <Z extends Scenes, Directive, A extends IActor<NOCARE>, S extends Scenario<Z, Directive>>(delegate: IScenarioDelegate<Z, Directive> | undefined, to: Context<Z, Directive>, actor: A, scenario: S): Promise<Context<Z, Directive>> => {
    if (delegate !== undefined && delegate.next !== undefined) {
        return delegate.next(to, actor, scenario);
    }
    return Promise.reject(new Error());
};

const delegateAuthorize = <Z extends Scenes, Directive, A extends IActor<NOCARE>, R extends DomainRequirements, D extends StringKeyof<R>, U extends StringKeyof<R[D]>>(delegate: IScenarioDelegate<Z, Directive> | undefined, actor: A, domain: D, usecase: U, course: Courses, scene: string): boolean => {
    if (delegate !== undefined && delegate.authorize !== undefined) {
        return delegate.authorize(actor, domain, usecase, course, scene);
    }
    return true;
};

const delegateUnauthorized = <Z extends Scenes, Directive, A extends IActor<NOCARE>, S extends Scenario<Z, Directive>>(delegate: IScenarioDelegate<Z, Directive> | undefined, actor: A, course: Courses, scene: string, scenario: S): Promise<Context<Z, Directive>> | undefined => {
    if (delegate !== undefined && delegate.unauthorized !== undefined) {
        return delegate.unauthorized(actor, course, scene, scenario);
    }
    return undefined;
};

const delegateComplete = <Z extends Scenes, Directive, A extends IActor<NOCARE>, R extends DomainRequirements, D extends keyof R, U extends keyof R[D]>(delegate: IScenarioDelegate<Z, Directive> | undefined, withResult: InteractResult<R, D, U, A, Z, Directive>): void => {
    if (delegate !== undefined && delegate.complete !== undefined) {
        delegate.complete(withResult);
    }
};

/**
 * A delegate that forwards `next`, `authorize`, `unauthorized` and `complete` to the delegate it wraps.
 * Extend it and override only the methods you add something to, calling `super` for the original behavior.
 * A method the wrapped delegate does not have behaves as it does when a scenario finds it missing:
 * `next` rejects, `authorize` returns true, `unauthorized` returns undefined and `complete` does nothing.
 *
 * Wrapping by hand, such as `{ ...inner, complete }`, drops the methods of a delegate written as a class,
 * and a dropped `authorize` authorizes everyone.
 */
export class ScenarioDelegateWrapper<Z extends Scenes, Directive = null> implements IScenarioDelegate<Z, Directive> {
    readonly #wrapped: IScenarioDelegate<Z, Directive>;

    constructor(wrapped: IScenarioDelegate<Z, Directive>) {
        if (typeof wrapped !== "object" || wrapped === null) {
            throw new TypeError("ScenarioDelegateWrapper requires a delegate to wrap.");
        }
        this.#wrapped = wrapped;
    }

    next<A extends IActor<NOCARE>, S extends Scenario<Z, Directive>>(to: Context<Z, Directive>, actor: A, scenario: S): Promise<Context<Z, Directive>> {
        return delegateNext(this.#wrapped, to, actor, scenario);
    }

    authorize<A extends IActor<NOCARE>, R extends DomainRequirements, D extends StringKeyof<R>, U extends StringKeyof<R[D]>>(actor: A, domain: D, usecase: U, course: Courses, scene: string): boolean {
        return delegateAuthorize(this.#wrapped, actor, domain, usecase, course, scene);
    }

    unauthorized<A extends IActor<NOCARE>, S extends Scenario<Z, Directive>>(actor: A, course: Courses, scene: string, scenario: S): Promise<Context<Z, Directive>> | undefined {
        return delegateUnauthorized(this.#wrapped, actor, course, scene, scenario);
    }

    complete<A extends IActor<NOCARE>, R extends DomainRequirements, D extends keyof R, U extends keyof R[D]>(withResult: InteractResult<R, D, U, A, Z, Directive>): void {
        delegateComplete(this.#wrapped, withResult);
    }
}

const hasOwn = (target: object, key: string): boolean => Object.prototype.hasOwnProperty.call(target, key);
const entryCourses: readonly string[] = ["basics", "alternatives"] satisfies EntryCourses[];

// The authorizations of a scenario are kept outside the instance so that a subclass cannot shadow them.
const authorizationsStore = new WeakMap<object, Authorizations<Scenes>>();

const listsScene = (granted: unknown, course: string, scene: string): boolean => {
    if (typeof granted !== "object" || granted === null || !hasOwn(granted, course)) { return false; }
    const scenes = (granted as Record<string, unknown>)[course];
    return Array.isArray(scenes) && scenes.includes(scene);
};

/** A scene is an entry, a scene a usecase may start at, when some kind lists it. Scenes in goals are never entries. */
const isEntry = (authorizations: Authorizations<Scenes>, course: string, scene: string): boolean => {
    return entryCourses.includes(course)
        && Object.keys(authorizations).some(kind => listsScene(authorizations[kind], course, scene));
};

/**
 * The check by `static authorizations` (see docs/SPEC.md D-22).
 * The kind of the actor must be a key. In addition, the scene the usecase starts at must be listed by that kind:
 * a scene no kind lists cannot be started by anyone. A scene reached in the middle of a flow is only subject to the first check.
 */
const authorizedByDeclaration = (authorizations: Authorizations<Scenes> | undefined, actor: IActor<NOCARE>, course: string, scene: string, atStart: boolean): boolean => {
    const kind: unknown = (actor as { kind?: unknown } | null | undefined)?.kind;
    if (authorizations === undefined || typeof kind !== "string" || !hasOwn(authorizations, kind)) { return false; }
    if (!atStart) { return true; }
    return listsScene(authorizations[kind], course, scene);
};

// for declaring like "SomeScenario<SomeScenes>", cannot use generics parameters "D extends UsecaseDefinitions, U extends keyof D"
export class Scenario<Z extends Scenes, Directive = null> {
    readonly domain: string;
    readonly usecase: string;
    readonly id: string;
    delegate?: IScenarioDelegate<Z, Directive>;
    readonly keys: {
        readonly basics : SceneFactory<Z, Basics>;
        readonly alternatives : SceneFactory<Z, Alternatives>;
        readonly goals : SceneFactory<Z, Goals>;
    };
    readonly basics: ContextFactory<Z, Basics, Directive>;
    readonly alternatives: ContextFactory<Z, Alternatives, Directive>;
    readonly goals: ContextFactory<Z, Goals, Directive>;

    constructor(domain: string, usecase: string, id: string) {
        this.domain = domain;
        this.usecase = usecase;
        this.id = id;
        // The subclass declares its scenes as `static readonly scenes` (see docs/SPEC.md D-17).
        const scenes = (new.target as unknown as { scenes?: Z }).scenes;
        if (scenes === undefined) {
            throw new Error(`${ new.target.name } must declare "static readonly scenes".`);
        }
        // ... and who may start it as `static readonly authorizations` (see docs/SPEC.md D-22).
        const authorizations = (new.target as unknown as { authorizations?: Authorizations<Scenes> }).authorizations;
        if (typeof authorizations !== "object" || authorizations === null) {
            throw new Error(`${ new.target.name } must declare "static readonly authorizations".`);
        }
        authorizationsStore.set(this, authorizations);
        this.keys = {
            basics: new SceneFactory<Z, Basics>(scenes, "basics")
            , alternatives: new SceneFactory<Z, Alternatives>(scenes, "alternatives")
            , goals: new SceneFactory<Z, Goals>(scenes, "goals")
        };
        this.basics = new ContextFactory<Z, Basics, Directive>(scenes, "basics");
        this.alternatives = new ContextFactory<Z, Alternatives, Directive>(scenes, "alternatives");
        this.goals = new ContextFactory<Z, Goals, Directive>(scenes, "goals");
    }

    next<A extends IActor<NOCARE>>(to: Context<Z, Directive>, actor: A): Promise<Context<Z, Directive>> {
        return delegateNext(this.delegate, to, actor, this);
    }

    just(next: Context<Z, Directive>) : Promise<Context<Z, Directive>> {
        return Promise.resolve(next);
    }

    withDirective(next: Context<Z, Directive>, directive: Directive) : Promise<Context<Z, Directive>> {
        return Promise.resolve({ ...next, directive } as Context<Z, Directive>);
    }

    /**
     * Determine whether the actor may start this usecase at the scene.
     * The `static authorizations` of the scenario and the `authorize` of the delegate must both pass
     * (see docs/SPEC.md D-22, D-23). A delegate without `authorize` adds no check.
     */
    authorize<A extends IActor<NOCARE>, R extends DomainRequirements, D extends StringKeyof<R>, U extends StringKeyof<R[D]>>(actor: A, domain: D, usecase: U, course: Courses, scene: string): boolean {
        return authorizedByDeclaration(authorizationsStore.get(this), actor, course, scene, true)
            && delegateAuthorize(this.delegate, actor, domain, usecase, course, scene);
    }

    unauthorized<A extends IActor<NOCARE>>(actor: A, course: Courses, scene: string): Promise<Context<Z, Directive>> | undefined {
        return delegateUnauthorized(this.delegate, actor, course, scene, this);
    }

    complete<A extends IActor<NOCARE>, R extends DomainRequirements, D extends keyof R, U extends keyof R[D]>(withResult: InteractResult<R, D, U, A, Z, Directive>): void {
        delegateComplete(this.delegate, withResult);
    }
}

export const InteractResultType = {
    success: "success"
    , failure: "failure"
} as const;

type InteractResultContext<R extends DomainRequirements, D extends keyof R, U extends keyof R[D], A extends IActor<NOCARE>, Z extends Scenes, Directive = null> = {
    [InteractResultType.success] : {
        id: string;
        actor : A;
        domain : D;
        usecase : U;
        startAt : Date;
        endAt : Date;
        elapsedTimeMs : number;
        performedScenario : Context<Z, Directive>[];
        lastSceneContext : Context<Z, Directive>;
        /** Set when the run was refused and ended at the goal given by `unauthorized` of the delegate (see docs/SPEC.md D-24). */
        unauthorized? : true;
    };
    [InteractResultType.failure] : {
        id: string;
        actor : A;
        domain : D;
        usecase : U;
        startAt : Date;
        endAt : Date;
        elapsedTimeMs : number;
        performedScenario : Context<Z, Directive>[];
        failedSceneContext : Context<Z, Directive>;
        error: Error;
    };
};

type InteractResultCase<R extends DomainRequirements, D extends keyof R, U extends keyof R[D], A extends IActor<NOCARE>, Z extends Scenes, Directive, K extends keyof InteractResultContext<R, D, U, A, Z, Directive>> = Record<"type", K> & InteractResultContext<R, D, U, A, Z, Directive>[K];

export type InteractResult<R extends DomainRequirements, D extends keyof R, U extends keyof R[D], A extends IActor<NOCARE>, Z extends Scenes, Directive = null> = {
    [K in keyof InteractResultContext<R, D, U, A, Z, Directive>] : InteractResultCase<R, D, U, A, Z, Directive, K>;
}[keyof InteractResultContext<R, D, U, A, Z, Directive>];


type InteractResultSelector<R extends DomainRequirements, D extends keyof R, U extends keyof R[D], A extends IActor<NOCARE>, Z extends Scenes, Directive = null> = {
    [K in keyof InteractResultContext<R, D, U, A, Z, Directive>] : (withValues: InteractResultContext<R, D, U, A, Z, Directive>[K]) => InteractResultCase<R, D, U, A, Z, Directive, K>;
};

const InteractResultFactory = class InteractResultFactory {
    constructor() {
        return new Proxy(this, {
            get(target, prop, receiver) {
                return ((typeof prop === "string") && !(prop in target))
                    ? (withValues: object) => {
                        return Object.freeze(Object.assign(withValues, { "type" : prop }));
                    }
                    : Reflect.get(target, prop, receiver);
            }
        });
    }
} as new <R extends DomainRequirements, D extends keyof R, U extends keyof R[D], A extends IActor<NOCARE>, Z extends InferScenes<R, D, U>, Directive = null>() => InteractResultSelector<R, D, U, A, Z, Directive>;

const generateId = (length: number) => {
    const S = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    return Array.from(crypto.getRandomValues(new Uint8Array(length))).map((n)=>S[n%S.length]).join("");
};

// Manage currentContext with WeakMap because UsecaseImple instances are frozen.
const currentContextStore = new WeakMap<object, NOCARE>();
// Usecases that have left the scene they were created at. Entries are only checked at that scene (see docs/SPEC.md D-22).
const progressedStore = new WeakSet<object>();
// Usecases that have been run to an end (a goal, or a truthy directive). They cannot be run again (see docs/SPEC.md D-27).
const finishedStore = new WeakSet<object>();
const isEnd = (context: { course?: unknown; directive?: unknown }): boolean => context.course === "goals" || !!context.directive;

/**
 * Asks the delegate where a refused run ends (see docs/SPEC.md D-24).
 * Resolves the goal, or rejects with ActorNotAuthorizedToInteractIn: when there is no goal,
 * when what comes back is not in goals, and when asking fails. Nothing else lets the actor through.
 */
const refusedGoal = <Z extends Scenes, Directive, A extends IActor<NOCARE>>(scenario: Scenario<Z, Directive>, actor: A, domain: unknown, usecase: unknown, course: Courses, scene: string): Promise<Context<Z, Directive>> => {
    const notAuthorized = (cause?: unknown) => new ActorNotAuthorizedToInteractIn(actor, domain, usecase, cause === undefined ? undefined : { cause });
    let refused: Promise<Context<Z, Directive>> | undefined;
    try {
        refused = scenario.unauthorized(actor, course, scene);
    } catch (error) {
        return Promise.reject(notAuthorized(error));
    }
    if (refused === undefined) {
        return Promise.reject(notAuthorized());
    }
    return Promise.resolve(refused).then(
        (goal) => {
            if (typeof goal !== "object" || goal === null || (goal as { course?: unknown }).course !== "goals") {
                throw notAuthorized(new Error("\"unauthorized\" of the delegate must resolve a scene in goals."));
            }
            return goal;
        }
        , (error) => { throw notAuthorized(error); }
    );
};

export class UsecaseImple<R extends DomainRequirements, D extends keyof R, U extends keyof R[D]> {
    readonly id: string;
    private readonly _domain: D;
    private readonly _usecase: U;
    private readonly _scenario: Scenario<InferScenes<R, D, U>, InferDirective<R, D, U>>;

    constructor(id: string, domain: D, usecase: U, initialContext: Context<InferScenes<R, D, U>, InferDirective<R, D, U>>, scenario: Scenario<InferScenes<R, D, U>, InferDirective<R, D, U>>) {
        this.id = id;
        this._domain = domain;
        this._usecase = usecase;
        this._scenario = scenario;
        currentContextStore.set(this, initialContext);
    }

    get currentContext(): Context<InferScenes<R, D, U>, InferDirective<R, D, U>> {
        return currentContextStore.get(this);
    }

    set currentContext(context: Context<InferScenes<R, D, U>, InferDirective<R, D, U>>) {
        currentContextStore.set(this, context);
    }

    set(delegate: IScenarioDelegate<InferScenes<R, D, U>, InferDirective<R, D, U>>): void {
        this._scenario.delegate = delegate;
    }

    /**
     * Step through the usecase scenario from the current scene to the next scene.
     * @param actor
     * @returns
     */
    progress<User, A extends IActor<User>>(actor: A): Promise<Context<InferScenes<R, D, U>, InferDirective<R, D, U>>> {
        const at = this.currentContext as { course: Courses; scene: string };
        if (!this._authorize(actor, at.course, at.scene)) {
            return refusedGoal(this._scenario, actor, this._domain, this._usecase, at.course, at.scene)
                .then(goal => {
                    this.currentContext = goal;
                    progressedStore.add(this);
                    finishedStore.add(this);
                    return goal;
                });
        }
        return this._scenario.next(this.currentContext, actor)
            .then(nextScene => {
                this.currentContext = nextScene;
                progressedStore.add(this);
                if (isEnd(nextScene)) { finishedStore.add(this); } else { finishedStore.delete(this); }
                return nextScene;
            });
    }

    // The declaration is checked here rather than through Scenario#authorize, because only the usecase knows whether it is at its first scene.
    private _authorize<A extends IActor<NOCARE>>(actor: A, course: Courses, scene: string): boolean {
        return authorizedByDeclaration(authorizationsStore.get(this._scenario), actor, course, scene, !progressedStore.has(this))
            && delegateAuthorize(this._scenario.delegate, actor, this._domain as Extract<D, string>, this._usecase as Extract<U, string>, course, scene);
    }

    /**
     * Execute the use case to completion according to the defined scenario.
     * Recursion terminates when the last scene reaches `course === "goals"`,
     * or when the resolved context carries a truthy `directive` defined by the consumer.
     * @param actor
     * @returns
     */
    interactedBy<User, A extends IActor<User>>(
        actor: A,
        recursiveWrapper?: (recursive: () => Promise<InteractResult<R, D, U, A, InferScenes<R, D, U>, InferDirective<R, D, U>>>) => Promise<InteractResult<R, D, U, A, InferScenes<R, D, U>, InferDirective<R, D, U>>>
    ): Promise<InteractResult<R, D, U, A, InferScenes<R, D, U>, InferDirective<R, D, U>>> {
        if (finishedStore.has(this)) {
            // Before the authorization: nothing of a finished usecase runs again (see docs/SPEC.md D-27).
            return Promise.reject(new Error(`The usecase "${ String(this._domain) }.${ String(this._usecase) }" (${ this.id }) has already been run to its end. Create a new one to run it again.`));
        }
        const startAt = new Date();
        const InteractResult = new InteractResultFactory<R, D, U, A, InferScenes<R, D, U>, InferDirective<R, D, U>>();

        const recursive = (scenario: Context<InferScenes<R, D, U>, InferDirective<R, D, U>>[]): Promise<Context<InferScenes<R, D, U>, InferDirective<R, D, U>>[]> => {
            const lastScene = scenario.slice(-1)[0];
            if (lastScene.course === "goals" || lastScene.directive) { // exit criteria
                return Promise.resolve(scenario);
            }

            return this._scenario.next(lastScene, actor)
                .then((nextScene) => {
                    this.currentContext = nextScene;
                    progressedStore.add(this);
                    scenario.push(nextScene);
                    return recursive(scenario);
                });
        };

        const at = this.currentContext as Context<InferScenes<R, D, U>, InferDirective<R, D, U>> & { course: Courses; scene: string };
        if (!this._authorize(actor, at.course, at.scene)) {
            // Outside recursiveWrapper, like the authorization itself (see docs/SPEC.md D-24).
            return refusedGoal(this._scenario, actor, this._domain, this._usecase, at.course, at.scene)
                .then((goal) => {
                    const endAt = new Date();
                    const result = InteractResult.success({
                        id: this.id
                        , actor
                        , domain: this._domain
                        , usecase : this._usecase
                        , startAt
                        , endAt
                        , elapsedTimeMs : (endAt.getTime() - startAt.getTime())
                        , performedScenario : [at, goal]
                        , lastSceneContext : goal
                        , unauthorized : true
                    });
                    this.currentContext = goal;
                    progressedStore.add(this);
                    finishedStore.add(this);
                    this._scenario.complete(result);
                    return result;
                });
        }
        const scenario: Context<InferScenes<R, D, U>, InferDirective<R, D, U>>[] = [this.currentContext];
        const execRecursion = () => recursive(scenario)
            .then((performedScenario) => {
                const endAt = new Date();
                const elapsedTimeMs = (endAt.getTime() - startAt.getTime());
                const lastSceneContext = performedScenario.slice(-1)[0];
                const result = InteractResult.success({
                    id: this.id
                    , actor
                    , domain: this._domain
                    , usecase : this._usecase
                    , startAt
                    , endAt
                    , elapsedTimeMs
                    , performedScenario
                    , lastSceneContext
                });
                finishedStore.add(this);
                if (this._scenario.complete) { this._scenario.complete(result); }
                return result;
            })
            .catch((error) => {
                console.error(error);
                const endAt = new Date();
                const elapsedTimeMs = (endAt.getTime() - startAt.getTime());
                const lastSceneContext = scenario.slice(-1)[0];
                const result =  InteractResult.failure({
                    id: this.id
                    , actor
                    , domain: this._domain
                    , usecase : this._usecase
                    , startAt
                    , endAt
                    , elapsedTimeMs
                    , performedScenario : scenario
                    , failedSceneContext : lastSceneContext
                    , error
                });
                if (this._scenario.complete) { this._scenario.complete(result); }
                return result;
            });
        if (recursiveWrapper) {
            // The wrapper must call recursive exactly once (see docs/SPEC.md D-26).
            let called = false;
            const once = () => {
                if (called) { return Promise.reject(new Error("recursive was called more than once by recursiveWrapper.")); }
                called = true;
                return execRecursion();
            };
            return recursiveWrapper(once).then((result) => {
                if (!called) { throw new Error("recursive was not called by recursiveWrapper."); }
                return result;
            });
        } else {
            return execRecursion();
        }
    }
}

type UsecaseContext<R extends DomainRequirements, D extends keyof R, U extends keyof R[D]>  = {
    "domain": D;
    "name" : U; // The property name is name instead of usecase because it is assumed that it will be used as usecase.name when used.
    "course": Courses;
    "scene": string;
};

export type Usecase<R extends DomainRequirements, D extends keyof R, U extends keyof R[D]> = UsecaseContext<R, D, U> & UsecaseImple<R, D, U>;

// for making usecase as Discriminated Union, must use "keyof D" for type of name, not use "string".
type ScenarioFactory<R extends DomainRequirements, D extends keyof R, U extends keyof R[D], C extends Courses> = InferScenes<R, D, U>[C] extends Empty
    ? Empty // for Empty alternative
    : {
        [K in keyof InferScenes<R, D, U>[C]]: InferScenes<R, D, U>[C][K] extends Empty
            ? (id?: string) => Usecase<R, D, U>
            : (withValues: InferScenes<R, D, U>[C][K], id?: string) => Usecase<R, D, U>
    };

/**
 * The scenario factory invoked via the UsecaseSelector and CourseSelector
 * held by the Robustive instance. This is used to create an instance of the usecase
 * to be executed.
 */
type TypedScenarioConstructor<R extends DomainRequirements, D extends keyof R, U extends keyof R[D]> =
    (new (domain: D, usecase: U, id: string) => Scenario<InferScenes<R, D, U>, InferDirective<R, D, U>>) & { readonly scenes: InferScenes<R, D, U>; readonly authorizations: Authorizations<Scenes> };

const createUsecase = <R extends DomainRequirements, D extends keyof R, U extends keyof R[D]>(domain: D, usecase: U, course: Courses, scene: string, context: object, id: string, scenario: TypedScenarioConstructor<R, D, U>): Usecase<R, D, U> => {
    const s = new scenario(domain, usecase, id);
    const usecaseImple = new UsecaseImple<R, D, U>(id, domain, usecase, context as Context<InferScenes<R, D, U>, InferDirective<R, D, U>>, s);
    return Object.freeze(Object.assign(usecaseImple, { "domain": domain, "name" : usecase, scene, course })) as Usecase<R, D, U>;
};

const courses: readonly string[] = ["basics", "alternatives", "goals"] satisfies Courses[];

const ScenarioFactory = class ScenarioFactory<R extends DomainRequirements, D extends keyof R, U extends keyof R[D], C extends Courses> {
    constructor(domain: D, usecase: U, course: C, scenario: TypedScenarioConstructor<R, D, U>) {
        return new Proxy(this, {
            get(target, prop, receiver) {
                if ((typeof prop === "string") && !(prop in target)) {
                    assertScene(scenario.scenes, course, prop, String(domain), String(usecase));
                    return (...args: unknown[]) => {
                        let withValues: ContextualValues | undefined;
                        let id: string | undefined;
                        const a0 = args[0];
                        const a1 = args[1];
                        if (typeof a0 === "string") {
                            id = a0;
                            withValues = undefined;
                        } else {
                            withValues = a0 as ContextualValues | undefined;
                            id = (typeof a1 === "string") ? a1 : generateId(8);
                        }
                        return createUsecase<R, D, U>(domain, usecase, course, prop, Object.assign(withValues || {}, { "scene" : prop, course }), id, scenario);
                    };
                }
                return Reflect.get(target, prop, receiver);
            }
        });
    }
} as new <R extends DomainRequirements, D extends keyof R, U extends keyof R[D], C extends Courses>(domain: D, usecase: U, course: C, scenario: TypedScenarioConstructor<R, D, U>) => ScenarioFactory<R, D, U, C>;

export class CourseSelector<R extends DomainRequirements, D extends keyof R, U extends keyof R[D]> {
    readonly keys: {
        readonly basics : SceneFactoryAdapter<R, D, U, Basics>;
        readonly alternatives : SceneFactoryAdapter<R, D, U, Alternatives>;
        readonly goals : SceneFactoryAdapter<R, D, U, Goals>;
    };
    readonly basics: ScenarioFactory<R, D, U, Basics>;
    readonly alternatives: ScenarioFactory<R, D, U, Alternatives>;
    readonly goals: ScenarioFactory<R, D, U, Goals>;

    constructor(domain: D, usecase: U, scenario: TypedScenarioConstructor<R, D, U>) {
        this.keys = {
            basics: new SceneFactoryAdapter<R, D, U, Basics>(scenario.scenes, "basics", domain, usecase)
            , alternatives: new SceneFactoryAdapter<R, D, U, Alternatives>(scenario.scenes, "alternatives", domain, usecase)
            , goals: new SceneFactoryAdapter<R, D, U, Goals>(scenario.scenes, "goals", domain, usecase)
        };
        this.basics = new ScenarioFactory<R, D, U, Basics>(domain, usecase, "basics", scenario);
        this.alternatives = new ScenarioFactory<R, D, U, Alternatives>(domain, usecase, "alternatives", scenario);
        this.goals = new ScenarioFactory<R, D, U, Goals>(domain, usecase, "goals", scenario);
    }
}

export type UsecaseSelector<R extends DomainRequirements, D extends StringKeyof<R>> = Record<"keys", UsecaseKeys<R, D>> & {
    [U in keyof R[D]]: CourseSelector<R, D, U>
};

export const UsecaseSelector = class UsecaseSelector<R extends DomainRequirements, D extends StringKeyof<R>> {
    readonly keys: UsecaseKeys<R, D>;
    constructor(domain: D, scenarioConstructors: UsecaseScenarios<D>) {
        const usecaseKeys = Object.keys(scenarioConstructors);
        this.keys = usecaseKeys.reduce<Record<string, string>>((keys, usecase) => {
            keys[usecase] = usecase;
            return keys;
        }, {}) as UsecaseKeys<R, D>;
        return new Proxy(this, {
            get(target, prop, receiver) { // prop = usecase
                return ((typeof prop === "string") && usecaseKeys.includes(prop))
                    // The generic parameters are erased here; the concrete scenes type is recovered by the public cast below.
                    ? new CourseSelector<R, D, StringKeyof<UsecaseScenarios<D>>>(domain, prop, scenarioConstructors[prop] as TypedScenarioConstructor<R, D, StringKeyof<UsecaseScenarios<D>>>)
                    : Reflect.get(target, prop, receiver);
            }
        });
    }
} as new <R extends DomainRequirements, D extends StringKeyof<R>>(domain: D, scenarioConstructors: UsecaseScenarios<D>) => UsecaseSelector<R, D>;

export type Robustive<R extends DomainRequirements> = Record<"keys", DomainKeys<R>> & Record<"typeGuards", {
    [D in StringKeyof<R>] : {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        [U in keyof R[D]] : (scenario: Scenario<any, any>) => scenario is Scenario<InferScenes<R, D, U>, InferDirective<R, D, U>>
    }
}> & Record<"usecaseFrom", UsecaseFrom<R>> & {
    [D in StringKeyof<R>] : UsecaseSelector<R, D>;
};

/**
 * Creates a usecase from names that are only known at runtime, such as the segments of a request path
 * (see docs/SPEC.md D-18). Returns `undefined` unless all four names are declared
 * and the scene is an entry in the `static authorizations` of the scenario (see docs/SPEC.md D-22).
 * The associated values are copied into the first context as they are: the caller must drop
 * `directive` from untrusted input and validate the values in `delegate.next`.
 *
 * Which usecase comes back is not known statically, so the result is the union of all usecases.
 * A delegate for one particular usecase cannot be passed to `set` of that union; give `delegateProvider` instead.
 */
export type UsecaseFrom<R extends DomainRequirements> = (domain: string, usecase: string, course: string, scene: string, associatedValues?: unknown, id?: string, delegateProvider?: DelegateProvider<R>) => AllUsecasesOverDomain<R> | undefined;

/**
 * Makes the delegate of the usecase that `usecaseFrom` creates. It is generic over the domain and the usecase,
 * so the compiler checks that the delegate matches the scenes and the directive of every usecase.
 *
 * `usecaseFrom` guarantees the order: it checks all four names (domain, usecase, course and scene)
 * and that the scene is an entry first, creates the usecase, and only then calls this function, once, with the domain and the usecase it has found
 * in the requirements. If any of the names is not declared, or the scene is not an entry, it returns `undefined` without calling it.
 * So it is safe to look up a table of your own with the names as they are.
 */
export type DelegateProvider<R extends DomainRequirements> = <D extends StringKeyof<R>, U extends StringKeyof<R[D]>>(domain: D, usecase: U) => IScenarioDelegate<InferScenes<R, D, U>, InferDirective<R, D, U>>;

const reservedDomainNames: readonly string[] = ["keys", "typeGuards", "usecaseFrom"] satisfies ReservedDomainNames[];
type ReservedDomainNames = "keys" | "typeGuards" | "usecaseFrom";

export class ReservedDomainName extends Error {
    constructor(domain: string) {
        super(`"${ domain }" cannot be used as a domain name because Robustive has a member of the same name.`);
    }
}

export const Robustive = class _Robustive<R extends DomainRequirements> {
    readonly keys: DomainKeys<R>;
    readonly typeGuards: Robustive<R>["typeGuards"];
    readonly usecaseFrom: UsecaseFrom<R>;
    constructor(requirements: R) {
        const domainKeys = Object.keys(requirements);
        // The proxy below resolves domain names first, so such a domain would hide the member of the same name (see docs/SPEC.md D-18).
        const reserved = domainKeys.find(domain => reservedDomainNames.includes(domain));
        if (reserved !== undefined) {
            throw new ReservedDomainName(reserved);
        }
        this.keys = domainKeys.reduce<Record<string, string>>((keys, domain) => {
            keys[domain] = domain;
            return keys;
        }, {}) as DomainKeys<R>;
        this.typeGuards = domainKeys.reduce<Record<string, Record<string, (scenario: Scenario<NOCARE, NOCARE>) => boolean>>>((guards, domain) => {
            const usecaseConstructors = requirements[domain];
            const usecaseKeys = Object.keys(usecaseConstructors);
            guards[domain] = usecaseKeys.reduce<Record<string, (scenario: Scenario<NOCARE, NOCARE>) => boolean>>((usecaseGuards, usecase) => {
                const scenarioConstructor = usecaseConstructors[usecase];
                usecaseGuards[usecase] = (scenario: Scenario<NOCARE, NOCARE>): scenario is Scenario<InferScenes<R, typeof domain, typeof usecase>, InferDirective<R, typeof domain, typeof usecase>> => {
                    return scenario instanceof scenarioConstructor
                        && scenario.domain === domain
                        && scenario.usecase === usecase;
                };
                return usecaseGuards;
            }, {}) as Record<string, (scenario: Scenario<NOCARE, NOCARE>) => boolean>;
            return guards;
        }, {}) as Robustive<R>["typeGuards"];
        // Looks the names up with hasOwnProperty instead of going through the proxies,
        // so that names on Object.prototype are not mistaken for declared ones (see docs/SPEC.md D-18).
        this.usecaseFrom = (domain, usecase, course, scene, associatedValues, id, delegateProvider) => {
            if (!hasOwn(requirements, domain) || !hasOwn(requirements[domain], usecase)) { return undefined; }
            // The names are only known at runtime, so the concrete scenes type cannot be recovered here.
            const scenario = requirements[domain][usecase] as TypedScenarioConstructor<R, NOCARE, NOCARE>;
            if (!courses.includes(course) || !hasOwn(scenario.scenes[course as Courses], scene)) { return undefined; }
            // Names come from outside here, so only a scene declared as an entry can be started (see docs/SPEC.md D-22).
            const authorizations: unknown = scenario.authorizations;
            if (typeof authorizations !== "object" || authorizations === null || !isEntry(authorizations as Authorizations<Scenes>, course, scene)) { return undefined; }
            const withValues = (typeof associatedValues === "object" && associatedValues !== null) ? associatedValues : {};
            const context = { ...withValues, scene, course };
            const created = createUsecase<R, NOCARE, NOCARE>(domain, usecase, course as Courses, scene, context, id ?? generateId(8), scenario);
            if (delegateProvider !== undefined) {
                created.set(delegateProvider(domain as NOCARE, usecase as NOCARE));
            }
            return created as AllUsecasesOverDomain<R>;
        };

        return new Proxy(this, {
            get(target, prop, receiver) { // prop = domain
                return ((typeof prop === "string") && domainKeys.includes(prop))
                    ? new UsecaseSelector<R, StringKeyof<R>>(prop as StringKeyof<R>, requirements[prop])
                    : Reflect.get(target, prop, receiver);
            }
        });
    }
} as new <R extends DomainRequirements>(requirements: R & DeclaredAuthorizations<R> & ConsistentRequirements<R>) => Robustive<R>;

/**
 * Rejects a Scenario whose `static scenes` disagrees with the `Z` of `Scenario<Z>` (see docs/SPEC.md D-17),
 * a Scenario whose `static authorizations` names a scene that is not in those scenes (see docs/SPEC.md D-22),
 * and a domain named after a member of Robustive (see docs/SPEC.md D-18):
 * such an entry collapses to `never`, so the requirements no longer type-check.
 * A Scenario without `static authorizations` is asked for one, so that the error names the missing property.
 */
export type ConsistentRequirements<R extends DomainRequirements> = {
    [D in keyof R]: D extends ReservedDomainNames ? never : {
        [U in keyof R[D]]: R[D][U] extends { readonly scenes: InferScenes<R, D, U> }
            ? R[D][U] extends { readonly authorizations: Authorizations<InferScenes<R, D, U>> } ? R[D][U] : { readonly authorizations: Authorizations<InferScenes<R, D, U>> }
            : never
    }
};

/** The scenarios of the requirements that lack `static authorizations`, as "domain.usecase". */
export type ScenariosWithoutAuthorizations<R extends DomainRequirements> = {
    [D in StringKeyof<R>]: {
        [U in StringKeyof<R[D]>]: R[D][U] extends { readonly authorizations: object } ? never : `${ D }.${ U }`
    }[StringKeyof<R[D]>]
}[StringKeyof<R>];

/**
 * Asks for an impossible property when a scenario lacks `static authorizations`,
 * so that the compiler error lists all of them at once instead of the first one only (see docs/SPEC.md D-22).
 */
type DeclaredAuthorizations<R extends DomainRequirements> = {
    readonly [K in ScenariosWithoutAuthorizations<R> as `static authorizations is missing in ${ K }`]: never
};

export type AllUsecases<R extends DomainRequirements, D extends keyof R> = {
    [U in keyof R[D]] : Usecase<R, D, U>
}[keyof R[D]];

export type AllUsecasesOverDomain<R extends DomainRequirements> = {
    [D in keyof R] : {
        [U in keyof R[D]] : Usecase<R, D, U>
    }[keyof R[D]]
}[keyof R];

export class ActorNotAuthorizedToInteractIn<A extends IActor<NOCARE>, Domain, Usecase> extends Error {
    constructor(actor: A, domain: Domain, usecase: Usecase, options?: ErrorOptions) {
        super(`The actor "${ actor.constructor.name }" is not authorized to interact on usecase "${ String(usecase) }" of domain "${ String(domain) }".`, options);
    }
}