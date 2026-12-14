# Mobile project icon registration

## Lifted props

- `iconName`: the selected NSH sprite name from `@/lib/projectMeta`'s `PROJECT_ICON_MAP`. An absent or unknown selection uses `folder-6`.
- `iconColor`: the resolved palette color from `@/lib/projectMeta`'s `resolveProjectColor`. When omitted, a valid hex `project.color` still works. Other values use the muted theme color.
- `iconImageUrl`: the drawable image URL from `@/lib/projectMeta`'s `ProjectIconImage` and `@/lib/runtimeObjectUrl`. Resolve it using the active theme variant and surface foreground from the host equivalent of `@/contexts/useThemeSystem`. While the URL is absent or fails, the glyph appears in the image tile.

The icon is decorative and has no interaction steps. The RTL fixture puts the icon next to a localized project label; the icon itself has no text.

## React cases

- The small symbol uses the chosen tint without a tile; a small image uses the same size with its stored tile color. The native assertions check the actual color returned to the image style and the tile's rendered background.
- Both fixtures show small and medium images while ready, loading, and missing. They also reach the small decode failure and missing-version fallbacks. The layout tests require the actual image or glyph for each state.

## `packages/nsh/harness/Harness.tsx`

```tsx
import { MobileProjectIconFixture } from "./fixtures/mobile-project-icon";
  ["mobile-project-icon", MobileProjectIconFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { MobileProjectIconFixture } from "./fixtures/mobile-project-icon";
  ["mobile-project-icon", MobileProjectIconFixture],
```

## `packages/nsh/ui-units.json`

```json
    "apps/MobileProjectIcon.tsx": {
      "module": "src/ui/mobile-project-icon.tsx",
      "exports": {
        "MobileProjectIcon": "MobileProjectIcon"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "android",
  "apple",
  "bank",
  "briefcase",
  "bug",
  "camera",
  "cpu",
  "cup",
  "film",
  "fire",
  "flask",
  "folder-6",
  "gamepad",
  "github",
  "graduation-cap",
  "heart",
  "home",
  "image-2",
  "leaf",
  "lightbulb",
  "mail",
  "map-pin-2",
  "music",
  "pen-nib",
  "plane",
  "planet",
  "puzzle-2",
  "rocket",
  "shield",
  "smartphone",
  "store-2",
  "team",
  "tools",
  "trophy",
  "windows",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_android from "./android.svg";
import icon_apple from "./apple.svg";
import icon_bank from "./bank.svg";
import icon_briefcase from "./briefcase.svg";
import icon_bug from "./bug.svg";
import icon_camera from "./camera.svg";
import icon_cpu from "./cpu.svg";
import icon_cup from "./cup.svg";
import icon_film from "./film.svg";
import icon_fire from "./fire.svg";
import icon_flask from "./flask.svg";
import icon_folder_6 from "./folder-6.svg";
import icon_gamepad from "./gamepad.svg";
import icon_github from "./github.svg";
import icon_graduation_cap from "./graduation-cap.svg";
import icon_heart from "./heart.svg";
import icon_home from "./home.svg";
import icon_image_2 from "./image-2.svg";
import icon_leaf from "./leaf.svg";
import icon_lightbulb from "./lightbulb.svg";
import icon_mail from "./mail.svg";
import icon_map_pin_2 from "./map-pin-2.svg";
import icon_music from "./music.svg";
import icon_pen_nib from "./pen-nib.svg";
import icon_plane from "./plane.svg";
import icon_planet from "./planet.svg";
import icon_puzzle_2 from "./puzzle-2.svg";
import icon_rocket from "./rocket.svg";
import icon_shield from "./shield.svg";
import icon_smartphone from "./smartphone.svg";
import icon_store_2 from "./store-2.svg";
import icon_team from "./team.svg";
import icon_tools from "./tools.svg";
import icon_trophy from "./trophy.svg";
import icon_windows from "./windows.svg";
  "android": icon_android,
  "apple": icon_apple,
  "bank": icon_bank,
  "briefcase": icon_briefcase,
  "bug": icon_bug,
  "camera": icon_camera,
  "cpu": icon_cpu,
  "cup": icon_cup,
  "film": icon_film,
  "fire": icon_fire,
  "flask": icon_flask,
  "folder-6": icon_folder_6,
  "gamepad": icon_gamepad,
  "github": icon_github,
  "graduation-cap": icon_graduation_cap,
  "heart": icon_heart,
  "home": icon_home,
  "image-2": icon_image_2,
  "leaf": icon_leaf,
  "lightbulb": icon_lightbulb,
  "mail": icon_mail,
  "map-pin-2": icon_map_pin_2,
  "music": icon_music,
  "pen-nib": icon_pen_nib,
  "plane": icon_plane,
  "planet": icon_planet,
  "puzzle-2": icon_puzzle_2,
  "rocket": icon_rocket,
  "shield": icon_shield,
  "smartphone": icon_smartphone,
  "store-2": icon_store_2,
  "team": icon_team,
  "tools": icon_tools,
  "trophy": icon_trophy,
  "windows": icon_windows,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Mobile project icon | `packages/ui/src/apps/MobileProjectIcon.tsx` | `src/ui/mobile-project-icon.tsx`: both sizes, symbol and folder glyphs, image tiles and fallback | The caller resolves the symbol, legacy palette color and theme-aware image URL. `projectMeta` and the browser's authenticated object URL loader are outside the NSH unit. |
```
