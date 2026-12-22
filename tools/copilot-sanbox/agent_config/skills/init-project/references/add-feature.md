# Add/Update Feature Doc Mode

Creates or updates a feature folder under `docs/{feature-name}/`.

**Prerequisite:** `docs/` directory and `.github/copilot-instructions.md` must already exist. If not, suggest running full init first.

**Trigger examples:**
- "add doc for login" -> creates `docs/login/`
- "add doc for standard-product" -> creates `docs/standard-product/`
- "add more doc for payment" -> updates existing `docs/payment/` or creates new

All Key Constraints from the main skill instructions apply throughout. Read `references/templates.md` for doc skeletons and the feature topic files table when you reach the writing step.

---

## Phase A: Gather Context

1. **Read existing docs** — scan `docs/` for existing feature folders and cross-cutting docs. Read `.github/copilot-instructions.md` for project context. This baseline prevents duplicate content and tells you what level of detail the project already uses.

2. **Check if feature folder exists**
   - **Exists** -> read all files in the folder, note gaps (missing topic files, stale content). Switch to merge behavior — use the Merge Strategy from `references/templates.md`. When adding new topic files, check existing siblings to avoid duplicating content already covered elsewhere in the folder.
   - **Does not exist** -> proceed to deep scan and create new.

## Phase B: Deep Scan the Feature

Locate all code belonging to the feature before writing anything. Launch **parallel subagents**:

| Subagent | Scans for | How to locate code |
|---|---|---|
| **API layer** | Controllers, endpoints, request/response DTOs, validation | Search for controllers/routes referencing the feature name, URL path segments, or related DTOs |
| **Data layer** | Entities, repositories, migrations, relationships | Trace from entity class names, table names in migrations, repository interfaces |
| **Business logic** | Services, domain rules, calculations, state transitions | Follow service classes called by controllers, domain model packages |
| **Integration points** | External calls, events, messaging, shared modules | Grep for HTTP clients, message publishers/consumers, references to external service names |
| **Config & infra** | Feature flags, properties, environment-specific settings | Search property files for feature-prefixed keys, conditional beans |

**Finding feature boundaries:** Start from the most obvious entry point (usually the controller or top-level service) and trace inward. Follow imports, injection points, and interface implementations. For features that span multiple modules, the subagents' findings will naturally overlap — deduplicate during the writing phase.

**Cross-cutting discoveries:** If the scan reveals an undocumented cross-cutting concern (e.g., a security framework used by this feature but lacking `03-auth-security.md`), note it in the feature's `00-overview.md` Cross-References section and inform the user that a cross-cutting doc may be needed — but don't create it in this mode. Stay focused on the requested feature.

## Phase C: Decide Structure

| Scan result | Action |
|---|---|
| Enough substance for overview + at least 1 topic file (>= 2 files total) | Create feature folder `docs/{feature-name}/` with `NN-` prefixed files |
| Only enough for overview | Create flat numbered doc `docs/NN-{feature}.md` instead — inform user why a folder isn't warranted |

**Picking the number for flat docs:** Look at existing `docs/NN-*.md` files, find the highest number, and use the next integer. Don't fill gaps in the sequence — append to the end.

**Which topic files to create:** See the feature topic files table in `references/templates.md`.

## Phase D: Write

Use the doc skeletons from `references/templates.md` for feature overview and topic files.

**Writing checklist:**
- Each file stays within 300 lines max. Target 60-300 but lean topic files under 60 are fine — don't pad
- Use tables for structured data (endpoints, fields, configs) — never bury values in prose
- Include File Reference table mapping documented concepts to actual source paths

## Phase E: Wire Up

1. **Update .github/copilot-instructions.md** — add the feature link under `### Feature docs` in `## Documentation`
2. **Update cross-references bidirectionally** — add entries in directly related docs (those with a code-level dependency: imports, shared data models, injection points) that reference this feature, and ensure this feature's docs reference them back. Skip tangential relationships
