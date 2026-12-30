---
name: dev-test
description: Create and execute comprehensive test plans for completed implementations
---

# Feature Testing

Execute test plan using **sub-agent isolation** per phase.

**Input**: $ARGUMENTS

## Principles

- **Subagent isolation** per test phase via `invoke_subagent` (`TypeName: "self"`, `Model: "Gemini Helium (Medium)"` per `GEMINI.md`); pass file paths only, extract structured output
- **Skill-only worker**: instruct each phase subagent to read [references/test-worker.md](references/test-worker.md) and `skills/java-test-conventions/SKILL.md`
- **Follow the plan**: reference `summary.md` (or `git diff` as fallback) and plan files for scope
- **Update progress**: keep `test_progress.md` and `update_steps` current


## Architecture

**Orchestrator** (main) creates test plan, dispatches isolated subagents (`TypeName: "self"`, `Role: "Test Phase XX Worker"`, `Model: "Gemini Helium (Medium)"`) per phase, extracts structured output, updates `test_progress.md`.
Before launching each subagent, print: `🤖 <Role> → <Model>`. Wait reactively for replies.

### Handoff

- **Input**: `phase_file` (`test_plan_phase_XX.md`), `coverage_target` (per Coverage Targets table), worker instructions (`skills/dev-test/references/test-worker.md`)
- **Output**: `test_files`, `tests_created`, `tests_passed`, `tests_failed`, `coverage`, `implementation_bugs`


## Prerequisites

1. Plan exists: `.plans/{folder}/`
2. All phases in `progress.md` = Completed
3. `summary.md` exists — **if missing**: generate a minimal summary from `git log` and `git diff` of commits in progress.md (list changed files, group by phase), then proceed

Missing plan or incomplete phases → list completed plans, ask user.


## Step 0: Resume

No `test_progress.md` → Step 1

| Status | Action |
|--------|--------|
| Completed | Next phase |
| In Progress | Resume |
| Pending | Start |
| Blocked | Ask user |

All Completed → Step 5


## Step 1: Analyze

Read from plan folder:
- `plan.md` → objectives
- `summary.md` → changed files

Extract: classes, methods, edge cases.


## Step 2: Scope

From `summary.md`:

| Type | Action |
|------|--------|
| New files | Create tests |
| Modified files | Update tests |

**Include**: Classes with business logic — services, controllers, repositories, mappers, validators, utils (adapt to project language/framework)
**Skip**: Classes with no business logic — configuration, constants, data/property classes


## Step 3: Plan

### 3.1 Split Phases (CRITICAL - MUST FOLLOW)

**Input**: All files from Step 2 scoped list.
**Group by**: functionality, dependencies, complexity.

**IMPORTANT**: Every class from Step 2 MUST be assigned to at least one phase. Verify no files are missing before proceeding.

#### Phase Limits (HARD LIMITS - DO NOT EXCEED)

| Constraint | Max | Action if exceeded |
|------------|-----|-------------------|
| Classes per phase | 2 | Split into multiple phases |
| Functions per phase | 5 | Split class across phases |
| Test cases per phase | 15 | Split class across phases |

**Before finalizing each phase, COUNT**:
1. Count classes → if > 2, split phase
2. Count methods to test → if > 5, split phase
3. Estimate test cases (2 per simple CRUD method, 3 per method with branching logic) → if > 15, split phase

#### Split Rules

**Simple class** (<=3 methods, <=6 test cases): Can group 2 classes per phase
**Medium class** (4-5 methods, 7-15 test cases): 1 class per phase
**Complex class** (>5 methods OR >15 test cases): Split into multiple phases by CRUD ops, functional area, or shared mocks.

### 3.2 Create `test_progress.md`

```markdown
# Test Progress
Feature: {name} | Phases: {n} | Started: {ts}

## Scoped Files
| File | Type | Phase | Status |
|------|------|-------|--------|

## Phase Progress
| Phase | Desc | Status | Tests | Pass | Cov |
|-------|------|--------|-------|------|-----|
```

**Verify**: All scoped files have assigned phase before proceeding.

### 3.3 Create `test_plan_phase_XX.md`

```markdown
# Phase {XX}: {Title}
Status: Pending | Type: Unit/Integration | Priority: High/Medium/Low | Coverage: {target from Coverage Targets}

## Files
- {list}

## Cases
| Class | Method | Test | Status |
|-------|--------|------|--------|

## Dependencies
Mocks: {list} | Fixtures: {list}
```

**→ ALWAYS pause for confirmation** before execution.


## Step 4: Execute

For each phase:

### 4.1 Pre-Phase (Orchestrator)
Update `test_progress.md`: mark phase `In Progress`

### 4.2 Launch Test Phase Subagent
Call `invoke_subagent` (`TypeName: "self"`, `Model: "Gemini Helium (Medium)"`, `Role: "Test Phase {XX} Worker"`).
Pass file paths only: `phase_file` (`test_plan_phase_XX.md`), `coverage_target` (from Coverage Targets table — match by layer type), `skills/dev-test/references/test-worker.md`, and `skills/java-test-conventions/SKILL.md`.

### 4.3 Post-Phase (Orchestrator)
Extract: `test_files`, `tests_created`, `tests_passed`, `tests_failed`, `implementation_bugs`
Update `test_progress.md`: mark phase `Completed` with stats.
If called standalone (not inside `dev-cycle`), commit when requested using the repo's commit convention (no AI attribution per `GEMINI.md`).

### 4.4 Checkpoint
Auto-proceed to next phase, show brief summary.


## Step 5: Summary

### 5.1 Run Full Suite

```bash
# Detect from project files:
# pom.xml → mvn test && mvn jacoco:report
# build.gradle / build.gradle.kts → ./gradlew test jacocoTestReport
# package.json → npm test
# Cargo.toml → cargo test
# Fallback → ask user for test command
```

### 5.2 Create `test_summary.md`

```markdown
# Test Summary
Feature: {name} | Completed: {ts}

## Results
| Tests | Passed | Failed | Coverage |
|-------|--------|--------|----------|
```

### 5.3 Issue Summary & Knowledge Capture

**Skip if**: No non-trivial test failures encountered (not simple typos or missing imports).

**Collect**: test failures revealing implementation bugs, blocked tests (max 5 attempts), config/dependency issues, non-obvious mock setup issues. Only include issues with non-obvious solutions that could recur.

**Write** `{plan-folder}/known-issue-summary.md` (append if exists from /dev-impl): Per issue: Error, Cause, Solution, Tags.

### 5.4 Final Report

```
Test Complete: {n} tests | {passed} passed | {failed} failed | {coverage}% coverage
```


## Coverage Targets

| Layer | Target |
|-------|--------|
| Core/Service | 85%+ |
| Util | 80%+ |


## Error Handling

| Issue | Action |
|-------|--------|
| Agent fail | Mark Blocked, ask user |
| Test fail | Agent retries (max 5 attempts), then document and continue |
| Compile error | Agent fixes (max 5 attempts) |


## Output Files

```
{plan-folder}/
├── test_progress.md        # Orchestrator creates & updates
├── test_plan_phase_XX.md   # Orchestrator creates, agent updates
├── test_summary.md         # Orchestrator creates at end
└── known-issue-summary.md  # Orchestrator creates/appends (issues + solutions)
```
