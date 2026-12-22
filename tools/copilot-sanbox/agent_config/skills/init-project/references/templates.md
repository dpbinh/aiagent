# Shared Templates & References

Reusable structures referenced by all three modes. Read this file when you need a skeleton or decision table — don't memorize it upfront.

## Contents

| Section | When to read |
|---|---|
| [Merge Strategy](#merge-strategy) | Updating existing files |
| [Feature Topic Files](#feature-topic-files--when-to-create) | Deciding which files to create |
| [Cross-Cutting Doc Catalog](#cross-cutting-doc-catalog) | Full Init Phase 2 |
| [Doc Skeletons](#doc-skeletons) | Writing any doc file |
| [Scaling Guide](#scaling-guide) | Full Init Phase 2 planning |

---

## Merge Strategy

Applies whenever an existing file is being updated:

1. **Read the existing file** — never overwrite blindly
2. **Compare against scan findings** — identify what's still accurate
3. **Preserve correct content** — keep sections that still match the code
4. **Override outdated info** — replace stale values, paths, component names with current ones
5. **Add missing sections** — insert newly discovered content in the appropriate location
6. **Remove dead references** — delete mentions of files, classes, or endpoints that no longer exist

---

## Feature Topic Files — When to Create

Create only topic files with enough substance (2+ meaningful sections of real content):

| File | Create when |
|---|---|
| `00-overview.md` | Always — entry point for the feature |
| `01-api-endpoints.md` | Feature has REST/gRPC endpoints |
| `02-data-model.md` | Feature has its own entities/tables |
| `03-flows.md` | Feature has multi-step business logic or state transitions |
| `04-business-rules.md` | Feature has complex domain rules, validations, calculations |
| `05-config.md` | Feature has dedicated configuration or feature flags |
| `06-events.md` | Feature produces or consumes events/messages |

Numbering is a guide — renumber sequentially based on what's actually created (e.g., if only overview, data-model, and flows apply, number them `00`, `01`, `02`).

---

## Cross-Cutting Doc Catalog

Create only those that apply to the project:

| Doc | When to create |
|---|---|
| `00-architecture-overview.md` | Always — system shape, module map, tech stack |
| `01-data-layer.md` | Has database/ORM |
| `02-api-surface.md` | Has REST/gRPC APIs |
| `03-auth-security.md` | Has auth/security beyond framework defaults |
| `04-integrations.md` | Calls external services or messaging |
| `05-testing.md` | Has non-trivial test setup |
| `06-infrastructure.md` | Has CI/CD or Docker |

Numbering is a guide — adjust based on actual project. Skip numbers that don't apply, and renumber sequentially based on what's actually created (e.g., if only architecture, data-layer, and testing apply, number them `00`, `01`, `02`).

---

## Doc Skeletons

### Cross-Cutting Doc (`docs/NN-domain-name.md`)

```markdown
# NN-domain-name

> Last updated: {YYYY-MM-DD}

{2-3 sentences: what this is, why it exists}

## System Diagram

{Mermaid diagram if it clarifies the domain. Keep under 15 nodes — for simple relationships, a table is clearer than a diagram. Skip for simple/flat domains.}

## 1. First Section

{Explanation with tables for data/config — never bury values in prose}

| Config | Value |
|--------|-------|
| ...    | ...   |

## 2. Second Section

{Continue with numbered sections}

## File Reference

| File | Purpose |
|------|---------|
| `src/...` | Main implementation |

## Cross-References

| Doc | Relation |
|-----|----------|
| [00-architecture-overview](00-architecture-overview.md) | Parent context |
| [login](login/) | Uses this module |
```

### Feature Overview (`docs/{feature}/00-overview.md`)

```markdown
# {Feature Name}

> Last updated: {YYYY-MM-DD}

{2-3 sentences: what this feature does, why it exists, who uses it}

## Scope

{What this feature covers and explicitly does NOT cover}

## Feature Docs

| Doc | Description |
|-----|-------------|
| [01-api-endpoints.md](01-api-endpoints.md) | REST API contracts |
| [02-data-model.md](02-data-model.md) | Entity models and relationships |

## Key Components

| Component | Path | Role |
|-----------|------|------|
| `LoginController` | `src/.../controller/` | Handles authentication requests |
| `LoginService` | `src/.../service/` | Core login logic |

## Cross-References

| Doc | Relation |
|-----|----------|
| [00-architecture-overview](../00-architecture-overview.md) | System context |
| [03-auth-security](../03-auth-security.md) | Security framework this feature uses |
```

### Feature Topic File (`docs/{feature}/NN-{topic}.md`)

```markdown
# {Feature Name} — {Topic}

> Last updated: {YYYY-MM-DD}

{1-2 sentences: what this doc covers}

## 1. First Section

{Content with tables for structured data}

## 2. Second Section

{Continue...}

## File Reference

| File | Purpose |
|------|---------|
| `src/...` | Implementation |
```

Topic files don't need their own Cross-References — `00-overview.md` handles cross-references for the entire feature folder.

---

## .github/copilot-instructions.md Skeleton

```markdown
# .github/copilot-instructions.md
This file provides guidance to Copilot when working with code in this repository.

## Overview
(2-3 sentences max: what this project is, primary tech stack)

## Commands
(Only non-obvious or flag-heavy commands. Skip if standard.)
| Task | Command |
|------|---------|
| ... | `...` |

## Project Rules
(Conventions, required patterns, things that break CI.
Group under sub-headings if >10 items.)

## Gotchas
(Non-obvious traps: order-of-operations, environment requirements,
things that look wrong but are intentional)

## Documentation

### Cross-cutting docs
- [Architecture Overview](docs/00-architecture-overview.md) — System shape, tech stack, modules

### Feature docs
- [Login](docs/login/) — Authentication flows, session management
```

---

## Scaling Guide

| Project size | Cross-cutting docs | Feature folders |
|---|---|---|
| Tiny (single service, < 5 files) | 1 doc (`00-architecture-overview.md` only) | 0 folders |
| Small (< 10 files, 1 module) | 1-2 docs | 0-1 folders |
| Medium (3-5 modules) | 3-5 docs | 1-3 folders |
| Large (6+ modules, integrations) | 5-7 docs | 3-10 folders |
| Monorepo (multiple services) | Per-service or shared root `docs/` — use feature folders per service if services are truly independent, or root-level `docs/` with service-prefixed folders if they share infrastructure |

For tiny projects, .github/copilot-instructions.md + one architecture doc may be sufficient. Don't create docs just to fill a template.
