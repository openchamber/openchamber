# `nested-repo-picker` registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { NestedRepoPickerFixture } from "./fixtures/nested-repo-picker";
  ["nested-repo-picker", NestedRepoPickerFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { NestedRepoPickerFixture } from "./nested-repo-picker";
  ["nested-repo-picker", NestedRepoPickerFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/git/NestedRepoPicker.tsx": {
      "module": "src/ui/nested-repo-picker.tsx",
      "exports": {
        "NestedRepoPicker": "NestedRepoPicker"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "git-repository",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_git_repository from "./git-repository.svg";
  "git-repository": icon_git_repository,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Nested repository picker | `views/git/NestedRepoPicker.tsx` | `src/ui/nested-repo-picker.tsx` | The native select sizes the popup from the trigger and the minimum width. It has no Ctrl+N/P aliases and opens as a sheet on touch platforms. The shared tooltip uses native hover and focus rules. The DOM-only `data-git-header-repository` selector has no native counterpart. |
```

## Lifted props

None. `defaultOpen` uses the shared select's initial-open behavior and defaults to closed.

## Needs from other units

- `select`: Ctrl+N and Ctrl+P should move the native highlight like the arrow keys. React's select exposes composable trigger, popup and item parts. This picker uses the landed select's `options`, `renderValue` and `renderOption` API.
- `select`: The option labels do not expand the popup beyond the trigger and minimum width as they can in React.
- `tooltip` and `select`: React anchors the tooltip directly to the combobox and describes the control with the tooltip while it is visible. The landed tooltip wraps the select and follows NSH's platform focus rules.
