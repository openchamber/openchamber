## packages/nsh/harness/Harness.tsx

```tsx
import { AppLinkConfirmDialogClosedFixture, AppLinkConfirmDialogFixture, AppLinkConfirmDialogNarrowFixture, AppLinkConfirmDialogRtlFixture } from "./fixtures/app-link-confirm-dialog";
  ["app-link-confirm-dialog", AppLinkConfirmDialogFixture],
  ["app-link-confirm-dialog-closed", AppLinkConfirmDialogClosedFixture],
  ["app-link-confirm-dialog-narrow", AppLinkConfirmDialogNarrowFixture],
  ["app-link-confirm-dialog-rtl", AppLinkConfirmDialogRtlFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { AppLinkConfirmDialogClosedFixture, AppLinkConfirmDialogFixture, AppLinkConfirmDialogNarrowFixture, AppLinkConfirmDialogRtlFixture } from "./app-link-confirm-dialog";
  ["app-link-confirm-dialog", AppLinkConfirmDialogFixture],
  ["app-link-confirm-dialog-closed", AppLinkConfirmDialogClosedFixture],
  ["app-link-confirm-dialog-narrow", AppLinkConfirmDialogNarrowFixture],
  ["app-link-confirm-dialog-rtl", AppLinkConfirmDialogRtlFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/AppLinkConfirmDialog.tsx": {
      "module": "src/ui/app-link-confirm-dialog.tsx",
      "exports": {
        "AppLinkConfirmDialog": "AppLinkConfirmDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| App link confirm dialog | `chat/AppLinkConfirmDialog.tsx` | `src/ui/app-link-confirm-dialog.tsx`: Cancel takes initial focus; dismissing settles Cancel; the other buttons select Open once or Trust and open | The host supplies the pending request, parsed scheme and settlement callback. For links taller than the dialog, NSH scrolls the URL and keeps the choices visible. |
```

## Lifted props

- `request` supplies the `url` from `components/chat/appLinkConfirmation.ts`'s pending-request snapshot. An absent request keeps the dialog closed.
- `scheme` supplies `getUrlScheme(url)` from `lib/url.ts`. An absent scheme uses the plain description. The React store rejects URLs with no scheme before publishing a request, so there is no visible plain-description state through the real store.
- `settleAppLinkConfirmation` stands in for the action from `components/chat/appLinkConfirmation.ts`. The native view forwards one choice per request object, matching the store's single settlement; a subsequent request receives its own choice. The host owns trust persistence and opening the application; without a callback there is no action.

## Needs from other units

- `button` has no `autoFocus` prop. `DialogContent` focuses its first control, which is Cancel.
- `dialog` has no localized close label or close test ID. This unit supplies the translated close button and delegates Escape and backdrop dismissal to `DialogContent`. The shared dialog has no popup scroller; this unit scrolls the URL inside the popup.

## Fixture viewports

The open, closed and Arabic RTL fixtures use 1280 × 800. Capture `app-link-confirm-dialog-narrow` at 390 × 760 so the actual responsive footer breakpoint applies. Each fixture renders one pending request because the React store holds only one. `openchamber://` lets React exercise its real choices in the fixture: the app-link opener excludes that reserved scheme.

The React fixture keeps the close button's accessible name as an `aria-label` so its clipped screen-reader span does not appear as visible text in the layout dump.
