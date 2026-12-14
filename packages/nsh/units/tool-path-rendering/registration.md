# tool-path-rendering registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ToolPathRenderingFixture } from "./fixtures/tool-path-rendering";
```

```tsx
  ["tool-path-rendering", ToolPathRenderingFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ToolPathRenderingFixture } from "./tool-path-rendering";
```

```ts
  ["tool-path-rendering", ToolPathRenderingFixture],
```

## packages/nsh/ui-units.json

The codemod could not draft this module (render helpers, no component), so it wrote no entry; the entry is:

```json
    "components/chat/message/parts/toolRow/toolPathRendering.tsx": {
      "module": "src/ui/tool-path-rendering.tsx",
      "exports": {
        "renderPathLikeGitChanges": "renderPathLikeGitChanges",
        "renderAnimatedPathWithIcon": "renderAnimatedPathWithIcon"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

No icons.

## packages/nsh/DOCUMENTATION.md

```md
| Tool path rendering | `chat/message/parts/toolRow/toolPathRendering.tsx` | `src/ui/tool-path-rendering.tsx`: `renderPathLikeGitChanges` and `renderAnimatedPathWithIcon` with React's arguments and an optional last `testID`; the folder is cut at its start (`textOverflow: "ellipsis-start"`, `writingDirection: "auto"`, aligned to the interface's start) as React's `direction: rtl; unicode-bidi: plaintext` with `oc-ui-start-align`; the name stays whole; the absolute root's `/` stays apart; the file icon and the generate effect as asked | `title` is a tooltip with the path (no browser title); the default `textClassName` is React's `TOOL_ROW_DESCRIPTION_CLASS` at the `sm` breakpoint (`text-[12.5px] leading-[24px]`), as `toolRowStyles.ts` is not a shared module and NSH has no breakpoints: below 640 px React's line is 20 px |
```

## Lifted props

None. `TOOL_ROW_DESCRIPTION_CLASS` of `toolRowStyles.ts` (not a shared module) is exported here as its NSH class string, the default of `textClassName`.

## Needs from other units

- `file-type-icon`: `FileTypeIcon` with React's `filePath`, `class` for `className`, and `testID`.
