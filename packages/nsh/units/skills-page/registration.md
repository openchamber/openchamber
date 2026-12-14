# Skills page

## `packages/nsh/harness/Harness.tsx`

```tsx
import { SkillsPageFixture } from "./fixtures/skills-page";
  ["skills-page", SkillsPageFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { SkillsPageFixture } from "./skills-page";
  ["skills-page", SkillsPageFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/skills/SkillsPage.tsx": {
      "module": "src/ui/skills-page.tsx",
      "exports": {
        "SkillsPage": "SkillsPage"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "file",
  "user-3"
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_file from "./file.svg";
import icon_user_3 from "./user-3.svg";
  "file": icon_file,
  "user-3": icon_user_3,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Skills page | `components/sections/skills/SkillsPage.tsx` | `src/ui/skills-page.tsx` | The host supplies directory-scoped skill operations and editor search labels. NSH's editor supplies syntax highlighting and wrapping; browser CodeMirror extension objects are not used. |
```

## Lifted props

- `settingsDirectory` and `hasSettingsCheckout`: the settings directory hook and the checkout predicate. The missing directory is global. A synthetic remote settings path must be passed with `hasSettingsCheckout={false}`.
- `skills`, `skillsLoaded`, `selectedSkillName`, `skillDraft`, `setSelectedSkill`, `setSkillDraft`, `getSkillDetail`, `createSkill`, `updateSkill`, `readSupportingFile`, `writeSupportingFile` and `deleteSupportingFile`: the skill store and its operations. Missing data draws the unselected view. An absent or invalid file read must not become an empty file; the store keeps returning a string or rejects the read.
- `editorSearchLabels`: supplies the terms the browser CodeMirror search extension provides. The native editor still renders without them; search controls require their names from the host.

## Integration notes

- The native unit keeps an entity-scoped hydration guard and serializes pending autosaves by entity. YAML uses the existing workspace package. Supporting-file editing preserves uniform CRLF and normalizes mixed line endings.
- `CodeMirrorEditor` replaces browser CodeMirror extensions with its native language, soft wrapping and font-size props. The same native editor is used for the skill and its supporting files.
- The native `Select` uses the option and selected-value renderers rather than the React compound exports. `SettingsPageLayout`, `SettingsSection`, `SettingsInfoHint`, `SkillUseField` and the catalog remain separate NSH units.
- Both fixtures select `host.params.state` / `?state=<id>` because the React skill selection is shared across the window. The default layout capture must contain all three installed-skill sections.
- `SkillsPage.test.tsx` maps to the queued-save and stale-read test, refreshed draft-name test, unread selection test, and supporting-file close tests. Invalid file responses are rejected at the host adapter, before the unit receives file text.
