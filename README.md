# Robustive-ts

Robustive-ts is Reactive and OBjective USecase Transactor for TypeScript.

Robustive framework is a framework for (1) expressing the use-case scenario shown in the robustness diagram in codes, and (2) executing them (behaving itself) according to the scenario.

# Get started

## Install

```shell
$ yarn add @robustive/robustive-ts
```

Changes between versions, including how to migrate from 1.x, are listed in [CHANGELOG.md](https://github.com/Robustive/robustive-ts/blob/master/CHANGELOG.md).

## How to use

To use the Robustive framework, define the scenarios shown in the robustness diagram as enumerated types for each scene. A scene is a situation with the content of the behavior and the context in which it takes place.

A scenario is an object that has the method to execute scenes. A scenario can start execution from any scene within the scenario, recursively call the next scene to be executed based on the execution result of the previous scene, and execute scenes until the last scene. Finally it returns executed scenes as an array.

Control Objects in the robustness diagram are the behavior (processing) of the system in each scene, and Entity Objects are the context (states) in that processing.

Every scene belongs to one of three courses: `basics`, `alternatives` and `goals`. Execution stops when it reaches a scene in `goals`.

### Describe Usecases as codes

Define scenes as a value, and derive the type from it. `withValues<T>()` carries the type of the associated values of a scene, and `empty` marks a scene (or a whole course) without them. Both are `{}` at runtime: only the keys survive, and that is what lets robustive-ts validate scene names at runtime.

```typescript
import { empty, Scenes, withValues } from "@robustive/robustive-ts";

/**
 *  This must satisfy Scenes.
 *
 *  ```
 *  type ContextualValues = Record<string, object>;
 *  type Scenes = {
 *      basics: ContextualValues;
 *      alternatives: ContextualValues;
 *      goals: ContextualValues;
 *  };
 *  ```
 *
 *  A course with no scenes is declared as `empty`.
 **/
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
```

Extend the `Scenario` class for each usecase, expose the scenes as `static readonly scenes`, declare who may start it as `static readonly authorizations`, and give it a delegate. The delegate's `next` decides which scene comes after the current one. The factories read `static scenes` to validate scene names: accessing a scene that is not declared throws `UnknownScene`.

If the scene behavior is a process performed by the system, define it as a private method of the scenario class. If the scene has an Entity Object, use that as arguments.

The return value should be a Promise that returns the Context of the next scene. `this.basics`, `this.alternatives` and `this.goals` build the context of a scene in that course, and `this.just` resolves it as the next scene.

```typescript
import { Authorizations, Context, Scenario } from "@robustive/robustive-ts";

type ActorKind = "nobody" | "authenticatedUser";

class SignInScenario extends Scenario<SignInScenes> {
    static readonly scenes = SignInScenes;
    // Only an actor of kind "nobody" may perform this usecase, starting at userStartsSignInProcess.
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

            // Optional. An additional check on top of the authorizations above: both must pass.
            , authorize: (actor) => actor.user === null
        };
    }

    private validate(id: string | null, password: string | null): Promise<Context<SignInScenes>> {
        // TODO: Implement UserModel so that it can validate id and password.
        const reason = User.validate(id, password);
        return (reason === null && id !== null && password !== null)
            ? this.just(this.basics.serviceTriesSigningIn({ id, password }))
            : this.just(this.goals.servicePresentsValidationError({ reason: reason ?? "unknown" }));
    }

    private signIn(id: string, password: string): Promise<Context<SignInScenes>> {
        // TODO: Implement UserModel so that a user can sign in with id and password.
        return User.signIn(id, password)
            .then(user => this.just(this.goals.servicePresentsHomeView({ user })))
            .catch((error: Error) => this.just(this.goals.servicePresentsSignInError({ error })));
    }
}
```

`Scenario` provides these helpers, and `IScenarioDelegate` takes these four methods:

item        | kind     | implement            | description
------------|----------|----------------------|---------------------------------------------
just        | method   | provided             | resolves the given context as the next scene.
withDirective | method | provided             | resolves the next scene with a directive attached, which stops the recursion.
next        | delegate | required             | a definition of the scenario branch.
authorize   | delegate | optional             | an additional check on top of `static authorizations`, given the actor, the domain, the usecase, and the course and the scene about to be performed. Returning `false` refuses the actor.
unauthorized | delegate | optional            | where a refused run ends. See "Authorize actors" below.
complete    | delegate | optional             | a termination process called when the usecase ends, both normally and abnormally.

In the end, describe domains and usecases and declare requirements like this.

```typescript
import { Robustive } from "@robustive/robustive-ts";

/**
 *  This must satisfy DomainRequirements.
 *
 *  ```
 *  type UsecaseScenarios<D extends string> = {
 *      [U in string]: (new (domain: D, usecase: U, id: string) => Scenario<any, any>) & { readonly scenes: Scenes }
 *  };
 *  type DomainRequirements = { [D in string]: UsecaseScenarios<D> };
 *  ```
 **/
const requirements = {
    authentication: {
        signIn: SignInScenario
        // , signUp: SignUpScenario
        // , signOut: SignOutScenario
    }
};

type Requirements = typeof requirements;
const U = new Robustive<Requirements>(requirements);
```

`new Robustive(requirements)` is where the compiler checks every scenario. Classes without `static authorizations` are reported on this line, as missing properties named `"static authorizations is missing in <domain>.<usecase>"` (the first few, and how many more; `ScenariosWithoutAuthorizations<Requirements>` is the full list). A table that names a scene missing from `static scenes` is reported here too, unless `satisfies Authorizations<...>` has already caught it at the class.

### Perform a Usecase

Describe application behaviors. `interactedBy` runs the scenario to completion and resolves with an `InteractResult`, which is either `success` or `failure`.

```typescript
import { InteractResultType, Usecase } from "@robustive/robustive-ts";

const signIn = (usecase: Usecase<Requirements, "authentication", "signIn">, actor: Nobody): Promise<void> => {
    return usecase
        .interactedBy(actor)
        .then(result => {
            if (result.type !== InteractResultType.success) {
                // result.error, result.failedSceneContext and result.performedScenario are available here.
                console.error(result.error);
                return;
            }

            const context = result.lastSceneContext;

            switch (context.scene) {
            case "servicePresentsHomeView":
                // TODO: show home view.
                console.log(context.user.id);
                break;

            case "servicePresentsValidationError":
                // TODO: show errors.
                console.log(context.reason);
                break;

            case "servicePresentsSignInError":
                // TODO: show errors.
                console.log(context.error.message);
                break;
            }
        });
};
```

A successful result also carries `id`, `actor`, `domain`, `usecase`, `startAt`, `endAt`, `elapsedTimeMs` and `performedScenario` (every context the run went through, in order).

### Start performing a Usecase

An actor implements `IActor`, or extends `AbstractActor`. It has a `kind`, which the `static authorizations` of a scenario refer to.

```typescript
import { AbstractActor } from "@robustive/robustive-ts";

class Nobody extends AbstractActor<UserProperties, ActorKind> {
    readonly kind = "nobody";
}

const usecase = U.authentication
    .signIn
    .basics.userStartsSignInProcess({
        id: state.email
        , password: state.password
    });

signIn(usecase, new Nobody());
```

To advance one scene at a time instead of running to completion, use `progress`:

```typescript
const next = await usecase.progress(new Nobody());
```

### Authorize actors

`static authorizations` declares, for each kind of actor, the scenes that kind may start the usecase at. Those scenes are the *entries* of the usecase. List every scene a usecase starts at: the ones a user triggers on the frontend, the ones the backend receives, and the ones started inside the server.

```typescript
static readonly authorizations = {
    authenticatedUser: { basics: ["userAttachesFile", "serviceStoresAttachment"] }
    , agent: { alternatives: ["agentWritesWorklog"] }
    , pmo: { alternatives: ["agentWritesWorklog"] }
} satisfies Authorizations<AttachFileScenes, ActorKind>;
```

Before a usecase runs, robustive-ts checks the actor against it:

- An actor whose `kind` is not a key is refused.
- The scene the usecase starts at must be listed by the kind of the actor. This applies however the usecase was created: by `usecaseFrom`, and by `U.domain.usecase.course.scene(values)` as well. A scene no kind lists cannot be started by anyone, so a forgotten entry fails closed. A kind with nothing listed (`nobody: {}`) cannot start anything, the same as a kind that is not a key.
- A scene reached in the middle of a flow is not subject to this second check: an agent that starts at its own entry may pass through a scene only users may start at.
- `authorize` of the delegate, if any, must pass as well. It cannot overrule a refusal by the declaration.

`interactedBy` checks once, before the first scene. `progress` checks on every step.

A refused run rejects with `ActorNotAuthorizedToInteractIn`, without performing any scene. To end it at a goal of the scenario instead, give the delegate `unauthorized`. It receives the actor and the names of the course and the scene the actor tried to start, and returns the goal, or `undefined` to reject as before:

```typescript
this.delegate = {
    next: (to) => { /* ... */ }
    , unauthorized: (actor, course, scene, scenario) => actor.kind === "nobody"
        ? scenario.just(scenario.goals.servicePresentsSignInView())
        : undefined
};
```

Then `interactedBy` resolves a `success` whose `performedScenario` is the scene the actor tried to start followed by the goal, with `unauthorized: true`, and `complete` is called. Returning a scene that is not in `goals` rejects, so a refused actor never gets into the scenario.

Keep in mind:

- robustive-ts trusts `actor.kind`. Create actors only in your own code, never from a request body.
- The check runs wherever the usecase runs, on the frontend too. If an actor who is not signed in should be able to start a scene on the frontend, list that scene for its kind. If the run should end at a goal instead (a sign-in view), leave it unlisted and give the frontend delegate `unauthorized`: the run then ends there, without a request to the backend.
- Write `authorizations` as an object literal with `satisfies Authorizations<...>`. The scene names and the kinds are then type-checked, and tools can read the table from the source.
- The values of the scene the actor tried to start are not given to `unauthorized`: they have not been validated. They are still in `performedScenario`.
- The kinds that may start at an entry can be derived for typing its handler: `AuthorizedKinds<typeof AttachFileScenario.authorizations, "alternatives", "agentWritesWorklog">` is `"agent" | "pmo"`. A scene that is not an entry of that course does not compile. `EntriesOf<typeof AttachFileScenario.authorizations, "basics">` is the union of the entries of a course, to key a table of goals for `unauthorized` by them.
- To read the tables of several scenarios in one loop (in a test, or a tool), type them as `Authorizations<Scenes>`: the table of any scenario is assignable to it, with kinds and scene names as plain strings.
- If you wrap a delegate by hand and call `authorize` yourself, pass all five arguments. In your own `authorize`, return `false` when `course` or `scene` is `undefined`.

### Stop before a goal: directives

A scenario may declare a directive type as its second type parameter. When `withDirective` attaches a truthy directive to a context, the recursion stops there even though the scene is not in `goals`. This is the way to hand control back to the caller in the middle of a scenario, for example to wait for a confirmation.

```typescript
type SuspendDirective = "suspend" | null;

class SuspendableScenario extends Scenario<SignInScenes, SuspendDirective> {
    static readonly scenes = SignInScenes;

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
```

Note that the check is truthiness, so `0` and `""` do not stop the recursion.

### Wrap the whole run

`interactedBy` takes an optional wrapper around the entire recursion, which is where a transaction or a spinner belongs.

```typescript
const result = await usecase.interactedBy(actor, async (recursive) => {
    beginTransaction();
    const r = await recursive();
    commit();
    return r;
});
```

The wrapper must call `recursive` exactly once. If it returns without calling it, `interactedBy` rejects; a second call of `recursive` rejects without running the scenario again.

A usecase runs to its end once. After `interactedBy` has ended at a goal (or at a directive), calling `interactedBy` on the same usecase again rejects: create a new usecase to run it again. A run that failed on the way can be continued from where it stopped.

### Type guards

`Robustive` generates a type guard per domain and usecase, which narrows a `Scenario` to the one declared in the requirements.

```typescript
if (U.typeGuards.authentication.signIn(scenario)) {
    // scenario is Scenario<SignInScenes, null> here.
}
```

The generated `keys` let you refer to names without repeating string literals: `U.keys.authentication`, `U.authentication.keys.signIn` and `U.authentication.signIn.keys.basics.userStartsSignInProcess`.

### Create a Usecase from names known only at runtime

A backend handler receives the domain, usecase, course and scene as strings, and the associated values as an unchecked body. `usecaseFrom` creates the same `Usecase` as `U.domain.usecase.course.scene(values, id)` from them. It returns `undefined`, instead of throwing, unless all four names are declared and the scene is an entry in `static authorizations`. Scenes in `goals` are never entries.

```typescript
declare const path: string;   // "authentication/signIn/basics/userStartsSignInProcess"
declare const body: unknown;

const [domain, usecase, course, scene] = path.split("/");
const found = U.usecaseFrom(domain, usecase, course, scene, body);
if (found === undefined) {
    throw new Error("404");
}
const outcome = await found.interactedBy(new Nobody());
```

Which usecase comes back is decided at runtime, so `found` is typed as the union of all usecases. A delegate written for one usecase cannot be passed to `set` of that union. To set one, pass a function that makes the delegate from the names as the last argument. It is generic over the domain and the usecase, so the compiler checks the delegate against every usecase:

```typescript
const found = U.usecaseFrom(domain, usecase, course, scene, body, undefined
    , <D extends StringKeyof<Requirements>, U extends StringKeyof<Requirements[D]>>(domain: D, usecase: U) => delegates[domain][usecase]()
);
```

Here `delegates` is a table of your own, typed as `{ [D in keyof Requirements]: { [U in keyof Requirements[D]]: () => IScenarioDelegate<InferScenes<Requirements, D, U>, InferDirective<Requirements, D, U>> } }`.

The function is called only after all four names have been checked, the scene has been found to be an entry, and the usecase has been created, once, with the declared domain and usecase. Otherwise `usecaseFrom` returns `undefined` without calling it. This order is guaranteed, so the function can look up your table with the names as they are, even when they come from a request path.

`usecaseFrom` only checks the names and that the scene is an entry. The rest is up to you:

- `undefined` means either that a name is not declared or that the scene is not an entry (no kind lists it), and the actor has not been looked at yet. So a request for a scene in `goals`, or for one that only appears in the middle of a flow, gets the same answer as one for an unknown name (typically 404), whoever sends it.
- **Entries include the scenes your frontend starts at.** `usecaseFrom` creates those too. Which scenes your API accepts is yours to decide: keep a table of them and look the scene up before calling `usecaseFrom`. Looking it up later, in `next`, is too late to answer first: the actor is authorized before `next` runs, so a refused actor gets the refusal (or the goal of `unauthorized`) where you meant to say the scene does not exist. Do the same in `unauthorized` on the backend: it is called with the name of whatever scene the request tried to start, so return a goal only for a scene your API accepts, and `undefined` otherwise. A request that names a frontend scene then gets a plain rejection, not the goal meant for the frontend.
- **Drop `directive` from untrusted values before passing them.** The values are copied into the first context as they are, and a truthy `directive` there ends the run before the first scene.
- Validate the associated values in `next`. The first context is typed as a `Context`, but it holds whatever was passed.

### Wrap a delegate

To add the same step to every usecase, such as logging on completion, extend `ScenarioDelegateWrapper` and override only the method you add to. It forwards `next`, `authorize`, `unauthorized` and `complete` to the delegate it wraps:

```typescript
class Logging<Z extends Scenes, Directive> extends ScenarioDelegateWrapper<Z, Directive> {
    complete<A extends IActor<NOCARE>, R extends DomainRequirements, D extends keyof R, U extends keyof R[D]>(withResult: InteractResult<R, D, U, A, Z, Directive>): void {
        super.complete(withResult);
        console.log(withResult.type, withResult.elapsedTimeMs);
    }
}

const logged: DelegateProvider<Requirements> = (domain, usecase) => new Logging(delegates[domain][usecase]());
const foundWithLogging = U.usecaseFrom(domain, usecase, course, scene, body, undefined, logged);
```

Do not wrap by hand with `{ ...inner, complete }`. The spread drops the methods of a delegate written as a class, so its `authorize` would silently stop being called.

### SwiftEnum

`SwiftEnum` builds a Swift-like enum with associated values. Cases are frozen once created.

```typescript
import { SwiftEnum } from "@robustive/robustive-ts";
import type { Empty, SwiftEnumCases } from "@robustive/robustive-ts";

type ValidationResult = {
    valid: Empty;
    invalid: { reason: string };
};

const ValidationResult = new SwiftEnum<ValidationResult>();

const result = ValidationResult.invalid({ reason: "empty id" });
result.case;    // "invalid"
result.reason;  // "empty id"
```

Pass a factory to give every case shared behavior. The case itself is handed in as an explicit argument.

```typescript
const ValidationResult = new SwiftEnum<ValidationResult, { describe: () => string }>(
    (c) => ({ describe: () => (c.case === "invalid" ? c.reason : "valid") })
);

ValidationResult.invalid({ reason: "empty id" }).describe(); // "empty id"
```

`ValidationResult.keys.invalid` yields the case name as a string, the same way scene keys do.
