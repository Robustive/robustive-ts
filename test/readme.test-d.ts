/* eslint-disable @typescript-eslint/no-unused-vars */
/**
 * README.md の "How to use" に載せているコード例と同じもの。
 * README の例が現行 API でコンパイルできることを保つために置いてある。
 * 片方を直したらもう片方も直すこと（→ docs/TASK-TREE.md T-2）。
 */
import { describe, expectTypeOf, it } from "vitest";
import {
    AbstractActor
    , Authorizations
    , Context
    , DelegateProvider
    , DomainRequirements
    , empty
    , Empty
    , IActor
    , InferDirective
    , InferScenes
    , InteractResult
    , InteractResultType
    , IScenarioDelegate
    , NOCARE
    , Robustive
    , Scenario
    , ScenarioDelegateWrapper
    , Scenes
    , StringKeyof
    , SwiftEnum
    , SwiftEnumCases
    , Usecase
    , withValues
} from "../src/index.js";

// ---- 1. Describe scenes ----
type UserProperties = { id: string };

const SignInScenes = {
    /* Basic Courses */
    basics: {
        userStartsSignInProcess: withValues<{ id: string | null; password: string | null }>()
        , serviceValidatesInputs: withValues<{ id: string | null; password: string | null }>()
        , serviceTriesSigningIn: withValues<{ id: string; password: string }>()
    }

    /* Alternative Courses */
    , alternatives: empty

    /* Boundaries */
    , goals: {
        servicePresentsHomeView: withValues<{ user: UserProperties }>()
        , servicePresentsValidationError: withValues<{ reason: string }>()
        , servicePresentsSignInError: withValues<{ error: Error }>()
    }
} satisfies Scenes;

type SignInScenes = typeof SignInScenes;

// ---- 2. Define a scenario ----
declare const User: {
    validate(id: string | null, password: string | null): string | null;
    signIn(id: string, password: string): Promise<UserProperties>;
};

type ActorKind = "nobody" | "authenticatedUser";

class SignInScenario extends Scenario<SignInScenes> {
    static readonly scenes = SignInScenes;
    static readonly authorizations = {
        nobody: { basics: ["userStartsSignInProcess"] }
    } satisfies Authorizations<SignInScenes, ActorKind>;

    constructor(domain: string, usecase: string, id: string) {
        super(domain, usecase, id);
        this.delegate = {
            next: (to) => {
                switch (to.scene) {
                case "userStartsSignInProcess":
                    return this.just(this.basics.serviceValidatesInputs({ id: to.id, password: to.password }));

                case "serviceValidatesInputs":
                    return this.validate(to.id, to.password);

                case "serviceTriesSigningIn":
                    return this.signIn(to.id, to.password);

                default:
                    throw new Error(`not implemented: ${ String(to.scene) }`);
                }
            }

            , authorize: (actor) => actor.user === null
        };
    }

    private validate(id: string | null, password: string | null): Promise<Context<SignInScenes>> {
        const reason = User.validate(id, password);
        return (reason === null && id !== null && password !== null)
            ? this.just(this.basics.serviceTriesSigningIn({ id, password }))
            : this.just(this.goals.servicePresentsValidationError({ reason: reason ?? "unknown" }));
    }

    private signIn(id: string, password: string): Promise<Context<SignInScenes>> {
        return User.signIn(id, password)
            .then(user => this.just(this.goals.servicePresentsHomeView({ user })))
            .catch((error: Error) => this.just(this.goals.servicePresentsSignInError({ error })));
    }
}

// ---- 3. Declare requirements ----
const requirements = {
    authentication: {
        signIn: SignInScenario
    }
};

type Requirements = typeof requirements;
const U = new Robustive<Requirements>(requirements);

// ---- 4. Define an actor ----
class Nobody extends AbstractActor<UserProperties, ActorKind> {
    readonly kind = "nobody";
}

// ---- 5. Perform a usecase ----
const signIn = (usecase: Usecase<Requirements, "authentication", "signIn">, actor: Nobody): Promise<void> => {
    return usecase
        .interactedBy(actor)
        .then(result => {
            if (result.type !== InteractResultType.success) {
                console.error(result.error);
                return;
            }

            const context = result.lastSceneContext;

            switch (context.scene) {
            case "servicePresentsHomeView":
                console.log(context.user.id);
                break;

            case "servicePresentsValidationError":
                console.log(context.reason);
                break;

            case "servicePresentsSignInError":
                console.log(context.error.message);
                break;
            }
        });
};

const usecase = U.authentication.signIn.basics.userStartsSignInProcess({ id: "alice", password: "pw" });
void signIn(usecase, new Nobody());

// ---- 6. typeGuards ----
declare const someScenario: Scenario<never, never>;
if (U.typeGuards.authentication.signIn(someScenario)) {
    void someScenario;
}

// ---- 7. SwiftEnum ----
type ValidationResult = {
    valid: Empty;
    invalid: { reason: string };
};

const ValidationResult = new SwiftEnum<ValidationResult, { describe: () => string }>(
    (c) => ({ describe: () => (c.case === "invalid" ? c.reason : "valid") })
);

const r: SwiftEnumCases<ValidationResult, { describe: () => string }> = ValidationResult.invalid({ reason: "empty id" });
console.log(r.case, r.describe());

// ---- 8. Directive ----
type SuspendDirective = "suspend" | null;

class SuspendableScenario extends Scenario<SignInScenes, SuspendDirective> {
    static readonly scenes = SignInScenes;
    static readonly authorizations = SignInScenario.authorizations;

    constructor(domain: string, usecase: string, id: string) {
        super(domain, usecase, id);
        this.delegate = {
            next: (to) => {
                switch (to.scene) {
                case "userStartsSignInProcess":
                    return this.withDirective(
                        this.basics.serviceValidatesInputs({ id: to.id, password: to.password })
                        , "suspend"
                    );

                default:
                    throw new Error(`not implemented: ${ String(to.scene) }`);
                }
            }
        };
    }
}

// ---- 9. recursiveWrapper ----
declare function beginTransaction(): void;
declare function commit(): void;

const runInTransaction = (uc: Usecase<Requirements, "authentication", "signIn">, actor: Nobody) =>
    uc.interactedBy(actor, async (recursive) => {
        beginTransaction();
        const r = await recursive();
        commit();
        return r;
    });

// ---- 10. state からのシーン指定（README の "Start performing a Usecase"） ----
declare const state: { email: string; password: string };

const usecaseFromState = U.authentication
    .signIn
    .basics.userStartsSignInProcess({
        id: state.email
        , password: state.password
    });

// ---- 11. Utils を渡さない SwiftEnum ----
const PlainValidationResult = new SwiftEnum<ValidationResult>();
const plain = PlainValidationResult.invalid({ reason: "empty id" });

// ---- 12. 文字列の名前から作る（README の "Create a Usecase from names known only at runtime"） ----
declare const path: string;
declare const body: unknown;

const [domainName, usecaseName, courseName, sceneName] = path.split("/");
const found = U.usecaseFrom(domainName, usecaseName, courseName, sceneName, body);
if (found === undefined) {
    throw new Error("404");
}
const outcome = await found.interactedBy(new Nobody());

type Delegates = { [D in StringKeyof<Requirements>]: { [U in StringKeyof<Requirements[D]>]: () => IScenarioDelegate<InferScenes<Requirements, D, U>, InferDirective<Requirements, D, U>> } };
declare const delegates: Delegates;

const foundWithDelegate = U.usecaseFrom(domainName, usecaseName, courseName, sceneName, body, undefined
    , <D extends StringKeyof<Requirements>, U extends StringKeyof<Requirements[D]>>(domain: D, usecase: U) => delegates[domain][usecase]()
);
void foundWithDelegate;

// ---- 13. 委譲を包む（README の "Wrap a delegate"） ----
class Logging<Z extends Scenes, Directive> extends ScenarioDelegateWrapper<Z, Directive> {
    complete<A extends IActor<NOCARE>, R extends DomainRequirements, D extends keyof R, U extends keyof R[D]>(withResult: InteractResult<R, D, U, A, Z, Directive>): void {
        super.complete(withResult);
        console.log(withResult.type, withResult.elapsedTimeMs);
    }
}

const logged: DelegateProvider<Requirements> = (domain, usecase) => new Logging(delegates[domain][usecase]());
const foundWithLogging = U.usecaseFrom(domainName, usecaseName, courseName, sceneName, body, undefined, logged);
void foundWithLogging;

describe("README の例", () => {
    it("現行 API のままコンパイルできる", () => {
        // このファイル全体が型検査を通ること自体が検証にあたる。
        expectTypeOf(usecase).toExtend<Usecase<Requirements, "authentication", "signIn">>();
        expectTypeOf(ValidationResult.invalid({ reason: "x" }).describe()).toEqualTypeOf<string>();
        expectTypeOf(usecaseFromState).toExtend<Usecase<Requirements, "authentication", "signIn">>();
        expectTypeOf(plain.case).toEqualTypeOf<"invalid">();
        expectTypeOf(plain.reason).toEqualTypeOf<string>();
        expectTypeOf(PlainValidationResult.keys.invalid).toEqualTypeOf<"invalid">();
        expectTypeOf(outcome).toHaveProperty("performedScenario");
    });
});
