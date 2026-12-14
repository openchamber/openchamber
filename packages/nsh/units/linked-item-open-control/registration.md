# Registration

## packages/nsh/harness/Harness.tsx

```tsx
import { LinkedItemOpenControlFixture } from "./fixtures/linked-item-open-control";
  ["linked-item-open-control", LinkedItemOpenControlFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { LinkedItemOpenControlFixture } from "./linked-item-open-control";
  ["linked-item-open-control", LinkedItemOpenControlFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/LinkedItemOpenControl.tsx": {
      "module": "src/ui/linked-item-open-control.tsx",
      "exports": {
        "LinkedItemOpenControl": "LinkedItemOpenControl"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Linked item open control | `session/LinkedItemOpenControl.tsx` | `src/ui/linked-item-open-control.tsx` | NSH hands HTTP(S) links to the system opener. Browser tab and context-menu actions have no counterpart. The caller supplies the URL classification and app-link confirmation action because their React modules are not admitted. |
```

## Lifted props

- `isExternalHttpUrl`: supplies the result of `@/lib/url`'s `isExternalHttpUrl(url)`. Omitted uses the non-HTTP button branch.
- `openAppLinkWithConfirmation`: supplies the action from `@/components/chat/appLinkConfirmation`. It receives the unchanged URL and owns scheme validation, trust, and confirmation. Omitted opens nothing.
- `openExternalUrl`: overrides the browser's default anchor navigation in the fixture. The default opens a classified HTTP(S) URL with NSH's system opener.

## Keyboard and accessibility

Both controls take Tab focus and paint the keyboard focus fill. Enter activates either control; Space activates only the button. Presses stay on the control. The web link has role `link` and the app-link control has role `button`. Both are enabled and unnamed in React, since the glyph is decorative. The parent's dimmed style does not disable either control. The component itself has no pending, loading, disabled, error, or dialog state.

There are no colocated React tests for `LinkedItemOpenControl`. The tests of app-link trust and confirmation belong to the confirmation service; this unit checks that the service is called once with the original URL.
