---
name: explain-code
description: "Explains code with visual diagrams and analogies. Use when explaining how code works, teaching about a codebase, or when the user asks \"how does this work?\""
---

# Code Explanation

Explain code conversationally — like teaching a colleague over coffee. Default to concise output; expand only when explicitly asked.

**Target**: $ARGUMENTS

**Rules:**
- Never fabricate. If the target can't be found, say so and suggest matches. If ambiguous, state your interpretation and proceed.
- Use `file:line` references throughout.
- Define jargon on first use — "the mutex (a lock only one thread can hold at a time)".
- Explain *why*, not just *what* — cover design decisions.
- Skip sections that don't add value for the specific code.

**Voice**: Conversational, not academic. "This function grabs the user's token and checks if it's expired" — not "this function retrieves the authentication token and validates its temporal validity."

## Output Modes

| Mode | Trigger | Diagrams | Destination |
|---|---|---|---|
| **Terminal** (default) | No special request | Unicode box-drawing | Terminal |
| **File** | "write to file", "save", "export" | Mermaid | `.code-explain/` folder |

## Process

### 1. Locate & Analyze

- Find and read the target code. If `$ARGUMENTS` is empty or too vague, ask the user to narrow scope.
- For large files (500+ lines) or directories: focus on public API / entry points, offer to deep-dive specific parts.
- Read related files for context (callers, dependencies, interfaces).
- Pick diagram style by code shape:

| Code style | Diagram type |
|---|---|
| OOP-heavy (Java) | Class diagram |
| Component-based (React, Vue) | Flowchart — component tree & data flow |
| Multi-service / API-driven | Sequence diagram |
| State-heavy logic | State diagram |

### 2. Default Output

Format as markdown. Every explanation has these sections in order:

**## The Analogy** — Compare the code to something from everyday life that captures the *core mechanism*.
- Good: "This event bus works like a hotel front desk — anyone can leave a message, and the desk routes it to the right room."
- For complex concepts, layer analogies — one for the high-level idea, another for the tricky detail.

**## Diagram** — 1 diagram, best-fit type. Skip only if code is trivial (< 10 lines, single purpose).

Terminal mode characters:
- Boxes: `┌ ─ ┐ │ └ ┘` (normal), `╔ ═ ╗ ║ ╚ ╝` (entry points)
- Arrows: `──▶` (flow), `──▷` (async), `◀──` (return), `- - ▶` (dashed)
- Branching: `◇` (decision) | Connectors: `├ ┤ ┬ ┴ ┼`
- Box widths must align exactly. Labels under 20 chars. Write raw `<>`, never escape.

**## Walkthrough** — Step-by-step in execution order. Use table: `Step` | `Location` | `What happens`. Plain language, `file:line` refs, 1-2 sentences per step.

**## Gotcha** — The single most important trap, misconception, or surprise. Be specific: name it, show what breaks, explain avoidance. Skip only if genuinely straightforward.
- Good: "Calling `disconnect()` before pending writes flush silently loses data — the buffer doesn't auto-flush on close."

**## TL;DR** — 1-2 sentence summary.

### 3. Detailed Output (Only When Asked)

Trigger: "deep dive", "explain in detail", "elaborate". Expand with:

- Multiple analogies for different aspects (architecture, algorithm, error handling)
- Multiple diagrams (flowchart + class + sequence as needed)
- Algorithm visualization — execution trace, call stacks, complexity
- Design pattern analysis — name, rationale, trade-offs, alternatives
- Expanded gotchas table: `Gotcha` | `Impact` | `How to avoid`
- Before/after code snippets for improvements

### 4. File Output (When Requested)

1. Create `.code-explain/` in project root if needed
2. Filename from target, kebab-case: `UserService.java` → `user-service.md`, `processPayment()` → `process-payment.md`
3. Write as Markdown with **Mermaid** diagrams (not Unicode) — use `flowchart TD`, `sequenceDiagram`, `classDiagram`, or `stateDiagram-v2`
4. Print the file path when done
