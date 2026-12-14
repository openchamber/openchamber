# settings-section registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SettingsSectionFixture } from "./fixtures/settings-section";
```

```tsx
  ["settings-section", SettingsSectionFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SettingsSectionFixture } from "./settings-section";
```

```ts
  ["settings-section", SettingsSectionFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/shared/SettingsSection.tsx": {
      "module": "src/ui/settings-section.tsx",
      "exports": {
        "SETTINGS_SELECT_TRIGGER_CLASS": "SETTINGS_SELECT_TRIGGER_CLASS",
        "SETTINGS_SELECT_ROW_TRIGGER_CLASS": "SETTINGS_SELECT_ROW_TRIGGER_CLASS",
        "SETTINGS_NUMBER_INPUT_CLASS": "SETTINGS_NUMBER_INPUT_CLASS",
        "SETTINGS_ICON_BUTTON_CLASS": "SETTINGS_ICON_BUTTON_CLASS",
        "SETTINGS_CONTROL_CLUSTER_CLASS": "SETTINGS_CONTROL_CLUSTER_CLASS",
        "SETTINGS_NUMBER_STEPPER_ROW_CLASS": "SETTINGS_NUMBER_STEPPER_ROW_CLASS",
        "SETTINGS_NUMBER_UNIT_CLASS": "SETTINGS_NUMBER_UNIT_CLASS",
        "SETTINGS_FIELDS_STACK_CLASS": "SETTINGS_FIELDS_STACK_CLASS",
        "SETTINGS_OPTION_STACK_CLASS": "SETTINGS_OPTION_STACK_CLASS",
        "SETTINGS_PAGE_TITLE_CLASS": "SETTINGS_PAGE_TITLE_CLASS",
        "SETTINGS_SECTION_TITLE_CLASS": "SETTINGS_SECTION_TITLE_CLASS",
        "SETTINGS_FIELD_LABEL_CLASS": "SETTINGS_FIELD_LABEL_CLASS",
        "SETTINGS_DESCRIPTION_CLASS": "SETTINGS_DESCRIPTION_CLASS",
        "SETTINGS_HELPER_CLASS": "SETTINGS_HELPER_CLASS",
        "SETTINGS_CALLOUT_TITLE_CLASS": "SETTINGS_CALLOUT_TITLE_CLASS",
        "SETTINGS_BRAND_TITLE_CLASS": "SETTINGS_BRAND_TITLE_CLASS",
        "SettingsBadge": "SettingsBadge",
        "SettingsAvailabilityProvider": "SettingsAvailabilityProvider",
        "SettingsAnchorGate": "SettingsAnchorGate",
        "SettingsNewBadge": "SettingsNewBadge",
        "SettingsSection": "SettingsSection",
        "SettingsTwoColumn": "SettingsTwoColumn",
        "SettingsGroupTitle": "SettingsGroupTitle",
        "SettingsControlGroup": "SettingsControlGroup",
        "SettingsStackedField": "SettingsStackedField",
        "SettingsFieldRow": "SettingsFieldRow",
        "SettingsInset": "SettingsInset",
        "SettingsCheckboxRow": "SettingsCheckboxRow",
        "SettingsRadioOption": "SettingsRadioOption",
        "SettingsRadioGroup": "SettingsRadioGroup",
        "SettingsChipGroup": "SettingsChipGroup"
      }
    },
```

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| SettingsSection (`components/sections/shared/SettingsSection.tsx`) | `src/ui/settings-section.tsx` | `isNewSetting` and `isSettingsAnchorAvailable` (`lib/settings/{newSettings,search}.ts`, not admitted) come in as props of `SettingsAvailabilityProvider`; absent, no anchor is new or available, as for an anchor those modules do not know. A section has `pt-10 first:pt-0`; NSH's `first:` counts every sibling view, so a page keeps an empty block from coming before its first section (React's `[&>section:first-of-type]` skips non-sections). `SettingsFieldRow` and `SettingsTwoColumn` keep React's `@xl` / `@3xl` classes, answered by the page scroller's `@container`; the fixture gives each state frame `@container`. `data-settings-item` (search scroll target) has no NSH counterpart. `oc-recessed`'s 2 px inner shadow on the chip track and `oc-raised`'s dark 1 % sheen on the selected chip are left out (no inset shadow in NSH). `wrap-anywhere` on the title row is not ported. A disabled chip's tooltip opens on press and closes when the pointer leaves, not on an outside press. `SETTINGS_NUMBER_INPUT_CLASS` is `w-[131px]`, React's `calc(5.75rem+5ch)` at 13.5 px, which the web runtime drops as written; NumberInput takes it as `inputClass`, the input's width as React's `className` is. `SETTINGS_SELECT_TRIGGER_CLASS` caps at 216 px, React's `max-w-[28ch]` at 13.5 px. |
```

## Lifted props

- `SettingsAvailabilityProvider.isSettingsAnchorAvailable?: (anchorId: string) => boolean` — `isSettingsAnchorAvailable(anchorId, value)` of `lib/settings/search.ts`. Absent: `false`.
- `SettingsAvailabilityProvider.isNewSetting?: (anchorId: string) => boolean` — `isNewSetting` of `lib/settings/newSettings.ts`. Absent: `false` (no badge).

The provider keeps React's `value: SettingsSearchAvailabilityContext | null` (a type-only import); `null` hides every badge and gate, as in React.

## Needs from other units

- `settings-info-hint`: `SettingsInfoHint` with React's props plus `testID`, put on its trigger button (the fixtures tag React's button as `<id>-info`).
- `checkbox`: `class` lands on the inner box while the outer view stays `self-center`, so React's `mt-0.5 self-start` for a row with a description does not reach it. This unit wraps the box in its own view to align it; once `Checkbox` puts `class` on its outer view, the wrapper can go.
- `settings-page-layout` (and any caller that renders sections in a stack): pass `class="pt-0"` to the first `SettingsSection`, standing for React's `first:pt-0`.
- `settings-view` (or whoever renders `SettingsAvailabilityProvider`): pass `isSettingsAnchorAvailable={(id) => isSettingsAnchorAvailable(id, ctx)}` and `isNewSetting={isNewSetting}` once those modules are admitted.
