# reference-comments registration

### packages/nsh/src/ui/icons/names.json

```json
  "arrow-go-back",
  "attachment-2",
  "chat-1",
  "edit",
  "git-commit",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_go_back from "./arrow-go-back.svg";
import icon_attachment_2 from "./attachment-2.svg";
import icon_chat_1 from "./chat-1.svg";
import icon_edit from "./edit.svg";
import icon_git_commit from "./git-commit.svg";
  "arrow-go-back": icon_arrow_go_back,
  "attachment-2": icon_attachment_2,
  "chat-1": icon_chat_1,
  "edit": icon_edit,
  "git-commit": icon_git_commit,
```
### packages/nsh/harness/Harness.tsx

```tsx
import { ReferenceCommentsFixture } from "./fixtures/reference-comments";
  ["reference-comments", ReferenceCommentsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReferenceCommentsFixture } from "./reference-comments";
  ["reference-comments", ReferenceCommentsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/references/ReferenceComments.tsx": {
      "module": "src/ui/reference-comments.tsx",
      "exports": {
        "ReferenceComments": "ReferenceComments"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Reference comments | `references/ReferenceComments.tsx` | `src/ui/reference-comments.tsx`: the timeline of a tracker item or pull request (comments with avatar, author, relative time, context and answer badge; review threads with replies, the folded resolved summary, reply editor, resolve, answer and collapse; commit groups; cross-references), the comment menu (edit in place with a remembered draft, delete after a confirm dialog), send to agent, the hover reveal of row actions (shown on touch) | `MarkdownSuggestionContext` (a review comment's suggestion base) has no consumer in the NSH markdown renderer. Focus returning to the menu trigger after the editor closes (`requestAnimationFrame` on a DOM ref) is not ported. A link's modifier-click to open in the browser is a plain press. `useAvatarImage` is the image's own `onError` |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `links?: { repository, directory, issuePrefix, changeRequestPrefix }` | `ReferenceLinksContext` (`components/references/referenceLinks.ts`) | No repository, `#` prefixes |
| `rewriteMarkdown?: (markdown) => string` | `ReferenceMarkdownRewriteContext` (`components/references/projectUploads.ts`) | The body as written |
| `emojiShortcodesOf?: (markdown) => EmojiShortcodes \| null` | `useEmojiShortcodes(body)` (`lib/emoji/shortcodes`) | `null` |
| `openLink?: (url) => void` | `useOpenChatLink(directory)` (`components/chat/useOpenChatLink`) | `openUrl` |

## Needs from other units

- markdown-renderer: `SimpleMarkdownRenderer` with React's props plus `testID`.
- reference-markdown-editor: `ReferenceMarkdownEditor` with React's props (`value`, `onChange(text)`, `onSubmit`, `onCancel`, `placeholder`, `disabled`, `autoFocus`, `aria-label`).
- row-tooltip: `HoverTooltip({ label, side, children })`.

## Fix pass

- New state in both fixtures: `comments-variants` (a delete-only conversation comment, a single commit, a reference to another repository without title or time, an unmarked answer that can be marked, resolved threads with no reply and with one translated reply).
- The React fixture now tags the thread actions (reply, resolve, answer, collapse, in the order React draws the ones present), the reply editor, the comment menu trigger and "send to agent", so the interactions on them play on both fixtures.
- interactions.json: opening and Escape-closing a reply, collapsing a shown resolved thread, showing resolved threads with no and one reply, hover on reply and the reference chip, focus on the menu trigger.
- Behavior test, from `ReferenceComments.reply.test.tsx`: the reply posts the editor's text once with the thread id and closes (Send and Mod+Return), Escape closes a reply and keeps its text for the next open. The emoji picker case and the editor's type and height belong to `reference-markdown-editor`. Also: the three resolved summaries, the single commit and cross-repository label, marking an answer, a delete-only menu, saving a changed edit with the new body, cancelling the delete confirm; the layout comparison must compare at least one node.
