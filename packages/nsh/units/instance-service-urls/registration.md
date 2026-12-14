### `packages/nsh/harness/Harness.tsx`

```tsx
import { InstanceServiceUrlsFixture } from "./fixtures/instance-service-urls";
  ["instance-service-urls", InstanceServiceUrlsFixture],
```

### `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { InstanceServiceUrlsFixture } from "./instance-service-urls";
  ["instance-service-urls", InstanceServiceUrlsFixture],
```

### `packages/nsh/ui-units.json`

```json
    "components/sections/openchamber/InstanceServiceUrls.tsx": {
      "module": "src/ui/instance-service-urls.tsx",
      "exports": {
        "InstanceServiceUrls": "InstanceServiceUrls"
      }
    },
```

### `packages/nsh/DOCUMENTATION.md`

```md
| InstanceServiceUrls | `packages/ui/src/components/sections/openchamber/InstanceServiceUrls.tsx` | `src/ui/instance-service-urls.tsx` | The host supplies normalized service info and opens URLs. NSH displays the button's title as a native hover hint; Chromium's title popup lives outside the reference layout tree. |
```

### Lifted props

- `info`: the normalized `{ port, tunnelUrl }` result of the React effect that reads `/api/system/info` through `@/lib/runtime-fetch`. The caller owns the request, cancellation and normalization. While the result is absent, unavailable or empty, there are no controls.
- `openExternalUrl`: the action from `@/lib/url`. The caller applies the HTTP(S) URL policy and opens the destination through its platform. With no action supplied, pressing has no effect.

### Needs from other units

- `settings-section` supplies `SettingsFieldRow` with `label`, `alignEnd={false}`, `controlClassName="min-h-8"`, and the links as `children`.

### Controls

- Application and tunnel are buttons named by their full URLs. Their translated titles are hover hints and accessible descriptions.
- Tab focuses the application button before the tunnel button when both are shown, including in RTL. Keyboard focus adds the interactive hover fill. Pointer hover brightens the URL and icon.
- Click, tap, Enter, and Space open the focused or pressed button's URL once. Opening the URL does not change the row. React has no disabled button branch; a missing URL has no button or focus stop.
