# progressive-group registration

## packages/nsh/harness/Harness.tsx

```
import { ProgressiveGroupFixture } from "./fixtures/progressive-group";
  ["progressive-group", ProgressiveGroupFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { ProgressiveGroupFixture } from "./progressive-group";
  ["progressive-group", ProgressiveGroupFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "fullscreen",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_fullscreen from "./fullscreen.svg";
  "fullscreen": icon_fullscreen,
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/ProgressiveGroup.tsx": {
      "module": "src/ui/progressive-group.tsx",
      "exports": {
        "StaticToolRow": "StaticToolRow"
      }
    },
```

(`node tools/icons.mjs` writes `fullscreen.svg`, which is committed.)

## packages/nsh/DOCUMENTATION.md

```md
| StaticToolRow | `components/chat/message/parts/ProgressiveGroup.tsx` | `src/ui/progressive-group.tsx` | The tool's guest presentation runs packages/ui's `useGuestToolPresentation` under `useHook`; `showToolFileIcons` is read from `useUIStore`. The per-activity details and the file/image openers of `staticToolDetails` (not shared), the image-expand availability (runtime editor, mobile app, device), the effective directory, the skills, the skill settings opener and the favicon URL are lifted props. `var(--tools-title|description|icon)` are the `tools-*` theme tokens. `oc-tile-inset` behind a favicon is `bg-surface-subtle`. `title` attributes become row tooltips or accessibility labels; `React.memo`'s activity comparison has no counterpart (NSH renders once). The `!text-[length:var(--text-meta)]` override is the 12.5 px meta size. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `toolDetails` | `getToolFilePath`, `getToolReadOffset`, `getToolShortDescription`, `getToolSkillMetadata`, `isActivityRunning`, `resolveSkillFilePath` of `components/chat/message/parts/staticToolDetails`, and `openStaticToolFile(directory, runtime, mobileActions, …)` / `openStaticToolImage(directory, …)` as `openFile` / `openImage`; absent: no descriptions or files, not running |
| `canOpenImageExpanded` | `!runtime?.editor && !mobileActions && !isMobile` (`RuntimeAPIContext`, `useMobileAppActions`, `useDeviceInfo`); absent: `false` |
| `currentDirectory` | `useEffectiveDirectory()` |
| `skills` | `useSkillsStore((s) => s.skills)` |
| `onOpenSkillSettings` | `openSkillSettings(name, directory)` |
| `faviconUrl` | `getExternalFaviconUrl(href)` of `lib/url`; absent: no favicon |

## Needs from other units

- `tool-presentation` (not written yet): `getToolIcon(toolName, presentation)` returning an element.
- `chat-external-link` (not written yet): `ChatExternalLink` with `href`, `className`, `title`, children.
- `file-type-icon` (not written yet): `FileTypeIcon` with `filePath`, `className`.
- `text` (landed): takes only a string child, so the read path's file name is a separate `Text`.
- `row-tooltip`: no `HoverTooltip`; `Tooltip` stands in for it.
