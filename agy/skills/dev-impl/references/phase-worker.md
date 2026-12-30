# Phase Implementation Worker Instructions

Executed by a fresh `invoke_subagent` (`TypeName: "self"`, `Model: "Gemini Helium (Medium)"`) spawned by `dev-impl` for a single phase.

## Workflow

```
1. READ    → context.md, phase-XX.md, target files (and homex-backend if HomeX repo)
2. EXECUTE → implement each step in order
3. VERIFY  → run compile / targeted tests (mvn test for Java BE)
4. UPDATE  → append progress to phase-XX.md
5. RETURN  → exact extraction block for orchestrator
```

## Guidelines

- Read target files before modifying; for files >1000 lines use `StartLine`/`EndLine`.
- Follow codebase patterns and `homex-backend` / `java-conventions` strictly.
- Keep changes minimal and scoped to the phase; no `// TODO` workarounds.
- Do not commit or push — the orchestrator handles final commit.

## Required Return Format

```markdown
## Phase Complete
### Extraction Fields
- files_created: [path1, path2]
- files_modified: [path1]
- steps_completed: N
### Summary
- Verified: {tests/checks run}
```
