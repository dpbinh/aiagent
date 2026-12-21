---
name: feature-dev
description: Guided feature development with codebase understanding and architecture focus
---

# Feature Development

Systematic workflow for implementing a feature: understand the codebase deeply, clarify all underspecified details, design architecture trade-offs, implement with approval, and review quality.

**Feature Request**: $ARGUMENTS

---

## Core Principles

- **Ask clarifying questions early**: surface ambiguities, edge cases, and underspecified behaviors after exploring the codebase and before designing architecture.
- **Read files identified by subagents**: always read key files directly before designing or editing.
- **Track progress**: maintain a live checklist with `update_steps`.
- **Subagent dispatch**: use `invoke_subagent` following `GEMINI.md` `# Subagent & Swarm Model Defaults`:
  - Exploration & code review → `TypeName: "research"`, `Model: "Gemini Helium (Medium)"`
  - Architecture & type/system design → `TypeName: "research"`, `Model: "Gemini Neon (Medium)"`
  - Print one line before each launch: `🤖 <Role> → <Model>`.
  - Wait reactively for subagent messages (do not poll).

---

## Phase 1: Discovery

**Goal**: Understand what needs to be built.

1. Initialize checklist via `update_steps` for all 7 phases.
2. If the request is unclear, ask the user what problem is being solved, expected behavior, and constraints.
3. Summarize understanding and confirm with the user.

---

## Phase 2: Codebase Exploration

**Goal**: Understand relevant existing code and patterns at high and low levels.

1. Launch 2–3 parallel subagents via `invoke_subagent` (`TypeName: "research"`, `Model: "Gemini Helium (Medium)"`) with distinct roles:
   - `Similar Feature Explorer`: trace similar features and their end-to-end flow.
   - `Architecture Explorer`: map abstractions, module boundaries, and control flow for the target area.
   - `Patterns & Testing Explorer`: identify conventions, UI/API patterns, extension points, and test setup.
   - Ask each subagent to return 5–10 key files to read and a concise summary.
2. After subagents complete, read the identified key files directly to build deep context.
3. Present a concise summary of findings and patterns discovered.

---

## Phase 3: Clarifying Questions

**Goal**: Fill gaps and resolve all ambiguities before designing. **Do not skip.**

1. Review exploration findings against the original request to identify underspecified edge cases, error handling, integration points, scope boundaries, compatibility, and performance expectations.
2. Present questions clearly (use `ask_question` for multiple-choice decisions with a `(Recommended)` option; use a concise numbered list for open-ended questions).
3. Wait for user answers before proceeding to Phase 4. If the user says "whatever you think is best", state your recommendation and get explicit confirmation.

---

## Phase 4: Architecture Design

**Goal**: Compare concrete implementation approaches and pick one.

1. Launch 2–3 parallel subagents via `invoke_subagent` (`TypeName: "research"`, `Model: "Gemini Neon (Medium)"`) with distinct roles:
   - `Minimal Architect`: smallest change, maximum reuse.
   - `Clean Architect`: long-term maintainability and clean abstractions.
   - `Pragmatic Architect`: balanced speed and quality.
2. Review all proposals and form a clear recommendation based on scope, risk, and codebase fit.
3. Present a brief summary, pros/cons comparison table, concrete file differences, and your recommendation.
4. Use `ask_question` to confirm which approach the user prefers.

---

## Phase 5: Implementation

**Goal**: Build the feature cleanly and verify it works. **Do not start without explicit user approval.**

1. Read all target files before editing.
2. Implement following the chosen architecture and codebase conventions strictly (minimal, scoped changes; no `// TODO` workarounds).
3. Run relevant tests and checks to verify behavior before moving to Phase 6.

---

## Phase 6: Quality Review

**Goal**: Verify simplicity, correctness, and adherence to conventions.

1. Launch 3 parallel subagents via `invoke_subagent` (`TypeName: "research"`, `Model: "Gemini Helium (Medium)"`) with distinct roles:
   - `Simplicity Reviewer`: simplicity, DRY, readability.
   - `Correctness Reviewer`: bugs, edge cases, security, functional correctness.
   - `Conventions Reviewer`: project conventions, abstractions, test coverage.
2. Consolidate findings (including any lint/Sonar issues) into a **structured table** ordered by severity.
3. Per `GEMINI.md` `# Gotchas`, **do not apply fixes without user confirmation**: present the table and use `ask_question` to ask which findings to fix now, defer, or skip.
4. Apply approved fixes and re-run tests to verify.

---

## Phase 7: Summary

1. Mark all steps done via `update_steps`.
2. Summarize what was built, key decisions made, files modified, verification results, and suggested next steps.
