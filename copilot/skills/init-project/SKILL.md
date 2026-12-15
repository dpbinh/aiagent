---
name: init-project
description: Analyze codebase and generate project documentation (.github/copilot-instructions.md + docs/) for future Copilot sessions. Use this whenever the user wants to initialize, document, or set up a project for Copilot — including "set up docs", "initialize .github/copilot-instructions.md", "document this codebase", "onboard this repo", "create project docs", or any request to generate project-level documentation for agent use, even if they don't say "init-project".
---

# Initialize Project Documentation

## Modes

Parse the user's request to determine the mode:

| Request pattern | Mode | Action |
|---|---|---|
| No argument or generic text | **Full Init** | Two-phase: .github/copilot-instructions.md + `docs/` tree |
| Mentions adding/documenting a feature (e.g., "add doc for login", "document the auth feature") | **Add Feature** | Create or update a feature folder under `docs/{feature}/` |
| Mentions updating + a path or doc name (e.g., "update docs/login", "refresh architecture doc") | **Update Doc** | Refresh existing doc(s) to match current codebase |

**Priority when ambiguous:** If a specific path or existing doc is named -> Update Doc. If a feature name is mentioned but no existing path -> Add Feature. Otherwise -> Full Init.

### Full Init Mode

Read `references/full-init.md` and follow its instructions.

**Summary:** Phase 1 scans for "traps" (conventions, patterns, CI rules an agent would get wrong) and writes a lean .github/copilot-instructions.md. Phase 2 inventories the codebase, clusters findings into cross-cutting docs and feature folders, and writes `docs/`.

### Add/Update Feature Doc Mode

Read `references/add-feature.md` and follow its instructions.

**Summary:** Deep-scans a specific business feature, decides whether it warrants a feature folder or flat file, writes the docs, and wires up cross-references and .github/copilot-instructions.md.

**Prerequisite:** `docs/` and .github/copilot-instructions.md must already exist. If not, suggest running full init first.

### Update Existing Doc Mode

Read `references/update-doc.md` and follow its instructions.

**Summary:** Re-scans the code areas covered by existing doc(s), compares against current content, merges changes, and handles structural evolution (e.g., flat file that has outgrown its format).

---

## Key Constraints

These rules apply across all modes. Violating them produces broken or bloated docs.

- **60-300 lines per doc file** — sized for one RAG chunk. Over 300 lines -> split the file
- **Code is truth**: when docs contradict code, use the actual value silently — no warnings, no "the code says X but the doc says Y" corrections
- **No fabrication**: every claim must trace to an actual file in the codebase
- **Merge, never overwrite**: if a file already exists, read it first, then merge — preserve correct content, override outdated info, add missing sections. See Merge Strategy in `references/templates.md`
- **Cross-references are bidirectional**: if doc A references doc B, doc B must reference doc A back
- **Feature folders need >= 2 files** (`00-overview.md` + at least one topic file). A single-file feature should be a flat numbered doc instead — the folder adds navigation overhead without benefit
- **Feature folder files use `NN-` prefixes** (e.g., `00-overview.md`, `01-api-endpoints.md`) — consistent ordering across both cross-cutting docs and feature folders. `00-overview.md` is always the entry point; number topic files sequentially starting from `01`
- **Feature folder names**: kebab-case matching the business domain (e.g., `login`, `standard-product`)
- **Keep feature folders flat** — one level only, no nested subfolders
- **Parallel subagents**: launch subagents in parallel for scanning/research. If subagents are unavailable, run scans sequentially in the order listed in each mode file
- **Subagent scope cap**: each subagent should sample representative files, not exhaustively scan every file. For categories with 50+ matching files, scan 15-20 representative samples and note "N additional files exist in this area"

### What to Avoid

| Anti-pattern | Why it's bad |
|---|---|
| One mega-doc | Cannot chunk, cannot navigate |
| Organized by file type (`models.md`, `controllers.md`) | Features span types — forces jumping between docs |
| Prose-heavy configs | Values buried in paragraphs instead of tables |
| No cross-references | Each doc becomes an island |
| Deeply nested feature subfolders | Adds complexity without improving discoverability |
| Subagent scan fails or returns no results | Log the failure, skip that category, continue with remaining scan results. Inform user which areas couldn't be scanned |

---

## Post-Write Verification

After writing all files in any mode, verify before finishing:

1. .github/copilot-instructions.md does not exceed 300 lines — run `wc -l` to confirm
2. Every cross-reference link resolves to an existing file
3. .github/copilot-instructions.md `## Documentation` lists all docs in `docs/`
4. Each feature `00-overview.md` lists all sibling files in its folder
5. No doc file exceeds 300 lines — run `wc -l` on generated docs to confirm

---

## Shared Resources

`references/templates.md` contains:
- Merge Strategy (how to update existing files without losing content)
- Feature topic files decision table (which files to create and when)
- Cross-cutting doc catalog (standard numbered docs)
- Doc skeletons (cross-cutting, feature overview, feature topic, .github/copilot-instructions.md)
- Scaling guide (project size -> documentation depth, including monorepo handling)
