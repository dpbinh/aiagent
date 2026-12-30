---
name: homex-backend
description: >-
  HomeX monorepo backend architecture, coding conventions, data layer, API
  surface, logging (HXMarker), exception handling (HXInvalidDataException),
  and gotchas for HomeCredit Vietnam services (homex-*, samobile-service,
  lds-*). Activate whenever writing, reviewing, designing, or debugging Java
  backend code in any HomeX repository or referencing homex_service_fwk.
---

# HomeX Backend Standards

Authoritative backend rules for the HomeX monorepo. Takes precedence over generic `java-conventions` and `java-architect` when working in HomeX services.

## Service Generations (Critical — Never Mix)

| Generation | Stack | Package Root | Patterns |
|---|---|---|---|
| **`homex-*` & `samobile-service`** (current) | Java 21, Spring Boot 3.x, JPA | `vn.homecredit.homex.<domain>` (or `vn.homecredit.saonmobile`) | `Controller → UseCase → Service → Repository`, `@Slf4j` + `HXMarker`, `HXInvalidDataException` + `ErrorMessage` enum, `HXResponseEntity.build(...)` |
| **`lds-*`** (`lds-saleapp`, `lds-common`, `lds-allocation`) | Java 11, Spring Boot 2.x, MyBatis | `cn.homecredit.<domain>.gw` | `Controller → Service → DAO`, `HXLogger`/`HXArg`, `ServiceException` (`lds-allocation` uses `LDSErrorMessage` + `HXInvalidDataException`) |
| **`homex-configuration-service`** | **Legacy despite `homex-*` name** | — | Custom old logback config; verify actual code before applying `homex-*` rules |
| **`homex-test-automation`** | Java 21 Cucumber/Serenity/RestAssured/Appium | — | **Not** a Spring service; run by Cucumber tag, not `mvn clean test` |

## Non-Negotiable Invariants (`homex-*` BE)

1. **Strict Layer Order**: `Controller → UseCase (inf/impl) → Service (inf/impl) → Repository/DAO → Oracle DB` (plus `Client` for Feign). Never skip or reverse layers.
2. **Interface + Impl**: Required for every UseCase and Service class.
3. **`@Transactional`**: Service layer **only** — never in Controller, UseCase, or Repository.
4. **No ORM Relationships**: Never use `@ManyToOne`, `@OneToMany`, `@ManyToMany`. Store foreign keys as plain `Long` fields.
5. **Dictionary / Enum Validation**: Static lookup data are enums — validate incoming IDs with `fromId()` **before any DB call** and throw `HXInvalidDataException` on null.
6. **MapStruct Exclusively**: `@Mapper(componentModel = "spring")` — never map DTO/Entity fields manually.
7. **Constructor Injection Only**: `@RequiredArgsConstructor` + `private final` fields (never `@Autowired` field injection). **Exception**: `@Value` fields must be **non-final**.
8. **Controller Rules**: Return `HXResponseEntity.build(result)`. No business logic. Never catch exceptions (`ApiExceptionHandler extends HXDefaultApiExceptionHandler`). **No `PUT`** for new endpoints (and matching Feign clients) — use `POST` for create/update/state-change.
9. **Logging (`@Slf4j` + `HXMarker`)**: Never use `HXLogger`/`HXArg` in `homex-*`. Pass objects via `HXMarker.req/res/arg/of` as first argument; never concatenate objects into log strings.
10. **JSON `toString()`**: Every JPA Entity and DTO must override `toString()` to return valid JSON via manual string concatenation, including **all** fields.
11. **Exceptions**: Define service-specific `ErrorMessage` enum in `config/` implementing `vn.homecredit.homex.exception.ErrorMessage`; throw `HXInvalidDataException(XxxErrorMessage.CODE, message)`. Never throw `ServiceException` or generic `Exception`.
12. **Maven & Local Config**: Always use `mvn` (never `mvnd` or `mvnw`). Local config lives in `app-env/<project-name>/.env` — never add `application-local.yml`.
13. **Liquibase**: New changelogs must be named `db.changelog-release-<release-version>.sql` (Oracle-compatible SQL only).

## Commands

```bash
mvn clean install -DskipTests    # build without tests
mvn clean test                   # build with tests (use JDK 21!)
mvn generate-sources             # regenerate Protobuf/Avro sources
set -a; source ../app-env/<project-name>/.env; set +a; mvn spring-boot:run
```

> **JDK Gotcha**: JDK 26 breaks Mockito inline mocks (e.g. `S3Client`). Ensure `JAVA_HOME` points to Temurin/OpenJDK 21 when running `mvn test`.

## Reference Guides (Load on Demand)

| Topic | Reference File | When to Read |
|---|---|---|
| Architecture, Layers, Entities, Oracle/Liquibase, MapStruct, Redis/Kafka rules | [references/architecture-data.md](references/architecture-data.md) | Designing or implementing entities, repos, services, usecases, migrations |
| REST APIs, Package Naming, `HXResponseEntity`, `HXMarker`, JSON `toString()`, Exceptions | [references/api-logging-exceptions.md](references/api-logging-exceptions.md) | Implementing controllers, DTOs, logging, error enums, Feign clients |
| SonarQube Rules, Legacy Exceptions & Common Gotchas | [references/sonar-gotchas.md](references/sonar-gotchas.md) | Reviewing code, fixing Sonar issues, touching legacy/edge services |
