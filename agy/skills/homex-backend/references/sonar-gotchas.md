# HomeX Backend: SonarQube Rules & Critical Gotchas

## 1. Enforced SonarQube Rules (CI Gate on `develop`)

SonarQube runs on `develop` branch only (not on feature branches). Never suppress with `//NOSONAR` unless confirmed false positive with documented justification.

| Rule | Meaning | Fix Pattern |
|---|---|---|
| **S6813** | Field dependency injection (`@Autowired`) forbidden | Use `@RequiredArgsConstructor` + `private final` fields |
| **S3740** | Raw generic types forbidden | Always parameterize generics (`List<String>`, `Map<String, Object>`) |
| **S125** | Commented-out code forbidden | Delete dead code; rely on git history |
| **S112** | Generic `Exception` / `RuntimeException` thrown | Throw `HXInvalidDataException` or domain `HXException` |
| **S6204** | Mutable `collect(Collectors.toList())` | Use Java 16+ `.toList()` |
| **S6126** | Multi-line concatenated SQL/JSON/HTML where text block fits | Use Java text blocks (`"""..."""`) where appropriate *(note: `toString()` still uses manual concat per HomeX convention)* |

## 2. Critical Monorepo Gotchas

- **`homex-technical.md` overrides `homex-architecture.md`**: For `homex-*` services, always use `@Slf4j` + `HXMarker` (not `HXLogger`/`HXArg`) and `HXInvalidDataException` + `ErrorMessage` enum (not `ServiceException`).
- **`@Value` fields must be non-final**: Spring cannot inject `@Value` into `final` fields. Never add `final` to `@Value`-annotated fields even in `@RequiredArgsConstructor` classes. In unit tests, inject via `ReflectionTestUtils.setField(target, "fieldName", value)`.
- **Pre-existing `@ManyToOne` / `@ManyToMany` violations**: Do not copy ORM relationship annotations from legacy files — always use plain `Long` foreign keys.
- **`homex-configuration-service` is legacy**: Despite its `homex-*` name, it uses older custom logback/config patterns. Always inspect its existing code before applying `homex-*` conventions.
- **Do not migrate `lds-*` services**: `lds-saleapp` and `lds-common` stay on Java 11, Spring Boot 2.x, MyBatis, `HXLogger`, `ServiceException`, `cn.homecredit.*`. (`lds-allocation` already uses `LDSErrorMessage` + `HXInvalidDataException`.)
- **Local config**: Use `app-env/<project-name>/.env` with Spring relaxed-binding env vars (e.g. `SPRING_RABBITMQ_HOST`, drop hyphens `homex.admin-mail` → `HOMEX_ADMINMAIL`). Never create `application-local.yml`.
- **JDK 21 for tests**: Default JDK 26 breaks Mockito inline mocks (e.g. `S3Client`). Set `JAVA_HOME` to Temurin 21 before running `mvn test`.
- **Maven command**: Always use `mvn` — never `mvnd` or `mvnw`.
- **Protobuf/Avro generated sources**: Run `mvn generate-sources` before building; never manually edit generated classes.
- **E2E tests (`homex-test-automation`)**: Not a Spring service; add scenarios in `features/backend/<Controller>/` or `features/frontend/` and run by Cucumber tag, not `mvn clean test`.
