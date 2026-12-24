# BTW panel

## packages/nsh/harness/Harness.tsx

```tsx
import { BtwPanelFixture, btwPanelVariants } from "./fixtures/btw-panel";
  ["btw-panel", BtwPanelFixture],
  ...btwPanelVariants,
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { BtwPanelFixture, btwPanelVariants } from "./btw-panel";
  ["btw-panel", BtwPanelFixture],
  ...btwPanelVariants,
```

## packages/nsh/ui-units.json

```json
    "components/chat/btw/BtwPanel.tsx": {
      "module": "src/ui/btw-panel.tsx",
      "exports": {
        "BtwPanel": "BtwPanel"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| BTW panel | `components/chat/btw/BtwPanel.tsx` | `src/ui/btw-panel.tsx`: pending, creating, expanded transcript and collapsed strip | The composer owner binds live fork state, transcript scrolling and fork actions. |
```

## Lifted props

- `panel` carries `useBtwPanelState`'s parent-scoped identity and dock stage. `onSetCollapsed` updates `useBtwStore` for that parent.
- `transcript` carries the `useBtwSessionData` result after `filterBtwTailMessages` and `readSessionNotice`. The owner resolves availability with `ensureSessionRenderable`, and scopes status, records, tool content requests and streaming to the fork's directory. It also supplies the `useBtwTranscriptFollow` equivalent through the shared list props.
- `collapsedBusy` carries the busy or retry state from `useSessionStatus`. The expanded working indicator comes from `transcript.sessionIsWorking`, accounting for blocking requests.
- `forms`, `recoveredQuestions` and `permissions` carry the scoped requests and the actions required by the corresponding cards. The owner supplies runtime/directory/session/form keys and drops settled drafts via its equivalent of `useDropSettledFormDrafts`. `errorNotice` carries the fork-scoped error notice state.
- `frameMaxHeight` and `bodyMaxHeight` carry the mobile viewport result from `useMobileAutocompleteMaxHeight` and the body viewport cap.
- `onPromote` and `onDestroy` stand for `promoteBtwSession` and `destroyBtwSession`. The owner handles session creation, promotion navigation and closing; the panel reports unsuccessful actions.

## Needs from other units

- `ComposerFloatingPanel` supplies positioning, panel chrome and entry motion. Nested motion presence exit timing was not ported.
- `MessageList` owns its native scroll target, overlay scrollbar, peek selection boundary and row interactions. The React-only scroll-shadow mutation observer and DOM ref are not used by the panel.
- Missing units are allowed by the static check, so the shared transcript and footer contracts need checking once all the units are assembled.

## React test coverage

- `BtwPanel.test.tsx`: the live panel filters its rows in `src/app/btw/btw-tail.ts`, so `tests/app/btw-tail.test.ts` checks the inherited boundary, comments and session notices there. Quote expansion is the shared transcript's (`tests/ui/parts-user-context-part.test.tsx`).
- `BtwPanel.activity.test.tsx`: folding is the shared transcript's (`tests/chat/transcript.test.tsx`).
- `BtwPanel.forms.test.tsx`: both frames mount the panel and its forms with scoped draft ownership. The behavior tests compare the actual input values across parent switches and form settlement in either parent.
- `BtwPanel.tool-completion.test.tsx`: exact read arguments, parent store isolation, and removal during completion remain integration cases for the shared transcript's fork-scoped data owner; this panel passes the fork's directory and contents through.
- `useBtwPanelState.test.ts` covers a separate hook and its dock ownership rules.
