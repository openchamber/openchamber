# Settings layout

## Pages and navigation

`SettingsPageLayout` owns scrolling, padding and container scope. When the sidebar already names a page, pass `namedBySidebar` and omit `description`. Only `headerEnd` actions show, so put warnings and other required copy in the content. Still pass a localized `title` for focus and screen readers. A detail page keeps its visible title because the sidebar doesn't name the individual provider or agent.

Keep feature pages specific. Put app-wide or unmatched settings in General. Follow `GeneralSectionContent` in `OpenChamberPage.tsx` for order.

For a new page, register its metadata in `packages/ui/src/lib/settings/metadata.ts`. Add its entry in `packages/ui/src/lib/settings/pageOrder.ts` and its navigation icon in `SettingsView.tsx`. Translate `settings.page.<slug>.title/description` in every locale. Include applicable pages in `MOBILE_SETTINGS_PAGES` in `packages/ui/src/apps/mobileSettingsNavigation.ts`.

## Section order

Each section holds one topic users would name. Promote independent groups to `SettingsSection` headings. Reserve `SettingsControlGroup` for subgroups. Use `SETTINGS_FIELD_LABEL_CLASS` for labels and shared helper/description styles for visible details.

Order related sections as a block by what people come looking for. Someone may enable network access just once, but it's exactly what they open General to find when connecting a phone.

Lead with the page's main choice, then sought-out settings, per-device setup, usually empty sections and finally diagnostics. Break ties with shorter sections first so one large section doesn't push a smaller one a screen away. Mutually exclusive runtime sections can share a slot, such as local desktop network access and web passkeys after OpenChamber Tools.

If mixed topics become hard to find, consider tabs under the header, typically around 4 sections. Adding tabs changes navigation and needs a product decision. Use active-pill `SortableTabsStrip` with `pillSize="form"` and `h-8`. Keep tab state outside the page as in `chatSettingsTabs.ts` and `projectSettingsTabs.ts`. Map searchable IDs to tabs so `SettingsView` can open the tab before highlighting search and link targets.

## Browse and edit

For glanceable state like Providers, MCP, Plugins or Extensions use `single` with `shared/SettingsCards.tsx`, dashed add card first. Open flat details with `SettingsBackButton`. Keep the selection local or clear it on unmount so visits start at the grid. Long text editors like Agents and Skills use `split` with list and editor. Filter growing lists with `SettingsSidebarSearch`.

## Pane width and spacing

- Use pane queries `@xl:` and `@3xl:` because the viewport includes other panes. Outside the pane, `SettingsView` navigation uses viewport `sm:` for plain `bg-background` and 44px phone rows.
- Render sections as direct children so the first visible section in each runtime loses its top gap. Keep the default `pt-10` gap without a rule. Use `pt-4` for joined sections like Themes under Color mode. Save `divider` for a meaningful boundary.
- Group consecutive `SettingsFieldRow`s in a plain div. They supply padding. Keep checkbox runs separate with `space-y-3` or `space-y-4` between blocks. Use `SETTINGS_FIELDS_STACK_CLASS` for stacked fields and `SETTINGS_OPTION_STACK_CLASS` for checkbox or radio lists.
- Separate titled groups with visible descriptions by `space-y-6` on the parent. Preserve `SettingsControlGroup` internal spacing. Avoid rounded, raised or hover-filled rows without a specific interaction need.
- Use `SettingsTwoColumn` for wide panes with `SettingsStackedField` in each cell. Side-by-side field rows overflow half-width cells.
