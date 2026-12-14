# tool-presentation: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { ToolPresentationFixture } from "./fixtures/tool-presentation";
```

```tsx
  ["tool-presentation", ToolPresentationFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ToolPresentationFixture } from "./tool-presentation";
```

```ts
  ["tool-presentation", ToolPresentationFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/message/parts/toolPresentation.tsx": {
      "module": "src/ui/tool-presentation.tsx",
      "exports": {
        "TOOL_ICON_CLASS": "TOOL_ICON_CLASS",
        "resolveToolIcon": "resolveToolIcon",
        "getToolIcon": "getToolIcon"
      },
      "hand": true
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "book",
  "braces",
  "brain-4",
  "cloudflare",
  "file-image",
  "file-list-2",
  "file-search",
  "folder-6",
  "linear",
  "list-check-2",
  "menu-search",
  "openchamber",
  "opencode",
  "pencil",
  "stop",
  "survey",
  "task",
  "tools",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_book from "./book.svg";
import icon_braces from "./braces.svg";
import icon_brain_4 from "./brain-4.svg";
import icon_cloudflare from "./cloudflare.svg";
import icon_file_image from "./file-image.svg";
import icon_file_list_2 from "./file-list-2.svg";
import icon_file_search from "./file-search.svg";
import icon_folder_6 from "./folder-6.svg";
import icon_linear from "./linear.svg";
import icon_list_check_2 from "./list-check-2.svg";
import icon_menu_search from "./menu-search.svg";
import icon_openchamber from "./openchamber.svg";
import icon_opencode from "./opencode.svg";
import icon_pencil from "./pencil.svg";
import icon_stop from "./stop.svg";
import icon_survey from "./survey.svg";
import icon_task from "./task.svg";
import icon_tools from "./tools.svg";
```

```ts
  "book": icon_book,
  "braces": icon_braces,
  "brain-4": icon_brain_4,
  "cloudflare": icon_cloudflare,
  "file-image": icon_file_image,
  "file-list-2": icon_file_list_2,
  "file-search": icon_file_search,
  "folder-6": icon_folder_6,
  "linear": icon_linear,
  "list-check-2": icon_list_check_2,
  "menu-search": icon_menu_search,
  "openchamber": icon_openchamber,
  "opencode": icon_opencode,
  "pencil": icon_pencil,
  "stop": icon_stop,
  "survey": icon_survey,
  "task": icon_task,
  "tools": icon_tools,
```

The SVG files for these names under `src/ui/icons/` are committed.

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| tool-presentation | `components/chat/message/parts/toolPresentation.tsx` | `src/ui/tool-presentation.tsx` | Written by hand (helpers, no component). The tool-name to icon map is React's, rule for rule; a guest rule's icon goes through the admitted `resolveGuestToolIcon`. A guest icon name NSH's icon set lacks draws `tools`. `getToolIcon` takes an optional `testID` last. `flex-shrink-0` is `shrink-0`. |
```

## Lifted props

| Argument | On | Stands for (packages/ui module) | Absent |
|---|---|---|---|
| `authenticatedAsset` | `resolveToolIcon`, `getToolIcon` | `getRuntimeUrlResolver().authenticatedAsset` (`lib/runtime-url.ts`) | the guest asset path as given |

## Needs from other units

- `guest-rail-icon` (not written yet): `GuestIcon` with React's props (`icon`, `iconSrc`, `className` as `class`) plus `testID`.

## Fixture notes

Three guest-rule states join the built-in tools: a guest sprite icon (`book`) that replaces the built-in icon, a host product icon (`linear`) that a guest may not use, so the built-in icon stays, and a package SVG (`icons/deploy.svg`) drawn by `GuestIcon` from the guest's asset path. Both fixtures pass the same `GuestToolRule`.
