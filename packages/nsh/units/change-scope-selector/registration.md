## packages/nsh/harness/Harness.tsx

```tsx
import { ChangeScopeSelectorFixture } from "./fixtures/change-scope-selector";
  ["change-scope-selector", ChangeScopeSelectorFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ChangeScopeSelectorFixture } from "./change-scope-selector";
  ["change-scope-selector", ChangeScopeSelectorFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/ChangeScopeSelector.tsx": {
      "module": "src/ui/change-scope-selector.tsx",
      "exports": {
        "ChangeScopeSelector": "ChangeScopeSelector"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Change scope selector | `views/ChangeScopeSelector.tsx` | `src/ui/change-scope-selector.tsx` | The toolbars pass `hideTriggerCount` in place of their CSS ancestor attributes. The selector uses native menu items for the two-column radio rows. |
```

## Lifted props

- `hideTriggerCount?: boolean`: the result of `views/git/gitPanelHeaderFit.ts` or `views/useDiffToolbarFit.ts` that `packages/ui/src/index.css` reads from `data-git-header-scope-short` or `data-diff-toolbar-compact`. It defaults to showing the count when known. Popups keep their counts.

## Needs from other units

- `dropdown-menu`: radio items take a plain string. To use them for scope rows, they need children for the separate label and count and a way to supply the accessible name. The selector uses native radio items inside the shared dropdown and reuses its keyboard navigation helper.
- `row-tooltip`: the native `rowTooltip` helper has no dismissal callback. The selector uses the shared `TooltipContent` to handle dismissal, and opens it after mouse hover or on keyboard focus.

## Fixture states

Pass the full state ID as `state` in the NSH harness, or as the `state` query parameter or hash in the React fixture. This isolates an already-open menu and enables the Arabic catalog for the RTL state. The default gallery starts with every trigger closed so a modal menu cannot block interaction with the other states.

The trigger is an enabled menu button named "Select change mode". On keyboard focus it takes the hover fill and shows the scope hint immediately. Mouse hover shows the hint after 300 ms. Press or tap toggles the menu, Enter/Space/Down open at the first item, and Up opens at the last. The menu items are enabled radio choices named by their label and count. Arrow keys, Ctrl+N/P and typeahead move the highlight. Escape restores trigger focus; selecting a scope requests that exact scope once and closes. The checked Earlier turn row is a no-op, and unavailable choices are omitted.
