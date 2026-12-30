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

> **HomeX precedence**: When working in HomeX repositories (`homex-*`, `samobile-service`, `lds-*`), load and defer to the `homex-backend` skill for HomeX-specific overrides (`HXMarker` logging, JSON `toString()`, `HXInvalidDataException` + `ErrorMessage` enum, non-final `@Value` fields, no ORM relationships, no `PUT` endpoints).

## Always Do

- `final` on all immutable fields, parameters, and local variables — **except `@Value`-annotated fields** (Spring cannot inject `@Value` into `final` fields)
- `@RequiredArgsConstructor` + `private final` fields — never `@Autowired` on fields (Sonar S6813)
- Always parameterize generic types — never raw types like `List` or `Map` (Sonar S3740)
- Use `.toList()` instead of `.collect(Collectors.toList())` (Sonar S6204)
- Delete commented-out code instead of leaving it behind (Sonar S125)
- Always pass cause when wrapping exceptions: `throw new XException("msg", cause)`
- Log exception as last arg: `log.error("Failed for {}", id, e)` — not `e.getMessage()`
- `@Transactional(readOnly = true)` on read-only service methods
- `@Valid` on `@RequestBody` — never manual null-checks in controllers
- Return `List.of()` — never return `null` from collection methods
- `Optional.orElseThrow()` / `.map()` — never `.get()` without check
- Parameterized logging (`log.info("User {}", id)`) or `HXMarker` in HomeX — never concatenate strings
- TODO format: `// TODO SAL-1234: description` — must include ticket reference

## Never Do

- `Optional` as field type, method parameter, or collection element — return types only
- Records for JPA entities — entities are mutable, records for DTOs/value objects/Kafka events only
- Catch `Exception` / `Throwable` generically — catch specific types
- Throw raw `RuntimeException` / `Exception` (Sonar S112) — create domain-specific exception classes
- Suppress Sonar with `//NOSONAR` without a documented confirmed false-positive reason
- `.peek()` in stream pipelines for side effects — debugging only
- `@ConfigurationProperties` for grouped config — not scattered `@Value`
