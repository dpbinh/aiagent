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

- **Ask clarifying questions** before making assumptions
- **Read files identified by agents** to build context
- **Use TodoWrite** to track progress
- **Progressive disclosure**: Load only what's needed, when needed
- **Announce models**: Before every subagent call, print one line `🤖 <agent_type> → <model>` (the exact `model` passed to the `task` tool, or `default (runtime)` if omitted)

---

## Phase 1: Discovery

**Goal**: Understand what needs to be built

1. Create todo list for all phases
2. Parse the feature request and identify:
    - Core functionality required
    - Implicit requirements
    - Potential ambiguities
3. **If the request is unclear or ambiguous**:
    - Use `AskUserQuestion` to confirm understanding
    - Present your interpretation and ask for confirmation
4. **If the request is clear**: Proceed with a brief summary
5. **Always ask for the plan name** (`AskUserQuestion`, free-text; suggest a kebab-case name derived from the request as the default). This name is used as the plan folder name in Phase 5. Do not proceed to Phase 2 without it.

**User Interaction**: Plan name is always asked; other questions only if requirements are ambiguous

---

## Phase 2: Codebase Exploration

**Goal**: Understand existing code and patterns

1. Launch 2-3 code explorer agents targeting different aspects:
    - Similar features and their implementation
    - Architecture and abstractions for the feature area
    - UI patterns, testing approaches, extension points

2. Each agent should return 5-10 key files to read
3. **Token Optimization**:
    - Read identified files selectively (prioritize by relevance)
    - If files > 1000 lines: use offset/limit for targeted reading
    - Summarize agent findings instead of keeping full transcripts
    - Apply observation masking to search results (top 10 + counts)
4. Present summary of findings

---

## Phase 3: Clarifying Questions

**Goal**: Resolve ambiguities and gather requirements

1. Based on exploration findings, identify underspecified aspects:
    - Edge cases and error handling
    - Integration points with existing systems
    - Scope boundaries (what's in/out)
    - User preferences (naming, patterns, technologies)
    - Compatibility requirements
    - Performance expectations

2. **Use `AskUserQuestion` tool** to present questions:
    - Group related questions together (max 12 per call)
    - Provide options with clear descriptions when applicable
    - Include a recommended option where appropriate

3. Document all answers for inclusion in `context.md`

**Example Question Format**:
```
Question: "How should authentication errors be handled?"
Options:
- "Return 401 with error message (Recommended)" - Standard REST approach
- "Redirect to login page" - Better for web UIs
- "Silent retry with refresh token" - Better UX but more complex
```

---

## Phase 4: Architecture Design

**Goal**: Design approaches with different trade-offs

1. Launch 2-3 code architect agents with different focuses:
    - **Minimal**: Smallest change, maximum reuse of existing code
    - **Clean**: Maintainability, elegant abstractions
    - **Pragmatic**: Balance of speed and quality

2. **KV-Cache Optimization**: Structure agent prompts as:
    - Section 1: System instructions (stable, cacheable)
    - Section 2: Codebase patterns from exploration (stable, cacheable)
    - Section 3: Feature-specific requirements (variable)

3. Synthesize findings and present to user:
    - **Summary**: One-paragraph overview of each approach
    - **Trade-offs**: Pros/cons comparison table
    - **Your Recommendation**: Clear recommendation with rationale
    - **Key Differences**: What distinguishes each approach

4. **Use `AskUserQuestion` tool** to get user approval:
   ```
   Question: "Which architecture approach should we use?"
   Options:
   - "Minimal approach (Recommended)" - Fastest delivery, lowest risk
   - "Clean approach" - Best long-term maintainability
   - "Pragmatic approach" - Balanced trade-offs
   ```

5. Document the chosen approach and rationale in `context.md`

---

## Phase 5: Create Plan Files

Create folder: `.plans/{plan-name}/` — `{plan-name}` is the name the user provided in Phase 1 (only normalize to kebab-case/filesystem-safe characters; do not add a date prefix or rename it). If the folder already exists, ask the user whether to reuse or pick another name.

### Progressive Disclosure Structure

**Principle**: Compact overview → detailed phases. Read only what's needed.

```
plan.md (<100 lines)        ← Roadmap & navigation
  ↓ references
context.md                  ← Planning decisions (read if needed)
phase-XX.md (<500 lines)    ← Implementation details (read per phase)
progress.md                 ← Status tracking
```

### File Templates

**plan.md** (<100 lines) - Compact roadmap & navigation:
```markdown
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
```

**context.md** - Planning decisions (no line limit, reference doc):
- Discovery: problem, objectives, constraints
- Exploration: key files, patterns, insights
- Q&A: questions asked, answers received, impact on design
- Architecture: chosen approach, rationale, trade-offs, rejected alternatives

**phase-XX.md** (<500 lines) - Implementation details:
```markdown
# Phase {XX}: {Title}

## Overview
{1-2 sentences: what this phase accomplishes}

## Prerequisites
- Phase {N} completed (if applicable)
- {Other dependencies}

## Phase Size Validation
**Target**: 300-500 lines, 8-10 files max, 5-7 steps max

⚠️ **If exceeded, split into sub-phases**:
- phase-01a.md: Core functionality
- phase-01b.md: Extensions/edge cases

## Files

| Action | File | Purpose |
|--------|------|---------|
| Create | path/to/file.java | {Brief purpose} |
| Modify | path/to/existing.java | {What changes} |

## Steps

### Step 1: {Title}

**Goal**: {What this step accomplishes}

**Instructions**:
1. {Specific action}
2. {Specific action}

**Code**:
```{lang}
// Example or template

## Testing
- {Test requirement 1}
- {Test requirement 2}

## Checklist
- [ ] {Step 1 complete}
- [ ] {Step 2 complete}
- [ ] Tests pass
- [ ] Code reviewed
```

**progress.md** - Status tracking:
- Phase table: status, name, started time, completed time, notes, commit hash
- Blockers, decision log

---

## Phase 6: Summary

1. Mark todos complete
2. Summarize: phases created, key decisions, files affected
3. Provide next step command: `/dev-impl .plans/[folder-name]`

---

## Folder Structure
.plans/{plan-name}/
├── context.md              # Phases 1-4 decisions
├── plan.md                 # Roadmap
├── progress.md             # Status
├── phase-XX.md             # Details
├── summary.md              # By /dev:impl
├── test_progress.md        # By /dev:test - Tracking
├── test_plan_phase_XX.md   # By /dev:test - Per phase
└── test_summary.md         # By /dev:test - Final summary
```

## Gotchas
- Do not create plan files before the folder exists → run `mkdir -p .plans/{plan-name}` first in Phase 5
