# Mobile project edit surface

## `packages/nsh/harness/Harness.tsx`

```tsx
import { MobileProjectEditSurfaceFixture } from "./fixtures/mobile-project-edit-surface";
  ["mobile-project-edit-surface", MobileProjectEditSurfaceFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { MobileProjectEditSurfaceFixture } from "./mobile-project-edit-surface";
  ["mobile-project-edit-surface", MobileProjectEditSurfaceFixture],
```

## `packages/nsh/ui-units.json`

```json
    "apps/MobileProjectEditSurface.tsx": {
      "module": "src/ui/mobile-project-edit-surface.tsx",
      "exports": {
        "MobileProjectEditSurface": "MobileProjectEditSurface"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "folder-6",
  "rocket",
  "flask",
  "gamepad",
  "briefcase",
  "home",
  "leaf",
  "shield",
  "smartphone",
  "lightbulb",
  "music",
  "camera",
  "heart",
  "cpu",
  "store-2",
  "graduation-cap",
  "mail",
  "map-pin-2",
  "puzzle-2",
  "tools",
  "pen-nib",
  "image-2",
  "film",
  "trophy",
  "plane",
  "cup",
  "bug",
  "apple",
  "android",
  "windows",
  "github",
  "bank",
  "team",
  "fire",
  "planet"
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_folder_6 from "./folder-6.svg";
import icon_rocket from "./rocket.svg";
import icon_flask from "./flask.svg";
import icon_gamepad from "./gamepad.svg";
import icon_briefcase from "./briefcase.svg";
import icon_home from "./home.svg";
import icon_leaf from "./leaf.svg";
import icon_shield from "./shield.svg";
import icon_smartphone from "./smartphone.svg";
import icon_lightbulb from "./lightbulb.svg";
import icon_music from "./music.svg";
import icon_camera from "./camera.svg";
import icon_heart from "./heart.svg";
import icon_cpu from "./cpu.svg";
import icon_store_2 from "./store-2.svg";
import icon_graduation_cap from "./graduation-cap.svg";
import icon_mail from "./mail.svg";
import icon_map_pin_2 from "./map-pin-2.svg";
import icon_puzzle_2 from "./puzzle-2.svg";
import icon_tools from "./tools.svg";
import icon_pen_nib from "./pen-nib.svg";
import icon_image_2 from "./image-2.svg";
import icon_film from "./film.svg";
import icon_trophy from "./trophy.svg";
import icon_plane from "./plane.svg";
import icon_cup from "./cup.svg";
import icon_bug from "./bug.svg";
import icon_apple from "./apple.svg";
import icon_android from "./android.svg";
import icon_windows from "./windows.svg";
import icon_github from "./github.svg";
import icon_bank from "./bank.svg";
import icon_team from "./team.svg";
import icon_fire from "./fire.svg";
import icon_planet from "./planet.svg";
  "folder-6": icon_folder_6,
  "rocket": icon_rocket,
  "flask": icon_flask,
  "gamepad": icon_gamepad,
  "briefcase": icon_briefcase,
  "home": icon_home,
  "leaf": icon_leaf,
  "shield": icon_shield,
  "smartphone": icon_smartphone,
  "lightbulb": icon_lightbulb,
  "music": icon_music,
  "camera": icon_camera,
  "heart": icon_heart,
  "cpu": icon_cpu,
  "store-2": icon_store_2,
  "graduation-cap": icon_graduation_cap,
  "mail": icon_mail,
  "map-pin-2": icon_map_pin_2,
  "puzzle-2": icon_puzzle_2,
  "tools": icon_tools,
  "pen-nib": icon_pen_nib,
  "image-2": icon_image_2,
  "film": icon_film,
  "trophy": icon_trophy,
  "plane": icon_plane,
  "cup": icon_cup,
  "bug": icon_bug,
  "apple": icon_apple,
  "android": icon_android,
  "windows": icon_windows,
  "github": icon_github,
  "bank": icon_bank,
  "team": icon_team,
  "fire": icon_fire,
  "planet": icon_planet,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Mobile project edit surface | `apps/MobileProjectEditSurface.tsx` | `src/ui/mobile-project-edit-surface.tsx` | Project writes, the icon catalog and image source, the repository read and space state come from the host. |
```

## Lifted props

- `updateProjectMeta`, `discoverProjectIcon`, `removeProjectIcon`, `projectIconImage`: `useProjectsStore` and the theme-aware `ProjectIconImage` read from `lib/projectMeta`. An image record with no usable source draws the folder in the stored background. The host must supply the resolved image source, using its theme variant and foreground.
- `projectIcons`, `resolvedProjectColor`: the `lib/projectMeta` icon catalog and the legacy color lookup. The fixtures include the full catalog. The host must supply the same catalog for configured icons and their choices; without it the built-in picker has only the clear option and the folder fallback. Hex presets use the admitted shared palette directly.
- `isGitRepo`: `useGitStore`; absent data falls back to the presence of worktrees, and an explicit false wins.
- `isolatedSpacesEnabled`, `projectSpaces`: UI store and `useSpacesJourneyRead` plus `spacesOfProject`; `null` means unread, an empty list shows the empty message.
- `removingWorktreePaths`: `worktreeRemovalState`; no marked paths by default.

## Fixture selection

The surface owns the whole viewport, so the NSH harness uses `host.params.state` and the React fixture uses `?state=<id>` to select the same named state, one per run. Both default to `mobile-project-edit-surface-default`; the static layout test requires four nodes from that state. For interactions or additional captures, pass the `from` state as the selector on both runtimes.

## Needs from other units

- `mobile-fullscreen-surface` supplies the Close control, focus containment and keyboard dismissal.
- `mobile-delete-worktree-dialog` and `space-row` render the real confirmation and space actions. This unit hands them the worktree and space from the host rather than duplicating their rendering or operations.
- NSH has no `status` role for the spinner; the row exposes `busy` and the spinner retains the localized accessible label.
