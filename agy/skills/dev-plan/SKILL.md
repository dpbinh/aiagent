---
name: dev-plan
description: Create a phased implementation plan with progressive disclosure
argument-hint: "<feature description>"
---

# Feature Planning

Systematic approach: understand codebase → clarify requirements → design architecture → create implementation plan.

**Feature Request**: $ARGUMENTS

---

## Core Principles

- **Ask clarifying questions** before making assumptions.
- **Read files identified by subagents** to build direct context.
- **Track progress** with `update_steps`.
- **Progressive disclosure**: load only what is needed, when needed.
- **Subagent dispatch**: use `invoke_subagent` with `TypeName: "research"` and follow `GEMINI.md` model defaults (`Gemini Helium (Medium)` for exploration, `Gemini Neon (Medium)` for architecture design). Before launching, print one line per subagent: `🤖 <Role> → <Model>`.

---

## Phase 1: Discovery

**Goal**: Understand what needs to be built.

1. Initialize checklist via `update_steps` for all phases.
2. Parse the feature request and identify core functionality, implicit requirements, and potential ambiguities.
3. **If the request is unclear or ambiguous**: present your interpretation and confirm with the user (`ask_question` or plain text).
4. **If the request is clear**: proceed with a brief summary.
5. **Always ask for the plan name** (suggest a kebab-case name derived from the request as the default). This name is used as the folder name in Phase 5. Do not proceed to Phase 2 without it.

**User Interaction**: Plan name is always asked; other questions only if requirements are ambiguous.

---

## Phase 2: Codebase Exploration

**Goal**: Understand existing code and patterns.

1. Launch 2–3 parallel subagents via `invoke_subagent` (`TypeName: "research"`, `Model: "Gemini Helium (Medium)"`) with distinct roles targeting different aspects:
   - `Similar Feature Explorer`: similar features and their implementation
   - `Architecture Explorer`: architecture and abstractions for the feature area
   - `Patterns & Testing Explorer`: UI/API patterns, testing approaches, extension points
2. Ask each subagent to return 5–10 key files to read and a concise summary.
3. **Token optimization**:
   - Read identified files selectively (prioritize by relevance).
   - For files >1000 lines, use `StartLine`/`EndLine` in `read_file`.
   - Keep summaries concise instead of repeating raw search outputs.
4. Present a concise summary of findings.

---

## Phase 3: Clarifying Questions

**Goal**: Resolve ambiguities and gather requirements.

1. Based on exploration findings, identify underspecified aspects:
   - Edge cases and error handling
   - Integration points with existing systems
   - Scope boundaries (what's in/out)
   - Naming, patterns, compatibility, and performance expectations
2. Use `ask_question` to present structured multiple-choice questions (put the recommended option first with `(Recommended)`). For open-ended questions, ask clearly in plain text.
3. Document all answers for inclusion in `context.md`.

---

## Phase 4: Architecture Design

**Goal**: Design approaches with clear trade-offs.

1. Launch 2–3 parallel subagents via `invoke_subagent` (`TypeName: "research"`, `Model: "Gemini Neon (Medium)"`) with distinct roles:
   - `Minimal Architect`: smallest change, maximum reuse of existing code
   - `Clean Architect`: maintainability, clean abstractions
   - `Pragmatic Architect`: balance of speed and quality
2. Pass stable context first (codebase patterns + key files from Phase 2), followed by feature requirements and Phase 3 answers.
3. Synthesize findings and present to the user:
   - **Summary**: one-paragraph overview of each approach
   - **Trade-offs**: pros/cons comparison table
   - **Recommendation**: clear recommendation with rationale
   - **Key differences**: concrete files/components that differ
4. Use `ask_question` to get user approval on the chosen approach.
5. Document the chosen approach and rationale in `context.md`.

---

## Phase 5: Create Plan Files

Create plan files in `.plans/{plan-name}/` (aligned with `GEMINI.md` `# Plan File Location`). Normalize `{plan-name}` to kebab-case/filesystem-safe characters without adding a date prefix. If `.plans/{plan-name}/` already exists, ask the user whether to reuse or pick another name.

### Progressive Disclosure Structure

```text
.plans/{plan-name}/
├── plan.md                 # (<100 lines) Compact roadmap & navigation
├── context.md              # Phases 1-4 decisions, Q&A, architecture
├── progress.md             # Phase status tracking & blockers
├── phase-XX.md             # (<500 lines) Implementation details per phase
├── summary.md              # Created by /dev-impl
├── test_progress.md        # Created by /dev-test
├── test_plan_phase_XX.md   # Created by /dev-test
└── test_summary.md         # Created by /dev-test
```

### File Templates

#### `plan.md` (<100 lines)

````markdown
# {Feature Name}

## Overview
{2-3 sentences: what, why, high-level approach}

## Objectives
- [ ] {Objective 1}
- [ ] {Objective 2}

## Tech Stack
- {Key technologies/frameworks}

## Phases

| # | Name | Files | Depends | Est |
|---|------|-------|---------|-----|
| 01 | {Phase title} | {n} files | - | S/M/L |
| 02 | {Phase title} | {n} files | 01 | S/M/L |

> Details: `phase-XX.md` | Decisions: `context.md`

## Success Criteria
- [ ] {Criterion 1}
- [ ] {Criterion 2}

## Risks
| Risk | Impact | Mitigation |
|------|--------|------------|
| {Risk} | H/M/L | {Strategy} |

## References
- `context.md` - Architecture decisions, Q&A, exploration findings
- `phase-01.md` to `phase-XX.md` - Detailed implementation steps
- `progress.md` - Current status and blockers
````

#### `context.md`
- Discovery: problem, objectives, constraints
- Exploration: key files, patterns, insights
- Q&A: questions asked, answers received, impact on design
- Architecture: chosen approach, rationale, trade-offs, rejected alternatives

#### `phase-XX.md` (<500 lines)
Target 300–500 lines, 8–10 files max, 5–7 steps max. If exceeded, split into `phase-01a.md`, `phase-01b.md`.

````markdown
# Phase {XX}: {Title}

## Overview
{1-2 sentences: what this phase accomplishes}

## Prerequisites
- Phase {N} completed (if applicable)

## Files

| Action | File | Purpose |
|--------|------|---------|
| Create | path/to/file | {Brief purpose} |
| Modify | path/to/existing | {What changes} |

## Steps

### Step 1: {Title}
**Goal**: {What this step accomplishes}
**Instructions**:
1. {Specific action}
2. {Specific action}

## Testing
- {Test requirement 1}
- {Test requirement 2}

## Checklist
- [ ] Step 1 complete
- [ ] Tests pass
- [ ] Code reviewed
````

#### `progress.md`
- Phase table: status (`Pending` / `In Progress` / `Completed` / `Blocked`), name, started time, completed time, notes, commit hash.
- Blockers and decision log.

---

## Phase 6: Summary

1. Mark all steps done via `update_steps`.
2. Summarize phases created, key decisions, and files affected.
3. Provide next step command: `/dev-impl .plans/{plan-name}`.
