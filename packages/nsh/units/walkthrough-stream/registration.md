# walkthrough-stream registration

## packages/nsh/harness/Harness.tsx

```tsx
import { WalkthroughStreamFixture } from "./fixtures/walkthrough-stream";
  ["walkthrough-stream", WalkthroughStreamFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { WalkthroughStreamFixture } from "./walkthrough-stream";
  ["walkthrough-stream", WalkthroughStreamFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/walkthrough/WalkthroughStream.tsx": {
      "module": "src/ui/walkthrough-stream.tsx",
      "exports": {
        "WalkthroughStream": "WalkthroughStream"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| WalkthroughStream | `components/views/walkthrough/WalkthroughStream.tsx` → `src/ui/walkthrough-stream.tsx` | Native section refs and layout events replace DOM observers and scroll targeting. The observation badge and note are separate layout children so multiline notes align next to the badge; in React, a wrapped note flows beneath the badge. |
```

## Lifted props

None. The file-run key preserves the React identifier format; the rest of `walkthroughFind` requires the web diff renderer and is not imported.

## Needs from other units

- `file-type-icon`, `file-reviewed-button` and `walkthrough-hunk-run` supply the file icon, review control and diff content. Each file run parses its merged patch with `fileDiffFromPatch` and passes the result as `fileDiff`; without it the hunk run draws no code.
- `use-whole-file-comment` supplies `toggle`, `isOpen`, `editor` and `cards`. `whole-file-comment-button` renders its control. The comment and review controls must accept `testID` on their pressable root.
- Hunk virtualization belongs to the diff unit; `data-diff-virtual-root` and `data-diff-virtual-content` are browser attributes.

## Controls

- Stop, file and uncovered disclosures respond to click, Enter and Space. The focused control keeps focus as its content opens or folds. Its accessibility role is button; stops use the translated expand or collapse label, files announce their paths, and the uncovered control announces the translated change count. Each reports its expanded state.
- The whole file row is the disclosure, as in React, with the comment and review buttons inside it. Activating either button leaves the disclosure alone. Review exposes pressed state and its translated mark or unmark label. Comment exposes pressed state and its translated comment-on-file label; opening it gives focus to the inline comment editor.
- Importance and observation badges expose their explanatory tooltips through the shared tooltip.
