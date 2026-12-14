# Provider logo image control

## packages/nsh/harness/Harness.tsx

```tsx
import { ProviderLogoImageControlFixture } from "./fixtures/provider-logo-image-control";
  ["provider-logo-image-control", ProviderLogoImageControlFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProviderLogoImageControlFixture } from "./fixtures/provider-logo-image-control";
  ["provider-logo-image-control", ProviderLogoImageControlFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/providers/ProviderLogoImageControl.tsx": {
      "module": "src/ui/provider-logo-image-control.tsx",
      "exports": {
        "ProviderLogoImageControl": "ProviderLogoImageControl"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Provider logo image control | `packages/ui/src/components/sections/providers/ProviderLogoImageControl.tsx` | `src/ui/provider-logo-image-control.tsx`: preview, native picker, validation toasts and removal | The hidden browser input is replaced by the system picker, whose filters take extensions. There is no colocated React component test. |
```

## Lifted props

- `providerLogoFileProblem` stands for `@/lib/customProviderLogos`. With no override, the native path checks the picker result against its supported image formats and the 1 MiB limit. Oversize files are validated from picker metadata without reading their contents.
- `pickFiles` stands for the hidden browser file input. It defaults to `Picker.pickFiles`. The comparison fixtures supply a file at that boundary; the headless picker tests exercise the default through the native picker test driver. A selection goes to the callback that opened the picker while its control is still mounted.

## Needs from other units

None.
