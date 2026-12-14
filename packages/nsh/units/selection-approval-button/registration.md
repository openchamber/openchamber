## `packages/nsh/harness/Harness.tsx`

```tsx
import { SelectionApprovalButtonFixture } from "./fixtures/selection-approval-button";
  ["selection-approval-button", SelectionApprovalButtonFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SelectionApprovalButtonFixture } from "./selection-approval-button";
  ["selection-approval-button", SelectionApprovalButtonFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/message/SelectionApprovalButton.tsx": {
      "module": "src/ui/selection-approval-button.tsx",
      "exports": {
        "SelectionApprovalButton": "SelectionApprovalButton"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "thumb-up",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_thumb_up from "./thumb-up.svg";
  "thumb-up": icon_thumb_up,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Selection approval button | `packages/ui/src/components/chat/message/SelectionApprovalButton.tsx` | `src/ui/selection-approval-button.tsx`: desktop tooltip, mobile label and scoped quote attachment | HTML button type has no native equivalent. The composer supplies its target, draft action and focus action. Notification rendering belongs to the toaster. |
```

## Lifted props

- `getScope` reads the current composer scope from `components/chat/composer/comment/MobileCommentComposerContext.ts`. An absent scope reports the translated attachment failure. The action checks that the returned scope belongs to the current runtime before writing.
- `addDraft` is the action from `stores/useInlineCommentDraftStore.ts`. An absent action reports the same error as a rejected write. Success still requires a draft ID.
- `focusInput` is the action from `components/chat/chatColumnSession.ts`. If supplied, it runs after successful desktop attachment and menu dismissal. Without a composer focus target, it has no effect.

The approval text still comes from the admitted `stores/useUIStore.ts`, including its default for blank preferences.

## Needs from other units

The shared `Button` does not accept a tooltip on its press target. The desktop branch uses one native press target with the shared ghost colors and `rowTooltip` content so the tooltip anchors to the same button for pointer and keyboard focus.

## Interaction coverage

Both controls are named buttons, activated by a click or tap, Return, or Space. Neither has a disabled variant. With no selection or empty Markdown, activation takes no action. The desktop tooltip opens after 300 ms of mouse hover or immediately on keyboard focus. Leaving, pressing, blurring, and Escape dismiss it. The mobile branch keeps its visible label and fades while pressed. Successful attachment dismisses the selection through `onSuccess`; desktop then focuses that composer's input and mobile leaves focus alone.

The narrow French label wraps, and the RTL frame reverses the icon and label order. The interaction fixture drives the tooltip through its real input paths. Error events reach the shared toast service. The test observes that service's message because the toaster is a separate unit.

The three approval cases in `TextSelectionMenu.render.test.tsx` cover attachment to a pinned composer, attachment to a mobile BTW composer, and errors followed by retry. The native behavior test asserts the quote draft payload, target and callback sequence across those cases. Pending input, attachment and queue stores belong to the composer and selection menu.
