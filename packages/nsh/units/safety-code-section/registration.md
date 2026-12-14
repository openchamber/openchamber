## `packages/nsh/harness/Harness.tsx`

```tsx
import { SafetyCodeSectionFixture } from "./fixtures/safety-code-section";
  ["safety-code-section", SafetyCodeSectionFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SafetyCodeSectionFixture } from "./safety-code-section";
  ["safety-code-section", SafetyCodeSectionFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/account/storage/SafetyCodeSection.tsx": {
      "module": "src/ui/safety-code-section.tsx",
      "exports": {
        "SafetyCodeSection": "SafetyCodeSection"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Safety code section | `packages/ui/src/components/sections/account/storage/SafetyCodeSection.tsx` | `src/ui/safety-code-section.tsx` | The caller supplies the QR encoder's result. The native clipboard replaces the browser's clipboard and DOM fallback; the native hover hint replaces the button's HTML title. |
```

## Lifted props

- `qrDataUrl` carries the completed URL from `@/hooks/useQrDataUrl` together with the text that was encoded. The section compares that text with the current safety link before showing the image. A missing root, a pending or failed encoding, and an obsolete QR result all show the code without an image.
- `copyTextToClipboard` carries the copy operation from `@/lib/clipboard`. With no override, the section uses the native clipboard and shows the same success or failure toast.

## Needs from other units

- `settings-section` must export `SettingsGroupTitle`, with `children` and the default level 3 heading, and `SETTINGS_HELPER_CLASS` with the native equivalent of `typography-meta text-muted-foreground`.

The React component has no adjacent tests and never disables its copy button, even for an empty code. The optional QR image is the only inline render branch. Its loading and error states use the same layout as a missing QR. The failed-encoding state passes an oversized root to React and an obsolete QR result to NSH. Both fixtures must hide the image. The QR fixture is generated from the synthetic safety link with React's error correction, margin, and width.
