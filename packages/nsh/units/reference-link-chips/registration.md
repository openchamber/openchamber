# reference-link-chips: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { ReferenceLinkChipsFixture } from "./fixtures/reference-link-chips";
```

```tsx
  ["reference-link-chips", ReferenceLinkChipsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReferenceLinkChipsFixture } from "./reference-link-chips";
```

```ts
  ["reference-link-chips", ReferenceLinkChipsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/message/parts/referenceLinkChips.tsx": {
      "module": "src/ui/reference-link-chips.tsx",
      "exports": {
        "referenceLinkChipsOf": "referenceLinkChipsOf",
        "useReferenceLinkChips": "useReferenceLinkChips",
        "ReferenceLinkChipsContext": "ReferenceLinkChipsContext",
        "withReferenceLinkChips": "withReferenceLinkChips"
      },
      "hand": true
    },
```

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| reference-link-chips | `components/chat/message/parts/referenceLinkChips.tsx` | `src/ui/reference-link-chips.tsx` | Written by hand (helpers, a context and a hook, no component). Finding links (`findWebLinks`) and building a chip (`referenceLinkChip`) are the admitted modules; a display part's linked item and the repository-link comparison come from modules NSH does not admit, so they are passed in (below). `useReferenceLinkChips` computes once from the matchers it is given, since `useRepositoryUrlMatcher` and `useTrackerUrlMatcher` are hooks over unadmitted stores. `ReferenceLinkChipsContext` is an NSH `context`; a chip's `key` is its `testID` (`<keyPrefix>-<start>`). |
```

## Lifted props

| Argument | On | Stands for (packages/ui module) | Absent |
|---|---|---|---|
| `sources.linkedItemOf` | `referenceLinkChipsOf`, `useReferenceLinkChips` | `linkedItemOfDisplayPart` (`components/chat/message/normalizeUserDisplayParts.ts`) | no chips |
| `sources.isSameRepositoryItemLink` | same | `isSameRepositoryItemLink` (`components/sourceBoard/openTrackerItem.ts`) | no chips |
| `matchers.urls`, `matchers.trackerUrls` | `useReferenceLinkChips` | `useRepositoryUrlMatcher()`, `useTrackerUrlMatcher()` (`lib/source-control/repositoryUrlMatcher.ts`, `lib/trackers/matchTrackerUrl.ts`) | no chips |

## Needs from other units

- `reference-link-chip-button` (not written yet): `ReferenceLinkChipButton` with React's props (`chip`, `url`) plus `testID`.
- `attachment-citation-chips` (not written yet): its `InlineTextNode` type.

## Main chat

- `src/chat/prompt-link-chips.tsx` draws the chips of a sent or pending prompt (React's `engine/native/user/userInlineText.ts`): a link becomes a chip only when the session, issue, pull request or tracker item it names came with the prompt as a context. Those contexts have no card of their own (`withCards` in `src/chat/message-contexts.ts`).
- `PartText` keeps the text: TypeScript passes the exact links that have a chip and a callback that draws one, and `link_chips.rs` puts it in the line. Only prompts get this Markdown plugin, because a text read with a plugin is read from its start on every change.
- `promptTexts` in `src/stores/transcript.ts` depends on the pending prompts too: a sent prompt keeps its preview until the source has its text.
