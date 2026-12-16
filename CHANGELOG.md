# Changelog

All notable changes to `@robustive/robustive-ts` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html), with one exception: 1.3.0 contains breaking changes. Versions before 1.2.0 were distributed through GitHub Packages and are not listed here.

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

[1.4.0]: https://github.com/Robustive/robustive-ts/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/Robustive/robustive-ts/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/Robustive/robustive-ts/compare/v1.1.5...v1.2.0
