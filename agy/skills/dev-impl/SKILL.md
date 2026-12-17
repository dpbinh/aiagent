---
name: dev-impl
description: Execute phased implementation plans by reading and following plan files
---

# Feature Implementation

Execute plan with quality review and summary using **sub-agent isolation** per phase.

**Input**: $ARGUMENTS

## Modes

| Mode | Trigger | Behavior |
|------|---------|----------|
| Normal | Default | Run all stages (Implementation → Quality Review → Summary → Commit & Push) continuously without pausing between phases or stages; stop only on Blocked/error |
| YOLO | "yolo" in input | Same as Normal (kept for backward compatibility) |

---

## Core Principles

- **Read before modifying** - understand existing code first
- **Follow the plan** - reference context.md and phase files
- **Update progress** - keep progress.md current
- **Sub-agent isolation** - Each phase runs in separate context
- **Never stop between phases or stages**: run continuously from Stage 1 through Stage 3 and final commit & push without pausing. Do not ask "Proceed?", do not pause before Quality Review, do not end the turn waiting for user input. Only stop on Blocked/error
- **Single commit & push at the end**: do NOT commit after each phase or stage. Commit and push once after all stages (Implementation, Quality Review, Summary) are complete

---

## Multi-Agent Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    ORCHESTRATOR (Main)                  │
│  - Dispatch agents with minimal handoff                 │
│  - Receive structured outputs only                      │
│  - Update progress.md after each agent                  │
└─────────────────────────────────────────────────────────┘
                           │
         ┌─────────────────┴─────────────────┐
         ▼                                   ▼
┌─────────────────────────┐     ┌─────────────────────────┐
│  🔧 dev-impl            │     │  🔍 review agents       │
│  (phase implementation) │     │  (quality review)       │
└─────────────────────────┘     └─────────────────────────┘
```

---

## Efficient Handoff Pattern

### Orchestrator → Agent (Input)

Pass **file paths only**, never file contents:
- `plan_folder`: .plans/20251229-feature
- `phase_file`: phase-01.md
- `context_file`: context.md

### Agent → Orchestrator (Output)

Each agent returns structured output with **Extraction Fields** section.
Orchestrator extracts only these fields:

| Agent | Extract Fields | Use For |
|-------|----------------|---------|
| dev-impl | `files_created`, `files_modified`, `steps_completed` | Progress summary |

---

## Step 0: Locate Plan

If not specified: list `.plans/` folders, ask user which to implement.

---

## Step 1: Read Context (Orchestrator)

Read only:
1. `plan.md` - phase list
2. `progress.md` - current status

**Do NOT read**: `phase-XX.md`, `context.md` (agents read these)

---

## Step 2: Check Status

| Status | Action |
|--------|--------|
| Completed | Skip to next phase |
| In Progress | Resume |
| Pending | Start |
| Blocked | Ask user for guidance |

If all phases Completed → skip to Stage 2 (Quality Review)

---

## Stage 1: Implementation

### 1.1: Pre-Phase Setup (Orchestrator)

**Update progress.md**: mark phase as "In Progress" with timestamp

### 1.2: Launch dev-impl Agent

Launch `dev-impl` with:
- plan_folder: {folder}
- phase_file: phase-XX.md
- context_file: context.md

Agent reads:
- context.md (project patterns)
- phase-XX.md (requirements and steps)
- Target files before modifying

**Agent updates phase-XX.md**:
- Appends "## Implementation Progress" section
- Documents each step completion with timestamp
- Checks off objectives/success criteria

Extract from response: `files_created`, `files_modified`, `steps_completed`

### 1.3: Post-Phase Actions (Orchestrator)

After agent completes:
- **Update progress.md**: mark phase as "Completed" with timestamp
- **Update plan.md**: check off objectives/success criteria achieved by this phase
- **Do NOT commit**: defer all git commits until final completion (Stage 3)

### 1.4: Phase Completion

**Do NOT pause or ask for confirmation.** Print one brief line and immediately launch the next phase (same turn, no end-of-turn):

```
Phase X Complete: {files_created} created | {files_modified} modified | Continuing...
```

Only stop if the agent reports a failure/blocker (see Error Handling).

### Execution Flow

```
For each phase (in order: 01 → 02 → ...):
  1. Pre-Phase Setup (1.1)
  2. Launch dev-impl agent (1.2)
  3. Wait for agent completion
  4. Post-Phase Actions (1.3)
  5. Print brief progress line (1.4)
  6. Immediately start next phase - NO pause; loop until all phases done
```

**Note**: Execute phases **sequentially** (not parallel) to:
- Maintain dependency order between phases
- Prevent file conflicts
- Allow earlier phases to inform later ones

---

## Stage 2: Quality Review

**After ALL implementation phases complete.**
**"## Quality Review" section doesn't present in progress.md.**

**→ Proceed automatically without pausing** as soon as all Stage 1 phases complete.

### 2.1: Review Scope
Review all Stage 1 changes via `git diff` (and `git status` for untracked files).

### 2.2: Launch 3 Review Agents

1. **Simplicity/DRY** - clean, maintainable, no duplication?
2. **Correctness** - logic errors, edge cases, side effect, security?
3. **Conventions** - follows patterns, consistent?

### 2.3: Triage Findings

Categorize: Critical (must fix), High (recommend), Medium/Low (optional).

**Do NOT pause or ask for confirmation.** Automatically proceed to 2.4 to fix all Critical and High issues (and straightforward low-risk Medium/Low issues); document any deferred Medium/Low items in `progress.md`. If no issues are found, skip 2.4 and proceed immediately to Stage 3.

### 2.4: Fix Issues

Use `dev-impl` agent per issue sequentially to isolate context windows.

#### Pre-Fix Setup
- **Update progress.md**: Append "## Quality Review" section
- Document all identified issues in priority order

#### Agent Prompt for Fix

Launch `dev-impl` with:
- plan_folder: {folder}
- phase_file: Create temporary `fix-{issue_id}.md` in plan folder with:
  ```markdown
  # Fix: {issue_title}
  Priority: {Critical/High/Medium/Low}
  Category: {Simplicity/Correctness/Conventions}

  ## Issue Details
  {detailed description}

  ## Affected Files
  {list of files}

  ## Steps
  1. Read affected files
  2. Apply fix following project conventions
  3. Verify fix doesn't break functionality
  4. Run relevant tests if applicable
  ```

#### Execution Flow

```
For each issue (in priority order: Critical → High → Medium → Low):
  1. Create fix-{issue_id}.md
  2. Launch dev-impl agent
  3. Wait for completion
  4. Verify fix was applied correctly
  5. Update progress.md with fix status
  6. Delete fix-{issue_id}.md
  7. Proceed to next issue
```

**Note**: Execute issues **sequentially** (not parallel) to:
- Prevent overlapping file conflicts
- Maintain clear audit trail
- Allow earlier fixes to inform later ones

#### Post-Fix
- Document deferred items in progress.md
- **Do NOT commit**: defer git commit until Stage 3 final completion
- Immediately proceed to Stage 3 without pausing

---

## Stage 3: Summary

### 3.1: Create `summary.md`
- Overview of what was implemented
- Statistics: phases, files created/modified, duration
- Files changed table
- Key decisions made
- Architecture alignment confirmation
- Quality review results
- Technical debt items
- Next steps

### 3.2: Update Plan Files
- **Update plan.md**: mark all objectives/success criteria as complete `[x]`
- **Update progress.md**: mark all phases completed and add final notes

### 3.3: Commit and Push
After all stages (Implementation, Quality Review, Summary) are complete:
- **Stage all changes** (init git if not configured)
- **Single Git commit**: commit all implementation, review fixes, and plan updates together with a clear message summarizing the feature/plan
- **Push to remote**: run `git push` (or `git push -u origin <branch>` if upstream is not set)
- Include the final commit hash in the Final Report (do not modify files after committing so the working tree stays clean)

### 3.4: Final Report

```
Complete:
- Plan: .plans/{folder}
- Phases: {n} completed
- Files: {created} created | {modified} modified
- Quality: {issues fixed} issues fixed
- Commit: {commit_hash} (pushed to {branch})
- Next: /dev-test .plans/[folder]
```

---

## Error Handling

If issues occur:
1. Document in progress.md
2. Mark phase "Blocked"
3. **Use `AskUserQuestion`** to get guidance on how to proceed
4. Options: retry, skip, modify approach, or abort

---

## Anti-Patterns

| Don't | Do |
|-------|-----|
| Pass file contents to agents | Pass file paths |
| Keep agent conversation | Extract summary only |
| Read phase files in orchestrator | Let agents read |
| Run implementation in main context | Use sub-agents |
| Stop/ask for confirmation between phases or stages | Run continuously from Stage 1 through Stage 3 and commit/push |
| Commit after each phase or stage | Commit and push once after all stages are complete |

---

## File Locations

```
{plan-folder}/
├── context.md              # Sub-agents read (project patterns, decisions)
├── plan.md                 # Orchestrator updates (check off objectives)
├── progress.md             # Orchestrator updates (phase-level status)
├── phase-XX.md             # Sub-agents read & update (requirements + progress)
├── summary.md              # Orchestrator creates at end
├── test_progress.md        # By /dev-test - Tracking
├── test_plan_phase_XX.md   # By /dev-test - Per phase
└── test_summary.md         # By /dev-test - Final summary
```
