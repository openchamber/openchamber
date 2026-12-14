# Project config error toast

### `packages/nsh/harness/Harness.tsx`

```tsx
import { ProjectConfigErrorToastFixture, projectConfigToastFixtures } from "./fixtures/project-config-error-toast";
  ["project-config-error-toast", ProjectConfigErrorToastFixture],
  ...projectConfigToastFixtures,
```

### `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { ProjectConfigErrorToastFixture, projectConfigToastFixtures } from "./project-config-error-toast";
  ["project-config-error-toast", ProjectConfigErrorToastFixture],
  ...projectConfigToastFixtures,
```

### `packages/nsh/ui-units.json`

```json
    "components/projects/ProjectConfigErrorToast.tsx": {
      "module": "src/ui/project-config-error-toast.tsx",
      "exports": {
        "ProjectConfigErrorToast": "ProjectConfigErrorToast"
      }
    },
```

### `packages/nsh/DOCUMENTATION.md`

```markdown
| Project config error toast | `projects/ProjectConfigErrorToast.tsx` | `src/ui/project-config-error-toast.tsx`: persistent project-scoped error, scrollable details, retry that leaves the toast open | Sonner stacking, hotkey and entrance/exit animations: the native toast is mounted in its own fixed corner until the shared toaster supports rich content and a non-dismissing action. |
```

## Lifted props

None. Both runtimes use the same admitted `@/stores/useConfigStore`; each fixture seeds that store and supplies deterministic catalog reload actions. Native `t()` supplies the same translation keys.

## Needs from other units

`src/ui/toast.ts` and `src/ui/sonner.tsx` need a rich description, a retry action that can keep a toast open, and support for suppressing a pending action without removing keyboard focus or changing its styling. Until those are available, this unit uses NSH's toast primitive with the landed `Button`, `ScrollableOverlay`, and toast glyphs. Mount it at the window's root.

## Fixture states

Open one state per fixture alias. The real React publisher uses a single global store and toast ID, so a matrix of simultaneous instances would overwrite or dismiss its own toasts. The unsuffixed unit is the base state; `interactions.json` drives retry, close and project switching from the base alias. The prefixed state IDs are also fixture aliases for both runners, including the narrow and Arabic RTL frames.
