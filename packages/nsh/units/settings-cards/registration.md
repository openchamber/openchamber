# settings-cards: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { SettingsCardsFixture } from "./fixtures/settings-cards";
```

```tsx
  ["settings-cards", SettingsCardsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SettingsCardsFixture } from "./settings-cards";
```

```ts
  ["settings-cards", SettingsCardsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/shared/SettingsCards.tsx": {
      "module": "src/ui/settings-cards.tsx",
      "exports": {
        "SETTINGS_CARD_GRID_CLASS": "SETTINGS_CARD_GRID_CLASS",
        "SettingsCardPill": "SettingsCardPill",
        "SettingsCardChip": "SettingsCardChip",
        "SettingsCard": "SettingsCard",
        "SettingsAddCard": "SettingsAddCard",
        "SettingsCardSearch": "SettingsCardSearch",
        "SettingsCardToolbar": "SettingsCardToolbar",
        "SettingsBackButton": "SettingsBackButton",
        "SettingsCardIcon": "SettingsCardIcon"
      }
    },
```

### packages/nsh/theme/derived.json

After `"tile-inset"`; then `node theme/codegen.mjs` writes the token into every theme (not run here):

```json
    "tile-hover": {
      "light": "color-mix(in srgb, var(--foreground) 7%, transparent)",
      "dark": "color-mix(in srgb, var(--foreground) 5.5%, transparent)"
    },
```

It is `.oc-tile.oc-tile-hover:hover` (`styles/design-system.css`, `--oc-tile-hover-tone`), which `SettingsCard` uses as `hover:bg-tile-hover` on an openable card. Until the codegen runs, that hover draws no fill.

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| settings-cards | `components/sections/shared/SettingsCards.tsx` | `src/ui/settings-cards.tsx` | `.oc-tile`, `.oc-tile-inset` and the tile hover are the tokens `oc-tile`, `tile-inset`, `tile-hover`; `.oc-tile-hover` alone (the add card) is `hover:bg-foreground/3`. `pointer-fine:` is a desktop idiom (`platform.idiom`), so on desktop the "more" button is not drawn, as React hides it, and actions open from the context menu; on a tablet the button is transparent until hover or focus, as React's `md:` classes draw it. `SETTINGS_CARD_GRID_CLASS` is exported with React's value; NSH has no CSS grid or container queries, so a caller lays its cards out itself. React's `title` attribute (a browser tooltip) is a `TooltipContent` on the title, the subtitle and the back button's icon. Not ported: the actions button's `title` (its trigger carries the menu's semantics and takes no tooltip), `data-settings-item` (Settings search's DOM anchor; no NSH counterpart), `text-start` on the card button (NSH texts start-align by default). A card with a control and no actions takes a plain `group relative` wrapper for the control; React wraps it in a context menu with no items and no visible popup, so the wrapper keeps the same box without an extra focus stop. The menus' items take `testID`s derived from the card's (`-context-action-<n>`, `-action-<n>`), and the card itself is `-card` when the context menu or the control wrapper wraps it. |
```

## Lifted props

None. `IconName` is NSH's (`src/ui/icons`); a caller's icon outside `names.json` needs its registration line.

## React tests

`SettingsCards.tsx` has no test file beside it and no suffixed test file, so every check here is the component's contract: button and menu roles and names, a card's press and its keyboard activation, the context menu's pointer and Shift+F10 opening, Escape, the touch actions menu, the search field's value, and the add card's and back button's press.

## Needs from other units

- `button`: no `title` prop, so `SettingsBackButton`'s tooltip sits on its icon instead of the whole button.
- `context-menu`: no `render` for its trigger; `triggerClass="group relative"` stands for React's `render={<div className="group relative" />}`. Its trigger view is always `focusable`, so a card with actions adds a tab stop before its open button; React's trigger div is not focusable. A `triggerFocusable` prop would remove it.
- `dropdown-menu`: no `title` or `tooltip` on its trigger, so the actions button's React `title` is not drawn.
