# Brainstorm Output Template

Use this template when writing `brainstorm-{short-idea-slug}.md`. Fill every section — omit sections marked *conditional* if they don't apply.

````markdown
# {Feature/Idea Title}

> Brainstormed on {YYYY-MM-DD} | Depth: {Medium / Deep} | Confidence: **{High / Medium / Low}**

## Problem Statement
{What problem are we solving? Who has this problem? Why does it matter?}

## Context
{Relevant project state, existing patterns, constraints discovered during exploration. Note evidence quality (Direct/Indirect/Weak) where it matters for the decision.}

## Clarifications & Decisions
| Question | Answer | Evidence Quality | Impact on Design |
|----------|--------|-----------------|-----------------|
| {question from Discover step} | {answer} | {Direct/Indirect/Weak} | {how it shapes the approach} |

## Success Metrics / Definition of Done
- {measurable criteria}
- {user-facing outcome}
- {technical quality bar}

## Requirements

### Must Have
- {non-negotiable requirements}

### Should Have
- {important but not blocking}

### Won't Have (this iteration)
- {explicitly out of scope — prevents scope creep}

## Approach Analysis

### Option A: {Name} ⭐ Recommended
**Summary**: {1-2 sentences}
**CERC**: {Claim → Evidence (grade) → Reasoning → Conclusion (confidence)}

| Dimension | Assessment |
|-----------|------------|
| Complexity | {Low/Medium/High} — {brief justification} |
| Risk | {P1/P2/P3} — {brief justification} |
| Scalability | {assessment} |
| Maintainability | {assessment} |
| Performance | {assessment} |
| Time to Value | {assessment} |
| Technical Debt | {what debt, consciously?} |
| Second-Order Effects | {maintenance burden, coupling, future constraints} |

**Pros**: {bullet list}
**Cons**: {bullet list}
**Failure Modes**: {How does this fail? Gracefully or catastrophically?}
**Strongest counterargument**: {the best case against this option}
**What would flip this recommendation**: {the fact or evidence that would change the decision}

### Option B: {Name}
{Same structure as Option A}

### Option C: {Name} *(conditional — only if genuinely distinct)*
{Same structure as Option A}

## Chosen Approach

**Decision**: Option {X} — {Name}
**Confidence**: {High / Medium / Low} — {1-sentence justification: what evidence supports this, what gaps remain}
**Rationale**: {Why this option wins, referencing principles (YAGNI, KISS, etc.)}
**Mitigations**: {How we address the cons/risks}

## User-Added Caveats *(from Step 7 consensus)*
- {verbatim or close-paraphrase caveats the user added during consensus — these are load-bearing conditions on the recommendation, not general caveats}
- {if none, write "None" explicitly — don't omit the section}

## Assumption Tracking
| Assumption | Evidence | Confidence | What Would Disprove It | Impact if False |
|------------|---------|------------|----------------------|----------------|
| {what is assumed} | {Direct/Indirect/Weak} | {H/M/L} | {disconfirmation criteria} | {consequences} |

## Pre-Mortem & Risks
_"Assume this failed 6 months from now — what caused it?"_

| Failure Mode / Risk | Priority | Likelihood | Impact | Mitigation |
|--------------------|----------|-----------|--------|------------|
| {what went wrong} | {P1/P2/P3} | {L/M/H} | {L/M/H} | {prevention/recovery} |

## Biases Detected *(Deep: always include; Medium: omit if none detected)*
- **{Bias type}**: {what was noticed} → {how addressed}

## Kill / Replan Criteria *(Deep mode only)*
| Condition | Detection Signal | Action |
|-----------|-----------------|--------|
| {when to stop and redesign} | {how you'd know} | {kill or replan?} |

## Technical Debt & Performance
- **Debt**: {item}: {cost, paydown plan}
- **Performance**: {bottleneck}: {why, mitigation}
- **DRY**: {reuse opportunities, duplication risks}

## Research Findings *(conditional — only if external research was done)*
- {discovery} ({evidence quality}) — {impact on decision}

## Open Questions
- {anything unresolved that dev-plan should address}
- {claims resting on Weak evidence that need verification}

## Deferred / Future Brainstorms *(conditional)*
- {chunks from Scope step set aside for later}

---

## Next Steps

**Saved to**: `{full-path-to-this-file}`
{If this path differs from the default `.tasks/brainstorm-{slug}.md`, add one line here explaining why — e.g., "Path overridden at the user's request" or "Saved to eval workspace per harness instruction." If it's the default path, omit this sentence.}

To continue, run:
```
/dev-plan {full-path-to-this-file}
```
````

---

## Simplified Template (Fast Path)

Use for simple ideas with a clear solution. Skip the heavyweight methodology when it would be overkill.

````markdown
# {Feature/Idea Title}

> Brainstormed on {YYYY-MM-DD}
> Overall confidence: {High / Medium / Low}

## Problem Statement
{What problem are we solving? Who has this problem? Why does it matter?}

## Context
{Relevant project state, existing patterns, constraints}

## Requirements

### Must Have
- {non-negotiable requirements}

### Won't Have (this iteration)
- {explicitly out of scope}

## Recommended Approach
**Summary**: {2-3 sentences}
**Confidence**: {High / Medium / Low}

**Why this approach**: {reference YAGNI/KISS/DRY as applicable}

**Why not {obvious alternative}**: {brief reason}

**Key assumptions**:
- {assumption 1}: {confidence, impact if false}

**Key risks**:
- {risk 1}: {priority P1-P3, mitigation}

**Performance notes**: {bottleneck awareness, if any}

## Open Questions
- {anything dev-plan should address}

---

## Next Steps

**Saved to**: `{full-path-to-this-file}`
{If this path differs from the default `.tasks/brainstorm-{slug}.md`, add one line here explaining why. Omit this sentence if it's the default path.}

To continue, run:
```
/dev-plan {full-path-to-this-file}
```
````
