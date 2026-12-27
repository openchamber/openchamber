## `packages/nsh/harness/Harness.tsx`

```tsx
import { SkillUseFieldFixture } from "./fixtures/skill-use-field";
  ["skill-use-field", SkillUseFieldFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SkillUseFieldFixture } from "./skill-use-field";
  ["skill-use-field", SkillUseFieldFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/skills/SkillUseField.tsx": {
      "module": "src/ui/skill-use-field.tsx",
      "exports": {
        "SkillUseField": "SkillUseField"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Skill use field | `sections/skills/SkillUseField.tsx` | `src/ui/skill-use-field.tsx`: automatic, manual and off; policy notes and locks; save failures use the shared toast | The directory-scoped switch state and write action come from the caller until the skills store is admitted. No colocated React tests. |
```

## Lifted props

- `skillSwitchState` is the result of `getSkillSwitchState` from `@/stores/skillSwitch` over the directory-scoped result of `selectSkillPoliciesForDirectory` from `@/stores/useSkillsStore`. Use `null` or omit it when policies are unknown. An existing skill then keeps its automatic or manual selection, disables all chips and explains why. A draft has only automatic and manual choices.
- `setSkillEnabled` is the action from `@/stores/useSkillsStore`, with the same skill, enabled flag and directory arguments. It returns whether the write succeeded. If another skill or directory opened during the write, `onManualChange` is not called; React would change the skill that is open now. If the caller provides a known switch state without a writer, an attempted switch uses the save-failure toast.

## Needs from other units

- `settings-section` supplies `SettingsFieldRow` and `SettingsChipGroup` with their React props. The fixture and interaction tests also need `SettingsFieldRow.infoTestID` on its info button, `SettingsChipGroup.testID` on its labelled group, and each option's `testID` on the chip button. The info and chip popups use the corresponding trigger ID with `-tooltip` appended. A disabled chip has a separate focusable hint trigger with `-hint-trigger` appended to the chip ID. The disabled chip itself stays disabled in the accessibility tree.
- The info button has the More information label and reports its expanded state. It opens on keyboard focus or hover and toggles on press. Escape and an outside press close it. The chips are button toggles with `aria-pressed` semantics and ordinary Tab order. Enter and Space activate an enabled chip; arrow keys do not move selection. Disabled chip wrappers support focus, hover and touch hints without activating the chip. Enabled chip hints also support React's touch long press.
- The field row uses the Settings container width. The wide frame exercises the horizontal arrangement.

## Fixture behavior

The default matrix is translated into Arabic and includes explicitly LTR frames and a narrow RTL rule note. An interaction can open one frame with the `state` parameter. The saving and error captures start at `before-save` and `before-error`; they press a real chip and exercise the pending or failed store action. The React fixture tags open tooltips by trigger state and translated content. The portals stay where React mounted them so React can remove them on close; the unit layout dump reads their test IDs across the page. The store holds only the sample policies for each frame and returns the fixture's write result.
