## `packages/nsh/harness/Harness.tsx`

```
import { ToolPartDiffPreviewFixture } from "./fixtures/tool-part-diff-preview";
  ["tool-part-diff-preview", ToolPartDiffPreviewFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```
import { ToolPartDiffPreviewFixture } from "./tool-part-diff-preview";
  ["tool-part-diff-preview", ToolPartDiffPreviewFixture],
```

## `packages/nsh/ui-units.json`

```
    "components/chat/message/parts/ToolPartDiffPreview.tsx": {
      "module": "src/ui/tool-part-diff-preview.tsx",
      "exports": {
        "default": "default"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```
| Tool part diff preview | `packages/ui/src/components/chat/message/parts/ToolPartDiffPreview.tsx` | `src/ui/tool-part-diff-preview.tsx` | Pierre's browser renderer and highlighter provide rows and runs through `patchDiff`; without a current result the native `PatchDiff` draws the patch, and a patch it cannot draw uses `PlainDiffFallback`. There are no direct React tests. |
```

## `packages/nsh/theme/derived.json`

```
    "tool-diff-bg": "color-mix(in srgb, var(--surface-foreground) var(--oc-tile-tone), var(--oc-chat-background))",
    "tool-diff-empty": { "light": "white", "dark": "black" },
    "tool-diff-number": "color-mix(in lab, var(--syntax-foreground) 65%, color-mix(in srgb, var(--surface-foreground) var(--oc-tile-tone), var(--oc-chat-background)))",
    "tool-diff-addition": { "light": "#1f8a36", "dark": "#4d934e" },
    "tool-diff-deletion": { "light": "#c4413b", "dark": "#e0605c" },
    "tool-diff-addition-row": {
      "light": "color-mix(in lab, color-mix(in srgb, var(--surface-foreground) var(--oc-tile-tone), var(--oc-chat-background)) 91%, #1f8a36)",
      "dark": "color-mix(in lab, color-mix(in srgb, var(--surface-foreground) var(--oc-tile-tone), var(--oc-chat-background)) 90%, #4d934e)"
    },
    "tool-diff-deletion-row": {
      "light": "color-mix(in lab, color-mix(in srgb, var(--surface-foreground) var(--oc-tile-tone), var(--oc-chat-background)) 94%, #c4413b)",
      "dark": "color-mix(in lab, color-mix(in srgb, var(--surface-foreground) var(--oc-tile-tone), var(--oc-chat-background)) 91.5%, #e0605c)"
    },
    "tool-diff-addition-gutter": {
      "light": "color-mix(in lab, color-mix(in srgb, var(--surface-foreground) var(--oc-tile-tone), var(--oc-chat-background)) 88%, #1f8a36)",
      "dark": "color-mix(in lab, color-mix(in srgb, var(--surface-foreground) var(--oc-tile-tone), var(--oc-chat-background)) 87%, #4d934e)"
    },
    "tool-diff-deletion-gutter": {
      "light": "color-mix(in lab, color-mix(in srgb, var(--surface-foreground) var(--oc-tile-tone), var(--oc-chat-background)) 92%, #c4413b)",
      "dark": "color-mix(in lab, color-mix(in srgb, var(--surface-foreground) var(--oc-tile-tone), var(--oc-chat-background)) 89%, #e0605c)"
    },
    "tool-diff-addition-emphasis": { "light": "rgb(31 138 54 / 0.1)", "dark": "rgb(77 147 78 / 0.14)" },
    "tool-diff-deletion-emphasis": { "light": "rgb(196 65 59 / 0.1)", "dark": "rgb(224 96 92 / 0.14)" },
    "tool-diff-buffer": {
      "light": "color-mix(in lab, color-mix(in srgb, var(--surface-foreground) var(--oc-tile-tone), var(--oc-chat-background)) 92%, black)",
      "dark": "color-mix(in lab, color-mix(in srgb, var(--surface-foreground) var(--oc-tile-tone), var(--oc-chat-background)) 92%, white)"
    },
    "tool-diff-buffer-gutter": {
      "light": "color-mix(in lab, color-mix(in lab, color-mix(in srgb, var(--surface-foreground) var(--oc-tile-tone), var(--oc-chat-background)) 98.5%, black) 90%, color-mix(in srgb, var(--surface-foreground) var(--oc-tile-tone), var(--oc-chat-background)))",
      "dark": "color-mix(in lab, color-mix(in lab, color-mix(in srgb, var(--surface-foreground) var(--oc-tile-tone), var(--oc-chat-background)) 92.5%, white) 45%, color-mix(in srgb, var(--surface-foreground) var(--oc-tile-tone), var(--oc-chat-background)))"
    },
```

## `packages/nsh/theme/themes/openchamber.theme.json`

```
      "tool-diff-bg": "#f4f3f1ff",
      "tool-diff-empty": "#ffffffff",
      "tool-diff-number": "#676662ff",
      "tool-diff-addition": "#1f8a36ff",
      "tool-diff-deletion": "#c4413bff",
      "tool-diff-addition-row": "#e3eae0ff",
      "tool-diff-deletion-row": "#f4e9e5ff",
      "tool-diff-addition-gutter": "#dde7daff",
      "tool-diff-deletion-gutter": "#f3e5e1ff",
      "tool-diff-addition-emphasis": "#1f8a361a",
      "tool-diff-deletion-emphasis": "#c4413b1a",
      "tool-diff-buffer": "#dededcff",
      "tool-diff-buffer-gutter": "#f1f0eeff",
      "tool-diff-bg": "#191514ff",
      "tool-diff-empty": "#000000ff",
      "tool-diff-number": "#9a968fff",
      "tool-diff-addition": "#4d934eff",
      "tool-diff-deletion": "#e0605cff",
      "tool-diff-addition-row": "#1e211aff",
      "tool-diff-deletion-row": "#271c1aff",
      "tool-diff-addition-gutter": "#20241cff",
      "tool-diff-deletion-gutter": "#2c1e1bff",
      "tool-diff-addition-emphasis": "#4d934e24",
      "tool-diff-deletion-emphasis": "#e0605c24",
      "tool-diff-buffer": "#272423ff",
      "tool-diff-buffer-gutter": "#1f1c1bff",
```

## Lifted props

- `patchDiff` carries the resolved `@pierre/diffs/react` `PatchDiff` result for the exact patch and mode. It holds the chosen columns, display rows, line numbers, metadata labels and token runs. The token runs also carry the output of `@/lib/shiki/appThemeRegistry` and `@/lib/shiki/diffsHighlighter` for the active theme from `@/contexts/useThemeSystem`. Pierre names, JavaScript highlighters and CSS do not run in NSH. The native canvas uses the OpenChamber theme tokens.
- `editorCodeMetrics` carries the font size and line height returned by `@/lib/editorCodeMetrics`. Omit it for the default desktop size of 12/20. Pass `null` for the React touch metrics of 12/24.

## Needs from other units

- `PlainDiffFallback` uses its fixed 12/18 typography. It needs to accept inherited editor code metrics to match React when the rich preview fails at a custom editor font size.
- `diff-view-toggle` supplies the type-only `DiffViewMode` import.

## Reference capture

The unit dump looks up test IDs in the light DOM. The React fixture assigns Pierre's real `<pre>` to a slot and scopes Pierre's own styles to that host so the dump can find the rendered rows. Partial patches have no file loader, so the separator label changes color on hover and has no expansion control.
