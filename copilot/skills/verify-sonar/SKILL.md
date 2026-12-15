---
name: verify-sonar
description: >-
  End-to-end SonarQube verification and remediation for Maven projects.
  Runs a Maven Sonar scan, fetches issues, fixes them, re-scans to confirm,
  and verifies the codebase still builds and passes tests. Use this skill
  whenever the user says "verify sonar", "run sonar", "sonar scan", "scan and
  fix sonar", "sonar verify", "check sonar and fix", or any request that
  involves running a SonarQube analysis, reviewing the results, fixing
  findings, and confirming the fixes. Also trigger when the user wants a
  full sonar cycle (scan → fix → rescan → verify), or asks to "make sonar
  green", "pass sonar quality gate", or "clean sonar before merge".
---

# Verify Sonar

Run a full SonarQube cycle on a Maven project: **scan → analyze → fix → rescan → verify**.
This is different from just fixing existing issues — it drives the entire scan lifecycle.

## SonarQube Connection

| Setting | Value |
|---------|-------|
| Host    | `http://localhost:9000` |
| Token   | `squ_71869df736dcad2703ce66e388e13fd7da5909b6` |

These are passed to Maven via `-Dsonar.host.url` and `-Dsonar.token`.

## Workflow Phases

| # | Phase | Goal |
|---|-------|------|
| 1 | Initial Sonar Scan | Push current code to SonarQube for analysis |
| 2 | Fetch & Triage Issues | Retrieve all findings and prioritize by severity |
| 3 | Fix Issues | Apply targeted fixes guided by SonarQube rule docs |
| 4 | Re-scan (Verify Fix) | Run Sonar again to confirm issues are resolved |
| 5 | Post-fix Verification | Ensure the project still compiles and all tests pass |

---

## Phase 1: Initial Sonar Scan

### Detect the project

1. Find `pom.xml` in the workspace root
2. Extract the `sonar.projectKey` from Maven properties — if not present, fall back to `groupId:artifactId`
3. Run `git branch --show-current` to know which branch is being analyzed

### Run the scan

```bash
mvn verify sonar:sonar \
  -Dsonar.host.url=http://localhost:9000 \
  -Dsonar.token=squ_71869df736dcad2703ce66e388e13fd7da5909b6 \
  -Dsonar.qualitygate.wait=true
```

Key flags:
- `verify` ensures compilation + tests run before the scan (Sonar needs compiled classes)
- `sonar.qualitygate.wait=true` makes Maven wait for the SonarQube server to finish analysis before returning — this way you know the results are ready when the command completes

If the project uses a multi-module Maven build, run from the root `pom.xml` so all modules are scanned.

### Handle scan failures

- **Compilation errors** → fix compilation first, then retry the scan
- **Test failures** → fix failing tests first (the scan needs passing tests for coverage data)
- **SonarQube unreachable** → verify `http://localhost:9000` is running, inform the user if it's down
- **Authentication error** → token may be expired, ask the user for a new one

---

## Phase 2: Fetch & Triage Issues

After the scan completes, use the `sonar-local` MCP tools to fetch all findings.

### Fetch issues

```
sonar-local-get_project_issues(
  project_key: "<detected-key>",
  types: "BUG,VULNERABILITY,CODE_SMELL",
  statuses: "OPEN,CONFIRMED,REOPENED",
  page_size: 100
)
```

Also fetch security hotspots:

```
sonar-local-get_hotspots(
  project_key: "<detected-key>",
  status: "TO_REVIEW"
)
```

Handle pagination — keep fetching until all issues are collected.

### Check quality gate

```
sonar-local-get_quality_gate_status(project_key: "<detected-key>")
```

If the quality gate passes and there are zero new issues, skip straight to Phase 5 — no fixes needed.

### Triage and present

Group issues by severity and type, then show a summary:

```
SonarQube Analysis Results for "my-service" (branch: feature/xyz)
Quality Gate: ❌ FAILED

┌──────────┬─────┬─────┬───────────────┬────────────┐
│ Severity │ Total │ BUG │ VULNERABILITY │ CODE_SMELL │
├──────────┼─────┼─────┼───────────────┼────────────┤
│ BLOCKER  │ 1   │ 1   │ 0             │ 0          │
│ CRITICAL │ 3   │ 0   │ 1             │ 2          │
│ MAJOR    │ 8   │ 2   │ 0             │ 6          │
│ MINOR    │ 4   │ 0   │ 0             │ 4          │
└──────────┴─────┴─────┴───────────────┴────────────┘
```

Fix order: BLOCKER → CRITICAL → MAJOR → MINOR.

---

## Phase 3: Fix Issues

### Understand before fixing

For each unique rule key, call:

```
sonar-local-get_rules(query: "<rule-key>")
```

This returns the rule description, rationale, and compliant/non-compliant examples — essential for writing correct fixes.

### Read the affected source

```
sonar-local-get_source_with_issues(component_key: "<project-key>:<file-path>")
```

This shows the exact lines flagged with inline annotations.

### Apply fixes

1. **Group issues by file** — process file-by-file for cleaner diffs
2. **Read the local file** (it may differ from what SonarQube scanned if there were recent edits)
3. **Apply surgical edits** — fix only what the rule requires, don't refactor surrounding code
4. **Preserve behavior** — especially for bug fixes, trace data flow to confirm correctness

### Fix guidance by type

- **BUG** — null-pointer dereferences, resource leaks, logic errors. Trace the flow to confirm the fix.
- **VULNERABILITY** — SQL injection, hardcoded secrets, insecure crypto. Eliminate the vulnerability, don't just suppress it.
- **CODE_SMELL** — unused variables, complex methods, missing annotations. Usually straightforward.
- **SECURITY_HOTSPOT** — requires judgment. If genuinely safe (validated upstream), add a comment explaining why. If vulnerable, fix it properly.

### What to skip

- Issues in generated code (`target/`, `build/`, `generated-sources/`)
- Issues requiring large architectural refactors — flag for manual review
- False positives — note them in the summary

---

## Phase 4: Re-scan (Verify Fix)

After all fixes are applied, run the scan again to prove they worked.

```bash
mvn verify sonar:sonar \
  -Dsonar.host.url=http://localhost:9000 \
  -Dsonar.token=squ_71869df736dcad2703ce66e388e13fd7da5909b6 \
  -Dsonar.qualitygate.wait=true
```

Then re-fetch issues:

```
sonar-local-get_project_issues(project_key: "<detected-key>", ...)
sonar-local-get_quality_gate_status(project_key: "<detected-key>")
```

### Evaluate results

- **All issues resolved + quality gate passes** → proceed to Phase 5
- **Some issues remain** → identify which fixes didn't take effect, adjust, and consider a targeted re-scan
- **New issues introduced by fixes** → the fix itself caused a new finding; refine the fix

Limit re-scan loops to 3 iterations to avoid infinite cycles. If issues persist after 3 rounds, present what's left and ask the user for guidance.

---

## Phase 5: Post-fix Verification

Even if SonarQube is happy, confirm the code still works:

### Build

```bash
mvn clean compile -q
```

### Run tests

```bash
mvn test
```

### Handle failures

If the build or tests fail after fixes:
1. Identify which fix caused the failure (use `git diff` to review changes)
2. Revert or adjust that specific fix
3. Re-run build + tests
4. If reverting a fix, note it as "skipped — fix breaks tests" in the final summary

### Final summary

Present a clear outcome report:

```
✅ Sonar Verification Complete — "my-service" (branch: feature/xyz)

Quality Gate: ✅ PASSED

Issues Fixed: 14/16
  ✅ 1 BLOCKER fixed
  ✅ 3 CRITICAL fixed
  ✅ 8 MAJOR fixed
  ✅ 2 MINOR fixed
  ⏭️ 2 MINOR skipped (false positives)

Build: ✅ Compiled successfully
Tests: ✅ 312/312 passed

Files modified: 8
```

---

## User Commands

The skill responds to these patterns:

- **"verify sonar"** / **"run sonar"** — Full cycle: scan → fix → rescan → verify
- **"scan sonar only"** — Phase 1 + 2 only (scan and report, no fixes)
- **"fix and verify sonar"** — Assumes scan already done, start from Phase 2
- **"sonar quality gate"** — Focus on whatever is blocking the quality gate
- **"verify sonar blockers only"** — Only fix BLOCKER and CRITICAL severity

## Edge Cases

- **Multi-module Maven project** — scan from root, but fix files in their respective modules
- **Branch analysis** — SonarQube Community Edition doesn't support branch analysis; the scan always lands on the main branch. Warn the user if they're on a feature branch with Community Edition.
- **Large number of issues (50+)** — prioritize BLOCKER/CRITICAL first, ask the user if they want to continue with MAJOR/MINOR
- **Sonar properties in pom.xml** — if the project already defines `sonar.host.url` or `sonar.projectKey` in `pom.xml`, respect those and don't override unless they conflict with the configured host

## References

- For Java-specific fix patterns, consult the `java-conventions` skill if available
- For test-related fixes, consult the `java-test-conventions` skill if available
- Rule documentation comes from SonarQube via `sonar-local-get_rules` — always look up the rule before fixing
