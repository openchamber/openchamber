# Draft project label registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { DraftProjectLabelFixture } from "./fixtures/draft-project-label";
  ["draft-project-label", DraftProjectLabelFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { DraftProjectLabelFixture } from "./draft-project-label";
  ["draft-project-label", DraftProjectLabelFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/composer/ui/DraftProjectLabel.tsx": {
      "module": "src/ui/draft-project-label.tsx",
      "exports": {
        "ProjectIcon": "ProjectIcon",
        "ProjectLabel": "ProjectLabel"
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
| Draft project label | `packages/ui/src/components/chat/composer/ui/DraftProjectLabel.tsx` | `src/ui/draft-project-label.tsx`: `ProjectLabel` and `ProjectIcon` | The host supplies the preset glyph, resolved legacy color, and authenticated image source because `projectMeta` is web-only. `fitLabel` has no native DOM attribute; the caller controls folding through `labelClassName`. |
```

## Lifted props

- `projectIconName`: the resolved preset from `PROJECT_ICON_MAP` in `@/lib/projectMeta`. Without a resolved preset, the project uses the folder glyph; chat uses `chat-4` regardless of the preset.
- `projectIconColor`: the resolved native color from `resolveProjectColor` in `@/lib/projectMeta`. Without a resolved color, explicit hex project colors still apply; other projects keep the glyph's inherited or muted color. Chat stays muted.
- `projectIconImageSrc`: a native-loadable source for the current project, image version, and `theme`, in place of `ProjectIconImage` from `@/lib/projectMeta`. Pending, unavailable, and failed images show the fallback glyph in the same slot.
- `projectDisplayLabel`: a resolved label from `getProjectDisplayLabel` in `@/components/chat/composer/state/useDraftTarget`. The default trims the supplied project label and falls back to the final directory name, or `/` for the root.

## Needs from other units

None.
