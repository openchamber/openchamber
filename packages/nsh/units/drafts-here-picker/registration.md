# Drafts here picker

## Lifted props

| Prop | Source | When omitted |
|---|---|---|
| `storedDrafts` | `stores/useSessionDraftsStore.ts` | The picker reads `useSessionDraftsStore` itself, as React does. The input includes the runtime key so a switch cannot show the previous runtime's drafts. |
| `draftLabel` | `components/session/sidebar/works/useSessionDraftRow.ts` | Without `onOpenDraft` each row runs `useSessionDraftRow` and shows its label; with it, the translated attachment count. Supply the first nonblank line of the draft, trimmed, or an empty string for that fallback. |
| `draftTimeLabel` | `components/session/sidebar/utils.tsx`, `formatSessionCompactDateLabel` | `formatSessionCompactDateLabel`. |
| `onOpenDraft` | `components/session/sidebar/works/useSessionDraftRow.ts`, `open` | Each row runs `useSessionDraftRow` and selection calls its `open`, as React does. A host that passes it owns switching the composer, restoring attachments and reporting an incomplete restore. |
| `onDiscardDraft` | `components/session/sidebar/works/useSessionDraftRow.ts`, `discard` | Without `onOpenDraft`, the row's `useSessionDraftRow` `discard`; with it, discard leaves the data as supplied. |

`open` and `onOpenChange` optionally control the menu and sheet. Directory, draft identity and target still come from the admitted `sync/session-ui-store.ts`.

## Needs from other units

- `DropdownMenu` positions and scrolls the popup in the native window. It has no `constrainToMain` boundary or way to supply a popup height-morph ref.
- `MobileSheetRow` takes strings for `label` and `meta`. The React row uses an italic, normal-weight label and 12 px timestamp; the native row uses the shared row typography.
- `Button` does not expose a tooltip or both sets of trigger bindings on one view. The desktop picker puts `TooltipContent` on the native menu trigger. It inherits the native tooltip's hover behavior; React's touch/pen long-press suppression is not available on that trigger.
- `MobileOverlayPanel` uses the shared `panel-close` and `panel-overlay` IDs. The fixture opens at most one sheet per capture.

## Fixture states

The default fixture shows desktop, narrow and mobile triggers together. These states share one draft store. Start other states separately so each can seed that store and open its own popup. Pass its full ID as `state` in NSH and as `?state=<id>` or `#<id>` in React. `interactions.json` uses those full IDs in `from`.

The React picker has no colocated tests. `useSessionDraftRow.test.tsx` tests discarding the draft already in the composer from the sidebar; the picker excludes that draft.

## packages/nsh/harness/Harness.tsx

```tsx
import { DraftsHerePickerFixture } from "./fixtures/drafts-here-picker";
  ["drafts-here-picker", DraftsHerePickerFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { DraftsHerePickerFixture } from "./drafts-here-picker";
  ["drafts-here-picker", DraftsHerePickerFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/composer/ui/DraftsHerePicker.tsx": {
      "module": "src/ui/drafts-here-picker.tsx",
      "exports": {
        "DraftsHerePicker": "DraftsHerePicker",
        "MobileDraftsHerePicker": "MobileDraftsHerePicker"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "edit",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_edit from "./edit.svg";
  "edit": icon_edit,
```

## packages/nsh/DOCUMENTATION.md

```md
| Drafts here picker | `components/chat/composer/ui/DraftsHerePicker.tsx` | `src/ui/drafts-here-picker.tsx`: desktop menu with discard, mobile sheet, active runtime and exact-directory filtering | The host supplies saved drafts, row labels and actions. The native menu uses window bounds; the mobile row primitive takes plain strings. |
```

## Unadmitted modules used

- `stores/useSessionDraftsStore.ts`, `components/session/sidebar/works/useSessionDraftRow.ts` (and its `openSessionDraft.ts`, `lib/chatDraftPersistence.ts`), `components/session/sidebar/utils.tsx` (`formatSessionCompactDateLabel`): the picker's drafts, rows and times when its host passes none, which is how `DraftTargetSelectors` mounts it.
