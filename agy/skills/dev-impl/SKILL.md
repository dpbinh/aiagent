---
name: dev-impl
description: Execute phased implementation plans by reading and following plan files
---

# Feature Implementation

Execute a phased plan with quality review and summary using **subagent isolation** per phase.

**Input**: $ARGUMENTS

## Modes

| Mode | Trigger | Behavior |
|------|---------|----------|
| Normal | Default | Run all stages (Implementation → Quality Review → Summary → Commit & Push) continuously without pausing between phases or stages; stop only on Blocked/error |
| YOLO | `"yolo"` in input | Same as Normal (kept for backward compatibility) |

---

## Core Principles

- **Read before modifying** — understand existing code first.
- **Follow the plan** — reference `context.md` and `phase-XX.md`.
- **Track progress** — keep `progress.md` and `update_steps` current.
- **Subagent isolation** — each phase runs in a separate `invoke_subagent` context (`TypeName: "self"`, `Model: "Gemini Helium (Medium)"` per `GEMINI.md`).
- **Never stop between phases or stages**: run continuously from Stage 1 through Stage 3 and final commit & push without pausing. Only stop on Blocked/error.
- **Single commit & push at the end**: do NOT commit after each phase or stage. Commit and push once after all stages complete (strictly following `GEMINI.md` `# Restrictions` — no AI attribution).
- **Note on Quality Review auto-fix**: Unlike standalone code reviews (which require user confirmation per `GEMINI.md`), Stage 2.3–2.4 in `dev-impl` intentionally auto-fixes Critical and High findings in continuous execution mode.

---

## Efficient Handoff Pattern

### Orchestrator → Subagent (Input)
Pass **file paths only**, never raw file contents:
- `plan_folder`: `.plans/{plan-name}`
- `phase_file`: `phase-XX.md`
- `context_file`: `context.md`

### Subagent → Orchestrator (Output)
Instruct every implementation subagent to return this exact block at the end:

```markdown
## Phase Complete
### Extraction Fields
- files_created: [path1, path2]
- files_modified: [path1]
- steps_completed: N
### Summary
- Verified: {tests/checks run}
```

---

## Step 0: Locate Plan

If not specified in `$ARGUMENTS`, list `.plans/` folders and ask the user which plan to implement via `ask_question`.

## Step 1: Read Context (Orchestrator)

Read only:
1. `plan.md` — phase list
2. `progress.md` — current status

**Do NOT read** `phase-XX.md` or `context.md` in the orchestrator (subagents read these). Initialize checklist via `update_steps`.

## Step 2: Check Status

| Status | Action |
|--------|--------|
| Completed | Skip to next phase |
| In Progress | Resume |
| Pending | Start |
| Blocked | Ask user for guidance via `ask_question` |

If all phases are Completed → skip directly to Stage 2 (Quality Review).

---

## Stage 1: Implementation

Execute phases **sequentially** (01 → 02 → ...) to preserve dependencies and prevent file conflicts.

For each pending/in-progress phase:

1. **Pre-Phase Setup (Orchestrator)**: update `progress.md` marking the phase `In Progress` with timestamp.
2. **Launch Phase Implementer**: print `🤖 Phase {XX} Implementer → Gemini Helium (Medium)` and call `invoke_subagent`:
   - `TypeName`: `"self"`
   - `Role`: `"Phase {XX} Implementer"`
   - `Model`: `"Gemini Helium (Medium)"`
   - `Prompt`: pass `plan_folder`, `phase_file`, `context_file` paths and instruct the subagent to:
     1. Read `context.md`, `phase-XX.md`, and all target files before editing (use `StartLine`/`EndLine` for files >1000 lines).
     2. Implement each step in order with minimal, scoped changes (no `// TODO` workarounds).
     3. Verify changes by running relevant tests/checks.
     4. Append `## Implementation Progress` (step timestamps, created/modified files, decisions) and check off completed items in `phase-XX.md`.
     5. Return the exact `Extraction Fields` block.
3. **Wait reactively**: end your turn after launching; Antigravity notifies you automatically when the subagent completes (do not poll).
4. **Post-Phase Actions (Orchestrator)**:
   - Extract `files_created`, `files_modified`, `steps_completed`.
   - Update `progress.md` (mark `Completed` with timestamp).
   - Update `plan.md` (check off achieved objectives/success criteria).
   - Do **not** commit yet.
5. **Continue immediately**: print `Phase {XX} Complete: {created} created | {modified} modified | Continuing...` and launch the next phase without pausing.

---

## Stage 2: Quality Review

Proceed automatically once all Stage 1 phases are complete (if `## Quality Review` is not already in `progress.md`).

### 2.1: Review Scope
Inspect all Stage 1 changes via `git diff` and `git status`.

### 2.2: Launch 3 Parallel Review Subagents
Launch 3 parallel `invoke_subagent` calls (`TypeName: "research"`, `Model: "Gemini Helium (Medium)"`):
1. `Role: "Simplicity Reviewer"` — simplicity, DRY, maintainability, no duplication.
2. `Role: "Correctness Reviewer"` — logic errors, edge cases, side effects, security.
3. `Role: "Conventions Reviewer"` — project patterns, consistency, tests.

Wait reactively for all 3 review subagents to report back.

### 2.3: Triage Findings
Categorize findings: **Critical** (must fix), **High** (fix), **Medium/Low** (fix if straightforward, otherwise defer).
- Automatically proceed to 2.4 for all Critical, High, and straightforward Medium/Low issues.
- Document deferred items in `progress.md`.
- If no issues are found, skip 2.4 and proceed immediately to Stage 3.

### 2.4: Fix Issues Sequentially
1. Append `## Quality Review` to `progress.md` listing all findings by priority.
2. For each issue to fix (Critical → High → Medium → Low):
   - Create temporary `{plan_folder}/fix-{issue_id}.md` with priority, category, details, affected files, and fix/test steps.
   - Launch `invoke_subagent` (`TypeName: "self"`, `Role: "Fix {issue_id} Implementer"`, `Model: "Gemini Helium (Medium)"`) with paths to `context.md` and `fix-{issue_id}.md`.
   - Wait reactively for completion, verify fix, update `progress.md`, and delete `fix-{issue_id}.md`.
3. Proceed immediately to Stage 3 without committing yet.

---

## Stage 3: Summary & Finalize

### 3.1: Create `summary.md`
Include: overview, phase/file statistics, files changed table, key decisions, architecture alignment, quality review results, deferred items, and next steps.

### 3.2: Update Plan Files
- `plan.md`: check off all completed objectives/success criteria `[x]`.
- `progress.md`: mark all phases completed and add final notes.

### 3.3: Single Commit & Push
- Stage all changes (code, review fixes, plan updates).
- Create **one** git commit summarizing the feature/plan (no AI attribution per `GEMINI.md`).
- Push to remote (`git push` or `git push -u origin <branch>`).
- Do not modify files after committing so the working tree remains clean.

### 3.4: Final Report
Mark all `update_steps` done and print:

```text
Complete:
- Plan: .plans/{folder}
- Phases: {n} completed
- Files: {created} created | {modified} modified
- Quality: {issues fixed} issues fixed
- Commit: {commit_hash} (pushed to {branch})
- Next: /dev-test .plans/{folder}
```

---

## Error Handling

If a phase or fix is blocked or fails:
1. Document the blocker in `progress.md` and mark the phase `Blocked`.
2. Use `ask_question` with options: Retry, Skip, Modify approach, or Abort.
