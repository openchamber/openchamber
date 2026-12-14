## `packages/nsh/harness/Harness.tsx`

```tsx
import { StarterPickerListFixture } from "./fixtures/draft-starter-picker-list";
  ["draft-starter-picker-list", StarterPickerListFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { StarterPickerListFixture } from "./draft-starter-picker-list";
  ["draft-starter-picker-list", StarterPickerListFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/DraftStarterPickerList.tsx": {
      "module": "src/ui/draft-starter-picker-list.tsx",
      "exports": {
        "StarterPickerList": "StarterPickerList"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "bug",
  "scales-3",
  "search-eye",
  "survey",
  "team",
  "user",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_bug from "./bug.svg";
import icon_scales_3 from "./scales-3.svg";
import icon_search_eye from "./search-eye.svg";
import icon_survey from "./survey.svg";
import icon_team from "./team.svg";
import icon_user from "./user.svg";
  "bug": icon_bug,
  "scales-3": icon_scales_3,
  "search-eye": icon_search_eye,
  "survey": icon_survey,
  "team": icon_team,
  "user": icon_user,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Draft starter picker list | `chat/DraftStarterPickerList.tsx` | `src/ui/draft-starter-picker-list.tsx`: searchable groups, running and pinning, and the scoped actions on overflow rows | The shared native Command inserts separators between groups and owns search focus and Escape. Starter icons need an entry in the native icon registry. |
```

## Lifted props

None. The React picker already takes its starter data and actions as props. Only the types come from `components/chat/useDraftStarters`.

## Needs from other units

- `Command` needs a way to omit its section separators. React's starter picker omits them, so the shared native separators can shift later groups down.
- `Command` needs an opt-out from its Escape binding so a surrounding dialog can handle Escape as it does in React. The picker itself has no Escape callback.
- `Command` does not expose a test ID for its search field. Interaction cases reach the field by Tab.
- `Command` shares one accessibility label between the list and search field. The port gives the field the translated search prompt. React's cmdk supplies its own separate list label.
