# highlighted-code registration

## packages/nsh/harness/Harness.tsx

```tsx
import { HighlightedCodeFixture } from "./fixtures/highlighted-code";
```

```tsx
  ["highlighted-code", HighlightedCodeFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { HighlightedCodeFixture } from "./highlighted-code";
```

```ts
  ["highlighted-code", HighlightedCodeFixture],
```

## packages/nsh/ui-units.json

```json
    "components/code/HighlightedCode.tsx": {
      "module": "src/ui/highlighted-code.tsx",
      "exports": {
        "HighlightedCode": "HighlightedCode"
      }
    },
```

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| HighlightedCode (`components/code/HighlightedCode.tsx`) | `src/ui/highlighted-code.tsx` | The code is one `codeBlock` of NSH's `TextView` (`nsh/base`), highlighted natively by its language, instead of `highlightedCode.ts`'s HTML (not admitted; the wave keeps a second JS highlighter out). An unknown or empty language shows plain code, as React's `plainHtml` fallback does. The token colors are `TextView`'s built-in palette, not `getMarkdownSyntaxVars(currentTheme)`'s CSS variables; the box keeps `bg-syntax-background` and `text-syntax-foreground`. `style` is a `ViewStyle` and `codeStyle` a `TextStyle` on the code (`styles.codeBlockCode`) instead of CSS properties. Line endings: `\r\n` and `\r` become `\n` unless `preserveLineEndings`, as the HTML parser does with React's `innerHTML`; one final line break is dropped, as a `<pre>` does not show it. The code is selectable. |
```

## Lifted props

None. `useThemeSystem` (not admitted) gave React only the syntax CSS variables, which NSH's theme tokens and `TextView` palette replace.

## Needs from other units

- None. If the verification batch finds `TextView`'s palette differs from `getMarkdownSyntaxVars`, the fix is a theme mapping of the code-block palette to the `syntax-*` tokens, not this unit.
