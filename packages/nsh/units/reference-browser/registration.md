# reference-browser registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ReferenceBrowserFixture } from "./fixtures/reference-browser";
  ["reference-browser", ReferenceBrowserFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReferenceBrowserFixture } from "./reference-browser";
  ["reference-browser", ReferenceBrowserFixture],
```

## packages/nsh/ui-units.json

```json
    "components/references/ReferenceBrowser.tsx": {
      "module": "src/ui/reference-browser.tsx",
      "exports": {
        "ReferenceBrowserTabs": "ReferenceBrowserTabs",
        "ReferenceBrowserSearch": "ReferenceBrowserSearch",
        "ReferenceBrowserList": "ReferenceBrowserList"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "discuss",
  "record-circle",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_discuss from "./discuss.svg";
import icon_record_circle from "./record-circle.svg";
  "discuss": icon_discuss,
  "record-circle": icon_record_circle,
```

(`node tools/icons.mjs` writes both; the SVG files are committed. They are the tab icons of `REPOSITORY_KIND_ICONS`. writer-check reports the tab icon as an icon-name type error: `repositoryKindTabs` types its icons as packages/ui's whole `IconName` union, wider than NSH's, though the three it returns are registered.)

## packages/nsh/DOCUMENTATION.md

```md
| ReferenceBrowserTabs, ReferenceBrowserSearch, ReferenceBrowserList | `components/references/ReferenceBrowser.tsx` | `src/ui/reference-browser.tsx` | `browser` is typed by the fields these parts read (`ReferenceBrowserView`), which React's `ReferenceBrowser` object (`useReferenceBrowser`, not shared) satisfies. The list's `IntersectionObserver` sentinel becomes a sentinel that asks for the next page as soon as it mounts while more is available, so NSH loads pages without waiting for the end of the list to scroll into view. `onKeyDown` receives the key name, and only Return reaches it (NSH's `Input` reports no other keys; arrow navigation lives in `handleNavigationKey` of the owner). The search field's `title` becomes a row tooltip; clearing does not refocus the field (`searchRef` is a DOM ref). `aria-multiselectable` has no counterpart; the list is `role="list"` with the label. `PICKER_SEARCH_INPUT_CLASS` is written as its classes. `normalizeLabelFilter` (`lib/source-control/repositoryFilterMemory`) is a lifted prop. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `ReferenceBrowserSearch.normalizeLabelFilter` | `normalizeLabelFilter(labels)` of `lib/source-control/repositoryFilterMemory`; absent: the labels as chosen |
| `browser` (all three) | The `useReferenceBrowser` object (`components/references/useReferenceBrowser`), reduced to the fields read here (`ReferenceBrowserView`); `readyValue` of that module is applied inline to `pullStatusOf`'s result |

## Needs from other units

- `reference-picker-row` (not written yet): `ReferencePickerRow` with React's props `item`, `pullStatus`, `showRepository`, `highlighted`, `checked`, `diffIncluded`, `now`, `onHighlight`, `onToggle`, `onActivate`.
- `reference-filter-panel` (not written yet): `ReferenceFilterPanel` with React's props `title`, `summary`, `groups`, `labelSection`, `appearance`, `mobile`, `ariaLabel`, `triggerTitle`.
- `mobile-sheet-list`: does not export `PICKER_SEARCH_INPUT_CLASS`.
- `input`: no `ref` (focus on clear) and no `title`.
