## `packages/nsh/harness/Harness.tsx`

```tsx
import { JsonSummaryViewFixture } from "./fixtures/json-summary-view";
  ["json-summary-view", JsonSummaryViewFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { JsonSummaryViewFixture } from "./json-summary-view";
  ["json-summary-view", JsonSummaryViewFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/message/parts/JsonSummaryView.tsx": {
      "module": "src/ui/json-summary-view.tsx",
      "exports": {
        "JsonSummaryView": "JsonSummaryView"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| JsonSummaryView | `packages/ui/src/components/chat/message/parts/JsonSummaryView.tsx` | `src/ui/json-summary-view.tsx`: JSON summaries, disclosures, preview truncation, and links | Native disclosure buttons replace HTML `details` and `summary`; key hints use native tooltips in place of browser `title` popups. |
```

## Lifted props

`openChatLink?: (url: string) => void` carries the handler returned by `packages/ui/src/components/chat/useOpenChatLink.ts` for the effective directory. `ChatExternalLink` owns the fallback to the system browser when the handler is absent.

## Needs from other units

- `block-line` exports `BlockLine`. The summary passes `bottomOffset={4}`, `onToggle`, and `stripTestID` for the hit area. The hit area is pointer-only and hidden from assistive technology.
- `chat-external-link` exports `ChatExternalLink`. The summary passes `href`, `title`, `className`, `children`, `testID`, and the optional `openChatLink` handler. The link owns accessibility, activation, and browser fallback.

## Disclosure behavior

The header is an enabled button named by the displayed summary. Tab focuses it; Enter, Space, and pointer presses toggle it. Keyboard focus stays on the header. The line inside the body only takes pointer presses and closes its section. Hover mutes the header text, and keyboard-visible focus fills the row.

Closing a section unmounts its body. The unit remembers changed disclosure states by JSON path so reopening the parent restores the child's state. Links receive focus by Tab, open by Enter or a press, and dim on hover. The React fixtures stop at the browser-open boundary to keep the reference page in place.

The labels, counts, and previews are JSON data and syntax. React has no translation keys for them and writes counts as plain decimal digits in every locale.

## Measured in React

The React fixture gives the measured part `display: flow-root`. NSH margins do not collapse, so with it both sides count the inner margin in the same box. Nothing moves on screen.
