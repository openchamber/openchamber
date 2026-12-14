# Account export section

## packages/nsh/harness/Harness.tsx

```tsx
import { AccountExportSectionFixture } from "./fixtures/account-export-section";
  ["account-export-section", AccountExportSectionFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { AccountExportSectionFixture } from "./account-export-section";
  ["account-export-section", AccountExportSectionFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/account/storage/AccountExportSection.tsx": {
      "module": "src/ui/account-export-section.tsx",
      "exports": {
        "AccountExportSection": "AccountExportSection"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Account export section | `packages/ui/src/components/sections/account/storage/AccountExportSection.tsx` | `src/ui/account-export-section.tsx`: the archive option, export action and outcome toasts | The native caller supplies account storage, request error classification and archive saving. There is no DOM anchor or object URL in the native unit. |
```

## Lifted props

- `backend` uses the `exportArchive` method of `AccountStorageBackend` from `@/lib/account/storage`. The unit passes `true` only after the user opts in and policy allows it.
- `storageRequestErrorCode` classifies errors from `@/lib/account/storage`. The caller returns the code only for a `StorageRequestError`. The unit shows the generic export error for unclassified errors.
- `saveArchive` carries out the browser anchor's download in the host. It receives the returned `{ blob, filename }`. It resolves when the host accepts the save and rejects if that fails. If the backend or save callback is absent, the export button shows the generic failure toast without requesting an archive.

## Needs from other units

- `settings-section` supplies `SettingsSection`, `SettingsCheckboxRow` and `SETTINGS_HELPER_CLASS`. `SettingsCheckboxRow` needs to carry `testID` on the pressable row and forward `checkboxTestID` to `Checkbox`, so either control can be driven separately. The row is a toggle button named by its label and hint; Return and Space toggle it. The nested checkbox has no accessible name in React and only Space toggles it. Tab visits the row, checkbox and Export button in order. The shared row and checkbox own their keyboard-visible focus fill.

## Fixture states

The base matrix renders the options allowed or forbidden, a narrow frame, and an Arabic RTL frame. The interaction scripts reach the selected state, hold an export pending to capture its disabled button, and capture the success, generic failure and sync-off toasts. Both fixtures run the same export outcomes through their actual component; the server and native save are fixture boundaries. The React fixture assigns test IDs to controls that do not forward them and observes the checkbox's state to tag the visible check mark.

There are no React tests beside `AccountExportSection.tsx`. The NSH tests assert the archive request and save arguments, the one request while pending, the visible outcome and retry, and the two separate keyboard paths to the checkbox and its row.

## Runtime placement

- Web and Electron render the original React section where server sync and account keys allow export. The browser handles the download.
- VS Code does not expose this Settings capability.
- Hosted mobile has no export search entry. The React section uses the browser download if mounted by the server storage page.
- Capacitor uses the phone storage backend, so the React section does not render.
- Native Shell renders the port with the native caller's archive and save operations.
