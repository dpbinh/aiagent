---
name: exact-design-to-code
description: Implement pixel-accurate HTML, CSS, Tailwind, or React/Next.js UI strictly from a provided design source (image, screenshot, PDF mockup, Figma link/MCP/JSON, design spec/tokens, or reference HTML/CSS) without guessing, improvising, or inventing unrequested UI. Use this skill whenever the user supplies a design file or specification and asks to build, slice, convert, or replicate it in code—even if they only say "code this design", "convert this screenshot to HTML/CSS", "build this Figma frame", or "turn this mockup into a React component". Prefer this skill over creative design skills whenever an existing design is the source of truth.
---

# Exact Design to Code

Translate a provided design file into HTML/CSS (or the project's frontend stack) with strict 1-to-1 visual and structural fidelity. When a design already exists, unrequested "improvements", approximated spacing, or invented UI states are bugs—not helpfulness.

## Core Principles

1. **Zero Invention**: Render only the elements, copy, layout structure, borders, shadows, and states that are visibly present or explicitly specified in the design source. Do not add decorative gradients, hover animations, extra icons, helper text, or "nicer" layouts that are not in the design.
2. **Zero Silent Guessing**: Extract exact values from the source. Never quietly substitute "close enough" defaults (for example, using Tailwind `p-4` when the spec says `18px`, or guessing `#666` instead of extracting `#5C6470`). When a required detail cannot be determined reliably from the source, **stop and ask the user** instead of guessing. If the user explicitly asks you to proceed despite missing specs, use clearly marked placeholders and list every unverified item in the Fidelity Report.
3. **Stack Fidelity**: Match the active project's tech stack (plain HTML/CSS, SCSS, React/Next.js + Tailwind CSS, etc.).
   - In **plain CSS/SCSS**: define CSS custom properties for the extracted colors, typography, and spacing so every value traces directly to the design.
   - In **Tailwind CSS**: use project theme tokens only when their resolved value matches the design **exactly**; otherwise use exact arbitrary values (`text-[#1E293B]`, `p-[18px]`, `gap-[14px]`, `rounded-[10px]`, `leading-[1.35]`). Never round to the nearest Tailwind scale step.

## Workflow

Follow these four phases in order. Do not skip Phase 1 or Phase 2 and jump straight into writing code.

### Phase 1: Inspect & Extract Design Inventory

Thoroughly inspect the entire design source before writing any markup or styles. Read `references/source-extraction-guide.md` for format-specific extraction tactics (Image/PDF, Figma/MCP/JSON, Design Specs/Tokens, Reference HTML/CSS).

Produce a concise internal (or visible, when helpful) **Design Inventory** covering:
- **Layout & Geometry**: viewport/container width, grid/flex structure, column counts, alignment, fixed vs. fluid widths, stacking/z-index.
- **Colors**: exact hex/rgb/rgba/gradient values for page background, surfaces, text, borders, badges, and buttons.
- **Typography**: exact font families, sizes, weights, line-heights, letter-spacing, and text transforms.
- **Spacing & Sizing**: exact padding, margin, gaps, component heights/widths, and icon sizes.
- **Surfaces & Effects**: border widths/styles/colors, border-radius per corner, box-shadows, opacity, backdrop filters.
- **Exact Copy**: verbatim strings, casing, numbers, punctuation, and line breaks. Never paraphrase or invent copy.
- **Assets & Icons**: exact SVG paths, image files, dimensions, aspect ratios, and object-fit behavior.

### Phase 2: Gap Check (Ask Before Guessing)

Before coding, identify anything missing or ambiguous in the design source:
- **Unreadable or missing specs**: e.g., an image with no font specification, cropped/low-resolution area, ambiguous gradient stops, or conflicting numbers between a spec doc and a mockup.
- **Unspecified states or viewports**: e.g., only a desktop mockup is provided, with no mobile layout, hover/focus/active states, error states, or empty states.
- **Missing binary/vector assets**: e.g., custom illustrations, logos, or photography not supplied as files.

**How to handle gaps:**
- If critical specs are missing and the user has **not** already instructed you to proceed with placeholders/best-effort, **pause before implementing**, list the exact missing items concisely, and ask the user to confirm or supply them.
- Do **not** silently invent mobile breakpoints, dark mode, hover transitions, or replacement icons.
- If the user asks you to proceed despite gaps (or in non-interactive execution where asking is impossible), implement every specified detail exactly, use explicit dimension-matched placeholders for missing assets, add a brief `/* UNSPECIFIED IN DESIGN: <reason> */` comment on any unavoidable fallback, and report every gap clearly in Phase 4.

### Phase 3: Faithfully Implement

Translate the Design Inventory 1-to-1 into code:
- Use clean, semantic HTML (or JSX matching the project's conventions) that mirrors the design's exact visual hierarchy.
- Apply every extracted measurement, color, typography property, border, radius, and shadow verbatim.
- Preserve exact text content—including capitalization, symbols, and formatting.
- For missing assets when proceeding with placeholders, render a neutral container with the exact width, height, and aspect ratio from the design (e.g., an explicit labeled placeholder box or `data-missing-asset` attribute) rather than inserting emojis or unrelated icons.
- Avoid global CSS resets or framework defaults that unintentionally alter typography, margins, or box-sizing unless explicitly accounted for (always set `box-sizing: border-box` so padding and borders match design box dimensions).

### Phase 4: Fidelity Audit & Report

Before finishing, audit the generated code line-by-line against the Design Inventory:
1. **Completeness**: Every visible element in the design is present; zero unrequested elements were added.
2. **Exactness**: Every color, font property, spacing value, radius, border, and shadow matches the extracted spec with zero silent approximations.
3. **Copy**: Every text string matches verbatim.
4. **Visual Check (when tools allow)**: If a browser or screenshot preview tool is available, render the output at the design's exact viewport width and compare visually against the source design. Fix any discrepancy before concluding.

Always end your response with a concise **Fidelity Report** using this structure:

```markdown
## Fidelity Report
- **Source analyzed**: <file(s) / format>
- **Target stack**: <HTML/CSS, React + Tailwind, etc.>
- **Exact specs applied**: <brief summary of key verified tokens: container width, colors, fonts, spacing>
- **Unspecified / Missing from design**: <bulleted list of any gaps, placeholders, or assumptions—or "None; all values were explicitly present in the design source.">
```
