---
name: dev-cycle
description: >-
  Skill-only end-to-end development orchestrator that runs the full loop:
  plan → review plan (revision loop) → implement → test → fix loop with strict
  retry bounds and subagent context isolation. Auto-loads HomeX skills
  (homex-backend, homex-platform, homex-domains) when working in HomeX repos.
  Use when the user wants to execute a feature or change end-to-end from
  planning through verified tests.
argument-hint: "<feature description or existing plan name> [--auto]"
---

# Dev Cycle Orchestrator (Skill-Only)

End-to-end orchestrator running **Plan → Review Plan (loop) → Implement → Test (fix loop)** using subagent isolation (`TypeName: "research"` / `"self"`) — zero dependency on custom `agents/*.agent.md` files.

**Input**: `$ARGUMENTS`

## Loop Architecture & Hard Limits

```
Stage 0: Detect Repo & Resume State
   ↓
Stage 1: Plan (via dev-plan)
   ↓
Stage 2: Review Plan ──[REVISE, max 2 loops]──▶ Update Plan ──┘
   ↓ [APPROVED + user confirmation (unless --auto)]
Stage 3: Implement (via dev-impl)
   ↓
Stage 4: Test & Verify (via dev-test) ──[FAIL, max 3 loops]──▶ Targeted Fix ──┘
   ↓ [ALL PASS]
Stage 5: Final Verification & Report
```

| Guardrail | Limit | On Limit Exceeded |
|---|---|---|
| Plan review revision loops | **Max 2** | Stop and ask user via `ask_question` with unresolved findings |
| Test / implementation fix loops | **Max 3** | Mark `Blocked` in `cycle_state.md`, present verbatim errors & ask user |
| Context isolation | Every review, impl phase, test phase, and fix runs in a fresh `invoke_subagent` call | Pass **file paths only**, never raw file dumps |

## Model & Subagent Routing (per `GEMINI.md`)

| Stage / Role | `TypeName` | `Model` |
|---|---|---|
| Plan review / architecture design | `research` | `Gemini Neon (Medium)` |
| Codebase exploration / code review | `research` | `Gemini Helium (Medium)` |
| Phase implementation / targeted fix / unit tests | `self` | `Gemini Helium (Medium)` |

Before launching any subagent, print one line: `🤖 <Role> → <Model>`. Wait reactively for subagent replies (do not poll).

---

## Stage 0: Repo Detection & Resume Check

1. Initialize live checklist via `update_steps` for Stages 0–5.
2. **Detect HomeX repository**: Check if the workspace matches HomeX (`homex-*`, `samobile-service`, `lds-*`, `spiral-scheme`, or `pom.xml` referencing `homex_service_fwk`).
   - If HomeX: record `repo_type: homex` and instruct all downstream stages/subagents to load `homex-backend` (plus `homex-platform` / `homex-domains` when relevant) and `java-test-conventions`.
3. **Resume check**: If `.plans/{plan-name}/cycle_state.md` already exists, read it and resume from the first non-`Completed` stage. Otherwise start at Stage 1.

---

## Stage 1: Plan

1. Read and follow `skills/dev-plan/SKILL.md` to produce `.plans/{plan-name}/` (`plan.md`, `context.md`, `progress.md`, `phase-XX.md`).
2. If `repo_type == homex`, include HomeX architectural constraints in `context.md` (service generation `homex-*` vs `lds-*`, layer boundaries, Oracle/Liquibase naming, `HXResponseEntity`, `HXMarker`, `HXInvalidDataException`, no `PUT`, no ORM relationships).
3. Create `.plans/{plan-name}/cycle_state.md` tracking stage statuses and loop counters.

---

## Stage 2: Review Plan (Revision Loop — Max 2)

1. Spawn an independent reviewer subagent (`TypeName: "research"`, `Model: "Gemini Neon (Medium)"`, `Role: "Plan Reviewer"`):
   - Pass file paths: `.plans/{plan-name}/plan.md`, `context.md`, all `phase-XX.md`, and [references/plan-review.md](references/plan-review.md) (plus `skills/homex-backend/SKILL.md` if `repo_type == homex`).
   - Require structured verdict: `APPROVED` or `REVISE` with Critical/High findings only.
2. **If `REVISE` and `plan_loop < 2`**:
   - Increment `plan_loop` in `cycle_state.md`.
   - Update affected plan files to resolve every Critical/High finding.
   - Re-run Plan Reviewer on the updated plan.
3. **If `REVISE` and `plan_loop == 2`**:
   - Pause and present remaining findings to the user via `ask_question`.
4. **Gate before Implementation**:
   - Unless `--auto` was explicitly passed, present a concise plan + review summary and confirm with the user before entering Stage 3.

---

## Stage 3: Implement

1. Read and follow `skills/dev-impl/SKILL.md` for `.plans/{plan-name}/`.
2. Ensure every phase worker subagent (`TypeName: "self"`, `Model: "Gemini Helium (Medium)"`) loads `homex-backend` (if HomeX) and `java-conventions`.
3. Do **not** commit yet until Stage 4 (Test & Fix Loop) passes, unless the user explicitly requested intermediate commits.
4. Update `cycle_state.md`: mark Stage 3 `Completed`.

---

## Stage 4: Test & Fix Loop (Max 3)

1. Read and follow `skills/dev-test/SKILL.md` for `.plans/{plan-name}/` (skip the plan confirmation pause if `--auto` was passed).
2. Run the full verification command for the project:
   - HomeX Java BE: `mvn clean test` (with JDK 21 `JAVA_HOME`; never `mvnd`/`mvnw`).
   - Other stacks: detect from build files (`./gradlew test`, `npm test`, etc.).
3. **If all tests pass and coverage meets targets** → mark Stage 4 `Completed` and proceed to Stage 5.
4. **If tests fail or reveal an implementation bug**:
   - Increment `test_loop` in `cycle_state.md`.
   - **If `test_loop > 3`**: mark Stage 4 `Blocked`, write failure details to `known-issue-summary.md`, and stop to ask the user.
   - Classify the failure:
     - **Test-only issue** (mock setup, assertion, import): dispatch a `Test Fixer` subagent (`TypeName: "self"`, `Model: "Gemini Helium (Medium)"`) to fix only test files.
     - **Implementation bug** (root cause in production code): dispatch a `Bug Fixer` subagent (`TypeName: "self"`, `Model: "Gemini Helium (Medium)"`) with the exact error trace and changed file paths to apply a minimal root-cause fix.
   - Re-run affected tests + full suite and loop.

---

## Stage 5: Final Verification & Report

1. Run `git status` and `git diff --stat` to verify only intended files were modified and no secrets/temp artifacts are left behind.
2. Update `cycle_state.md` with final status, loop counts, test summary, and changed files.
3. Mark all `update_steps` items `done` and present a concise final report to the user (include commit/PR readiness; do not push unless requested).

## State File Template (`.plans/{plan-name}/cycle_state.md`)

```markdown
# Dev Cycle State
Plan: {plan-name} | Repo Type: {homex|generic} | Mode: {standard|auto}
Plan Review Loops: 0/2 | Test Fix Loops: 0/3

| Stage | Status | Notes |
|---|---|---|
| 0. Setup | Completed | |
| 1. Plan | Pending | |
| 2. Review Plan | Pending | |
| 3. Implement | Pending | |
| 4. Test & Fix | Pending | |
| 5. Final Verify | Pending | |
```
