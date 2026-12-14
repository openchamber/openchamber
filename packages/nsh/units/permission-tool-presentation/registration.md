## packages/nsh/harness/Harness.tsx

```tsx
import { PermissionToolPresentationFixture } from "./fixtures/permission-tool-presentation";
  ["permission-tool-presentation", PermissionToolPresentationFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { PermissionToolPresentationFixture } from "./permission-tool-presentation";
  ["permission-tool-presentation", PermissionToolPresentationFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/permissionToolPresentation.tsx": {
      "module": "src/ui/permission-tool-presentation.tsx",
      "exports": {},
      "values": {
        "getPermissionToolPresentation": "getPermissionToolPresentation",
        "getToolDisplayName": "getToolDisplayName"
      },
      "hand": true
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "cloudflare",
  "linear",
  "pencil-ai",
  "tools",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_cloudflare from "./cloudflare.svg";
import icon_linear from "./linear.svg";
import icon_pencil_ai from "./pencil-ai.svg";
import icon_tools from "./tools.svg";
  "cloudflare": icon_cloudflare,
  "linear": icon_linear,
  "pencil-ai": icon_pencil_ai,
  "tools": icon_tools,
```

## packages/nsh/DOCUMENTATION.md

```md
| Permission tool presentation | `packages/ui/src/components/chat/permissionToolPresentation.tsx` | `src/ui/permission-tool-presentation.tsx`: tool names and decorative icons for permission prompts | None. The React module exports two helpers and has no controls or colocated tests. |
```

## Lifted props

None.

## Needs from other units

None. The existing Native Shell `Icon` is wrapped in a view that hides the decorative glyph from assistive technology, matching React's `aria-hidden`.

The paired fixtures cover the known aliases, exact and prefixed extension names, unrelated names, the empty action, and RTL. Tool names are identifiers supplied by the permission request; the helper has no translated interface copy or controls.
