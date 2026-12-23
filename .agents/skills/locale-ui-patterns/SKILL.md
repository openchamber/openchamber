---
name: locale-ui-patterns
description: "Write or change UI strings, accessible labels, tooltips, placeholders, errors, toasts, Settings copy, native menus and tray text, translations or supported languages."
---

# UI language

Describe what users get, what happened and what they can do. Keep engineering reasons out of UI copy. Example: "Shows the model's thinking as it arrives. When off, the block stays folded and opens with a click." Hiding a known error cause is a defect. Give the cause and action, such as reconnecting the repository account in Settings.

Translate every visible and accessible string including `aria-label`, `title`, `alt` and transient states. Keep product, provider and model names, protocol and tool acronyms, paths, commands, environment variables and user or generated content literal.

## Shared UI

Add or reuse a key in the English dictionary under `packages/ui/src/lib/i18n/messages/`. Supply real translations in every locale in the same change. English stand-ins ship to users. Flag any missing translations so incomplete coverage is visible.

- Follow nearby semantic keys by location, role and meaning, e.g. `settings.appearance.language.label`. A copy edit should leave the key intact. Share a key only for context-independent wording. "Open" as a button and "Open" as an issue state can need different translations.
- Use `useI18n()` from `@/lib/i18n` and resolve `t('key')` at render or hook time. Use `label(locale)` for language names. A translation resolved at module load stays in the original language, so store `labelKey` and `descriptionKey` in static data. Pass strings or `t` to helpers.
- Keep locale state in i18n and let subscribed components rerender. Remounting the app can discard the user's current selection or draft.

## Complete messages

Use placeholders for real values such as `{name}`, `{count}` or `{path}`. An English suffix like `s` assumes the translator can change only the end of a noun. Other languages may need to change the verb or move the number. Give each count variant a complete message unless every locale can keep its sentence unchanged across counts.

Give an optional clause its own complete sentence variant too. Translators can then place a date anywhere in the sentence without having to fit a separately translated fragment:

```tsx
date
  ? t('dialog.delete.descriptionWithDate', { count, date })
  : t('dialog.delete.description', { count })
```

Each `messages/<feature>.i18n.ts` contains only `export const xI18n = { en: {...}, uk: {...}, ... }`. Only dictionaries import it, spreading their own locale. Other shapes or imports can defeat `packages/web/vite-locale-slices.ts` and ship all locales at startup.

## Native labels

Electron builds native labels outside React, so a shared dictionary entry alone won't translate them. Translate app and context menus in `packages/electron/menu-locales.mjs` and tray menus and tooltips in `packages/electron/tray-locales.mjs` for every UI locale. For native locale coverage see `menu-locales.test.mjs` and `tray-menu.test.mjs`.

## Adding a language

For new locales apply the [language decisions](../triage-issues/references/product-stances.md), especially the decision on Russian.

Update native labels and all of these together:

- Under `packages/ui/src/lib/i18n/`, update `runtime.ts` types, list, label keys and normalization including legacy platform tags like `iw`. Add RTL languages to `RTL_LOCALES` and apply `rtl-layout`.
- Update `store.ts` lazy imports, `intl.ts` tags, `bootstrap.ts` startup strings and `messages.test.ts`.
- Add `messages/<locale>.ts`, `messages/<locale>.settings.ts`, a block in every `messages/*.i18n.ts` and a `common.language.<name>` label in all dictionaries.
- Add the code to `UI_LOCALE_VALUES` in `packages/web/server/lib/settings/settings-helpers.ts` or the server drops the saved choice. Name the language in `packages/web/server/lib/walkthrough/languages.ts` for walkthrough prompts.
