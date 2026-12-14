## `packages/nsh/harness/Harness.tsx`

```tsx
import { SharedPageCardDialogFixture } from "./fixtures/shared-page-card-dialog";
  ["shared-page-card-dialog", SharedPageCardDialogFixture],
  ["shared-page-card-dialog-base", SharedPageCardDialogFixture],
  ["shared-page-card-dialog-closed", SharedPageCardDialogFixture],
  ["shared-page-card-dialog-loading", SharedPageCardDialogFixture],
  ["shared-page-card-dialog-narrow", SharedPageCardDialogFixture],
  ["shared-page-card-dialog-rtl", SharedPageCardDialogFixture],
  ["shared-page-card-dialog-sheet", SharedPageCardDialogFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SharedPageCardDialogFixture } from "./shared-page-card-dialog";
  ["shared-page-card-dialog", SharedPageCardDialogFixture],
  ["shared-page-card-dialog-base", SharedPageCardDialogFixture],
  ["shared-page-card-dialog-closed", SharedPageCardDialogFixture],
  ["shared-page-card-dialog-loading", SharedPageCardDialogFixture],
  ["shared-page-card-dialog-narrow", SharedPageCardDialogFixture],
  ["shared-page-card-dialog-rtl", SharedPageCardDialogFixture],
  ["shared-page-card-dialog-sheet", SharedPageCardDialogFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/sharePages/received/SharedPageCardDialog.tsx": {
      "module": "src/ui/shared-page-card-dialog.tsx",
      "exports": {
        "SharedPageCardDialog": "SharedPageCardDialog"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Shared page card dialog | `chat/sharePages/received/SharedPageCardDialog.tsx` | `src/ui/shared-page-card-dialog.tsx`: controlled dialog with a localized close button and a name from the shared page's reference | The hidden web heading is the native dialog's accessible name. The host supplies the phone sheet decision. Popup scrolling and nested-dialog dimming need support in the shared dialog. |
```

## Lifted props

- `bottomSheet` carries the presentation decision from `@/lib/device`, `useDeviceInfo().isMobile && !useTabletLayout().enabled`. Omit it for a centered dialog.
- `chipProps` passes the chip's own optional host inputs through to `shared-page-chip`. The chip owns the defaults and any lifted results from its receiving hooks and API modules.

## Needs from other units

- `shared-page-chip` supplies the child component, its loading and error states, the PIN and retry controls, and the update payloads. The dialog forwards `reference` and `onChange` directly. Its fixture records callback payloads; a successful update requires a chip fixture with a successful receiving flow.
- The landed `dialog` has a fixed English close label and no identifier on that button. This unit supplies a localized close button in its content. The landed dialog also needs automatic initial focus on the first enabled text entry while leaving the close button unfocused on pages without a text field. The PIN field owns its own focus on mount.

## Fixture viewports

Each state opens in its own fixture so only one modal controls focus. Use the viewport in `shared-page-card-dialog.states.ts` for each state. The phone fixture needs a viewport short side below the React tablet threshold of 600 px. The base fixture is the source of `react.light.layout.json` and `react.dark.layout.json`.
