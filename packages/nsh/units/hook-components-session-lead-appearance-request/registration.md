# leadAppearanceRequest for NSH

`packages/ui/src/components/session/leadAppearanceRequest.ts` is ported to `src/ported/components/session/leadAppearanceRequest.ts`. Every export keeps its name and shape: `useLeadAppearanceRequest` (a Zustand store through the state binding), `LeadAppearanceRequest`, `LeadAppearanceAnchor`, `openLeadAppearance`, `closeLeadAppearance`. The nearest-mark choice, the pointer and keyboard fallbacks and the runtime capture (`@/lib/runtime-switch`, NSH's port) are unchanged.

## What was replaced

| React | NSH |
|---|---|
| `Pick<Element, "getBoundingClientRect">` returning a `DOMRect` | `{ getBoundingClientRect(): MeasuredRect }`, a plain rect (`x`, `y`, `width`, `height`, `left`, `top`, `right`, `bottom`). A view's caller builds it from its last `onLayout` page bounds or `ViewRef.measure()`. |
| `new DOMRect(x, y, 0, 0)` for the pointer | `measuredRect(x, y, 0, 0)` |
| default `find`: `document.querySelector('[data-session-row="…"]')` and `[data-session-tab="…"]` | default `find`: a registry the rows and tabs fill with `registerSessionMark("data-session-row" \| "data-session-tab", sessionId, mark \| null)` while they are shown; an explicit `find` still works as in React |

## Lifted props

None. `registerSessionMark` stands for the `data-session-row` and `data-session-tab` attributes the session row (`session-node-item`) and the session tab strip (`session-tabs-strip`) put on their elements; those units register their mark while mounted and clear it on cleanup.

## Not ported

Nothing else.

## Tests

`packages/ui/src/components/session/leadAppearanceRequest.test.ts` maps to `tests/ported/components/session/lead-appearance-request.test.ts` case for case (pointer and keyboard fallbacks, the nearer of row and tab, a zero-size mark skipped), plus the registry lookup and `closeLeadAppearance`.

## Importers

- `hand-to-lead-menu` (`components/session/sidebar/sessions/HandToLeadMenu.tsx`)
- `lead-appearance` (`components/session/LeadAppearance.tsx`)
- `mobile-work-rows` (`apps/mobileSidebar/MobileWorkRows.tsx`)
- `mobile-session-row` (`apps/mobileSidebar/MobileSessionRow.tsx`)
- register the marks: `session-node-item` (`components/session/sidebar/sessions/SessionNodeItem.tsx`), `session-tabs-strip` (`components/layout/SessionTabsStrip.tsx`)
