# Changelog

All notable changes to `@robustive/robustive-ts` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Versions before 1.2.0 were distributed through GitHub Packages and are not listed here.

## [2.0.1] - 2026-12-16

### Fixed

- The usecase returned by `usecaseFrom` could not take a typed delegate in `set`, and the result of its `interactedBy` could not be assigned to a caller-defined type, without casts. When the domain and the usecase are not known statically, the scenes, the directive and the context are now `NOCARE`, where they used to be `Scenes`, `unknown` and `never`. Types written with literal names, such as `Usecase<R, "authentication", "signIn">`, are unchanged.

## [2.0.0] - 2026-12-16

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
- `Robustive#usecaseFrom(domain, usecase, course, scene, associatedValues?, id?)`, which creates a usecase from names known only at runtime, such as the segments of a request path. It returns `undefined` unless all four names are declared. The associated values are copied as they are: drop `directive` from untrusted input before passing it.
- The `UnknownScene` and `ReservedDomainName` errors, and the `ConsistentRequirements` and `UsecaseFrom` types.

## [1.2.0] - 2026-09-22

The first release on the npm registry. Earlier versions were published to GitHub Packages.

### Changed

- The package is published to npm as `@robustive/robustive-ts` and can be installed without authentication.
- A delegate without `authorize` no longer makes `interactedBy` throw: the usecase runs without authorization. If you relied on that exception to block a usecase, implement `authorize` and return `false`.
- The type definitions are built with TypeScript 5.

### Fixed

- The README described classes that no longer existed (`BaseScenario`, `MutableContext`). It now follows the current API, and its examples are type-checked by the test suite.

[2.0.1]: https://github.com/Robustive/robustive-ts/compare/v2.0.0...v2.0.1
[2.0.0]: https://github.com/Robustive/robustive-ts/compare/v1.2.0...v2.0.0
[1.2.0]: https://github.com/Robustive/robustive-ts/compare/v1.1.5...v1.2.0
