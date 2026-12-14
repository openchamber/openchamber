# Add plugin dialog registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { AddPluginDialogFixture } from "./fixtures/add-plugin-dialog";
import { addPluginDialogFrames } from "../src/ui/add-plugin-dialog.states";
  ...addPluginDialogFrames.map(({ id }) => [id, AddPluginDialogFixture] as const),
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { AddPluginDialogFixture } from "./add-plugin-dialog";
import { addPluginDialogFrames } from "../../../src/ui/add-plugin-dialog.states";
  ...addPluginDialogFrames.map(({ id }) => [id, AddPluginDialogFixture] as const),
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/plugins/AddPluginDialog.tsx": {
      "module": "src/ui/add-plugin-dialog.tsx",
      "exports": {
        "AddPluginDialog": "AddPluginDialog"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Add plugin dialog | `sections/plugins/AddPluginDialog.tsx` | `src/ui/add-plugin-dialog.tsx`: npm and path entries, new files, scope, validation, async submit and dismissal | The host supplies checkout availability and plugin creation actions. Web settings-search anchors have no native counterpart. The shared dialog owns the close button and the native form body scrolls between the tabs and the footer. |
```

`loader-4` and `oc-title-rest` are already registered.

## Lifted props

| Prop | React source | Behavior when omitted |
| --- | --- | --- |
| `hasProjectScope` | `SettingsDirectoryContext` and `hasSettingsCheckout` in `@/hooks/useSettingsDirectory` | Both scopes are offered, as when React has no directory provider. Pass `false` when there is no checkout. |
| `createEntry` | `usePluginStore` in `@/hooks/usePluginPageStore`, selecting `createEntry` | No write occurs. A valid submission follows React's ordinary failed-creation path. |
| `createFile` | `usePluginStore` in `@/hooks/usePluginPageStore`, selecting `createFile` | No write occurs. A valid submission follows React's ordinary failed-creation path. |

## Needs from other units

- `DialogContent` owns the close button. It needs a localizable label, its own test ID, and whole-popup scrolling to match React. The native form body scrolls while the header and footer remain visible.
- `Textarea` needs independent text direction and native row sizing to match React. The dialog sets the height for 5 and 16 rows and uses an LTR wrapper for each editor. This puts the resize handle at the right in RTL, where React mirrors the handle but keeps the text field LTR.
- `SortableTabsStrip` handles arrow navigation and native tooltips. The React dialog inherits the strip's browser tab order and `title` tooltip.

## Fixture states

Each capture starts with one modal at most. Use `addPluginDialogFrames` for the fixture key and viewport size on both sides. The narrow viewport is 390 × 800. The Arabic frame uses the app's Arabic catalog. For an interactive capture, open the key in `from` and play `interactions.json` before reading the resulting state.
