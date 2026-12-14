# Preview display menu

## packages/nsh/harness/Harness.tsx

```tsx
import { PreviewDisplayMenuFixture } from "./fixtures/preview-display-menu";
  ["preview-display-menu", PreviewDisplayMenuFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { PreviewDisplayMenuFixture } from "./preview-display-menu";
  ["preview-display-menu", PreviewDisplayMenuFixture],
```

## packages/nsh/ui-units.json

```json
    "components/references/previewDisplayMenu.tsx": {
      "module": "src/ui/preview-display-menu.tsx",
      "exports": {
        "PreviewDisplayMenu": "PreviewDisplayMenu"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "arrow-up-down",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_up_down from "./arrow-up-down.svg";
  "arrow-up-down": icon_arrow_up_down,
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Preview display menu | `references/previewDisplayMenu.tsx` | `src/ui/preview-display-menu.tsx`: both settings stay in the menu when toggled | The host owns runtime-scoped settings. The repository and tracker preview integration tests in `ReferencePreview.display.test.tsx` belong to their owning previews; the menu test covers the trigger, unchecked defaults, live toggles, dismissal and reopening. The native tooltip inherits its platform's keyboard-focus behavior. |
```

## Lifted props

- `referencePreviewNewestFirst` and `referencePreviewCollapseDescription` replace reads from `@/stores/useReferencePreviewDisplayStore`. Each can be controlled; without a supplied value it starts unchecked and toggles locally.
- `onDisplayChange` replaces `writeReferencePreviewDisplay` from the same store. A host that supplies this callback applies the partial patch to its runtime-scoped state and persists it. Without a callback the menu calls the admitted `@/lib/persistence` writer.

## Needs from other units

The landed `DropdownMenuCheckboxItem` accepts a text label only. The option glyphs are decorative overlays beside the inset labels; the checkbox primitive owns the row, checkmark, and focus. A leading icon slot would let the glyphs take part in row layout. The shared checkmark is top-inset, while React centers it in these rows.

## Fixture states

The default fixture shows the three closed triggers. Pass a state ID as `state` in the harness parameters or in the React fixture URL to capture a single state, including the four checked combinations and the German narrow and Arabic RTL open examples. React reads the real preview settings store and opens its actual menu through the trigger. `interactions.json` opens and drives the closed examples with input.
