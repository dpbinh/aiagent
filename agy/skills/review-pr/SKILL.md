---
name: review-pr
description: Comprehensive PR review using specialized agents
---

# Comprehensive PR Review

Run a pull request review using multiple specialized agents, each focusing on a different quality aspect.

Parse `$ARGUMENTS` for optional aspect filters and mode:
- Aspects: `comments`, `tests`, `errors`, `types`, `code`, `simplify`, `all` (default)
- Mode: `parallel` (launch all at once) or sequential (default)

## Workflow

### 1. Identify Changed Files

Use the `bash` tool:

```bash
git --no-pager diff --name-only origin/$(git --no-pager rev-parse --abbrev-ref --symbolic-full-name @{u} 2>/dev/null | sed 's|origin/||' || echo main)...HEAD
```

If a PR exists for the current branch, use the `github-mcp-server-pull_request_read` tool (`method: "get_files"`) to get the file list and PR number.

### 2. Select Agents by Changed Files

Map aspects → agents. If user specified aspects, only include those. Otherwise select by file patterns:

| Condition | Aspect | Agent (`agent_type` in `task` tool) |
|-----------|--------|-------------------------------------|
| Always | `code` | `code-reviewer` |
| Test files (`*Test.java`, `*.test.*`, `*Spec.*`) | `tests` | `pr-test-analyzer` |
| Doc/comment changes (`.md`, javadoc, JSDoc) | `comments` | `comment-analyzer` |
| Diff contains catch/try-catch blocks | `errors` | `silent-failure-hunter` |
| Class/interface/enum added or modified | `types` | `type-design-analyzer` |
| After all above complete | `simplify` | `code-simplifier` |

### 3. Gather Diff

```bash
git --no-pager diff origin/{target-branch}...HEAD
```

If the diff exceeds ~80,000 characters, split per file and send each agent only its relevant subset.

### 4. Launch Review Agents

Use the **`task`** tool to launch each selected agent (except `code-simplifier`).

- **Parallel mode** (`parallel` in args): use `mode: "background"` for all agents simultaneously, then collect results with **`read_agent`**.
- **Sequential mode** (default): use `mode: "sync"` one at a time.

**Prompt template per agent:**

```
Review the PR changes.

## Context
- Changed files: {file-list}

## Diff
{full-diff-or-relevant-subset}

## Instructions
{agent-specific-instruction — see below}

## Output
Write your full report to: .pr-review/{agent-name}-report.md

Return a structured summary:
- **Critical issues**: file:line, description, why it's critical
- **Important issues**: file:line, description, impact
- **Suggestions**: file:line, description, benefit
- **Strengths**: Notable positive patterns observed
```

### Agent-Specific Instructions

**code-reviewer:**
Review for adherence to project guidelines, coding standards, and best practices. Focus on bug detection (logic errors, null handling, race conditions, security), code quality (duplication, missing error handling, naming), and framework conventions. Rate each issue with confidence 0–100 (only report ≥50).

**pr-test-analyzer:**
Analyze test coverage quality. Focus on critical code paths lacking coverage, missing edge case and boundary tests, missing negative/error test cases, and test quality (behavior-based vs implementation-coupled). Rate each gap criticality 1–10.

**comment-analyzer:**
Review comments and documentation for accuracy and maintainability. Focus on comments contradicting code, outdated comments not updated with changes, missing documentation on public APIs or complex logic, and comment rot risks.

**silent-failure-hunter:**
Identify silent failures and inadequate error handling. Focus on empty catch blocks, errors logged but not propagated, fallback behavior masking real problems, and swallowed exceptions hiding root causes.

**type-design-analyzer:**
Analyze type design quality. Focus on encapsulation (are invariants protected?), immutability (fields final where appropriate?), API surface (minimal and clear?), and type safety (primitive obsession?). Rate each type on encapsulation, invariant expression, usefulness 1–10.

**code-simplifier:**
Review for simplification opportunities preserving all functionality. Focus on overly complex logic, redundant code, better abstraction opportunities, and consistency with existing patterns. Do NOT suggest changes conflicting with other reviewers' findings.

### 5. Run Code Simplifier (Sequential)

After all other agents complete, launch `code-simplifier` via the `task` tool with `mode: "sync"`, including the combined findings from prior agents.

### 6. Aggregate and Report

Collect all agent summaries. Deduplicate issues at the same file:line. Return:

```markdown
## PR Review Summary

### Critical Issues (X found)
- [agent-name]: Issue description [file:line]

### Important Issues (X found)
- [agent-name]: Issue description [file:line]

### Suggestions (X found)
- [agent-name]: Suggestion [file:line]

### Strengths
- Notable positive patterns

### Reports Generated
- .pr-review/{agent-name}-report.md
```
