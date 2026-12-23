# Changelog

All notable changes to `@robustive/robustive-ts` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html), with two exceptions: 1.3.0 and 1.5.0 contain breaking changes. Versions before 1.2.0 were distributed through GitHub Packages and are not listed here.

## [1.5.0] - 2026-12-23

This release contains breaking changes although it is a minor version, for the same reason as 1.3.0. It moves authorization from the actor to a declaration on each scenario.

### Changed

- **Breaking:** An actor must have a `kind`. `IActor` and `AbstractActor` take the union of kinds as a second type parameter.

  ```typescript
  type ActorKind = "nobody" | "authenticatedUser";

  class Nobody extends AbstractActor<UserProperties, ActorKind> {
      readonly kind = "nobody";
  }
  ```

  The library trusts `actor.kind`: create actors only in your own code, never from untrusted input.

- **Breaking:** A `Scenario` subclass must declare `static readonly authorizations`: for each kind of actor, the scenes that kind may start the usecase at (the *entries*). List every scene a usecase starts at: the ones a user triggers on the frontend, the ones the backend receives, and the ones started inside the server. `Robustive` rejects, at the type level, a class without it and a table that names a scene missing from `static scenes`. Constructing a scenario without it throws.

  ```typescript
  export class AttachFileScenario extends Scenario<AttachFileScenes> {
      static readonly scenes = AttachFileScenes;
      static readonly authorizations = {
          authenticatedUser: { basics: ["userAttachesFile", "serviceStoresAttachment"] }
          , agent: { alternatives: ["agentWritesWorklog"] }
      } satisfies Authorizations<AttachFileScenes, ActorKind>;
  }
  ```

  The compiler reports classes without it on the line that calls `new Robustive(requirements)`, as missing properties named `"static authorizations is missing in <domain>.<usecase>"`: the first few, and how many more. `ScenariosWithoutAuthorizations<Requirements>` is the full list. If you type-check incrementally (`tsc -b`, `vue-tsc -b`), force a full check after upgrading: a cached result may report no errors.

  Before a usecase runs, the kind of the actor must list the scene the usecase starts at, however the usecase was created (`usecaseFrom` or `U.domain.usecase.course.scene(values)`). A scene no kind lists cannot be started by anyone, and a kind with nothing listed (`nobody: {}`) cannot start anything. A scene reached in the middle of a flow only requires the kind to be a key. **A usecase without a delegate `authorize` used to be open to anyone; now every kind has to list the scenes it starts at.** To keep a usecase open, list them for every kind.

  The check runs on the frontend too. If your frontend delegate did not authorize (its `authorize` always returned `true`), a run started from a view by a kind that does not list the scene now rejects there, before any request is sent. List the scene for that kind, or give the frontend delegate `unauthorized` to end the run at a goal.

- **Breaking (types only):** `scenario.basics.x(values)`, and the same in `alternatives` and `goals`, returns the context of that scene instead of the union of all contexts, so a function can require the context of one scene: `(context: Extract<Context<XxxScenes>, { scene: "x" }>) => ...`. It is still accepted wherever a `Context` is. Only a variable without a type annotation that is reassigned to another scene stops compiling: annotate it as `Context<XxxScenes, Directive>`.
- **Breaking:** `interactedBy` rejects when the usecase has already been run to its end (a goal, a directive, or the goal of `unauthorized`), where it used to resolve a `success` of that one scene and call `complete` again. Create a new usecase to run it again. A usecase that has just been created, and one whose run failed on the way, are not affected.
- **Breaking:** The `recursiveWrapper` given to `interactedBy` must call `recursive` exactly once. If it returns without calling it, `interactedBy` rejects (it used to resolve whatever the wrapper returned, with nothing run). A second call of `recursive` rejects without running the scenario again (it used to run it twice and call `complete` twice).
- **Breaking:** `IActor#isAuthorizedTo` is removed. Move the table it consulted into `static authorizations` (a kind may perform a usecase when it lists a scene to start at). `canAccessPage` stays.
- **Breaking:** `usecaseFrom` only creates a usecase at an entry. It returns `undefined` for a declared scene that no kind lists, and for every scene in `goals`, before the actor is looked at, the same as for an unknown name. Entries include the scenes the frontend starts at, so `usecaseFrom` creates those too: which scenes your API accepts is still yours to check.
- **Breaking:** `authorize` of a delegate, of `Scenario` and of `ScenarioDelegateWrapper` takes two more arguments: the course and the scene about to be performed. A delegate that implements `authorize` with three parameters still compiles and works. Code that *calls* `authorize` with three arguments no longer compiles: pass all five. `authorize` of a delegate is now an additional check: it cannot overrule a refusal by `static authorizations`.

### Added

- `unauthorized`, an optional method of a delegate, decides where a refused run ends. It receives the actor and the names of the course and the scene the actor tried to start, and returns a context in `goals`, or `undefined`. With a goal, `interactedBy` resolves a `success` whose `performedScenario` is the scene the actor tried to start followed by the goal, marked `unauthorized: true`, and `complete` is called; `progress` resolves the goal. On a backend that creates usecases with `usecaseFrom`, return a goal only for the scenes your API accepts: the method is called with whatever scene the request named, a frontend scene included. Without the method, or with `undefined`, the run rejects with `ActorNotAuthorizedToInteractIn` as before. Anything else (a scene outside `goals`, a rejection, a throw) rejects too, with the reason as `cause`.
- `ScenarioDelegateWrapper` forwards `unauthorized`.
- The `Authorizations` type; `AuthorizedKinds`, which derives the kinds that may start at an entry from the type of an `authorizations` table; `EntriesOf`, which derives the entries of a course from it; and `ScenariosWithoutAuthorizations`, which lists the scenarios of the requirements that lack the declaration.
- `ActorNotAuthorizedToInteractIn` accepts `ErrorOptions` (`cause`).

## [1.4.0] - 2026-12-16

### Added

- `ScenarioDelegateWrapper`, a delegate that forwards `next`, `authorize` and `complete` to the delegate it wraps. Extend it and override only the method you add to, for example to log every completion, and pass it through `delegateProvider`. A method the wrapped delegate does not have behaves as it does without the wrapper: `next` rejects, `authorize` returns `true` and `complete` does nothing. Prefer it to wrapping by hand: `{ ...inner, complete }` drops the methods of a delegate written as a class, and a dropped `authorize` authorizes everyone.

## [1.3.0] - 2026-12-16

This release contains breaking changes although it is a minor version: the package had a single consumer when it was published, so the major version was not spent on it. The same changes were first published as 2.0.0 and unpublished on the same day; 2.0.0 does not exist on the registry.

### Changed

- **Breaking:** Scenes are declared as a value, and the type is derived from it with `typeof`. A type-only declaration no longer compiles.

  ```typescript
  // before
  export type SignInScenes = {
      basics: { userInputs: { id: string }; confirm: Empty };
      alternatives: Empty;
      goals: { success: { id: string } };
  };

  // after
  export const SignInScenes = {
      basics: { userInputs: withValues<{ id: string }>(), confirm: empty }
      , alternatives: empty
      , goals: { success: withValues<{ id: string }>() }
  } satisfies Scenes;
  export type SignInScenes = typeof SignInScenes;
  ```

- **Breaking:** A `Scenario` subclass must declare `static readonly scenes`. `Robustive` rejects, at the type level, a class without it and a class whose `static scenes` disagrees with the `Z` of `Scenario<Z>`. Constructing a scenario without it throws.

  ```typescript
  export class SignInScenario extends Scenario<SignInScenes> {
      static readonly scenes = SignInScenes;
      // ...
  }
  ```

- **Breaking:** Accessing a scene name that is not declared throws `UnknownScene`, where it used to return a factory for any name. This applies to `U.domain.usecase.course`, `U.domain.usecase.keys.course`, `scenario.basics` / `alternatives` / `goals` and `scenario.keys`. As a consequence, these objects throw when they are awaited or passed to `JSON.stringify`, because `then` and `toJSON` are not scene names.
- **Breaking:** `keys`, `typeGuards` and `usecaseFrom` cannot be used as domain names. `new Robustive(...)` throws `ReservedDomainName`, and the requirements no longer type-check.

### Added

- `withValues<T>()` and `empty`, to declare the associated values of a scene in a value.
- `Robustive#usecaseFrom(domain, usecase, course, scene, associatedValues?, id?, delegateProvider?)`, which creates a usecase from names known only at runtime, such as the segments of a request path. It returns `undefined` unless all four names are declared. The associated values are copied as they are: drop `directive` from untrusted input before passing it.
- `delegateProvider`, the last argument of `usecaseFrom`, makes the delegate from the names. It is generic over the domain and the usecase, so a delegate typed for each usecase can be set without casts, and the result of `interactedBy` carries the directives declared in the requirements.
- The `UnknownScene` and `ReservedDomainName` errors, and the `ConsistentRequirements`, `UsecaseFrom` and `DelegateProvider` types.

## [1.2.0] - 2026-09-22

The first release on the npm registry. Earlier versions were published to GitHub Packages.

### Changed

- The package is published to npm as `@robustive/robustive-ts` and can be installed without authentication.
- A delegate without `authorize` no longer makes `interactedBy` throw: the usecase runs without authorization. If you relied on that exception to block a usecase, implement `authorize` and return `false`.
- The type definitions are built with TypeScript 5.

### Fixed

- The README described classes that no longer existed (`BaseScenario`, `MutableContext`). It now follows the current API, and its examples are type-checked by the test suite.

[1.5.0]: https://github.com/Robustive/robustive-ts/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/Robustive/robustive-ts/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/Robustive/robustive-ts/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/Robustive/robustive-ts/compare/v1.1.5...v1.2.0
