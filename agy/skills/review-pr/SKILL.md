---
name: review-pr
description: Comprehensive PR review using parallel isolated review subagents (Skill-only, HomeX-aware)
---

# Comprehensive PR Review

Run a pull request review using isolated read-only subagents (`TypeName: "research"`), each focusing on a distinct quality aspect.

Parse `$ARGUMENTS` for optional aspect filters and mode:
- Aspects: `comments`, `tests`, `errors`, `types`, `code`, `simplify`, `all` (default)
- Mode: `parallel` (default — launch independent aspects concurrently) or `sequential`
- Target branch: defaults to `develop` unless explicitly specified by the user (per `GEMINI.md`).

## Workflow

### 1. Identify Changed Files & Repo Type

Use `run_command`:

```bash
git --no-pager diff --name-only origin/develop...HEAD
```

Detect whether this is a **HomeX** repository (`homex-*`, `samobile-service`, `lds-*`, or `pom.xml` referencing `homex_service_fwk`). If so, include `skills/homex-backend/SKILL.md` in the `code` and `types` review instructions.

### 2. Select Review Aspects by Changed Files

| Condition | Aspect | Role | Model (`GEMINI.md`) |
|---|---|---|---|
| Always | `code` | `Code Reviewer` | `Gemini Helium (Medium)` |
| Test files (`*Test.java`, `*.test.*`, `*Spec.*`) | `tests` | `PR Test Analyzer` | `Gemini Helium (Medium)` |
| Doc/comment changes (`.md`, Javadoc, JSDoc) | `comments` | `Comment Analyzer` | `Gemini Helium (Medium)` |
| Diff contains `catch` / `try-catch` / error handling | `errors` | `Silent Failure Hunter` | `Gemini Helium (Medium)` |
| Class/interface/enum/entity/DTO added or modified | `types` | `Type Design Analyzer` | `Gemini Neon (Medium)` |
| After all above complete | `simplify` | `Code Simplifier` | `Gemini Helium (Medium)` |

### 3. Gather Diff

```bash
git --no-pager diff origin/{target-branch}...HEAD
```

If the diff exceeds ~80,000 characters, split per file and pass each subagent only its relevant subset (or let each subagent inspect changed file paths directly).

### 4. Launch Review Subagents

Use `invoke_subagent` with `TypeName: "research"` for all read-only review aspects (except `simplify`, which runs after).
Before launching, print one line per subagent: `🤖 <Role> → <Model>`. Wait reactively for subagent replies (do not poll).

**Prompt template per subagent:**

```
Review the PR changes.

## Context
- Changed files: {file-list}
- HomeX repo: {yes/no — if yes, enforce skills/homex-backend/SKILL.md}

## Diff
{full-diff-or-relevant-subset}

## Focus Instructions
{aspect-specific-instruction — see below}

## Output
Return a structured summary:
- **Critical issues**: file:line, description, why it's critical
- **Important issues**: file:line, description, impact
- **Suggestions**: file:line, description, benefit
- **Strengths**: Notable positive patterns observed
```

### Aspect-Specific Instructions

- **`code` (`Code Reviewer`)**: Check bug detection (logic errors, null handling, race conditions, security), code quality, Sonar rules (`S6813`, `S3740`, `S125`, `S112`, `S6204`), and framework conventions. **If HomeX**: strictly verify layer order (`Controller → UseCase → Service → Repository`), Interface+Impl, `@Transactional` at Service only, no `@ManyToOne`/`@OneToMany`/`@ManyToMany`, dictionary enum validation (`fromId()`), MapStruct, `HXResponseEntity`, no `PUT` on new endpoints/Feign clients, `@Slf4j` + `HXMarker`, JSON `toString()` on Entities/DTOs, `HXInvalidDataException` + `ErrorMessage` enum, and non-final `@Value`. Report findings with confidence ≥50%.
- **`tests` (`PR Test Analyzer`)**: Check coverage quality on critical paths, edge cases, boundary/null inputs, error paths, and `java-test-conventions` (HomeX naming `testXxx_whenCondition_shouldOutcome`, MapStruct test setup, `ReflectionTestUtils`, no `Thread.sleep`, no wildcard imports).
- **`comments` (`Comment Analyzer`)**: Check comments/docs contradicting code, stale comments, and missing docs on public APIs or non-obvious logic.
- **`errors` (`Silent Failure Hunter`)**: Check empty catch blocks, swallowed exceptions, generic `catch (Exception)`, logging without rethrowing, or fallback behavior masking root causes.
- **`types` (`Type Design Analyzer`)**: Check encapsulation, invariants, immutability (`final` except `@Value`), API surface clarity, and primitive obsession.
- **`simplify` (`Code Simplifier`)**: Run after all other aspects complete (pass their combined findings). Identify overly complex logic or redundancy without contradicting other reviewers' findings.

### 5. Aggregate, Present & Ask Before Fixing

Deduplicate findings by `file:line` and present them in a **structured table**:

| Severity | Aspect | Location | Finding | Recommended Fix |
|---|---|---|---|---|

> **Advisory gate (`GEMINI.md`)**: **Never apply fixes automatically.** After presenting the table, use `ask_question` to ask which findings (if any) the user wants fixed before editing any files.
