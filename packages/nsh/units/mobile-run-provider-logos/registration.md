## packages/nsh/harness/Harness.tsx

```tsx
import { MobileRunProviderLogosFixture } from "./fixtures/mobile-run-provider-logos";
  ["mobile-run-provider-logos", MobileRunProviderLogosFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobileRunProviderLogosFixture } from "./mobile-run-provider-logos";
  ["mobile-run-provider-logos", MobileRunProviderLogosFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/MobileRunProviderLogos.tsx": {
      "module": "src/ui/mobile-run-provider-logos.tsx",
      "exports": {
        "MobileRunProviderLogos": "MobileRunProviderLogos"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Mobile run provider logos | `apps/MobileRunProviderLogos.tsx` | `src/ui/mobile-run-provider-logos.tsx`: up to 4 overlapping provider logos, mirrored in RTL | The parent supplies custom and resolved uploaded or extension logos through `providerLogos`. The shared `ProviderLogo` draws them. There are no React tests beside this unit. |
```

## Lifted props

`providerLogos` optionally supplies the landed `ProviderLogo` props by provider ID. Its `customIcon` field stands for the choice from `@/stores/useUIStore`, resolved through `@/lib/customProviderIcons`. Its `uploadedLogo` and `guestLogo` fields stand for the results of `@/lib/customProviderLogos` and `@/lib/guests/provider-logos`. With no override, `ProviderLogo` uses its ordinary bundled, remote or fallback mark.

The stack has no controls or visible text. The RTL fixture exercises a long Arabic provider identifier through the image's accessible name.

The paired override row covers a loaded upload winning over icon selection, a guest logo, an unresolved uploaded image, and a failed upload falling back to the selected icon. The React fixture uses the real icon, upload metadata and guest stores and responds to the resource requests. The native fixture supplies resolved provider-image results; the layout test requires the root, frame and each expected cell.
