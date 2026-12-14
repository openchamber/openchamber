# browser-toolbar registration

## packages/nsh/harness/Harness.tsx

```tsx
import { BrowserToolbarFixture } from "./fixtures/browser-toolbar";
```

```tsx
  ["browser-toolbar", BrowserToolbarFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { BrowserToolbarFixture } from "./browser-toolbar";
```

```ts
  ["browser-toolbar", BrowserToolbarFixture],
```

## packages/nsh/ui-units.json

```json
    "components/browser/BrowserToolbar.tsx": {
      "module": "src/ui/browser-toolbar.tsx",
      "exports": {
        "BrowserToolbar": "BrowserToolbar"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "arrow-left",
  "arrow-right",
  "home",
  "lock",
  "markup",
  "smartphone",
  "zoom-in",
  "zoom-out",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_left from "./arrow-left.svg";
import icon_arrow_right from "./arrow-right.svg";
import icon_home from "./home.svg";
import icon_lock from "./lock.svg";
import icon_markup from "./markup.svg";
import icon_smartphone from "./smartphone.svg";
import icon_zoom_in from "./zoom-in.svg";
import icon_zoom_out from "./zoom-out.svg";
```

```ts
  "arrow-left": icon_arrow_left,
  "arrow-right": icon_arrow_right,
  "home": icon_home,
  "lock": icon_lock,
  "markup": icon_markup,
  "smartphone": icon_smartphone,
  "zoom-in": icon_zoom_in,
  "zoom-out": icon_zoom_out,
```

The SVG files are committed.

## packages/nsh/DOCUMENTATION.md

```md
| Browser toolbar | `browser/BrowserToolbar.tsx` | `src/ui/browser-toolbar.tsx`: home, back, forward, reload or stop; the address field (the host apart from the rest until focused, everything selected on focus, Return submits), its mark, the zoom percentage with its reset, history suggestions while focused (Arrow keys move and wrap through none, Escape clears the highlight, Return opens the highlighted one); device toolbar and annotate as pressed toggles, the rest in the overflow menu, folding to the menu when narrow | The shortcut labels in the menu (`lib/shortcuts`, not shared) are the lifted `shortcutLabel`; `ButtonTooltip` is the NSH `Tooltip`; the field is NSH's native input in a rounded field surface (`oc-raised oc-field` is the field edge, `FieldEdges`), with `role="combobox"` and its expanded state; `inputMode="url"` is `keyboardType="url"`, `spellCheck` and `aria-controls` have no counterpart |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `shortcutLabel?: (id) => string \| undefined` | `formatShortcutForDisplay(getEffectiveShortcutCombo(id, useUIStore.shortcutOverrides), '') \|\| undefined` of `@/lib/shortcuts` |

## Needs from other units

- `browser-address-suggestions`: `BrowserAddressSuggestions` with React's `entries`, `activeIndex`, `onSelect`, `onForget`, `onHighlight`.
- `action-toolbar` (landed): its `ToolbarAction.id` is the button's test ID, so the ids here carry the toolbar's test ID; `ActionToolbar` takes `moreLabel` (React's `documentToolbar.moreActions`).
