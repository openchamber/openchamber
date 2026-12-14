## packages/nsh/harness/Harness.tsx

```tsx
import { ProjectRepositorySectionFixture } from "./fixtures/project-repository-section";
  ["project-repository-section", ProjectRepositorySectionFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProjectRepositorySectionFixture } from "./project-repository-section";
  ["project-repository-section", ProjectRepositorySectionFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/projects/ProjectRepositorySection.tsx": {
      "module": "src/ui/project-repository-section.tsx",
      "exports": {
        "ProjectRepositorySection": "ProjectRepositorySection"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Project repository section | `packages/ui/src/components/sections/projects/ProjectRepositorySection.tsx` | `src/ui/project-repository-section.tsx`: names the checkouts sharing project data | The host supplies `load` from the unadmitted identity hook. The section has no interactive controls. |
```

## Lifted props

- `load` is the current identity load for `projectRef.path` from `packages/ui/src/hooks/useProjectIdentity.ts`. Omit it while no result is available. The section stays hidden during loading or failure.

## Needs from other units

- `settings-section` supplies `SettingsSection`, including the root `testID`, string title rendered as an accessible heading, `contentClassName` and children. It also supplies `SETTINGS_HELPER_CLASS` for the description.

## Fixture

The layout matrix uses French in both runtimes. The RTL frame sets the surrounding layout direction explicitly. The behavior tests also check the original English messages. The React fixture sets the project store and answers the identity endpoint so the real hook reaches each load state. No interaction steps apply to this read-only section.
