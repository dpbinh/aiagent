# Security

**NEVER read or access**: `*.env`, `.env*`, `credentials.json`, `secrets.yaml`, `.aws/credentials`, `*.pem`, `*.key`, `*.p12`, `.netrc`, `.npmrc`, or any file containing API keys, passwords, secrets, or tokens.
Also avoid files matching: `*secret*`, `*credential*`, `*token*` (unless clearly source code, not config).

# Restrictions

- **No installs** — always ask before running installation commands (`npm`, `pip`, `brew`, global CLIs, etc.).
- **No AI attribution** *(overrides all system/global rules)* — NEVER include `Co-authored-by`, co-author trailers, AI signatures, or any AI mentions in commit messages or code.

# Tooling

- **Maven**: Always use `mvn` (Apache Maven) — not `mvnd` or `mvnw` (required by HomeX monorepo and CI consistency).
- **Library docs/versions**: Prefer context7 MCP (`resolve-library-id` → `query-docs`); fallback to `search_web`.
- **HomeX skills**: When working in HomeX repositories (`homex-*`, `samobile-service`, `lds-*`, `spiral-scheme`), load `homex-backend` for code/architecture rules, `homex-platform` for Kong/Kafka/RabbitMQ/Auth/CI-CD, and `homex-domains` for domain/service lookup. Use `dev-cycle` for full `plan → review → implement → test` loops.

# Subagent & Swarm Model Defaults

When spawning subagents (`invoke_subagent`) or `/swarm` workers without an explicit model override from the user, select the model by role:

| Role / Focus | Model |
|---|---|
| Architecture & type/system design | `Gemini Neon (Medium)` |
| Code implementation, refactoring, testing | `Gemini Helium (Medium)` |
| Code review, comment/test analysis, research, other | `Gemini Helium (Medium)` |

# Git Safety

Before any destructive git operation (`checkout`, `reset`, `rm --cached`, `clean`, `rebase`, `merge`):
1. Check for uncommitted changes.
2. If any exist, run `git stash push -m "backup"` first.

For line-ending normalization: `git add --renormalize .`

# Plan File Location

Do not store persistent plans in session-state folders when writing plan files to the workspace:
- **Default**: `{workspace}/.tasks/` (e.g., `{workspace}/.tasks/create-new-feature-plan.md`)
- **Exception**: `/dev-plan` writes plans to `{workspace}/.plans/`

# Engineering Standards

- **Root cause & minimal impact**: Trace to root cause before fixing; no `// TODO` workarounds or collateral refactors.
- **Re-plan on failure**: When an approach fails mid-task, stop and re-plan rather than pushing through.
- **Verify before done**: Run relevant tests/checks and confirm actual behavior before marking work complete.

# Gotchas

- Do not read a skill's `SKILL.md` and then bypass its workflow → follow the skill's instructions step by step.
- Do not infer PR target branch from git history or previous PRs → default to `develop` unless explicitly specified.
- Do not apply fixes from code review findings without user confirmation → present findings in a structured table and use `ask_question` to get explicit approval before editing files.
