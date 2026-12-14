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
| Normal | Default | Run all phases continuously without pausing between them; stop only on Blocked/error. Confirms before Stage 2 Quality Review |
| YOLO | "yolo" in input | Same as Normal (kept for backward compatibility) |

---

## Core Principles

- **Read before modifying** - understand existing code first
- **Follow the plan** - reference context.md and phase files
- **Update progress** - keep progress.md current
- **Sub-agent isolation** - Each phase runs in separate context
- **Never stop between phases**: after a phase completes, immediately start the next one in the same turn. Do not ask "Proceed?", do not end the turn, do not wait for user input. Only stop on Blocked/error, or at the Stage 2 confirmation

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
- **Git commit** `Phase X: [phase title]` (init git if not configured)
- **Track commit**: Add commit hash to the phase table in progress.md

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

**→ Pause for confirmation (ALWAYS, even in YOLO mode)** before starting Quality Review.

### 2.1: Review Scope
Review all Stage 1 changes via `git diff` or commits tracked in progress.md.

### 2.2: Launch 3 Review Agents

1. **Simplicity/DRY** - clean, maintainable, no duplication?
2. **Correctness** - logic errors, edge cases, side effect, security?
3. **Conventions** - follows patterns, consistent?

### 2.3: Present Findings

Categorize: Critical (must fix), High (recommend), Medium/Low (optional)

**Use `AskUserQuestion` tool** to get user decision:
```
Question: "What issues should be fixed?"
Options:
- "Fix all issues (Recommended)" - Address everything found
- "Fix critical and high only" - Skip medium/low priority
- "Fix critical only" - Minimum required fixes
- "Skip fixes" - Proceed without fixing
```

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
- **Git commit** `Stage Review: Quality review` after all fixes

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

### 3.3: Final Report

**Normal mode**:
```
Complete: {n} phases | {files} files changed | Quality review done
Next: /dev:test .plans/[folder]
```

**YOLO mode**:
```
YOLO Complete:
- Plan: .plans/{folder}
- Phases: {n} completed
- Files: {created} created | {modified} modified
- Quality: {issues fixed} issues fixed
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
| Stop/ask "Proceed?" between phases | Continue automatically to the next phase |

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
