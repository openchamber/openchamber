# Guest rail icon registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { GuestIconMaskFixture } from "./fixtures/guest-rail-icon";
  ["guest-rail-icon", GuestIconMaskFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { GuestIconMaskFixture } from "./guest-rail-icon";
  ["guest-rail-icon", GuestIconMaskFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/layout/GuestRailIcon.tsx": {
      "module": "src/ui/guest-rail-icon.tsx",
      "exports": {
        "GuestIconMask": "GuestIconMask",
        "GuestIcon": "GuestIcon"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "apps",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_apps from "./apps.svg";
  "apps": icon_apps,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Guest rail icon | `packages/ui/src/components/layout/GuestRailIcon.tsx` | `src/ui/guest-rail-icon.tsx`: decorative built-in, inline and package icons, with the same 84% inset for guest artwork | The host resolves package SVGs and owns the browser hook's transport and lifecycle tests. NSH tints an image rather than masking a background, so the layout dump reports a transparent box around the tinted glyph. |
```

## Lifted props

- `GuestIcon.resolvedSrc?: string` replaces the package SVG result of `@/lib/guests/useGuestIconSource`. Supply a native-readable source for the current `iconSrc` and runtime only, and clear it while loading or after failure. The icon shows `apps` while that result is absent. Inline SVG input is used directly, as in React.

## Verification notes

- The icons are decorative. They show no text or controls and have no interaction steps. The Arabic extension name in the RTL fixture is sample data next to the icon.
- Both fixtures distinguish a loaded package mark from the same fallback shown for a pending request, an invalid response, or an unsupported source. The NSH test verifies the rendered artwork's inset in addition to the shared mask-size value.
- In the inline, package-ready, narrow and tall-art rows, Chromium reports the unmasked `bg-current` behind the SVG mask. NSH reports a transparent box because the image carries the tint. The behavior test checks the reference's mask fill against its text color, and the native box against transparency. Compare the glyph color and opacity in the screenshots.
