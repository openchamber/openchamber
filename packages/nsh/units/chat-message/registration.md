# chat-message registration

### packages/nsh/harness/Harness.tsx

```ts
import { ChatMessageFixture } from "./fixtures/chat-message";
  ["chat-message", ChatMessageFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ChatMessageFixture } from "./chat-message";
  ["chat-message", ChatMessageFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/ChatMessage.tsx": {
      "module": "src/ui/chat-message.tsx",
      "exports": {
        "default": "ChatMessage"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| chat-message | `components/chat/ChatMessage.tsx` | `src/ui/chat-message.tsx` | Composes prompt bubbles and assistant rows with turn grouping, model metadata, history actions, streaming state and output previews. Empty user prompts stay hidden unless they carry a source. Pending steer and cached prompts cannot be forked or reverted. |
```

## Lifted props

- `visibleParts`, `agentMention`, and `nextUserHidden`: normalized display parts and mention/visibility results. Without enrichment, the view uses the message's existing typed parts and filters reasoning according to the UI preference.
- `currentContextAgent`, `savedSessionAgent`, and `fallbackModel`: context and session model selection. The message's actual agent, provider and model take precedence. Absent fallbacks, missing metadata stays empty.
- `cachedTranscript` and `showSteerWait`: transcript-cache identity and delayed steer outline. Without them, the body has no additional cache lock or elapsed wait; the actual pending flag still locks history actions.
- `tools`, `selection`, `guestActions`, and `bodyInputs`: expanded tool state, selection owner, resolved guest actions, and native message-body inputs. Without a tools owner the default starts collapsed. No selection/guest data means no corresponding actions.
- `setPinnedIntoContext`, `focusColumnInput`, `onCopyLink`, `onSaveAsSnippet`, `copyAssistantText`, and `copyText`: runtime actions. Native clipboard text is the fallback when a formatted copy owner is absent. Pin state comes from the session's authoritative metadata.
- `isMobile`, `isTablet`, `hasTouchInput`, `isVSCode`, `peek`, `stickyTurnHeader`, `columnMaxWidth`, `columnPadding`: device and transcript style results. Absent, the row uses normal desktop chat spacing.

## Needs from other units

- `message-body`, `guest-rail-icon`, `fade-in-on-reveal`, `message-selection-mark`, `steer-wait-outline`, and `tool-output-dialog`.
- Named copy, fork, revert, snippet and selection controls use the body unit's keyboard and pointer handling. The selection mark is a checkbox and the delayed steer label is a polite announcement. The preview owns focus until Escape or its Close button; the message stays mounted while open. The attachment preview test covers the prompt tile path from the transcript parity suite; the citation, assistant attachment and tool attachment paths still need full integrated callbacks and fixture states.
- The native transcript owner must supply slice context for segmented assistant rows. The reference fixture mounts the original React component; long transcript, guest actions, and formatted clipboard coverage remain unverified.
