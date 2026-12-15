# Update Existing Doc Mode

Refreshes existing documentation to match current codebase state. This mode is about accuracy — making sure what's documented still reflects reality.

**Trigger examples:**
- "update docs/login" -> re-scan and update all files in `docs/login/`
- "update docs/00-architecture-overview.md" -> refresh that specific file
- "update all" -> re-scan and update all docs (see [Bulk Update](#bulk-update) below)

All Key Constraints from the main skill instructions apply throughout. Read `references/templates.md` for the Merge Strategy and doc skeletons when you reach the writing step.

---

## Step 1: Identify Target and Read Current Content

Resolve the path to an existing doc file or feature folder. If the path doesn't exist, suggest either Add/Update Feature Doc Mode or check for typos.

- **Single file** -> read that file, note its sections, File Reference paths, and cross-references
- **Feature folder** -> read all files in the folder, build a map of what's currently documented
- **`update all`** -> see [Bulk Update](#bulk-update)

## Step 2: Re-scan Relevant Code

Launch **parallel subagents** scoped to the areas the original doc covers — don't re-scan the entire codebase.

**How to scope the scan:** Extract source file paths from the doc's `File Reference` table and `Key Components` table. Use those paths as starting points, then trace one level of imports/dependencies outward to catch newly added related code.

| Target type | Subagent strategy |
|---|---|
| **Single cross-cutting doc** (e.g., `01-data-layer.md`) | One subagent scanning the domain described in the doc (entities, repos, migrations, etc.) |
| **Feature folder** | Same subagent split as Add/Update Feature Doc Mode Phase B — but scoped to the existing feature boundaries |
| **Single topic file** (e.g., `login/api-endpoints.md`) | One subagent scanning that specific facet (controllers, DTOs, routes for the feature) |

## Step 3: Compare and Merge

For each documented section, compare scan findings against existing content. Apply the Merge Strategy from `references/templates.md`, plus these specific rules:

| Situation | Action |
|---|---|
| Content still matches code | Keep as-is |
| Values/paths/names changed in code | Update the doc to match — code is truth |
| New component/endpoint/entity added | Add a new section or table row |
| Code deleted or renamed | Remove the reference — don't leave dangling pointers |
| Doc describes a design decision but code has drifted | Keep the doc's design intent (the "why"), update implementation details (the "what") to match current code. If drift seems unintentional, add: `<!-- Code may have drifted from original design — verify -->` |

**Structural evolution** — during re-scan, the doc's scope may no longer fit its format:

| Discovery                                                                | Action |
|--------------------------------------------------------------------------|---|
| A single flat file has grown past 300 lines                              | Propose upgrading to a feature folder — inform the user and proceed if approved |
| A feature folder has shrunk (only `00-overview.md` has real content)     | Propose collapsing to a flat numbered doc — inform the user and proceed if approved |
| A new topic area emerged (e.g., feature now has events it didn't before) | Add the new topic file to the folder |

## Step 4: Finalize

1. **Update timestamps** — refresh `> Last updated:` lines on every modified file
2. **Update cross-references** — fix broken links, add new bidirectional relationships, remove references to deleted docs
3. **Update .github/copilot-instructions.md** — if any doc was added, removed, or renamed, update the `## Documentation` section

---

## Bulk Update

"update all" refreshes every doc in `docs/`.

**Cost awareness:** This re-scans the entire codebase, which can be slow for large projects. Consider updating specific docs or feature folders individually when only part of the codebase changed. Inform the user of the scope before starting.

Because docs can reference each other, order matters:

1. **Scan phase** — launch parallel subagents to re-scan all areas (same subagent categories as Full Init Phase 2, Step 1 in `references/full-init.md`). Collect all findings before writing anything.
2. **Write phase — dependency order:**
   - Cross-cutting docs first (lowest number -> highest), because feature docs reference them
   - Feature folders second (alphabetical), because they build on cross-cutting context
3. **Update timestamps** — refresh `> Last updated:` lines on every modified file
4. **Cross-reference sweep** — after all docs are updated, do a final pass to fix bidirectional cross-references across the full `docs/` tree
5. **Update .github/copilot-instructions.md** — refresh the entire `## Documentation` section
