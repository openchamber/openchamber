# join-storage registration

## packages/nsh/harness/Harness.tsx

```tsx
import { EnrolmentCodePanelFixture } from "./fixtures/join-storage";
```

```tsx
  ["join-storage", EnrolmentCodePanelFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { EnrolmentCodePanelFixture } from "./join-storage";
```

```ts
  ["join-storage", EnrolmentCodePanelFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/account/storage/JoinStorage.tsx": {
      "module": "src/ui/join-storage.tsx",
      "exports": {
        "EnrolmentCodePanel": "EnrolmentCodePanel",
        "JoinStorage": "JoinStorage"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

No icons.

## packages/nsh/DOCUMENTATION.md

```md
| Join storage | `sections/account/storage/JoinStorage.tsx` | `src/ui/join-storage.tsx`: `EnrolmentCodePanel` (match code with its confirm button, the code to type behind its button, QR, check code, waiting line with busy dots and the expiry time) and `JoinStorage` (start with a code, scan, the recovery kit field toggled by a pressed button, restore from 20 characters on, cleared after a restore that worked, the ended reason) | The QR image (`hooks/useQrDataUrl`, the `qrcode` package) and the waiting line (`storageStatusText.ts`) are not shared modules: the lifted props `qr` and `waitingText`; without `waitingText` the panel says React's text for a request without a match. The form is a field whose Return restores as the form's submit does, and does nothing while Restore is disabled, as a browser's implicit submission; `select-all` on the typed code and the input's `autoComplete`/`spellCheck` have no counterpart; `w-[min(26rem,100%)]` is `w-[416px] max-w-full` |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `EnrolmentCodePanel.qr?: string \| null` | `useQrDataUrl(enrolment.link ?? null)` of `@/hooks/useQrDataUrl` (the `qrcode` package): the QR as an image URL; absent shows no QR |
| `EnrolmentCodePanel.waitingText?: string` | `enrolmentWaitingText(t, enrolment)` of `components/sections/account/storage/storageStatusText.ts`; absent is `settings.account.storage.code.waiting`, React's text while there is no match |

## Needs from other units

- `settings-section`: `SettingsGroupTitle` with `children` and `testID`, and `SETTINGS_HELPER_CLASS` as the NSH class string of `typography-meta text-muted-foreground`.
