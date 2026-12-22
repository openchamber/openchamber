# Settings search

Rendering a field doesn't make it searchable. Search reads an explicit registry in `packages/ui/src/lib/settings/search.ts`. Cover every non-navigational page's stable controls, headings and static create/connect actions.

Index a permanent action such as adding a provider. Skip individual providers and other dynamic entities that vary by installation. Fixed app lists can generate entries, as shortcuts do via `shortcutSearchItemId`.

- Name new IDs by page and target, e.g. `appearance.language`. When moving a control, change `page` and keep the ID even with an old prefix. Existing links and tab mappings use that ID to find the control.
- Prefer the visible label for `titleKey`. Add `descriptionKey` only for useful context and keywords for synonyms and acronyms. Check keys in every `messages/*.settings.ts` locale.
- Match every ID to `settingsItem` or `data-settings-item` on the smallest stable existing container that owns the target. Keep highlight styling subtle and token-based in `packages/ui/src/index.css`.
- Match `isAvailable` to rendering across platforms including phones. Keep page guards in `metadata.ts`, item guards in `search.ts`. Desktop shell alone cannot establish local desktop privileges.
- Index targets hidden behind entity selection only if choosing the result prepares that state first. On split pages use `prepareSettingsSearchTarget` to open the draft or editor before highlighting. Check tab mappings on tabbed pages.

Verify that selecting each changed result highlights the visible target and an empty query preserves ordinary navigation.
