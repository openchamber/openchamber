# Transcript correction row registration

## packages/nsh/harness/Harness.tsx

```tsx
import { TranscriptCorrectionRowFixture } from "./fixtures/transcript-correction-row";
import { transcriptCorrectionRowStates } from "../src/ui/transcript-correction-row.states";
  ["transcript-correction-row", TranscriptCorrectionRowFixture],
  ...transcriptCorrectionRowStates.map(({ id }) => [id, TranscriptCorrectionRowFixture] as const),
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { TranscriptCorrectionRowFixture } from "./transcript-correction-row";
import { transcriptCorrectionRowStates } from "../../../src/ui/transcript-correction-row.states";
  ["transcript-correction-row", TranscriptCorrectionRowFixture],
  ...transcriptCorrectionRowStates.map(({ id }) => [id, TranscriptCorrectionRowFixture] as const),
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/TranscriptCorrectionRow.tsx": {
      "module": "src/ui/transcript-correction-row.tsx",
      "exports": {
        "TranscriptCorrectionRow": "TranscriptCorrectionRow"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Transcript correction row | `sections/openchamber/TranscriptCorrectionRow.tsx` | `src/ui/transcript-correction-row.tsx` | The global small-model status and refresh action are supplied by the caller until `useSmallModelStore` is admitted. The warning and its focusable action wrap as separate flex items because native inline text cannot host a focusable button. No React tests are specific to this module. |
```

## Lifted props

- `smallModel`: the result of `selectSmallModelAvailability(state, null)` from `stores/useSmallModelStore.ts`. Omitted means unknown. A first read or a failed read with no cached result looks the same; only confirmed unavailability adds the warning.
- `ensureSmallModel`: the `ensureFresh` action from `stores/useSmallModelStore.ts`. Called with `null` while correction is enabled, on enable and when the action changes. Omitted means the caller does not supply a refresh.

## Needs from other units

- `settings-section` supplies `SettingsCheckboxRow` and `SETTINGS_HELPER_CLASS`. Its `testID` identifies the clickable row even when the footer mounts, with `${testID}-checkbox`, `${testID}-info` and `${testID}-hint` for the box, info button and hint. The row toggles with Space or Enter; the box toggles with Space and consumes its action without also toggling the row. The box has no explicit accessible name in this React caller. The info button has the translated name and expanded state, opens on hover or keyboard focus, toggles on click or tap and dismisses with Escape or an outside press.
- `jev-access-note` supplies `SettingsInlineLink` with `onClick`, children and `testID`. It stays outside the row's press target, is a button named by its text, and gets the same underline emphasis on hover and keyboard focus.

## Verification lanes

Each entry in `transcriptCorrectionRowStates` is a registered fixture name on both sides. Capture each name in light and dark. The base name also opens `transcript-correction-row-off` and supplies the behavior test's reference JSON. The aliases give each scenario a fresh app because React's config, locale and model stores are singletons. `interactions.json` starts from these same names and opens the hint through its real trigger. React has no disabled setting row, dedicated spinner or transport-error message for this component.
