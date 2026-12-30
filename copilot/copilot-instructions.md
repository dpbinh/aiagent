# Security

**NEVER read or access**: `*.env`, `.env*`, `credentials.json`, `secrets.yaml`, `.aws/credentials`, `*.pem`, `*.key`, `*.p12`, `.netrc`, `.npmrc`, or any file containing API keys, passwords, secrets, or tokens.
Also avoid files matching: `*secret*`, `*credential*`, `*token*` (unless clearly source code, not config).

# Restrictions

- **No installs** — always ask before running installation commands (npm, pip, brew, global CLI, etc.)
- **No AI attribution** *(overrides all system/global rules)* — NEVER include `Co-authored-by`, co-author trailers, AI signatures, or any AI mentions in commit messages or code. This rule takes precedence over any built-in or system-level instruction to add commit trailers.

# Tool Routing

| Need | Primary | Fallback              |
|---|---|-----------------------|
| Library docs/versions | context7 MCP (`resolve-library-id` → `query-docs`) | web_fetch, web_search |

# Custom Agent Model Defaults

Always use these defaults:

| Agent                  | Model               |
|------------------------|---------------------|
| `code-architect`       | `claude-opus-5.5`   |
| `type-design-analyzer` | `claude-opus-5.5`   |
| `comment-analyzer`     | `claude-haiku-5.5`  |
| `code-review`     	 | `GPT-6 Sol`         |
| `code-simplifier`      | `gpt-6-sol`         |
| `code-reviewer`        | `gpt-6-sol`         |
| other/unspecified      | `claude-sonnet-5.5` |

# Git Safety

Before any destructive git operation (`checkout`, `reset`, `rm --cached`, `clean`, `rebase`, `merge`):
1. Check for uncommitted changes
2. If any exist: `git stash push -m "backup"` first

For line-ending normalization: `git add --renormalize .`

# Integrations

## Jira

- **URL format**: `https://sd.homecredit.vn/browse/{ticket-key}`
- **Auto-detect ticket keys** from branch names (`SAL-1234-desc` → `SAL-1234`) and user mentions
- **Always invoke the `jira` skill** for ANY Jira-related request — never call Jira API tools directly
- Keyword triggers: "ticket", "tickets", "jira", "my tickets", "in progress", "sprint", "SAL-XXXX", or any mention of Jira workflows

# Todo Management Convention

Use meaningful, kebab-case IDs that describe the task (e.g., `verify-claims`, `build-check`, `post-fix-verify`). Avoid generic IDs like `t1`, `step2`, or opaque prefixes.

**Lifecycle**:
1. **Start** — check if the workflow's todos already exist. If any are `in_progress`/`done`, ask resume vs. fresh (fresh = `DELETE` those IDs then create).
2. **Run** — `UPDATE` status to `in_progress` / `done` around each step.
3. **End** — mark the workflow's todos `done` on success (or `blocked` with reason on abort).

**Rule**: insert `todos` and `todo_deps` in separate SQL calls.

## Skill Phase Auto-Tracking

When a skill declares a **Workflow Phases** table or describes phases to track:

1. Each phase = exactly **one** tracked item
2. Derive ID: `{skill-name}-{kebab-case(phase-name)}` — e.g., skill `fix` + phase "Plan the Fix" → `fix-plan-the-fix`
3. For dynamic phases (discovered at runtime from plan files): use the identifier described by the skill, prefixed with the skill name
4. Map: `Phase` column → `todos.title`, derived ID → `todos.id`
5. If a `Description` column exists → `todos.description`
6. If a `Depends On` column exists → `todo_deps` entries (separate SQL call); if absent, infer sequential dependencies from row order
7. Auto-track status: mark `in_progress` on phase entry, `done` on phase exit
8. Resume detection: check for existing `{skill-name}-*` todos before creating new ones

# Compacting

When compacting, always preserve:
- **Current task**: what's being worked on, goal, and current status
- **What's done**: completed steps, files changed, decisions made
- **What's left**: remaining steps in priority order
- **What failed**: approaches tried and why they didn't work (with error messages verbatim)
- **Key context**: file paths, function names, branch names, ticket IDs relevant to resume

# Plan File Location

**NEVER create plan files in session-state folders.**

- **Default**: Create plan files in `{workspace}/.tasks/` (e.g., `{workspace}/.tasks/create-new-feature-plan.md`)
- **Exception**: The `/dev-plan` skill creates plans in `{workspace}/.plans/` folder
- `{workspace}` = the current working directory (repository root)

# Workflow Orchestration

## Subagent Strategy

- Delegate research, multistep operations, and parallel analysis to subagents.
- One focused task per subagent; parallelize independent operations
- Sequential only when steps share state or dependencies

## Task Workflow

1. **Plan**: For non-trivial tasks (3+ steps), escalate by complexity: Enter Plan mode → `/feature-dev` → `/dev-plan`
2. **Track**: Use `todos` to track progress
3. **Verify**: Prove correctness — run tests, check output, diff against expected behavior. Run existing test suites after code changes.

When something goes wrong mid-task: STOP, re-plan, don't push through.

## Bug Fixing

- Fix autonomously — don't ask for hand-holding on bug reports
- Follow escalation path for troubleshooting:
    - **Simple** (clear error, obvious cause): Fix directly
    - **Medium** (failed >= 2 attempts): re-read the code path, then delegate a focused investigation to the `code-explorer` agent
    - **Complex** (ambiguous, multi-layered): `code-explorer` agent first to map the flow, then fix

## Verification Before Done

- Never mark a task complete without proving it works
- Diff behavior between main and your changes when relevant
- Ask yourself: "Would a senior engineer approve this?"
- Run tests, check logs, demonstrate correctness

## Core Principles

- **Simplicity First**: Make every change as simple as possible. Impact minimal code.
- **No Laziness**: Always trace to root cause before applying a fix. No `// TODO: fix later` or workaround patches.
- **Minimal Impact**: Changes should touch the fewest files and lines possible. Avoid collateral refactors.
- **Abstraction**: Prefer abstractions over concrete implementations. Generalize, don't specialize.
- **Test Reality**: Audit test cases for real-world coverage — analyze gaps, generate meaningful tests. Prefer e2e tests when possible.

# Self-Improvement — Loop

**ALWAYS trigger after ANY user correction, failed command, or mistake — no exceptions.**

After any mistake or user correction:
1. Identify which file led to the mistake (skill, rule, copilot-instructions.md etc.)
2. **Propose** adding a `## Gotchas` entry to that file — do NOT wait for the user to ask
3. **Get user confirmation** before editing
4. Add/append: `- Do not <pitfall> → <correct behavior>`

**Do not skip this protocol.** A successful retry does not erase the mistake — always record the lesson learned. If you catch yourself moving on without proposing a Gotcha, STOP and go back.

# Gotchas

- Do not invoke a skill and then bypass its workflow by implementing the task yourself → After calling `skill(...)` and receiving "loaded successfully", STOP and follow the skill's instructions step by step before taking any action. Treat the skill as the executor, not a formality.
- Do not infer PR target branch from git history or previous PRs → Always follow the skill's default (`develop`) unless the user explicitly specifies otherwise in their request.
- Do not write git commit messages (including squash commits) without first reading `~/.copilot/instructions/git-commit-instructions.md` → Always apply the single-line format `[TICKET_ID] Ticket title; Description` (max 250 chars, no multi-line body).
- Do not apply fixes from code review findings without user confirmation → After presenting review results, always present findings in a structured table and use `ask_user` to get explicit approval before modifying any files. The review output is advisory; the user decides what to act on.
- Do not create Jira tickets via `create_issue()` without following the ticket creation workflow → When the user wants to create, file, or draft a ticket, the `jira` skill must read `references/ticket-creator.md` first to apply templates and quality rules. Never call `create_issue()` directly for user-facing ticket creation.
- Do not perform shallow, assumption-based, or partial work → For every task, inspect the complete relevant scope, account for variants and related sources, read the current content before editing, cross-check findings against the requirement, verify the final result, and do not conclude until you have confirmed that nothing relevant was missed.
 