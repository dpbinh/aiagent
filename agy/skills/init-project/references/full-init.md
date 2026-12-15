# Full Init Mode

Two-phase documentation: first .github/copilot-instructions.md (agent safety net), then `docs/` (project knowledge base).

All Key Constraints from the main skill instructions apply throughout. Read `references/templates.md` for doc skeletons, scaling guide, and cross-cutting doc catalog when you reach the writing steps.

---

## Phase 1: .github/copilot-instructions.md — Agent Safety Net

Filter: **"Would an agent get this wrong or miss this without being told?"**

**What belongs in .github/copilot-instructions.md:**
- Custom annotations/decorators that must be used (e.g., `@AuditLog` on every controller)
- Non-standard conventions enforced by linter or CI
- Naming patterns (e.g., test methods: `should_verb_when_condition`)
- Wrapper classes that must be used instead of standard libraries
- Custom base classes/interfaces new code must extend
- Migration tool choice when multiple are on classpath (e.g., "use Liquibase, not Flyway")
- Response envelope patterns (e.g., all APIs wrap in `{ data, errors }`)
- Non-obvious module boundaries or dependency rules
- Build/test commands with required flags or non-standard invocations
- Environment-specific gotchas (e.g., "must run Redis locally before integration tests")
- Custom error handling patterns that differ from framework defaults
- Codegen steps that must run before build

**What does NOT belong** — agent can discover these itself:
- "This is a Spring Boot project" — visible from `pom.xml`/`package.json`
- "Tests are in `src/test/java`" — standard location
- Standard framework patterns (controller/service/repository)
- "Uses PostgreSQL" — readable from config files
- Generic best practices ("write tests", "use dependency injection")

### Step 1: Deep scan for traps

Launch **parallel subagents** — one per category. If subagents are unavailable, run sequentially in this priority order (highest-impact first):

**1. Code patterns:**
- Custom annotations/decorators used widely across the codebase
- Base/abstract classes that concrete implementations extend
- Utility/helper classes wrapping standard library functionality
- Factory patterns, custom builders, or project-specific DSLs
- Test utilities, custom assertions, test base classes, fixture patterns
- Internal shared libraries providing classes agents might try to recreate

**2. Config & enforcement:**
- Linter/formatter configs (`.eslintrc`, `checkstyle.xml`, `.editorconfig`, `ktlint`, etc.)
- CI pipelines — custom checks, coverage thresholds, required steps
- Pre-commit hooks
- Build configs with custom plugins or non-standard settings

**3. Structural signals:**
- Non-obvious dependency relationships between modules/packages
- Generated code directories (document the generation step, don't modify output)
- Internal packages that must be used over external alternatives

**4. Documentation clues:**
- README sections about setup gotchas, known issues
- Code comments with `IMPORTANT`, `NOTE`, `HACK`, `WORKAROUND`, `XXX`, `FIXME`
- `CONTRIBUTING.md` or similar guides
- Existing `.github/copilot-instructions.md`

**Cross-reference check:** Compare docs (README, wiki) against actual config files. Compare existing instruction files against each other to identify overlap — content already covered in other instruction files should NOT be duplicated into `.github/copilot-instructions.md`.

### Step 2: Filter ruthlessly

Keep only findings that would cause an agent to:
- Write code that fails CI
- Use the wrong pattern when a project-specific one exists
- Miss a required build/test/deploy step
- Create code that works but violates conventions
- Introduce a security gap by missing a required guard
- "Fix" something intentionally unconventional (mark these as "do not fix")

If the scan finds no traps, write a minimal .github/copilot-instructions.md with just Overview and Commands sections.

### Step 3: Write .github/copilot-instructions.md

.github/copilot-instructions.md is always loaded into context — keep it under 300 lines. Comprehensive details go to `docs/`. Use the .github/copilot-instructions.md skeleton from `references/templates.md`.

**Rules for .github/copilot-instructions.md:**
- If `.github/copilot-instructions.md` already exists: read it first, then **merge** (see Merge Strategy in `references/templates.md`) — preserve correct content, override outdated info, add missing sections
- Commands must be copy-pasteable
- No duplication between .github/copilot-instructions.md and docs/
- Prefer concise bullet points — each rule scannable in one line

---

## Phase 2: docs/ — Hybrid Documentation Structure

### Before starting Phase 2

Check project size (file count, module count) against the Scaling Guide in `references/templates.md`. If the project is tiny (< 5 files), Phase 2 may only need `00-architecture-overview.md` — or nothing at all. Don't create docs just to fill a structure.

The `docs/` directory uses a **hybrid structure**:

| Content type | Format | Reason |
|---|---|---|
| Cross-cutting concerns (architecture, data layer, testing, infra, security) | Numbered flat file (`NN-name.md`) | Used as context by many features, dependency-ordered |
| Business features (login, products, payments, etc.) | Feature folder (`docs/{feature}/`) | Multiple facets (APIs, data, flows) that benefit from separate files |

**Decision rule**: If the domain is used across multiple features and changes infrequently -> flat numbered doc. If it's a distinct business capability with its own APIs, data, and logic -> feature folder.

```
docs/
+-- 00-architecture-overview.md    # Cross-cutting: flat numbered files
+-- 01-data-layer.md
+-- 02-api-surface.md
+-- login/                          # Feature: dedicated folder
|   +-- 00-overview.md
|   +-- 01-api-endpoints.md
|   +-- 02-data-model.md
+-- standard-product/
|   +-- 00-overview.md
|   +-- 01-api-endpoints.md
|   +-- 02-business-rules.md
+-- ...
```

Check `references/templates.md` for the scaling guide (project size -> number of docs/folders).

### Step 1: Inventory and cluster

If `docs/` already exists, read all existing docs first to understand current coverage. Check `> Last updated:` timestamps — if all docs were updated within the last 30 days and coverage appears comprehensive, ask the user whether a full refresh is needed or if specific areas should be targeted instead. Apply the Merge Strategy from `references/templates.md` — preserve accurate content, update stale sections, add missing docs. This is effectively a full init layered on top of existing documentation.

Launch **parallel subagents** to scan — each agent reports findings, do NOT write docs yet:

| Subagent | Scans for |
|---|---|
| **Architecture** | Module/package structure, layer patterns, design principles, dependency graph |
| **API Surface** | Controllers/routes, endpoints, request/response models, versioning, auth |
| **Data Layer** | Entity/model classes, migrations, schema structure, relationships, DB configs |
| **Testing** | Test framework, base classes, fixtures, custom assertions, test utilities |
| **Integrations** | External service clients, messaging (Kafka/RabbitMQ), partner APIs |
| **Infrastructure** | CI/CD pipelines, Docker files, deployment configs, environment variables |
| **Business Features** | Distinct business domains, feature modules, bounded contexts |

After all scans return, **classify and cluster**:
1. List all distinct domains discovered
2. Classify each as **cross-cutting** (used by many features) or **feature-specific** (one business domain). When a domain is both (e.g., auth is cross-cutting AND a feature), create a cross-cutting doc for the framework/shared aspects and a feature folder for the feature-specific logic
3. Group cross-cutting items by responsibility -> numbered flat docs
4. Group feature items by business domain -> feature folders (only if >= 2 topic files worth of content)
5. Order cross-cutting docs by dependency — foundations first (`00`, `01`, `02`, ...)

### Step 2: Write cross-cutting docs first

Write cross-cutting docs before feature folders because feature docs reference them. For each cross-cutting cluster, write `docs/NN-domain-name.md` using the cross-cutting doc skeleton from `references/templates.md`.

See the cross-cutting doc catalog in `references/templates.md` for the standard set.

### Step 3: Write feature folders

For each business feature with enough substance, create `docs/{feature-name}/`. Use the feature overview and topic file skeletons from `references/templates.md`. Refer to the feature topic files table in `references/templates.md` to decide which topic files to create.

### Step 4: Update .github/copilot-instructions.md Documentation section

After all docs are created, update `## Documentation` in .github/copilot-instructions.md:
- Cross-cutting docs under `### Cross-cutting docs`
- Feature folders under `### Feature docs`

---

## Edge Cases

| Situation | Action |
|---|---|
| **No clear feature boundaries** | Default to cross-cutting docs only. Features can be added later via the Add Feature mode |
| **Scan returns empty for a category** | Skip that category — don't create placeholder docs |
| **Monorepo with multiple services** | See the "Monorepo" row in the Scaling Guide table in `references/templates.md` |
| **Codebase is tiny (< 5 files)** | .github/copilot-instructions.md + `00-architecture-overview.md` may be sufficient. Don't over-document |
