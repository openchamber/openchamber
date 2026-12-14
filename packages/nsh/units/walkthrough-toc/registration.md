# walkthrough-toc registration

### packages/nsh/harness/Harness.tsx

```ts
import { WalkthroughTocFixture } from "./fixtures/walkthrough-toc";
  ["walkthrough-toc", WalkthroughTocFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { WalkthroughTocFixture } from "./walkthrough-toc";
  ["walkthrough-toc", WalkthroughTocFixture],
```

### packages/nsh/src/ui/icons/names.json

```json
  "bug",
  "flask",
  "tools",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_bug from "./bug.svg";
import icon_flask from "./flask.svg";
import icon_tools from "./tools.svg";
  "bug": icon_bug,
  "flask": icon_flask,
  "tools": icon_tools,
```

### packages/nsh/ui-units.json

```json
    "components/views/walkthrough/WalkthroughToc.tsx": {
      "module": "src/ui/walkthrough-toc.tsx",
      "exports": {
        "WalkthroughToc": "WalkthroughToc"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Walkthrough table of contents | `components/views/walkthrough/WalkthroughToc.tsx` | `src/ui/walkthrough-toc.tsx` | The active stop uses native current-step accessibility and reveals its own row with nearest scrolling. The files line exposes the paths as an accessibility hint. The browser's title tooltip is not part of the native row. |
```

## Lifted props

- `changedPathName` overrides the changed-path display. With no override the view uses the basename, including a trailing slash when it is present, as React does.

## Needs from other units

None.

Both fixtures show the empty view, progress with and without a total, and a short rail for externally changed active stops. Open the short rail with `case=walkthrough-toc-scroll`. The layout checks require React nodes for all expected stops and files; the native tests assert the exact accessible names, no disabled state, the press and keyboard callback arguments, and that external navigation reveals the row without invoking its callback. No React test mounts the component.
