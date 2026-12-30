# Plan Review Rubric

Used by the independent `Plan Reviewer` subagent in Stage 2 of `dev-cycle`.

## Review Checklist

Evaluate `.plans/{plan-name}/plan.md`, `context.md`, and all `phase-XX.md` files against:

### 1. Completeness & Scope
- Every requirement from the user prompt is mapped to a concrete phase and file.
- No speculative/unrequested refactors or out-of-scope edits.
- Edge cases, error paths, and backward compatibility are explicitly addressed.

### 2. Feasibility & Codebase Fit
- Referenced files, classes, packages, and symbols actually exist (verify by reading them).
- Phase ordering has no circular dependencies; each phase leaves the build compiling.
- Changes are minimal and follow existing codebase patterns.

### 3. HomeX Compliance (when `repo_type == homex`)
- Correct service generation respected (`homex-*` Java 21 vs `lds-*` Java 11 vs legacy `homex-configuration-service`).
- Strict layer order (`Controller → UseCase → Service → Repository/Client`) with Interface + Impl for UseCase and Service.
- `@Transactional` planned at Service layer only.
- No ORM relationships (`@ManyToOne`/`@OneToMany`/`@ManyToMany`); plain `Long` FKs only.
- Dictionary/enum validation (`fromId()`) before DB calls.
- MapStruct for mapping; `HXResponseEntity.build(...)` in controllers; **no `PUT`** for new endpoints/Feign clients.
- `@Slf4j` + `HXMarker` + JSON `toString()` on new/modified Entities & DTOs; `HXInvalidDataException` + service `ErrorMessage` enum.
- Liquibase changelog named `db.changelog-release-<version>.sql` with Oracle-compatible SQL.
- Kong/Kafka changes routed to `spiral-scheme/apps/homex.yaml` (not service repos).

### 4. Testability
- Each phase has concrete verification steps (`mvn test`, etc.).
- Testable boundaries (constructor injection, `@Value` non-final for `ReflectionTestUtils`).

## Output Format (Required)

```markdown
## Plan Review Result

- **Verdict**: APPROVED | REVISE
- **Critical Issues**:
  - [phase-XX.md] Description + concrete fix
- **High Issues**:
  - [phase-XX.md] Description + concrete fix
- **Suggestions (non-blocking)**:
  - ...
```

Only return `REVISE` if there is at least one **Critical** or **High** issue.
