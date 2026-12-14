# composer-attachment-controls registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ComposerAttachmentControlsFixture } from "./fixtures/composer-attachment-controls";
```

```tsx
  ["composer-attachment-controls", ComposerAttachmentControlsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ComposerAttachmentControlsFixture } from "./composer-attachment-controls";
```

```ts
  ["composer-attachment-controls", ComposerAttachmentControlsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/composer/ui/ComposerAttachmentControls.tsx": {
      "module": "src/ui/composer-attachment-controls.tsx",
      "exports": {
        "ComposerAttachmentControls": "ComposerAttachmentControls"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "attachment-2",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_attachment_2 from "./attachment-2.svg";
```

```ts
  "attachment-2": icon_attachment_2,
```

`src/ui/icons/attachment-2.svg` (written by `node tools/icons.mjs`) is committed.

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| ComposerAttachmentControls | `packages/ui/src/components/chat/composer/ui/ComposerAttachmentControls.tsx` | `src/ui/composer-attachment-controls.tsx` | The mobile button's `onMouseDown`/`onPointerDownCapture` `preventDefault` (keeping the editor's focus and keyboard) has no NSH counterpart: an NSH press does not move the focus. `title` is not ported. `React.memo` and its comparator have no counterpart: the component is reactive per prop. `ComposerTrackerPicker.icon` is NSH's `IconName`. The repository link's key is chosen per change-request term from React's template key. The module has no React tests of its own. |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `sourceControlProvider` | the registry lookup in `useSourceControlProvider(repositoryProvider)` (`lib/source-control/providers/registry.ts`, not admitted) | `unknownProviderDescriptor(id ?? "")` from the admitted `descriptor.ts`, React's own fallback |

## Fixture

Each state is its own props: the menu with settings, without settings, VS Code, files only, the mobile sheet button, and right to left. The menu opens through `interactions.json` (the React dropdown is uncontrolled); the React fixture adopts the popup with `PortalsInFixture` and tags its items for the first frame.

## Needs from other units

- `provider-icon`: `ProviderIcon` with `descriptor`.
- `guest-rail-icon`: `GuestIcon` with `icon`, `iconSrc`, `class`.
