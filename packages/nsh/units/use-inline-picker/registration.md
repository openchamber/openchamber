# use-inline-picker registration

## packages/nsh/harness/Harness.tsx

```tsx
import { UseInlinePickerFixture } from "./fixtures/use-inline-picker";
```

```tsx
  ["use-inline-picker", UseInlinePickerFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { UseInlinePickerFixture } from "./use-inline-picker";
```

```ts
  ["use-inline-picker", UseInlinePickerFixture],
```

## packages/nsh/ui-units.json

```json
    "components/inline-picker/useInlinePicker.tsx": {
      "module": "src/ui/use-inline-picker.tsx",
      "exports": {
        "useInlinePicker": "useInlinePicker"
      }
    },
```

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| useInlinePicker (`components/inline-picker/useInlinePicker.tsx`) | `src/ui/use-inline-picker.tsx` | Written by hand (a hook that returns JSX). The same exports and host contract, run on signals once per owner instead of React state: `picker` is a render function and `isOpen` an accessor. The portal and `placement.ts` (not admitted; `fixedPopupStyle`, `viewportLimits`, `placeCaretPopup`) are an NSH `Overlay` anchored at the trigger's caret box, above it with a 6 pt gap and flipped below when the top has no room, aligned to the caret's start; the popup width is the picker's width clamped to `getBounds()`, `maxHeight` 260. React's 12 px text inset and the keyboard-inset limit are left to the overlay's own placement. `portalTarget` is not needed (the overlay layer is above dialogs). The `ref` of the render props is a callback. `handleKeyDown` takes the key, Ctrl+N/P included, as React's, from the host, which binds the keys with `keymap` because a focused native input reports none. `oc-inline-picker`'s 90 ms rise is not ported. |
```

## Lifted props

None; `placement.ts` is replaced by the overlay, not lifted.

## Needs from other units

- Hosts (`emoji-inline-picker`, `snippet-inline-picker`, comment and reference editors): give `caretCoords` in page coordinates (NSH's `onCaretMove` `pageBounds`) and bind the picker keys while `isOpen()`; `useTextareaInlinePicker` is its own unit.
