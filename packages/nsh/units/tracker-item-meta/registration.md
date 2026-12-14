# tracker-item-meta registration

### packages/nsh/harness/Harness.tsx

```tsx
import { TrackerItemMetaFixture } from "./fixtures/tracker-item-meta";
```

```tsx
  ["tracker-item-meta", TrackerItemMetaFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { TrackerItemMetaFixture } from "./tracker-item-meta";
```

```ts
  ["tracker-item-meta", TrackerItemMetaFixture],
```

### packages/nsh/ui-units.json

```json
    "components/references/TrackerItemMeta.tsx": {
      "module": "src/ui/tracker-item-meta.tsx",
      "exports": {
        "RelatedTrackerItem": "RelatedTrackerItem",
        "TrackerItemMeta": "TrackerItemMeta"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "checkbox-blank-circle",
```

```json
  "record-circle",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_checkbox_blank_circle from "./checkbox-blank-circle.svg";
```

```ts
import icon_record_circle from "./record-circle.svg";
```

```ts
  "checkbox-blank-circle": icon_checkbox_blank_circle,
```

```ts
  "record-circle": icon_record_circle,
```

### packages/nsh/DOCUMENTATION.md

```md
| Tracker item meta | `references/TrackerItemMeta.tsx` | `src/ui/tracker-item-meta.tsx`: metadata in a two-column grid with provider-specific labels and fields; related items show the state glyph, identifier, title and optional assignee | NSH has no description-list term and definition roles. The browser title uses NSH's platform tooltip, which is outside the React page's layout tree. |
```

## Lifted props

None. The tracker presentation, state look and reference picker keys are admitted shared modules. The caller supplies the formatted `updated` value in both implementations.

## Needs from other units

- `reference-meta-editors` (`./reference-meta-editors`): `MetaRow` (`label`, `children`) drawing a label cell and a value cell as two children of the grid, as React's `<dt>`/`<dd>` fragment does.
- `reference-picker-row` (`./reference-picker-row`): `ReferenceLabelChips` with `labels`.
- The shared row and chip components own their cells. Their current React APIs do not expose per-cell IDs. The behavior test checks those values within individual fixtures; the unit tags its own fields and related-item parts in both fixtures.

## Related item interaction

With a callback, the row is an enabled button named by its identifier, title and visible assignee. A pointer press, Enter or Space calls the callback once with the issue. Tab focuses the button and displays the theme's keyboard focus fill. Hover brightens the title and exposes the full title as a platform tooltip. Without a callback, the row is plain text, with no action, hover style or tab stop. React has no disabled button variant here.

`TrackerItemMeta.test.tsx` maps the React field tests to the ordered provider labels and values, with separate cases for disabled field capability, missing fields and an empty field list.
