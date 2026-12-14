# Tracker reply registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { TrackerReplyFixture } from "./fixtures/tracker-reply";
  ["tracker-reply", TrackerReplyFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { TrackerReplyFixture } from "./tracker-reply";
  ["tracker-reply", TrackerReplyFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/references/TrackerReply.tsx": {
      "module": "src/ui/tracker-reply.tsx",
      "exports": {
        "TrackerReply": "TrackerReply"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "chat-1",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_chat_1 from "./chat-1.svg";
  "chat-1": icon_chat_1,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Tracker reply | `packages/ui/src/components/references/TrackerReply.tsx` | `src/ui/tracker-reply.tsx`: scoped drafts, comment submission and retry, shortcut tooltip, and success and error toasts | The host supplies the tracker account, API and draft store. The shared native `Textarea` does not expose IME composition, the browser emoji picker, or a separator role for its resize handle. Capability gating and detail-read ordering belong to the parent. |
```

## Lifted props

| Prop | React module | When omitted |
|---|---|---|
| `account` | `stores/useTrackerAuthStore.ts` | A post requests the default account. The host supplies the resolved account for the item's instance. |
| `commentCreate` | `hooks/useRuntimeAPIs.ts` | No request is sent, matching a runtime without the trackers API. A nonempty draft still enables the button. |
| `drafts` | `components/references/trackerReplyDrafts.ts` | The editor starts empty and keeps text while mounted. Supply a store that treats `write(key, "")` as removal to restore drafts across remounts. Keys encode the runtime, provider, instance, account and item identifier. |
| `shortcut` | `lib/shortcuts/index.ts` | The tooltip shows `⌘ + Enter` on macOS and `Ctrl + Enter` elsewhere. |

## Needs from other units

- `Textarea` needs to surface native input composition and its end so the editor can skip submit shortcuts during IME composition. The focus-scoped native keymap handles Control and Command + Enter in the meantime. `rows={3}` does not change the default React field height: the shared minimum of 82 px already fits three lines.
- The shared native `Textarea` supplies its own input and resize handle. It uses an adjustable role and does not render the web emoji picker.
- `ReferencePreview` owns the tracker capability check. The detail reader owns ordering of old and refreshed results. The reply tests cover the editor's side of those boundaries: a parent can unmount it without losing its draft, and successful posts request one refresh while failures request none.

Native draft keys include the tracker instance. The same item identifier and default account can refer to different issues on two instances.
