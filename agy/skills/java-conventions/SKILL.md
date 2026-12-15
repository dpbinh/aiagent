---
name: java-conventions
description: >-
  Java/Spring Boot coding gotchas and pitfalls. Triggers when writing,
  reviewing, or refactoring any .java file — services, controllers,
  repositories, DTOs, mappers, utilities. Also triggers on mentions of
  SonarQube, code smells, or lint checks.
---

# Java Gotchas

Pitfalls the agent actually gets wrong. Basic Java knowledge is assumed.

## Always Do

- `final` on all immutable fields, parameters, and local variables — most common miss
- `@RequiredArgsConstructor` + `private final` fields — never `@Autowired` on fields
- Always pass cause when wrapping exceptions: `throw new XException("msg", cause)`
- Log exception as last arg: `log.error("Failed for {}", id, e)` — not `e.getMessage()`
- `@Transactional(readOnly = true)` on read-only service methods
- `@Valid` on `@RequestBody` — never manual null-checks in controllers
- Return `List.of()` — never return `null` from collection methods
- `Optional.orElseThrow()` / `.map()` — never `.get()` without check
- Parameterized logging: `log.info("User {}", id)` — never concatenate strings
- TODO format: `// TODO SAL-1234: description` — must include ticket reference

## Never Do

- `Optional` as field type, method parameter, or collection element — return types only
- Records for JPA entities — entities are mutable, records for DTOs/value objects only
- Catch `Exception` / `Throwable` generically — catch specific types
- Throw raw `RuntimeException` / `Exception` — create domain-specific exception classes
- `.peek()` in stream pipelines for side effects — debugging only
- `@ConfigurationProperties` for grouped config — not scattered `@Value`
