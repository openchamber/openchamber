## `packages/nsh/harness/Harness.tsx`

```tsx
import { FooterSheetActionsFixture } from "./fixtures/use-footer-sheet-actions";
  ["use-footer-sheet-actions", FooterSheetActionsFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { FooterSheetActionsFixture } from "./use-footer-sheet-actions";
  ["use-footer-sheet-actions", FooterSheetActionsFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/message/body/useFooterSheetActions.tsx": {
      "module": "src/ui/use-footer-sheet-actions.tsx",
      "exports": {
        "buildFooterSheetActions": "buildFooterSheetActions",
        "FooterSheetAction": "FooterSheetAction",
        "useFooterSheetActions": "useFooterSheetActions"
      },
      "hand": true
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "arrow-left-right",
  "booklet",
  "chat-new",
  "image-download",
  "link",
  "pushpin-2",
  "pushpin-2-fill",
  "volume-up",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_arrow_left_right from "./arrow-left-right.svg";
import icon_booklet from "./booklet.svg";
import icon_chat_new from "./chat-new.svg";
import icon_image_download from "./image-download.svg";
import icon_link from "./link.svg";
import icon_pushpin_2 from "./pushpin-2.svg";
import icon_pushpin_2_fill from "./pushpin-2-fill.svg";
import icon_volume_up from "./volume-up.svg";
  "arrow-left-right": icon_arrow_left_right,
  "booklet": icon_booklet,
  "chat-new": icon_chat_new,
  "image-download": icon_image_download,
  "link": icon_link,
  "pushpin-2": icon_pushpin_2,
  "pushpin-2-fill": icon_pushpin_2_fill,
  "volume-up": icon_volume_up,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Footer sheet actions | `packages/ui/src/components/chat/message/body/useFooterSheetActions.tsx` | `src/ui/use-footer-sheet-actions.tsx` | The hook returns action descriptors. Its callers own the sheet, dismissal, and row focus. No colocated React tests. |
```

## Image action

`imageExportTarget` names the `share-image` action and picks its icon, as React does. The caller passes the resolved target: a page that cannot copy images gives `file` whatever the setting says. Without the prop the action keeps the file wording.

## Lifted props

None. The hook already receives action inputs from its caller. NSH supplies translations, icons and copy confirmation through its local modules.

## Needs from other units

None. The fixtures use the existing `MobileSheetRow` to exercise the action descriptors. The row supplies the button role and accessible name, skips disabled rows in Tab order, and activates the focused button by Enter or Space. It paints an active fill while pressed.
