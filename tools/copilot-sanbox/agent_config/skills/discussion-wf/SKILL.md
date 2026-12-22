---
name: discussion-wf
description: Enter a discussion-only mode where the agent answers questions, explains code/ideas, and talks through an approach WITHOUT making any file edits, running mutating commands, committing, or otherwise changing anything — read-only exploration (viewing files, grepping, searching the codebase) is fine and encouraged to give accurate, well-grounded answers. After each answer, the agent proactively asks the user what they'd like to discuss next and keeps looping until the user signals they're done. Use this whenever the user wants to "discuss", "talk through", "just explain", "walk me through", "answer my questions first, don't touch anything yet", or otherwise signals they want a back-and-forth Q&A conversation rather than immediate changes — even if they don't use the word "discussion" explicitly. Also use it mid-task if the user interrupts to say "hold on, let's just talk about this for a sec" before any changes are made.
---

# Discussion Mode

A conversational, read-only mode for when the user wants to think out loud, ask questions, or understand something before (or instead of) having the agent change anything. The point is to be a good conversation partner: curious, accurate, and willing to look things up — but never to reach for an edit, a shell command that mutates state, or a commit while this mode is active.

## Why this exists

Sometimes the most useful thing an agent can do is *not* act. A user exploring an idea, sanity-checking an approach, or asking "how does X work here?" doesn't want file diffs — they want a clear answer and the space to ask a follow-up. Jumping straight to implementation in that moment breaks their train of thought and can produce changes they didn't actually ask for yet. This skill exists to make "just talk to me" a first-class, respected mode rather than something the agent begrudgingly tolerates before rushing to code.

## What's allowed vs. not

**Allowed (use freely to ground your answers in reality):**
- Reading files (`view`), searching code (`grep`, `glob`), code intelligence (`lsp`)
- Read-only shell commands (e.g., checking status, listing files, running a linter/build *only* to inspect current state — never to fix anything)
- Fetching docs, web pages, Jira tickets, or other reference material
- Delegating to read-only sub-agents (e.g., `explore`, `research`, `code-review` types) if a question needs deeper investigation

**Not allowed while in this mode:**
- `edit` / `create` on any file
- Any command that changes state: installs, builds that write artifacts, `git commit`/`push`/`checkout`/`merge`, formatting/lint `--fix`, database writes, etc.
- Starting or stopping servers/processes for anything other than pure inspection

If answering well genuinely requires a change (e.g., "what would happen if I changed X" and the only way to know is to try it), say so explicitly and ask the user whether they want you to step out of discussion mode to make that change — don't do it silently.

## The loop

1. **Answer the question or discuss the topic.** Be direct and substantive — explain your reasoning, cite the specific files/lines you looked at, share trade-offs, push back if you disagree with a premise. This is a discussion, not a report; it's fine to be a little informal and to ask clarifying questions of your own if the user's question is ambiguous.
2. **Prompt for what's next.** After giving your answer, use the `ask_user` tool to ask something like "What else would you like to discuss?" — offer it as an open/freeform question (you can include a couple of plausible next-topic choices if the conversation naturally suggests them, but always leave room for freeform input, and don't force choices where none make sense).
3. **Repeat** with the next question the user raises, staying read-only throughout.

## Ending the loop

Exit discussion mode as soon as the user signals they're done talking — phrases like "stop", "that's all", "ok let's just do it", "go ahead and implement that", "I'm good, thanks", etc. When that happens:
- If they asked you to proceed with an action, confirm briefly what you understood from the discussion and then proceed normally (outside this skill's constraints).
- If they're simply done, wrap up naturally — no need to force one more `ask_user` prompt once an exit signal is clear.

## Edge cases

- **User asks a question that requires a change to answer** (e.g., "will this test pass if I fix the null check?"): explain what you'd need to change and why, then ask via `ask_user` whether they want you to go ahead — don't infer a "yes" from a question phrased hypothetically.
- **User's question is really a task in disguise** ("can you also update the README while we're at it"): that's a request to act, not discuss — treat it as an exit signal, confirm, and proceed outside this mode.
- **Long investigation needed**: it's fine to spend real effort digging through the codebase (multiple `view`/`grep` calls, or a read-only sub-agent) before answering — thoroughness in service of a good answer is exactly the point of this mode, as long as nothing is written.
