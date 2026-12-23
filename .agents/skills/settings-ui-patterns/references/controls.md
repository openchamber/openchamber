# Settings controls

Use the same primitives and sizes in dialogs. Dividers may separate dialog form groups.

## Fields

- Use `SettingsFieldRow` for label at start and control at end. Use `SettingsStackedField` for wide controls or column cells. Cap clusters with `SETTINGS_CONTROL_CLUSTER_CLASS` as stacked fields already do. Reserve `controlClassName="w-full max-w-none"` for genuinely full-width content like dialog textareas.
- Use `SETTINGS_SELECT_ROW_TRIGGER_CLASS` on row triggers and `SETTINGS_SELECT_TRIGGER_CLASS` in stacked fields. These cap width. Leave selects at the shared default. A short value keeps its chevron close, so a column of pickers has a deliberately ragged edge.
- Use `NumberInput` in `SETTINGS_NUMBER_STEPPER_ROW_CLASS` without growing the stepper. Use `SETTINGS_NUMBER_UNIT_CLASS` for units and `SETTINGS_ICON_BUTTON_CLASS` for adjacent actions like reset. Empty overrides inherit via `fallbackValue`, `onClear` and `emptyLabel` set to a single em dash.
- Use the enclosing primitive's `info` or `SettingsInfoHint` beside a raw heading or label. It works on hover and tap and closes on outside tap. A raw tooltip misses touch.

## Choices

- Independent booleans use `SettingsCheckboxRow`. Keep a self-explanatory option to checkbox and label. Checkbox and radio marks precede labels. Row click and keyboard handling are built in. Indent dependent options with `ps-6`.
- Keep visible option text under its label via `description` so readers can tell which option it explains. Keep it readable at full strength even when the checkbox and label dim, since it often explains why the option is disabled.
- Use `footer` for links outside the clickable row to avoid nested buttons.
- Short exclusive choices use `SettingsChipGroup` with `aria-pressed` in a `SettingsFieldRow` aligned with selects and steppers. Long sentence options use `SettingsRadioGroup` and `SettingsRadioOption` under `SettingsControlGroup`. Follow the skill's explanation policy.
- Put icon and colour palettes under the label with consistent dimensions and gaps. Mark selection subtly with a stable fill or edge so selecting an option leaves its neighbours in place.
- Keep extension-dependent pickers visible and disabled without providers. Their hints tell users what they can install.

For example, a checkbox can expose its own search anchor and help without a wrapper:

```tsx
<SettingsCheckboxRow
  checked={value}
  onChange={setValue}
  label={t('...label')}
  ariaLabel={t('...aria')}
  info={t('...explanation')}
  settingsItem="page.some-setting"
/>
```

`packages/ui/src/styles/mobile.css` can make `.overflow-hidden` scroll. Use explicit axis clipping only where needed. Allow room for touch minimum heights in segmented controls.
