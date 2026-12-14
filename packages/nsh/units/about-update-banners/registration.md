# About update banners

## `packages/nsh/harness/Harness.tsx`

```tsx
import { AboutUpdateBannersFixture } from "./fixtures/about-update-banners";
  ["about-update-banners", AboutUpdateBannersFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { AboutUpdateBannersFixture } from "./about-update-banners";
  ["about-update-banners", AboutUpdateBannersFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/openchamber/AboutUpdateBanners.tsx": {
      "module": "src/ui/about-update-banners.tsx",
      "exports": {
        "AboutUpdateBanners": "AboutUpdateBanners"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "download",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_download from "./download.svg";
  "download": icon_download,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| About update banners | `packages/ui/src/components/sections/openchamber/AboutUpdateBanners.tsx` | `src/ui/about-update-banners.tsx` | The browser/VS Code URL dispatch is replaced by the native opener. The caller still owns update installation; there is no colocated React test. |
```

## Lifted props

- `openExternalUrl?: (url: string) => void | Promise<void>` replaces `@/lib/url`'s opener. It receives a normalized HTTP(S) URL. If omitted, the button opens the URL through NSH's `openUrl`.

## Needs from other units

None.
