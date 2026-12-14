# Context pages header registration

## packages/nsh/harness/Harness.tsx

```
import { ContextPagesHeaderFixture } from "./fixtures/context-pages-header";
  ["context-pages-header", ContextPagesHeaderFixture],
  ["pages", ContextPagesHeaderFixture],
  ["pages:review", ContextPagesHeaderFixture],
  ["context-pages-header-page", ContextPagesHeaderFixture],
  ["context-pages-header-list", ContextPagesHeaderFixture],
  ["context-pages-header-untitled", ContextPagesHeaderFixture],
  ["context-pages-header-no-directory", ContextPagesHeaderFixture],
  ["context-pages-header-narrow", ContextPagesHeaderFixture],
  ["context-pages-header-rtl", ContextPagesHeaderFixture],
  ["context-pages-header-below-cutoff", ContextPagesHeaderFixture],
  ["context-pages-header-at-cutoff", ContextPagesHeaderFixture],
  ["context-pages-header-wide-list", ContextPagesHeaderFixture],
  ["context-pages-header-no-tab", ContextPagesHeaderFixture],
  ["context-pages-header-other-tab", ContextPagesHeaderFixture],
  ["context-pages-header-arabic", ContextPagesHeaderFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { ContextPagesHeaderFixture } from "./context-pages-header";
  ["context-pages-header", ContextPagesHeaderFixture],
  ["pages", ContextPagesHeaderFixture],
  ["pages:review", ContextPagesHeaderFixture],
  ["context-pages-header-page", ContextPagesHeaderFixture],
  ["context-pages-header-list", ContextPagesHeaderFixture],
  ["context-pages-header-untitled", ContextPagesHeaderFixture],
  ["context-pages-header-no-directory", ContextPagesHeaderFixture],
  ["context-pages-header-narrow", ContextPagesHeaderFixture],
  ["context-pages-header-rtl", ContextPagesHeaderFixture],
  ["context-pages-header-below-cutoff", ContextPagesHeaderFixture],
  ["context-pages-header-at-cutoff", ContextPagesHeaderFixture],
  ["context-pages-header-wide-list", ContextPagesHeaderFixture],
  ["context-pages-header-no-tab", ContextPagesHeaderFixture],
  ["context-pages-header-other-tab", ContextPagesHeaderFixture],
  ["context-pages-header-arabic", ContextPagesHeaderFixture],
```

## packages/nsh/ui-units.json

```
    "components/layout/ContextPagesHeader.tsx": {
      "module": "src/ui/context-pages-header.tsx",
      "exports": {
        "ContextPagesHeader": "ContextPagesHeader"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```
  "arrow-left",
  "pages",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_arrow_left from "./arrow-left.svg";
import icon_pages from "./pages.svg";
  "arrow-left": icon_arrow_left,
  "pages": icon_pages,
```

## packages/nsh/DOCUMENTATION.md

```md
| Context pages header | `components/layout/ContextPagesHeader.tsx` | `src/ui/context-pages-header.tsx` switches at 384 points, preserves the wide child slot, and opens the list via the shared store | Chromium's browser-drawn title tooltip has no document layout node; the native full-title hover is checked separately. |
```

## Lifted props

None. The store already supplies `openContextPanelTab`. The fixtures use the action's resulting selected tab and assert the directory, Pages mode, and absence of a page target.

## React test mapping

No colocated React test. Both fixtures expose the same compact list, compact title, untitled fallback, cutoff, wide slot, no directory, other modes, and mixed-direction titles. The Arabic case uses the real Arabic labels while keeping the page title English. Back is an enabled button on compact pages, activates via click, Enter or Space, and leaves the view unchanged without a directory. The native tooltip mirrors the React label's actual `title` attribute, which Chromium does not expose as a page element while hovered.
