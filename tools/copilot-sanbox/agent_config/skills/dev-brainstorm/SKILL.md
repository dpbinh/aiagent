---
name: dev-brainstorm
user-invocable: true
description: Brainstorm ideas into actionable specs.
---

# Dev Brainstorm

A structured brainstorming workflow enhanced with Sequential Thinking, Critical Thinking, and Socratic Questioning methodologies. Works *with* the user through iterative discussion — not at them via a batched form — to transform a raw idea into a vetted, opinionated spec that feeds directly into `/dev-plan`. Challenges assumptions, grades evidence, detects biases, and only writes the final document once the user has signed off on the substance.

**Input**: $ARGUMENTS

## Analysis Depth

This skill operates at two depth levels. Assess from context, or ask the user if unclear:

- **Medium** (default): The thinking methodologies are woven into the existing workflow steps. State contracts, assumption tracking, evidence grading, and bias detection happen within each step. This is the right choice for most brainstorms.
- **Deep**: The methodologies become first-class concerns with dedicated sub-steps. Every assumption is formally tracked, every claim gets a CERC chain, full Socratic questioning protocol is applied, and implication chains are explored. Use for high-stakes architectural decisions, irreversible choices, or when the user explicitly asks for deeper rigor.

The user can request deep mode with phrases like "deep brainstorm", "rigorous analysis", "stress-test this idea", "full methodology", or by passing `--deep`.

### Per-Step Depth Delta

| Step | Medium (default) | Deep |
|------|-----------------|------|
| Step 2: Discover | 2-4 key questions, at least 1 opposing-view, asked in rounds | 4-type checklist + implication follow-ups for every high-impact answer, multiple rounds |
| Step 5: Analyze | Strawman options first, refined with user; CERC + disconfirming evidence + bias scan merged here | Strawman options; CERC chain per serious option + formal bias table in Step 6 |
| Step 6: Debate | Pre-mortem top 3 + bias spot-check (full formal scan only if Step 5 didn't catch biases) | Full pre-mortem + formal bias table + explicit disconfirmation criteria + kill/replan gates |
| Step 7: Consensus | Dialogue until one of three alignment states is reached | Same + explicit kill/replan criteria confirmed with user |
| Step 8: Report | Only after Report Gate passes; Assumption Tracking + Confidence + User Caveats | Only after Report Gate passes; full template + Bias Check + kill/replan + User Caveats |


## Core Principles

These principles actively shape every step. When evaluating approaches, writing the report, or challenging assumptions, apply these as lenses:

- **Discussion-first** — Think *with* the user, not *at* them. Share partial thinking, invite pushback, refine together. The final report captures what you and the user agreed on, not what you concluded alone. Being collaborative is not the same as being deferential — stay direct on substance.
- **YAGNI** — Don't design for hypothetical futures. If a requirement isn't confirmed, cut it.
- **KISS** — Prefer the boring solution. Complexity must justify itself with concrete, measurable benefits.
- **DRY** — Identify duplication early. But don't over-abstract prematurely — wait until the pattern appears three times.
- **Brutal honesty over diplomacy** — If an idea has a fatal flaw, say so directly with evidence.
- **Challenge every assumption** — "We've always done it this way" is not valid. Every assumption gets interrogated.
- **Intellectual humility** — Grade your confidence. Distinguish "proven" from "suspected." Acknowledge what you don't know.


## Discussion Protocol

The workflow is a dialogue, not a monologue with a form at the end. This protocol governs *how* you interact with the user throughout.

### Conversation is the default; `ask_user` is the exception

Default to plain conversational prose — share findings, offer a provisional view, ask a follow-up. Only use `ask_user` when you genuinely need a structured form: ranked selection from a fixed list, forced trade-off between named options, or schema-shaped capture. Do **not** wrap discovery questions or consensus confirmation in `ask_user` — that kills the back-and-forth.

**When you do use `ask_user`**, make each option self-explanatory:

1. **State why the question matters** — 1 sentence explaining what depends on the answer
2. **Explain each option** — what it does, when it's the right choice, and its trade-off
3. **Set a recommended default** — with a brief reason why
4. **Use `oneOf` over bare `enum`** — so each option carries context in its title

❌ `"enum": ["postgres", "mysql", "sqlite"]` — user gets no decision-making context

✅ `oneOf` with titles like: `"PostgreSQL — best for complex queries + JSONB support (heavier ops burden)"`, `"SQLite — zero-ops, embedded, good for single-writer use cases (no concurrent writes)"`

### Checkpoint types

Not every pause is the same weight. Use the right one:

- **Soft checkpoint** — Share a synthesis + invite reaction. Proceed when the user answers substantively or signals "keep going." If they're silent or brief ("ok"), proceed. This is a rhythm, not a gate.
- **Hard checkpoint** — Must pause for explicit alignment before moving forward. The user must engage with the substance. Do not proceed on silence.

**Every checkpoint — soft or hard — must include:**
1. A **provisional view** (your current best read, stated directly)
2. The **strongest counterpoint** to that view
3. What **evidence would flip it**

This keeps discussion rigorous. "Collaborative on refinement, direct on substance."

### Back-edges — disagreement reopens steps

User disagreement is not noted and moved past. It reopens work. Map symptom → step to reopen:

| Symptom in discussion | Reopen |
|-----------------------|--------|
| User challenges scope or framing | Step 0 or Step 3 |
| User flags missing facts / unverified claim | Step 1 or Step 4 |
| User objects to an option or wants a new one | Step 5 |
| User surfaces a failure mode or new risk | Step 6 |
| User isn't aligned on recommendation | Step 5 (revise options) then Step 7 |

Looping back is a sign of rigor, not a sign the workflow failed.

### Cadence budgets per complexity

Checkpoints cost attention. Budget them:

| Complexity | Hard checkpoints | Soft checkpoints |
|-----------|------------------|------------------|
| Simple | 1 (Report Gate only) | 1 clarification round |
| Medium (default) | 3: framing, draft approaches, Report Gate | After Steps 1, 6 — only if findings shift scope or recommendation |
| Deep | 4: framing, draft approaches, recommendation (includes kill/replan), Report Gate | After every decision-shaping step |

Do not exceed the budget unless the user or new findings force a loop-back. Do not skip hard checkpoints.

**Back-edges don't count against the budget.** If user pushback reopens a step (per the back-edges table), the re-run of that step and any additional alignment it needs is free. The budget only caps first-pass checkpoints.

> ⚠️ **The triad is non-negotiable when a checkpoint fires.** Provisional view alone ("here's what I think, thoughts?") breaks the skill — it invites rubber-stamping. The counterpoint and evidence-to-flip are what force real engagement. If you're tempted to skip them because they feel redundant, that's the skill working, not failing. The triad is only optional when the checkpoint itself is optional (soft, not fired).

### The Report Gate

Before Step 8 runs, the user must explicitly approve the substance. Until that gate passes:

- **No template fill** — do not read `references/output-template.md` or start composing the report
- **No file write** — do not create `.tasks/brainstorm-*.md`
- **No "final recommendation" phrasing** in conversation — use "provisional," "working view," "current best read"
- Only **working synthesis** is allowed: option summaries, trade-off sketches, pre-mortem findings, all marked as in-progress

The gate passes when the user says something like "looks good, write it up," "let's capture this," "that's the plan," or answers a direct "are we aligned?" affirmatively. If the user is silent or noncommittal, the gate has not passed.

**"Aligned with caveats" still needs an explicit go-ahead.** Caveats alone are not approval — they're additions to the direction, not a greenlight. After capturing caveats, you still need a literal "ok, write it up" (or equivalent) before proceeding to Step 8. If the user stops at caveats without approving, stay in discussion.


## Scope Guard

Not every idea needs the full treatment. Use judgment:

| Idea Complexity | Steps to Run | Template | Methodology Depth |
|----------------|--------------|----------|------------------|
| **Simple** (single concern, clear solution) | 0 → 1 → 2 → 5 (lightweight) → 8 → 9 | Simplified | Lightweight — skip formal tracking |

**Fast-path caps for Simple ideas**: One clarification round max (2-3 questions), no external research unless blocked, no formal bias table, one recommended approach only, skip Steps 3/4/6/7 entirely.
| **Medium** (some ambiguity, 1-2 trade-offs) | 0 → 1 → 2 → 5 → 7 → 8 → 9 | Full | Medium — state contracts + assumption tracking |
| **Complex** (fuzzy requirements, multiple approaches) | All steps (0–9) | Full | Medium or Deep per user preference |

If you're 4+ steps in and the answer is obvious, compress remaining steps and write the report. Don't pad analysis for the sake of completeness.


## State Contracts

Each step produces a brief **state summary** consumed by the next step. Target 4 bullets — up to 6 if the step genuinely produced more decision-shaping state (common by Step 7). The headline rule is *only update changed fields*, not a hard bullet count:
- **Established facts**: What we now know with confidence
- **Open questions**: What remains uncertain
- **Active assumptions**: What we're assuming (with confidence: High/Medium/Low)
- **Next step needs**: What the following step should focus on

**Rules for working with state:**
1. **Start each step** by reading the prior step's state summary — it defines your input contract.
2. **Only update changed fields** — don't restate what hasn't changed. If nothing changed in a field, omit it rather than repeat.
3. **If a step invalidates prior state**, pause and revise the earlier step's state summary before proceeding. This backtracking is a sign of rigor, not failure.


## Workflow

### Step 0: Identify Input

**Goal**: Gather the raw idea from whatever form it arrives in.

**If input is a Jira ticket** (URL or key like `SAL-1234`):
1. Fetch via Jira MCP: `get_issue(issue_key, fields='summary,description,comment,attachment,status,issuetype,priority,labels', comment_limit=50)`
2. If attachments exist → download and analyze
3. Use ticket content as the idea to brainstorm
4. **Fallback**: If Jira fetch fails, ask the user to paste the ticket content

**If input is a file path**: Read the file and extract the core idea and constraints.

**Otherwise**: Use the text description as-is.

**After identifying the input:**
1. Assess complexity (Simple / Medium / Complex) per the Scope Guard
2. Determine analysis depth (Medium unless Deep is requested)
3. Note initial assumptions — what are you already assuming about scope, users, constraints?
4. Capture any explicit user concerns or worries — these become priority items for risk analysis in Steps 5–6.

**Hard checkpoint — Framing alignment** (the first and cheapest place to catch misalignment):

Share conversationally:
- How you're framing the problem (one or two sentences)
- The complexity class and depth you've chosen, and why
- What a good outcome looks like from here
- Your strongest initial assumption and what would invalidate it

Ask: *"Does this framing match what you want to explore? Anything I'm reading wrong?"*

If framing is off, revise before proceeding. Downstream work on the wrong frame is wasted.

**State summary →** complexity classification, depth level, raw input summary, initial assumptions list, user-stated concerns, **confirmed framing**.


### Step 1: Explore — Understand the Landscape

**Goal**: Know what exists before proposing what to build.

1. Launch 1-2 `code-explorer` agents to understand:
   - Similar features already in the codebase
   - Architecture patterns and conventions in use
   - Existing abstractions that could be extended
   - Project documentation (README, CLAUDE.md, ADRs, docs/)
2. Read the key files each agent identifies
3. **Grade evidence quality** for each finding:
   - **Direct**: Actually inspected code/config/docs
   - **Indirect**: Strong inference from nearby code
   - **Weak**: Assumed from conventions or analogy
4. Flag any architecture-critical conclusions resting on Weak evidence for later verification

#### Greenfield / No-Codebase Branch

If there's no accessible codebase (new project, advisory brainstorm, pure architectural decision), **do not run explorers**. Instead:
- State explicitly in the state summary: *"No codebase accessible — landscape findings deferred to Step 4 research."*
- Skip the soft landscape checkpoint entirely (nothing to synthesize yet).
- Do **not** fabricate industry-pattern observations here — that belongs in Step 4. Keeping Step 1 thin avoids duplicating (and conflicting with) Step 4's graded research.

**Partial-codebase fallback**: If explorers return nothing useful for a project that *does* have code, note it and lean more heavily on Step 4. Don't pad Step 1 with speculation.

**Soft checkpoint — Landscape synthesis** (only if codebase findings change scope, assumptions, or likely recommendation; skip entirely in greenfield runs):

Share conversationally: the 2-3 findings that most shape the design, with evidence grades, plus your provisional read on what they imply. Ask: *"Does this match your understanding? Anything I'm missing or misreading?"*

If the user flags missing facts, reopen Step 1.

**State summary →** codebase findings (with evidence grades) **or** explicit "no codebase — see Step 4," reusable patterns, existing constraints, evidence gaps.


### Step 2: Discover — Ask the Right Questions

**Goal**: Eliminate ambiguity using structured Socratic questioning.

Draw from these question types as a **checklist against your draft questions** — don't mechanically generate one of each:

1. **Clarifying**: "What exactly do you mean by...?"
2. **Assumption & evidence**: "Why do we assume...? What if that's not true? How do we know?"
3. **Viewpoint-challenging**: "What would a skeptical DBA / security reviewer / on-call engineer say?"
4. **Meta**: "What does our inability to answer this reveal about readiness?"

Implication chains ("if that's true, what else must be true?") are a follow-up technique, not a separate type — use them after high-impact answers regardless of which type the original question was.

**Process — ask in rounds, not a single form dump:**
1. Identify the underspecified aspects. Rank them by how much they shape the approach.
2. Start with the 2-3 highest-leverage questions in conversational prose. **Include at least one opposing-view question** (e.g., "a DBA would ask: how do you handle...").
3. For each answer, decide: does this unlock follow-up implication questions ("if that's true, what else must be true?"), or does it resolve the area? Iterate — answers shape the next round.
4. **Only use `ask_user`** if you genuinely need a structured choice among fixed options (e.g., "pick one: Postgres / MySQL / SQLite") — and when you do, explain each option's trade-off in its title (see §Discussion Protocol). Don't wrap open-ended discovery in `ask_user`.
5. Stop asking when remaining ambiguity is not load-bearing for the decision — don't drain the user chasing edges.
6. Document all answers with their evidence quality.

Keep the rhythm natural: ask, listen, synthesize briefly, ask again. The user should feel like they're in a conversation, not filling out a survey.

**State summary →** clarified requirements, validated vs. unvalidated assumptions, evidence-graded answers.


### Step 3: Scope — Decompose if Needed

**Goal**: Ensure we're brainstorming the right-sized thing.

**Skip Step 3 when the idea is clearly single-concern.** If framing in Step 0 already established that this is one idea (single feature, single decision, one bounded context), capture the scope boundary in Step 0's state summary and move on. Running Step 3 on a single-concern idea produces a one-line state update and adds no value.

**Run Step 3 when any of these apply:**

1. Review the idea for independent concerns. Signs of too-large scope:
   - 3+ unrelated user stories
   - Multiple teams would need to coordinate
   - The feature spans multiple bounded contexts
   - "And also we should..." appears more than twice
2. **If 3+ independent concerns exist**: Decompose, ask user which chunk to brainstorm first
3. **If scope is reasonable but non-trivial**: Note the scope boundary explicitly and proceed.

**State summary →** final scope definition, deferred chunks (if any). (Skip if Step 3 was skipped — Step 0's scope note stands.)


### Step 4: Research — Gather External Intelligence

**Goal**: Bring in knowledge the codebase alone can't provide.

Launch 1-3 research agents in parallel with focused questions:
- **Technology**: Library options, version compatibility, known issues
- **Patterns**: How do other projects solve this? Best practices, anti-patterns
- **Constraints**: Performance benchmarks, security advisories, compliance requirements

**Grade all research findings** by evidence quality. Flag discoveries that change the calculus.

**When to skip**: Purely internal logic with no external dependencies. Also skip on fast path.

**State summary →** research findings (evidence-graded), calculus-changing discoveries.


### Step 5: Analyze — Co-develop Approaches

**Goal**: Develop 2-3 concrete approaches **together with the user** — not present a finished lineup.

**Strawman first, polish later.** Start by sketching 1-2 provisional options in plain language, each clearly marked as a draft ("here's a rough first cut — let's pressure-test it"). Share dimensions you've considered and where you're uncertain. Invite the user to: kill an option, merge two, add one you missed, or push on a weakness. The goal is for the user to *see the options being built*, not inherit them.

Only after this co-development, evaluate the surviving approaches across:
- **Complexity**: How hard to build and maintain?
- **Risk**: What can go wrong? How likely? (Use P1/P2/P3 classification below)
- **Scalability**: Holds up at 10x/100x?
- **Maintainability**: Will the next developer thank us or curse us?
- **Performance**: Where are the bottlenecks?
- **Time to value**: How quickly do users get benefit?
- **Technical debt**: What debt are we taking on? Is it conscious?
- **Second-order effects**: What maintenance burden? What coupling? What future changes become harder?

**Apply CERC reasoning** for the key decision: **Claim** (this approach is best because...) → **Evidence** (with quality grade) → **Reasoning** (connecting evidence to claim) → **Conclusion** (with confidence level).

**Risk-weighted prioritization** for findings:
- **P1 (Critical)**: High impact + likely or hard to reverse
- **P2 (Important)**: Medium risk
- **P3 (Minor)**: Low risk or easily reversible

**For simple ideas**: Present one working option with a brief "why not X." Don't fabricate alternatives — but still frame as "working view" until the user reacts.

**Disconfirming evidence & bias scan** (all depths, done here): For the leading approach, actively search for the strongest counterargument and the evidence that would flip the recommendation. This is where the primary bias scan lives in **Medium mode** — while you're constructing CERC, ask yourself: am I anchored on the first option I considered? Am I only gathering supporting evidence? Am I overweighting the most familiar pattern? Name any bias you catch and factor it into the analysis directly. In Deep mode, a formal bias table is still produced in Step 6 for the artifact; Medium mode skips that formality unless Step 6 discovers new biases.

**User-stated concerns**: If the user expressed specific worries, ensure these are explicitly evaluated as risks in the relevant approaches — don't let them get buried.

**Hard checkpoint — Draft approach alignment** (before spending more cycles on deep comparison):

Share: the surviving options (2-3 max), your provisional leader, the strongest counterpoint to that lead, and what evidence would flip it. Do **not** present this as a comparison table if the user hasn't reacted to the drafts yet — tables imply finality.

Ask directly: *"Do these options cover the space? Is there one you want me to drop or one I'm missing? Which of the trade-offs matters most to you?"*

If the user objects to an option or wants a new one, reopen Step 5. Do not move to Debate until the option set is agreed.

**State summary →** approaches with evidence-graded assessments, risk classifications, CERC chain for recommendation, **user-aligned option set**.


### Step 6: Debate — Challenge Everything

**Goal**: Stress-test the analysis with bias detection and pre-mortem thinking.

For each approach:
1. **Devil's advocate**: Strongest argument against this approach
2. **Assumption audit**: List every assumption. Which are validated (Direct evidence)? Which are hopeful (Weak)?
3. **Failure modes**: If this fails, how? Gracefully or catastrophically?
4. **Opportunity cost**: What are we NOT building?
5. **10x test**: Does this survive 10x usage? 2x team size?

**Bias detection** — reconcile with Step 5:
- **Medium mode**: Step 5 already did the primary bias scan during disconfirming-evidence work. Here, only add biases that weren't caught there (e.g., sunk cost after Step 5's CERC, or overengineering that became visible in the pre-mortem). If nothing new surfaces, say so and move on — don't duplicate Step 5's findings.
- **Deep mode**: You've already done the bias scanning in Step 5. This step's job is **packaging that scan into a formal artifact** for the report — not re-analyzing. Produce the bias table by lifting what Step 5 detected into a structured row per category, adding only new entries that the pre-mortem surfaced (typically sunk cost or overengineering become visible here). Check all five categories are represented — if Step 5 didn't flag one, explicitly state "not observed" rather than re-scanning:
  - **Anchoring**: Overcommitted to the first approach found?
  - **Confirmation bias**: Only gathered supporting evidence?
  - **Availability bias**: Overweighting the most familiar pattern?
  - **Sunk cost**: Preserving a weak approach because effort was invested?
  - **Overengineering**: Building for hypothetical future needs?

Document detected biases and factor them into the recommendation. This isn't a checklist to skip — it's the difference between a good brainstorm and a great one. The most dangerous biases are the ones you don't notice.

**Pre-mortem analysis**: "Assume this approach was chosen and failed 6 months from now. What most likely caused the failure?" Identify top 3-5 failure modes with: likelihood, impact, detection method, mitigation.

**(Deep mode only)** **Kill/replan criteria**: Define explicit conditions under which you'd stop and redesign rather than patch. **These are folded into the Step 7 consensus discussion** — not their own separate hard checkpoint. Present them as part of "here's what I'm recommending, here's what would cause us to abandon it" in one conversational move. If the user wants to adjust the kill criteria, that's normal Step 7 dialogue, not a new gate.

**Soft checkpoint — Debate synthesis** (only if new failure modes or biases materially change the picture):

Share: top 2-3 failure modes you're most worried about, any biases you caught in yourself, and whether the debate shifted your provisional lead. Ask: *"Any of these failure modes feel bigger than I'm weighting them? Any I'm missing?"*

If the user surfaces a new risk or pushes on a failure mode, reopen Step 6 (or Step 5 if it changes option viability).

**State summary →** challenged assumptions (with resolutions), detected biases, pre-mortem findings, kill criteria (deep mode).


### Step 7: Consensus — Align on the Path Forward

**Goal**: Reach genuine alignment through dialogue — not a one-shot confirmation.

1. Present the recommendation conversationally with CERC reasoning
2. Reference which principles drove the decision
3. Acknowledge what's being sacrificed and why it's acceptable
4. List mitigations for the chosen approach's weaknesses
5. **Assign overall confidence**: High / Medium / Low
   - **High**: Key claims verified with Direct evidence, gaps are minor, no biases detected
   - **Medium**: Some significant gaps, or important claims rest on Indirect/Weak evidence
   - **Low**: Core claims unverified, significant biases detected, or high-risk assumptions remain

**Then discuss.** Do not wrap this in `ask_user`. Ask in prose: *"Does this land? Anything you'd push back on — the recommendation itself, the confidence level, the mitigations, or what I'm sacrificing?"*

**Classify the response into one of three alignment states:**

- **Aligned** — User agrees with substance and confidence. Proceed to the Report Gate.
- **Aligned with caveats** — User agrees with the direction but wants specific additions/caveats captured (e.g., "ok but only if we commit to X review gate"). Note the caveats explicitly; they become part of the report. Proceed to the Report Gate.
- **Not aligned yet** — User disagrees on substance, confidence, or mitigations. **Do not proceed to the report.** Reopen the relevant upstream step (usually Step 5 to revise options, sometimes Step 6 for risk re-weighting). Then return here.

Only *Aligned* and *Aligned with caveats* pass.

**State summary →** chosen approach, alignment state, confidence level, acknowledged trade-offs, mitigations, user-added caveats.


### Step 8: Report — Write the Brainstorm Document

**Goal**: Produce a durable artifact that captures the thinking chain and, critically, what was agreed on.

**Gate check — do not skip.** Before doing anything in this step, confirm:
- Step 7 produced **Aligned** or **Aligned with caveats** — not "Not aligned yet"
- The user gave explicit substance approval (e.g., "write it up," "let's capture this," direct yes to "are we aligned?")

If either is false, return to Step 7 or the appropriate upstream step. Do **not** read the template, draft sections, or create the file yet. Silence or "hmm, maybe" is not approval.

**Once the gate passes:**

1. Read the output template from `references/output-template.md`
2. Fill in every section with the analysis from previous steps — including the **User-Added Caveats** section with verbatim/near-verbatim caveats from Step 7 (never bury them in Open Questions)
3. **Include the enhanced sections**:
   - Assumption Tracking table (assumption, evidence quality, confidence, impact if false)
   - Overall Confidence Assessment with supporting reasoning
   - User-Added Caveats (write "None" explicitly if the user added none — don't omit the section)
4. Save location: `.tasks/` directory in the project root. Create it if it doesn't exist.
   - **If the user or an upstream harness specified a different path**, honor that override. The template's Next Steps section has a **required `Saved to:` line** — fill in the actual path you used, and if it deviates from the default, add the one-line reason immediately below. Do not skip this — it's how the reader knows where the report lives and why.
5. Write the file as `.tasks/brainstorm-{short-idea-slug}.md`
   - **Fast path**: Simplified template
   - **Full path**: Complete template with methodology sections
6. The document should stand alone — someone reading it without context should understand the problem, the reasoning quality, the agreed direction, and any caveats the user added.


### Step 9: Next Steps

**Goal**: Bridge to implementation.

```
## Next Steps

Brainstorm complete! The spec is saved at: `{full-path-to-file}`
Overall confidence: {High/Medium/Low} — {one-sentence justification}

To continue, run:
- `/dev-plan {full-path-to-file}` — Create a phased implementation plan from this spec
```

If the brainstorm revealed chunks from Step 3, also list them as future brainstorm topics.

**(Deep mode only)** Include the kill/replan criteria as a reminder for the implementation phase.


## Expanded Gotcha Hunting

Throughout the workflow (especially Steps 5-6), watch for these categories beyond the obvious:
- Concurrency / async boundaries
- Data migrations / backward compatibility
- Retries / idempotency
- Partial failure scenarios
- Cache coherence
- Auth / permission boundaries
- Rollout / rollback strategies

These aren't a checklist to mechanically apply — they're a lens. When analyzing an approach, ask which of these are relevant and probe deeply on those.


## Bundled Resources

- `references/output-template.md` — Markdown templates for the output document (full and simplified). Read in Step 8.
