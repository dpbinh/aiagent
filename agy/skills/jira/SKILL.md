---
name: jira
description: >
  View, search, and inspect Jira tickets using the Jira MCP tools against https://sd.homecredit.vn/.
  Use this skill whenever the user mentions Jira tickets, wants to view or look up a ticket,
  check ticket status, read ticket details or comments, search for issues, or references a ticket key
  like SAL-1234. Also trigger when the user says "ticket", "tickets", "jira", "my tickets",
  "in progress", "sprint", "show me the ticket", "what's the status of", or any mention of
  Jira workflows. Even when the user just pastes a ticket key with no other context, this skill
  should activate. If the user says "check the ticket from my branch", auto-detect the key from
  the current git branch name.
---

# Jira Ticket Viewer

This skill lets you view, search, and inspect Jira tickets from the Home Credit Jira instance at `https://sd.homecredit.vn/`.

## Jira Instance

- **Base URL**: `https://sd.homecredit.vn`
- **Ticket link format**: `https://sd.homecredit.vn/browse/{TICKET_KEY}`

## Available MCP Tools

You have three read-only Jira MCP tools. Always use these directly — never try to call the Jira REST API manually.

| Tool | Purpose | Key Parameter |
|---|---|---|
| `jira-readonly-get_issue` | Get full details of a single ticket | `issue_key` (e.g. `SAL-1234`) |
| `jira-readonly-get_comments` | Get comments on a ticket | `issue_key`, optional `limit` (default 20) |
| `jira-readonly-search_issues` | Search tickets via JQL | `jql` query string, optional `limit` (default 20) |

## Workflow

### 1. Determine the ticket key

The user might provide the ticket key explicitly, or you may need to detect it:

- **Explicit key**: User says "show me SAL-1234" or "check ticket CAS-567" → use that key directly.
- **From branch name**: User says "check the ticket from my branch" or doesn't specify a key → run `git branch --show-current` to get the branch name, then extract the ticket key using the pattern `[A-Z]+-\d+` (e.g. `SAL-1234-fix-login` → `SAL-1234`). If no match is found, ask the user for the key.
- **From user mention**: User says "my ticket" or "the ticket I'm working on" → try the branch name approach first.

### 2. Fetch ticket data

Based on what the user asked for:

- **View ticket details**: Call `jira-readonly-get_issue` with the ticket key.
- **View comments**: Call `jira-readonly-get_comments` with the ticket key. If the user asked for "the ticket" generically, fetch both details and comments in parallel.
- **Search tickets**: Call `jira-readonly-search_issues` with the user's query translated to JQL.

When the user asks to "view" or "show" a ticket without being specific, fetch **both** the issue details and comments (up to 10) in parallel — they usually want the full picture.

### 3. Format the output

Present the ticket information in a clean, readable format:

**For a single ticket:**

```
## [{KEY}] {Summary}
🔗 https://sd.homecredit.vn/browse/{KEY}

| Field       | Value              |
|-------------|---------------------|
| Status      | {status}           |
| Type        | {issue type}       |
| Priority    | {priority}         |
| Assignee    | {assignee}         |
| Reporter    | {reporter}         |
| Sprint      | {sprint if any}    |
| Created     | {created date}     |
| Updated     | {updated date}     |

### Description
{description text}

### Comments ({count})
**{author}** — {date}:
> {comment body}
```

**For search results:**

```
## Search Results: {JQL or description}

| Key | Summary | Status | Assignee | Updated |
|-----|---------|--------|----------|---------|
| [SAL-1234](https://sd.homecredit.vn/browse/SAL-1234) | Fix login bug | In Progress | John | 2026-05-20 |
| ... | ... | ... | ... | ... |

Found {N} tickets.
```

### 4. Common JQL translations

When the user asks in natural language, translate to JQL:

| User says | JQL |
|---|---|
| "my tickets" / "assigned to me" | `assignee = currentUser() ORDER BY updated DESC` |
| "my in-progress tickets" | `assignee = currentUser() AND status = "In Progress" ORDER BY updated DESC` |
| "open tickets in SAL" | `project = SAL AND status != Done ORDER BY updated DESC` |
| "tickets updated today" | `updated >= startOfDay() ORDER BY updated DESC` |
| "bugs in current sprint" | `type = Bug AND sprint in openSprints() ORDER BY priority DESC` |
| "tickets I reported" | `reporter = currentUser() ORDER BY created DESC` |

For anything more complex, construct the JQL based on the user's intent and the fields they mention. If unsure about the exact JQL syntax for their request, make your best attempt — the MCP tool will return an error if the JQL is invalid, and you can adjust.

## Important Notes

- Always include the clickable link `https://sd.homecredit.vn/browse/{KEY}` when displaying a ticket.
- The MCP tools are **read-only** — you cannot create, update, or transition tickets through them. If the user asks to modify a ticket, let them know this isn't supported and suggest they use the Jira web interface at the link above.
- When displaying descriptions or comments that contain Jira markup (wiki notation), do your best to render it as readable markdown.
- If a ticket key is not found, suggest the user double-check the key or search for it by summary.
