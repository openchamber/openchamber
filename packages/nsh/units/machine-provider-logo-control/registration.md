# Machine provider logo control registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { MachineProviderLogoControlFixture } from "./fixtures/machine-provider-logo-control";
  ["machine-provider-logo-control", MachineProviderLogoControlFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { MachineProviderLogoControlFixture } from "./machine-provider-logo-control";
  ["machine-provider-logo-control", MachineProviderLogoControlFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/providers/MachineProviderLogoControl.tsx": {
      "module": "src/ui/machine-provider-logo-control.tsx",
      "exports": {
        "MachineProviderLogoControl": "MachineProviderLogoControl"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Machine provider logo control | `sections/providers/MachineProviderLogoControl.tsx` | `src/ui/machine-provider-logo-control.tsx` | Machine reads and writes stay with the owner of `useMachineProviderLogo`; the control receives its result. The image picker belongs to `ProviderLogoImageControl`. There are no React tests for this module. |
```

## Lifted props

The props are the result of `@/hooks/useMachineProviderLogo`. The hook owns runtime scoping, reads, writes and errors. Omitted props give the hook's initial view.

| Prop | Default | Hook result |
| --- | --- | --- |
| `preview` | No image | URL of the logo preview for the selected machine and theme. |
| `exists` | `false` | Whether a logo is stored. A stored logo may have no preview. |
| `busy` | `false` | Whether a write is pending. Both buttons are disabled while it runs. |
| `failed` | `false` | Whether a read or write failed. The alert appears below the buttons and can remain visible during a retry. |
| `save` | No callback | Saves the picked `File` or removes the logo when called without arguments. |

## Needs from other units

`provider-logo-image-control` owns the buttons, preview slot, picker and its validation. The machine control passes `testID` through to that unit. Fixtures and tests use that value on the row, suffixed with `-upload` and `-remove` on the buttons, and with `-preview` on the 32 pt preview slot.

Upload and remove are buttons named by `settings.providers.page.logo.upload` and `settings.providers.page.logo.remove`. Tab moves from Upload to Remove when both are visible and enabled. Enter and Space activate the focused button once, and disabled buttons are skipped. React gives both a hover fill on keyboard-visible focus, without an outline. The shared native `Button` currently lacks these focus fills. The child can supply `focus-visible:bg-btn-outline-bg-hover` for Upload and `focus-visible:bg-btn-ghost-bg-hover` for Remove on the shared buttons. The preview is decorative, and the translated failure message has the `alert` role.

The cross-platform interaction recipe covers hover, keyboard focus and removal. File selection and cancellation are covered in the headless behavior test through `app.onPick`; the browser/native interaction recipe cannot answer the OS file dialog.
