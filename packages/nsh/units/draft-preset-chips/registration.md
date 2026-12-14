# draft-preset-chips: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { DraftPresetChipsFixture } from "./fixtures/draft-preset-chips";
```

```tsx
  ["draft-preset-chips", DraftPresetChipsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { DraftPresetChipsFixture } from "./draft-preset-chips";
```

```ts
  ["draft-preset-chips", DraftPresetChipsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/DraftPresetChips.tsx": {
      "module": "src/ui/draft-preset-chips.tsx",
      "exports": {
        "DraftPresetChips": "DraftPresetChips"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

The built-in starters' icons (`lib/draftStarters.ts` `BUILTIN_STARTERS`) and the share and remove marks:

```json
  "bug",
  "scales-3",
  "search-eye",
  "survey",
  "team",
  "user",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_bug from "./bug.svg";
import icon_scales_3 from "./scales-3.svg";
import icon_search_eye from "./search-eye.svg";
import icon_survey from "./survey.svg";
import icon_team from "./team.svg";
import icon_user from "./user.svg";
```

```ts
  "bug": icon_bug,
  "scales-3": icon_scales_3,
  "search-eye": icon_search_eye,
  "survey": icon_survey,
  "team": icon_team,
  "user": icon_user,
```

The SVG files for these names under `src/ui/icons/` are committed. A starter's icon is looked up by name, so one outside `names.json` draws no glyph.

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| draft-preset-chips | `components/chat/DraftPresetChips.tsx` | `src/ui/draft-preset-chips.tsx` | Shown while the admitted `useUIStore`'s `draftStartersVisible` is on. The starters and their actions come from React's `useDraftStarters` run through `useHook` unless a caller passes `draftStarters`; the device check is lifted and falls back to `useUIStore`'s `isMobile`. Overflow is `countFittingStarters` (admitted) over chip widths from `onLayout` instead of `ResizeObserver` and `getBoundingClientRect`. `@dnd-kit` is a `PanResponder` per chip (8 pt on desktop, a 200 ms hold on touch, as the two sensors): the chip follows the pointer by translation only, and on release it reorders onto the same group's chip under its center, or, on the phone layout, removes itself on the trash zone. Not ported: the neighbours shifting while a chip is dragged (`rectSortingStrategy`), `inert` (an overflowed chip is hidden from accessibility and disabled instead). The theme's surface and border colors are the `surface-elevated` and `interactive-border` tokens. |
```

## Lifted props

| Prop | Stands for (packages/ui module) | Absent |
|---|---|---|
| `draftStarters` | `useDraftStarters()` (`components/chat/useDraftStarters.ts`: UI, commands, skills and projects stores and the project starters request) | the unit runs `useDraftStarters()` itself, as React's component does |
| `deviceIsMobile` | `useDeviceInfo().isMobile` (`lib/device.ts`) | `useUIStore`'s `isMobile` |

`className` is `class`.

## Needs from other units

- `draft-starter-picker-list` (not written yet): `StarterPickerList` with React's props (`className` as `class`) and its `OverflowActions` type.

## Unadmitted modules used

- `components/chat/useDraftStarters.ts` and what it reaches: `stores/useCommandsStore.ts`, `stores/useSkillsStore.ts`, `hooks/useEffectiveDirectory.ts`, `hooks/useComposerConfigDirectory.ts`, `components/chat/chatColumnSession.ts`, `lib/openchamberConfig.ts`, and the `@dnd-kit/sortable` package (`arrayMove`).
