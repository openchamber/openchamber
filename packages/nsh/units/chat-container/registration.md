# Chat container

## `packages/nsh/harness/Harness.tsx`

```tsx
import { ChatContainerFixture } from "./fixtures/chat-container";
  ["chat-container", ChatContainerFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { ChatContainerFixture } from "./chat-container";
  ["chat-container", ChatContainerFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/ChatContainer.tsx": {
      "module": "src/ui/chat-container.tsx",
      "exports": {
        "ChatContainer": "ChatContainer"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Chat container | `components/chat/ChatContainer.tsx` | `src/ui/chat-container.tsx` | Composes the native transcript, composer, search and status surfaces from host-resolved selection, sync and timeline state. |
```

## Lifted props

- `useChatColumnSelection`, `useChatColumnScope`, `useAutoOpenDraft`, `useSessionUIStore`: `currentSelection`, `effectiveSessionDirectory`, `currentSessionKey`, `liveSessionId`, `draftOpen`, `onAutoOpenDraft`, `revealGate` and `openSession`. The host owns live/held selection, pinned navigation, cache retention and opening the draft. Omitting the selection uses the pinned origin or an unselected column.
- `useGlobalSyncStore`, `useDeviceInfo`, `isVSCodeRuntime`, `useChatSurfaceMode`, `useUIStore`, `getScaledTypographyStyle`: `initError`, `isMobile`, `isVSCode`, `chatSurfaceMode`, `isExpandedInput`, `questionsInChat`, `chatTypographyStyle`, `messageSearchEnabled` and `searchShortcut`.
- `useColumnMessages`, `useColumnSessionActivity`, `useRetryOverlay`, `useColumnSessionLoad`, `useColumnPromptReadOnly` and `isCachedTranscriptRecord`: coalesced timeline records, current streaming phase and status, retry presentation, load and hydration state, cached-row presence, session permissions and read-only state. Absent data defaults to an idle, empty transcript.
- `useComposerPresentation`, `useStatusOverlayHeight`, `useWorkStatusPlacement`: composer layout, ref and measurement callbacks and panel placement. The shell's right-slot owner supplies `renderInHost` for a docked panel.
- `useChatColumnControls`, `useColumnTimelineScroll`, `useColumnHistory`, `useColumnTurnNavigation`, `useColumnQuoteNavigation`: dialog, viewport, timeline navigation and scrolling results and callbacks. DOM references are not passed to native children; quote and search get their native surfaces.

## Needs from other units

- `ChatEmptyState` receives the lifted initialization error. `ChatViewport`, `ComposerSlot`, `ChatQuoteHighlightLayer`, `ChatSearchBar`, `TimelineDialog`, `WorkStatusPanel`, `ReturnToParentButton`, `LeadDigestRow`, `session-placeholder` and the reply-start action retain their own interactions.
- Browser `ChatColumnProviders`, composer owner, form dock mode context, scroll shadow observer and search pointer ownership are not transplanted. The shell still needs column-scoped providers, a form-dock-mode bridge, native scrollbar shadows, and pointer-only search routing; the present shortcut is scoped to focus within the column.
- `useSessionRecordRefresh`, `useColumnAutoReadAloud`, linked-message handling and scope-demand subscriptions are host effects. Their browser hooks are not copied into this unit.
- Both fixtures select `host.params.state` / `?state=<id>` due to shared selection and auth stores. The default fixture compares the empty chat layout; the other states require runtime proof. Draft exit animation, stopped-space state, right-slot and overlay placement, pinned navigation and quote navigation are not paired in this fixture.
