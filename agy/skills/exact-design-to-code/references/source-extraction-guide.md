# Source Extraction Guide

Use the extraction procedure matching the design format(s) provided by the user. When multiple sources are provided (e.g., an image mockup plus a JSON token file), cross-check them; if they conflict, flag the conflict to the user instead of choosing arbitrarily.

## 1. Raster Images (PNG, JPG, WebP) & PDF Mockups

Visual eyeballing alone is error-prone for hex colors and pixel spacing. Combine careful visual inspection with programmatic measurement whenever shell/Python tools are available:

- **Dimensions & Aspect Ratios**: Read the image's natural pixel dimensions (and account for `@2x`/`@3x` retina exports if evident—ask the user if the scale factor is ambiguous).
- **Exact Color Sampling**: When Python (`PIL`/`Pillow`) or an image inspection command is available, sample exact RGB/hex values at specific coordinates (backgrounds, text, borders, buttons) instead of guessing hex codes by eye.
- **Measurement**: Measure container widths, element bounding boxes, padding, and gaps from pixel coordinates where possible.
- **What cannot be guaranteed from a flat image**:
  - Exact font family name (especially custom or similar sans-serifs like Inter vs. Plus Jakarta Sans vs. SF Pro)
  - Exact box-shadow blur/spread values or CSS backdrop filters
  - Responsive behavior at other screen widths
  - Interactive states (hover, focus, active, disabled)
  - Vector SVG paths for custom icons/illustrations
  - Flag these in Phase 2 (Gap Check) rather than silently guessing.

## 2. Figma (Link, Figma MCP, or JSON Export)

Figma node data is the highest-fidelity source—treat its exact numeric and color properties as ground truth:

- **Layout**: Read `layoutMode` (`HORIZONTAL` → `flex-direction: row`, `VERTICAL` → `flex-direction: column`), `primaryAxisAlignItems`, `counterAxisAlignItems`, `itemSpacing` (`gap`), and `paddingTop/Right/Bottom/Left`.
- **Dimensions**: Read `absoluteBoundingBox` (`width`, `height`) and sizing modes (`FIXED`, `HUG`, `FILL`).
- **Colors**: Convert Figma's 0–1 RGBA floats accurately (`Math.round(c * 255)`) to exact hex or `rgba()`. Preserve opacity and linear/radial gradient angles and stop positions.
- **Typography**: Extract `fontFamily`, `fontSize`, `fontWeight`, `lineHeightPx` (or `lineHeightPercentFontSize`), `letterSpacing`, `textAlignHorizontal`, and `textCase`.
- **Borders & Effects**: Extract `strokes`, `strokeWeight`, `strokeAlign` (note: Figma `INSIDE` stroke corresponds to `box-sizing: border-box` or inset box-shadow), `cornerRadius` / `rectangleCornerRadii`, and `effects` (`DROP_SHADOW`, `INNER_SHADOW`, `LAYER_BLUR`, `BACKGROUND_BLUR`).
- **Text**: Copy `characters` verbatim, including line breaks and mixed-style character ranges (`characterStyleOverrides`).

## 3. Design Specs & Tokens (JSON, CSS Variables, Zeplin, Markdown Docs)

- Extract every token and rule directly into the Design Inventory without renaming or altering values.
- Preserve exact units (`px`, `rem`, `%`, `em`, `vh`) as specified; do not convert `px` to `rem` unless the project convention explicitly requires it and the root font size is confirmed.
- If a spec defines component variants or states, implement only the variants/states requested and documented.
- If a spec omits a property needed for layout (for example, lists padding and colors for a card but not its max-width or gap between cards), flag it in Phase 2 instead of inventing a value.

## 4. Reference HTML/CSS Conversion

When converting existing HTML/CSS to another stack (for example, static HTML/CSS → React + Tailwind CSS, or legacy CSS → modern CSS Modules):

- Audit **every** CSS rule, pseudo-element (`::before`, `::after`), pseudo-class (`:hover`, `:focus`, `:nth-child`), media query, `@font-face`, and CSS custom property in the reference files.
- Account for CSS cascade, inheritance, and specificity so no inherited `color`, `font-family`, `line-height`, or `letter-spacing` is accidentally lost during conversion.
- When translating to Tailwind CSS, map exact values (`padding: 18px 24px` → `py-[18px] px-[24px]`, `color: #2B3445` → `text-[#2B3445]`) rather than approximating to nearby Tailwind utilities.
- Preserve exact DOM semantics, ARIA attributes, and text content unless the user explicitly asks to refactor them.
