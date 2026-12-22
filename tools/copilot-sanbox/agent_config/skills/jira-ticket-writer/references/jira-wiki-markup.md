# Jira Wiki Markup Reference

Jira's classic description/comment editor uses its own wiki markup, not GitHub-flavored
markdown. The basics (headings, bold, tables) are already in SKILL.md — this file covers
the rest, for tickets that need more than the standard Requirement/Rule/AC skeleton.

## Text formatting

| Result | Markup |
|---|---|
| Bold | `*bold*` |
| Italic | `_italic_` |
| Strikethrough | `-strikethrough-` |
| Monospace | `{{monospace}}` |
| Superscript | `^superscript^` |
| Subscript | `~subscript~` |
| Citation | `??citation??` |

## Headings

```
h1. Biggest heading
h2. Section heading (used for Requirement / Rule / AC)
h3. Sub-section heading (used for AS-IS / TO-BE)
h4. Smaller still
```

## Lists

```
* bullet level 1
** bullet level 2

# numbered level 1
## numbered level 2
```

Mixing bullets and numbers in the same list block doesn't nest cleanly in Jira — keep a
list either all `*` or all `#`.

## Links

```
[Display text|https://example.com]
[SAL-1234]          -- auto-links to the ticket if it exists in the same instance
```

## Tables

```
||Header 1||Header 2||Header 3||
|cell|cell|cell|
|cell|cell|cell|
```

Every header cell needs double pipes (`||`); data rows use single pipes (`|`). This is the
most common mistake when writing AC tables — a single `|` on the header row will silently
break the table rendering.

## Code / preformatted blocks

```
{code:java}
public void example() { ... }
{code}
```

Use `{noformat}...{noformat}` instead of `{code}` when you just want literal text preserved
without syntax highlighting (e.g. pasting a log line or a raw JSON payload).

## Panels / callouts

```
{panel:title=Note|borderColor=#ccc|titleBGColor=#f0f0f0}
Free-form panel content.
{panel}
```

Useful for a "Notes" or "Out of scope" callout at the end of a ticket, but don't overuse —
most tickets only need Requirement/Rule/AC and adding extra panels dilutes the structure the
rest of the team expects.

## Colors

```
{color:red}important text{color}
```

## Things that do NOT work in Jira wiki markup

- GitHub-style `##` headings, `**bold**`, or `|table|` pipes without `||` headers — these
  render as literal characters, not formatting.
- Nested tables — not supported; flatten into one table or split into multiple.
- HTML tags — mostly stripped or ignored depending on Jira configuration.
