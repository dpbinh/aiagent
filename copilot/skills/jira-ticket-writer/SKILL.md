---
name: jira-ticket-writer
description: >
  Drafts Jira ticket descriptions with a strict Requirement / Rule / Acceptance Criteria
  structure, written in Jira wiki markup so they can be pasted directly into a Jira
  description field and render correctly (headings, tables, etc.). Use this skill whenever
  the user asks to write, draft, create, or spec out a new Jira ticket, user story, or
  requirement document — even if they don't say "Jira" explicitly, e.g. "write up a ticket
  for this feature", "draft the requirement for X", "I need AC for this change", "turn this
  into a ticket description", or "document this new rule for the dev team". This is a
  drafting/writing skill only — it produces a markdown file, it does not create or modify
  tickets in Jira itself (for viewing/searching real tickets, use the `jira` skill instead).
---

# Jira Ticket Writer

Turns a feature/change idea into a well-structured ticket description, saved as a markdown
file in Jira wiki markup so it pastes cleanly into a real Jira description field (headings,
tables, and bold/italic all render instead of showing as literal `##` or `|` characters).

Every ticket has exactly three sections, in this order: **Requirement**, **Rule**, **AC**.
The value of this structure is that a reviewer can read *why* (Requirement), *what changes
in the logic* (Rule), and *how it will be tested* (AC) without hunting through prose — so
resist the urge to blend these together or skip straight to writing AC from a vague ask.

## Workflow

### 1. Gather the raw input

Read whatever the user gave you — a message, a chat thread, a doc, existing code. Don't
start writing sections yet. First figure out, in your own head:

- What is business actually asking for, in one or two sentences?
- Is this changing existing behavior (needs AS-IS/TO-BE) or introducing something net-new
  (TO-BE only)?
- What are the concrete rules/conditions involved, and are any of them compound (multiple
  conditions or outcomes bundled into one sentence)?

If any of these are genuinely unclear from what the user gave you, **ask before writing**.
A ticket built on a guessed requirement wastes more of everyone's time later than one
clarifying question does now. Don't ask about things you can reasonably infer, but do ask
about things that would change the shape of the ticket — e.g. which user roles are affected,
what happens on the failure path, whether a rule applies to all cases or only some.

### 2. Write the Requirement section

One paragraph (rarely two) that a non-technical stakeholder could read and understand what
business problem this solves and why it matters — not a restatement of the rules that
follow. If the user's ask is really just "do X", it's fine for this to be short; don't pad
it with invented business justification.

### 3. Write the Rule section

This is the core logic of the ticket, and it's where most drafting mistakes happen:

- **If this changes existing behavior**, split into two clearly labeled parts:
  - **AS-IS** — how the system behaves today (only include what's actually relevant to the
    change; don't document the whole feature).
  - **TO-BE** — how it will behave after this ticket.
- **If this is a brand-new feature/rule** with no prior behavior, skip AS-IS entirely and
  only write **TO-BE** (or just an unlabeled rule list — don't force an AS-IS section that
  would just say "N/A" or "did not exist").
- **Break compound rules apart.** If a rule bundles multiple conditions, exceptions, or
  outcomes, split it into a numbered list (Rule 1, Rule 2, ...) rather than one dense
  paragraph. A rule like "if the user is VIP and balance > 0 show A, otherwise if balance
  = 0 show B, and if not VIP always show C" should become three numbered rules, not one
  run-on sentence — this is what makes the ticket reviewable and estimable by developers.
- If a rule depends on a business threshold, role, or exception the user hasn't specified,
  ask rather than inventing a plausible-sounding number.

### 4. Write the AC section

Acceptance Criteria **must** be a table, not prose or a bullet list — this is what QA and
reviewers will actually check off against, and a table is what makes that fast. Use this
column layout:

| # | Given | When | Then |
|---|-------|------|------|
| 1 | ... | ... | ... |

Each row should trace back to a rule from section 3 — if a rule has no corresponding AC row
(or vice versa), that's usually a sign something was missed; double check before finalizing.
If the user hasn't given you enough to write meaningful AC (e.g. no error/edge case behavior
mentioned), ask rather than filling rows with generic placeholders like "system works as
expected."

### 5. Render in Jira wiki markup and save

Jira's description field does **not** render GitHub-flavored markdown — `##` and `|table|`
syntax show up as literal characters. Use Jira wiki markup instead so the pasted result
actually looks like a formatted ticket:

| Element | Jira wiki markup |
|---|---|
| Heading | `h2. Requirement` |
| Bold | `*bold text*` |
| Italic | `_italic text_` |
| Bullet list | `* item` |
| Numbered list | `# item` |
| Table row | `\|\|Header 1\|\|Header 2\|\|` (header), `\|cell 1\|cell 2\|` (data) |
| Code | `{code}...{code}` |

Full reference (colors, panels, links, etc.) is in `references/jira-wiki-markup.md` — check
it if the ticket needs something beyond the basics above.

Save the result as a `.md` file inside a `.tickets/` folder in the current project (create
the folder if it doesn't exist). Name the file from the ticket subject, kebab-case, e.g.
`.tickets/vip-discount-threshold-update.md`. Even though the file extension is `.md`, the
*content* is Jira wiki markup, not markdown — this is intentional so a user can select-all
and paste it straight into Jira and see it render, not so it renders nicely on GitHub.

Use this skeleton (omit AS-IS per the rule in step 3 when there's no prior behavior):

```
h2. Requirement

<paragraph>

h2. Rule

h3. AS-IS
* ...

h3. TO-BE
# Rule 1: ...
# Rule 2: ...

h2. AC

||#||Given||When||Then||
|1|...|...|...|
|2|...|...|...|
```

### 6. Confirm before wrapping up

Show the user the file path and a short summary of what you assumed (if anything wasn't
100% explicit). If you had to make a judgment call rather than ask, say so — it's cheap for
the user to correct one line now versus discovering it wrong after the ticket is filed.

## Relationship to the `jira` skill

This skill only *drafts* ticket content into a local file — it never calls Jira MCP tools
to create or update a real ticket, since ticket creation policy and required fields vary per
project. If the user wants to actually file the drafted ticket, tell them to use the `jira`
skill's ticket-creation workflow (if available) or paste the generated file into Jira
manually.
