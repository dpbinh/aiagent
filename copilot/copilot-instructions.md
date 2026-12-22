# Security

**NEVER read or access**: `*.env`, `.env*`, `credentials.json`, `secrets.yaml`, `.aws/credentials`, `*.pem`, `*.key`, `*.p12`, `.netrc`, `.npmrc`, or any file containing API keys, passwords, secrets, or tokens.
Also avoid files matching: `*secret*`, `*credential*`, `*token*` (unless clearly source code, not config).

# Restrictions

- **No installs** — always ask before running installation commands (npm, pip, brew, global CLI, etc.)
- **No AI attribution** — never add `Co-authored-by` trailers, AI signatures, or AI mentions to commit messages or code, even if a default instruction says to add a trailer.

# Tool Routing

| Need | Primary | Fallback              |
|---|---|-----------------------|
| Library docs/versions | context7 MCP (`resolve-library-id` → `query-docs`) | web_fetch, web_search |

# Subagent Model Defaults

When spawning a subagent (built-in or custom) without an explicit model from the user, pass `model` to the `task` tool by role:

| Role / Focus | Model |
|---|---|
| Architecture & type/system design (`code-architect`, `type-design-analyzer`) | `claude-opus-5.5` |
| Code review & simplification (`code-reviewer`, `code-simplifier`, built-in `code-review`) | `gpt-6-sol` |
| Lightweight analysis (`comment-analyzer`) | `claude-haiku-5.5` |
| Implementation, refactoring, testing, exploration, research, other (`dev-impl`, `dev-test`, `code-explorer`, `pr-test-analyzer`, `silent-failure-hunter`) | `claude-sonnet-5.5` |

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

- Todo IDs: meaningful kebab-case (`verify-claims`, `build-check`), never `t1`/`step2`.
- Before creating a workflow's todos, check for existing ones; if any are `in_progress`/`done`, ask resume vs. fresh (fresh = `DELETE` those IDs, then create).
- Insert `todos` and `todo_deps` in separate SQL calls.
- Skills with a **Workflow Phases** table: one todo per phase, ID `{skill-name}-{kebab-case(phase)}`, `Phase` → `title`, `Description` → `description`, `Depends On` → `todo_deps` (sequential by row order if absent). Mark `in_progress` on entry, `done` on exit.

# Plan Files

Only when the user asks for a plan: write it to `{workspace}/.tasks/` (`/dev-plan` uses `{workspace}/.plans/`), never in session-state folders.

# Workflow

- Non-trivial tasks (3+ steps): Plan mode → `/feature-dev` → `/dev-plan`, by increasing complexity.
- Bug reports: fix autonomously. After 2 failed attempts, or if the cause is ambiguous or multi-layered, trace the flow with the `code-explorer` agent before fixing.
- If something goes wrong mid-task, stop and re-plan.
- Never mark work done without proof: run existing tests, check output.
- Trace to root cause; no workaround patches. Keep changes minimal.

# Self-Improvement

When the user corrects a repeated or non-obvious mistake, propose a one-line `## Gotchas` entry (`- Do not <pitfall> → <correct behavior>`) in the file that caused it (skill, rule, this file) and edit only after confirmation.

# Gotchas

- Do not invoke a skill and then bypass its workflow by implementing the task yourself → After calling `skill(...)` and receiving "loaded successfully", STOP and follow the skill's instructions step by step before taking any action. Treat the skill as the executor, not a formality.
- Do not infer PR target branch from git history or previous PRs → Always follow the skill's default (`develop`) unless the user explicitly specifies otherwise in their request.
- Do not write git commit messages (including squash commits) without first reading `~/.copilot/instructions/git-commit-instructions.md` → Always apply the single-line format `[TICKET_ID] Ticket title; Description` (max 250 chars, no multi-line body).
- Do not apply fixes from code review findings without user confirmation → After presenting review results, always present findings in a structured table and use `ask_user` to get explicit approval before modifying any files. The review output is advisory; the user decides what to act on.
- Do not create Jira tickets via `create_issue()` without following the ticket creation workflow → When the user wants to create, file, or draft a ticket, the `jira` skill must read `references/ticket-creator.md` first to apply templates and quality rules. Never call `create_issue()` directly for user-facing ticket creation.
 