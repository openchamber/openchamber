## `packages/nsh/harness/Harness.tsx`

```tsx
import { ReviewerPersonFixture } from "./fixtures/reviewer-chip";
  ["reviewer-chip", ReviewerPersonFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ReviewerPersonFixture } from "./reviewer-chip";
  ["reviewer-chip", ReviewerPersonFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/references/ReviewerChip.tsx": {
      "module": "src/ui/reviewer-chip.tsx",
      "exports": {
        "ReviewerPerson": "ReviewerPerson",
        "ReviewerState": "ReviewerState"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "time",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_time from "./time.svg";
  "time": icon_time,
```

## `packages/nsh/theme/derived.json`

Regenerate `packages/nsh/theme/themes/*.theme.json` with the theme codegen after applying these expressions.

```json
    "reviewer-success": "color-mix(in srgb, var(--status-success) 16%, transparent)",
    "reviewer-error": "color-mix(in srgb, var(--status-error) 16%, transparent)",
    "reviewer-info": "color-mix(in srgb, var(--status-info) 16%, transparent)",
    "reviewer-muted": "color-mix(in srgb, var(--muted-foreground) 16%, transparent)",
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Reviewer chip | `references/ReviewerChip.tsx` | `src/ui/reviewer-chip.tsx`: reviewer names and avatars, initials after an image error, and all review states with translated labels | Native images have no equivalent of `loading="lazy"`. URLs outside the app's network grants show the initial. The desktop tooltip uses NSH's tooltip style, and the status mark carries the screen-reader label. `data-reviewer-state` is a DOM attribute only. |
```

## Lifted props

`avatarBroken?: boolean` on `ReviewerPerson` and `ReviewerState` carries `broken` from `@/hooks/useAvatarImage`. With the prop omitted, native `Image.onError` shows the initial for the failed URL. A new URL starts with its image.

## Fixture measurement

Chromium's `title` tooltip is browser chrome. The hover script targets the chip on both sides; the behavior test checks the native tooltip text. The reference fixture wraps the existing `sr-only` text in a `display: contents` span so the layout dump excludes its clipped box while the text remains available to screen readers.
