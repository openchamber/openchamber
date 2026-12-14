# Reference preview

## `packages/nsh/harness/Harness.tsx`

```tsx
import { StatePillFixture } from "./fixtures/reference-preview";
  ["reference-preview", StatePillFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { StatePillFixture } from "./reference-preview";
  ["reference-preview", StatePillFixture],
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "link",
  "record-circle",
  "git-close-pull-request",
  "git-pr-draft",
  "chat-check",
  "discuss",
  "chat-off",
  "checkbox-blank-circle",
  "file-list-2",
  "pencil",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_link from "./link.svg";
import icon_record_circle from "./record-circle.svg";
import icon_git_close_pull_request from "./git-close-pull-request.svg";
import icon_git_pr_draft from "./git-pr-draft.svg";
import icon_chat_check from "./chat-check.svg";
import icon_discuss from "./discuss.svg";
import icon_chat_off from "./chat-off.svg";
import icon_checkbox_blank_circle from "./checkbox-blank-circle.svg";
import icon_file_list_2 from "./file-list-2.svg";
import icon_pencil from "./pencil.svg";
  "link": icon_link,
  "record-circle": icon_record_circle,
  "git-close-pull-request": icon_git_close_pull_request,
  "git-pr-draft": icon_git_pr_draft,
  "chat-check": icon_chat_check,
  "discuss": icon_discuss,
  "chat-off": icon_chat_off,
  "checkbox-blank-circle": icon_checkbox_blank_circle,
  "file-list-2": icon_file_list_2,
  "pencil": icon_pencil,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Reference preview | `components/references/ReferencePreview.tsx` | `src/ui/reference-preview.tsx` | Repository and tracker read results and display preferences come from the host. See the unit registration for the Markdown, image and editor integration still needed. |
```

## Lifted props

- `sourceControlProvider` and `trackerDescriptor`: `lib/source-control/providers/registry` and `lib/trackers/registry`. The fallback is the respective unknown descriptor.
- `display` and `onDisplayChange`: `stores/useReferencePreviewDisplayStore` and the persistence in `previewDisplayMenu`. Both switches default off. The caller can share settings across previews and persist changes.
- `repositoryReadContext`: `components/references/referenceSources`; the account identity scopes the reply drafts. No context uses the empty account scope.
- `rewriteMarkdown`: `components/references/projectUploads`; missing means render the Markdown as received.
- `referenceLinks`: `components/references/referenceLinks`; passes the issue and change link context to Markdown and the activity list.
- `textDraft` and `onTextDraftChange`: `components/references/referenceTextDrafts`; the host supplies the draft of the selected reference, keyed by runtime, provider and URL, and receives writes or a clear for the specific reference. With no draft, the editor starts from the reference title and the full body when available.

## Needs from other units

- `preview-display-menu`: this preview supplies `display`, `onDisplayChange` and `testID` so changes are reflected immediately in the content. Confirm the shared prop names when integrating; the production caller owns persistence.
- `collapsed-body` and `reference-comments-section`: use the lifted link context and raw Markdown rewrite in their respective render paths. The description is already rewritten before `ReferenceBody` renders.
- `use-reference-image-preview`: wire the gallery activation into Markdown image hits in the scope of this frame. The frame currently hosts the viewer; React's delegated DOM target search has no equivalent on a plain native `View`.
- `reference-markdown-editor`: retain description input focus, composition-aware shortcuts, and the coarse-pointer save/cancel row. The landed single-line `Input` exposes focus but not caret or composition callbacks.
- `reference-meta-editors`: the metadata grid needs shared label width across all `MetaRow` instances. This port preserves the rows and their order; their shared grid sizing is still pending.

## Behavior coverage

- `ReferencePreview.test.tsx`: pinned scroll boundaries, the diff checkbox, long content and the repository reply capability cases.
- `.changes.test.tsx`: patchset presence, selected SHA and private/topic flags.
- `.trackerFields.test.tsx`: same, stale, newer and removed detail field values.
- `.edit.test.tsx`: edit permissions, initial values, keyboard save and cancel, trimmed save input, rejection and in-flight guard. Dynamic item switches and multiline IME interaction still need coverage.
- `.trackerReply.test.tsx`: whether the slot is offered; sending, account-scoped drafts and retry belong to the real reply component and were not exercised by this fixture.
- `.references.test.tsx`: mentions and comments are supplied together in the activity fixture. The link label, activation and order assertions still need to follow the activity unit's IDs.
- `.comment.test.tsx`: the preview supplies the scoped actions to the activity unit. The menu, thread and confirmation cases are not fully mapped.
- `.display.test.tsx`: the fixture drives the real display menu and long bodies; complete activity sorting and thread/commit assertions still need the activity unit integrated.
