# about-release-notes registration

## packages/nsh/harness/Harness.tsx

```tsx
import { AboutReleaseNotesFixture } from "./fixtures/about-release-notes";
```

```tsx
  ["about-release-notes", AboutReleaseNotesFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { AboutReleaseNotesFixture } from "./about-release-notes";
```

```ts
  ["about-release-notes", AboutReleaseNotesFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/AboutReleaseNotes.tsx": {
      "module": "src/ui/about-release-notes.tsx",
      "exports": {
        "AboutReleaseNotes": "AboutReleaseNotes"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| About release notes | `sections/openchamber/AboutReleaseNotes.tsx` | `src/ui/about-release-notes.tsx`: the release notes section of About (nothing until notes arrive; the current release with its date in the title, or a card per release since the last version with its version and date, canary nights named by `formatCanaryBuild`), the installed, app and server titles, and All releases opening GitHub through `openUrl` | Reading the notes is a prop (Lifted props in `units/about-release-notes/registration.md`). The release date is formatted through `src/lib/i18n/intl` the way `formatReleaseDate` does |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `fetchReleaseNotes?: (version, since, signal) => Promise<ReleaseNotesRelease[] \| null>` | `fetchReleaseNotes` of `update/releaseNotes` (a `runtimeFetch` of `/api/openchamber/release-notes`; `runtime-fetch` is not admitted). Absent: no notes, the section draws nothing, as React does when the read fails |
| `formatReleaseDate?: (isoDate) => string` | `formatReleaseDate` of `update/releaseNotes`. Absent: the same format through `src/lib/i18n/intl` |

## Needs from other units

- `settings-section` (`./settings-section`): `SettingsSection` with `title` (an element), `headerAction`, `contentClassName`, `testID`; `SETTINGS_SECTION_TITLE_CLASS`.
- `release-notes-body` (`./release-notes-body`): `ReleaseNotesBody` with `notes` and `folded`.
