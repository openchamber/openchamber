# project-settings-header registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ProjectSettingsHeaderFixture } from "./fixtures/project-settings-header";
  ["project-settings-header", ProjectSettingsHeaderFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProjectSettingsHeaderFixture } from "./project-settings-header";
  ["project-settings-header", ProjectSettingsHeaderFixture],
```

## packages/nsh/src/ui/icons/names.json

Every icon `lib/projectMeta.ts`'s `PROJECT_ICONS` names that the base lacked, so the symbol grid draws all of them.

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
  "pencil",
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

## packages/nsh/src/ui/icons/index.ts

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
import icon_pencil from "./pencil.svg";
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
  "pencil": icon_pencil,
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

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/sections/projects/ProjectSettingsHeader.tsx": {
      "module": "src/ui/project-settings-header.tsx",
      "exports": {
        "ProjectSettingsHeader": "ProjectSettingsHeader"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| ProjectSettingsHeader | `components/sections/projects/ProjectSettingsHeader.tsx` → `src/ui/project-settings-header.tsx` | `form` is typed by the fields the header reads (React passes `useProjectIdentityForm`'s whole result, which satisfies it). The hidden `<input type="file">` is NSH's `Picker.pickFiles` with the same image types; `form.fileInputRef` is not read. Base UI's `Popover` is NSH's `Popover`, so the popup's portal container (`syncPortal`) and `GlassRedrawGuard` have no counterpart. `oc-tile-inset` is `bg-tile-inset`; `data-[popup-open]:bg-interactive-selection` follows the popover's open state. The symbol grid wraps in rows of `w-8` cells instead of `grid-cols-8`. The name field's `[&:not(:hover):not(:focus)]:shadow-none` is not ported; its title typography is `text-[14px] font-semibold leading-[17px]` (React: 14px, 1.2). |
```

## Lifted props

- `projectIcons?: readonly ProjectIconChoice[]`: `lib/projectMeta` `PROJECT_ICONS` (and `PROJECT_ICON_MAP`, derived from it). Absent: only the folder symbol.
- `resolveProjectColor?: (color) => string | null`: `lib/projectMeta` `resolveProjectColor`, returning an NSH color for a legacy key. Absent: no tint.
- `iconBackgroundForProjectColor?: (color) => string | null`: `lib/projectMeta`. Absent: picking a color clears the icon background.
- `projectIconImageSrc?: (project) => string | null`: `ProjectIconImage`'s runtime object URL (`lib/runtimeObjectUrl`) and `contexts/useThemeSystem` for its theme. Absent: a stored image draws nothing; a pending upload's preview URL still draws.

## Needs from other units

- `settings-section`: `SettingsChipGroup` (`value`, `onChange`, `aria-label`, `options`, plus `testID`) and `SETTINGS_FIELD_LABEL_CLASS` / `SETTINGS_HELPER_CLASS` as NSH classes.
- `settings-color-field`: `SettingsColorField` with React's props (`value`, `onChange`, `legacyCss`, `labels` with a `swatch` function).

## React fixture

The React fixture runs the real `useProjectIdentityForm` on each state's project inside the theme and i18n providers (`LogoProviders`), moves the opened popover under the fixture root and tags the header's parts by their `data-settings-item` and the symbol buttons by their labels. Image icons are left out of the states: React would fetch them from a server the reference page does not have.

## Fix pass

- `FIXTURE_PROJECT_ICONS` is now React's whole `PROJECT_ICONS` list (47 symbols, same keys, icons and labels), so the open picker draws the same grid on both sides; the React fixture tags every symbol button by its label.
- The picker's image mode is not in `interactions.json`: it opens through `SettingsChipGroup` of the unwritten `settings-section` unit, whose option test ids are not known yet.
