# recovery-kit-panel registration

## packages/nsh/harness/Harness.tsx

```tsx
import { RecoveryKitPanelFixture } from "./fixtures/recovery-kit-panel";
  ["recovery-kit-panel", RecoveryKitPanelFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { RecoveryKitPanelFixture } from "./recovery-kit-panel";
  ["recovery-kit-panel", RecoveryKitPanelFixture],
```

## packages/nsh/src/ui/icons/names.json

```json
  "download",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_download from "./download.svg";
  "download": icon_download,
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/sections/account/storage/RecoveryKitPanel.tsx": {
      "module": "src/ui/recovery-kit-panel.tsx",
      "exports": {
        "RecoveryKitPanel": "RecoveryKitPanel"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| RecoveryKitPanel | `components/sections/account/storage/RecoveryKitPanel.tsx` → `src/ui/recovery-kit-panel.tsx` | The `<form>` has no counterpart: Enter in the check field (`onSubmit`) and the confirm button run the same check, and Enter does nothing while the button is disabled, as a browser's implicit submission does. `maxLength={8}` is kept by trimming the draft in `onChange` (the landed `Input` has no `maxLength`). `select-all` is a `selectable` kit box. `oc-tile-inset` is `bg-tile-inset`; `var(--status-*)` text is `text-status-*`. The date in the saved file is `dateToLocaleDateString` with the app's locale, as React's `toLocaleDateString(locale)`. The download link (`document.createElement('a')`) is the `downloadKit` prop. `autoComplete` and `spellCheck` have no counterpart (the landed `Input` turns autocorrect off). |
```

## Lifted props

- `copyText?: (value) => Promise<{ ok: true } | { ok: false; error: string }>`: `lib/clipboard` `copyTextToClipboard`. Absent: NSH's `Clipboard.writeText`. As in React, a failed copy shows nothing.
- `downloadKit?: (text, fileName) => void`: the DOM download link React builds (`data:text/plain` with `openchamber-recovery-kit.txt`). NSH has no file save; the host saves `text` under `fileName`. Absent: the button does nothing.

## Needs from other units

- `settings-section`: `SettingsGroupTitle` with React's props plus `testID`.
- `input`: a `maxLength` prop (the port trims in `onChange` meanwhile).

Both fixtures use a synthetic kit, intercept clipboard and download actions, and cover unavailable clipboard access without a success toast. The interactions exercise confirmation by click and Enter, the busy guard, cancellation, and download. The download test verifies the filename, account and kit contents. Layout assertions require each expected panel and part. The test host has no fonts, so its narrower kit leaves the buttons beside it at 480 px, where React and the live port wrap them below. The layout test therefore compares a panel without its texts and control rows; compare the wrapping itself in a live pair.

React's check label is inline: its line takes the page's 24 px, the text sits on that line's baseline and no gap follows, hence `leading-6` and `top-[1.5px]`. The error is a View because an empty NSH Text is as high as a normal line, while React's empty paragraph is only its 16 px minimum.
